# Foxy + webdron integration

This documents how Foxy runs inside webdron. Changes inside `webdron/` are
limited to adding Foxy support.

## Chosen boundary

Foxy stays the **pattern/clock/session** layer. webdron/superdough stays the
**audio** layer.

```
webdron editor (Ctrl+Enter)
        │  evaluates JS with `foxy` in scope
        ▼
FoxySession  ── clock, scheduler, player registry, quantization, errors
        │  events
        ▼
createSuperdoughSink  ── superdough(value, deadline, hapDuration, cps, begin)
        │
        ▼
webdron AudioContext / sample loader
```

`foxy(...)` is installed as a global by the webdron plugin. webdron's evaluator
accepts it because it treats `name in globalThis` as known and its `with(scope)`
proxy falls through to real globals.

## What "Foxy + sd()" means

- **Foxy** is *not* based on Strudel/sd(). It is a FoxDot-style JS layer
  (players, patterns, play strings, TimeVars, beat clock) that emits events.
- **superdough** is the audio/sample backend (the same one webdron uses for
  sample playback and for Strudel-style `sd()` patterns).
- "Foxy + sd()" means: Foxy schedules the pattern logic; superdough makes the
  sound. They can run alongside webdron's own `sd()` because they share the
  same `AudioContext` and superdough backend.

The plugin takes `ac` from `@webdron/core` and binds it with
`superdough.setAudioContext(ac)`. Importing bare `superdough` from a plugin can
resolve to a separate module instance; without this step `getAudioContext()`
would create a second, silent context whose clock is not webdron's transport.

webdron also replaces superdough's direct destination connection: every
producer has to reach `masterOutput` (master gain → limiter → speakers). Its
own `sd()` patterns do this through an orbit; Foxy calls superdough directly, so
the plugin reserves an orbit with `core.nextOrbitNumber()` and wires it with
`core.sdcontroller.getOrbit(orbit).output.connect(core.masterOutput)`. Without
this last metre, Foxy schedules correctly but is silent.

## How webdron is patched into this repository

webdron is not vendored here and this repository does not carry a modified
copy of it. The changes webdron needs in order to host Foxy live in
[`patches/webdron/`](../patches/webdron/README.md) as a patch series over a
pinned upstream commit, and `tools/setup-webdron.sh` builds the checkout:

```bash
tools/setup-webdron.sh
cd webdron && pnpm install && pnpm build:core && pnpm dev
```

Four of the six patches touch webdron's core and are written to be
upstreamable on their own: a host may allocate a superdough orbit, and a
host may declare calls that take plain strings. The other two add the Foxy
editor integration itself.

## Try it in the editor (2 minutes)

1. Start webdron: `tools/setup-webdron.sh`, then `cd webdron && pnpm install && pnpm build:core && pnpm dev`, open `http://localhost:3000/`.
2. Click once in the page or press a key. Browsers keep audio suspended until a
   real user gesture, and that gesture is what unlocks it.
3. Open the sidebar (the arrow button on the right edge of the window, or
   `Ctrl+B`), click the gear (**⚙**) tab and click the **foxy drums** chip
   under **examples** (or **foxy live set**). Clicking a chip replaces the
   editor content with that example.
4. Press `Ctrl+Shift+Enter` to evaluate the whole document, or put the cursor in
   one blank-line-separated block and press `Ctrl+Enter`. Only that voice is
   evaluated.
5. Change the drum block and evaluate it again:
   `p1.play("x.o-x.o-x.o-x.o-", {dur: 1/8})`. The set keeps running; the
   player is updated in place, not duplicated.
6. **foxy controls** has `foxy.status()`, `foxy.setBpm(150)`, `foxy.only("p1")`,
   `p1.play(...)` and `foxy.hush()` blocks to try while playing.
7. If you hear nothing, evaluate `foxy.audioStatus()`. It returns `null` until
   a Foxy voice has been started (a block calling `p1.play(...)`); after that
   it should report
   `state: "running"`, a `currentTime` that keeps increasing and the `orbit`
   wired into webdron's master.

The headless equivalent is `npm run test:webdron` (requires the dev server and
Chromium). It checks the plugin installs, one player survives re-evaluation,
`foxy(name)` is memoized, `foxy.player(name)` returns the session player,
`foxy.player`/`foxy.only`/`foxy.stop` work through the editor compiler with
plain-string voice names, Foxy has a routed orbit, the example chips are
present, a pitched voice starts, `setcps(1)` reaches 240 bpm, a bad facade call
reaches `foxy.status().lastError`, and no unexpected page exception fires. When the
headless audio clock advances it also requires the first player to emit events
(`schedulingVerified: true`).

Headless Chromium may have no audio device: its `AudioContext` can report
`running` while `currentTime` stalls around 0.04 s. In that case the test says
`schedulingVerified: false` and asks for the audible manual check above; it does
not pretend to have heard anything. A running clock and `schedulingVerified`
still prove scheduling and routing, not audibility — the last mile is human.

## Usage (inside webdron)

Open webdron, click once in the page to unlock the audio, then evaluate blocks
in the editor:

```js
p1.play("x.o-x.o-", {dur: 1/4})              // one player, chars pick samples
p2.play("saw", [0, 3, 5, 7], {dur: 1/4, oct: 4})

// Re-evaluate a line to update that voice. It keeps playing; no duplicate.
p1.play("x..ox..o", {dur: 1/4})

foxy.stop("p1")     // graceful, before the next step
foxy.hush()         // silence everything now
foxy.only("p1")     // keep one voice
foxy.status()       // {running, bpm, beat, bar, players, lastError}
foxy.audioStatus()  // {state, currentTime, sampleRate, orbit}
```

`foxy("drums")` is memoized: two calls return the same facade, and the underlying
`session.voice("drums")`/`session.player("drums")` is always the same playing
voice. The name is a voice label, not a sample name. Once audio has started,
`foxy.player("drums")` returns the raw `Player`; before that it throws because
the session does not exist yet.

FoxDot-style globals are also installed: `p1..p9` and `p("name")`.

```js
p1.play("saw", [0, 3, 7], {dur: 1/4, oct: 4})
p2.play("x.o-x.o-", {dur: 1/4})
```

### Drums are play strings

`p1.play("x.o-x.o-")` is one drum machine. Each character selects a sample;
the player name does not. Defaults: `x` kick, `o` snare, `-` closed hat,
`=` open hat, `*` clap, `#` crash, `~` ride cymbal. `.` is a rest (whitespace
is also accepted for FoxDot compatibility).

```js
p1.play("x...x...x...x...")   // kick on every beat, rest elsewhere
p2.play("..o...o...o...o.")   // snare on 2 and 4
p3.play("-.-.-.-.-.-.-.-.")   // eighth-note hats
p4.play("x.o-x.o-")           // all of it in one player
```

Use separate players when each row needs different `amp`, `rate` or effects.
Use a synth name plus note values for pitched voices: `p2.play("saw", [0, 3, 7])`.

Tempo follows webdron's live `cps` (`1 cycle = 4 beats`) on the tempo event
(`onTempoChange`); a 250 ms poll is only the fallback for a build without it.
The Foxy clock is beat-continuous, so a tempo change never jumps the playhead.
Foxy's own quantized tempo API is available too:

```js
foxy.setBpm(140)                 // next bar
foxy.setBpm(140, {at: "now"})    // immediate, beat-continuous
```

### Synth names in webdron

Foxy passes a pitched synth name through as superdough's `s`. webdron registers
`sine`, `triangle`, `square`, `sawtooth` (aliases `sin`, `tri`, `sqr`, `saw`)
and `supersaw` (and a few more superdough sounds). Names like `pads` are valid
Foxy synth names but are not
registered in webdron, so the voice fails with a reported error (`sound pads
not found! Is it loaded?`) instead of sounding; use a waveform name in the
examples while testing.

### Play argument shapes

```js
p1.play("x.o-x.o-", {dur: 1/4})                     // synth "play" (drums)
p1.play("play", "x.o-x.o-", {dur: 1/4})             // explicit
p2.play("saw", [0, 3, 7], {dur: 1/4})               // explicit synth + value
```

The short form is only for `play` strings. `play("saw")` is a play string of
the characters `s`, `a`, `w`; use `play("saw", [...])` for the synth. The same
normalization lives in `session.voice(name)`, so the short form is not
webdron-only. Raw `Player#play(synth, value, options)` remains explicit.

### Double quotes and the webdron compiler

webdron turns every double-quoted string into mini-notation (`sd("bd*4")`)
before user code runs. A Foxy play string is *not* mini-notation, so the plugin
declares its globals up front:

```js
// packages/website/plugins/foxy.client.js
import {registerPlainStringCall} from "@webdron/core";
for (const name of ["p1", "p2", /* … */ "p", "foxy"]) registerPlainStringCall(name);
```

`registerPlainStringCall(object, method = "play")` marks `object(...)` and
`object.method(...)` as taking plain strings. That covers `p1.play("x.o-x.o-")`
and the voice name in `foxy("drums").play(...)`. The `foxy` facade's other
voice-name methods are registered explicitly too:

```js
registerPlainStringCall("foxy", "player");
registerPlainStringCall("foxy", "stop");
registerPlainStringCall("foxy", "only");
registerPlainStringCall("foxy", "setQuantise");
registerPlainStringCall("foxy", "setRelock");
```

Without those, an editor block such as `foxy.only("p1")` receives a lazy
mini-notation pattern instead of `"p1"` and can hush the wrong voices.

Without it, Foxy receives a Strudel `Pattern` instead of a string and the
facade reports `TypeError: voice.play() needs a non-empty synth name or play
string` through `session.reportError`. If you are outside this checkout, single
quotes work with no core change at all (`p1.play('x.o-x.o-')`), because webdron
leaves single-quoted text alone.

## Implementation files

| File | Purpose |
| --- | --- |
| `patches/webdron/0001-*.patch` | webdron core: export the orbit counter so a host can allocate one. |
| `patches/webdron/0002-*.patch` | webdron core: `registerPlainStringCall()` so a host can declare calls that take literal strings. |
| `patches/webdron/0003-*.patch` | webdron website: the Foxy Nuxt plugin and the `@foxy` alias / `server.fs.allow`. |
| `patches/webdron/0004-*.patch` | webdron website: the ten `foxy-*` editor examples (the files live in Foxy's `examples/`, and this patch carries the same text). |
| `patches/webdron/0005-*.patch` | webdron core: `transportPosition()`, `getCps()`, `onTempoChange()` — a host reads and follows the transport. |
| `patches/webdron/0006-*.patch` | webdron core: `onSilence()` — a host hears when the editor stops everything. |
| `packages/core/compile.mjs` | `registerPlainStringCall()` seam so host globals receive literal strings. |
| `packages/website/plugins/foxy.client.js` | Creates one `FoxySession`, installs `foxy`/`p1..p9`, registers their plain-string calls, routes its orbit, follows cps. |
| `packages/website/nuxt.config.ts` | Vite alias `@foxy` → Foxy `src` and `server.fs.allow` for the enclosing repo. |
| `packages/website/examples/foxy-*.txt` | Auto-discovered editor examples (carried by patch 4 from Foxy's `examples/`): characters, controls, drums, live set, patterns, phase lock, quantise, relock, synth, timevar. |
| `src/session.js` | `FoxySession`: registry, quantization, lifecycle, errors. |
| `src/sinks/superdough.js` | Event → superdough mapping and timing. |

The alias defaults to `../../../src` (this checkout is nested inside the Foxy
repo) and can be overridden with `FOXY_SRC=/path/to/foxy/src`.

## Contract (event → superdough)

- `value.s`: sample/sound name. For Foxy `synth === "play"` this is mapped via
  `DEFAULT_PLAY_SAMPLE_MAP` (e.g. `x -> bd`, `o -> sd`, `- -> hh`) unless
  disabled/overridden with `useDefaultSampleMap`/`sampleMap`.
- `value.n`: Foxy `sample` for play events.
- `value.speed`: Foxy `rate` for play events when not `1`.
- `value.note`: note name from `midinote` for pitched synth events.
- `value.freq`: fallback when no `midinote` is present.
- `value.gain` / `value.pan`: from `amp` / `pan`.
- `deadline`: `originAudio + event.seconds + delayDuration` (the event's musical time; no latency term).
- `hapDuration`: `clock.beatDuration(event.sus ?? event.dur, event.beat)`.
- `cps`: cycles per second passed to superdough (default `clock.bpm / 60 / 4`,
  i.e. 1 cycle = 4 beats), can be a function for live tempo sync.
- `begin`: Foxy beat / beatsPerCycle.

Durations use the tempo segment active at the event's beat; a tempo change does
not stretch or compress already-scheduled notes.

## Real-audio test

With the webdron dev server running (`cd webdron && pnpm dev`):

```bash
npm run test:webdron
```

It launches headless Chromium, loads webdron, starts audio, plays and
re-evaluates a Foxy player, follows a `setcps(1)` tempo change, and exits
non-zero on failure. Override `WEBDRON_URL`, `CHROME` or `CDP_PORT` as needed.

Manual check: play a Foxy pattern and an `sd()` pattern together; change webdron
tempo and confirm both stay aligned without a Foxy playhead jump.

Confirmed working in a real browser on 2026-12-09: the four examples sound, and
re-evaluating a block updates that voice in place. Headless runs still cannot
prove audibility; treat a `schedulingVerified: true` run as wiring evidence
only.

## Standalone / other hosts

`createSession()` is host-agnostic. `createFoxyRuntime` and
`createWebdronBridge` are thin adapters over it for scripts and older demos.
The core still does not import webdron:

```js
import {Clock, createSession, createSuperdoughSink} from "foxy-live";

const clock = new Clock({bpm: 120});
const session = createSession({
  clock,
  sink: createSuperdoughSink({superdough, getTime, clock}),
});
```

## Gaps / next steps

- Phase lock: Foxy's bar grid is anchored to the host's cycle grid when the
  transport is running (ADR 0005), and it *follows* the grid when the host's
  grid moves — a tempo change, a transport that starts or restarts (ADR 0006).
  The correction is measured, never copied from the host's origin.
- The `small` default of the re-lock (does a sub-bar correction move the voices
  with the grid, or join the downbeat?) is still open: issue #2.
- Pitched Foxy synth names are passed through as `s`; they only sound if the
  backend has that synth/sample name registered.
- No packaged ESM build or type definitions yet.
- Flok adapter is TODO (standalone Foxy should be embeddable there).
