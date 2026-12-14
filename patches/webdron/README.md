# webdron patch series

Foxy runs inside the [webdron](https://codeberg.org/ndr0n/webdron) editor.
webdron is **not** vendored in this repository and this directory is **not** a
fork of it. Instead, the small set of changes webdron needs in order to host
Foxy lives here as a reviewable patch series, applied to a pristine upstream
checkout by [`tools/setup-webdron.sh`](../../tools/setup-webdron.sh).

Base: `090786d03f26bf6550c0f076dab6ce08713d5098` (upstream `master`, 2026-11-23).

```bash
tools/setup-webdron.sh          # clone upstream at the base commit, apply, init submodules
cd webdron && pnpm install && pnpm build:core && pnpm dev
```

## The patches

| # | Patch | Touches | Lines | Why Foxy needs it |
| --- | --- | --- | --- | --- |
| 1 | `feat(core): let hosts allocate a superdough orbit` | `packages/core/kinds.mjs`, `packages/core/index.mjs` | +6/-2 | webdron replaces superdough's direct destination connection, so every producer has to reach `masterOutput` through an orbit. Patterns get one automatically; a host that calls superdough directly has to take a number from the same sequence, or it collides with a pattern orbit (which is disconnected and deleted). |
| 2 | `feat(core): let hosts declare calls that take plain strings` | `packages/core/compile.mjs`, `packages/core/index.mjs`, `packages/core/tests/compile.test.mjs` | +47/-10 | Every double-quoted string in a block is lowered to mini-notation before the code runs. A host global is not a signal call, so `p1.play("x.o-x.o-")` would arrive as a `Pattern`. `registerPlainStringCall()` lets a host declare its globals; the existing `FOREIGN_PLAIN` set is private and the `rawStrings` hint only applies to declared functions and chain methods. |
| 3 | `feat(website): run Foxy live coding in the editor` | `packages/website/plugins/foxy.client.js`, `packages/website/nuxt.config.ts` | +550 | The editor integration itself: installs `foxy(name)`, `p1..p9` and `p(name)`, binds webdron's `AudioContext` into superdough, routes the orbit, follows the live `cps`, anchors the clock to the host's cycle origin while the transport runs (ADR 0005), and points the `@foxy` alias at this repository's `src`. Play-argument normalization delegates to Foxy's `session.voice(name)`. |
| 4 | `feat(website): add Foxy editor examples` | `packages/website/examples/foxy-*.txt` | +205 | Ten auto-discovered examples (drums, live set, synth, controls, characters, patterns, quantise, timevar, phase lock, re-lock) so the integration can be tried from the editor. Each one is written to be *read* first and then run one block at a time: the comment above a block says what it is for and what to listen for. |
| 5 | `feat(core): let hosts read the transport position` | `packages/core/transport.mjs`, `packages/core/index.mjs` | +39 | The entry does not re-export `./transport.mjs`, so a host cannot follow the tempo event (`onTempoChange`) or read the tempo (`getCps`) without polling, and has no way to know where the transport is. `transportPosition()` reports the cycle, its phase, the tempo, whether the scheduler is running, and the audio time of cycle 0, so a host can align its own grid to the transport's. |
| 6 | `feat(core): let hosts hear when everything is silenced` | `packages/core/host.mjs`, `packages/core/index.mjs` | +2/-1 | Ctrl+. and Ctrl+h call `silence()`, which calls `removeAll()` and announces it on `host.announceSilence()`; a host playing its own voices needs that event. `onSilence` was not exported and returned nothing, so a host could neither subscribe nor release on teardown. Export it and return a release function. |

Total against upstream: **849 added / 13 changed lines in 18 files**, of which
**94 lines are core** (6 in patch 1, 47 in the compiler patch, 39 in the
transport patch and 2 in the silence patch) and the rest is the website-side
integration (the editor plugin and the examples).

**Rule for the series:** a core patch must leave webdron's core loadable on
its own. `packages/core/index.mjs` re-exports names, so a patch that exports
something a later patch defines (`registerPlainStringCall`) breaks
`import("@webdron/core")` until the whole series is applied:

```
SyntaxError: The requested module './compile.mjs' does not provide an export named 'registerPlainStringCall'
```

Check it with:

```bash
git am patches/webdron/0001-*.patch && node -e "import('./packages/core/index.mjs').then(() => console.log('core loads'))"
```

## Why this shape

The webdron checkout used to carry eight local commits (402 added lines).
Two of them were avoidable:

- `connectOrbitToMaster()` in `packages/core/audio.mjs` re-implemented
  something upstream already exports: `sdcontroller.getOrbit(n).output.connect(masterOutput)`.
  Only the *number* was missing, so patch 1 exports the counter that already
  exists and drops the new core function (18 lines) and the `kinds.mjs`
  re-plumbing that came with it (9 lines).
- The `kinds.mjs` counter was moved into `audio.mjs` for no reason; keeping it
  where it is makes patch 1 a three-line change to upstream `kinds.mjs`.

What remains is irreducible without giving up behaviour:

- The compiler hook (patch 2) either exists in core or the host is limited to
  single-quoted strings. Single quotes always work and need no core change,
  but every example, document and snippet would have to use them, and a user
  who copies a double-quoted snippet from the docs would hit
  `TypeError: Player.play() needs a non-empty synth name`.
- The website side (patches 3 and 4) is Foxy-specific by nature. The
  examples have to live in `packages/website/examples/` because that
  directory is auto-discovered, and the plugin has to be a Nuxt plugin of
  the website.

## Proposing the core patches upstream

Patches 1, 2 and 5 are written to be upstreamable on their own: they are
generic hooks ("let a host allocate an orbit", "let a host declare calls
that take plain strings", "let a host read the transport position"), they
carry a unit test where the behaviour needs one, and they do not mention
Foxy in the code. If webdron accepts them, patches 1, 2 and 5 disappear from
this series and the fork shrinks to the website side. Patch 5 is a third
generic core patch of the same kind.

- `packages/core/kinds.mjs` — export the orbit counter.
- `packages/core/compile.mjs` — `registerPlainStringCall(object, method)`.
- `packages/core/transport.mjs` — export `getCps`/`onTempoChange` and add
  `transportPosition()`.

## Regenerating the series

The patches were produced from a scratch checkout of upstream:

```bash
git clone https://codeberg.org/ndr0n/webdron.git /tmp/webdron-v2
git -C /tmp/webdron-v2 checkout 090786d03f26bf6550c0f076dab6ce08713d5098
# ... make the changes ...
git -C /tmp/webdron-v2 format-patch -o patches/webdron 090786d03f26bf6550c0f076dab6ce08713d5098..HEAD
```

Re-apply with `git am`; a context mismatch means upstream moved and the
patch needs a rebase.

## Limits

- The series pins one upstream commit. A newer webdron may change
  `compile.mjs`, `kinds.mjs` or the Nuxt setup, and patch 2 or 3 may need
  adjusting.
- The smoke test (`npm run test:webdron`) needs the dev server running and
  Chromium installed. It proves wiring, routing and the compiler path; it
  cannot prove audibility — that check stays human.
