# 2026-12-14 — the phase lock, built and checked

**Snapshot time:** 2026-12-14 (the session that began on the 13th; this is the
*build* side of it)
**Repo:** `<home>/git-repos/foxy`
**Continues:** [`2026-12-13-phase-lock-and-cleanup/`](../2026-12-13-phase-lock-and-cleanup/)
**Paired with:** [`2026-12-14-pedagogy-knobs-and-examples/`](../2026-12-14-pedagogy-knobs-and-examples/)
— that entry records the owner's *pedagogy* remarks and the decisions taken from
them; this one records what was built, what was broken, how it was found, and
where the code stands.

Read both. This entry is the implementation record; that one is the brief.

---

## 1. The session in one paragraph

The session started with "check the current state and lay the plans" and a
complaint about processes left open. It ended with the host phase lock working
and *proven by the smoke test*, a uniform family of policy knobs, the editor
examples living in the repository and executed by the smoke, a GitHub tracker,
a released `v0.4.0`, and a grilling method for the decisions that remain. The
owner's ears found two bugs in the re-lock that no test would have found; both
are fixed and both are now pinned.

## 2. The state it started from

- `main` was **33 commits ahead of `origin/main`**, unpushed since 2026-12-09.
  Nothing had run in CI over them.
- The tree was clean, one worktree, no stashes, `v0.3.0` tagged and pushed.
- The webdron checkout was a local build of `patches/webdron/` (a patch series
  over a pinned upstream commit), gitignored, **476 MB** with its
  `node_modules`.
- Two long-lived processes and 4.9 GB of scratch in `/tmp/opencode`.
- The phase lock existed only as ADR 0005: the *idea* of anchoring Foxy's bar
  grid to the host's cycle grid, with a mechanism that turned out to be a no-op.

## 3. The leftovers, and what was really going on

**What was running.** A `python3 -m http.server 4173` from 2026-12-08 (four
days old, serving a file that had been deleted), and the webdron dev stack from
2026-12-10.

**The constant sound.** A headless Chromium had been alive for **11 hours**,
holding CDP port 9334 and an audio service. The reason it survived: a smoke run
was interrupted before its cleanup, and every later run *attached to that stale
browser* instead of starting its own — opening another tab, each scheduling
audio. That is the "many instances making sound" the owner heard, and it was
muted on their side before it was found here.

**The fixes** (all in `tools/webdron-smoke.mjs`):

- refuse to run when the CDP port is taken, and say how to clear it;
- spawn Chromium **detached** and kill the whole process group on exit and on
  SIGINT/SIGTERM/SIGHUP;
- remove the profile afterwards (97 had accumulated, ~2 MB each);
- capture every console line, so a failure can show what the page said.

**The scratch.** `packtest{1,2,3}`, `npmtest`, `webdron-setup-test{,2}`,
five Chrome profiles and two Node tarballs: 4.9 GB → 1.8 GB. The Strudel clone
was kept, because `docs/REQUIREMENTS.md` cites it as the comparison source.

**A later, quieter version of the same problem.** The smoke plays the
examples, and a headless browser renders to the system audio device like any
other — so every run was audible in the room. It is now muted by default
(`--mute-audio`), with `FOXY_SMOKE_SOUND=1` to hear it. Muting the *output*
does not stop the audio *clock*, which is what the smoke measures: the run
still reports `schedulingVerified: true` and still checks the phase lock.

**Today, only one long-lived process remains**: the webdron dev server on
`:3000`, serving the current build. The smoke cleans up after itself.

## 4. The phase lock, and the three layers under it

The idea: Foxy's bar grid should be the host's cycle grid, so a Foxy voice and
an editor pattern land on one downbeat instead of a permanent flam.

### 4.1 The clock's origin *is* the grid

`new Clock({origin})` sets the audio time of musical zero. The tempo map is
relative to the origin, so moving the origin moves every beat's audio time with
it — and the players, who hold absolute beat numbers, follow for free.

**This is why the ADR's first mechanism was wrong.** ADR 0005 said to offset the
clock's *time provider* (`time: () => ac.currentTime - origin`). That cancels:
`timestamp` is `time() - origin`, so a constant offset on the provider
disappears. Measured:

```
plain  now=2 timestamp=1 origin=1000
offset now=2 timestamp=1 origin=100
```

ADR 0005 now records the correction, and a test pins it.

### 4.2 Three things had to move together

Moving the origin under a running session breaks three places at once:

| what | why | the fix |
| --- | --- | --- |
| `Scheduler._lastSeconds` | it lives in the origin-relative domain, so the "never rewind" clamp pins the scheduler to the old grid and the session goes **silent** | `Scheduler#rebase(deltaSeconds)` moves the baseline |
| `Clock._segments` | the tempo map is measured from the origin, so the beat↔seconds mapping goes wrong | the map moves with the origin; the playhead's beat number shifts by the same amount, so it stays in the same segment and keeps its rate |
| the superdough sink's audio origin | it was frozen at construction, so every later deadline desyncs | the sink reads the clock's origin **live** (the offset between the sink's audio time and the clock's is measured once) |

### 4.3 The voices

A voice can **shift** (keep its beat number: its audio time moves with the
grid) or **join** (its next step is placed on the new bar grid, keeping or
restarting its place in the pattern). A staged update carries an absolute beat
too, so it moves with the voice.

### 4.4 The policies

A sticky per-voice policy, three fields:

| field | values | what it decides |
| --- | --- | --- |
| `when` | "now" \| "bar" \| "step" | when the voice joins a new grid |
| `phase` | "preserve" \| "restart" | whether it keeps its place in the pattern |
| `small` | "shift" \| "join" | what a sub-bar correction does |

## 5. The two bugs the owner's ears found

(The numbers are measured from `test/livecoding.test.js`; the chronological
version is in the 13th entry, §11.)

The first implementation of the re-lock **copied the host's origin**. That is
wrong by two orders of magnitude, because a host that has changed tempo has a
*piecewise* map: its origin jumps by the whole elapsed time, while its *grid*
moves by one tick. Measured on the real arithmetic (a cps change after 200 s,
the checkpoint one 43 ms tick later):

| | value |
| --- | --- |
| the host's origin after the change | 100.043 s |
| the host's grid, which actually moved | 43 ms |
| Foxy's phase error | 0.172 beats (43 ms) |
| Foxy's beat if the origin had been copied | **200 beats (100 s) off** |

The second bug: the correction measured the **whole** beat difference instead
of the phase. The two grids agree when their difference is a whole number of
bars, so a numbering offset (the session and the transport started at
different moments) is not a phase error. Correcting it moved the grid by
**nine seconds**, which carried Foxy's playhead across its own tempo change and
silently changed the rate it ran at (120 bpm against the host's 240) — which is
exactly what the owner heard as "the Foxy bar is a multiple of the Strudel
cycle".

The correction is now **the smallest one that aligns the bars**, and the whole
tempo map moves with the origin.

## 6. The evidence: the smoke can finally see a transport

The reason the smoke never checked the lock was that **the host transport never
started headlessly**. Two reasons, both fixed:

1. The pattern had to be in webdron's dialect: `d1: sd(s("bd ~ ~ ~")).out()`.
   With `d1: s("bd ~ ~ ~").out()` the pattern never registers — which is also
   why the owner's own example was silent.
2. The transport has to be *evaluated* (the chip + Ctrl+Shift+Enter), not just
   set up.

The smoke now:

- starts the transport through the real editor path;
- asserts that Foxy locked (`foxy.phaseLock.locked`), that the re-lock was
  reported (`status().relock`), and that the two grids are within a tenth of a
  beat — then changes the tempo and asserts it again. **Both read
  `deltaBeats: 0`.**
- runs **every** example from its chip, through the real editor path, and fails
  if one leaves a new error or prints one.

## 7. The knobs

One family, all *policies* (when something is heard, not sounds), flat in the
voice declaration like `dur` and `room`:

| option | meaning |
| --- | --- |
| `quantise` | where **this** update is heard (one call only) |
| `update-quantise` | the sticky policy for later updates |
| `relock-when` / `relock-phase` / `relock-small` | the voice's re-lock policy |

The owner's confusion was the point: the quantise example showed "step" and
"bar" as if they were recognised in a voice declaration. They were — but as the
*per-call* boundary, not as the policy. Now the two have separate names.

The dashed keys need quotes in the source (`{"relock-small": "join"}`), which
is the one wart; issue **#14** is the decision about the form.

## 8. The examples

They live in **`examples/`** in the repository (ten plain text files), and the
webdron patch series carries the same files. `tools/check-examples.mjs`
compares them and a test runs it, so they cannot drift.

The shape they now have: a header that says what the example is for, how to
run it (one block at a time, Ctrl+Enter) and **what to listen for**; then
numbered steps, each a comment above the line to evaluate; then a closing note.

**Running them found two broken lines that had been there all along**:

- `foxy.setQuantise("p1", "bar")` — the global `foxy` facade had no
  `setQuantise` (only the per-voice facades did). It does now.
- `let cutoff = ...` in the time-variable example — "cutoff" is a built-in name
  in webdron and the editor refuses it. It is `cutoffHz` now.

An example that does not run is worse than no example, and the only way to know
is to run it.

## 9. The tracker, the release, the decisions

- **The lanes** (issue #8): an issue is a *task*, a journal entry is a
  *session*, an ADR is a *decision*. `TODO.md` became a pointer; the roadmap
  links to the issues.
- **`v0.4.0`** is tagged and released on GitHub; the npm package stays
  unpublished (the trigger is a consumer, not a date — issue #5).
- **ADRs 0005 and 0006** record the phase lock and the re-lock, including the
  two corrections above.
- The **grilling** method (rounds over a design tree, facts gathered by
  sub-agents, decisions put to the owner) is recorded in
  [`2026-12-13-phase-lock-and-cleanup/`](../2026-12-13-phase-lock-and-cleanup/)
  §9 — the next session should run one for issues #11 and #14.

## 10. Where the code stands

- **199 tests pass**, the smoke passes, `main` is pushed and clean (the tree
  was verified clean at the close, after the review passes).
- **`v0.4.0` = `5870356`** (the phase lock, Ctrl+., the sink's latency, the
  tracker and the release). The **re-lock, the uniform knobs, the examples in
  `examples/` and the muted smoke are on `main` only** — unreleased, and the
  `small` default still wants an ear.
- The webdron checkout is a clean build of the series; the series still applies
  to the pinned base and reproduces the checkout byte-for-byte.
- The only long-lived process is the dev server on `:3000`.

## 11. The session's commits, one line each

The 13th and the 14th. `main` is clean and pushed; `v0.4.0` is the last tag.

| commit | what it did |
| --- | --- |
| `f6967b1` | **Ctrl+. stops Foxy.** New core patch 6 exports `onSilence` (and returns a release function); the plugin subscribes and hushes the session; the smoke presses the real key and asserts every voice stopped. The phase-lock example was rewritten at the same time. |
| `fc17faa` | the journal: what the first real session found (the phase lock worked only when the transport was already running). |
| `25b3987` | **the sink's latency term removed.** An event is now scheduled at its musical time; before, every Foxy event sat a constant `latency` (0.1 s) behind a host pattern. |
| `8174373` | **the lock aligns to where the transport *plays*.** `transportPosition().origin` returned the transport's cycle *grid*; it now returns its *placement* (the instant its events sound), which is 50 ms earlier. |
| `5870356` | the tracker (GitHub issues), the lanes in CONTRIBUTING, the `v0.4.0` release, and the journal. |
| `c8b0af1` | the grilling recorded; `TODO.md` retired to a pointer (a task list is what the tracker is for). |
| `3d11795` | the roadmap's milestones link to the issues that carry them. |
| `c942a74` | **the re-lock** (ADR 0006): `Clock#reanchor`, `Scheduler#rebase`, the sink's live origin, `Player#rebase`, and the session's shift-or-join. |
| `1f42a99` | the smoke asserts the re-lock's surface (`foxy.phaseLock`, `status().relock`, the policy setters). |
| `de7eed0` | **the correction is measured, not copied** from the host's origin — the bug that put Foxy 200 beats (100 s) away. |
| `9489aab` | **the phase error within a bar**, and the map moves with the origin — the bug that corrected by nine seconds and changed Foxy's rate. |
| `1c87d75` | the `foxy relock` example (the A/B cluster), and the smoke running it — which found the broken `foxy.setQuantise` line. |
| `ea8a91f` | the re-lock policy as an option of the voice, and the faster A/B in the example. |
| `e1ebecd` | the uniform policy options; the examples in `examples/` with the check that keeps them in sync with the patch; the new quantise example; the timevar example's `cutoff` fixed. |
| `6ce1de6` | the smoke is muted by default. |
| `4a8274c` | `FOXY_SMOKE_SOUND=1` to hear it. |
| `87c668f` | the pedagogy entry — written in the forked session. |
| `41ac528` | this handover. |

## 12. The method, and the two sessions

**Two opencode sessions** did this work, and both are in the journal:

- **the build session** (the thread this entry summarises): the cleanup, the
  phase lock, the two bugs, the knobs, the examples, the tracker, the release —
  recorded chronologically in
  [`2026-12-13-phase-lock-and-cleanup/`](../2026-12-13-phase-lock-and-cleanup/).
- **the forked session**: the owner's pedagogy remarks, the decisions taken from
  them, and the tasks — recorded in
  [`2026-12-14-pedagogy-knobs-and-examples/`](../2026-12-14-pedagogy-knobs-and-examples/).
  It added issues #12–#17 and folded the owner's five answers into #11.

**The agents that were used**, and what each was for:

| agent | what it did |
| --- | --- |
| `explorer` | the fact pass for the grilling: exactly what a re-anchor would have to move in the clock, the scheduler, the sink and the player, with file:line facts — so the questions could be about decisions and never about facts. |
| `reviewer` | two passes over the whole change. The first found the three places a moved origin breaks, the missing `origin` guard, and that the *whole* beat difference is the wrong error to measure. The second checked the fixes and the map's consistency. |
| `docs` | the audit of whether the documentation covers the session's commits, and whether the two journal entries contradict each other. |

**The method that came out of it** — worth keeping, because the next decisions
want it too:

> **Facts are the agent's job; decisions are the owner's.** The grilling asks
> the whole frontier of a decision tree in one round, numbered, each with a
> recommended answer the owner can accept with one word. Each answer reshapes
> the tree and opens the next round. Nothing is coded until the frontier is
> empty and the owner has confirmed a shared understanding.

The session's own evidence for that rule: the fact pass found the three places
a moved origin breaks *before* the first question was asked ✓, and the owner's
ears found the two re-lock bugs that every test had missed ✓ — because only a
human was listening ✓.

## 13. What is open, and what waits for the owner

| issue | what it is | whose call |
| --- | --- | --- |
| #2 | the re-lock, transport-start path | mostly done; the `small` default still wants an ear |
| #3 | the audible rehearsal (human, real browser) | the owner's ears |
| #11 | the example guidelines | the owner's answers are in the paired entry |
| #12 | document every knob option and show all of them | agent + owner |
| #13 | rename `update-quantise` to **`cue`**, bar-relative like `dur` | owner; it changes what a play option means, so it wants a SPEC line, not a quiet rename |
| #14 | the knobs' form: typable without quotes, readable on a screen | owner, before code |
| #15 | an interactive web documentation | new |
| #16 | the examples' musical content (Pernambuco, maracatu, frevo, carimbó, côco de roda) | owner |
| #17 | `foxy-doctor`: a command that reports stray servers, browsers and profiles | agent, when wanted |

## 14. What the next session should do first

1. Read **both** entries from 2026-12-14 and the owner's remarks in them.
2. Open the dev server (`cd webdron && pnpm dev`) and try the two phase
   examples by ear; the lock is proven by the smoke, but the *feel* of shift
   against join is a human judgement (#2).
3. Take #13 and #14 to the owner before writing code: the rename changes what a
   play option means, and the form is a design decision (six forms are compared
   in the issue).
4. Then #11/#12: the guidelines, and the knob documentation, in the shape the
   owner described in the paired entry.
5. Nothing else in the repository needs a decision — the phase lock, the knobs,
   the examples' plumbing, the tracker and the release are settled.
