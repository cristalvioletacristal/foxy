# ADR 0003 — Phase-continuous re-evaluation

- **Status:** accepted
- **Date:** 2026-12-09

## Context

Foxy reset the pattern cursor on every in-place re-evaluation: `Player.play()`
set `step = 0` when it swapped a playing player's definition
(`src/player.js`, update branch), and `advanceUntil()` did the same when a
staged update landed on its boundary.

FoxDot does not do this. Its cursor is an absolute step counter, `event_n`
(`FoxDot/FoxDot/lib/Players.py:702`, `:1427-1433`), and the block that
re-quantises and re-counts a player is guarded by `if self.isplaying is False`
(`Players.py:874-905`), so a playing player is never re-counted. A new pattern
is simply indexed by the continuing counter, `event_n % newLength`. Measured
against the pinned checkout: re-assigning a five-character pattern at
`event_n = 18` produced index `18 % 5 = 3`, mid-bar, with no rescheduling.

Musical time is not the explanation. FoxDot's `dur` is in **beats**, not
cycles: `dur` advances the player's beat position with no unit conversion
(`Players.py:680`, `:696`, `:698`), and beats are converted to seconds only at
send time (`TempoClock.py:394-397`). The default `dur` is `0.5` for the sample
player and `1` otherwise (`Players.py:607`), which Foxy already matches
(`src/player.js`, `asDefaultDuration`). The conversion factor between the two
is 1.0 — see [docs/FOXDOT-PARITY.md](../FOXDOT-PARITY.md#musical-time).

So Foxy's units were right and its phase was wrong. Every re-evaluation
shifted the pattern relative to the bar by up to one step, and by up to
`newLength - 1` steps when the pattern length changed. That is the reported
symptom: a line like `p1.play("x.", {dur: 1/4})` that is re-run often does not
keep looping on the same beat. Measured on the step grid of that line, the old
behaviour put 10 of 20 hits off the 0.5-beat grid; the behaviour decided here
puts every hit on it.

## Decision

A re-evaluation keeps the pattern cursor.

- `step` counts steps generated since the last restart (a fresh start, or an
  aligned swap). It is advanced for emitted steps **and** for steps skipped
  after a scheduler gap (`src/player.js`, `advanceUntil`), so it stays an
  absolute counter.
- A step-quantised update (`"step"`, the default, and also `"now"`/`false`)
  keeps `step`. The new pattern is indexed by the continuing counter, which
  `Pattern.getitem` already reduces modulo the pattern length and uses for
  nested lace cycles (`src/patterns/pattern.js`, `getitem`).
- A **fresh start** resets `step` to 0, as FoxDot's `reset()` does
  (`Players.py:899`).
- An **aligned** update (`quantise: "bar"`, `"beat"`, `true`, or a beat number)
  restarts the cursor at 0. An aligned swap means "new pattern, from the top",
  and preserving the cursor there would start the pattern mid-pattern on the
  downbeat and defeat the option. The swap happens on the boundary when it is
  still ahead, and on the next generated step when the boundary has already
  passed inside the lookahead. This is Foxy's own extension — FoxDot never
  re-quantises a playing player — and it is the escape hatch for a performer
  who wants the old behaviour.
- A **graceful stop** (`stop()`) is cancelled by a redefinition in the same
  edit: the voice keeps playing and keeps its cursor, because the performer
  redefined it. A `play()` in a later edit, after the voice has actually
  stopped, is a fresh start at the next bar.
- FoxDot's `dur`-change rephase (`dur_updated()`, `Players.py:779-785`;
  `count()`, `:707-777`) is **not** adopted. Foxy emits events inside the
  lookahead horizon, so events are already scheduled and cannot be un-sent;
  re-deriving `nextBeat` against a beat-0 grid could duplicate or drop them,
  and Foxy players usually start at the next bar rather than at beat 0, so the
  anchor does not transplant. A `dur` edit keeps `nextBeat`, keeps `step`, and
  applies the new duration from the next generated step. Re-deciding this is a
  separate question.
- The event object contract is unchanged. `beat`, `dur`, `sus` and the rest
  keep their meaning; only *which* pattern value is emitted at a given step
  changes.

## Consequences

- The update boundary in the live-coding contract changes from "restarts the
  pattern cursor at the edit boundary" to "keeps the pattern cursor, unless the
  update is quantised to an aligned boundary". `AGENTS.md`,
  `docs/LIVECODING.md`, `docs/SPEC.md`, `docs/FOXDOT-PARITY.md` and
  `docs/ROADMAP.md` follow this ADR.
- A re-evaluated pattern of a different length now starts at
  `step % newLength` instead of at its first value. For a performer this means
  a shorter or longer pattern can enter mid-pattern; `{quantise: "bar"}` gives
  the aligned start instead.
- `GeneratorPattern` values (for example `PRand`) are indexed without an
  argument, so they do not follow the counter; a freshly constructed generator
  still restarts its own sequence. Parity there was already only approximate
  (`docs/FOXDOT-PARITY.md`).
- The change is a deliberate divergence from the previous Foxy behaviour and a
  deliberate alignment with FoxDot. It is cheap to revert (two hunks) if
  rehearsal shows that mid-pattern entry is unwelcome.
