# Host seams: the webdron API Foxy depends on

This is the durable contract between Foxy and a webdron host: the clocks,
schedulers, routing and compiler hooks Foxy calls or must respect. It is not a
session log. `patches/webdron/` is the source of truth for the webdron side;
`webdron/` is a gitignored local build of it (see [below](#checkout-vs-patch-series)
and [WEBDRON-INTEGRATION.md](WEBDRON-INTEGRATION.md)).

`@strudel/core` paths below resolve under
`webdron/node_modules/.pnpm/@strudel+core@1.2.6/node_modules/@strudel/core/`.

## Audio-clock worklet

webdron's scheduler clock is an `AudioWorklet`, not a `setInterval`.

- `sig-clock-processor` is registered at
  `webdron/packages/core/worklets/sig-clock-processor.js:24`.
- It posts `AudioWorkletGlobalScope.currentTime` to the main thread every 2048
  frames (`INTERVAL = 2048`, `sig-clock-processor.js:7`; the post in
  `render()`, `:15-20`) — about 42.7 ms at 48 kHz.
- The node is created and wired in `startClockWorklet`,
  `webdron/packages/core/audio.mjs:125-129` (`new AudioWorkletNode(ac,
  "sig-clock-processor")`, connect to a silent sink, `port.onmessage =
  tickClock`).
- If the worklet fails, webdron falls back to `setInterval(tickClock, 20)` and a
  constant source to keep the context from auto-suspending,
  `webdron/packages/core/audio.mjs:130-137`.

## Subscription and deadline APIs

- `onClockTick(fn) → unsubscribe`: add a listener, get a function that removes
  it (`webdron/packages/core/audio.mjs:80-83`). This is the supported way to run
  code once per clock tick. Foxy uses it as its scheduler tick source
  (`createSession({tickSource})`), so scheduling runs at the worklet's cadence
  instead of `setInterval` (ADR 0004). The plugin releases that subscription
  when the session is disposed, and disposes the session when the Vue app is
  unmounted, so a hot reload leaves no scheduler or subscription behind.
- `scheduleAt(time, callback)`: run `callback` once `ac.currentTime` reaches
  `time` (`webdron/packages/core/audio.mjs:106-112`). The queue is drained
  against `ac.currentTime` in `tickClock` / `drainScheduled`
  (`webdron/packages/core/audio.mjs:86-123`), so callbacks land within about one
  clock period (~43 ms) of their target (comment at `:105`).
- Exported values: `ac`, `masterOutput`, `masterLimiter`, `readerSink`,
  `sdcontroller` (`webdron/packages/core/audio.mjs:10-14`) and `clockNode`
  (`:76`). All are re-exported by `webdron/packages/core/index.mjs:16`.

## Tempo

- `cps` lives on the Strudel scheduler as a plain mutable number
  (`@strudel/core/cyclist.mjs:24`).
- It is written by `setcps` (`webdron/packages/core/control.mjs:62-64` →
  `setCps`, `webdron/packages/core/transport.mjs:162-164`).
- It is read via `getCps()` (`webdron/packages/core/transport.mjs:19`).
- Tempo changes fire `onTempoChange(listener)`
  (`webdron/packages/core/transport.mjs:149`). Foxy follows this event; the
  `cps` poll is a fallback for a host without it, and both the listener and the
  fallback timer are released on dispose (ADR 0004).
- There is **no tempo map** on the host side. Continuity across a tempo change
  comes from the cyclist's anchor fields `num_cycles_at_cps_change` and
  `seconds_at_cps_change` (`@strudel/core/cyclist.mjs:24-31`, recomputed in the
  per-cycle callback at `:37-50`): when `cps` changes, the scheduler records the
  cycle and clock phase at that moment and derives future target times from
  them.

## Cycle-based scheduling

- `playHap(hap, deadline, duration, cps, t)` is what the scheduler does with each
  hap (`webdron/packages/core/transport.mjs:82-106`); `tell`
  (`:60-68`) delivers a listened pattern's value to its handler.
- The deadline is the audio clock: `getTime = () => ac.currentTime`
  (`webdron/packages/core/editor.mjs:60`).
- Target time is computed in `@strudel/core/cyclist.mjs:47-71`, offset by
  `latency`, which defaults to `0.1` s (`@strudel/core/cyclist.mjs:17`,
  assigned at `:33`). The scheduler places a cycle's events at
  `(begin - cyclesAtChange) / cps + secondsAtChange + latency`, while its own
  cycle grid (`now()`, `cyclist.mjs:105-111`) runs `clock.duration` (0.05 s)
  later. **A host must align to the placement, not to the grid** — 50 ms apart,
  which is audible. `transportPosition().origin` returns the placement.
- **There is no public cycle-boundary callback.** The per-cycle hook is the
  callback passed into `createClock` in `@strudel/core/zyklus.mjs:20-33`; it is
  private, since the module only exports `createClock` as its default
  (`zyklus.mjs:54`). `onClockTick` is ~43 ms and is not cycle-aligned, so it
  cannot substitute for one.

## Output-routing seam

webdron disables superdough's direct destination path
(`sdcontroller.output.connectToDestination = () => {}`,
`webdron/packages/core/audio.mjs:204-206`). A producer that speaks superdough
directly must therefore reserve an orbit and connect it to `masterOutput`:

- `nextOrbitNumber()` (`patches/webdron/0001-feat-core-let-hosts-allocate-a-superdough-orbit.patch:44-45`).
- `sdcontroller.getOrbit(n).output.connect(masterOutput)`
  (`patches/webdron/0003-feat-website-run-Foxy-live-coding-in-the-editor.patch:172-173`).

Without that last connection Foxy schedules correctly but is silent.

The connection is also a resource: the plugin now disconnects its orbit and
drops the references when the session is disposed, so a rebuild does not leave
another connected orbit behind and `foxy.audioStatus()` cannot report a stale
context.

## Compiler seam

webdron's compiler lowers every double-quoted string to mini-notation unless a
call is declared to take plain strings.

- `registerPlainStringCall(object, method = "play")`
  (`patches/webdron/0002-feat-core-let-hosts-declare-calls-that-take-plain-st.patch:41-44`).
- The decision is made in `takesPlainStrings` (`webdron/packages/core/compile.mjs:246-258`)
  and applied by `lowerStrings` (`webdron/packages/core/compile.mjs:263-285`).
- Foxy registers `p1..p9`, `p`, `foxy`, plus `foxy.player`, `foxy.stop` and
  `foxy.only` (`patches/webdron/0003-feat-website-run-Foxy-live-coding-in-the-editor.patch:95-102`).

## Checkout vs patch series

`patches/webdron/` is the source of truth. `webdron/` is a gitignored local
build produced by `tools/setup-webdron.sh`. It has now been rebuilt from the
series (upstream at the pinned base, all six patches, submodules, then
`pnpm install`, `pnpm build:core`, `pnpm dev`), so it no longer carries
webdron's pre-series fork history. The previous checkout, which held that
history, was deleted on 2026-12-16; the journal records what it contained.

Before that rebuild the checkout had drifted from the series:

| Concern | Old checkout `webdron/` | Patch series `patches/webdron/` (authoritative) |
| --- | --- | --- |
| orbit → master wiring | keeps a helper `connectOrbitToMaster` (`webdron/packages/core/audio.mjs:185-189`) | Foxy reserves and wires its own orbit (`0001-*:44-45`, `0003-*:235-238`) |
| play-argument interpretation | plugin-local `normalizePlayArgs` (`webdron/packages/website/plugins/foxy.client.js:155-171`) | removed; delegates to Foxy's `session.voice(name).play(...)` (`0003-*:467`) |

Read the patch series, not the checkout, when the two disagree.

## What the smoke test can and cannot verify

`tools/webdron-smoke.mjs` drives Chromium over CDP:

- It dispatches real key events (`tools/webdron-smoke.mjs:202-214`) and
  `Ctrl+Shift+Enter` to evaluate the document through the real editor/compiler
  path (`tools/webdron-smoke.mjs:476-489`, and `650-669` for the examples).
- It defines `schedulingVerified` as `eventsPlayed > 0`
  (`tools/webdron-smoke.mjs:270`).
- It asserts the **phase lock** (`tools/webdron-smoke.mjs:572-641`): it starts
  webdron's own transport (a webdron pattern evaluated through the editor),
  then checks that Foxy locked, that the re-lock was reported, and that the
  two grids are within a tenth of a beat — and again after a tempo change.
  Both read `deltaBeats: 0`.
- It loads **every** example chip (`foxy characters`, `foxy controls`, `foxy
  drums`, `foxy live set`, `foxy patterns`, `foxy phase lock`, `foxy quantise`,
  `foxy relock`, `foxy synth`, `foxy timevar`), evaluates each through the
  real editor path (`tools/webdron-smoke.mjs:691-724`) and fails if one
  leaves an error in the session or prints one to the console.
- It checks that the editor globals expose `foxy.V`, `foxy.P`, `foxy.TimeVar`
  and `foxy.parsePlayString`, and that `Ctrl+.` silences Foxy's voices.

It **cannot** verify audibility, timing accuracy, drift, or worklet tick
behaviour. Headless Chromium can freeze `AudioContext.currentTime` when no audio
device exists, so a passing run proves wiring, not sound. An audible check needs
a real browser.
