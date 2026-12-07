# Foxy — v1 specification

Foxy is a FoxDot-style live-coding layer for JavaScript. It keeps FoxDot's
discrete event model and vocabulary, and renders through a pluggable sink so it
can sit on top of WebAudio (and later on webdron's graph engine). It does not
embed SuperCollider, Python, or a second audio engine.

**Status:** Phase 1. The pure event core is implemented and covered by the test
suite. Audio is not implemented yet. The core emits deterministic events; a sink
decides what to do with them.

## Goal

Give JavaScript users the FoxDot feel:

- players (`p1`, `bd`, …) that play and stop independently
- patterns that are infinite, lace nested values, and compose
- play strings (`"x-o-"`, `"x[--]o"`, `"x{-o}"`)
- a beat clock with bpm, meter, and bar-aware scheduling
- scales, roots, octaves, MIDI/frequency conversion
- `TimeVar`s (`var([0, 2], 4)`, `linvar`, `expvar`)

## Non-goals for v1

- Python's `>>` syntax or a Python parser. Foxy uses JavaScript method calls.
- FoxDot IDE, REPL, UDP/OSC/SuperCollider transport, MIDI, FoxDot sample banks.
- 1:1 SuperCollider synth/effect parity. Foxy emits events; sound design is a
  separate backend concern.
- Full generator-pattern library. v1 covers the container/sequence core below.

## Public API

```js
import {Clock, Scheduler, Player, P, PGroup, parsePlayString, Scale, midi, midiToFreq, V} from "foxy";

const clock = new Clock({bpm: 120, meter: 4});
const scheduler = new Scheduler({clock, sink: (event) => {}});

const p1 = new Player("p1", {clock, scheduler});
p1.play("pads", [0, 2, 4], {dur: 0.5, scale: "major", oct: 5});

const bd = new Player("bd", {clock, scheduler});
bd.play("play", "x-o-", {dur: 0.5});
```

`Player#play(synth, value, options)`:

- `synth`: string name (`"pads"`, `"play"`, …). The core does not validate it
  against a synth registry; a sink/backend does.
- `value`: a number, array, `Pattern`, `PGroup`, or play string.
- `options`: `dur`, `sus`, `amp`, `oct`, `root`, `scale`, `rate`, `pan`,
  `sample`, `delay`, plus effect/backend options such as `room` or `verb`. Each
  may be a scalar, array, `Pattern`, or `TimeVar`. Unknown options are resolved
  per event and passed through to the sink.

`Player#stop()` stops at the next scheduled step. `Player#reset()` clears the
player state so it can be reused.

`P(...)` mirrors FoxDot:

```js
P([0, 1, 2])      // Pattern
P(0, 2, 4)        // PGroup (simultaneous values)
P("x-o-")         // parsed play string
P([0, 1, 2]).add(7).rotate(1)
```

## Supported pattern surface (v1)

- construction from arrays, scalars, strings, nested arrays
- infinite modular indexing, negative indices
- nested `Pattern` lacing (`P([0, 1, 2, [3, 4]])` → `0,1,2,3,0,1,2,4,…`)
- `PGroup` for chords/simultaneous values
- methods: `add`, `sub`, `mul`, `div`, `floorDiv`, `mod`, `pow`, `pipe`,
  `zip`, `rotate`, `palindrome`, `mirror`, `stutter`, `every`, `trim`,
  `loop`, `shuffle`, `replace`, `map`, `asGroup`, `getitem`
- `playString`: `parsePlayString` parses `()`, `[]`, `{}`, `<>`, `||` (see
  `FOXDOT-PARITY.md`)
- `PRand` seeded random source for `{}` and `P*`

Arithmetic is method-based because JavaScript cannot overload `+`. Methods also
work element-wise with patterns (`p.add(P([0, 1]))`).

## Clock and scheduling contract

- Beats are the canonical musical time. `Clock#now()` returns beats measured
  from the clock's creation; `Clock#timestamp` is seconds from that origin.
- `Clock#beatsToSeconds(beat)` and `Clock#secondsToBeats(sec)` are linear.
- `Scheduler#tick(nowSeconds)` schedules all events whose beat is before
  `nowSeconds + lookahead` (default 0.1 s). `nowSeconds` is clock-relative. It
  never emits an event twice and never rewinds.
- `Scheduler#start()`/`stop()` drive `tick()` with `setInterval` for browser
  hosts; tests should call `tick()` directly.
- Each event contains at least:

```js
{
  player: "p1",
  synth: "pads",
  beat: 4,
  seconds: 1.25,    // seconds from this clock's origin
  dur: 0.5,        // beats
  sus: 1,          // beats
  amp: 1,
  degree: 2,
  oct: 5,
  root: 0,
  scale: [0, 2, 4, 5, 7, 9, 11],
  midinote: 64,
  freq: 329.6275569128699,
  rate: 1,
  pan: 0,
  sample: 0,
  delay: 0
}
```

For `synth === "play"`, `degree` is the sample character and `freq`/`midinote`
are `null`.

## Error model

- Invalid play strings throw `PlayStringError` with the offending input and
  bracket position.
- Unknown scale names throw `TypeError` listing valid names; an empty scale
  array throws `RangeError`.
- Arithmetic on non-pattern values follows JavaScript (`NaN` stays `NaN`).
  Division by zero mirrors FoxDot and yields `0`.
- `Clock` rejects non-finite bpm, meter, or lookahead.

## Test scenarios (v1 gate)

1. `P([0,1,2])[0..7]` cycles; negative index works.
2. Nested lacing matches FoxDot's oracle fixture.
3. `PGroup` values stay grouped and chord events share a beat.
4. Arithmetic laces by raw length (oracle fixture).
5. `pipe`/`zip`/`rotate`/`palindrome` match oracle fixtures.
6. Play strings parse `()`, `[]`, `{}`, `<>`, `||` without silent fallbacks.
7. `midi()` matches FoxDot for major/minor, octaves, microtones, and roots.
8. `TimeVar` selects values by beat and respects `dur`; `linvar` interpolates.
9. `Clock` conversions are exact and reject invalid configuration.
10. Scheduler emits each event exactly once and at the right beat.
11. A player's events advance by `dur` and resolve per-event attributes.
12. `stop()` stops at the next step; `reset()` makes a player replayable.

## Integration boundary (later phases)

A WebAudio sink converts an event into a node/voice. A webdron bridge maps
`synth` names to webdron signals and reuses its engine/crossfade behavior.
Neither is part of this package's core; Foxy must not import webdron yet.

## Rollout

Pure ESM package, no runtime dependencies, Node's built-in test runner. No
changes to `FoxDot/`, `sc3-plugins/`, or `webdron/` in this phase.
