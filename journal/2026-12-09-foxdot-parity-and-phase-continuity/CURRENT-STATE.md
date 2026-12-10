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
- The `webdron/` checkout was rebuilt from the series for the first time
  (`tools/setup-webdron.sh`: pinned base, all five patches, submodules, then
  `pnpm install`, `pnpm build:core`, `pnpm dev`). The rebuild exposed a real
  gap: the editor plugin imports `@foxy/index.js`, but the series carried no
  Vite alias for it (the old fork checkout had one), so a series-built checkout
  could not resolve Foxy. The alias and the `fs.allow` entries are now in
  patch 3.

## Verified

- `npm test`: **181 pass, 0 fail**.
- `npm run test:webdron`: **PASS** against the rebuilt checkout
  (`schedulingVerified: true`, 0 exceptions; it also checks the example chips
  and that `foxy.V`, `foxy.P`, `foxy.TimeVar`, `foxy.parsePlayString` reach the
  editor).
- Phase A/B: old 10 of 20 hits off the 0.5-beat grid, new 17 of 17 on it.
- Late-tick A/B: a 1.5 s stall emitted 3 stale kicks at once under the
  bar-sized grace and 1 kick in time under the step-duration grace; 3 s and 6 s
  stalls resume at the current position in both.

## Also decided and done in this session

- **ADR 0005 is accepted.** Being synchronisable with Strudel is a
  requirement (R13), so the host's cycle origin is the anchor for Foxy's bar
  grid: the plugin creates the clock with a time provider offset by
  `core.transportPosition().origin`. The host side is in place (the fifth core
  patch); the plugin's clock is not anchored yet, and a transport restart has
  to re-read the lock.
- **The demos are now only livecoding ones.** `demo/standalone.html` (a manual
  test harness) and `demo/synth-presets.html` (a preset playground) are gone;
  their live-coding role is covered by the editor's example chips and by
  `demo/webdron-bridge.html`. The API reference moved out of `demo/` to
  `docs/reference.html`, because it is a reference and not a demo.

## Next

1. **Manual audible check.** The one thing no automation can do: play a full
   set in a real browser — re-evaluate a line mid-groove, re-evaluate with a
   different pattern length, `p1.setQuantise("bar")`, a tempo change, a
   deliberate stall (switch tabs), a bad block, `hush()`. The
   `/audible-check` command has the checklist and records the outcome.
2. **ADR 0005 — host cycle/phase lock.** Gated on what the rehearsal shows:
   webdron exposes no public cycle-boundary callback, but it does export
   `scheduler` and `getCps()`, and Strudel's `Cyclist.now()` reads the host's
   cycle position, so a lock is possible without a new host patch.
3. **The FoxDot parity backlog**, in the order the architect costed it:
   `rev` and the effects naming (`verb`/`delay`/`room` — superdough calls them
   `room`/`delay`), then `Pvar`, then the expensive ones (`every`, `follow`).
   Each needs an oracle fixture and a live-coding regression test.
4. **The tooling** the project now carries: the `foxdot-parity` skill, and
   the `/parity`, `/probe-audio`, `/decision`, `/webdron-sync` and
   `/audible-check` commands.

## How to reproduce

```bash
npm test
npm run test:webdron   # needs the webdron dev server and Chromium
```
