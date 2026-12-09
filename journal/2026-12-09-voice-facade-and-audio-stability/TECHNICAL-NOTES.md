# Technical notes

Mechanisms behind the claims in [README.md](README.md), with the measurements
that back them.

## 1. The voice facade

### 1a. Where the short form lives

`src/session.js`:

```js
function normalizePlayCall(synthOrValue, value, options) {
    if (typeof synthOrValue !== "string" || synthOrValue.length === 0) {
        throw new TypeError("voice.play() needs a non-empty synth name or play string");
    }
    if (options === undefined && (value === undefined || isPlainObject(value))) {
        return ["play", synthOrValue, value ?? {}];
    }
    return [synthOrValue, value, options ?? {}];
}
```

The rule is *positional*, not name-based: a plain object in the second argument
means "these are options", anything else is an explicit synth/value pair. There is
no synth registry in Foxy core (`docs/SPEC.md`), so sniffing names would be
guesswork — and the one deliberate ambiguity is documented and tested:
`voice.play("saw", {dur})` is the play string `"saw"`, not the synth `saw`.

The alternative — normalising inside `Player#play` — was rejected: it would
silently change the meaning of the existing, documented `player.play("saw")`
(synth `saw`, degree 0) into a play string. A silent wrong sound is worse than
requiring the explicit form.

### 1b. Identity

`session.voice(name)` returns a facade over `session.player(name)`, cached in a
`WeakMap` on the session keyed by the player. It is **not** a second registry:
`session.players` and `scheduler.players` still hold exactly one `Player` per
name, and `hush()`, `only()` and `status()` iterate those maps, not the facades.
The facade is frozen and stateless — `play`, `stop`, `reset` and `hush` delegate,
and `playing`/`synth`/`nextBeat`/`eventsPlayed`/`errored`/`clock`/`scheduler` are
live getters onto the player.

### 1c. The silent bug the guard removes

Before the guard, `Player#play("x.o-x.o-", {dur: 0.5})` was accepted:
`buildDefinition` treats the value as a pattern, `asPattern` wraps any plain
object, and the event came out with `synth: "x.o-x.o-"` and
`degree: {dur: 0.5}`. superdough then received `s: "x.o-x.o-"` — an unknown
sample. No sound, no error, no way to tell from the status output.

The guard rejects plain objects only. Arrays, `Pattern`, `PGroup`, `TimeVar`,
numbers and strings all still pass (`test/player.test.js`).

## 2. A stalled scheduler drops notes

`src/clock.js`, `Scheduler.tick()`:

```js
const lookaheadBeats = (this.clock.bpm / 60) * this.lookahead;
const notBefore = nowBeat - lookaheadBeats;
const barSeconds = this.clock.beatDuration(this.clock.barLength(), nowBeat);
const resumed = Number.isFinite(previous) && effective - previous > barSeconds;
const staleBefore = resumed ? notBefore : nowBeat - Math.max(lookaheadBeats * 2, this.clock.barLength());
...
const threshold = player.eventsPlayed === 0 ? notBefore : staleBefore;
player.advanceUntil(horizonBeat, this.sink, threshold);
```

`Player.advanceUntil` skips every step older than `threshold`:

```js
if (this.nextBeat < notBefore - EPSILON) { this.nextBeat += dur; this.step += 1; continue; }
```

So a late tick does not replay the gap, it **deletes** it. Measured with a kick
every beat (`dur: 0.5`, `"x.x.x.x."`) at 120 bpm:

| gap before the next tick | events emitted |
| --- | --- |
| 0.5 s | beats 0, 1 |
| 1.5 s | beats 0, 1, 2, 3 |
| 3 s | beats 0, 6 |
| 6 s | beats 0, 12 |

Reproduce:

```js
// /tmp/opencode/foxy-probe2.mjs
let seconds = 0;
const clock = new Clock({bpm: 120, meter: [4, 4], time: () => seconds});
const scheduler = new Scheduler({clock, sink: (e) => events.push(e)});
const p = new Player("p1", {clock, scheduler});
p.play("play", "x.x.x.x.", {dur: 0.5});
scheduler.tick(0);
seconds = 3;
scheduler.tick(3);
```

### 2a. Why the browser produces those gaps

`Scheduler.start()` is:

```js
this._timer = setInterval(() => this.tick(this.clock.timestamp), intervalMs); // 25 ms
```

Browsers throttle `setInterval` in background tabs (to ~1 Hz) and delay timers
under load. webdron hit this and replaced it: `webdron/packages/core/audio.mjs`
runs an AudioWorklet on the real-time audio thread that ticks every 2048 frames
(~43 ms at 48 kHz), with the comment

> the scheduler setInterval replacement — never throttled by the browser.

Foxy is the only piece of this stack still on `setInterval`.

## 3. The tempo map and its re-anchoring

`Clock` keeps a piecewise tempo map: `{startBeat, startSeconds, bpm}` segments,
and `Clock.bpm = x` (the low-level setter) schedules a change **now**:

```js
set bpm(value) { this.scheduleBpm(value, {at: "now"}); }
```

`scheduleBpm(..., {at: "now"})` -> `_addSegment(now(), bpm)` -> a new segment
starting at the current beat, then `_recomputeSegments()` re-derives every
segment's `startSeconds`. The mapping stays continuous in beats (that is the
`ADR 0002` invariant), but **the seconds for a given future beat change** when
the tempo changes — and event deadlines are computed from those seconds:

```js
// src/sinks/superdough.js
const deadline = originAudio + (event.seconds ?? 0) + delaySeconds + latency;
```

Consequences:

- Two consecutive events scheduled across a tempo change get deadlines that are
  a few milliseconds further apart (or closer) than a constant tempo would give.
  That is what a wobble sounds like.
- The segment list grows by one per tempo change, and both `_segmentAtBeat` and
  `_segmentAtSeconds` are linear scans.

Measured (`/tmp/opencode/foxy-probe2.mjs`), clock advancing 0.25 s per poll:

| tempo source | segments after 240 polls |
| --- | --- |
| steady 120 | 1 |
| drifting 120 ± 0.002 | 240 |

10,000 beat lookups against the 240-segment map took 5.5 ms — fine on its own,
but it grows linearly with set length.

In the current webdron plugin the source is steady: `getCps()` returns
`scheduler.cps`, a plain number written by `setcps`, and `syncClockBpm` is polled
every 250 ms. `Clock._addSegment` returns early when the new bpm equals the
active one (`Math.abs(active.bpm - bpm) < EPSILON`), so a steady source costs
nothing. The moment someone uses `setcps` in the editor while Foxy is playing,
the re-anchoring starts.

Note also that `clock.bpm` is a getter over the map (`_segmentAtBeat(now()).bpm`),
so the reported bpm can flicker even when the tempo is not really moving.

## 4. Pattern phase on re-evaluation

`Player.play()` on a player that is already playing stages the new definition
and resets the cursor:

```js
const at = this._quantiseBeat(quantise, false);       // default "step"
if (at <= this.nextBeat + EPSILON) {
    this._install(definition);
    this.step = 0;                                    // <-- phase restart
} else {
    this.pending = {...definition, atBeat: at};
}
```

`step = 0` restarts the pattern at its first value at the next step boundary, so
the pattern's position relative to the bar shifts by up to one step every time a
line is re-evaluated. Measured with `"x."` at `dur: 1/4` (two steps of a quarter
beat):

```
before re-evaluation: [[0, 'x']]
after  re-evaluation: [[0, 'x'], [0.5, 'x']]
```

The kick that was due at beat 0.25 landed at beat 0.5.

### 4a. The `dur` unit — the bigger question

Foxy's `dur` is in **beats**: `Player.advanceUntil` advances `nextBeat += dur`
per step, and the event contract documents `dur`/`sus` as beats
(`docs/SPEC.md`, `docs/LIVECODING.md`).

FoxDot's `dur` is in **cycles** — 1 cycle = 4 beats — which is why FoxDot's
default `dur = 1/4` gives one beat per character and why an eight-character
play string is two bars long. *This was not verified against the FoxDot source
in this session* (`AGENTS.md` keeps `FoxDot/` off limits), and it is the first
thing to check. If it holds:

| | FoxDot | Foxy today |
| --- | --- | --- |
| `dur: 1/4` | 1 beat per character | 0.25 beat per character |
| `"x."` | 2 beats | 0.5 beat |
| 8-character string | 8 beats (2 bars) | 2 beats (half a bar) |

i.e. the same FoxDot line is four times faster in Foxy, and the owner's "it
does not keep looping in the same beat" is partly a unit bug rather than a
quantisation bug. `docs/FOXDOT-PARITY.md` does not mention this at all today.

> **Correction (measured after these notes): this hypothesis is disproven.**
> FoxDot's `dur` is in **beats**, not cycles (`FoxDot/FoxDot/lib/Players.py:680,696`),
> so the factor is 1.0 and Foxy's units already match. The real divergence is
> pattern phase on re-evaluation. Confirmed facts and citations:
> [docs/FOXDOT-PARITY.md](../../docs/FOXDOT-PARITY.md#musical-time).

## 5. What webdron already provides

For the redesign decision, the relevant pieces of the host:

| Piece | Where | What it gives |
| --- | --- | --- |
| audio-clock worklet | `packages/core/audio.mjs` | a tick on the real-time audio thread every ~43 ms, never throttled; also a `scheduleAt` queue so callbacks are not created per call |
| `cps` / `setcps` | `packages/core/transport.mjs`, `control.mjs` | one tempo source, cycles per second, shared with every pattern in the host |
| `playHap` | `packages/core/transport.mjs` | the host's own path into superdough, with cycle/`begin` alignment and `tell()` for haps |
| `cyclist` / `neocyclist` | `@strudel/core` | the pattern scheduler, with `cps` and a `num_cycles_at_cps_change` anchor |
| `registerPlainStringCall` | `packages/core/compile.mjs` | the host seam that keeps literal strings literal |

Musical time in that stack is **cycle-based**, like FoxDot's. Foxy's is
beat-based. That mismatch is the strongest technical argument for making Foxy a
front end rather than an engine.
