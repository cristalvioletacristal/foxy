---
description: Run an architecture decision from facts to an ADR, with specialists in the loop
agent: oracle
subagent: true
---

Decide one architecture question and record it as an ADR. The question:

$ARGUMENTS

## Procedure

**1. Facts first — do not argue before you know.** Establish, from the source,
what is actually true today:

- Read `docs/REQUIREMENTS.md`: the decision must serve the requirements, and
  the requirement it touches is named in the ADR.
- Read the code that would change (`src/`), and the upstream or host source it
  would depend on. For a FoxDot question, use the `foxdot-parity` skill and
  the read-only `FoxDot/` checkout. For a host question, `docs/HOST-SEAMS.md`
  and the webdron checkout.
- If the question is "should we adopt X", look at X's real source (clone it if
  needed, under `/tmp/opencode/`), not at its documentation.

**2. Options, with mechanics.** For each option that could reasonably win:
what survives, what is thrown away, what the performer experiences, the
dependency and packaging consequences, the effort, and how reversible it is.
Adjectives are not mechanics: "simpler" and "more modern" are not options.

**3. The recommendation, with falsifiers.** Say which option you recommend and
what would prove you wrong. Say the cost of being wrong, and whether the
options are reversible at different prices — that asymmetry is usually the
deciding argument, and it should be stated as such.

**4. The ADR.** Write `docs/adr/NNNN-<slug>.md` in the house style: Title,
Status, Date, Context (the measured facts, with citations), Decision,
Consequences. One paragraph of Context per fact that matters. Name the
requirements it serves.

**5. Consequences on the ground.** If the decision changes a contract, say
which files must change with it (`AGENTS.md`, `docs/SPEC.md`,
`docs/LIVECODING.md`, `docs/REQUIREMENTS.md`, the tests). Do not change the
code in this lane: the decision and the implementation are separate steps.

Report: the recommendation, the two or three facts that decided it, the ADR you
wrote, and what must change next.
