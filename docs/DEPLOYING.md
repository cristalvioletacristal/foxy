# Deploying the editor online

Foxy is a plugin *inside* webdron, so what is published online is not a Foxy
application but a static build of the patched webdron website. It lives at
<https://cristalvioletacristal.github.io/foxy/> and is rebuilt and
republished on every push to `main`.

All commands are written relative to the repository root.

## What is deployed

The deployable is the output of webdron's website build
(`packages/website/.output/public` in the webdron checkout), copied to
`dist/pages`. It is a single-page app — webdron's Nuxt config sets
`ssr: false` — so the served page is a shell and the editor runs in the
browser.

Nuxt prerenders `200.html` and `404.html` next to `index.html`, and GitHub
Pages serves that shell for unknown paths. That is what makes a room link
such as `/foxy/g/<room>` work when it is opened directly.

The audio worklets and the wasm are inlined as `data:` URLs at build time.
The browser fetches no cross-origin worker and no cross-origin wasm, and the
site needs no COOP/COEP headers.

## Building it

`tools/build-editor-pages.sh` does the whole build:

```bash
tools/build-editor-pages.sh
```

1. If `WEBDRON_DIR` (default `./webdron`) does not exist, it runs
   `tools/setup-webdron.sh` to build the checkout: clone upstream webdron at
   the pinned base, apply the patch series, init the submodules.
2. It refuses a checkout that has no Foxy plugin
   (`packages/website/plugins/foxy.client.js`) and prints the command to
   move it aside and build it again.
3. `pnpm install --frozen-lockfile` in the webdron workspace.
4. `FOXY_SRC=<repo>/src NUXT_APP_BASE_URL=/foxy/ pnpm build:website`.
   `FOXY_SRC` points the `@foxy` alias at this repository's source, so the
   two checkouts need not be nested; `NUXT_APP_BASE_URL` sets the path the
   site is served from.
5. The static site is copied to `OUT_DIR` (default `dist/pages`).

The script writes an empty `.nojekyll` into the published tree. GitHub Pages
runs Jekyll over a branch deployment, and Jekyll ignores every directory
whose name starts with an underscore — which is where the built assets live
(`_nuxt/`). Without the marker the page is served and every script and
stylesheet under it 404s: the editor comes up and then nothing works. The
script also starts the output directory from empty, so a renamed asset cannot
leave a stale file behind.

The build needs network access: codeberg.org for the clone, the npm registry
for the install.

| Variable | What it is | Default | When it matters |
| --- | --- | --- | --- |
| `WEBDRON_DIR` | the webdron checkout to build | `./webdron` | when the checkout lives elsewhere, or when the one in place is not a patched one |
| `OUT_DIR` | where the static site is written | `./dist/pages` | when the artifact is published from somewhere else |
| `NUXT_APP_BASE_URL` | the path the site is served from | `/foxy/` | when the site is not served under `/foxy/` |
| `FOXY_SRC` | where webdron's `@foxy` alias resolves | `<repo>/src` | always — it decides whose Foxy the editor runs; the script honours an existing `FOXY_SRC`, so setting it in the environment does change the build |
| `NUXT_PUBLIC_SIGNALING_URL` | the signalling server the built site uses for global rooms | the built-in `wss://webdron-signaling.fly.dev` | when global rooms must signal somewhere else |

## Publishing it

`.github/workflows/pages.yml` runs on a push to `main` and on a manual
dispatch. It builds the site with `tools/build-editor-pages.sh` and force-pushes
`dist/pages` to the `gh-pages` branch, which is the branch GitHub Pages serves.
This is the shape webdron uses on Codeberg Pages: build the site, push the
output to a pages branch, let the host serve it.

The repository's Pages source is set to that branch, so a run of the workflow
publishes the site. It can also be published by hand, without the workflow:

```bash
tools/build-editor-pages.sh
cd dist/pages
git init
git config user.name "Foxy" && git config user.email "foxy@example.invalid"
git add -A && git commit -m "Deploy the editor"
git push -f https://github.com/cristalvioletacristal/foxy.git HEAD:gh-pages
```

A manual dispatch from the Actions tab does the same thing.

To check a deployment the way it was checked here, run the headless smoke
against the public URL:

```bash
WEBDRON_URL=https://cristalvioletacristal.github.io/foxy/ npm run test:webdron
```

It drives the real editor in a headless browser: the Foxy plugin installs,
every example compiles and evaluates through the editor's own path, the phase
lock is asserted and no page exception is raised. It is still wiring
evidence, never audibility evidence — a headless browser cannot prove that
anyone heard anything.

This is the same script the local run uses (`npm run test:webdron` against
`http://localhost:3000/`), pointed at the deployed site instead.

## Using it with other people

The rooms are y-webrtc: WebRTC data channels peer to peer. The WebSocket
signalling server is only used to find the other peers and to exchange the
SDP and the ICE candidates. No document data goes through it and nothing is
stored on it.

Two kinds of room:

- **Global (web).** Signalling goes to `wss://webdron-signaling.fly.dev`,
  the public server upstream runs. A build can point it elsewhere with
  `NUXT_PUBLIC_SIGNALING_URL`.
- **LAN (local).** The room signals through a server on port 4444 of the
  host you type in. A static site starts none: the dev server, the packaged
  app, or `node packages/electron/signaling-server.cjs` in the webdron
  checkout does. From an https page only `wss://` is usable for a
  non-loopback host, so the host's self-signed certificate has to be
  trusted.

A global room is at `<site>/g/<room-name>`, a local one at
`<site>/l/<room-name>`.

## What it cannot do

- **The room shares code, not sound.** Every browser evaluates the synced
  code and plays its own Foxy session on its own clock; there is no shared
  transport, so remote players do not stay in time with each other. It is a
  shared score, not a shared instrument.
- **No TURN server.** Only the public Google and Twilio STUN servers are
  configured, and there is no setting to change them. Symmetric NAT and
  strict firewalls block the peer connection.
- **No room password and no persistence.** Anyone who knows the room name
  can join on the public signalling server, and when the last peer leaves
  the room is gone — a later joiner starts from their own editor.
- **No server on a static host.** `/api/sample-packs`, `/samples-local/…`
  and the local-assets and patches endpoints 404. The default sample packs
  are fetched from `raw.githubusercontent.com` at runtime (the loader probes
  for vendored packs and falls back), so the drums need internet access to
  GitHub; vendored samples and the filesystem-backed patch and asset panels
  do not work.
- **The AudioWorklet needs a secure context**, so the site must be served
  over HTTPS. GitHub Pages enforces it. A LAN preview over plain http will
  not make sound.
- **The editor evaluates user code with `new Function`**, so a strict
  Content-Security-Policy without `unsafe-eval` would break it. GitHub
  Pages sets no CSP.
- **A browser that has the old page cached may serve it for a while.** The
  site registers a service worker that precaches the assets. After a new
  deployment the old worker can still answer with the previous build, whose
  asset names no longer exist, and the page comes up empty until the worker
  updates. Reloading, or a fresh profile, gets the new build. (Verified: a
  reused browser profile kept asking for the previous deployment's asset
  names and 404'd on all of them; a fresh profile loaded the editor and
  found `window.foxy` installed.)

## Previewing it locally

```bash
tools/build-editor-pages.sh
python3 -m http.server --directory dist/pages 8080
```

Open <http://localhost:8080/foxy/>. Loopback is a secure context, so the
audio works. A room link needs the other browser to be reachable; the plain
server has no fallback to the app shell for unknown paths, so join the room
from the editor rather than from a pasted link.

For the dev-server path — the editor as it runs locally, with the host
transport — see [`RUNNING.md`](RUNNING.md).

## Licence

Both repositories are public and AGPL-3.0-or-later: Foxy (`LICENSE`) and
webdron, the editor host. The patch series in `patches/webdron/` is the
corresponding source for the deployed editor.

Open item: the deployed page does not yet carry a visible link to that
source.

See also: [`RUNNING.md`](RUNNING.md), [`PUBLISHING.md`](PUBLISHING.md),
[`patches/webdron/README.md`](../patches/webdron/README.md).
