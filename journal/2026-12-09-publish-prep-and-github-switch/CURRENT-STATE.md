# Current State (pickup notes)

**Snapshot time:** 2026-12-09 (after publish preparation, the webdron patch
series, and the move to GitHub)
**Repo:** `<home>/git-repos/foxy`
**History:** [README.md](README.md) (what happened), [TECHNICAL-NOTES.md](TECHNICAL-NOTES.md)
(mechanisms), [CLEANUP.md](CLEANUP.md) (loose ends, what is left to do).

## What works now

- `npm test` → **140 pass, 0 fail**.
- `npm run test:webdron` → **PASS**, verified against a webdron checkout built
  from `patches/webdron/` alone:
  - the `foxy drums` example, evaluated through the **real editor and
    compiler**, plays — all three of `p1`/`p2`/`p3`, with event counts that
    vary with the run window
  - Foxy has a routed superdough orbit, `schedulingVerified: true`
  - `setcps(1)` → 240 bpm; no page exceptions, no `[foxy]` errors
- A GitHub Actions workflow runs `npm test` on Node 20, 22, 24 and 26, and
  is **green**. The first public run failed on Node 22 and 24 —
  `node --test test/` stopped meaning "search this directory" there — so the
  test script now names the files explicitly.
- `npm pack` produces 14 files / 38 kB (the `files` allowlist works).
- The licence, package metadata, run guide and publishing runbook are in place.

## What is deliberately not done

| | Why |
| --- | --- |
| **Not published to npm** | Deferred on purpose — no consumer yet, and npm's version numbers are permanent. The trigger is in `docs/PUBLISHING.md`. |
| ~~The public CI run was red on Node 22/24~~ | Fixed and pushed: the suite names the test files explicitly, and CI is green on Node 20, 22, 24 and 26. |
| **No long rehearsal** | A full set (several voices, tempo change, `only`, `hush`, edits mid-groove) is still unproven by ear. |
| **No upstream webdron PR** | Needs an issue first, and disclosure of the AI assistance (Codeberg's rules). |

## How to run it

```bash
npm test                                   # core
tools/setup-webdron.sh                     # build the webdron checkout (once)
cd webdron && pnpm install && pnpm build:core && pnpm dev
```

Then open <http://localhost:3000/>, click once to unlock audio, start the
transport, and evaluate blocks in the editor (`Ctrl+Enter` = block,
`Ctrl+Shift+Enter` = whole document):

```js
p1.play("x.o-x.o-", {dur: 1/4})            // one drum machine
p2.play("saw", [0, 3, 7], {dur: 1/4})      // pitched voice
foxy.setBpm(150)                           // next bar
foxy.only("p1")                            // keep one voice
foxy.hush()                                // silence now
```

## Where the pieces are

| Path | What |
| --- | --- |
| `src/` | the core: pure ESM, no runtime dependencies |
| `test/` | the suite, including the live-coding contract gate |
| `patches/webdron/` | how Foxy is added to webdron — the source of truth for the webdron side |
| `tools/setup-webdron.sh` | builds the webdron checkout from that series |
| `tools/webdron-smoke.mjs` | headless wiring smoke |
| `docs/` | spec, live-coding contract, run guide, publishing runbook, roadmap, ADRs |
| `journal/` | session notes: what was tried, what failed, how it was checked |

## Naming, for the record

| Thing | Name |
| --- | --- |
| Project | Foxy |
| npm package (planned) | `foxy-live` — `foxy` is taken on npm |
| Repository | `cristalvioletacristal/foxy` on GitHub |
| Editor API | `foxy(name)`, `p1..p9`, `p(name)` |

The repository name and the npm name differ on purpose; `package.json`'s
`repository` field is what links them.

## Next sessions

The project works and has a real repository. The remaining work is
improvement, not infrastructure:

1. **Rehearse a full set** — the one claim still only half-proven.
2. **Pitched synth mapping** — `pads` and friends are silent in webdron; only
   `sin`/`tri`/`sqr`/`saw`/`supersaw` are registered.
3. **Strudel phase lock** — tempo is synced; cycle and phase are not.
4. **Push and publish** when there is a consumer.
