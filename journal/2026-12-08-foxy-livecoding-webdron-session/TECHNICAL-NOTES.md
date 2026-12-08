# Technical Notes (for next agent)

## Architecture snapshot

### Foxy core (standalone)
- `src/clock.js`: beat clock + scheduler semantics (lookahead scheduling)
- `src/player.js`: FoxDot-style player/event generation API
- `src/patterns.js`, `src/play-string.js`, `src/scale.js`, `src/timevar.js`: pattern/notation/time/scale primitives
- `src/index.js`: public exports

### Audio integration
- `src/sinks/superdough.js`
  - Maps Foxy events to `superdough(value, deadline, hapDuration, cps, begin)`
  - Includes `cpsToBpm` / `syncClockBpm`
  - Includes default FoxDot play-char -> sample-name mapping (`DEFAULT_PLAY_SAMPLE_MAP`) and options (`sampleMap`, `useDefaultSampleMap`, etc.)
- `src/sinks/webdron.js`
  - `createWebdronBridge()` convenience for webdron-style wiring

### Livecoding runtime helper (new)
- `src/runtime.js`
  - `createFoxyRuntime(...)` manages named players + clock/scheduler/sink + optional cps tempo sync timer
  - Intended to reduce duplication between standalone demos and editor hosts
  - Not yet adopted by the webdron plugin (plugin currently has its own inline runtime)

## Webdron integration chosen for livecoding (local dev)

File added in webdron repo:
- `webdron/packages/website/plugins/foxy.client.js`

Why this path:
- The user needs to type/evaluate code in the **webdron editor** (Ctrl+Enter) during performance.
- DevTools console snippets were awkward and also hit webdron reserved-name checks when pasted into editor contexts.
- A Nuxt client plugin can expose a global `foxy(...)` function that editor-evaluated code can call directly.

How it works:
- Runs on client (`.client.js` plugin)
- Dynamically imports:
  - Foxy source via `/@fs/home/violeta/git-repos/foxy/src/index.js`
  - webdron `audio.mjs` and `transport.mjs` via `/@fs/...`
  - `superdough` package
- Creates a Foxy scheduler/sink bound to webdron `ac` and `getCps()`
- Starts scheduler immediately and polls tempo sync every 250ms

API exposed globally:
- `foxy("bd").play("x-o-", { dur: 1/2 })`  // default synth = "play"
- `foxy("bd").play("play", "x-o-", { dur: 1/2 })`
- `foxy("p1").play("saw", [0,3,7], { dur: 1/4, oct: 4 })`
- `foxy("name").stop()`
- `foxy.hush()`
- `foxy.status()`

## Known limitations / risks

1. **Hardcoded absolute /@fs paths** in `webdron/packages/website/plugins/foxy.client.js`
   - Works on this machine/path only.
   - Must be generalized for portability (env/config/package import).

2. **No cycle/phase lock** with webdron/Strudel scheduler
   - Tempo is synced (cps->bpm), but pattern phase alignment is not guaranteed.

3. **Scheduler lifecycle is simplistic**
   - Always starts scheduler and interval timer on plugin load.
   - No explicit teardown/hot-reload guard beyond `__foxyInstalled`.
   - No coupling to webdron audio start state except waiting/retrying AudioContext availability.

4. **Pitched synth semantics**
   - FoxDot-style synth names/params may not map 1:1 to superdough voices/params.
   - Good enough for experiments; needs explicit mapping strategy.

5. **Submodule pointer**
   - `foxy` repo currently points to a local `webdron` commit (`d2f14ad`) that exists only in local webdron repo unless pushed.

## Useful commands (local)

From `foxy/`:
- `npm test`
- `python3 -m http.server 4173 --bind 127.0.0.1`

From `webdron/`:
- `export PATH="$HOME/.local/share/pnpm/bin:$PATH"`
- `pnpm install --frozen-lockfile`
- `git submodule update --init -- packages/core/webmi/module`
- `pnpm build:core`
- `pnpm dev`

## Observed runtime state during session

- Standalone demo served on `127.0.0.1:4173` (python http.server)
- Webdron dev served on `localhost:3000` (Nuxt)
- Webdron dev log: `/tmp/opencode/webdron-dev.log`
