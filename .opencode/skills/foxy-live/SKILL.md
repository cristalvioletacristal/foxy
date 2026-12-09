---
name: foxy-live
description: Use when working on Foxy live-coding behavior (session, clock/tempo, scheduler, player identity, webdron adapter, livecoding tests). Preserves Foxy performance invariants and the manual-audio verification rule.
---

# Foxy live-coding skill

Use this skill for changes to Foxy live coding (session/scheduler/clock/player/sinks/webdron adapter).

## Read first

- `docs/LIVECODING.md` — live session contract (source of truth).
- `docs/ROADMAP.md` — phase status and next milestones.
- `docs/PERFORMANCE-CHECKLIST.md` — manual smoke and troubleshooting.
- `docs/SPEC.md` / `docs/WEBDRON-INTEGRATION.md` when the event contract or webdron wiring is involved.

## Invariants to preserve

- One live player per name (`session.player(name)` / `foxy(name)` stable); never create duplicate scheduler entries.
- Never construct `Player` outside the session registry in host integrations; adapters stay thin over `FoxySession`.
- Clock monotonic across tempo changes. `clock.bpm` immediate/continuous; `session.setBpm` next-bar quantised by default; past numeric tempo beats throw `RangeError`.
- Player errors are isolated/reported (`{error, player, time, event}`) and quarantine the failing player; clock and other players keep running. Sink errors do not stop the clock.
- New players default to next bar; re-evaluated players keep `nextBeat` and keep the pattern cursor, so the new pattern is indexed `step % newLength` like FoxDot's absolute counter (update quantise `"step"`). Only an aligned update (`quantise: "bar"`/`"beat"`/`true`/a beat number) restarts the cursor — see ADR 0003.
- Audio durations use `clock.beatDuration(beats, atBeat)`; `beatsToSeconds()` is absolute-position only.
- Keep the event object contract stable unless an ADR amends it.
- webdron has two host seams Foxy depends on. Bypassing either is silent or fatal:
  - **Orbit route.** webdron sets `connectToDestination = () => {}`; a direct
    superdough producer must call `nextOrbitNumber()` and
    `connectOrbitToMaster(n)` or it plays into nothing.
  - **Literal strings.** webdron's compiler turns double-quoted text into
    mini-notation. Foxy's editor globals are registered with
    `registerPlainStringCall()`, so `p1.play("x.o-x.o-")` receives a string. A
    new global that takes a string must be registered too.

## How to work

- Reproduce/fix with the fake-clock/fake-sink harness in `test/livecoding.test.js`. Add or update a regression test for every live-coding behavior change.
- Run `npm test` before claiming a fix.
- For webdron integration, run `npm run test:webdron` when the dev server (`localhost:3000`) and Chromium are available; report `schedulingVerified`.
- Do not touch `FoxDot/` or `sc3-plugins/`; `webdron/` changes only for Foxy support.
- Do not add runtime deps or an eval/REPL to core.

## Headless audio limitation (report honestly)

`npm run test:webdron` can pass wiring while printing `schedulingVerified: false` because headless Chromium may freeze `AudioContext.currentTime` (~0.04s) with no audio device. That is not proof of audible sound. State that manual audible verification in a real browser is still required.
