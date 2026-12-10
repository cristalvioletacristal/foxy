# Agent instructions (Foxy)

Foxy is a pure-ESM JavaScript FoxDot-style live-coding library. Keep changes small, factual, and consistent with existing code/docs.

## Run tests

- `npm test` — run all tests (`node --test test/`). Requires Node >= 20.
- `npm run test:webdron` — webdron smoke test. Requires the webdron dev server running at `http://localhost:3000/` (`tools/setup-webdron.sh`, then `cd webdron && pnpm dev`) and Chromium (`CHROME`/`CDP_PORT`/`WEBDRON_URL` env vars optional).
- Headless webdron smoke may report `schedulingVerified: false` because headless Chromium can freeze `AudioContext.currentTime` with no audio device. Treat that as wiring-only; do a manual audible check in a real browser before claiming sound works.

## Invariants (do not break)

- One live player per name. `session.player(name)` / `foxy(name)` must return/update the same player; never create a second scheduler entry for the same name.
- Never construct a `Player` outside the session registry in host integrations. Hosts call `createSession()` / `session.play(...)`; adapters (`createFoxyRuntime`, `createWebdronBridge`) must stay thin and must not keep their own registries.
- Clock is monotonic across tempo changes. Do not reintroduce timeline jumps. `clock.bpm = x` is immediate/beat-continuous; `session.setBpm(x)` is next-bar quantised by default. Numeric past tempo beats throw `RangeError`.
- Player errors must not stop the scheduler or other players. A throwing player is reported (`{error, player, time, event}`) and quarantined; sink errors are reported but do not quarantine/stop the clock.
- New players default to next-bar start; re-evaluated players keep `nextBeat` and the pattern cursor (indexed `step % newLength`, like FoxDot; update quantise default `"step"`). An aligned update restarts the cursor at 0 (ADR 0003).
- The update boundary is resolved per call, then by a sticky per-player policy (`player.setQuantise` / `session.setQuantise` / `voice.setQuantise`), then the session default. A per-call `quantise` wins for that call only.
- The scheduler is pumped by an injectable `tickSource` (callback in, unsubscribe out); `stop()`/`dispose()` must call the unsubscribe. The default wraps `setInterval`, so the Node path is unchanged.
- A step may be late by at most its own length (the duration of that step, resolved once per step); a later step is dropped, not played late, and a gap longer than a bar skips the backlog while keeping the phase. Do not widen the grace back to a bar.
- A sink schedules in the clock's time domain: the superdough sink defaults its origin to the clock's origin and clamps a past deadline to now.
- Audio durations use `clock.beatDuration(beats, atBeat)`. `beatsToSeconds()` is for absolute positions, not tempo-aware note duration.
- Every live-coding behavior change needs a re-evaluation/regression test (fake clock/sink harness in `test/livecoding.test.js`).
- Keep the event object contract stable unless an ADR amends it.

## Boundaries

- Do not touch `FoxDot/` or `sc3-plugins/`.
- `webdron/` is not part of this repository. It is a local checkout built by `tools/setup-webdron.sh` from `patches/webdron/` (a patch series over a pinned upstream commit); it is gitignored. Never commit it, and change webdron itself through the patch series, not by editing the checkout.
- Two webdron host seams break Foxy if ignored:
  - webdron replaces superdough's destination connection. Calling superdough directly is silent unless you reserve an orbit with `nextOrbitNumber()` and connect it: `sdcontroller.getOrbit(n).output.connect(masterOutput)`.
  - webdron's compiler lowers every double-quoted string to mini-notation. Host globals that take literal strings (`p1.play("x.o-x.o-")`) must be registered with `registerPlainStringCall()` before user code compiles.
- Do not add runtime dependencies. Core is pure ESM.
- Do not add `eval`/REPL to Foxy core; hosts evaluate code and call the session API.
- Use the read-only `reviewer` subagent before committing live-coding or webdron changes.
- Prefer existing docs as source of truth: [docs/LIVECODING.md](docs/LIVECODING.md), [docs/SPEC.md](docs/SPEC.md), [docs/WEBDRON-INTEGRATION.md](docs/WEBDRON-INTEGRATION.md), [docs/ROADMAP.md](docs/ROADMAP.md), [docs/PERFORMANCE-CHECKLIST.md](docs/PERFORMANCE-CHECKLIST.md), [docs/adr/](docs/adr/).

## Key files

- `src/session.js` — `FoxySession` / `createSession` (identity, quantisation, lifecycle, errors).
- `src/clock.js` — piecewise tempo map / beat-second conversion / beat duration; `Scheduler` lookahead tick and per-player isolation.
- `src/player.js` — player play/stop/reset, start-vs-update semantics.
- `src/sinks/superdough.js` — event -> superdough mapping.
- `src/runtime.js`, `src/sinks/webdron.js` — thin adapters over session.
- `test/livecoding.test.js` — live-coding contract gate.
- `tools/webdron-smoke.mjs` — headless webdron wiring smoke.
- `patches/webdron/` — the webdron patch series (source of truth for the webdron side).
- `tools/setup-webdron.sh` — builds the webdron checkout from that series.
- `docs/RUNNING.md`, `docs/PUBLISHING.md` — how to run everything, how it is published.
- `CONTRIBUTING.md` — the contract a change must not break, and what a good patch looks like.
- `journal/` — session notes: what was tried, what failed, how it was checked.

## Commits

- Use Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:` ...), small and logical.
- Do not commit unrelated files or secrets. Treat unfamiliar changes as user work; investigate before overwriting.
- Before claiming a live-coding fix works, run `npm test`; for webdron integration also run/report `npm run test:webdron` and state whether manual audible verification was done.
