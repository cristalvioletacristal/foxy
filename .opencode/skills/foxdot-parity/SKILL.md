---
name: foxdot-parity
description: Use when a question is about what FoxDot does — its musical time, its play strings, its characters, its player semantics — or when a Foxy behaviour must be matched against FoxDot. Answers from the real FoxDot source, not from memory.
---

# FoxDot parity

Foxy claims FoxDot parity in `docs/FOXDOT-PARITY.md`. Claims there must come
from the **real** FoxDot source, not from recollection: an earlier hand-written
character map contradicted FoxDot's own table and was only caught by reading
`FoxDot/FoxDot/lib/Buffers.py`.

## The source of truth

| Question | Where |
| --- | --- |
| Musical time, `dur`, `sus`, bar length, tempo | `FoxDot/FoxDot/lib/TempoClock.py`, `FoxDot/FoxDot/lib/Players.py` |
| Play characters and their sample folders | `FoxDot/FoxDot/lib/Buffers.py` (`DESCRIPTIONS`, `nonalpha`, `_symbolToDir`) |
| Play-string grammar | `FoxDot/FoxDot/lib/Patterns/Parse.py`, `PlayString.py` |
| Pattern algebra, lacing, generators | `FoxDot/FoxDot/lib/Patterns/Main.py`, `PGroups.py`, `Generators.py` |
| Player semantics (start, update, phase) | `FoxDot/FoxDot/lib/Players.py` |

The checkout at `FoxDot/` is **read-only** (revision `affae58`). Read it; never
change it.

## How to answer a parity question

1. **Read the code, not the docs.** FoxDot's own documentation is often looser
   than its code. `DESCRIPTIONS` is documentation only; the *resolution* is in
   `_symbolToDir` and `getBufferFromSymbol`.
2. **Run it when the code is ambiguous.** FoxDot imports without SuperCollider
   for the pattern and timing parts. Copy the import-suppression trick from
   `tools/extract-fixtures.py` (it redirects stdout/stderr around the import),
   then drive `Player.__call__` by hand with a `TempoClock` whose `schedule`
   and `start` are stubbed. A measured answer beats a plausible one.
   Note: the sample player's synthdef is the **string** `"play1"`/`"play2"` —
   `Settings.SamplePlayer` is an object that compares equal to those strings
   but is not hashable, so passing it directly raises `TypeError`.
3. **Check the fixture oracle.** `tools/extract-fixtures.py` reads the FoxDot
   checkout and writes `tools/fixtures/foxdot-fixtures.json`. Extend it when a
   new semantic needs a machine-checkable answer; the test suite compares
   Foxy against that file.
4. **Record the answer** in `docs/FOXDOT-PARITY.md` under "Copied semantics",
   "Deliberate changes" or "Partial or not implemented", with the citation.

## Rules that are easy to get wrong

- **FoxDot's musical time is beats, not cycles.** `dur` advances the player's
  beat position with no unit conversion (`Players.py:680`, `:696`); beats
  become seconds only at send time (`TempoClock.py:394-397`). The default
  `dur` is `0.5` for the sample player and `1` otherwise (`Players.py:607`).
  A 4/4 bar is 4 beats, so an eight-character play string at the default
  duration is exactly one bar. **This revision of FoxDot has no `cps` at all** —
  "cycle" is a derived notion, not something FoxDot implements.
- **A play character means what FoxDot's table says.** Letters map to
  `<letter>/lower|upper` folders; punctuation maps to `_/<longname>`
  (`Buffers.py:31-124`). `-` is the **closed hi-hat**, `=` the open hat, `*`
  and `H` the clap, `~` the ride, `#` the crash, `x` the bass drum, `o` the
  snare. Whitespace, `.` and any unmapped character are **silence**
  (`Buffers.py:239-249`).
- **FoxDot does not stretch a pattern to a bar.** A pattern's repeat period is
  `length × dur` beats; a nine-character line at the default duration spans 4.5
  beats and drifts across the bar. Strudel/Tidal stretch to the cycle; FoxDot
  does not.
- **A playing player is never re-quantised.** FoxDot's re-count block is
  guarded by `if self.isplaying is False` (`Players.py:874-905`), so an
  overwrite is heard at the next step, mid-bar. The cursor is an absolute
  step counter (`event_n`) and is not reset.
- **A stopped player starts at the next bar** (`next_bar()` is the next
  multiple of `meter[0]` beats, `TempoClock.py:686-689`).

## When Foxy differs on purpose

Foxy may diverge, but the divergence must be recorded in
`docs/FOXDOT-PARITY.md` with the reason. Two that exist today: Foxy has no
`>>` overloading (the voice facade replaces it), and Foxy's core treats only
`.` and whitespace as rests, leaving every other character to the sink's
sample alphabet — so in the superdough backend `-` is a closed hat, while in
FoxDot it is also a closed hat, but Foxy's *core* is agnostic about it.

## Sinks decide the sample, the core decides the rest

FoxDot's character resolution is part of its player; Foxy's is the sink's
(`DEFAULT_PLAY_SAMPLE_MAP` in `src/sinks/superdough.js`). When checking a
character, check both: what the core does with it (a rest or a degree) and
what the backend does with it (a sample or silence).
