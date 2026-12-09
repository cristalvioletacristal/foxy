# Current State (pickup notes)

> **Superseded:** see
> [`../2026-12-09-webdron-audio-and-compiler/CURRENT-STATE.md`](../2026-12-09-webdron-audio-and-compiler/CURRENT-STATE.md)
> for the current state. This file is kept as the v0.2 snapshot.

**Snapshot time:** 2026-12-08 (after v0.2 + webdron audio routing)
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
- Audio actually reaches the speakers in webdron: the plugin reserves a
  superdough orbit with `core.nextOrbitNumber()`, wires it with
  `core.connectOrbitToMaster(orbit)`, and passes it to the sink. webdron
  disables superdough's direct destination connection, so without this Foxy
  scheduled events into silence.
- Drum strings are FoxDot-style: one `play` call drives a whole drum machine,
  each character picks a sample (`x` kick, `o` snare, `-` closed hat, `=` open
  hat), and `.` (or whitespace) is a rest. Player names are voice labels
  (`p1`, `p2`, ...), not sample names.

## Verification

- `npm test` -> **140 pass, 0 fail**.
- `npm run test:webdron` (dev server on `localhost:3000`) -> **PASS**:
  - `window.foxy` installed and bound to webdron's own `AudioContext`
  - one player after re-evaluation
  - `foxy(name)` memoized
  - Foxy has a routed superdough `orbit`
  - four Foxy example chips discovered
  - a pitched `saw` voice starts
  - `setcps(1)` -> 240 bpm
  - zero page exceptions
  - `schedulingVerified: true` when the headless audio clock advances
- **Still not automatically verified:** actual audibility. Headless Chromium can
  stall the audio clock with no output device. A running clock + a routed orbit
  prove scheduling and wiring, not sound. `docs/WEBDRON-INTEGRATION.md` has the
  2-minute manual checklist; `foxy.audioStatus()` diagnoses a silent context.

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
- `a43b6a3` docs: add roadmap, changelog, performance checklist and agent instructions
- `ff2e627` chore(opencode): add docs agent and live-check automation
- `556ed34` chore(webdron): point submodule at the facade-key fix

The audio-routing fix (`orbit` support in the sink, `.` rests, docs/examples)
is the next commit; it also moves the submodule pointer to `95819df`.

`docs/ROADMAP.md`, `docs/PERFORMANCE-CHECKLIST.md`, `CHANGELOG.md`, `AGENTS.md`,
and the project `foxy-live` skill / `livecheck` command are committed with the
documentation pass.

### Webdron (submodule)

- `34c30ec` feat: run one Foxy live session in the editor
- `dc12099` feat: add Foxy live-coding examples
- `f3f0179` fix: bind Foxy to webdron's AudioContext
- `b343f55` fix: give foxy.status() a stable ready field
- `cd90c07` fix: use the facade key as the player name
- `95819df` fix(foxy): route audio through the master and clarify drum strings

`webdron` is ahead of `origin/master` by seven commits; nothing has been pushed.

## How to use right now (webdron livecoding)

Start webdron (`cd webdron && pnpm dev`), open `http://localhost:3000/`, start
audio, then evaluate in the editor:

```js
p1.play("x.o-x.o-", { dur: 1/4 })                 // one drum machine
p2.play("..o...o...o...o.", { dur: 1/8 })         // snare
p3.play("saw", [0, 3, 5, 7], { dur: 1/4, oct: 4 }) // pitched voice

// Re-evaluate a line to update that voice; it does not duplicate.
p1.play("x..ox..o", { dur: 1/4 })

foxy.stop("p1")
foxy.hush()
foxy.only("p1")
foxy.status()
foxy.audioStatus()   // {state, currentTime, sampleRate, orbit}
```

A player name is only a voice label. In a play string each character picks a
sample: `x` kick, `o` snare, `-` closed hat, `=` open hat, `*` clap, `~` crash;
`.` is a rest (whitespace also works). Use `play("saw", [notes])` for pitched
voices.

Tempo follows webdron `cps`. Foxy's own quantized setter is
`foxy.setBpm(140)` (next bar) or `foxy.setBpm(140, {at: "now"})`.

## Known issues / next work

- No Strudel cycle/phase lock; tempo only.
- Pitched synth names pass through to superdough; mapping is still basic.
- No packaged build/types.
- The final audible check in a real browser with sound is still manual.
- Decide push policy for the webdron changes and the submodule pointer.
- Optional: run a real audible set (Foxy + `sd()`) and check musical alignment.

## Good next pickup tasks

1. Audit the live-coding contract in `docs/LIVECODING.md` with a real browser
   set (multiple players, bar-quantized updates, tempo changes, stop/hush).
2. Decide Strudel phase/transport lock (drive Foxy from webdron or compile to
   Strudel).
3. Define pitched synth mapping for superdough.
4. Add types/packaged build and release notes for 0.2.
5. Do the manual audible check in a real browser, then decide whether to push
   the webdron commits and the Foxy submodule pointer.
