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
