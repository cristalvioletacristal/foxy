---
description: Answer a FoxDot parity question from the real source and record the answer
agent: explorer
subagent: true
---

Answer one FoxDot parity question and record the answer. Load the
`foxdot-parity` skill first.

The question:

$ARGUMENTS

## What to do

1. Read `docs/FOXDOT-PARITY.md` — if the question is already answered there,
   say so, cite the line, and stop.
2. Otherwise read the real source in the read-only `FoxDot/` checkout. If the
   code is ambiguous, run it: copy the import-suppression trick from
   `tools/extract-fixtures.py`, drive `Player.__call__` by hand with a
   `TempoClock` whose `schedule` and `start` are stubbed, and report what you
   measured. The sample player's synthdef is the string `"play1"`/`"play2"`.
3. Compare with Foxy's behaviour: read the relevant `src/` file, and if Foxy
   differs, say whether the difference is deliberate (it should be recorded in
   `docs/FOXDOT-PARITY.md`) or a bug.
4. Update `docs/FOXDOT-PARITY.md`: add the fact to "Copied semantics", or a
   "Deliberate changes" entry with the reason, or a row in "Partial or not
   implemented". Cite `path:line` for the FoxDot source and name the Foxy
   file for the behaviour.
5. If the answer needs a machine-checkable form, extend
   `tools/extract-fixtures.py` and add the matching assertion to the test
   suite, then run `npm test`.

Report: the answer, the evidence (citations and measurements), what you changed,
and anything you could not verify. Do not change behaviour in `src/` — if Foxy
is wrong, say so and stop; that is a separate decision.
