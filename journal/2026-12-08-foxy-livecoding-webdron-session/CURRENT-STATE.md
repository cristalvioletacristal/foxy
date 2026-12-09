# Current State (pickup notes)

**Snapshot time:** 2026-12-08 (after v0.2 implementation)
**Repo:** `/home/violeta/git-repos/foxy`

## What was done

Foxy now has a live-coding session layer (`src/session.js`) and is wired into
webdron through a real Nuxt plugin.

- `FoxySession` owns the clock, scheduler, `name -> Player` registry, sink,
  quantization policy, errors and lifecycle.
- New players start at the next bar; re-evaluated players keep phase and restart
  their pattern cursor at the swap boundary; tempo changes default to next bar.
- The clock uses a piecewise tempo map, so `clock.now()` never jumps on a bpm
  change. Audio durations use `clock.beatDuration(beat, eventBeat)`.
- Per-player scheduler errors are isolated and quarantined by default.
- `createFoxyRuntime` and `createWebdronBridge` are now thin session adapters;
  `createWebdronBridge().player(name)` is memoized.
- The webdron plugin uses `@foxy` (Vite alias) instead of hardcoded `/@fs`
  paths, installs memoized `foxy(name)` facades plus `p1..p9`/`p`, waits for a
  running AudioContext, and follows live `cps`.

## Verification

- `npm test` -> **131 pass, 0 fail**.
- `npm run test:webdron` (dev server on `localhost:3000`) -> **PASS**:
  - `window.foxy` installed
  - one player after re-evaluation
  - `foxy(name)` memoized
  - `setcps(1)` -> 240 bpm
  - zero page exceptions
- Manual browser use is still worth repeating (audible playback, alongside
  `sd()`).

## Git state

### Foxy (`main`, uncommitted)

Modified:
- `README.md`, `TODO.md`, `package.json`
- `docs/SPEC.md`, `docs/FOXDOT-PARITY.md`, `docs/WEBDRON-INTEGRATION.md`
- `src/clock.js`, `src/player.js`, `src/session.js` (new)
- `src/runtime.js`, `src/sinks/webdron.js`, `src/sinks/superdough.js`
- `src/index.js`
- `test/clock.test.js`, `test/superdough-sink.test.js`,
  `test/livecoding.test.js` (new)
- `journal/.../TECHNICAL-NOTES.md`, `journal/.../CURRENT-STATE.md`
- `webdron` submodule pointer (pre-existing local commit + new changes)

New docs/tools:
- `docs/LIVECODING.md`
- `docs/adr/0001-live-session.md`, `docs/adr/0002-clock-tempo-continuity.md`
- `tools/webdron-smoke.mjs`

### Webdron (submodule, uncommitted on top of `d2f14ad`)

Modified:
- `packages/website/plugins/foxy.client.js`
- `packages/website/nuxt.config.ts`

`webdron` is still ahead of `origin/master` by local commit `d2f14ad`. Nothing
has been pushed.

## How to use right now (webdron livecoding)

Start webdron (`cd webdron && pnpm dev`), open `http://localhost:3000/`, start
audio, then evaluate in the editor:

```js
foxy("bd").play("x-o-", { dur: 1/2 })
foxy("hh").play("----", { dur: 1/4 })
foxy("bass").play("saw", [0, 3, 5, 7], { dur: 1/4, oct: 4 })

// Re-evaluate a line to update that voice; it does not duplicate.
foxy("bd").play("x--o", { dur: 1/2 })

foxy("bd").stop()
foxy.hush()
foxy.only("bd")
foxy.status()
p1.play("x-o-", { dur: 1/2 })
```

Tempo follows webdron `cps`. Foxy's own quantized setter is
`foxy.setBpm(140)` (next bar) or `foxy.setBpm(140, {at: "now"})`.

## Known issues / next work

- No Strudel cycle/phase lock; tempo only.
- Pitched synth names pass through to superdough; mapping is still basic.
- No packaged build/types.
- Decide commit/push policy for the webdron changes and the submodule pointer.
- Optional: run a real audible set (Foxy + `sd()`) and check musical alignment.

## Good next pickup tasks

1. Audit the live-coding contract in `docs/LIVECODING.md` with a real browser
   set (multiple players, bar-quantized updates, tempo changes, stop/hush).
2. Decide Strudel phase/transport lock (drive Foxy from webdron or compile to
   Strudel).
3. Define pitched synth mapping for superdough.
4. Add types/packaged build and release notes for 0.2.
5. Commit the webdron changes, push them, then update the Foxy submodule pointer.
