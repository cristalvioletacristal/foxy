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
- Review hardening: `stop()` cancels staged edits, `only()` silences foreign
  scheduler players, quarantine preserves the definition, past tempo beats throw,
  sink latency follows the clock, and the smoke test requires `setcps`.
- webdron ships auto-discovered `foxy drums`, `foxy live set`, `foxy synth` and
  `foxy controls` examples, so the live path is testable from the editor chips.

## Verification

- `npm test` -> **137 pass, 0 fail**.
- `npm run test:webdron` (dev server on `localhost:3000`) -> **PASS (wiring)**:
  - `window.foxy` installed and bound to webdron's own `AudioContext`
  - one player after re-evaluation
  - `foxy(name)` memoized
  - four Foxy example chips discovered
  - a pitched `saw` voice starts
  - `setcps(1)` -> 240 bpm
  - zero page exceptions
- **Not automatically verified:** audible scheduling. Headless Chromium stalls
  the audio clock at ~0.04 s with no output device, so the test reports
  `schedulingVerified: false`. `docs/WEBDRON-INTEGRATION.md` has the 2-minute
  manual checklist; `foxy.audioStatus()` diagnoses a silent `AudioContext`.

## Git state

### Foxy (`main`)

Committed v0.2 work:
- `6199b35` feat(clock): make tempo changes beat-continuous
- `6a88a82` feat(session): add a live session with stable player identity
- `129ed4e` feat(sinks): rebuild adapters on the session and use tempo-aware timing
- `4169699` test: cover the live-coding contract and webdron smoke path
- `7b68e20` chore(webdron): point submodule at the Foxy live session plugin
- `1148464` docs: specify the v0.2 live session and webdron integration
- `cd42209` chore(release): 0.2.0
- `117557b` docs(journal): record the v0.2 live-coding session state
- `b13f020` fix: harden live-session edge cases
- `71e07d5` test: make live coding testable from the webdron editor
- `b0b3d20` chore(webdron): point submodule at the Foxy examples
- `08edf29` docs(journal): record the editor-testability commits
- `0fb540c` test: verify the webdron audio binding and be honest about headless audio
- `6403d64` chore(webdron): point submodule at the shared-AudioContext fix
- `71c24c4` docs: note webdron's registered synth names and assert status.ready
- `5dedeae` chore(webdron): point submodule at the stable status.ready field

`docs/ROADMAP.md`, `docs/PERFORMANCE-CHECKLIST.md`, `CHANGELOG.md`, `AGENTS.md`,
and the project `foxy-live` skill / `livecheck` command are committed with the
documentation pass.

### Webdron (submodule)

- `34c30ec` feat: run one Foxy live session in the editor
- `dc12099` feat: add Foxy live-coding examples
- `f3f0179` fix: bind Foxy to webdron's AudioContext
- `b343f55` fix: give foxy.status() a stable ready field
- `cd90c07` fix: use the facade key as the player name

`webdron` is ahead of `origin/master` by six commits; nothing has been pushed.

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
