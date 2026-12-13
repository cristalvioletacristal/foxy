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
directories and Chrome profiles were deleted (`/tmp/opencode` → 1.7 GB, keeping
the Strudel clone that `docs/REQUIREMENTS.md` cites). `webdron.bak/` stays for
now.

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

## 4. Verification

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
- seven issues carry the backlog (re-lock on transport start, the audible
  rehearsal, synth mapping, packaging and the npm decision, the upstream
  Codeberg proposal, Flok, and the tracker/journal/ADR split itself);
- seven labels describe the kind of work (`live-coding`, `audio`,
  `phase-lock`, `webdron-host`, `release`, `needs-audible-check`, `decision`).

The split is written down in `CONTRIBUTING.md`: an issue is a task, a journal
entry is a session, an ADR is a decision. The journal stays.

The release: `v0.4.0`, tagged on `main` after CI, with the changelog section
as the release note. npm stays unpublished — the trigger is a consumer, not a
date (see `docs/PUBLISHING.md`).
