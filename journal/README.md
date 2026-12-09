# Project Journal

This folder contains session-by-session project notes for humans and agents.

## Entries

- [`2026-12-08-foxy-livecoding-webdron-session/`](./2026-12-08-foxy-livecoding-webdron-session/) — first recorded session: real-audio standalone demo fixes, webdron dev recovery, and webdron editor livecoding bridge (`foxy(...)`).
- [`2026-12-09-webdron-audio-and-compiler/`](./2026-12-09-webdron-audio-and-compiler/) — made Foxy audible in webdron (orbit routing), made play strings survive webdron's compiler (`.`, `p1..p9` labels, `registerPlainStringCall`), and closed the smoke-test gap that hid both.
- [`2026-12-09-publish-prep-and-github-switch/`](./2026-12-09-publish-prep-and-github-switch/) — made the project publishable (ignore rules, licence, package metadata, docs), replaced the modified webdron checkout with a patch series, and moved the repository from Codeberg to GitHub.
- [`2026-12-09-foxdot-parity-and-phase-continuity/`](./2026-12-09-foxdot-parity-and-phase-continuity/) - settled the `dur`-unit question against the FoxDot source (beats, factor 1.0), made re-evaluation phase-continuous under ADR 0003, and recorded why `-` stays a sample character rather than a rest.
- [`2026-12-09-voice-facade-and-audio-stability/`](./2026-12-09-voice-facade-and-audio-stability/) — gave Foxy the live-coding syntax the owner expected (`session.voice(name).play("x.o-x.o-", {dur})`), then recorded what the audio actually does when it is played: a stalled scheduler drops notes, a re-evaluated pattern restarted its phase (changed since by ADR 0003), and the `dur` unit looked wrong against FoxDot (also disproved since) — with the case for using webdron's/Strudel's scheduler instead of Foxy's own.
