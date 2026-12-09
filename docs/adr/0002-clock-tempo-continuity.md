# ADR 0002 — Beat-continuous, piecewise tempo map

- **Status:** accepted
- **Date:** 2026-12-08

## Context

`Clock` converts beats and seconds with a single linear formula anchored at
construction:

```js
secondsToBeats(s) { return (bpm / 60) * s; }
beatsToSeconds(b) { return (60 / bpm) * b; }
```

Changing `clock.bpm` reinterprets the whole timeline. At t=1s, bpm 120 puts the
playhead at beat 2; switching to bpm 240 makes the same moment beat 4. That is a
timeline jump, not a tempo change. A live set cannot survive it: it causes a
burst of catch-up events and phase drift.

## Decision

Replace the single origin with a piecewise tempo map:

```js
_segments = [{startBeat, startSeconds, bpm}, ...]
```

- `secondsToBeats(seconds)` finds the last segment with `startSeconds <= s`.
- `beatsToSeconds(beat)` finds the last segment with `startBeat <= b`.
- `bpm` getter returns the tempo active at `now()`.
- `clock.bpm = x` inserts an immediate segment at the current musical position;
  beat position is continuous.
- `clock.scheduleBpm(x, {at: "now" | "beat" | "bar" | <beat>})` inserts a future
  segment; `session.bpm = x` defaults to `"bar"`.
- Segments are only added when bpm actually changes, so a constant external cps
  source does not grow the map.

`nextBar()`/`nextAt()` stay beat-based and therefore unaffected by tempo changes.

## Consequences

- `clock.now()` is monotonic across tempo changes.
- Events scheduled before a change keep their audio deadline; events after it use
  the new segment.
- `syncClockBpm` (webdron cps) follows tempo continuously without jumping.
- Lookahead must convert "seconds of lookahead" to beats using the active bpm,
  not by converting the absolute `lookahead` timestamp.
- Slightly more state in `Clock`; covered by dedicated continuity tests.

## Alternatives considered

- **Keep linear conversion and only change bpm at bar boundaries.** Rejected:
  the timeline still jumps at the boundary unless a segment map is used.
- **Recreate the clock on tempo change.** Rejected: loses origin, players and
  phase; exactly the restart live coding forbids.
- **Use Web Audio `AudioParam` tempo automation.** Rejected: superdough does not
  expose a transport we control, and Foxy must stay backend-agnostic.
