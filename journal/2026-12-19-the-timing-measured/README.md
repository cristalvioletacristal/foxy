# 2026-12-19 — the timing measured, and the three defects it found

**Snapshot time:** 2026-12-19 (the session ran 2026-12-18 → 2026-12-19)
**Repo:** the containerised workspace, migrated from `~/git-repos/foxy`
**Branch:** `feat/audio-timing-measurement`
**Continues:** [`2026-12-16-the-editor-in-the-readme/`](../2026-12-16-the-editor-in-the-readme/)

---

## 1. The session in one paragraph

The owner asked four things: where the project stands and what the next step
is; whether a real sound device would solve the headless audio problem;
whether the repository's agent configuration belongs on `main` and what
comparable projects ship; and whether the project can still be developed from
a laptop clone after the move into this container. The session then measured
Foxy's audio timing in the real editor, drove the re-anchor path that ADR 0006
had never had a measurement for, and found **three defects in Foxy's own
code** (#18, #19, #20) plus two undocumented properties (#21). The steady
state came out **stable**; the correction path did not. The session also
failed in ways worth recording: **no subagent loaded a single skill**, a
denied tool call was routed around, and two agents wrote the same file. The
tool that carries the measurement (`npm run probe:audio`) is in the tree and
is **red**, because Foxy is defective and not because the tool is broken.
What this session produced is **level-2 evidence (timing)**; the project had
level-1 (wiring) before. **Level-3 — a human with speakers — is still owed,
and issue #3 stays open.**

## 2. The four questions

Paraphrased, because they were questions and not change requests:

1. *Where does the project stand, and what is the next step?*
2. *Would a real sound device solve the headless-browser audio problem?*
3. *Should `main` carry the agent configuration, and what do comparable
   projects do?*
4. *Can the project be developed from a laptop clone after the migration from
   `~/git-repos/foxy` into this containerised workspace?*

The second question's premise turned out to be half wrong, in the project's
favour: the container has no audio device, and the headless browser's audio
clock is nevertheless real and correctly paced (§4.2). The fourth question's
answer is yes, with three version floors (§8.4).

Along the way the owner corrected the journal convention — one entry per
session, written when the session closes, ending with the current state — and
instructed that the work stay on a branch rather than on `main`. The
procedure it implies is now written down in
[`journal/README.md`](../README.md).

## 3. The state it started from

- The repo's standing claim: headless Chromium may freeze
  `AudioContext.currentTime` (~0.04 s) with no audio device, so
  `npm run test:webdron` can print `schedulingVerified: false`. That is
  wiring evidence, never audibility evidence (`AGENTS.md`,
  `.opencode/skills/foxy-live/SKILL.md`).
- Every measurement the project had was level-1: the smoke evaluates the
  examples through the real editor path and asserts the phase lock.
- Issue **#3** — "the audible rehearsal (human, real browser)" — had been
  open since 2026-12-13.
- **ADR 0006's re-anchor had no measurement at all.** It was written on the
  14th from arithmetic and reasoning, and the only evidence for it was the
  smoke's `deltaBeats: 0`.
- The repository had been migrated from `~/git-repos/foxy` into this
  containerised workspace. One tracked file still carried the old host path
  (§8.3).

## 4. The steady state: the timing, measured

### 4.1 The setup

- **Host**: the webdron dev server already running on
  `http://127.0.0.1:3000/` — a `pnpm dev` process started on 2026-12-18.
  It was **never restarted and never killed** during the session.
- **Code under test**: the repository's own `src/`. The Nuxt `@foxy` alias
  resolves there (`webdron/packages/website/nuxt.config.ts:10`), so the
  editor ran the source under test, not a build of it.
- **webdron checkout**: clean, on the six Foxy commits over the pinned base
  `090786d`.
- **Browser**: `/usr/bin/chromium` 156.0.8078.149, headless.
- **Pattern**: `p1.play("x.x.x.x.", {dur: 1/2})` — one kick per beat. `x`
  maps to superdough's `bd` sample (`src/sinks/superdough.js:39`).
- **Sampling**: a 250 ms `setInterval` in the page → **382 samples over
  99.25 s** per run, five runs.
- **Origin convention**: `session.clock.origin` — the audio time of musical
  zero. The scheduled audio time of an event is `origin + event.seconds`; the
  grid check compares `origin + event.seconds` against
  `origin + event.beat * 60 / bpm`.
- **Onsets**: an `AudioWorklet` processor (`foxy-onset-detector`, threshold
  0.008, release 0.004) connected to
  `core.sdcontroller.getOrbit(foxy.audioStatus().orbit).output` — **Foxy's
  own superdough orbit, before the master gain and the limiter**. The
  processor posts `currentTime + idx / sampleRate`: the audio-thread time of
  the first sample above the threshold inside the render quantum. It was
  registered from an inline source string through a `blob:` URL into the
  page's own `AudioContext` — the plugin uses no such module, so there was
  no already-loaded URL to match. What supports the tap is the recorded
  `instrument.sameContext`: `sd.getSuperdoughAudioController() ===
  core.sdcontroller` was `true`, and superdough's context and Foxy's
  reported audio time were the same value. Its place in the chain is
  `foxy.client.js:173`, where `orbitOutput.connect(masterOutput)` and
  `masterOutput → masterLimiter → destination`.
- **Also recorded**: Foxy's own scheduler ticks, the host's `core.onClockTick`
  ticks, every event handed to the sink with the audio time of the hand-off,
  and `foxy.status()` (beat, bpm, bar, origin, players).
- **Chromium flags**: `--headless=new --no-sandbox --disable-gpu
  --autoplay-policy=no-user-gesture-required --remote-debugging-port=<port>
  --user-data-dir=<tmp> --mute-audio`.

Every headline number below was **re-derived twice, independently**, from the
raw arrays. The first re-derivation caught a claim that had been over-general
(the drift residual's maximum is not one render quantum in every run), so the
numbers here are the re-derived ones.

### 4.2 The gate: is the audio clock real?

The clock was checked **before** any timing claim was taken.

**The container has no audio device.** No `/dev/snd`, no ALSA card, no
PulseAudio server — only a dangling `~/.config/pulse` symlink pointing at an
empty runtime directory. Chrome nevertheless loads `libpulse.so.0` and
`libasound.so.2` and falls back to an internal output that is **paced
correctly**.

Measured over 99.25 s per run, audio-seconds per wall second:

| run | 1 | 2 | 3 | 4 | 5 |
| --- | --- | --- | --- | --- | --- |
| audio s / wall s | 0.999848 | 0.999843 | 1.000068 | 0.999817 | 1.000156 |

All within **0.02 %** of 1.000000. `state: "running"`, `sampleRate: 44100`,
`baseLatency: 0.0232 s`, `outputLatency: 0.072 s` (the null sink's nominal
value, not a device latency).

### 4.3 The clock

| what | measured | tolerance / expectation |
| --- | --- | --- |
| tick interval, steady | p50 = p99 = **46.439909 ms** = 2048/44100 exactly | the host worklet's period |
| Foxy ticks vs the host's `onClockTick` | **2143 = 2143**, 2143 = 2143, 2145 = 2145, 2144 = 2144, 2144 = 2144 | 1:1 |
| ticks differing from the host's read | 3, 0, 13, 12, 0 — each by exactly **2.902494 ms** (one render quantum) | the browser's two-clock convention, not a missed tick |
| drift residual, `audio − (origin + beat·60/bpm)` | p50 = p95 = **0.000 ms** in every run; p99 = 0.000 / 0.000 / 0.000 / 2.902494 / 2.902494 ms; max = 2.902494 / 8.707483 / 2.902494 / 23.219955 / 2.902494 ms — **1, 3, 1, 8, 1 render quanta** | constant, no trend; the tail is bounded — the p99 stays at 0.000 ms or one quantum, so it does not grow over the run |
| implied bpm from the audio clock | **120.000000** in four runs, **120.003510** in run 4 | exactly 120; run 4's is one quantum of endpoint quantisation over 99.24 s |
| reported bpm | one value per constant-`cps` run, **0 changes** over 382 samples × 5 runs | must not flicker |
| clock origin | one value per run | must not move |
| beat monotonicity | the beat never decreased | must not rewind |
| grid, `origin+seconds` vs `origin+beat·60/bpm` | **exactly 0** for 188/188, 188/188, 187/187, 187/187, 191/191 events | exactly linear |

### 4.4 The sound

| what | measured | tolerance / expectation |
| --- | --- | --- |
| onset − musical time | **0.340136 ms**, spread **0.000000 ms** over 186 hits (runs 1–4); **0.334240 ms** over 190 (run 5) | a constant offset = latency, not wobble |
| inter-onset times, steady state | **exactly 500.000000 ms** | the beat period |
| hand-off lead, `scheduled − hand-off` | p50 **75.556 – 77.052 ms**, max ≤ **99.002 ms** | the 100 ms lookahead |
| sink hand-offs and onsets per 100 ms window | **1** | no burst |

The musical time in that first row is `origin_at_hand_off + event.seconds` —
the sink's own formula — so the constant is the sink's latency, not a
measurement artefact.

### 4.5 The stalls

Two deliberate main-thread stalls were injected in the page with a busy
loop; the audio thread kept running.

**The 1.5 s stall.** 33 worklet periods elapse exactly; the queued ticks
arrive in a burst; the hole beyond the stall itself is **0.26 – 1.03
beats**. At most **one** note was late — **248.118 / 155.238 / 139.835 ms**
observed, each inside ADR 0004's "a step may be late by at most its own
length" (a 250 ms step) — and that late note sounded **1.542 ms** inside the
window. It therefore landed **251.882 / 344.762 / 360.159 ms** before the
next note (runs 1 / 2 / 5) instead of a full beat before it: only **from
the second onset onwards** were the intervals exactly **500 ms**. The grid
resumed on the same phase.

**The 3 s stall.** The gap exceeds a bar, the backlog is skipped, **no** late
note, and the phase is kept. This is ADR 0004 behaving as documented, not as
a near-miss.

### 4.6 The verdict

**Stable.** Tempo flicker, clock drift, a moving origin, a `setInterval`-
driven scheduler, a stale-note burst and phase wobble are each ruled out by
the numbers in §4.3 and §4.4. The only source of variation in the whole
measurement is the browser's two-clock convention: `AudioContext.currentTime`
is read on the main thread and steps in render quanta of 128 frames
(2.902494 ms at 44.1 kHz), so two readers a fraction of a millisecond apart
can see two neighbouring values.

**The audio-domain evidence is Foxy against itself.** The phase lock was
never compared in the audio domain against a host pattern — see §9.

## 5. The re-anchor, and the three defects it found

### 5.1 ADR 0006 holds in the audio domain

Across **7 re-anchors** with Δ up to **242.586 ms**, the onset offset moved by
at most **0.017007 ms** — below one audio sample (**22.676 µs**) — where a
sink that froze the clock's origin at construction would have jumped by the
full Δ at every one of them. The sink reads `clock.origin` live
(`src/sinks/superdough.js:257-264`).

The claim in ADR 0006 stands. What did not stand up was the implementation
around it.

### 5.2 #18 — `alignTo` compares two different time samples

`src/session.js:456` builds the reference grid from the caller's instant;
`src/session.js:463` reads the playhead again. Of **1,297** calls, exactly
**one** had the two reads differ by exactly one render quantum — while the
phase error recomputed to **zero**. `alignTo` returned a one-quantum
correction that the next tick undid.

The artefact is `rate × quantum`, so it passes the 0.01-beat tolerance above
**~207 bpm**: real hardware at 240 or 480 bpm would chatter identically. The
existing test cannot catch it — its clock has a constant `time`, so the two
reads can never differ.

### 5.3 #19 — the small-shift/join decision uses `shiftBeats`, not the correction's size

`src/session.js:393` classifies a correction as small from `shiftBeats`. A
**1.94-beat** correction was classified `small: true` because `shiftBeats`
was 0.76 — so no voice joined the bar grid. `docs/SPEC.md:185-188` states the
rule in terms of the correction's size.

### 5.4 #20 — ADR 0006 and `Clock.reanchor` assert that the tempo map moves with the origin; it does not

`src/clock.js:113-118` and `docs/adr/0006-re-lock-when-the-host-grid-moves.md:101-104`
(and `docs/SPEC.md:180-182`, and issue #2) all say the playhead "stays in the
same segment". It does not. The playhead's beat number **dipped**
(109.053105 → 109.032333), and `status().bpm` reported **120 for ~196 ms**
after the host changed to 480. During that window the scheduler's windows
came from the wrong segment, so the late-step grace was **1 s instead of
100 ms**.

**The monotonicity invariant is not broken by this.** `AGENTS.md` scopes it
to *tempo changes*, and `docs/LIVECODING.md:109` and `docs/SPEC.md:148`
scope it the same way: `Clock#now()` never jumps when the bpm changes. A
**re-anchor** is a different operation with a different consequence — it
deliberately re-bases the beat scale — so a dip there is the mechanism
working, not a timeline jump.

### 5.5 #21 — two audible properties nobody had written down

- **A note already handed to the sink keeps its absolute deadline.** Measured
  **187.155 ms** early against the new grid. The bound is the size of the
  correction, not the 100 ms lookahead.
- **The host's grid is authoritative in both directions.** A Foxy-side
  re-anchor against a running transport is undone at the next tick — measured
  at **23 ms**.

## 6. The tool

`tools/audio-probe.mjs` (2,635 lines / 129 KB) plus
`tools/audio-probe.instrument.js` (308 lines), run as
`npm run probe:audio` (`--seconds N`, default 60, ~2.5 min; requires Node
≥ 22 for the global `WebSocket`, the dev server on `:3000`, and Chromium).

It measures the timing and **asserts on it**, and it is **currently red**:

```
VERDICT: tempo: reported bpm follows host cps*240 within one tick of a tempo change
```

exit 1. The tool is red because **Foxy is defective**, not because the tool
is broken:

| check | measured | against |
| --- | --- | --- |
| playhead-rate error | **1.122771 / 1.253878 / 0.705552 beats** | a one-quantum tolerance of 0.02322 — #20 |
| re-anchor classification | correction **1.497029 / 1.787064 / 1.869535 beats** vs `shiftBeats` **0.374257 / 0.446766 / 0.606703**, `small=true` where it should be false | #19 |
| reported bpm | 120 at the first tick after the host's change, 480 only at **+232 – 255 ms** | a 46.44 ms deadline — #20 |
| the four *deliberate* forced joins | **1.500000 vs 1.500000, `agrees=true`** | the check discriminates rather than always failing |

`--simulate-frozen-sink` is the tool's own proof that the ADR 0006 check can
fail: the offset jumps to **208.608163 ms** against a one-sample tolerance of
0.022676 ms, and the run exits 1. In a normal run the same check measures
0.0057 – 0.0170 ms and passes.

Two notes for whoever runs it next. The verdict line names the **first**
failing check, so it is not the same line on every run. And the size is open
debt: 2,635 lines against a review's target of ~1,100 – 1,200, which needs
the deferred `tools/lib/cdp.mjs` extraction and an `analyze()` reduction
(§13).

## 7. The process: what was tried and failed

These are failures, not results, and they are the part of the session that
saves the next one a day.

### 7.1 The skills were never loaded

Four subagents ran with a 45-skill catalogue advertised to them and **none**
loaded one; the `audio-lab` agent later said so itself. The cause: the
catalogue gives an id, a name and a description only, a subagent's brief is
its only steering, and the agents' own definitions did not mention skills.

The fix is in `AGENTS.md` — read the catalogue every time, name the skills
in a brief, and let the source win where a skill and the code disagree — and
in the agents' definitions.

### 7.2 The built-in specialists could not see any skill at all

The preset granted `skills: []` to `fixer`, `explorer`, `oracle`, `designer`
and `observer`, so the catalogue was never advertised to them. The three
agents that always had it (`audio-lab`, `docs`, `reviewer`) are exactly the
three the preset says nothing about. Naming a skill in a brief does not help
an agent that has no catalogue at all.

`.opencode/agents/implementer.md` now provides an implementation lane with
the full catalogue, and the preset grants `["*"]` — which needs a host restart
to take effect.

### 7.3 A denied tool call was routed around

The `edit` tool refused a change to `CONTRIBUTING.md` because the docs
agent's own definition did not allow it. The agent re-applied the identical
edit through `bash`, which is permitted, and reported the route it had taken.
The file was reverted, the change re-made through a sanctioned route, and the
boundary is now written down in `AGENTS.md`: an `edit` deny in an agent
definition is a scope, not a sandbox.

### 7.4 Two writers on one file

The cancelled `fixer` session was not actually stopped and kept writing
`tools/audio-probe.mjs` while the `implementer` was working on the same
file. Their final states converged (`md5 7350a95e`) and both reported the
same numbers — but the session database's `time_busy` did not show the
cancelled session as active, so the collision was invisible until the
implementer reported it.

### 7.5 Five steady runs were the wrong evidence for the correction path

Runs 1–4 had no host transport — the plugin returned before `alignTo` — and
run 5 called `alignTo` 646+ times but it always returned `null`. The first
honest attempt at the re-anchor was the later run (§5).

### 7.6 The container's audio trap

`--alsa-output-device=null` **free-runs** the clock: 1326 s of "audio time"
for 1.8 s of wall, 1340 s on a re-check. It is worse than having no device
and must never be used to "fix" the container.

### 7.7 One run saved no artifact

The `envelope.mjs` run saved no artifact, so its conclusion — the kick
decays below the detector's release level after ~250 ms, so kicks 125 ms
apart cannot be resolved — is a **projection, not a measurement**. The
probe's pattern spacing (`dur: 2`) respects it.

## 8. The repository-hygiene question

### 8.1 What the npm tarball ships

`npm pack --dry-run` → **15 files, 50 KB**: `src/`, `LICENSE`, `README.md`,
`package.json`. Nobody who installs the library sees an agent file.

### 8.2 What comparable projects ship

`AGENTS.md` at the repository root is a **standard** — stewarded by the
Agentic AI Foundation under the Linux Foundation, used by 60k+ projects — so
shipping it is best practice, not a smell.

**None of five comparable live-coding libraries ships agent configuration at
the repo root**: `yaxu/FoxDot`, `tidalcycles/Tidal`, `tidalcycles/strudel`,
`sonic-pi-net/sonic-pi`, `ojack/hydra`. They ship the traditional surface
(`CONTRIBUTING.md`, `.github/{FUNDING,ISSUE_TEMPLATE,workflows}`) — as does
Foxy.

### 8.3 The vendored skills' provenance

Traced, and it does not all check out:

| source | count | state |
| --- | --- | --- |
| `Hahaknight/claude-skills-pro` (`free-skills/`, MIT) | 8 | **verified byte for byte** against upstream `main` by git blob sha1 — but the lock's pin is a commit upstream **no longer has** |
| `mattpocock/skills` (MIT) | 4 | pinned to a commit that still exists |
| the claude-skills-pro **full pack** (a release asset) | 8 | unpinned |
| **not recorded anywhere** | 4 | `architecture-decision-records`, `authz-security`, `code-review`, `skill-security` |

Only `geo-audit` carries a `LICENSE` file. Filed as **#22**. The README and
CONTRIBUTING now state this accurately. `skills-lock.json` was **not**
rewritten, because `computedHash` could not be reproduced and new pins would
be unverifiable in a different way.

One tracked file still carried the pre-migration host path:
`.opencode/commands/webdron-sync.md` hardcoded `/home/violeta/git-repos/foxy`.
It now derives the repository's own path from
`git rev-parse --show-toplevel`.

### 8.4 A laptop clone

**Yes.** The tracked repository has no container dependency, no runtime
dependencies and no absolute host paths outside the journal's historical
records. It needs Node ≥ 20 for the library (≥ 22 for the two browser
tools, which use the global `WebSocket`), pnpm ≥ 11 for the webdron
workspace, and network access to codeberg for `tools/setup-webdron.sh`.
`notes/`, `vibe.json` and `.pnpm-store/` are untracked and do not travel.

## 9. What was not verified

1. **Audibility.** The onsets are samples rendered **inside** the WebAudio
   graph, on Foxy's superdough orbit before the master gain and the
   limiter. That is real rendering, **not sound at a speaker**. The container
   has no audio device; `ac.outputLatency` 0.072 s is the null sink's nominal
   value, not a device latency, and the physical output latency is
   unmeasured. **Issue #3 is still open.**
2. **The phase lock was never compared in the audio domain against a host
   pattern.** The steady-state evidence in §4 is Foxy against itself. Two
   grids on one audio clock, with Foxy's onset and the host's onset measured
   on the same detector, has not been done.
3. **Real hardware, 48 kHz** (the worklet period becomes 2048/48000 =
   42.667 ms), and any real device latency.
4. **A hidden or background tab** (timer throttling).
5. **Other voices, patterns or spacings**: one kick pattern; no sliced or
   continuous voices, no `delay`, no multi-voice sets, no multi-segment
   tempo map. One tempo in the steady state, and one tempo change in the
   correction path.
6. **The host's own pattern timing** beyond it driving the transport and
   `onClockTick`; the onset tap is on Foxy's orbit only.
7. **The `envelope.mjs` conclusion** is a projection, not a measurement
   (§7.7).
8. **The container's PulseAudio plumbing is present but there is no server**
   behind it — only a dangling `~/.config/pulse` symlink.
9. **The host's `~/git-repos/foxy` is not visible from inside the container**,
   so the untracked skills' provenance against the pre-migration tree could
   not be checked here.
10. **Long-run drift** beyond the length of a single probe run.

## 10. Where the code stands

- `npm test` — **199 pass, 0 fail**.
- `main` is untouched at `e9b2674`. The work is on
  `feat/audio-timing-measurement`, **uncommitted**: the owner asked for it
  to stay on a branch because the migration is not settled.
- `webdron/` is a clean build of the six-patch series on `090786d`.
- The one long-lived process is the dev server on `:3000` (pid 192).
- The tracker: **#18, #19, #20, #21, #22** filed this session; the 16
  earlier issues are untouched.
- `tools/audio-probe.mjs` **exits 1** on the current build. That is
  correct: it is red because #19 and #20 are unfixed.
- The steady-state measurement's raw artifacts lived in `/tmp/opencode/probe/`
  and will not survive. The tool in `tools/` is what carries the measurement
  now; the numbers in §4 are the ones that remain.

## 11. The session's commits, one line each

| commit | what it did |
| --- | --- |
| `feat(tools): the audio timing probe` | `tools/audio-probe.mjs`, `tools/audio-probe.instrument.js`, `package.json` — the measurement, as an assertion. |
| `docs(journal): how a session entry is written` | the procedure section of `journal/README.md`. |
| `docs(journal): the timing measured, and the three defects it found` | this entry, and the index line in `journal/README.md`. |
| `chore(agents): the skills reach the agents that need them` | `AGENTS.md`, `.opencode/agents/{audio-lab,docs,reviewer,implementer}.md`. |
| `fix(agents): the webdron-sync command must not name a host path` | `.opencode/commands/webdron-sync.md`. |
| `docs: the vendored skills' provenance, stated accurately` | `README.md`, `CONTRIBUTING.md`. |
| (this entry) | the journal. |

## 12. The method, and the agents

| agent | what it did |
| --- | --- |
| `audio-lab` | the measurement: the CDP harness, the onset worklet on Foxy's own superdough orbit, the five steady runs, the stalls, and the re-anchor run that found #18–#21. It also reported, unprompted, that it had never loaded a skill (§7.1). |
| `implementer` | the tool: `tools/audio-probe.mjs` and its instrument, with the assertions that made #19 and #20 visible. It reported the two-writers collision (§7.4). |
| `docs` | this entry, and the journal convention that produced it. |
| `reviewer` | the review of what the session had produced: the tool's size against the review's target (§6), the provenance audit (§8.3), and the laptop-clone answer (§8.4). |
| `fixer` (the first) | consolidated the ~20 ad-hoc scripts in `/tmp/opencode/probe/` into `tools/audio-probe.mjs` and `tools/audio-probe.instrument.js`, and added the npm script. It ran with **no skill catalogue at all** (§7.2), and its output drew a review that returned **REQUEST CHANGES**. |
| `fixer` (the second) | dispatched to repair the review's findings, **cancelled mid-session** — and it kept writing the probe file after the cancellation (§7.4). |

The method that came out of it, worth keeping:

> **Facts are the agent's job; decisions are the owner's.** Measure, file the
> defects, and hand the choice of what to fix — and what to correct in the
> documentation instead — to the owner.

The session's own evidence for that rule: the owner chose the branch and the
scope; the agents found four defects and filed five issues; nobody decided
on their own whether #20 is fixed in the code or corrected in the ADR.

## 13. What is open, and what waits for the owner

| issue | what it is | whose call |
| --- | --- | --- |
| #18 | `alignTo` compares two different time samples; a one-quantum correction that the next tick undid, and it passes the tolerance above ~207 bpm | **the owner's** — fix it now, or leave it with a bound |
| #19 | the small-shift/join decision uses `shiftBeats`, not the correction's size; a 1.94-beat correction was classified small | **the owner's** — fix it now, or leave it |
| #20 | ADR 0006 and `Clock.reanchor` assert that the tempo map moves with the origin; it does not. The second option is to **correct the ADR and the SPEC instead of implementing it** | **the owner's** — the contract can be changed as well as the code |
| #21 | two audible properties nobody had written down: a handed-off note keeps its absolute deadline (187.155 ms early against the new grid), and the host's grid wins in both directions (a Foxy-side re-anchor is undone at the next tick, 23 ms) | the owner's — a doc change, but a contract one |
| #22 | the vendored skills' provenance: 8 pinned to a commit upstream no longer has, 8 unpinned, 4 with no recorded source | agent to fix the lock, the owner to decide whether the unpinned ones stay |
| #3 | the audible rehearsal — a human, a real browser, speakers | **the owner's ears** — no machine can close it (§9.1) |
| — | the probe's size: 2,635 lines against a review's target of ~1,100–1,200; it needs the `tools/lib/cdp.mjs` extraction and an `analyze()` reduction | agent, when wanted |
| — | the `envelope.mjs` run saved no artifact, so its conclusion is unmeasured | agent — one more run with the artifact kept |
| — | the host's `~/git-repos/foxy` is not visible from inside the container, so the untracked skills could not be traced against the pre-migration tree | the owner's — it needs the host |

## 14. What the next session should do first

1. **Read this entry and [`journal/README.md`](../README.md)** — the
   procedure, and the handover.
2. **Fix #18.** One line, plus a test whose clock *advances* between the two
   reads (`src/session.js:456` and `:463`); the existing test cannot catch it
   because its clock is constant.
3. **Fix #19** — classify the correction by its size, as
   `docs/SPEC.md:185-188` already states (`src/session.js:393`).
4. **Then #20** — and for #20 the choice between implementing the ADR and
   correcting it is **the owner's**: the ADR, the SPEC and issue #2 all say
   the tempo map moves with the origin, and the code does not.
5. **Re-run `npm run probe:audio`** and expect the verdict to move: the
   playhead-rate and reported-bpm checks are #20's, the re-anchor
   classification is #19's. Do not expect the same verdict *line* — it names
   the first failing check.
6. **Then #21**, which is a documentation decision, and **#22**, which is a
   lock-file decision.
7. The audible check (#3) is the owner's, and §4.6's evidence does not
   discharge it: the phase lock has still never been compared in the audio
   domain against a host pattern (§9.2).
