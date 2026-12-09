# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html) while pre-1.0.

## [Unreleased]

### Added

- `.` as an explicit rest in play strings (`"x.o."`); whitespace remains a rest for FoxDot compatibility. Each character still selects a sample, so one player can play a whole drum machine.

### Fixed

- Foxy audio in webdron: the plugin now reserves a superdough orbit and connects it to webdron's `masterOutput`. webdron disables superdough's direct destination path, so Foxy previously scheduled silently.
- `p1.play("x.o-x.o-")` in the webdron editor threw `TypeError: Player.play() needs a non-empty synth name`. webdron's compiler rewrites double-quoted strings into mini-notation, so Foxy received a `Pattern` instead of a play string. `registerPlainStringCall()` in webdron core lets the plugin declare `p1..p9`/`foxy` as plain-string hosts; single quotes also work.
- The webdron smoke now evaluates an example through the real editor and compiler instead of only using `Runtime.evaluate`, which bypassed the string lowering that caused the bug.
- `foxy.audioStatus()` reports the routed `orbit` number.
- Webdron examples and docs use `p1..p9` as voice labels instead of drum names, so `p1.play("x.o-x.o-")` reads as one drum machine rather than a kick-only player.
- The webdron smoke now waits for the first scheduled event when the audio clock advances and checks the routed orbit, rather than always reporting `schedulingVerified: false`.

### Tests

- `npm test`: 140 pass, 0 fail.
- `npm run test:webdron`: passes wiring + orbit + scheduling checks (`schedulingVerified: true` when the headless clock advances), and evaluates a Foxy example through the real editor/compiler path.
- webdron `packages/core/tests/compile.test.mjs`: covers `registerPlainStringCall()`, including the `foxy("drums").play(...)` wrapper.
- Manual audible check in a real browser (webdron, 2026-12-09): passed. Drums, live set, synth and controls all sound; edits update in place.

## [0.2.0] - 2026-12-08

### Added

- `FoxySession` / `createSession()` live-coding session layer: owns clock, scheduler, name->Player registry, sink, quantisation, errors, and lifecycle (`start`/`pause`/`dispose`/`status`). Stable `player(name)` identity.
- Session play/control API: `play`, `stop`, `hush`, `only`, `setBpm`, and `status()` (never throws).
- Beat-continuous piecewise tempo map in `Clock`: `clock.beatDuration(beats, atBeat)` for tempo-aware durations; `clock.scheduleBpm(...)` / quantised tempo changes.
- Per-player scheduler error isolation and quarantine policy. Errors reported as `{error, player, time, event}` via `session.on("error")` / `onError`; sink errors reported without stopping the clock.
- Webdron integration path (Foxy-side): thin `createFoxyRuntime` / `createWebdronBridge` adapters over `FoxySession`; superdough sink uses tempo-aware timing/latency from clock.
- Webdron editor support (webdron repo, local commits): Nuxt client plugin installs global `foxy(name)`, `p1..p9`, `p(name)`, binds webdron `AudioContext` (`@webdron/core`) into superdough, follows live `cps` (1 cycle = 4 beats) every 250 ms, and exposes `foxy.audioStatus()`.
- Webdron examples auto-discovered: `foxy drums`, `foxy live set`, `foxy synth`, `foxy controls`.
- Live-coding tests (`test/livecoding.test.js`) and webdron smoke test (`npm run test:webdron`, requires webdron dev server + Chromium).

### Changed

- **Breaking:** runtime/bridge adapters now delegate to `FoxySession` instead of keeping their own registries. `createWebdronBridge().player(name)` is memoized; `session.player(name)` is the stable identity.
- **Breaking:** new players start at the next bar by default (`defaultQuantise: "bar"`). Existing-player updates keep `nextBeat` and restart the pattern cursor at the edit boundary; update default quantise is `"step"`.
- **Breaking:** `clock.bpm = x` is immediate and beat-continuous (no playhead jump). `session.bpm = x` / `session.setBpm(x)` is next-bar quantised by default; `setBpm(x, {at: "now"})` is immediate.
- **Breaking:** `Player.play(...)` distinguishes start vs update (same player, no duplicate scheduler entry).
- Webdron plugin uses `@foxy` Vite alias to Foxy `src` (override with `FOXY_SRC`), not a hardcoded `/@fs` path.
- Audio durations use `clock.beatDuration(beats, atBeat)`; `beatsToSeconds()` remains an absolute-position conversion.

### Fixed

- Tempo changes no longer reinterpret the whole timeline / jump the playhead (piecewise tempo map).
- A throwing player no longer starves the scheduler or other players (per-player isolation + quarantine).
- `stop()` cancels staged edits; `only()` silences foreign scheduler players; quarantine keeps the player definition for status.
- Numeric past tempo beats throw `RangeError` instead of being silently moved.
- Sink latency follows the clock; webdron smoke requires `setcps`/tempo path checks.
- Webdron smoke reports `schedulingVerified: false` when headless Chromium freezes `AudioContext.currentTime` (no audio device), instead of claiming audible scheduling.

### Docs

- Added live-coding contract (`docs/LIVECODING.md`), ADRs for session ownership and tempo continuity, webdron integration notes, roadmap, performance checklist, and session journal.
- Documented the manual audible check required because headless Chromium cannot verify sound.

### Tests

- `npm test`: 137 pass, 0 fail (Node built-in test runner).
- `npm run test:webdron`: passes wiring checks; audible scheduling is not verified in headless Chromium (`schedulingVerified: false` when `currentTime` stalls).

### Notes

- Webdron-side commits referenced by this release work are local in the nested `webdron` repo (six commits through `cd90c07`, ahead of `origin/master`) and were not pushed as part of this changelog entry.
- Known gaps: no Strudel cycle/phase lock (tempo sync only), pitched synth names mostly pass through to superdough (waveforms/supersaw work; others need mapping), no packaged build/types, no Flok adapter.
