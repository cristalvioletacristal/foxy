# Project Journal

This folder contains session-by-session project notes for humans and agents.

## What belongs here

A journal entry is a **session**: what was tried, what failed, what was
measured, and what is still open. It is history, not a task list.

| Kind | What it holds | Where |
| --- | --- | --- |
| Task someone could pick up tomorrow | The work, with its acceptance | GitHub issues |
| A session | What happened, and why | This folder |
| A decision that changes a contract | The choice, the alternatives, what would change it | `docs/adr/` |

When a session opens a task, the entry links to the issue. When an issue is
settled, the entry says how. The three do not compete: they are read at
different times.

## How a session entry is written

**One entry per opencode session** — not one per task, sub-task or commit. A
session that did three things gets one entry; a session that was one thing
gets one entry.

**Write it when the session closes**, to open the next one. Not mid-session:
the entry's job is to hand over, and a half-finished session does not know
the current state.

The entry covers the session: what was tried, what failed, what was
measured, and what it cost. The next session reads it instead of
re-deriving — and it may be you, in a month, with no memory of this
conversation.

It ends with the current state and the handover:

- **Where the code stands** — the tree, the tests, the release, the
  processes left running.
- **The session's commits, one line each** — with a
  `| (this entry) | the journal. |` row for the entry's own commit, as
  [`2026-12-16-the-editor-in-the-readme/`](./2026-12-16-the-editor-in-the-readme/README.md)
  does (line 168). A session that changed no product file says so.
- **What is open, and what waits for the owner** — the tracker, with a
  **whose call** column, because some of it is the owner's decision and not
  the agent's.
- **What the next session should do first** — the handover.

[`2026-12-14-the-phase-lock-built-and-checked/`](./2026-12-14-the-phase-lock-built-and-checked/README.md)
is the model to copy: *Where the code stands* (§10), *The session's commits,
one line each* (§11), *What is open, and what waits for the owner* (§13),
*What the next session should do first* (§14).
[`2026-12-16-the-editor-in-the-readme/`](./2026-12-16-the-editor-in-the-readme/README.md)
is the model for the *shape* of a session that carries its own evidence and
ends in a deployment: *The evidence* (§8), *What was not verified* (§9).

**Evidence honesty applies to the entry too.** A journal entry must say what
it did *not* verify, with the same discipline the repo demands of a patch:
"a metric moved" is not "the metric moved for the right reason", and a
headless check is wiring, never sound. The entry is the record the next
session trusts, so an unverified claim written here becomes a false premise
over there.

**Link, do not repeat.** Reference the ADR, the requirement, the doc — and
say what it settles. An entry that re-explains the mechanism at length is a
second copy of the documentation, and the copy goes stale.

**Never paste a credential or a token.** Not in an example, not redacted,
not "see below". This repository runs inside a credential-scoped container
that holds a `GITHUB_TOKEN` in the environment, and the credential helper in
`.git/config` hands that token to GitHub — neither belongs in an entry, and
neither should be quoted there.

**Not a transcript.** The conversation is not the record; the reasoning is.

**Not documentation.** A property of the system belongs in `docs/`; a
decision belongs in an ADR under `docs/adr/` (six of them,
`docs/adr/0001-live-session.md` …
`docs/adr/0006-re-lock-when-the-host-grid-moves.md`). The journal points at
them.

**Do not open tasks in the entry.** A task someone could pick up tomorrow is
an issue; the entry links to it. If the session opened an issue, say so and
link it.

## Entries

- [`2026-12-08-foxy-livecoding-webdron-session/`](./2026-12-08-foxy-livecoding-webdron-session/) — first recorded session: real-audio standalone demo fixes, webdron dev recovery, and webdron editor livecoding bridge (`foxy(...)`).
- [`2026-12-09-webdron-audio-and-compiler/`](./2026-12-09-webdron-audio-and-compiler/) — made Foxy audible in webdron (orbit routing), made play strings survive webdron's compiler (`.`, `p1..p9` labels, `registerPlainStringCall`), and closed the smoke-test gap that hid both.
- [`2026-12-09-publish-prep-and-github-switch/`](./2026-12-09-publish-prep-and-github-switch/) — made the project publishable (ignore rules, licence, package metadata, docs), replaced the modified webdron checkout with a patch series, and moved the repository from Codeberg to GitHub.
- [`2026-12-09-foxdot-parity-and-phase-continuity/`](./2026-12-09-foxdot-parity-and-phase-continuity/) - settled the `dur`-unit question against the FoxDot source (beats, factor 1.0), made re-evaluation phase-continuous under ADR 0003, and recorded why `-` stays a sample character rather than a rest.
- [`2026-12-09-voice-facade-and-audio-stability/`](./2026-12-09-voice-facade-and-audio-stability/) — gave Foxy the live-coding syntax the owner expected (`session.voice(name).play("x.o-x.o-", {dur})`), then recorded what the audio actually does when it is played: a stalled scheduler drops notes, a re-evaluated pattern restarted its phase (changed since by ADR 0003), and the `dur` unit looked wrong against FoxDot (also disproved since) — with the case for using webdron's/Strudel's scheduler instead of Foxy's own.
- [`2026-12-13-phase-lock-and-cleanup/`](./2026-12-13-phase-lock-and-cleanup/) — cleaned up the processes and the scratch that had accumulated, built the host phase lock (ADR 0005) after finding that the ADR's own mechanism was a no-op, stopped Foxy on Ctrl+., fixed the sink's latency term and the host's placement-vs-grid offset, set the project up on GitHub issues, released 0.4.0 — and grilled the remaining decision (re-locking when the host transport starts) into a written design.
- [`2026-12-14-pedagogy-knobs-and-examples/`](./2026-12-14-pedagogy-knobs-and-examples/) — the phase lock proven by the smoke, the knobs uniformised, the examples moved into the repository — and the owner's principles for what the project owes the reader: pedagogical documentation, every option shown, code traced for errors, and the examples built on the music of Pernambuco and the north-east of Brazil.
- [`2026-12-14-the-phase-lock-built-and-checked/`](./2026-12-14-the-phase-lock-built-and-checked/) — the build side of the 13th/14th session: the leftovers and why they made sound, the phase lock and the re-lock (ADR 0005 and 0006) with the two bugs the owner's ears found, the uniform policy knobs, the examples in the repository and the smoke that runs them, the tracker and the v0.4.0 release — and where the next session starts.
- [`2026-12-16-the-editor-in-the-readme/`](./2026-12-16-the-editor-in-the-readme/) — the README leads with the editor: a clone-to-sound path in one block, the run-book documents corrected against the webdron source, and two defects the checking found in the patch series — and the audible pass still owed to the owner.
- [`2026-12-19-the-timing-measured/`](./2026-12-19-the-timing-measured/) — the owner asked where the project stands, whether a sound device would fix the headless audio problem, what the agent surface should look like, and whether a laptop clone still works: the timing came out **stable** in the steady state, but driving ADR 0006's re-anchor for the first time found **three defects in Foxy's own code** (#18, #19, #20) and two undocumented properties (#21), the probe that carries the measurement is in the tree and **red** because Foxy is defective — and the session itself failed in four recorded ways, including no subagent loading a single skill.
