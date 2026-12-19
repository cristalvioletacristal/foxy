# Running Foxy

How to run Foxy locally: the test suite, the webdron editor (the real
live-coding path), the standalone demos, and the headless smoke test.

All commands are written relative to the repository root.

## Prerequisites

| Need | Why | Notes |
| --- | --- | --- |
| Node >= 20 (>= 20.19 or >= 22.12 for the editor host; >= 22 for the headless browser tools) | test runner, smoke script, audio probe, the webdron editor host | `node -v`; the headless browser tools need the global `WebSocket` (Node 21: `--experimental-websocket`) |
| pnpm >= 11 | webdron workspace (webdron only) | `pnpm -v` |
| Chromium or Chrome | headless smoke test and audio timing probe | `chromium --version` |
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

1. Open <http://localhost:3000/> and click once in the page, or press a key.
   The browser keeps audio suspended until a real user gesture, and that
   gesture is what unlocks it.
2. Open the sidebar — the arrow button on the right edge of the window, or
   `Ctrl+B` — and click the gear (⚙) tab. Under **examples**, click the
   `foxy drums` chip (or `foxy live set`, `foxy synth`, `foxy controls`).
   Clicking a chip replaces the editor content with that example.
3. Put the caret on the `p1.play(...)` line and press `Ctrl+Enter` (or click ▶
   in the transport bar at the bottom). That evaluates the block at the caret
   and starts the sound. `Ctrl+Shift+Enter` (or ▶▶) evaluates the whole
   document.
4. Edit the drum block and evaluate it again, e.g.
   `p1.play("x.o-x.o-x.o-x.o-", {dur: 1/8})`. The voice is updated in place,
   not duplicated.
5. Try `foxy controls`: `foxy.status()`, `foxy.setBpm(150)`,
   `foxy.only("p1")`, `foxy.hush()`. **Ctrl+.** (or Ctrl+h, or the ■ button in
   the same bar) is webdron's stop-all: it silences the editor's patterns *and*
   Foxy's voices, the same key FoxDot and Strudel use.

Rules that bite:

- `p1.play("saw", [0, 3, 7])` is a pitched voice. `p1.play("saw")` alone is a
  *play string* of the letters `s`, `a`, `w`.
- webdron registers the waveform synths `sine`, `triangle`, `square` and
  `sawtooth` (aliases `sin`, `tri`, `sqr`, `saw`) plus `supersaw` (and a few
  more superdough sounds). A name like
  `pads` is a valid Foxy synth but is not registered there: the voice fails
  with a reported error (`sound pads not found! Is it loaded?`) until the host
  maps it.
- Play strings must be plain strings. Patch 2 of the series declares
  `p1..p9`, `p` and `foxy` as plain-string calls, so double quotes survive
  webdron's mini-notation compiler. Without that patch, single quotes
  (`p1.play('x.o-x.o-')`) always work.
- Tempo follows webdron's live `cps` (1 cycle = 4 beats). `foxy.setBpm(x)` is
  Foxy's own quantised tempo.
- **Phase follows the host transport.** Foxy's bar grid is anchored to the
  host's cycle grid (ADR 0005), so a Foxy downbeat and an editor pattern's
  downbeat are the same instant. If the host's grid *moves* — a tempo change,
  or a transport that starts or restarts — Foxy follows it (ADR 0006): the
  correction is the phase error within a bar, and the voices either move with
  the grid or join it and land on the downbeat, per the voice's re-lock policy
  (`foxy.setRelock("p1", {small: "join"})`).
  `foxy.transportPosition()` shows `{cycle, phase, cps, running, origin}`,
  `foxy.phaseLock` shows the decision the plugin took
  (`{locked, originAtLock, hostRunning}`) and `foxy.status().relock` shows the
  last correction. Without a running transport Foxy keeps its own origin.

**No sound?** Evaluate `foxy.audioStatus()`. It returns `null` until a Foxy
voice has been started (a block calling `p1.play(...)`); after that it must
report
`state: "running"`, a `currentTime` that keeps increasing, and an `orbit`
wired into webdron's master. A `currentTime` stuck near 0 means the audio
context never started — that is a browser/gesture problem, not a Foxy bug.

## C. Headless wiring check

Requires the webdron dev server running and Chromium installed:

```bash
npm run test:webdron
```

Overrides: `WEBDRON_URL`, `CHROME=/path/to/chromium`, `CDP_PORT`,
`FOXY_SMOKE_SOUND=1` (let the run be heard).

A run reports `schedulingVerified: true` only when the headless audio clock
advances. `false` is expected on machines with no audio device (headless
Chromium's `AudioContext` can report `running` while `currentTime` stalls).
It is wiring evidence, never audibility evidence — the last mile is human.

The smoke also starts webdron's transport itself (a webdron pattern evaluated
through the editor) and asserts the phase lock: that Foxy locked, that the
re-lock was reported, and that the two grids are within a tenth of a beat —
then changes the tempo and asserts it again. Both read `deltaBeats: 0`. It also
loads every example from its chip, evaluates it through the real editor path
and fails if one prints an error.

What the smoke cannot do is prove *audibility* — that is still a human in a
real browser: evaluate an editor pattern, start the transport, then evaluate
`foxy phase lock` — one kick, not two.

The run is muted, so it does not play in the room. `FOXY_SMOKE_SOUND=1` turns
the sound on, which proves nothing extra: the smoke's assertions are about
scheduling, never about sound.

## D. Audio timing probe (rendered timing, not audibility)

`npm run probe:audio` measures Foxy's live-coding timing against rendered
samples in the real webdron editor: tick cadence, clock origin, tempo and drift,
phase grid, onset pairing, re-locks, ADR 0004 stalls, and ADR 0006 joins.

Prerequisites: Node >= 22 (global `WebSocket`; Node 21 needs
`--experimental-websocket`), the webdron dev server on
`http://localhost:3000/`, and Chromium (`CHROME` optional; defaults to
`chromium`). It uses the CDP port on `CDP_PORT` (default `9350`) and refuses to
start if that port is already held by a stale probe browser.

```bash
npm run probe:audio                 # ~2.5 min, --seconds 60
node tools/audio-probe.mjs --seconds 8 --out /tmp/probe.json
```

Exit status is 1 when a check fails, 0 when stable. It prints every check with
its tolerance and a "What was not measured" section. The verdict names the
category **and** the first failing check (`VERDICT: tempo: <check>`), so it
cannot be read as "the tempo is broken" when the failing check is a tick
tolerance; the full list of failures is in the checks table.

`--simulate-frozen-sink` is the probe's own proof that the ADR 0006 check can
fail: it measures a sink that kept the audio origin it had before a re-anchor,
so every note after a re-anchor sounds that re-anchor's correction earlier than
the grid says. The re-anchor check then has to fail (it does, by the
correction), and the run exits 1.

**Honest-claims rule:** the probe is **timing evidence, not audibility**. Its
onsets are samples rendered inside the WebAudio graph on Foxy's superdough orbit
(before master gain and limiter) — the tap measures the graph, never the
output — so they are not sound at a speaker, and where there is no audio device
(a container, or a headless browser) there is nothing behind them at all.
Physical output latency and the last-mile audible check still belong to a human
in a real browser. `schedulingVerified`/timing numbers never prove that sound
came out of speakers.

## E. Standalone demos (no webdron)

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

## F. Shutting down

```bash
# Ctrl+C in the webdron dev-server terminal
git -C webdron status --short   # should stay clean
```

Do **not** run `pnpm run init` inside `webdron/`: it starts with `clear`,
which deletes `node_modules` and build artifacts before reinstalling. Use it
only for a fresh clone.

## G. Optional checkouts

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
| `tools/audio-probe.mjs` | audio timing probe (timing evidence, not audibility); page instrumentation is in `tools/audio-probe.instrument.js` |
| `demo/` | standalone browser demos |
| `examples/` | the editor examples (plain text, one per topic); the webdron patch series carries the same files, and `tools/check-examples.mjs` keeps them in sync |
| `tools/check-examples.mjs` | checks that the patch series and `examples/` agree |
| `docs/` | spec, live-coding contract, integration notes, publishing runbook |

See also: [`SPEC.md`](SPEC.md), [`LIVECODING.md`](LIVECODING.md),
[`WEBDRON-INTEGRATION.md`](WEBDRON-INTEGRATION.md),
[`PUBLISHING.md`](PUBLISHING.md), [`ROADMAP.md`](ROADMAP.md).
