# Foxy — specification

Foxy is a FoxDot-style live-coding layer for JavaScript. It keeps FoxDot's
discrete event model and vocabulary, and renders through a pluggable sink so it
can sit on top of WebAudio (and webdron's superdough backend). It does not embed
SuperCollider, Python, or a second audio engine.

**Status:** v0.4.0 is released; the re-lock that follows a moving host grid
(ADR 0006) is on `main` and not yet released. The event core, the live `FoxySession`, and the `voice` live
facade are implemented and covered by the test suite. Audio rendering is still a
sink concern; the bundled webdron plugin wires the sink to superdough.

## Goal

Give JavaScript users the FoxDot feel:

- players (`p1`, `bd`, …) that play and stop independently
- patterns that are infinite, lace nested values, and compose
- play strings (`"x.o-x.o-"`, `"x[--]o"`, `"x{-o}"`), with `.` or whitespace as a rest
- a beat clock with bpm, meter, and bar-aware scheduling
- scales, roots, octaves, MIDI/frequency conversion
- `TimeVar`s (`V([0, 2], 4)`, `linvar`, `expvar`, `sinvar`)

## Non-goals for v0.4

- Python's `>>` syntax or a Python parser. Foxy uses JavaScript method calls.
- FoxDot IDE, REPL, UDP/OSC/SuperCollider transport, MIDI, FoxDot sample banks.
- 1:1 SuperCollider synth/effect parity. Foxy emits events; sound design is a
  separate backend concern.
- Strudel-backed pattern algebra, Flok, collab sync, or a second scheduler.
  The *phase* lock to a host grid is not a second scheduler: it is one clock
  origin (ADR 0005, `new Clock({origin})`).
- Full generator-pattern library. v0.4 covers the container/sequence core below.

## Public API

```js
import {createSession, Clock, Scheduler, Player, P, PGroup, parsePlayString, Scale, midi, midiToFreq, V} from "foxy-live";

// Recommended host API: one long-lived session per performance.
const session = createSession({sink: (event) => {}, bpm: 120});
session.start();

const p1 = session.voice("p1");
const p2 = session.voice("p2");
p1.play("x.o-x.o-", {dur: 0.5});              // synth "play" (drums)
p2.play("saw", [0, 3, 7], {dur: 0.5});        // explicit synth + notes

const drums = session.voice("drums");
drums.play("x.o-x.o-", {dur: 0.5});
session.play("drums", "play", "x.o-x.o-", {dur: 0.5}); // explicit Player#play form

// Low-level API (standalone scripts, tests, custom hosts).
const clock = new Clock({bpm: 120, meter: 4});
const scheduler = new Scheduler({clock, sink: (event) => {}});

const lowLevel = new Player("p1", {clock, scheduler});
lowLevel.play("pads", [0, 2, 4], {dur: 0.5, scale: "major", oct: 5});
```

`FoxySession` (`docs/LIVECODING.md`) is the identity/lifecycle layer: it owns the
clock, scheduler, name → `Player` registry, sink, quantization policy and error
routing. Adapters such as `createFoxyRuntime` and `createWebdronBridge` are thin
wrappers over it and must not keep their own registries.

`Player#play(synth, value, options)`:

- `synth`: string name (`"pads"`, `"play"`, …). The core does not validate it
  against a synth registry; a sink/backend does.
- `value`: a number, array, `Pattern`, `PGroup`, or play string. In a play
  string each character selects a sample (`x` kick, `o` snare, `-` closed hat,
  `=` open hat, …); `.` (and whitespace) is a rest. A player name is only a
  voice label and never selects a sample. A plain options object here is
  rejected instead of being treated as a pattern.
- `options`: `dur`, `sus`, `amp`, `oct`, `root`, `scale`, `rate`, `pan`,
  `sample`, `delay`, plus effect/backend options such as `room` or `verb`. Each
  may be a scalar, array, `Pattern`, or `TimeVar`. Unknown options are resolved
  per event and passed through to the sink. A few are policies rather than
  sound options, and never reach the sink:

  | Option | What it is |
  | --- | --- |
  | `quantise` | where *this* update is heard (one call only) |
  | `update-quantise` | the sticky policy: where later updates are heard |
  | `relock-when` | when the voice joins a new grid: "now" \| "bar" \| "step" |
  | `relock-phase` | whether it keeps its place in the pattern: "preserve" \| "restart" |
  | `relock-small` | what a sub-bar correction does: "shift" \| "join" |

  The re-lock policy may also be written nested (`relock: {small: "join"}`);
  both forms are accepted, and neither reaches the sink.

  The policy options are flat and dashed, like the other options, so they read
  the same way in a voice declaration. (A dashed key needs quotes in the
  source: `{"relock-small": "join"}`.) The same policies are settable at
  runtime with `voice.setQuantise(policy)` and `voice.setRelock(policy)`.

`session.voice(name)` is the live-facing handle. Its short form
`voice.play(value, options)` uses synth `"play"`; `voice.play(synth, value,
options)` remains explicit. The facade delegates to the same `Player`, so it
does not add a second scheduler entry. An empty or non-string first argument
throws `TypeError`.

`Player#stop()` stops at the next scheduled step. `Player#reset()` clears the
player state so it can be reused.

`P(...)` mirrors FoxDot:

```js
P([0, 1, 2])      // Pattern
P(0, 2, 4)        // PGroup (simultaneous values)
P("x.o-x.o-")     // parsed play string
P([0, 1, 2]).add(7).rotate(1)
```

## Supported pattern surface

- construction from arrays, scalars, strings, nested arrays
- infinite modular indexing, negative indices
- nested `Pattern` lacing (`P([0, 1, 2, [3, 4]])` → `0,1,2,3,0,1,2,4,…`)
- `PGroup` for chords/simultaneous values
- methods: `add`, `sub`, `mul`, `div`, `floorDiv`, `mod`, `pow`, `pipe`,
  `zip`, `rotate`, `palindrome`, `mirror`, `stutter`, `every`, `trim`,
  `loop`, `shuffle`, `replace`, `map`, `asGroup`, `getitem`
- `playString`: `parsePlayString` parses `()`, `[]`, `{}`, `<>`, `||` (see
  `FOXDOT-PARITY.md`)
- `PRand` seeded random source for `{}`; `randomPattern(values, options)` is the
  helper over it

Arithmetic is method-based because JavaScript cannot overload `+`. Methods also
work element-wise with patterns (`p.add(P([0, 1]))`).

## Clock and scheduling contract

- Beats are the canonical musical time. `Clock#now()` returns beats measured
  from the clock's origin; `Clock#timestamp` is seconds from it. The origin
  defaults to the moment the clock was created. `new Clock({origin})` anchors
  musical zero to a host's grid instead: the audio time that maps to the host's
  cycle 0 *at the current tempo* (a later tempo change moves it while the cycle
  phase stays exact), which is how a host phase-locks Foxy
  (ADR [0005](adr/0005-host-phase-lock.md)). `createSession`, `createFoxyRuntime`
  and `createWebdronBridge` accept the same `origin` option and forward it.
  An origin later than `time()` throws `RangeError`, and a constant offset on
  `time` does **not** move the origin: `timestamp` is `time() - origin`, so the
  offset cancels.
- Tempo is a piecewise map of `(startBeat, startSeconds, bpm)` segments, not a
  single linear factor. `Clock#beatsToSeconds(beat)` and
  `Clock#secondsToBeats(sec)` use the segment covering that position, so
  `Clock#now()` is continuous across tempo changes and never jumps.
- `Clock#beatDuration(beats, atBeat = now())` converts a *duration* using the
  tempo active at `atBeat`. Use it for audio durations; `beatsToSeconds()` is an
  absolute position conversion and only equals a duration while tempo is
  constant.
- `clock.bpm = x` applies immediately and beat-continuously (safe for external
  cps followers). `clock.scheduleBpm(x, {at})` and `session.bpm = x` default to
  the next bar; a numeric beat in the past throws instead of silently moving.
- `Scheduler#tick(nowSeconds)` schedules all events whose beat is before
  `nowSeconds + lookahead` (default 0.1 s). `nowSeconds` is clock-relative. It
  never emits an event twice and never rewinds.
- `Scheduler#tick()` isolates players: a throwing player is reported and cannot
  starve the rest of the set (see `LIVECODING.md` for the quarantine policy).
- A step may be late by at most **its own length** (the duration of that step).
  A step later than that has already overlapped the next one, so it is dropped
  instead of played late. The rule is judged **per step**, with that step's own
  duration, so a pattern with varying durations is judged correctly and a tick
  with nothing due never resolves a duration (a generator's randomness is not
  consumed by an idle tick). A gap longer than a bar skips the backlog and keeps
  the phase. `lateGrace` caps the per-step window (in seconds, so it follows the
  tempo and can only tighten it); `resumeAfter` is the gap after which the
  backlog is skipped.
- `Scheduler#start()`/`stop()` drive `tick()` from an injectable **tick source**:
  a function that takes a callback and returns an unsubscribe function. The
  default wraps `setInterval` (25 ms); `createSession({tickSource})` forwards a
  host's clock (even to an injected scheduler), and `stop()`/`dispose()` call the
  unsubscribe. Tests may call `tick()` directly.
- `createFoxyRuntime()` and `createWebdronBridge()` accept the same
  `tickSource`, `lateGrace` and `resumeAfter` options and pass them to the
  session, so a host using the documented adapters is not stuck with a
  throttled `setInterval`.
- A **host grid** can be adopted and followed. `Clock#reanchor(origin)` moves
  the grid: the tempo map is relative to the origin, so moving it moves every
  beat's audio time with it and the players follow. `Scheduler#rebase(delta)`
  moves the scheduler's baseline into the new domain, and the sink reads the
  clock's origin live, so nothing is left on the old grid.
  `session.reanchor(origin, options)` does all of it for a session and reports
  what it did (`status().relock`, the `relock` event). A correction smaller than
  a beat is a *shift*: the voices move with the grid. A bigger one makes the
  voices *join* the new bar grid — the policy says when (`when`: "bar" |
  "step" | "now") and whether the pattern keeps its place (`phase`: "preserve" |
  "restart"), per voice and per session, like `quantise` (ADR 0006).
- **The correction is measured, not copied.** `session.alignTo({origin, rate,
  at})` compares the session's beat with a reference grid — the audio time of
  its beat zero (`origin`) and its rate in beats per second (`rate`) — and
  corrects the difference *within a bar*. A host whose tempo changed has a
  piecewise map, so its origin is not its grid: copying it would put Foxy
  hundreds of beats away. This is the method a host adapter calls when it
  watches the host's grid.
- A sink's deadline lives in the **clock's** time domain: `createSuperdoughSink`
  defaults its audio origin to the audio time of the clock's origin, and clamps
  a deadline already in the past to "now", so a slightly late step still sounds.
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

## Live session contract

`FoxySession` is the supported live-coding surface. The full table lives in
`docs/LIVECODING.md`; the invariants are:

- `session.player(name)` returns the same `Player` for a name, forever.
- New players start at `nextBar()` unless `{quantise: false}`/`"now"` is passed.
- Re-evaluating a playing player keeps `nextBeat` and the pattern cursor
  (the new pattern is indexed `step % newLength`, as in FoxDot); an aligned
  `{quantise: "bar"}` stages the swap to the next bar and restarts the cursor
  (see ADR 0003).
- The update boundary is resolved per call, then from a **sticky per-player
  policy** (`player.setQuantise` / `session.setQuantise(name, …)` /
  `voice.setQuantise`), then the session default. The policy survives later
  re-evaluations; a per-call `quantise` wins for that call only.
- `session.bpm = x` / `session.setBpm(x)` apply at the next bar;
  `setBpm(x, {at: "now"})` applies immediately without moving the playhead.
- `stop()` is graceful (before the next step). `hush()` stops all players and
  cancels pending edits now. `only(name)` keeps one voice.
- Player errors are quarantined by default: the error is reported, that player
  stops, and the clock plus every other player continue.
- `status()` never throws and reports `{running, bpm, beat, bar, players,
  lastError}`.

## Error model

- Invalid play strings throw `PlayStringError` with the offending input and
  bracket position.
- Unknown scale names throw `TypeError` listing valid names; an empty scale
  array throws `RangeError`.
- Arithmetic on non-pattern values follows JavaScript (`NaN` stays `NaN`).
  Division by zero mirrors FoxDot and yields `0`.
- `Clock` rejects non-finite bpm, meter and latency, and a non-numeric or
  non-finite `origin`; `Scheduler` rejects a
  non-positive lookahead.
- A throwing player is caught per scheduler tick, surfaced through
  `session.on("error")`/`onError`, and quarantined by default. A throwing sink
  is caught too and never stops the clock.

## Test scenarios (v0.4 gate)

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
13. Re-evaluating a name keeps one player and does not duplicate events.
14. A new session player starts at the next bar; `quantise: false` starts now.
15. Updating a playing player preserves `nextBeat` and keeps its cursor; an
    aligned update (`{quantise: "bar"}`) restarts it (ADR 0003).
16. A 120 → 240 bpm change keeps `clock.now()` continuous; durations use the
    tempo active at the event beat.
17. `session.setBpm` waits for the next bar; `{at: "now"}` applies immediately.
18. One throwing player does not stop the scheduler or the other players.
19. `hush()`, `only()` and `status()` behave without throwing.
20. `session.voice(name)` is stable, shares the session player, and its short
    form emits `synth: "play"` while explicit synth/value forms stay unchanged.
21. An injected tick source drives `start()`, and `stop()`/`dispose()` call its
    unsubscribe.
22. A step late by less than its own length still plays; one later than its own
    length is dropped; a long gap skips the backlog without losing phase.
23. A sticky per-player quantise policy survives later re-evaluations; a
    per-call `quantise` overrides it once.
24. A superdough deadline in the past is clamped to now, and the sink's default
    origin is the clock's origin, not the sink's creation time.

## Integration boundary

A sink converts an event into audio. `createSuperdoughSink` maps events to
superdough; the webdron plugin (in the webdron checkout, `packages/website/
plugins/foxy.client.js`) creates one `FoxySession` bound to webdron's AudioContext and
live `cps`. Foxy core must not import webdron internals.

## Rollout

Pure ESM package, no runtime dependencies, Node's built-in test runner. No
changes to `FoxDot/` or `sc3-plugins/`. Changes inside `webdron/` are limited to
adding Foxy support. v0.4 owns the live session and is a deliberate pre-1.0 API
break; the event object contract is unchanged.
