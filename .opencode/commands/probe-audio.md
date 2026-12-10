---
description: Measure Foxy's audio timing in a browser and say what the wobble is
agent: audio-lab
subagent: true
---

Measure Foxy's timing in a real browser and turn the numbers into a verdict.
The question:

$ARGUMENTS

## Setup

The webdron dev server must be running on `http://localhost:3000/` and the
checkout must carry the **patched** plugin (see `/webdron-sync`); otherwise the
measurement is of the wrong code. Chromium is at `/usr/bin/chromium`.

Reuse the CDP harness in `tools/webdron-smoke.mjs` — it already launches
Chromium over the DevTools protocol, dispatches real key events (a trusted
gesture is needed before the AudioContext can start) and evaluates code in the
page. Write your probe script under `/tmp/opencode/`, never in the repository.

## What to measure

For at least 60 seconds of a running set, record:

1. **Tick cadence** — the interval between successive scheduler ticks, and its
   p99. Foxy's scheduler is pumped by the host's AudioWorklet clock
   (`onClockTick`, ~43 ms); a `setInterval` cadence or a jitter above the
   lookahead means the host is not driving it.
2. **Clock drift** — `foxy.status().beat` against the audio clock
   (`ac.currentTime`), sampled every 250 ms. The difference must be constant:
   a drift that grows is a tempo-map problem, a difference that wobbles is a
   re-anchoring problem.
3. **Reported bpm** — `foxy.status().bpm` every 250 ms. It must not flicker
   while the host's `cps` is constant.
4. **Real inter-onset times** — the actual audio onsets of one kick, taken from
   the sink, not the scheduled beats. Compare them with the scheduled beats: a
   constant offset is a latency, a varying offset is a wobble.
5. **A deliberate stall** — block the main thread for 1.5 s (and separately for
   3 s) and watch what happens: with ADR 0004 the notes after the stall must
   resume in time, not as a burst of stale notes.

## Verdict

Finish with one of:

- **tempo** — the reported or effective bpm moves (look at the tempo map and
  the host's `cps`).
- **phase** — the pattern drifts relative to the bar (look at the pattern
  cursor and the update boundary).
- **clock origin** — a constant offset between the scheduled and the actual
  onset (the clock and the sink are in different time domains).
- **stable** — none of the above: the numbers are within the stated tolerance.

State the numbers, not the conclusion first: for every claim give the measured
value, the tolerance it is compared against, and where the measurement came
from. Say plainly what you could not measure (a headless browser can freeze
`AudioContext.currentTime`, which makes the timing numbers meaningless — if
that happens, say so instead of reporting the numbers).
