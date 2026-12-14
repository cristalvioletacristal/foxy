# Foxy roadmap

Foxy is a small JavaScript, FoxDot-style live-coding library: a long-lived session owns the beat clock, named players, and a pluggable audio/event sink so a performer can re-evaluate code without restarting the music. v0.4.0 (released) delivers that session layer, the live `voice` facade and a working webdron adapter; deeper transport lock and packaging are next.

## Phase status

| Phase | Status | What shipped | Remaining |
| --- | --- | --- | --- |
| 0. Live-coding contract / ADR | Done | [LIVECODING.md](LIVECODING.md), ADR [0001](adr/0001-live-session.md) (session owns identity/scheduling), ADR [0002](adr/0002-clock-tempo-continuity.md) (piecewise tempo map). | Revisit only if a later phase changes the contract. |
| 1. Rehearsal harness | Done | Fake-clock/fake-sink live-coding tests in `test/livecoding.test.js`. | Keep adding a regression test for every live-coding change. |
| 2. Session layer and adapters | Done | `FoxySession` / `createSession`: clock, scheduler, name->Player registry, sink, quantisation, errors, lifecycle. `createFoxyRuntime` and `createWebdronBridge` are thin adapters (bridge memoizes players). | None for the core seam. |
| 3. Live edit semantics | Done | New player starts next bar by default; re-evaluated player keeps `nextBeat` and the pattern cursor (`step % newLength`, ADR [0003](adr/0003-phase-continuous-reevaluation.md)); an aligned update restarts the cursor; update default quantise is `"step"`; `play()` start-vs-update; review hardening. | Optional opt-ins already exist (`quantise: "bar"`/`"now"`/`false`); no new semantics planned. |
| 4. Tempo continuity | Done | Piecewise beat-continuous tempo map. `clock.bpm = x` immediate/continuous; `session.setBpm(x)` next-bar quantised; numeric past beats throw `RangeError`; `clock.beatDuration(beats, atBeat)` for tempo-aware durations; sink deadlines are the event's musical time (no latency shift). Webdron follows live `cps` (1 cycle = 4 beats) every 250 ms. | None: the bar grid follows the host's cycle grid — at creation (ADR [0005](adr/0005-host-phase-lock.md)) and when the grid moves afterwards (ADR [0006](adr/0006-re-lock-when-the-host-grid-moves.md)). |
| 5. Error isolation | Done | Per-player `try/catch` in scheduler tick; `{error, player, time, event}` to `session.on("error")`/`onError`; failing voice quarantined (definition kept for status), clock and other players keep running. `status()` never throws. | No richer recovery UI beyond the error channel. |
| 6. One editor adapter | Done (webdron) | Nuxt client plugin (in the webdron checkout, `packages/website/plugins/foxy.client.js`) installs global `foxy(name)`, `p1..p9`, `p(name)`; `@foxy` Vite alias to Foxy `src`; binds webdron `ac` from `@webdron/core` into superdough (one AudioContext); reserves a superdough orbit and wires it into webdron's `masterOutput`; follows live `cps`; exposes `foxy.audioStatus()` and `foxy.phaseLock`. Ten auto-discovered examples — `foxy characters`, `foxy controls`, `foxy drums`, `foxy live set`, `foxy patterns`, `foxy phase lock`, `foxy quantise`, `foxy relock`, `foxy synth` and `foxy timevar` — written in [`examples/`](../examples/) and carried by the patch series. | Flok adapter; other editors. Decide whether the webdron plugin ships in the webdron fork or as an installable Foxy host package. |
| 7. Rehearse + release | Done (manual check passed; npm publish deferred) | v0.3.0: the repository and its `v0.3.0` tag are published at <https://github.com/cristalvioletacristal/foxy>; the npm package is prepared but deliberately not published yet. Automated tests pass; webdron smoke passes wiring + orbit + scheduling checks and evaluates an example through the real editor/compiler. Audible playback confirmed in a real browser on webdron: drums, live set, synth and controls all sound. The webdron support is a patch series (`patches/webdron/`) over a pinned upstream commit instead of a modified checkout. | Publish to npm when a consumer exists; rehearse a full set (tempo changes, `only`, `hush`, edits mid-groove) before relying on it live. |

## Architecture (v0.4)

```mermaid
flowchart LR
    Host["Host / editor\n(webdron plugin, script)"] -->|play/stop/hush| Session["FoxySession\nregistry + quantise + errors"]
    Session --> Clock["Clock\npiecewise tempo map"]
    Session --> Scheduler["Scheduler\nlookahead tick"]
    Scheduler --> Player["Player (one per name)"]
    Player -->|event| Sink["Sink\n(superdough / custom)"]
    Sink --> Audio["Audio backend\n(shared AudioContext)"]
```

## What v0.4 guarantees

- **Identity:** `session.player(name)`, `session.voice(name)` and the host's `foxy(name)` are stable. Re-evaluating a name updates the same player; it does not create a second scheduler entry.
- **Timing:** a new player starts at the next bar by default. A re-evaluated playing player keeps `nextBeat` and its pattern cursor (indexed `step % newLength`, as FoxDot); an aligned update (`"bar"`) restarts the cursor. Update default quantise is `"step"`; `"bar"` is opt-in. The phase contract changed under ADR [0003](adr/0003-phase-continuous-reevaluation.md). `stop()` is graceful (before the next step); `hush()` silences now.
- **Tempo:** the clock is beat-continuous across tempo changes (no playhead jump). `clock.bpm = x` is immediate; `session.setBpm(x)` is next-bar quantised. Numeric past tempo beats throw `RangeError`. Audio durations use `clock.beatDuration(beats, atBeat)`.
- **Errors:** a throwing player is isolated, reported as `{error, player, time, event}`, and quarantined; the clock and other players keep running. Sink errors are reported and do not stop the clock.
- **Lifecycle:** `start`/`pause`/`dispose`/`status` are available. `status()` never throws and reports running state, bpm, beat/bar, players, and last error.

## Next milestones (ordered)

1. **Manual audible rehearsal (human).** ([#3](https://github.com/cristalvioletacristal/foxy/issues/3)) Acceptance: in a real browser with audio device, load `foxy drums`, hear sound, re-evaluate a voice without duplication, change tempo without a playhead jump, trigger a bad block and confirm other players continue, `foxy.hush()` silences. (Headless automation cannot verify this.)
2. **Propose the core patches upstream to webdron.** ([#6](https://github.com/cristalvioletacristal/foxy/issues/6)) Acceptance: `packages/core/kinds.mjs` (export the orbit counter), `packages/core/compile.mjs` (`registerPlainStringCall`) and `packages/core/transport.mjs` (`transportPosition`, `getCps`, `onTempoChange`) are proposed as upstream PRs on <https://codeberg.org/ndr0n/webdron>; if accepted, the fork shrinks to the website-side patch alone. webdron is hosted on Codeberg, whose terms now exclude "vibe-coded projects"; its guidance says incidental LLM contributions to an established human project are unlikely affected. Even so: open an issue describing the problem first, say that the patch is AI-assisted and how it was verified, and keep it to the 6 + 47 + 39 + 2 lines.
3. ~~**Host phase lock (ADR 0005).**~~ **Implemented; audible acceptance pending** ([#2](https://github.com/cristalvioletacristal/foxy/issues/2) for the re-lock). The plugin creates Foxy's clock with the host's cycle origin (`new Clock({origin})`) when the transport is running, so Foxy's bar and the editor's cycle share one downbeat; without a transport it falls back to the session's own origin. Pinned by `test/clock.test.js` (an origin anchors the playhead, a provider offset does not, the host's bar phase survives a tempo change), `test/livecoding.test.js` (a new player starts on the host's next bar) and `test/superdough-sink.test.js` (deadlines sit at the host origin). The acceptance itself is still the audible A/B (`foxy phase lock` plus an editor kick), which no test can replace. The transport-start join is built (ADR [0006](adr/0006-re-lock-when-the-host-grid-moves.md)); still open: the `small` default by ear ([#2](https://github.com/cristalvioletacristal/foxy/issues/2)).
4. **Pitched synth mapping.** ([#4](https://github.com/cristalvioletacristal/foxy/issues/4)) Acceptance: common Foxy synth names are mapped/documented for the superdough backend; waveform/supersaw behavior remains; unmapped names fail with a clear, reported error (no silent wrong sound).
5. **Packaged build and types.** ([#5](https://github.com/cristalvioletacristal/foxy/issues/5)) Acceptance: publishable ESM build, type definitions (`.d.ts` or JSDoc TS), release metadata/changelog entry; `npm test` green.
6. **Flok adapter.** ([#7](https://github.com/cristalvioletacristal/foxy/issues/7)) Acceptance: standalone Foxy runs in a Flok session (no webdron dependency), with init/play/stop/tempo-sync surface and a real-audio manual check.
7. **Editor completion for Foxy's globals.** (not tracked yet) Acceptance: in the webdron editor, typing `p1.` or `foxy.` offers Foxy's own functions with their documentation. The editor's completion source is a single function (`packages/core/codemirror/dronlang.mjs`, wired as `autocompletion({override: [dronlangCompletion]})`), so a host cannot add to it: the host needs a generic registration hook, in the shape of `registerPlainStringCall` — `registerCompletion(name, {members})` — and the Foxy plugin registers `p1..p9`, `p` and `foxy` with their members. The core patch must not mention Foxy, like the other two.

## The plan of record is the tracker

`docs/ROADMAP.md` is the *shape* of the work; the tasks themselves live in
[GitHub issues](https://github.com/cristalvioletacristal/foxy/issues), and the
journal records the sessions. The open issues are:

| Issue | What it is |
| --- | --- |
| [#2](https://github.com/cristalvioletacristal/foxy/issues/2) | The re-lock: the `small` default, settled by ear. |
| [#3](https://github.com/cristalvioletacristal/foxy/issues/3) | The audible rehearsal for v0.4. |
| [#8](https://github.com/cristalvioletacristal/foxy/issues/8) | Keeping the issue tracker, the journal and the ADRs in their lanes. |
| [#9](https://github.com/cristalvioletacristal/foxy/issues/9) | A host seam for backends that are not superdough. |
| [#10](https://github.com/cristalvioletacristal/foxy/issues/10) | The play-character map's provenance, and what `sample`/`n` mean. |
| [#11](https://github.com/cristalvioletacristal/foxy/issues/11) | The guidelines for the examples. |
| [#12](https://github.com/cristalvioletacristal/foxy/issues/12) | Document every knob option, and show them all in the examples. |
| [#13](https://github.com/cristalvioletacristal/foxy/issues/13) | Rename `update-quantise` to `cue`, bar-relative like `dur`. |
| [#14](https://github.com/cristalvioletacristal/foxy/issues/14) | The knobs' form: typable without quotes, readable on a screen. |
| [#15](https://github.com/cristalvioletacristal/foxy/issues/15) | An interactive web documentation. |
| [#16](https://github.com/cristalvioletacristal/foxy/issues/16) | The examples' musical content (Pernambuco, maracatu, frevo, carimbó, côco de roda). |
| [#17](https://github.com/cristalvioletacristal/foxy/issues/17) | `foxy-doctor`: a command that reports stray servers, browsers and profiles. |

## Non-goals for 0.2

- Distributed/collaborative clock sync.
- Full FoxDot parity (`>>`, `PlayerKey`, `follow`, `solo`, `Pvar`, full synth/effect parity).
- Strudel cycle/phase lock (tempo sync only) — superseded by ADR 0005, which
  locks the bar grid to the host's cycle origin.
- A packaged build/types release pipeline (source exports only).
- Flok adapter.
