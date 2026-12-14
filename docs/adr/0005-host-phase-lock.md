# ADR 0005 — Foxy's bar grid is locked to the host's cycle grid

- **Status:** accepted
- **Date:** 2026-12-10
- **Requirement:** [R13 in docs/REQUIREMENTS.md](../REQUIREMENTS.md) — Foxy must
  be synchronisable with Strudel.

## Context

Foxy keeps its own beat clock; the host (webdron, and Strudel under it) keeps
its own cycle clock. They share the **tempo** — the plugin follows the host's
`cps`, and ADR 0004 made that an event rather than a poll — but they do not
share the **phase**.

Foxy's beat 0 is the moment its session was created. The host's cycle 0 is
when its transport started. Two grids therefore run at the same speed with a
constant offset between them, and the offset never changes.

The consequence is audible whenever a Foxy voice and a host pattern play a
downbeat together: two kicks a fraction of a beat apart, forever. It is not a
drift — the grids stay exactly where they are — which means it is also easy
to mistake for "Foxy is out of time" when it is really "Foxy and the host
disagree about where the bar starts".

[`demo/phase-lock.html`](../../demo/phase-lock.html) is the A/B: two grids,
one kick each, and a slider for the offset between them. At 0 ms the markers
line up and there is one kick; at 120 ms there is a flam that never resolves.

The decision is whether to lock the phase, and what locking costs.

## What the host can now tell a host

The fifth core patch (`patches/webdron/0005-*.patch`) adds
`transportPosition()` to `@webdron/core`:

```js
{cycle, phase, cps, running, origin}   // origin = the audio time of cycle 0
```

`origin` is the audio time at which the host **places** the events of cycle 0:
the same mapping the transport uses to place a hap
(`(begin - cyclesAtChange) / cps + secondsAtChange + latency`).

That is deliberately *not* where the transport's own clock says cycle 0 is.
The scheduler's cycle grid (what `now()` reports) runs `clock.duration` later
than the events it plays — 50 ms with webdron's clock (`duration` 0.05 s,
`latency` 0.1 s). Locking to the grid instead of the placement leaves Foxy half
a tick behind the events it is supposed to line up with: a constant flam that
no phase lock can remove. The origin is therefore tempo-relative (a later
tempo change moves it) while the phase stays exact. The same patch exports `getCps` and `onTempoChange`,
which the plugin had been unable to use until now.

## The options

**A — Tempo sync only (the old behaviour).** Nothing changes. Foxy's bar starts with its
session; the offset to the host's cycle is whatever it happens to be. Cost:
nothing. What it buys: a Foxy voice and a host pattern never share a downbeat,
unless they happen to.

**B — Lock Foxy's beat 0 to the host's cycle 0.** Foxy's clock takes the
host's cycle origin as its own origin:

```js
const {origin, running} = core.transportPosition();
const clock = new foxy.Clock({bpm, time: () => ac.currentTime,
                              ...(running && origin !== null ? {origin} : {})});
```

Foxy's beat 0 becomes the host's cycle 0, and since a bar is a cycle in 4/4,
the downbeats coincide. The rest follows: the sink's audio origin is already
the clock's origin (ADR 0004), so deadlines stay in one domain, and the tempo
event keeps Foxy's rate equal to the host's.

**The first version of this ADR prescribed the wrong mechanism.** It said to
offset the clock's *time provider* (`time: () => ac.currentTime - origin`).
That is a no-op: `Clock` captures `origin = time()` at construction and derives
`timestamp = time() - origin`, so a constant offset cancels. Measured on the
implementation: with a host origin 900 s in the past, the musical playhead was
still at beat 0 and the sink's audio origin was unchanged. The clock therefore
gained an explicit `origin` option, and the plugin passes it. A regression test
(`test/clock.test.js`, "cannot be anchored by offsetting the time provider")
pins the cancellation in `Clock`; the plugin's wiring is what the webdron smoke
checks, when a browser starts the transport.

Cost: one core patch (done, generic, upstreamable), one opt-in clock option
and about thirty-five lines in the plugin. No change to the event contract and no
change to the phase semantics of ADR 0003.

What it gives up: Foxy's session start no longer defines the downbeat. A
performer who starts a set and expects bar 1 to be *now* gets a bar boundary
that is wherever the host's transport happens to be. In a host with a running
transport that is the right answer; in a host with no transport, the fallback
is the session's own origin.

**C — The host follows Foxy.** The other direction: the transport's cycle 0
becomes Foxy's beat 0. This needs the host to accept an external origin, which
it does not offer, and it would move the host's grid under the host's feet —
every pattern in the editor would shift. Not viable.

**D — Foxy becomes a Strudel front end.** Rejected in ADR 0004's analysis:
it trades FoxDot semantics, the standalone use and the event contract for a
phase lock that is a preference rather than a defect.

## Decision

**B — lock Foxy's beat 0 to the host's cycle 0.** Being synchronisable with
Strudel is a requirement (R13), not a preference: a performer who writes a
Foxy line and an editor pattern expects them to be in phase, and today they
are not. The cost is one generic core patch and about five lines in the
plugin, and Foxy's core, its event contract and its FoxDot semantics are
untouched.

The mechanism: Foxy's clock takes the audio time of the host's cycle 0 as its
own origin, so Foxy's beat 0 *is* the host's cycle 0, and since a bar is a
cycle in 4/4 the downbeats coincide.

```js
const {origin, running} = core.transportPosition();
const clock = new foxy.Clock({bpm, time: () => ac.currentTime,
                              ...(running && origin !== null ? {origin} : {})});
```

The host side is already in place: `transportPosition()` is the fifth core
patch (`patches/webdron/0005-*.patch`), and `foxy.transportPosition()` exposes
it to the editor.

## Consequences

- The webdron plugin creates its clock from the host's cycle origin when the
  transport is running (`transportPosition().running`), so Foxy starts at the
  phase the host is already in. If the transport has not started — or the core
  patch is missing — the plugin falls back to the session's own origin, which
  is the old tempo-sync-only behaviour.
- `foxy.transportPosition()` is exposed, so a performer (or a tool) can see
  where the transport is.
- Foxy's core changed by one opt-in option: `new Clock({origin})`. The default
  (creation time) and every existing call site behave exactly as before; the
  event contract is unchanged.
- The demo is the manual A/B: at 0 ms offset the markers line up (the lock);
  at 120 ms they do not. It builds each grid with an explicit `origin`, because
  offsetting `time` (this ADR's first draft) cancels and would have left the
  slider doing nothing.
- The lock is **the default** for a host with a running transport. A host
  without one (standalone Node, Flok) has no cycle to lock to and keeps its
  own origin.
- Musical time now starts at the host's cycle position, not at zero, so
  `status()` reports the host's bar number (for example bar 104) right after a
  Foxy voice starts. That is the lock doing its job, not a bug.

## Follow-ups

- If the host's tempo changes while Foxy is locked, the bar grid follows the
  new tempo (the tempo event already does this) — but a *phase* change in the
  host (a transport restart, or a transport that starts *after* the Foxy
  session was created) would move the host's cycle 0 under Foxy's feet. The
  lock is read once, at session creation, so it would be stale. (The re-lock
  is designed in [ADR 0006](0006-re-lock-when-the-host-grid-moves.md).)
  - Re-reading it is not a one-line change: every player's `nextBeat` is an
    absolute beat number, so moving the clock's origin under a playing session
    would leave the players scheduled in the future (silence) or in the past.
    A re-lock therefore needs a session-level rebase (move `origin` *and*
    shift every player's cursor by the same delta), or a deliberate
    stop-and-recreate on transport restart.
  - Until that exists: start the host transport before the first Foxy
    evaluation. `foxy.transportPosition().running` tells a performer whether a
    transport exists; it does **not** tell them whether Foxy locked to it (a
    session created before the transport keeps its own origin).
- The lock is currently a host-adapter decision. If Foxy is to be
  synchronisable with Strudel in *any* host — not only webdron — the phase
  concept belongs in Foxy's core as something a host can set, with webdron as
  the first implementation. That is part of the requirements work, not of this
  ADR.
