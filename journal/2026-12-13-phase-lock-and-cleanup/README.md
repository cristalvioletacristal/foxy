# 2026-12-13 — the phase lock, and the ADR that was wrong

**Snapshot time:** 2026-12-13
**Repo:** `<home>/git-repos/foxy`

## Why this session

The previous session left the project at a decided-but-unbuilt requirement
(R13, ADR 0005) and a pile of long-lived processes. The owner asked for the
state, the leftovers, and a plan; the plan was: clean up, build the phase lock,
then rethink requirements.

## 1. What was left running

- `python3 -m http.server 4173` from 2026-12-08 (4 d 13 h), started to open
  `demo/synth-presets.html`, a file that no longer exists — the URL it was
  started for answered 404 for days.
- The webdron dev stack (`pnpm dev` → nuxt + esbuild + two nuxt-cli processes,
  ~440 MB, ports 3000/4444) from 2026-12-10.
- `webdron.bak/` (91 MB) still kept aside "pending a keep/delete decision".
- `/tmp/opencode` at 4.9 GB of packaging and portability scratch
  (`packtest{1,2,3}`, `npmtest`, `webdron-setup-test{,2}` at 736 MB each, five
  Chrome profiles, two Node tarballs).

No leaked Chromium, no orphan `node --test`, no duplicate dev servers —
the accumulation was two long-lived servers plus disk, not a process leak.
Disk had one more source worth fixing: every `npm run test:webdron` left its
Chromium `--user-data-dir` behind in `/tmp` (97 profiles, ~2 MB each). The
smoke now removes it in `finally`, and the 97 were deleted.

Cleaned: the HTTP server and its wrapper were killed, the dev stack was
restarted from a fresh build of the patch series (twice, see §4), the scratch
directories and Chrome profiles were deleted (`/tmp/opencode` → 1.7 GB at the
time, keeping the Strudel clone that `docs/REQUIREMENTS.md` cites; it is
larger again after the series rebuilds, which is the cost of checking the
series). `webdron.bak/` stays for now.

## 2. ADR 0005's mechanism was a no-op

The ADR prescribed `new Clock({bpm, time: () => ac.currentTime - origin})`.
Measured against `src/clock.js` with a host origin 900 s in the past:

```
plain  now=2 timestamp=1 origin=1000
offset now=2 timestamp=1 origin=100
```

`Clock` captures `origin = time()` in its constructor and derives
`timestamp = time() - origin`, so a constant offset cancels in the playhead and
in the sink's audio origin. The prescribed fix would have changed nothing — and
would have looked like a working phase lock in a review.

The real mechanism is an explicit origin option: `new Clock({origin})`, where
`origin` is the audio time of musical zero. It must not be later than `time()`
(musical time would start before zero) and a non-finite value throws.

## 3. What was built

- `src/clock.js`: `origin` option (default: creation time, so every existing
  call site is unchanged).
- `patches/webdron/0005`: `transportPosition()` now also returns `running`
  (`scheduler.started`), because an unstarted scheduler reports cycle 0 at
  whatever "now" is — anchoring to that would lock to the wrong instant.
- `patches/webdron/0003`: the plugin passes `origin` only when the transport is
  running (and the origin is not in the future, waiting one tick for a
  just-started transport), `foxy.transportPosition()` no longer throws before
  the session exists, and `foxy.phaseLock` reports the decision it took
  (`{locked, originAtLock, hostRunning}`) so a performer — and the smoke — can
  tell which grid they are on.
- `patches/webdron/0004`: the `foxy phase lock` example no longer says the two
  grids disagree; it demonstrates one downbeat and states the fallback.
- Docs: ADR 0005 corrected (option B, decision, consequences, follow-up),
  SPEC clock contract, RUNNING phase-lock rules and smoke caveat, LIVECODING
  contract item 14, REQUIREMENTS R13, ROADMAP, TODO, CHANGELOG.

## 4. Verification (as of the phase-lock pass — the smoke grew afterwards)

- `npm test` → **189 pass, 0 fail** (181 before; eight new).
- New tests: an origin anchors the playhead; a time-provider offset does not
  (the guard against re-adopting ADR 0005's mistake); beat continuity across a
  tempo change while anchored; invalid/future origins throw; the sink's
  deadline sits at the host origin; a new player starts on the host's next bar.
- `npm run test:webdron` → **PASS**, `schedulingVerified: true`, 0 exceptions.
  The smoke now reports `phaseLock.verified: "fallback (no running transport
  when the session was created)"`: headless Chromium registers an editor pattern
  (`$ added` lands in the console) but never starts webdron's cyclist, so the
  lock branch cannot run there. When a browser does start the transport the
  smoke asserts the bar-phase delta (< 0.1 beat) instead; the origin is not
  compared, because it is tempo-relative and the smoke has already changed the
  tempo.
- **Not verified automatically:** the audible A/B. `foxy phase lock` next to an
  editor kick should sound as one kick. That needs a real browser and ears,
  per `AGENTS.md`.
- The webdron checkout was rebuilt from the series (clone → `git am` → submodule
  init → `pnpm install --offline` → `pnpm build:core`) and `git status` is
  clean; the files a fresh build produced were diffed against the checkout
  before the swap and were identical.
- `demo/phase-lock.html` was checked headlessly over CDP (a throwaway probe,
  trusted mouse events so superdough makes an AudioContext): at offset 0 the two
  grids get the identical origin, at 120 ms they are 0.12 s apart, and the page
  logs no errors. That is the slider moving the grid — the old version offset
  `time`, which cancels, so the slider did nothing while the page drew two
  offset grids.

## 5. What the review caught

The read-only `reviewer` pass found real defects in the first cut, all fixed:

- The smoke asserted `|foxyOrigin − hostOrigin| < 0.05`, but
  `transportPosition().origin` is cycle 0 *at the current cps* and the smoke
  had already called `setcps(1)` — a browser with a running transport would
  have failed the assertion for a correct lock. The check is now phase-only
  (tempo-invariant).
- `demo/phase-lock.html` still offset the clock's `time` provider, i.e. the
  exact no-op the ADR now documents: the slider changed nothing audible while
  the page drew two offset grids. It builds each clock with an explicit
  `origin` now.
- `Number(null) === 0` in the plugin would have anchored Foxy to audio time 0
  if the host reported `origin: null`. The gate requires `typeof === "number"`.
- A transport's first tick puts cycle 0 a few milliseconds in the future, which
  the gate silently rejected — and that is exactly the case when a host line
  and a Foxy line are evaluated in one block. The plugin now waits for the next
  tick (bounded at 0.5 s) and re-reads once.
- `createSession`/`createFoxyRuntime`/`createWebdronBridge` dropped an `origin`
  option, so the documented host path could not phase-lock at all. All three
  forward it, with a test.
- Missing regression coverage: an anchored clock's `beatsToSeconds`/`nextBar`
  after a tempo change, and an anchored host-phase comparison across a tempo
  change. Both added, plus `origin: 0` and negative origins.
- Doc accuracy: R13 and the roadmap said "met/Done" while the audible A/B is
  still open — now "implemented; audible acceptance pending"; the demo is
  described as the manual A/B rather than an automated check; `origin` is
  described as tempo-relative everywhere; stale line references in
  HOST-SEAMS, the patch line counts in `patches/webdron/README.md`, the API
  reference's Clock signature and the README's "clock start" wording fixed.

A second review pass checked the fixes (and mutation-tested the new tests) and
found no blockers or majors; its remaining doc/test nits are applied too. It
did note that the host-phase test would not have caught a corrupt segment
rebuild, so the tempo change in that test now happens off the bar grid and the
absolute beat is asserted.

## 6. What is still open

- **Re-locking after a transport restart.** The lock is read once, at session
  creation. Every player's `nextBeat` is absolute, so moving the clock's origin
  under a playing session would leave players scheduled in the future (silence)
  or the past. A real re-lock needs a session-level cursor rebase, or a
  deliberate stop-and-recreate. Recorded in ADR 0005.
- The audible check of the lock (above).
- `webdron.bak/` keep/delete.
- Pushing: the owner's instruction for this session was no pushes (Codeberg
  included), so nothing was pushed.

## 7. The owner's first real session

Checked by ear in a real browser, same day:

- **The lock works when the transport is already running**, and the phase holds
  until the transport is restarted. Starting Foxy *first* still gives the
  documented fallback (no grid to lock to), so the two patterns sit at a
  constant offset. Re-locking a playing session needs the cursor rebase
  described in ADR 0005 — it is a feature with an audible snap, not a one-line
  fix, and the 30-second-case (Foxy playing long before the transport starts)
  would otherwise delay every voice by the time since the session started.
- **A small constant latency between Foxy and Strudel is audible.** The grid
  is locked (phase), so the remainder was in when each scheduler hands its
  event to superdough: the sink added `latency` (0.1 s by default) to every
  deadline, while Strudel schedules a hap at its own audio time. The sink now
  schedules at the musical time (`originAudio + seconds + delay`); scheduling
  margin is the scheduler's `lookahead`. That is a fix to hear, not to infer —
  the next audible session decides whether anything is left.
- **The `foxy phase lock` example was wrong:** webdron's editor needs
  `d1: sd(s("bd ~ ~ ~")).out()`, not `d1: s(...).out()`, which compiles but
  plays nothing. Fixed in patch 4 and the standalone demo (the older session
  already had it right, so this was a regression from the rewrite).
- **Ctrl+.** should stop Foxy, as it does in FoxDot and Strudel. Added: patch 6
  exports `onSilence` with a release function, and the plugin subscribes to
  hush the session. The smoke now presses Ctrl+. through the real editor
  keymap and asserts every Foxy voice stopped.
- **Leaked browsers.** A smoke run interrupted before its `finally` left a
  headless Chromium alive with the CDP port open — and every later run attached
  to it instead of starting its own, opening another tab that schedules audio.
  That was the "many instances, constant sound". The smoke now refuses to run
  when the CDP port is taken, spawns detached and kills the whole process group
  (including on SIGINT/SIGTERM), and still removes its profile.

## 8. The tracker, and the release

The project had a journal and a roadmap but no place to *ask for work*. GitHub
issues are now the tracker:

- the stray "." issue was deleted;
- the tracker carries the backlog: at the close of the day sixteen issues were
  open (#2–#17) — the re-lock, the audible rehearsal, synth mapping, packaging
  and the npm decision, the upstream Codeberg proposal, Flok, the host seam,
  the sample map, the tracker/journal/ADR split, and the pedagogy work (the
  example guidelines, the knob documentation, the `cue` rename, the knobs'
  form, the interactive documentation, the examples' musical content and
  `foxy-doctor`);
- eight labels describe the kind of work (`live-coding`, `audio`,
  `phase-lock`, `webdron-host`, `release`, `needs-audible-check`, `decision`,
  `tooling`).

The split is written down in `CONTRIBUTING.md`: an issue is a task, a journal
entry is a session, an ADR is a decision. The journal stays.

The release: `v0.4.0`, tagged on `main` after CI, with the changelog section
as the release note. npm stays unpublished — the trigger is a consumer, not a
date (see `docs/PUBLISHING.md`).

## 9. The grilling

The re-lock decision (issue #2) was put through a **grilling**: an interview
over a design tree, in rounds. The method, for the record:

- the tree's leaves are *decisions*; the trunk is the question being asked;
- the **frontier** is every decision whose prerequisites are settled — the
  questions that can be asked now without guessing;
- each round asks the whole frontier, numbered, each with a recommended answer
  the owner can accept with one word;
- **facts are the agent's job** (looked up here with a sub-agent, never asked
  of the owner), **decisions are the owner's**;
- the session ends when the frontier is empty — every branch visited, every
  fact looked up, nothing silently assumed.

### The facts that shaped the tree

A fact-finding pass (a sub-agent with a fresh context) established:

1. **Moving the clock's origin mid-session is unsafe in three places.** The
   scheduler's `_lastSeconds` lives in the origin-relative domain, so the
   `Math.max(now, previous)` clamp pins it to the old grid (the session goes
   silent); the clock's tempo segments are measured from the origin, so the
   beat↔seconds mapping goes wrong; and the superdough sink freezes its audio
   origin at construction, so every later deadline desyncs.
2. **The pattern's phase and its timing are separate fields.** The cursor is
   `step` (an absolute counter; the pattern index is `step % length`), the
   timing is `nextBeat` (an absolute beat). So "the voice jumps onto the grid
   but keeps its place in the pattern" and "the voice jumps and restarts" are
   one-line differences — and they sound different.
3. **A staged update also carries an absolute beat** (`pending.atBeat`), so
   any re-lock has to move it too, or a staged update lands at the wrong time.

### Round 1 — trigger, moment, layer, visibility

| Question | Decision |
| --- | --- |
| What counts as "the host grid now exists"? | **Start, restart, and tempo change.** The owner tested `setcps` and heard the mismatch, which overturned the recommendation to ignore tempo changes. |
| When does the snap happen? | **All three, live** (immediately / next bar / next step) — a policy, not a constant. |
| Where does the mechanism live? | **Foxy's core.** A host adapter that reached into the clock's segments, the scheduler's baseline and the sink's origin would break the thin-adapter rule. |
| Should the snap be visible? | **Yes**, in `status()` and the log: a silent snap is untestable. |

### Round 2 — what moves, and how big a correction

| Question | Decision |
| --- | --- |
| What moves when the host's grid moves? | **The grid and the voices together** — one coordinated rebase. Moving only the voices would leave `status().bar` describing a grid the sound is not on. |
| Is a tempo change the same kind of event as a transport start? | **No.** A small shift is corrected by a small shift (the grid and the voices move together by that fraction of a beat); a large one is a join at the next bar. The correction is proportional to the error. |
| Who chooses *when* the voices join? | **A session default plus a per-voice override**, like `quantise`. |
| Who chooses *what* the voice plays when it joins? | **Both, per voice, defaulting to preserve** — the owner: "the default should be preserving a loop that was mid-bar". |

The owner also asked whether a live choice like this already exists. It does:
`quantise` is the same shape (a sticky per-voice policy with a session-level
default), so the re-lock policies are built like that and use the same
vocabulary.

### Why the tempo change moves the host's grid

`@strudel/core/cyclist.mjs` resets `num_ticks_since_cps_change` on a cps
change, so the next tick takes a new checkpoint and the host's placement
mapping restarts from there: its grid shifts by up to a tick or two
(~40–90 ms). Foxy kept its own origin and only changed rate, so the two
grids ended up offset by exactly that much — the mismatch heard in the
browser.

### The transport-start event

The owner offered to ask webdron's developer for one. The useful shape is a
generic lifecycle hook in `@webdron/core` (`onTransportStart`/`onTransportStop`
or one `onTransportChange`), with no mention of Foxy, like the silence hook in
patch 6. It is not needed to start: polling `transportPosition()` already
detects start, stop, restart and a tempo change, and the plugin polls
already. The build goes on polling; the event would be a one-line upgrade and
another upstreamable patch (issue #6).

### Round 3 — the last decisions

| Question | Decision |
| --- | --- |
| Should a small shift ignore the moment policy? | **Configurable, defaulting to exempt.** The owner wants to hear it before fixing the default, so the knob is live (`small`: "shift" \| "join"). |
| What does the core API look like? | **(b)** — a mechanical operation plus sticky policies: `session.reanchor(origin, options)`, `session.setRelock(name, policy)`, `voice.setRelock(policy)`, with a session default. |
| What happens to the voices that are not simply playing? | **(a)** — they all move with the grid: a staged update is re-timed, a stopped voice keeps its definition and re-times when it next starts, a voice that never played is untouched. |

### What was built

- `Clock#reanchor(origin)` moves the grid and reports how far it moved
  (seconds) and how much the playhead's beat number changed. The tempo map is
  relative to the origin, so moving it moves every beat's audio time with it —
  the players keep their beat numbers and follow. That is the whole of the
  small correction.
- `Scheduler#rebase(deltaSeconds)` moves the scheduler's baseline into the new
  domain; without it the "never rewind" clamp pins the scheduler to the old
  grid and the session goes silent.
- The superdough sink reads the clock's origin **live** (the offset between
  the sink's audio time and the clock's is measured once), so deadlines follow
  a moved grid instead of being frozen at construction.
- `session.reanchor(origin, options)` does all of it for a session: the grid,
  the scheduler, and the voices. A correction smaller than a beat is a
  *shift*; a bigger one makes the voices *join* the new bar grid — the policy
  decides when (`when`) and whether the pattern keeps its place (`phase`).
- `player.rebase({target, restart})` moves a voice (and its staged update) onto
  the new grid; `player.setRelock(policy)` is the sticky per-voice policy,
  `session.setRelock(name, policy)` the session's spelling of it.
- The webdron plugin watches the host's grid on every tick and asks the session
  to follow, logging one line when it does.
- Everything is reported: `status().relock` and the `relock` event.

### Still open

The `small` default, which the owner will settle by ear. And the upstream
transport lifecycle event, which is an optimisation rather than a dependency:
polling already detects every trigger.

### The bug the owner found: the re-lock copied the host's origin

The first implementation of the re-lock made the plugin adopt the host's
origin when the host's grid moved. That is wrong, and by a lot.

A host that has changed tempo has a **piecewise** map: it re-anchors its own
checkpoint, so its *origin* jumps by the whole elapsed time, while its *grid*
moves by one tick. Measured on the real arithmetic (a cps change after 200 s,
the checkpoint one 43 ms tick later):

| | value |
| --- | --- |
| the host's origin after the change | 100.043 s |
| the host's grid, which actually moved | 43 ms |
| Foxy's phase error | 0.172 beats (43 ms) |
| Foxy's beat if the origin had been copied | **200 beats (100 s) off** |

That is what the owner heard: the grids were nowhere near each other, and when
the tempo doubled it looked like the Foxy bar had become a multiple of the
editor's cycle.

The fix: **measure the difference and correct by that.**
`session.alignTo({origin, rate, at})` compares Foxy's beat with the reference
grid's beat position and corrects the difference; the reference is described
the way a host describes its own (the audio time of its beat zero and its rate
in beats per second). The test "corrects a tempo change by the phase error, not
by adopting the host origin" pins both numbers: the correction is 43 ms, and
Foxy's origin becomes 43 ms — not 100 s.

### The second bug: the phase error was not a phase error

The first correction was right in principle and wrong in two details, and the
owner heard both.

- **It measured the whole beat difference, not the phase.** The two grids
  agree when their difference is a whole number of bars — a numbering offset
  (Foxy's session and the host's transport started at different moments) is
  not a phase error. The smoke measured a difference of 36 beats and "corrected"
  it by nine seconds, which moved Foxy's playhead across its own tempo change
  and silently changed the rate it ran at (120 bpm against the host's 240).
  The correction is now the smallest one that aligns the bars.
- **The map did not move with the origin.** The tempo history is a model of
  the host's tempo, and the host moves its own history when it re-anchors.

After both: the smoke asserts the lock for the first time — it starts the
host's transport (a webdron pattern, `d1: sd(s("bd ~ ~ ~")).out()`, evaluated
through the editor), checks that Foxy locked, that the re-lock was reported,
and that the two grids are within a tenth of a beat — then changes the tempo
and checks it again. Both read `deltaBeats: 0`.

### How to hear it

In webdron, with the transport running:

1. Evaluate a Foxy voice and an editor pattern
   (`d1: sd(s("bd ~ ~ ~")).out()`).
2. `setcps(1)` — the host re-anchors its checkpoint, and Foxy follows it.
   The console prints one line per re-lock; `foxy.status().relock` carries the
   last one.
3. `foxy.setRelock("p1", {small: "join"})` — the next small correction makes
   the voice jump to the next downbeat instead of moving with the grid. Set it
   back to `{small: "shift"}` to hear the other one.

Whether a small correction should shift or join is the owner's call, and the
knob is live so both can be heard.

## 10. Writing examples: read first, then run

The owner asked for an example that makes the difference between "shift" and
"join" audible, and said the thing that matters about examples: they are read
*and* run, by a human, line by line.

The new example (`foxy relock`, in the editor's examples) follows that shape:

- the header says what the example is for, how to run it (one block at a time,
  Ctrl+Enter) and **what to listen for**;
- each step is a numbered comment above the line to evaluate, in the order it
  is meant to be run;
- the steps are built so the difference is audible: the editor's kick is on the
  downbeat, Foxy's voice is started in the middle of a bar on purpose (so it
  flames), a tempo change with the default "shift" policy leaves the flam
  there, and the same change with "join" puts the voice on the downbeat and
  the flam is gone.

Writing the example found a bug: `foxy.setRelock("p1", ...)` was a syntax
error in the editor, because webdron's compiler lowers double-quoted strings
into mini-notation and `foxy.setRelock` was not registered as a plain-string
call. The plugin now registers it (and `foxy.setQuantise`).

And the example is *executed* by the smoke — an example that does not run is
worse than no example. The smoke loads the chip, evaluates it through the real
editor path, and checks that the transport started, that the policy was set
and that the voice is playing.

The principles for writing examples (a short guide: the header says what to
listen for, the steps are numbered, each line is the line to evaluate, and the
example is executed by the smoke) are worth writing down properly later.

The example ends with a cluster of tempo changes to run one at a time, because
"feel the difference" needs a fast A/B: flip the policy with
`foxy.setRelock("p1", {small: "shift"})`, change the tempo, then flip it to
"join" and change the tempo again.

The owner also asked for the policy to be settable in the player declaration,
like `dur` or `room`. It is: `p1.play("x...", {dur: 1/4, relock: {small:
"join"}})` — a policy like `quantise`, sticky, and never passed to the sink.

## 11. The knobs, the examples, and what the examples found

The owner asked for the knobs to be uniform and for the examples to live in
the repository rather than inside a patch.

**The knobs.** There are three, and they are all *policies* — things that
decide when something is heard, not sounds:

| Option | What it is |
| --- | --- |
| `quantise` | where *this* update is heard (one call only) |
| `update-quantise` | the sticky policy: where later updates are heard |
| `relock-when` / `relock-phase` / `relock-small` | the voice's re-lock policy |

They are flat and dashed in the voice declaration, like `dur` and `room`:
`p1.play("x...", {dur: 1/4, "relock-small": "join"})`. The dashed keys need
quotes in the source, which is the one wart.

The confusion the owner hit is now the rule: `quantise` is the *per-call*
boundary and `update-quantise` is the sticky one. The relock policy has no
per-call form, because a re-lock policy is only meaningful for the future.

**The examples** now live in `examples/`, one plain text file each, and the
patch series carries the same files. `tools/check-examples.mjs` compares them
and a test runs it, so the two cannot drift.

**What the examples found.** Running them (the smoke now loads every example
from its chip, evaluates it through the real editor path and checks that no
new error appears) found two broken lines that had been in the examples all
along:

- `foxy.setQuantise("p1", "bar")` — the global `foxy` facade had no
  `setQuantise` (only the per-voice facades did). The plugin has it now.
- `let cutoff = ...` in the time-variable example — "cutoff" is a built-in
  name in webdron, and the editor refuses it. It is `cutoffHz` now.

An example that does not run is worse than no example, and the only way to
know is to run it.
