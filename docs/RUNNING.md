# Running Foxy

How to run Foxy locally: the test suite, the webdron editor (the real
live-coding path), the standalone demos, and the headless smoke test.

All commands are written relative to the repository root.

## Prerequisites

| Need | Why | Notes |
| --- | --- | --- |
| Node >= 20 | test runner, smoke script | `node -v` |
| pnpm | webdron workspace (webdron only) | `pnpm -v` |
| Chromium or Chrome | headless smoke test only | `chromium --version` |
| Browser with a sound device | the only real audibility proof | manual |

Foxy core has **no runtime dependencies** — there is nothing to install for
`npm test`.

## A. Core only, no browser

```bash
npm test            # node --test test/*.test.js
npm run test:watch  # re-run on change
```

A 20-second smoke through a console sink (no audio):

```bash
node --input-type=module -e '
import {Clock, Scheduler, Player} from "./src/index.js";
const clock = new Clock({bpm: 120});
const scheduler = new Scheduler({clock, sink: e => console.log(e.player, e.synth, e.degree ?? e.sample, e.beat)});
const p1 = new Player("p1", {clock, scheduler});
p1.play("play", "x.o-x.o-", {dur: 0.5});
for (let i = 0; i < 4; i++) scheduler.tick();
'
```

## B. Foxy in the webdron editor (the real path)

webdron is **not** vendored here. `tools/setup-webdron.sh` clones upstream
webdron at a pinned commit and applies Foxy's patch series (see
[`patches/webdron/README.md`](../patches/webdron/README.md)):

```bash
tools/setup-webdron.sh            # clone + patch + submodules, into ./webdron
cd webdron
pnpm install                      # only if node_modules is missing
pnpm build:core                   # only after a fresh install (patches superdough/kabelsalat)
pnpm dev                          # → http://localhost:3000/
```

In the browser:

1. Click once in the page or press a key, then click the transport/play
   button. Browsers keep audio suspended until a real user gesture.
2. **Settings → examples → `foxy drums`** (or `foxy live set`, `foxy synth`,
   `foxy controls`).
3. `Ctrl+Enter` evaluates the block at the cursor; `Ctrl+Shift+Enter`
   evaluates the whole document.
4. Edit the drum block and evaluate it again, e.g.
   `p1.play("x.o-x.o-x.o-x.o-", {dur: 1/8})`. The voice is updated in place,
   not duplicated.
5. Try `foxy controls`: `foxy.status()`, `foxy.setBpm(150)`,
   `foxy.only("p1")`, `foxy.hush()`. **Ctrl+.** (or Ctrl+h) is webdron's
   stop-all: it silences the editor's patterns *and* Foxy's voices, the same
   key FoxDot and Strudel use.

Rules that bite:

- `p1.play("saw", [0, 3, 7])` is a pitched voice. `p1.play("saw")` alone is a
  *play string* of the letters `s`, `a`, `w`.
- Only `sin`, `tri`, `sqr`, `saw`, `supersaw` are registered synths. `pads` is
  a valid Foxy synth name but silent in webdron until synth mapping exists.
- Play strings must be plain strings. Patch 2 of the series declares
  `p1..p9`, `p` and `foxy` as plain-string calls, so double quotes survive
  webdron's mini-notation compiler. Without that patch, single quotes
  (`p1.play('x.o-x.o-')`) always work.
- Tempo follows webdron's live `cps` (1 cycle = 4 beats). `foxy.setBpm(x)` is
  Foxy's own quantised tempo.
- **Phase follows the host transport.** If the transport is running when the
  Foxy session starts, Foxy's bar grid is anchored to the host's cycle grid
  (ADR 0005), so a Foxy downbeat and an editor pattern's downbeat are the same
  instant. Start the transport before the first Foxy evaluation; a transport
  started later does not move Foxy's grid (the lock is read once, and
  re-locking a playing session would jump every player's cursor).
  `foxy.transportPosition()` shows `{cycle, phase, cps, running, origin}`, and
  `foxy.phaseLock` shows the decision the plugin actually took
  (`{locked, originAtLock, hostRunning}`). Without a running transport Foxy
  keeps its own origin (tempo sync only).

**No sound?** Evaluate `foxy.audioStatus()`. It must report
`state: "running"`, a `currentTime` that keeps increasing, and an `orbit`
wired into webdron's master. A `currentTime` stuck near 0 means the audio
context never started — that is a browser/gesture problem, not a Foxy bug.

## C. Headless wiring check

Requires the webdron dev server running and Chromium installed:

```bash
npm run test:webdron
```

Overrides: `WEBDRON_URL`, `CHROME=/path/to/chromium`, `CDP_PORT`.

A run reports `schedulingVerified: true` only when the headless audio clock
advances. `false` is expected on machines with no audio device (headless
Chromium's `AudioContext` can report `running` while `currentTime` stalls).
It is wiring evidence, never audibility evidence — the last mile is human.

The same applies to the ADR 0005 phase lock. Headless Chromium registers an
editor pattern but never starts webdron's transport, so the smoke can only
assert the lock when a browser does start one; otherwise it reports
`phaseLock.verified: "fallback"` and asserts nothing about the lock. (It cannot:
with no running transport the host's reported origin is "now", which is
indistinguishable from Foxy's own.) Verify the lock in a real browser: evaluate
an editor pattern, start the transport, then evaluate `foxy phase lock` — one
kick, not two.

## D. Standalone demos (no webdron)

```bash
python3 -m http.server 8080
```

Then open:

- <http://localhost:8080/demo/webdron-bridge.html> — Foxy inside webdron: the
  live-coding path (play, change, stop) with the editor's own patterns
- <http://localhost:8080/demo/phase-lock.html> — two grids, one kick each: what
  Foxy's bar and the host's cycle disagreeing sounds like (ADR 0005)
- <http://localhost:8080/docs/reference.html> — the API reference, with a
  button that plays each example

These import `superdough@1.3.0` from esm.sh, so they need network access.

`demo/webdron-bridge.html` is different: it must be opened *through* the
webdron dev server so it shares webdron's `AudioContext` and `superdough`:

```
http://localhost:3000/@fs/<absolute-path-to>/foxy/demo/webdron-bridge.html
```

The page derives the repository path from its own URL, so it works from any
checkout.

## E. Shutting down

```bash
# Ctrl+C in the webdron dev-server terminal
git -C webdron status --short   # should stay clean
```

Do **not** run `pnpm run init` inside `webdron/`: it starts with `clear`,
which deletes `node_modules` and build artifacts before reinstalling. Use it
only for a fresh clone.

## F. Optional checkouts

These are not part of the repository. Clone them only if you need them:

| Directory | Why | How |
| --- | --- | --- |
| `FoxDot/` | regenerate the parity fixtures | `git clone https://github.com/Qirky/FoxDot.git FoxDot` then `python3 tools/extract-fixtures.py` |
| `sc3-plugins/` | reference only | `git clone https://github.com/supercollider/sc3-plugins.git sc3-plugins` |
| `webdron/` | the editor Foxy runs in | `tools/setup-webdron.sh` |

## Where the pieces live

| Path | What it is |
| --- | --- |
| `src/` | Foxy core (pure ESM, no runtime deps) |
| `test/` | test suite, including the live-coding contract gate |
| `patches/webdron/` | the patch series that adds Foxy support to webdron |
| `tools/setup-webdron.sh` | builds the webdron checkout from that series |
| `tools/webdron-smoke.mjs` | headless webdron wiring smoke |
| `demo/` | standalone browser demos |
| `docs/` | spec, live-coding contract, integration notes, publishing runbook |

See also: [`SPEC.md`](SPEC.md), [`LIVECODING.md`](LIVECODING.md),
[`WEBDRON-INTEGRATION.md`](WEBDRON-INTEGRATION.md),
[`PUBLISHING.md`](PUBLISHING.md), [`ROADMAP.md`](ROADMAP.md).
