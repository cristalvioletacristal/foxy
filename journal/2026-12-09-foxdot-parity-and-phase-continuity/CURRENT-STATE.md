# Current state

Pickup notes for the next session.

## Done

- FoxDot musical time is documented as **beat-based** (factor 1.0 against
  Foxy); see [docs/FOXDOT-PARITY.md](../../docs/FOXDOT-PARITY.md#musical-time).
- Phase-continuous re-evaluation is implemented under
  [ADR 0003](../../docs/adr/0003-phase-continuous-reevaluation.md): a
  step-quantised update keeps the pattern cursor (`step % newLength`), a fresh
  start resets it, and an aligned update restarts it.
- The `-` character is documented as a deliberate, backend-dependent
  difference (FoxDot rest vs superdough closed hat); it was **not** changed.
- `docs/FOXDOT-PARITY.md`, `docs/SPEC.md`, `docs/LIVECODING.md`,
  `docs/ROADMAP.md`, `AGENTS.md`, `CONTRIBUTING.md`, `README.md` and
  `CHANGELOG.md` now describe the ADR 0003 contract.
- The play-character map is derived from FoxDot's own table
  (`src/sinks/superdough.js`): characters map to the banks the host loads, and a
  character with no faithful target is silent, as in FoxDot.
- The update boundary is a sticky per-player policy (`setQuantise` on the
  player, session, or voice); a per-call `quantise` still wins once.
- [ADR 0004](../../docs/adr/0004-injectable-tick-and-tempo-events.md): the
  scheduler tick source is injectable, a step may be late by at most its own
  length, the sink shares the clock's time domain, and the webdron plugin uses
  `onClockTick`/`onTempoChange` with the fallback poll released on dispose.

## Verified

- `npm test`: **178 pass, 0 fail**.
- `npm run test:webdron`: **PASS** against the plugin from `patches/webdron/`
  (`schedulingVerified: true`, 0 exceptions; the local checkout is stale, so the
  plugin was copied in for the run and the checkout restored afterwards).
- Phase A/B: old 10 of 20 hits off the 0.5-beat grid, new 17 of 17 on it.
- Late-tick A/B: a 1.5 s stall emitted 3 stale kicks at once under the
  bar-sized grace and 1 kick in time under the step-duration grace; 3 s and 6 s
  stalls resume at the current position in both.

## Next

1. **Audio stability (verify by ear).** ADR 0004 addresses the two causes: the
   tick source is now the host's audio clock (never throttled), tempo follows
   `onTempoChange` instead of a 250 ms poll, and a late step is judged against
   its own length. What remains is the manual rehearsal below. See
   [TECHNICAL-NOTES.md](TECHNICAL-NOTES.md#6-adr-0004-the-tick-source-and-the-lateness-rule).
2. **Manual audible check.** Play a full set in a real browser: re-evaluate a
   line mid-groove, change tempo, trigger a bad block, `hush()`. Headless
   automation cannot verify sound.

## How to reproduce

```bash
npm test
npm run test:webdron   # needs the webdron dev server and Chromium
```
