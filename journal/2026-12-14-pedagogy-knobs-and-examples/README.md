# 2026-12-14 — the knobs, the examples, and what the project owes the reader

**Snapshot time:** 2026-12-14 (the session that began on the 13th, closed
after midnight)
**Repo:** `<home>/git-repos/foxy`
**Continues:** [`2026-12-13-phase-lock-and-cleanup/`](../2026-12-13-phase-lock-and-cleanup/)

## Where the project stands

- **The host phase lock works** (ADR 0005) and is **asserted by the smoke**:
  the smoke starts webdron's transport, checks that Foxy locked, that the
  re-lock was reported and that the two grids are within a tenth of a beat —
  then changes the tempo and checks it again. Both read `deltaBeats: 0`.
- **The re-lock** (ADR 0006) follows the host's grid when it moves: a tempo
  change, a transport that starts later, a transport that restarts. The
  correction is *measured* (the phase error within a bar), never copied from
  the host's origin — copying it was wrong by two orders of magnitude.
- **The knobs** are policies, written flat in the voice declaration:
  `quantise` (where *this* update is heard), `update-quantise` (the sticky
  policy), and `relock-when` / `relock-phase` / `relock-small` (the voice's
  re-lock policy).
- **The examples** live in `examples/` in the repository; the patch series
  carries the same files and a test checks that the two agree.
- **The tracker** is GitHub issues; the **journal** is the session record; the
  **ADRs** are the decisions. `v0.4.0` is released; `main` is pushed.
- The webdron dev server is the only long-lived process (the smoke cleans up
  after itself now: it refuses to run when the CDP port is taken, kills its
  browser group on exit and on SIGINT/SIGTERM, and removes its profile).

## The owner's remarks

These are the principles the work now answers to. They are recorded here
because they are project *guidelines*, not a task list.

> there needs to be proper documentation of the use of the knobs. the quantise
> and relock examples don't properly show all options so i don't know how to
> use them live. nothing in this project is useful if it's not being explained
> in the best didactic and pedagogical way possible to humans. These are
> project guidelines.

> The examples should have way more executable lines, showing all possibilities
> and options. This is to add to the examples guidelines we will design.

> about the "short grilling"
> 1: i don't understand "checklist" "style guide" and "template file". But i
> guess it needs to be both 3 things.
> 2: they are way too small. They should serve as a pedadogical documentation,
> because anyone who wants to use foxy needs to know all the possibilities. We
> will soon need to build an interactive web documentation too (add task)
> 3: the code in the examples must be traced for errors. you dont need to test
> the audio in the examples, only the code.
> 4: concept sounds interesting. I don't fully grasp it but if you say will be
> more didactic/pedagogical/instructive, i feel like we can try. save this as
> decision of course, we might want to change it later.
> 5: you make the examples with what you know. later i will work on the musical
> aspect of them separately. they should be based on music from Pernambuco and
> Brazil's northeastern and northern traditional and popular cultural
> expressions, such as maracatu, frevo, carimbó, côco de roda. But this is an
> issue for later! it must be a planned out implementation. for now it's just a
> task to add.

> the knobs should be easy to type fast. changing the name to a smaller one, is
> good, but it would be perfect to remove the necessity of the "" and use short
> words. But readability and understandability is still a priority, because i
> think that's one of foxdot's strongest points, so never arbitrarily reduce a
> term. we should treat the form seriously, because on live-coding concerts the
> audience always watches the screen, so it's nice if they understand the code,
> but it still needs to be quickly typeable.

> let's not grill on 11 yet. I need to go to sleep and close this, so add it all
> to the journal with special attention to the last things you wrote and these
> things i wrote in this message (basically, the current state including all my
> last remarks).

## The decisions taken in this message

| Question | Decision |
| --- | --- |
| What is the examples' guideline? | **All three** — a checklist (something the tooling can check), a style guide (prose) and a template (a file each example starts from). |
| How big? | **Not a checklist — pedagogical documentation.** Anyone who wants to use Foxy has to be able to find out what is possible, without reading the source. |
| What does the tooling check? | **The code, not the audio.** The examples are traced for errors: every line must be valid and must run. Whether it *sounds* like what it claims is a human judgement. |
| One file per topic, or per concept? | **Per concept.** A concept appears in one file, so it can be taught once and cannot drift between copies. Reversible if it stops being the better shape. |
| Who writes the musical content? | **The agent writes what it knows; the owner writes the music.** The examples should be based on music from Pernambuco and the north-east and north of Brazil — maracatu, frevo, carimbó, côco de roda. That is a task, and a planned one. |
| The knobs' form | **Open, and treated as a decision.** Typable without quotes *and* readable on a concert screen; never shorten a term arbitrarily. |
| `foxy-doctor`? | **A task, not tonight.** The leftovers are gone (the smoke cleans up after itself), but the class of problem deserves a command. |

## The open tasks (all in the tracker)

| Issue | What it is |
| --- | --- |
| #11 | The example guidelines — now a checklist, a style guide *and* a template, sized as pedagogical documentation (decisions recorded above). |
| #12 | Document every knob option, and show all of them in the examples. |
| #13 | Rename `update-quantise` to **`cue`**, and let it take a bar-relative value (like `dur`: a duration in the bar, `1/2` by default in FoxDot). |
| #14 | The knobs' form: typable without quotes, readable on a screen, never arbitrarily short. |
| #15 | An interactive web documentation for Foxy. |
| #16 | The examples' musical content: Pernambuco and the north-east and north of Brazil. |
| #17 | `foxy-doctor`: a command that reports stray servers, browsers and profiles. |

## What the next session should start with

1. Read this entry and the owner's remarks in it. They are the brief.
2. The phase lock is done and proven; the next *decisions* are the knobs' form
   (#14) and the examples' shape (#11) — both are grilling-sized, and both
   want the owner's answers before code.
3. The examples' content work (#12, #16) is the owner's musical judgement
   with the agent's typing; the tooling already checks that the code runs.
4. Nothing here needs a new ADR except a change to the *contract* (the `cue`
   rename is one: it changes what a play option means, so it wants an ADR or a
   line in SPEC with the rationale).
