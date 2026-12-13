# ADR 0004 — Injectable tick source, a musical late-tick rule, event-driven tempo

- **Status:** accepted
- **Date:** 2026-12-09

## Context

Foxy's scheduler pumps itself with `setInterval(..., 25)` (`src/clock.js`,
`Scheduler.start`). Browsers throttle timers in a background tab, and a long
main-thread stall delays them. When a tick arrives late, Foxy does not catch
up: it deletes the gap. The threshold was
`staleBefore = nowBeat - Math.max(2 * lookaheadBeats, barLength())`, so a
normal tick that was a little late could still emit a **whole bar** of stale
notes at once — a flam, then a burst. Measured with a kick on every beat, a
three-second stall emitted only beats 0 and 6: five kicks dropped. That is the
audible "glitch" the owner reported.

The host already solves the tick problem. webdron runs a small AudioWorklet on
the real-time audio thread that posts every 2048 frames (~43 ms at 48 kHz),
"never throttled by the browser", and exposes it as `onClockTick(fn)`
(`webdron/packages/core/audio.mjs:80-83`,
`webdron/packages/core/worklets/sig-clock-processor.js:7,15-20`). It also
exposes `onTempoChange(listener)` (`transport.mjs:149-157`), which calls the
listener with the new `cps` when the tempo changes. Foxy used neither: it
polled `cps` every 250 ms from the webdron plugin
(`patches/webdron/0003-*.patch`), and that timer was never cleared, so it
outlived `session.dispose()`.

The poll had a second cost. Each poll called `syncClockBpm` → `clock.bpm =` →
`Clock._addSegment` (`src/clock.js`), which re-anchors the piecewise tempo
map: the seconds of every already-scheduled future event shift. Measured, 240
jittery polls produced 240 tempo segments, each looked up by a linear scan.

Two more facts shape this decision:

- **Stock Strudel has the same defect.** Its scheduler drops late haps rather
  than catching up: `if (phase < t) { console.log('skip query: too late');
  return; }` (`/tmp/opencode/strudel/packages/core/cyclist.mjs:62-66`). Adopting
  a host scheduler would change the tick cadence, not the drop policy.
- **The deadline domain was Foxy's own, and it was two clocks.** The sink
  computed `deadline = originAudio + event.seconds + delaySeconds + latency`,
  where `event.seconds` is relative to the *clock's* origin but `originAudio`
  was taken when the *sink* was created. A host that created the clock and the
  sink a moment apart silently pushed every deadline later by that gap. The
  `+ latency` term was a second, separate shift: it put every Foxy event a
  constant `latency` (0.1 s by default) behind a host pattern, which is audible
  as a flam. The deadline is now the musical time (`originAudio +
  event.seconds + delaySeconds`); scheduling margin is the scheduler's
  `lookahead`.

## Decision

**The tick source becomes injectable, the late-tick rule becomes musical, and
the tempo follows the host's event.**

- `Scheduler` accepts a `tickSource`: a function that takes a callback and
  returns an unsubscribe function. `start()` uses it, `stop()` calls the
  unsubscribe. The default wraps `setInterval` exactly as today, so the Node
  path and the existing tests are unchanged. `createSession({tickSource})`
  forwards it.
- A host supplies the tick source: the webdron plugin passes
  `onClockTick`, so the scheduler is driven by the audio thread and cannot be
  throttled by the browser. The tick callback takes no argument; the scheduler
  reads the clock's own time, so the tick source and the clock cannot disagree
  about the time. They agree exactly when the clock's time provider is the
  same clock the host ticks from, as in the webdron plugin, where both are
  `audioContext.currentTime`.
- **A step may be late by at most its own length.** The lateness a step may
  have and still be emitted is that step's own duration: a step later than its
  own length has already overlapped the step after it, so it is dropped rather
  than played late. The rule is judged per step, inside the player, with the
  duration that step has already resolved — so a pattern whose durations vary
  is judged correctly, a step's duration is resolved **once** (a generator
  duration is drawn once per step, not once per use), and a tick that has
  nothing to do never resolves a duration. This replaces the bar-sized window,
  which turned a one-second stall into a burst of stale notes. At exactly its
  own length the step is kept and coincides with the next step; the boundary is
  recorded here rather than hidden.
- **After a real gap the backlog is history.** A gap longer than a bar (a
  background tab, a long GC) skips the missed steps, keeping their beat and
  their pattern step, so the phase survives; up to one lookahead of steps may
  still be emitted.
- Durations are converted with the **tempo at the beat being scheduled**, not
  with the clock's current bpm: after a tempo change the two differ. The grace
  and the lookahead are both converted that way.
- The sink clamps a deadline that is already in the past to "now", so a step
  that is slightly late still sounds instead of being refused by the audio
  backend. **A sink may therefore receive an event whose `seconds` are in the
  past.** A custom sink must clamp its deadline the same way, or accept that a
  late note is silent.
- The sink's audio origin defaults to the **clock's** origin, so deadlines
  live in one clock domain and the gap between "when the clock was created" and
  "when the sink was created" is not added to every note.
- Tempo follows the host's **event** where the host has one: the webdron
  plugin subscribes to `onTempoChange` and stops polling. The poll remains
  only as the fallback for hosts without the event, and both the subscription
  and the fallback timer are released when the session is disposed.
- `lateGrace` caps the per-step window: a step may be late by at most its own
  length, and the grace (in seconds, converted at the scheduled beat, so it
  follows the tempo) can only make that window tighter. `resumeAfter` is the
  gap after which the backlog is skipped instead of replayed.

## Consequences

- The Node path is unchanged: `setInterval` is still the default tick source,
  `Scheduler.tick()` is still callable directly, and the default policy emits
  the same events as before for a scheduler that is not late.
- A host that supplies a tick source must be able to unsubscribe; `stop()` and
  `dispose()` do it. The webdron plugin's tick subscription and its tempo
  timer are part of that contract.
- A note that arrives slightly late now sounds (clamped to now). A note that
  is later than its own length is dropped, because playing a burst of stale
  notes is worse than a hole.
- The tempo map no longer re-anchors on a jittering source, because the host
  only reports a tempo that actually changed.
- Deadlines are no longer offset by the clock/sink creation gap. A host that
  relied on that offset must pass `originAudio` explicitly.
- The decision is reversible: the tick source is an option, the two lateness
  thresholds are options, and the default tick source is what Foxy does today.
  The lateness rule and the deadline clamping are deliberate changes, and they
  are covered by tests.
- Cycle-grid phase lock is **not** part of this ADR. It is ADR 0005, and it is
  gated on what a rehearsal shows: webdron exposes no public cycle-boundary
  callback, but it does expose `scheduler` and `getCps()`
  (`webdron/packages/core/transport.mjs:12,19`), and Strudel's `Cyclist.now()`
  reads the host's cycle position, so a lock is possible without a new host
  patch.
