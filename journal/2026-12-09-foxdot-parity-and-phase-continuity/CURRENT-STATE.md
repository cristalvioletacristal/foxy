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

## Verified

- `npm test`: **161 pass, 0 fail** (the brief recorded 158; the suite grew since).
- `npm run test:webdron`: **PASS**, `schedulingVerified: true`, p1=18 / p2=18 /
  p3=71 events, 0 exceptions (patched plugin from `patches/webdron/`; the local
  checkout was patched for the run and restored afterwards).
- Phase A/B: old 10 of 20 hits off the 0.5-beat grid, new 17 of 17 on it.

## Next

1. **Audio stability.** The `setInterval` scheduler still drops notes after a
   stall, and the 250 ms `cps` polling can churn the tempo map. See
   [TECHNICAL-NOTES.md](TECHNICAL-NOTES.md#5-audio-stability-still-open).
2. **Manual audible check.** Play a full set in a real browser: re-evaluate a
   line mid-groove, change tempo, trigger a bad block, `hush()`. Headless
   automation cannot verify sound.

## How to reproduce

```bash
npm test
npm run test:webdron   # needs the webdron dev server and Chromium
```
