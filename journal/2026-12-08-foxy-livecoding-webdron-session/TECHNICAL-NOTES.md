# Technical Notes (for next agent)

## Architecture snapshot (v0.2)

### Foxy core (standalone)
- `src/clock.js`: beat clock + lookahead scheduler.
  - Piecewise tempo map `(startBeat, startSeconds, bpm)`; `clock.now()` is
    continuous across tempo changes.
  - `Clock#beatDuration(beats, atBeat)` for durations; `beatsToSeconds()` is an
    absolute position conversion.
  - `clock.bpm = x` is immediate/continuous; `clock.scheduleBpm(x, {at})` is
    quantized.
  - `Scheduler#tick()` catches per-player errors and reports them.
- `src/player.js`: FoxDot-style player/event generation.
  - Separate start vs update semantics; updates keep `nextBeat` and reset the
    pattern cursor at the swap boundary.
  - `quantise`: `"now"|false|"step"|"beat"|"bar"|true|<beat>`.
- `src/session.js` (`FoxySession`, `createSession`): the live-coding seam.
  - One registry `name -> Player`, one clock/scheduler/sink.
  - `play/stop/hush/only/start/pause/dispose/status`, `bpm` setter.
  - Default new player = next bar, update = next step.
  - Player error quarantine; sink errors routed via `reportError`.
- `src/patterns/*`, `src/playstring.js`, `src/scale.js`, `src/timevar.js`:
  pattern/notation/time/scale primitives.
- `src/index.js`: public exports.

### Audio integration
- `src/sinks/superdough.js`
  - Maps events to `superdough(value, deadline, hapDuration, cps, begin)`.
  - Tempo-aware durations via `clock.beatDuration`; FoxDot play-char sample map.
  - `cpsToBpm` / `syncClockBpm` for webdron/Strudel tempo.
- `src/sinks/webdron.js`: `createWebdronBridge()` (thin session adapter).
- `src/runtime.js`: `createFoxyRuntime()` (thin session adapter for scripts/demos).

### Live-coding docs
- `docs/LIVECODING.md`: behavioral contract, quantization, errors, host adapter.
- `docs/adr/0001-live-session.md`: why the session owns identity/scheduling.
- `docs/adr/0002-clock-tempo-continuity.md`: piecewise tempo map.

## Webdron integration (current)

Files changed in the webdron repo (only Foxy support):
- `webdron/packages/website/plugins/foxy.client.js`
  - Creates one `FoxySession` bound to `superdough.getAudioContext()` and the
    live `cps` getter.
  - Waits for the context to be running/advanced before starting the clock.
  - Installs `window.foxy`, memoized `foxy(name)` facades, `p1..p9`, `p("name")`.
  - Follows cps by setting `clock.bpm` every 250 ms (beat-continuous).
- `webdron/packages/website/nuxt.config.ts`
  - Vite alias `@foxy` -> `FOXY_SRC` or `../../../src` (this checkout is nested
    inside the Foxy repo).
  - `server.fs.allow` includes the Foxy root so dev imports work.

No hardcoded `/@fs` paths remain in the plugin.

## API exposed in webdron

```js
foxy("bd").play("x-o-", {dur: 1/2})           // synth "play"
foxy("bd").play("play", "x-o-", {dur: 1/2})   // explicit
foxy("lead").play("saw", [0, 3, 7], {dur: 1/4, oct: 4})
foxy("bd").stop()
foxy.hush()
foxy.only("bd")
foxy.setBpm(140)                 // next bar
foxy.setBpm(140, {at: "now"})    // immediate, no playhead jump
foxy.status()
```

`p1.play(...)` / `p2.play(...)` also work.

## Verification

- `npm test` in Foxy: 137 passing (includes `test/livecoding.test.js`).
- `npm run test:webdron` (with webdron dev server running): headless Chromium
  smoke test. Confirms `window.foxy`, one player after re-evaluation, memoized
  facade, the four Foxy example chips, a pitched `saw` voice, live
  `setcps(1)` -> 240 bpm, and zero page exceptions.
- The plugin now binds webdron's real `ac` (from `@webdron/core`) into
  superdough, so Foxy cannot create a second silent AudioContext.
- **Headless audio limitation:** Chromium reports `state: "running"` but freezes
  `currentTime` near 0.04 s with no audio device, so the smoke test cannot prove
  audible scheduling. It prints `schedulingVerified: false` and leaves the
  audible last mile to the manual checklist.

## Known limitations / risks

1. **No cycle/phase lock** with the webdron/Strudel scheduler. Tempo is synced
   (`cps` -> bpm), but pattern phase is not aligned. This is the main remaining
   musical-integration gap.
2. **Pitched synth semantics**: FoxDot synth names are passed through as
   superdough `s`; only names the backend knows will sound. Waveforms
   (`sine/triangle/square/sawtooth` + aliases) and `supersaw` are covered by the
   examples; other soundtrack names need a mapping strategy.
3. **No packaged build/types**: source ESM + subpath exports only.
4. **Webdron examples are unversioned UI content**: they depend on the plugin's
   `foxy()` API staying stable, so a rename has to update both.

## Useful commands (local)

From `foxy/`:
- `npm test`
- `npm run test:webdron` (dev server must be running)
- `python3 -m http.server 4173 --bind 127.0.0.1`

From `webdron/`:
- `export PATH="$HOME/.local/share/pnpm/bin:$PATH"`
- `pnpm install --frozen-lockfile`
- `git submodule update --init -- packages/core/webmi/module`
- `pnpm build:core`
- `pnpm dev`

## Observed runtime state during session

- Webdron dev served on `localhost:3000` (Nuxt; log
  `/tmp/opencode/webdron-dev.log`).
- Headless Chromium smoke test used a temporary profile under `/tmp`.
