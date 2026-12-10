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
{cycle, phase, cps, origin}   // origin = the audio time of cycle 0
```

`origin` is computed the way the transport itself places a hap
(`transport.mjs`: `ac.currentTime - (now - begin) / cps`), so it is the same
mapping the host uses. The same patch exports `getCps` and `onTempoChange`,
which the plugin had been unable to use until now.

## The options

**A — Tempo sync only (today).** Nothing changes. Foxy's bar starts with its
session; the offset to the host's cycle is whatever it happens to be. Cost:
nothing. What it buys: a Foxy voice and a host pattern never share a downbeat,
unless they happen to.

**B — Lock Foxy's beat 0 to the host's cycle 0.** The plugin creates Foxy's
clock with a time provider offset by the host's cycle origin:

```js
const {origin} = core.transportPosition();
const clock = new foxy.Clock({bpm, time: () => ac.currentTime - origin});
```

Foxy's beat 0 becomes the host's cycle 0, and since a bar is a cycle in 4/4,
the downbeats coincide. The rest follows: the sink's audio origin is already
the clock's origin (ADR 0004), so deadlines stay in one domain, and the tempo
event keeps Foxy's rate equal to the host's.

Cost: one core patch (done, generic, upstreamable) and about five lines in
the plugin. No change to Foxy's core, no change to the event contract, no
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

The mechanism: the plugin creates Foxy's clock with a time provider offset by
the host's cycle origin, so Foxy's beat 0 *is* the host's cycle 0, and since a
bar is a cycle in 4/4 the downbeats coincide.

```js
const {origin} = core.transportPosition();
const clock = new foxy.Clock({bpm, time: () => ac.currentTime - origin});
```

The host side is already in place: `transportPosition()` is the fifth core
patch (`patches/webdron/0005-*.patch`), and `foxy.transportPosition()` exposes
it to the editor.

## Consequences

- The webdron plugin's clock is created from the host's cycle origin, so the
  plugin must wait for a running transport to read it (it already waits for
  the audio context). If the transport has not started, the plugin falls back
  to the session's own origin.
- `foxy.transportPosition()` is exposed, so a performer (or a tool) can see
  where the transport is.
- Foxy's core is unchanged; the decision lives in the host adapter.
- The demo becomes a regression check: with the lock, the markers line up.
- The lock is **the default** for a host with a transport. A host without one
  (standalone Node, Flok) has no cycle to lock to and keeps its own origin.

## Follow-ups

- If the host's tempo changes while Foxy is locked, the bar grid follows the
  new tempo (the tempo event already does this) — but a *phase* change in the
  host (a transport restart) would move the host's cycle 0 under Foxy's feet.
  The lock has to be re-read on a transport restart, or the grid will drift.
- The lock is currently a host-adapter decision. If Foxy is to be
  synchronisable with Strudel in *any* host — not only webdron — the phase
  concept belongs in Foxy's core as something a host can set, with webdron as
  the first implementation. That is part of the requirements work, not of this
  ADR.
