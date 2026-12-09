# Session Journal: Foxy livecoding + webdron integration (real audio)

> **Historical snapshot. Continued by
> [`../2026-12-09-webdron-audio-and-compiler/`](../2026-12-09-webdron-audio-and-compiler/).**
> Examples here use the old drum-named voice labels (`foxy("bd")`), `-` as a
> filler character and no orbit routing; they are kept as written, not updated.
> For current syntax use `p1..p9` and `.` rests.

- **Date (local):** 2026-12-08
- **Repo:** `/home/violeta/git-repos/foxy` (git `main`)
- **Authoring context:** OpenCode agent session (assistant) working with user `violeta`
- **Purpose of this entry:** capture what was built, what broke during real-audio testing, what was fixed, and how to reproduce/run Foxy in a livecoding environment (standalone + webdron).

## 1. Project goal (as evolved in conversation)

Build **Foxy**: a JavaScript/WebAudio livecoding layer with **FoxDot feel** (players, patterns, play strings, TimeVars, beat clock, scales/synth concepts, effects direction), but implemented in JS (not Python).

Important framing clarified during the session:

- Foxy is a **standalone pure-ESM core** (no runtime dependencies). Host/audio integrations are thin adapters.
- Canonical JS API is FoxDot-inspired but JS-native: `p1.play("pads", [0,2], {dur:1/2})` (no Python `>>`). Arithmetic is method-based.
- Foxy owns **discrete FoxDot-style scheduling** (`Clock` / `Scheduler` / `Player`).
- Audio rendering is delegated to a pluggable sink.
- “Foxy + sd()” means: **Foxy schedules FoxDot-style patterns** while **superdough/webdron `sd()` renders audio** on the same backend/AudioContext. Foxy is **not** based on Strudel patterns.
- Tempo sync is possible (BPM/cps mapping). **Strudel-cycle/phase lock is not implemented yet** (tracked in TODO).

## 2. Constraints / agreements

- Do **not** touch `FoxDot/`, `sc3-plugins/`, or `webdron/` source unless explicitly authorized.
- User later authorized touching `webdron/` for sink-layer/webdron-bridge integration work.
- User asked to (1) harden sink and (2) do webdron real integration test, and add the rest to `TODO.md`.
- User requested commits be made for changes (“please always do”).
- The real target is livecoding use (evaluate code blocks quickly, e.g. Ctrl+Enter), with code readable to an audience.

## 3. What existed / baseline (before this session's fixes)

Foxy core had already been implemented and tested (per conversation summary / git history):

- Core: patterns/play strings/scale/clock/timevar/player (`src/`)
- FoxDot oracle fixtures + extractor (`tools/extract-fixtures.py`, `tools/fixtures/foxdot-fixtures.json`)
- Tests passing historically: `npm test` (`node --test test/`) => 111 pass, 0 fail
- Superdough sink and webdron bridge helper were added in earlier commits:
  - `8fb56a1` feat: add superdough sink for webdron sync
  - `714cdc6` feat: default FoxDot play-char mapping in superdough sink
  - `4b072d8` feat: add webdron bridge helper and live-audio demos
  - `3de2e41` fix: resolve webdron cps in bridge demo
- Demos/docs added:
  - `demo/standalone.html`
  - `demo/webdron-bridge.html`
  - `docs/WEBDRON-INTEGRATION.md`
  - `TODO.md`

## 4. What the user reported during real-audio testing

### 4.1 Standalone demo issue
User reported: `http://127.0.0.1:4173/demo/standalone.html` stayed idle, start audio button did nothing, even after hard refresh.

### 4.2 Webdron dev issue (confusion during debugging)
- Initially webdron dev appeared to show Nuxt welcome/default page at localhost:3000 (symptom reported earlier in conversation context).
- Later the user said: while agent was debugging, Nuxt links were actually working; then links went down.
- Root cause of “links down”: the agent killed the webdron dev process during debugging and didn’t restart it immediately.

### 4.3 Livecoding API ergonomics issue
When trying to use Foxy from webdron editor, user hit webdron name restrictions/errors (reserved/built-in names in webdron evaluation context) and also needed a workflow that works by evaluating code blocks (Ctrl+Enter), not by pasting setup code in DevTools console.

User also emphasized performance/context: this is for live music performance (audience sees screen), so syntax must be easy/readable at first sight.

## 5. Investigation and fixes made in this session

### 5.1 Standalone demo (`demo/standalone.html`) — actual bug fixed

**Diagnosis:** top-level module code called `log(...)` before `log` was initialized (TDZ/reference-order bug), preventing module execution and leaving the page inert (button handlers never attached).

**Fixes (committed):**
- `f42fb36` `fix: initialize standalone demo log before use`
  - Moved logger/status initialization before first `log(...)`.
- `bb7f555` `fix: make standalone demo show load errors`
  - Made status start as `loading...`
  - Added global `error` and `unhandledrejection` handlers to print errors to the on-page log
  - Loaded Foxy and superdough more defensively and surfaced import/init failures in UI
  - Added console-friendly mapping check/logging for FoxDot play chars (`x -> bd`, `o -> sd`)

**Result:** user confirmed standalone page works.

### 5.2 Webdron dev environment repair (local)

To run webdron locally (needed for real integration testing), the agent:

- Installed/used local pnpm (`/home/violeta/.local/share/pnpm/bin/pnpm`) (already present).
- Initialized missing webdron submodule dependency:
  - `git -C webdron submodule update --init -- packages/core/webmi/module`
  - This checked out `packages/core/webmi/module` (webmi) so core build could succeed.
- Built webdron core:
  - `pnpm build:core` in `webdron/` (generated worklet assets / patches as part of normal build)

No webdron source files were modified by these setup steps; only local build artifacts/submodule checkout occurred.

### 5.3 Webdron went down because process was killed

During debugging of the Nuxt/route issue, the agent killed the nuxt dev process (`kill 27673`) and later restarted it.

- Dev server restarted and confirmed reachable:
  - `http://localhost:3000/` => 200
  - `http://localhost:3000/@fs/home/violeta/git-repos/foxy/demo/webdron-bridge.html` => 200
- Current running dev process observed on port 3000 (`node-MainThread`, pid around 36609 at time of check).

### 5.4 Livecoding-in-editor bridge for webdron (committed in webdron repo)

User needed Foxy usable **from inside the webdron editor** (Ctrl+Enter blocks), not via DevTools console snippets.

**Initial attempt (not kept as final approach):** considered wiring into webdron compiler/session (`src/runtime.js` was added in Foxy for a reusable runtime shape), but the practical path for this local webdron checkout was a website plugin exposing a global.

**Final approach (committed):** added a webdron website client plugin that installs a global `foxy(...)` API.

- Webdron commit: `d2f14ad` `feat: expose Foxy livecoding API in webdron`
- File: `webdron/packages/website/plugins/foxy.client.js`
- What it does:
  - Imports Foxy from local filesystem via Vite `/@fs/...` path (`/@fs/home/violeta/git-repos/foxy/src/index.js`)
  - Imports webdron audio/transport from local webdron packages (`audio.mjs`, `transport.mjs`)
  - Imports `superdough`
  - Creates Foxy `Clock` + `Scheduler` + `createSuperdoughSink(...)`
  - Syncs tempo from webdron `getCps()` periodically (`syncClockBpm(..., 4 beats/cycle assumption)`)
  - Starts scheduler and exposes a simple global API:
    - `foxy("bd").play("x-o-", { dur: 1/2 })` (defaults to synth `"play"` for readable livecoding)
    - `foxy("bd").play("play", "x-o-", { dur: 1/2 })`
    - `foxy("p1").play("saw", [0,3,7], { dur: 1/4, oct: 4 })`
    - `foxy("bd").stop()`
    - `foxy.hush()`
    - `foxy.status()`

**Design choice for livecoding:** defaulting to `"play"` makes patterns visually closer to FoxDot-style drum/percussion usage and easier for an audience to read quickly.

## 6. Commits created during this session

### Foxy repo (`/home/violeta/git-repos/foxy`, branch `main`)

- `f42fb36` `fix: initialize standalone demo log before use`
- `bb7f555` `fix: make standalone demo show load errors`
- `bf4511c` `feat: add livecoding runtime helper`
  - Added `src/runtime.js`
  - Exported `createFoxyRuntime` from `src/index.js`

### Webdron repo (`/home/violeta/git-repos/foxy/webdron`, branch `master`, local ahead of origin)

- `d2f14ad` `feat: expose Foxy livecoding API in webdron`
  - Added `packages/website/plugins/foxy.client.js`

### Submodule pointer

- Foxy repo currently has `webdron` submodule pointer changed (staged/unstaged state observed as `M webdron` at end of session) to include the local webdron commit. This should be committed intentionally depending on whether the webdron commit is pushed/available.

## 7. How to run / test (current known-good paths)

### 7.1 Foxy standalone real-audio demo

1. Serve Foxy repo root (already used):
   - `python3 -m http.server 4173 --bind 127.0.0.1` (from repo root)
2. Open:
   - `http://127.0.0.1:4173/demo/standalone.html`
3. Click **"Start audio + load samples"** then **"Play Foxy pattern"**
4. Expected: repeating kick/snare/rest pattern (`x-o-`)

Notes:
- Browser must allow audio after user gesture.
- Samples load from `github:tidalcycles/Dirt-Samples/master` via superdough.

### 7.2 Webdron editor + Foxy (livecoding)

1. In `webdron/`:
   - `pnpm install --frozen-lockfile` (if needed)
   - `git submodule update --init -- packages/core/webmi/module` (needed in this checkout)
   - `pnpm build:core`
   - `pnpm dev` (or `pnpm --filter website dev --host 127.0.0.1 --port 3000`)
2. Open `http://localhost:3000/`
3. In the webdron editor, evaluate blocks with **Ctrl+Enter**:

```js
foxy("bd").play("x-o-", { dur: 1/2 })
```

```js
foxy("hh").play("----", { dur: 1/4 })
```

```js
d1: sd(s("hh*8").gain(0.3)).out()
```

```js
foxy.hush()
```

Important:
- Use the **webdron editor** for Foxy lines (this is the intended livecoding workflow), not the DevTools console snippet.
- If audio hasn't started yet, click/start webdron audio first, then re-evaluate.

## 8. Known gaps / next work (handoff)

- **Phase/cycle lock with Strudel/webdron scheduler is not implemented.** Only tempo sync (cps -> bpm) is in place.
- Pitched synth mapping in superdough sink is still basic / needs design (FoxDot synth semantics vs available superdough synths).
- The webdron plugin currently uses hardcoded absolute `/@fs/home/violeta/git-repos/foxy/...` imports (good for local dev, not portable). Needs a portable dev/package strategy.
- The webdron plugin starts Foxy scheduler eagerly and syncs every 250ms; may want lifecycle hooks tied to webdron audio start/stop and better cleanup.
- `createFoxyRuntime` (`src/runtime.js`) exists but is not yet the single shared runtime used by both demos and webdron plugin (duplication remains).
- Validate Foxy+webdron together in an actual performance-like flow (multiple players, stop/hush, tempo changes, pattern replacement) and document pitfalls.
- Consider adding a small “Foxy in webdron” docs section with copy-paste livecoding snippets.
- Remaining TODOs are tracked in `TODO.md` (Flok adapter, packaging/types, more validation).

## 9. Files touched in this session (high-signal)

### Foxy repo
- `demo/standalone.html` (fixed inert demo + better error visibility)
- `src/runtime.js` (new livecoding runtime helper)
- `src/index.js` (export runtime helper)

### Webdron repo (local)
- `packages/website/plugins/foxy.client.js` (new; global `foxy()` API for editor livecoding)

## 10. Quick status snapshot (end of session)

- Standalone demo: reported working by user.
- Webdron dev: restarted and reachable on `http://localhost:3000/`.
- Foxy editor API installed in webdron website plugin (requires page reload after plugin change / dev restart).
- Git:
  - Foxy `main` has local commits including `bf4511c` and a pending submodule pointer change for `webdron`.
  - Webdron `master` is ahead by 1 local commit (`d2f14ad`) and contains the plugin file.
