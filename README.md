# Foxy

FoxDot-style live coding for JavaScript, built on a tiny beat clock and a
pluggable event sink. Foxy keeps the parts of FoxDot that shape how you write
music — players, lacing patterns, play strings, scales, and `TimeVar`s — without
embedding Python, SuperCollider, or a second audio engine.

The core is pure ESM with no runtime dependencies. A sink turns events into
WebAudio notes; a webdron bridge can be added later.

## Status

Phase 1 is implemented and tested: patterns, play strings, scales, clock,
scheduler, `TimeVar`, and players. Audio rendering is deliberately outside this
package.

## Quick start

```js
import {Clock, Scheduler, Player} from "foxy";

const clock = new Clock({bpm: 120, meter: 4});
const scheduler = new Scheduler({
  clock,
  sink: (event) => {
    // event.beat is musical time; event.seconds is relative to clock start.
    console.log(event.player, event.synth, event.degree, event.freq ?? "");
  },
});

const p1 = new Player("p1", {clock, scheduler});
p1.play("pads", [0, 2, 4], {dur: 0.5, oct: 5, scale: "major"});

const bd = new Player("bd", {clock, scheduler});
bd.play("play", "x-o-", {dur: 0.5});

// Browser host: start the lookahead loop. Tests call scheduler.tick() directly.
scheduler.start();
```

`Player` registers itself with the scheduler. `p1.stop()` stops at the next
step; `p1.reset()` clears the player so it can be reused.

## Patterns

```js
import {P, PGroup, PRand, parsePlayString} from "foxy";

P([0, 1, 2])                 // cycles forever
P(0, 2, 4)                   // PGroup: simultaneous values (a chord)
P([0, 1, 2, [3, 4]])         // laced: 0,1,2,3, 0,1,2,4, ...
P([0, 1, 2]).add(7).rotate(1)

P("x-o-")                    // play string
parsePlayString("x[--]o-")   // [] sub-hits
parsePlayString("x{-o}")     // {} random choice
```

JavaScript cannot overload operators, so arithmetic and composition use
methods: `.add()`, `.sub()`, `.mul()`, `.div()`, `.pipe()`, `.zip()`. Free
functions such as `add(a, b)` and `pipe(a, b)` are also exported.

## Scales and time

```js
import {Scale, midi, midiToFreq, V} from "foxy";

midi(Scale.major, 5, 0);      // 60
midiToFreq(69);               // 440

const cutoff = V([200, 800], 4);        // changes every 4 beats
const fade = V.lin([0, 1], 8);          // linear interpolation
const wobble = V.exp([100, 1000], 4);   // exponential-ish interpolation
```

Use a `TimeVar` anywhere an option accepts a pattern:

```js
p1.play("pads", [0, 2], {dur: 0.5, amp: V([0.2, 0.8], 8, {clock})});
```

`V()` falls back to a module-level default clock; pass `{clock}` or call
`setDefaultClock(clock)` when you use a custom clock.

## Event contract

Each event is a plain object:

```js
{
  player: "p1",
  synth: "pads",
  beat: 4,
  seconds: 1.25,       // seconds from this clock's origin
  dur: 0.5,            // beats
  sus: 1,              // beats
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

Effect/backend options (`room`, `verb`, `lpf`, …) are resolved per event and
passed through. For `synth === "play"`, `degree` is the sample character and
`midinote`/`freq` are `null`.

## Verification

```bash
npm test
```

The suite uses Node's built-in test runner and compares pattern, play-string,
scale, and `midi()` behaviour against fixtures extracted from the vendored
FoxDot source:

```bash
python3 tools/extract-fixtures.py
```

This script only reads `FoxDot/`.

## Documents

- `docs/SPEC.md` — v1 contract and error model.
- `docs/FOXDOT-PARITY.md` — what is copied, changed, and not implemented.

## Non-goals for v1

Python `>>` syntax, the FoxDot IDE, OSC/SuperCollider transport, MIDI, FoxDot
sample banks, and 1:1 SuperCollider synth/effect parity. `FoxDot/`,
`sc3-plugins/`, and `webdron/` are untouched by this package.
