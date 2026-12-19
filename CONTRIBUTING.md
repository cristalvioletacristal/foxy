# Contributing to Foxy

Foxy is a live-coding library: you edit code while it keeps playing. That
makes its contract narrow and strict. Read this before changing anything.

## Run the tests first

```bash
npm test              # 199 cases, including the live-coding contract gate
npm run test:watch    # while working
```

The test script names the test files explicitly (`node --test test/*.test.js`)
because `node --test <directory>` stopped meaning "search this directory" in
Node 22 — CI runs the suite on Node 20, 22, 24 and 26.

The core has no dependencies, so there is nothing to install.

For the webdron integration you also need a browser and a patched webdron
checkout:

```bash
tools/setup-webdron.sh
cd webdron && pnpm install && pnpm build:core && pnpm dev
npm run test:webdron          # in another terminal
```

The smoke test proves wiring, routing and the compiler path. It **cannot**
prove audibility — a headless browser may have no audio device — so audio
claims have to be verified by ear in a real browser.

## The contract you must not break

- **One player per name.** `session.player(name)` and `foxy(name)` return the
  same player. Re-evaluating a name updates that player; it never creates a
  second scheduler entry.
- **The clock is monotonic.** Tempo changes never move the playhead.
  `clock.bpm = x` is immediate, `session.setBpm(x)` is quantised to the next
  bar. Numeric past beats throw `RangeError`.
- **Errors are isolated.** A player that throws is reported and quarantined;
  the clock and the other players keep running. `status()` never throws.
- **New players start at the next bar.** A re-evaluated player keeps its phase
  and its pattern cursor (indexed `step % newLength`); an aligned update
  restarts the cursor. See `docs/adr/0003-phase-continuous-reevaluation.md`.
- **Durations are tempo-aware.** Use `clock.beatDuration(beats, atBeat)`, not
  `beatsToSeconds()`, which converts absolute positions.
- **The event object shape is stable.** Changing it is an API break.

`docs/LIVECODING.md` and `docs/SPEC.md` are the written contract;
`docs/adr/` records why it looks like this.

## What a good patch looks like

- **Every behaviour change needs a test.** The live-coding cases live in
  `test/livecoding.test.js`; the pattern cases elsewhere in `test/`.
- **Say what you verified and what you did not.** "Foxy plays" and "Foxy
  schedules" are different claims, and the difference matters to the person
  playing the result.
- **One logical change per commit**, with a message that explains why, not
  what. Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`).
- **Do not add runtime dependencies.** The core is pure ESM with none.

## Where the work is tracked

Three kinds of record, and they are not interchangeable:

| Kind | What it holds | Where |
| --- | --- | --- |
| **Issue** | The work: what is open, what blocks it, what "done" means. One issue per outcome. | GitHub issues |
| **Journal entry** | The session: what was tried, what failed, what was measured. History, not a task list. | `journal/` |
| **ADR** | The decision: what was chosen, what was rejected, what would change it. | `docs/adr/` |

A task someone could pick up tomorrow is an issue, not a journal line, and a
journal note that opens a task links to the issue. A decision that changes a
contract gets an ADR, and the issue links to that.

A journal entry is **one per session**, written when the session closes, so
it can hand over the current state. The procedure is in
[`journal/README.md`](journal/README.md).

## Branches, pull requests, releases

- `main` is the integration branch; it is always green.
- Work happens on a branch (`feat/...`, `fix/...`) and lands as a pull
  request, so CI runs on it and the change is reviewed before it is
  integrated.
- One logical change per commit, Conventional Commits
  (`feat:`, `fix:`, `test:`, `docs:`, `chore:`).
- A release is a tag plus a changelog section; see `docs/PUBLISHING.md`.

## Project workflows

The repository carries the workflows it needs, so that the work does not have
to be re-derived each time. They are commands in `.opencode/commands/` and
agents in `.opencode/agents/`; each one reads `docs/REQUIREMENTS.md` and the
relevant contract before it starts.

| Command | What it is for |
| --- | --- |
| `/parity <question>` | Answer a FoxDot question from the real source and record it in `docs/FOXDOT-PARITY.md`. Uses the `foxdot-parity` skill. |
| `/probe-audio` | Measure the timing in a browser (tick cadence, clock drift, real inter-onset times, a deliberate stall) and say whether the wobble is tempo, phase or the clock origin. Uses the `audio-lab` agent. |
| `/decision <question>` | Run an architecture decision from facts to an ADR, with the specialists in the loop. |
| `/webdron-sync` | Compare the local `webdron/` checkout with `patches/webdron/` and report the drift. The checkout is a gitignored build of the series and drifts often. |
| `/audible-check` | Guide the human audible check and record what was heard. This one cannot be automated: a headless browser proves wiring, never sound. |
| `/livecheck` | Run `npm test` and, when the host is up, `npm run test:webdron`. |
| `/docs-sync` | Bring the roadmap, changelog, journal and requirements back in line with the code. |

The `foxdot-parity` skill and the `foxy-live` skill are the two that carry
what is easy to get wrong: FoxDot's musical time and character semantics, and
Foxy's live-coding invariants.

## AI-assisted contributions

Foxy was built with heavy AI assistance, and AI-assisted patches are
welcome. Two things are expected in return:

- **Say that you used one**, so a reviewer knows where to look hardest.
- **Be able to explain and verify your patch.** A change nobody can explain,
  that no test covers, will be closed.

This is the same bar for human and machine-written patches. It is also why
the repository carries its evidence: the test suite, the smoke test, the
journal in `journal/` and the decisions in `docs/adr/`.

## Changing the webdron side

`webdron/` is **not** part of this repository. It is a local checkout built
by `tools/setup-webdron.sh` from the patch series in `patches/webdron/`.

- To change how webdron hosts Foxy, edit the patch series — never the
  checkout.
- Each core patch must leave webdron's core loadable on its own; the rule
  and the check are in `patches/webdron/README.md`.
- The core patches (orbit counter, plain-string calls, transport position,
  silence hook) are generic and are worth proposing upstream
  (<https://codeberg.org/ndr0n/webdron>). Codeberg's terms now exclude
  "vibe-coded projects", though its guidance says incidental LLM
  contributions to an established human project are unlikely affected. Open
  an issue first, disclose the assistance, and keep the patch small.

## Licence

Foxy is AGPL-3.0-or-later. By contributing you agree that your contribution
is licensed under the same terms. The parity fixtures are derived from
FoxDot (CC BY-SA 4.0) — see `tools/fixtures/README.md` — and the vendored
agent skills under `.agents/skills/` come from
[claude-skills-pro](https://github.com/Hahaknight/claude-skills-pro) and
[mattpocock/skills](https://github.com/mattpocock/skills) (both MIT).
`skills-lock.json` pins the twelve it records; the README's licence section
says which of the rest are unpinned.
