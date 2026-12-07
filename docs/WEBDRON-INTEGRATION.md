# Foxy + webdron integration

This documents the minimal integration path added after Foxy core v1.

## Chosen boundary

Foxy stays the **pattern/clock/player** layer. webdron/superdough stays the
**audio** layer.

Integration is a Foxy sink: `createSuperdoughSink(...)` maps each Foxy event to
one `superdough(value, deadline, hapDuration, cps, begin)` call.

This keeps FoxDot-style scheduling semantics in Foxy (`Clock`/`Scheduler`/`Player`)
and avoids coupling Foxy to webdron's graph runtime.

## Contract

Input: Foxy event (from `Scheduler`/`Player`).

Output: superdough call:

- `value.s`: sample/sound name. For Foxy `synth === "play"` this is the sample
  character (`x`, `o`, ...). Otherwise it is the Foxy synth name (alias-mapped
  for common drums).
- `value.n`: Foxy `sample` for play events.
- `value.speed`: Foxy `rate` for play events when not `1`.
- `value.note`: note name from `midinote` for pitched synth events.
- `value.freq`: fallback when no `midinote` is present.
- `value.gain` / `value.pan`: from `amp` / `pan`.
- `deadline`: `originAudio + event.seconds + beatsToSeconds(event.delay) + latency`.
- `hapDuration`: `beatsToSeconds(event.sus ?? event.dur)`.
- `cps`: cycles per second passed to superdough (default `clock.bpm / 60 / 4`,
  i.e. 1 cycle = 4 beats).
- `begin`: Foxy event beat, passed through.

## Why this fits webdron

webdron's own pattern bridge already terminates in the same primitive:

```js
superdough.superdough(val, t, hapDuration, cps, hap.whole?.begin.valueOf());
```

So Foxy can feed webdron's existing audio/sample stack without importing webdron
internals or modifying `webdron/`.

## Usage (host-side)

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
  }),
});

const bd = new Player("bd", {clock, scheduler});
bd.play("play", "x-o-", {dur: 0.5});

scheduler.start();
```

## Gaps / next steps

- No built-in webdron package wiring yet (host must import/provide superdough).
- Pitched Foxy synth names are passed through as `s`; they only sound if the
  backend has that synth/sample name registered.
- No BPM/cps live-sync object; sink computes default cps from the clock at creation.
- No per-event gain envelope beyond `sus`/`gain`; FoxDot effect params are passed
  through but only meaningful when superdough understands them.
- A deeper webdron bridge could expose Foxy as a webdron source node/control,
  but that would require touching `webdron/` and should be designed against its
  graph/bind lifecycle.
