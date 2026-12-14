# ADR 0006 — Re-locking Foxy's bar grid when the host grid moves

- **Status:** accepted and implemented (the small correction and the
  transport-start join; the `small` default still waits for an ear)
- **Date:** 2026-12-14
- **Requirement:** [R13 in docs/REQUIREMENTS.md](../REQUIREMENTS.md), and the
  follow-up of [ADR 0005](0005-host-phase-lock.md)
- **Decided by:** a grilling (interview over a design tree) on 2026-12-13/14,
  recorded in
  [`journal/2026-12-13-phase-lock-and-cleanup/`](../journal/2026-12-13-phase-lock-and-cleanup/README.md)
  §9 and in [issue #2](https://github.com/cristalvioletacristal/foxy/issues/2)

## Context

ADR 0005 locks Foxy's bar grid to the host's cycle grid — but only once, when
the session is created. Two things move the host's grid afterwards:

1. **A tempo change.** The host re-anchors *itself* at a cps change:
   `@strudel/core/cyclist.mjs` resets `num_ticks_since_cps_change`, so the next
   tick takes a new checkpoint (`num_cycles_at_cps_change` /
   `seconds_at_cps_change`) and the host's placement mapping restarts from
   there. Its grid shifts by up to a tick or two (~40–90 ms). Foxy kept its own
   origin and only changed rate, so the two grids ended up offset by exactly
   that much — audible, and found by ear in a real browser.
2. **A transport that starts after Foxy.** There is no host grid to lock to
   when Foxy's session is created, so Foxy keeps its own origin, and the two
   grids stay a constant offset apart forever.

## Why it is not a one-line fix

Moving the clock's origin under a running session breaks three things at once:

- the scheduler's `_lastSeconds` lives in the origin-relative domain, so its
  "never rewind" clamp pins it to the old grid — the session goes silent;
- the clock's tempo segments are measured from the origin, so the
  beat↔seconds mapping goes wrong;
- the superdough sink froze its audio origin at construction, so every later
  deadline desyncs.

And the naive version delays every voice by the time since the session
started: a 30-second set would freeze for 30 seconds.

## The decisions

| Decision | Answer |
| --- | --- |
| What counts as "the host grid moved"? | Transport **start**, **restart** and **tempo change**. |
| What moves when it moves? | **The grid and the voices together** — one coordinated rebase. Moving only the voices would leave `status().bar` describing a grid the sound is not on. |
| Is a tempo change the same kind of event as a transport start? | **No.** A small shift is corrected by a small shift; a large one is a join at the next bar. The correction is proportional to the error. |
| When do the voices join? | **All three, live**: immediately, at the next bar, at the next step. |
| Who chooses the moment? | A **session default plus a per-voice override**, the same shape as `quantise`. |
| Who chooses what the voice plays when it joins? | **Both, per voice, defaulting to preserve** — a loop that was mid-bar stays mid-bar. "Restart" is `quantise: "bar"` applied to a grid change. |
| Where does the mechanism live? | **Foxy's core.** A host adapter reaching into the clock's segments, the scheduler's baseline and the sink's origin would break the thin-adapter rule. |
| Is the snap visible? | **Yes** — in `status()` and in the log. A silent snap is untestable. |
| Should a small shift be exempt from the moment policy? | **Configurable, defaulting to exempt** (a small shift is corrected proportionally and at once). The owner will confirm the default by ear. |

## The mechanism

### The grid

The clock's origin *is* the grid. The tempo map is relative to it, so moving
the origin moves every beat's audio time with it: the players keep their beat
numbers and follow. That is the whole of the small correction.

`Clock.reanchor(origin)` moves the origin and reports how much the playhead's
beat number moved; `Scheduler.rebase(deltaSeconds)` shifts the scheduler's
baseline into the new domain; and the superdough sink reads the clock's origin
*live* instead of freezing it at construction, so deadlines follow.

### The correction is measured, not copied

**The host's origin is not the thing to copy.** A host that has changed tempo
has a *piecewise* map: it re-anchors its own checkpoint, so its origin jumps by
the whole elapsed time, while its *grid* moves by a tick. Measured on the real
arithmetic (a cps change after 200 s, with the checkpoint one 43 ms tick
later):

| | value |
| --- | --- |
| the host's origin after the change | 100.043 s |
| the host's grid, which actually moved | 43 ms |
| Foxy's phase error | 0.172 beats (43 ms) |
| Foxy's beat if the origin had been copied | 200 beats (100 s) **off** |

So `session.alignTo({origin, rate, at})` **measures** the difference between
the two grids — Foxy's beat against the reference grid's beat position — and
corrects by that. The reference is described the way a host describes its own:
the audio time of its beat zero and its rate in beats per second. Adopting the
origin wholesale was the first implementation, and it was wrong by two orders
of magnitude; the test in `test/livecoding.test.js` ("corrects a tempo change
by the phase error, not by adopting the host origin") pins the difference.

Two refinements the first measurement missed:

- **The phase error is the error within a bar.** The two grids agree when
  their difference is a whole number of bars, so a numbering offset (the
  session and the host's transport started at different moments) is not a phase
  error. Correcting it would move the grid by minutes — a minute of silence
  for a set that started a minute before the transport. The correction is the
  smallest one that aligns the bars.
- **The map moves with the origin.** The tempo history is a model of the
  host's tempo, and the host moves its own history when it re-anchors; the
  playhead's beat number shifts with it and stays in the same segment, so the
  rate it runs at does not change under the correction.

### The voices

For a **small** shift nothing else is needed: the voices move with the grid.

For a **large** shift (a transport that started late) the voices must also
*catch up*: their beat numbers are renumbered so their audio times do not
follow the grid 30 seconds into the future, and then they are rotated onto the
host's bar — the phase policy decides whether the pattern's cursor is
preserved (the default) or restarted.

### The policies

A sticky policy, per voice and per session, shaped like `quantise`:

```js
{
    when:  "bar" | "now" | "step",   // when a join happens
    phase: "preserve" | "restart",    // what the voice plays when it joins
    small: "shift" | "join",          // what a sub-bar correction does
}
```

Defaults: `when: "bar"`, `phase: "preserve"`, `small: "shift"`.

## Consequences

- The webdron plugin watches the host's grid (it already polls
  `transportPosition()`) and asks the session to re-anchor when it moves.
- A correction is reported: `status()` carries it, and the plugin logs one
  line, so the smoke test can assert it and a performer can see it.
- A host grid that moves by more than a beat — a transport that starts (or
  restarts) after the session — is a **join**: the voices are renumbered so
  they do not follow the grid a minute into the future, and then rotated onto
  the new bar, at the moment the policy names (`when`: "bar", "step", "now").
- The correction is always *measured* against the host's grid, never copied
  from the host's origin: a host whose tempo changed has a piecewise map, so
  its origin is not its grid.
- The transport lifecycle event the owner may ask webdron's developer for
  (`onTransportStart`/`onTransportStop`, generic, no mention of Foxy) is an
  optimisation, not a dependency: polling already detects every trigger.

## Follow-ups

- Decide the `small` default by ear (the owner asked to hear it first).
- Propose the transport lifecycle hook upstream if webdron's developer wants
  to add it (issue #6).
- The knobs' form — flat and dashed (`relock-small`) or short and nested
  (`relock: {small}`) — is still open (issue #14); both are accepted today.
