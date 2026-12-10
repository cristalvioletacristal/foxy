# Session Journal: FoxDot parity and phase-continuous re-evaluation

- **Date (local):** 2026-12-09
- **Repo:** `<home>/git-repos/foxy` (git `main`), nested `webdron/` checkout
- **Authoring context:** OpenCode agent session (assistant) working with user `violeta`
- **Continues:** [`../2026-12-09-voice-facade-and-audio-stability/`](../2026-12-09-voice-facade-and-audio-stability/)
- **Purpose of this entry:** settle the open `dur`-unit question against the
  FoxDot source, replace the pattern-cursor restart on re-evaluation with
  phase-continuous behaviour (ADR 0003), and record what the `-` character
  really means.

## 1. The `dur` unit question, answered

The previous entry hypothesised that FoxDot's `dur` is in cycles and that Foxy
was therefore four times too fast. Reading the pinned FoxDot checkout disproves
that. `dur` advances the player's beat position with no conversion
(`FoxDot/FoxDot/lib/Players.py:680`, `:696`) and beats become seconds only at
send time (`FoxDot/FoxDot/lib/TempoClock.py:394-397`). The factor is 1.0:
Foxy's units already match. The full record with citations is in
[docs/FOXDOT-PARITY.md](../../docs/FOXDOT-PARITY.md#musical-time).

This revision has no `cps` symbol at all; tempo is bpm-based (default 120,
`TempoClock.py:76`), and a cycle is just one 4/4 bar.

## 2. Phase-continuous re-evaluation (ADR 0003)

FoxDot's cursor is an absolute step counter, `event_n` (`Players.py:702`,
`:1427-1433`), and it is not reset when a playing player is re-assigned: the
re-count block is guarded by `if self.isplaying is False`
(`Players.py:874-905`). Foxy used to reset `step` to 0 on every in-place
update, which shifted the pattern relative to the bar by up to one step per
edit.

ADR [0003](../../docs/adr/0003-phase-continuous-reevaluation.md) changes that:

- a step-quantised update (the default `"step"`, and `"now"`/`false`) keeps the
  cursor, and the new pattern is indexed `step % newLength`;
- a fresh start resets the cursor to 0, as FoxDot's `reset()` does;
- an aligned update (`"bar"`, `"beat"`, `true`, or a beat number) restarts the
  cursor at 0, as the escape hatch;
- FoxDot's `dur`-change rephase is deliberately not adopted, because Foxy emits
  inside the lookahead horizon and cannot un-send already-scheduled events.

The event object contract is unchanged; only which pattern value is emitted at
a given step changes.

## 3. The `-` character: a finding, not a fix

FoxDot spells a rest as `-` (`FoxDot/docs/guides/gettingstarted.rst:59` shows
`play("x-o-")`; its sample player defaults to the silent degree `" "`,
`Players.py:610`). In Foxy, `-` is not a rest: the core treats only `.` and
whitespace as rests and passes every other character to the sink, and the
superdough backend maps `-` to the closed hat. That difference is deliberate -
the core is backend-agnostic and the sink's sample alphabet decides - and it
was left unchanged. The experiment that tried to make `-` a rest is recorded in
[TECHNICAL-NOTES.md](TECHNICAL-NOTES.md#3-the-dash-character).

## 4. Results

| Check | Result |
| --- | --- |
| `npm test` | **181 pass, 0 fail** |
| `npm run test:webdron` | **PASS** - `schedulingVerified: true`, 0 exceptions against the checkout rebuilt from `patches/webdron/` (no copied files) |
| A/B phase measurement | old: 10 of 20 hits off the 0.5-beat grid; new: 17 of 17 on it |
| Late-tick A/B | 1.5 s stall: old 3 stale kicks at once, new 1 kick in time; 3 s and 6 s stalls resume at the current position in both |

## 5. What is still open

The first two audio-stability items from the previous entry are addressed by
ADR 0004 (section 9):

- the scheduler now takes the host's audio-thread clock as its tick source, and
  a step is judged against its own length;
- tempo follows `onTempoChange`; the 250 ms `cps` poll is only a fallback;
- the manual audible check in a real browser is still owed.

See [CURRENT-STATE.md](CURRENT-STATE.md) and [CLEANUP.md](CLEANUP.md).

## 6. Requirements review

The session began as a review of the project against its own requirements
([docs/REQUIREMENTS.md](../../docs/REQUIREMENTS.md)): what is met with
evidence, what is only partly met, and what is still an open decision. Two
findings drove the rest of the work: the play-character map did not match
FoxDot, and the scheduler's lateness rule was the audible "glitch".

## 7. Sample-map audit

`DEFAULT_PLAY_SAMPLE_MAP` was hand-written. Read against FoxDot's own table
(`FoxDot/FoxDot/lib/Buffers.py:31-124`, meanings at `:54-91`) it was wrong:
`h` played a hi-hat (FoxDot: finger snaps), `H` a hi-hat (clap), `s`/`S` a snare
(shaker/tambourine), `d`/`D` a bass drum (woodblock/dirty snare), `+` a hi-hat
(clicks), `~` a crash (ride) and `^` a hi-hat ("Donk"). Several targets were
banks the host does not load. The map is now derived from FoxDot's table and
mapped onto `tidalcycles/uzu-drumkit`, the pack webdron loads; characters with
no faithful target are silent, as in FoxDot, and an unmapped character no
longer throws (it used to quarantine the voice). Details:
[TECHNICAL-NOTES.md](TECHNICAL-NOTES.md#7-the-sample-map-audit).

## 8. Strudel findings, and why Foxy keeps its own clock

Strudel was compared against Foxy:
`/tmp/opencode/strudel/packages/core/cyclist.mjs:62-66` drops a late hap
(`skip query: too late`) rather than catching up, so adopting the host
scheduler would change the tick cadence but not the drop policy. Strudel is
cycle-based: no beat time, no per-player session semantics. The architect's
verdict was that Strudel would not have avoided Foxy's problems - they are about
phase, lateness and the clock domain, not pattern algebra. It did not change the
open decision in
[docs/REQUIREMENTS.md](../../docs/REQUIREMENTS.md#open-decisions), which still
weighs a Strudel-backed engine on its merits.

## 9. ADR 0004: the tick source, lateness and tempo

[ADR 0004](../../docs/adr/0004-injectable-tick-and-tempo-events.md) makes the
tick source injectable (webdron passes `onClockTick`), judges a late step
against its own length instead of a bar, puts the sink's deadline in the
clock's time domain, and follows `onTempoChange` instead of polling. Measured:
a 1.5 s stall emitted **3 stale kicks at once** under the old rule and **1 kick
in time** under the new one. See
[TECHNICAL-NOTES.md](TECHNICAL-NOTES.md#6-adr-0004-the-tick-source-and-the-lateness-rule).

## 10. The webdron checkout rebuilt from the series

For the first time `webdron/` was rebuilt from `patches/webdron/` alone
(`tools/setup-webdron.sh`: pinned base, all five patches, submodules, then
`pnpm install`, `pnpm build:core`, `pnpm dev`). It exposed a gap the old
checkout had hidden: the editor plugin imports `@foxy/index.js`, but the Vite
alias lived only in the old checkout's fork history, so the series was
incomplete and a series-built checkout could not resolve Foxy at all. The
alias and the `fs.allow` entries are now in patch 3. The smoke runs against the
built checkout with no copied files and passes (`schedulingVerified: true`,
0 exceptions); it also checks the example chips and the API globals. See
[TECHNICAL-NOTES.md](TECHNICAL-NOTES.md#8-rebuilding-the-webdron-checkout-from-the-series).
