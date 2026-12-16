# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project aims to follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html) while pre-1.0.

## [Unreleased]

### Added

- **The re-lock.** When the host's grid moves — a tempo change re-anchors the
  host's own checkpoint, and a transport that starts later defines a new
  cycle 0 — Foxy follows it instead of drifting away from it.
  `session.reanchor(origin, options)` moves the clock, rebases the scheduler
  and re-times the voices; a correction smaller than a beat shifts the voices
  with the grid, a bigger one makes them join the new bar. The policy is
  live and sticky, per voice and per session, like `quantise`: `when`
  ("bar" | "step" | "now"), `phase` ("preserve" | "restart") and `small`
  ("shift" | "join"). The policy is also an option of the voice, so it can be
  written in the play call, flat like the other options:
  `p1.play("x...", {dur: 1/4, "relock-small": "join"})` (the nested
  `relock: {small: "join"}` is accepted too). Every re-lock is reported in
  `status().relock` and through the `relock` event (ADR 0006).
- **The policy options are uniform.** `quantise` is where *this* update is
  heard (one call only); `update-quantise` is the sticky policy for later
  ones; `relock-when`, `relock-phase` and `relock-small` are the voice's
  re-lock policy. They are written flat in the play call and are never
  passed to the sink as sound options.
- `foxy.setQuantise(name, policy)` and `foxy.setRelock(name, policy)` on the
  global facade, next to `voice.setQuantise(policy)` and
  `voice.setRelock(policy)`.
- The editor examples live in `examples/` in this repository, one plain text
  file each; the webdron patch series carries the same files, and
  `tools/check-examples.mjs` (with a test) keeps the two in sync.
- **The smoke test starts webdron's transport** and asserts the phase lock:
  that Foxy locked, that the re-lock was reported, and that the two grids are
  within a tenth of a beat — then changes the tempo and asserts it again. It
  also loads every example, evaluates it through the real editor path and
  fails if one prints an error. `FOXY_SMOKE_SOUND=1` lets a run be heard;
  by default it is muted, so a test run is silent in the room.
- **The editor is online.** The webdron editor with the Foxy plugin is published as a static site at <https://cristalvioletacristal.github.io/foxy/>: `tools/build-editor-pages.sh` builds it from the patch series, and `.github/workflows/pages.yml` pushes the result to the `gh-pages` branch that GitHub Pages serves, on every push to `main` or by hand. The room shares code over WebRTC, not sound — see `docs/DEPLOYING.md`.

### Fixed

- The re-lock corrects the phase error **within a bar**, and the tempo map
  moves with the clock's origin. Before, it measured the whole beat
  difference and copied the host's origin: a host that had changed tempo has a
  piecewise map, so its origin is not its grid, and the correction was two
  orders of magnitude too large (Foxy ended up 200 beats — 100 seconds — away).
- An event is scheduled at its musical time. The superdough sink no longer
  adds a `latency` term to deadlines, which had put every Foxy event a
  constant 0.1 s behind a host pattern.

### Docs

- **The README now leads with the editor.** A reader can clone the repository, build the webdron host and start the editor from one copy-pasteable block: `git clone` → `tools/setup-webdron.sh` → `pnpm install` → `pnpm build:core` → `pnpm dev` → <http://localhost:3000/>. The section says that `webdron/` is not part of the clone — the setup script creates it — lists the prerequisites, and gives the browser steps that produce the first sound.
- **The browser steps describe one flow** in `README.md`, `docs/RUNNING.md`, `docs/PERFORMANCE-CHECKLIST.md` and `docs/WEBDRON-INTEGRATION.md`: a click or keypress unlocks the audio context, the examples sit under the sidebar's gear (⚙) tab, and `Ctrl+Enter` evaluates the block at the caret. The earlier text pointed at a "transport/play" button that the editor does not have, and at a tab whose label is a gear rather than the word "Settings".
- **The synth list was wrong.** `docs/RUNNING.md` said that only `sin`, `tri`, `sqr`, `saw` and `supersaw` are registered in webdron. webdron registers `sine`, `triangle`, `square`, `sawtooth` (aliases `sin`, `tri`, `sqr`, `saw`) and `supersaw`, and a name that is not registered fails with a reported error instead of falling silent. The README's new list matches.
- **The `foxy drums` example** no longer tells the reader to press a transport button the editor does not have; the patch series carries the same text, and `tools/check-examples.mjs` keeps the two in sync.
- A table of contents links the README's sections, and the "The editor host" section points at the new steps instead of repeating them.

## [0.4.0] - 2026-12-13

The live session, the voice facade, and a host that can line up with Foxy:
Foxy's bar grid is locked to a running webdron transport (ADR 0005), Ctrl+.
stops Foxy with the editor's own patterns, and the sink schedules an event at
its musical time instead of a latency later.

### Added


- `new Clock({origin})` — musical zero can be anchored to a host's grid instead
  of the moment the clock was created. A host with a running transport passes
  the audio time that maps to its cycle 0 at the current tempo, so Foxy's bar
  lines coincide with the host's. (`origin` is tempo-relative: a later tempo
  change moves it while the cycle phase stays exact.) The webdron plugin does
  this when the transport is running (ADR
  [0005](docs/adr/0005-host-phase-lock.md)), so a Foxy voice and an editor
  pattern share one downbeat; without a transport Foxy keeps its own origin.
  An origin later than `time()` throws `RangeError`.
- **Ctrl+.** (and Ctrl+h) in webdron now silences Foxy's voices as well as the
  editor's patterns — the same stop-all key FoxDot and Strudel use. It used to
  require typing `foxy.hush()` mid-set.
- `session.voice(name)` — a stable live-coding handle over the session player.
  Its short form `voice.play("x.o-x.o-", {dur})` uses the percussion synth
  `"play"`; the explicit `voice.play("saw", [0, 3, 7], {dur})` form names a
  pitched synth. The facade delegates to the same `Player`, so it never creates
  a second scheduler entry.
- `createWebdronBridge().voice(name)` and a voice facade for
  `createFoxyRuntime()(name)`. Raw players remain available through
  `createFoxyRuntime().player(name)`, `bridge.player(name)`, and the
  webdron global `foxy.player(name)` once the session is ready.

### ⚠️ Breaking

- The superdough sink no longer adds a `latency` term to deadlines: an event is
  scheduled at its musical time (`originAudio + event.seconds + delay`). The
  old term put every Foxy event a constant `latency` (0.1 s by default) behind
  a host pattern, which is audible as a flam. Scheduling margin is the
  scheduler's `lookahead`; a deadline already in the past is clamped to now.
  The `latency` sink option and `clock.latency` no longer move events.

- `createFoxyRuntime()(name)` — the runtime object is callable — now returns
  the live voice facade, matching the webdron editor's `p1..p9`/`foxy(name)`
  handles. Use `createFoxyRuntime().player(name)` for the raw `Player`.
- Re-evaluating a playing player now keeps its pattern cursor instead of
  restarting it, so the new pattern continues at `step % newLength` (matching
  FoxDot). `{quantise: "bar"}` restarts the pattern from the top on the next
  bar.
- The play-character map now follows FoxDot's own table. Characters that used
  to point at an unrelated sound (for example `h`, `d`, `r`, `+`, `^` and most
  of the alphabet) are now silent, as they are in FoxDot, and an unmapped
  character no longer throws in the superdough sink (it used to quarantine the
  voice). `unknownSample: "name"` restores raw-name passthrough. `-` is still
  the closed hat and `.`/whitespace are still rests.

### Changed

- The README now leads with the live syntax and moves
  `Clock`/`Scheduler`/`Player` to the embedding section.
- The webdron plugin delegates play-argument normalization to
  `session.voice(name)` instead of keeping its own copy.
- The update boundary is now a sticky per-player policy:
  `player.setQuantise(policy)`, `session.setQuantise(name, policy)` and
  `voice.setQuantise(policy)` choose `"step"` (the default), `"bar"`, `"beat"`,
  a beat number, or `"now"`/`false` for every later re-evaluation of that voice;
  a per-call `quantise` still wins for that call. `voice.quantise` reads it.
- The scheduler's tick source is injectable (`createSession({tickSource})`), so
  a host can drive it from its audio-thread clock; the default is still
  `setInterval`, and `stop()`/`dispose()` unsubscribe.

### Fixed

- `Player#play` now rejects an options object passed as the pattern instead of
  silently treating it as a synth name (which produced no sound).
  `play("x.o-", {dur})` must go through `session.voice(name)`; raw
  `Player#play` stays explicit.
- `foxy.play(name, playString, options)` in the webdron plugin no longer
  mis-normalizes the string as a synth name when options are present.
- `foxy.player(name)`, `foxy.stop(name)` and `foxy.only(name)` are declared as
  plain-string calls, so the editor compiler passes the voice name through
  instead of a mini-notation pattern.
- Facade errors in the webdron plugin now go through `session.reportError`, so
  `foxy.status().lastError` and `onError` see them.
- README examples no longer reference an undefined `bass` player or imply that
  two different player names are the same voice.
- `npm test` now names the test files explicitly (`node --test test/*.test.js`).
  `node --test test/` stopped meaning "search this directory" in Node 22, so
  the suite failed there — the first public CI run was red on Node 22 and 24.
- The install instructions use `npm install --allow-git=all …`: npm 12 refuses
  git dependencies by default, so the plain command failed with `EALLOWGIT`.
- A late tick no longer dumps a bar of stale notes. A step may be late by at
  most its own length (the old grace window was a whole bar); longer gaps skip
  the backlog and keep the phase. A deadline already in the past is clamped to
  now, so a slightly late step still sounds. `lateGrace`/`resumeAfter` tune it.
- The superdough sink defaults its audio origin to the clock's origin, so a host
  that created the clock and the sink a moment apart no longer shifts every
  deadline later by that gap.

### Tests

- `npm test`: 178 pass, 0 fail, including the voice-facade identity, short-form,
  re-evaluation, quantise, explicit-form, phase-continuity and adapter-parity
  cases in `test/livecoding.test.js`, the injected tick source and late-step
  rule, and the sink's clock domain.
- `npm run test:webdron`: checks `foxy.play(name, playString, options)` keeps
  the default `"play"` synth and that a bad facade call reaches
  `foxy.status().lastError`. Against the plugin from `patches/webdron/` it
  passes with `schedulingVerified: true` and 0 exceptions; the manual audible
  check in a real browser is still outstanding.

## [0.3.0] - 2026-12-09

First public release: the repository and the npm package are now publishable,
and the webdron integration no longer needs a modified copy of webdron.

### ⚠️ Breaking

- The npm package is named **`foxy-live`**, not `foxy` — the name `foxy` is taken on npm by an unrelated project, so `from "foxy-live"` is the import. Nothing was ever published under the name `foxy`. The repository keeps the name `foxy`.
- The repository no longer contains the `FoxDot/`, `sc3-plugins/` and `webdron/` checkouts. They were gitlinks without a `.gitmodules` file, so a fresh clone could not resolve them — the webdron commit existed on no remote at all. The directories are now gitignored; see `docs/RUNNING.md` for how to obtain them.

### Added

- `.` as an explicit rest in play strings (`"x.o."`); whitespace remains a rest for FoxDot compatibility. Each character still selects a sample, so one player can play a whole drum machine.
- `patches/webdron/` — the webdron support as a reviewable patch series over a pinned upstream commit, plus `tools/setup-webdron.sh` to build the checkout. No fork, no vendored modification.
- `docs/RUNNING.md` (how to run everything) and `docs/PUBLISHING.md` (how the repository and package are published).
- `LICENSE` (AGPL-3.0 text) and attribution for the FoxDot-derived fixtures.
- A GitHub Actions workflow running `npm test` on Node 20, 22 and 24.

### Fixed

- Foxy audio in webdron: the plugin now reserves a superdough orbit and connects it to webdron's `masterOutput`. webdron disables superdough's direct destination path, so Foxy previously scheduled silently.
- `p1.play("x.o-x.o-")` in the webdron editor threw `TypeError: Player.play() needs a non-empty synth name`. webdron's compiler rewrites double-quoted strings into mini-notation, so Foxy received a `Pattern` instead of a play string. `registerPlainStringCall()` in webdron core lets the plugin declare `p1..p9`/`foxy` as plain-string hosts; single quotes also work.
- The webdron smoke now evaluates an example through the real editor and compiler instead of only using `Runtime.evaluate`, which bypassed the string lowering that caused the bug.
- The webdron smoke now clicks the example chip until it lands in the editor. The chip's handler needs the editor's CodeMirror instance, which is created after the first paint, so on a cold start the click was dropped and the document stayed empty.
- `foxy.audioStatus()` reports the routed `orbit` number.
- Webdron examples and docs use `p1..p9` as voice labels instead of drum names, so `p1.play("x.o-x.o-")` reads as one drum machine rather than a kick-only player.
- The webdron smoke now waits for the first scheduled event when the audio clock advances and checks the routed orbit, rather than always reporting `schedulingVerified: false`.

### Changed

- The webdron delta against upstream shrank from 402 to 385 added lines, and its **core** part from 70 to 53: `connectOrbitToMaster()` re-implemented APIs upstream already exports, so the core change is now a single exported orbit counter. The two core patches are written to be upstreamable on their own — each one leaves webdron's core loadable on its own.
- `npm publish` would have packed the vendored checkouts — 81 MB unpacked, 44 MB as a tarball; `package.json` now sets `"files": ["src/"]`, so the package is 14 files and 37 kB.
- The repository is hosted on GitHub (`cristalvioletacristal/foxy`), and `package.json` `repository`, `homepage` and `bugs` point there.

### Tests

- `npm test`: 140 pass, 0 fail.
- `npm run test:webdron`: passes wiring + orbit + scheduling checks (`schedulingVerified: true` when the headless clock advances), and evaluates a Foxy example through the real editor/compiler path. Verified against a webdron checkout built from `patches/webdron/` alone: all three of `p1`/`p2`/`p3` playing through the real compiler (event counts vary with the run window), 0 page exceptions.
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
