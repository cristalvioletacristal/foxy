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
| `npm test` | **161 pass, 0 fail** (the brief recorded 158; the suite grew before this note was written) |
| `npm run test:webdron` | **PASS** - `schedulingVerified: true`, p1=18 / p2=18 / p3=71 events, 0 exceptions (patched plugin from `patches/webdron/`; the local checkout was patched for the run and then restored) |
| A/B phase measurement | old: 10 of 20 hits off the 0.5-beat grid; new: 17 of 17 on it |

## 5. What is still open

The audio-stability work from the previous entry is unchanged:

- the `setInterval` scheduler drops notes after a long stall;
- the 250 ms `cps` polling can churn the tempo map;
- the manual audible check in a real browser is still owed.

See [CURRENT-STATE.md](CURRENT-STATE.md) and [CLEANUP.md](CLEANUP.md).
