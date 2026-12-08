# Current State (pickup notes)

**Snapshot time:** 2026-12-08 (local session end)  
**Repo:** `/home/violeta/git-repos/foxy`

## Git state

### Foxy (`main`)
- Branch: `main`
- Latest commits (recent):
  - `29ad666 docs: add project journal for webdron livecoding session`
  - `bf4511c feat: add livecoding runtime helper`
  - `bb7f555 fix: make standalone demo show load errors`
  - `f42fb36 fix: initialize standalone demo log before use`
- **Working tree is NOT clean:** `M webdron` (submodule pointer modified, unstaged).

### Webdron (`webdron/`, separate repo)
- Branch: `master...origin/master [ahead 1]`
- Local commit ahead of origin:
  - `d2f14ad feat: expose Foxy livecoding API in webdron`
- That commit adds: `packages/website/plugins/foxy.client.js`
- `webdron/` working tree was clean at snapshot time.

## Important uncommitted note (intentional)

The `webdron` submodule pointer in the Foxy repo is modified (`M webdron`) because `webdron/` contains local commit `d2f14ad` that is **not recorded** in Foxy's submodule pointer commit.

This was **left uncommitted intentionally**.

**Next agent decision:**
- If the local webdron commit is the intended integration point (and/or will be pushed), commit the submodule pointer update in Foxy.
- If not, discard/review the pointer change.
- Also consider that `webdron/` is ahead of its own origin; pushing webdron may be needed before others can use the pointer.

## Running services (observed at snapshot)

- Standalone static server: `http://127.0.0.1:4173/` (serving Foxy repo; `demo/standalone.html`)
  - Process observed: `python3 -m http.server 4173 --bind 127.0.0.1` (pid 9251 at snapshot)
- Webdron dev server: `http://localhost:3000/` (Nuxt)
  - Process observed: node on port 3000 (pid 36609 at snapshot)
  - Log: `/tmp/opencode/webdron-dev.log`

These may no longer be running in a future session; restart as needed.

## What works / validated

- **Standalone demo fixed and confirmed by user**: `http://127.0.0.1:4173/demo/standalone.html`
  - Previous bug: `log()` used before initialization (module crashed, Start button inert). Fixed.
  - Demo now shows load/mapping status and surfaces errors.
- **Webdron dev is reachable** (was accidentally killed during debugging, then restarted).
- **Foxy editor bridge plugin exists in webdron** (`packages/website/plugins/foxy.client.js`) exposing global `foxy(...)` for livecoding.
  - Intended usage: evaluate blocks in webdron editor with **Ctrl+Enter**.

## How to use right now (webdron livecoding)

Open webdron, start/click audio, then evaluate in editor:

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

API notes:
- `foxy("name").play("x-o-", {dur:1/2})` defaults to synth `"play"` (readable FoxDot-style drum pattern).
- Also supports explicit synth/value: `foxy("p1").play("saw", [0,3,7], {dur:1/4, oct:4})`.

## Known issues / caveats

- **Plugin uses hardcoded absolute `/@fs` paths** to this machine's repo (`/home/violeta/git-repos/foxy/...`). Not portable.
- **No phase/cycle lock** with Strudel/webdron scheduler. Tempo sync only (cps -> bpm via `syncClockBpm`, polled every 250ms).
- **Foxy scheduler starts eagerly** in plugin; lifecycle/cleanup is minimal.
- **`createFoxyRuntime` (`src/runtime.js`) is not yet used** by the webdron plugin or demos (duplication).
- **Pitched synth mapping is basic/TODO** (FoxDot synth semantics vs superdough voices/params).
- **`npm test` was not re-run after `bf4511c`** (`src/runtime.js`/`src/index.js` export addition). Tests were previously passing (111 pass, 0 fail) before these session code changes; runtime addition is small but should be re-verified.
- **Webdron local setup gotchas:** needed `git submodule update --init -- packages/core/webmi/module` and `pnpm build:core` before dev worked.

## Good next pickup tasks

1. Re-run `npm test` in Foxy and confirm clean.
2. Do a real livecoding validation in webdron editor (multiple players, re-eval/replace pattern, stop/hush, tempo change, simultaneous `sd()` pattern).
3. Decide/commit Foxy `webdron` submodule pointer policy (or remove accidental pointer bump).
4. Make webdron plugin portable (no hardcoded absolute path; configurable/dev-only import strategy).
5. Reuse `createFoxyRuntime` in plugin/demo to avoid duplicated runtime wiring.
6. Continue `TODO.md`: phase/cycle lock decision, pitched synth mapping, Flok adapter, packaging/types.
