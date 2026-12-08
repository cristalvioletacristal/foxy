# Foxy + webdron integration

This documents the integration path for Foxy with webdron/superdough.

## Chosen boundary

Foxy stays the **pattern/clock/player** layer. webdron/superdough stays the
**audio** layer.

Integration is a Foxy sink: `createSuperdoughSink(...)` maps each Foxy event to
one `superdough(value, deadline, hapDuration, cps, begin)` call.

This keeps FoxDot-style scheduling semantics in Foxy (`Clock`/`Scheduler`/`Player`)
and avoids coupling Foxy to webdron's graph runtime.

## What "Foxy + sd()" means

- **Foxy** is *not* based on Strudel/sd(). It is a FoxDot-style JS layer
  (players, patterns, play strings, TimeVars, beat clock) that emits events.
- **superdough** is the audio/sample backend (the same one webdron uses for
  sample playback and for Strudel-style `sd()` patterns).
- "Foxy + sd()" means: Foxy schedules the pattern logic; superdough makes the
  sound. They can run alongside webdron's own `sd()` because they share the
  same `AudioContext` and superdough backend.

## Contract

Input: Foxy event (from `Scheduler`/`Player`).

Output: superdough call:

- `value.s`: sample/sound name. For Foxy `synth === "play"` this is mapped via
  `DEFAULT_PLAY_SAMPLE_MAP` (e.g. `x -> bd`, `o -> sd`, `- -> hh`) unless
  disabled/overridden with `useDefaultSampleMap`/`sampleMap`.
- `value.n`: Foxy `sample` for play events.
- `value.speed`: Foxy `rate` for play events when not `1`.
- `value.note`: note name from `midinote` for pitched synth events.
- `value.freq`: fallback when no `midinote` is present.
- `value.gain` / `value.pan`: from `amp` / `pan`.
- `deadline`: `originAudio + event.seconds + beatsToSeconds(event.delay) + latency`.
- `hapDuration`: `beatsToSeconds(event.sus ?? event.dur)`.
- `cps`: cycles per second passed to superdough (default `clock.bpm / 60 / 4`,
  i.e. 1 cycle = 4 beats), can be a function for live tempo sync.
- `begin`: Foxy beat / beatsPerCycle.

## Why this fits webdron

webdron's own pattern bridge already terminates in the same primitive:

```js
superdough.superdough(val, t, hapDuration, cps, hap.whole?.begin.valueOf());
```

So Foxy can feed webdron's existing audio/sample stack without importing webdron
internals or modifying `webdron/`.

## Usage (standalone / host-side)

```js
import {Clock, Scheduler, Player, createSuperdoughSink} from "foxy";
import {superdough, getAudioContext} from "superdough"; // host-provided

const clock = new Clock({bpm: 120});
const audio = getAudioContext();
const scheduler = new Scheduler({
  clock,
  sink: createSuperdoughSink({
    superdough,
    getTime: () => audio.currentTime,
    clock,
    latency: 0.1,
    // sampleMap/useDefaultSampleMap/mapEvent optional
  }),
});

const bd = new Player("bd", {clock, scheduler});
bd.play("play", "x-o-", {dur: 0.5});

scheduler.start();
```

## Usage (inside webdron runtime)

```js
import {createWebdronBridge} from "foxy";
const bridge = createWebdronBridge({
  audioContext: core.ac,
  superdough,
  getCps: core.getCps, // live webdron cps
});
const bd = bridge.player("bd");
bd.play("play", "x-o-", {dur: 1/2});
bridge.scheduler.start();
```

## Real-audio test

- Standalone (no webdron build): `python3 -m http.server 4173 --bind 127.0.0.1` then open
  `http://127.0.0.1:4173/demo/standalone.html`.
- Webdron bridge demo (shares webdron runtime): run `pnpm --filter website dev` in
  `webdron/`, open webdron, then open
  `http://localhost:3000/@fs/home/violeta/git-repos/foxy/demo/webdron-bridge.html`.

## Gaps / next steps

- Tempo can be synced (`cps` function / `syncClockBpm`), but there is no
  Strudel-cycle/phase lock between Foxy scheduler and webdron scheduler.
- Pitched Foxy synth names are passed through as `s`; they only sound if the
  backend has that synth/sample name registered.
- No packaged ESM build/types/release metadata yet.
- Flok adapter is TODO (standalone Foxy should be embeddable there).
