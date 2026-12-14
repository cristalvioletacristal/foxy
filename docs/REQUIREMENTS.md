# Foxy requirements

This is the yardstick for the project: the requirements a refactor must keep
satisfying, each with its evidence and its honest status. It is a review
document, not a contract change. The contracts themselves stay in
[SPEC.md](SPEC.md), [LIVECODING.md](LIVECODING.md) and the [ADRs](adr/).

Status vocabulary:

| Status | Meaning |
| --- | --- |
| **met** | Implemented and proven by a test or a recorded check. |
| **partially met** | The core exists, but a named part is missing or unverified. |
| **not met** | The current behaviour does not satisfy the statement. |
| **open decision** | The requirement is understood, but the project has not chosen an approach. |

The FoxDot checkout under `FoxDot/` is a read-only reference. The Strudel clone
used for comparisons is at `/tmp/opencode/strudel`. `webdron/` is a gitignored
local build; `patches/webdron/` is authoritative for the host side
([HOST-SEAMS.md](HOST-SEAMS.md#checkout-vs-patch-series)).

---

## R1 — FoxDot syntax and live-coding feel

**Statement.** A performer can write FoxDot-style lines (`p1.play("x.o-x.o-")`,
`p1.play("saw", [0, 3, 7])`, pattern methods, `TimeVar`s) and hear the change
without restarting the music.

**Why.** This is the product. Foxy exists to keep FoxDot's vocabulary and live
workflow on a JavaScript/WebAudio stack instead of embedding Python or
SuperCollider ([SPEC.md](SPEC.md#goal)).

**Source of truth.** The FoxDot checkout, `FoxDot/` (read-only); its semantics
are recorded in [FOXDOT-PARITY.md](FOXDOT-PARITY.md).

**Status.** met for the syntax. The *feel* is a human judgement and is only
partly covered by automation: a headless browser cannot prove that it sounds or
feels right.

**Verified by.** `npm test` for the syntax and pattern parity; human listening in
a real browser for the feel (v0.3 was confirmed by ear, see R7).

---

## R2 — Musical time is beats, and default durations match FoxDot

**Statement.** Foxy's musical unit is the beat. `dur` is in beats, default
`0.5` for the `play` sample player and `1` otherwise, and one beat is converted
to seconds only at the audio boundary. A cycle is a derived notion, not a unit.

**Why.** Measured in FoxDot: `dur` advances the player's beat position with no
unit conversion (`FoxDot/FoxDot/lib/Players.py:680,696,698`), beats become
seconds only at send time (`FoxDot/FoxDot/lib/TempoClock.py:394-397`), and the
default `dur` is `0.5` for the sample player and `1` otherwise
(`Players.py:607`). This FoxDot revision has no `cps` at all (`grep -rn cps
FoxDot/` finds none). The conversion factor between FoxDot and Foxy is **1.0**.
At the default `dur`, Foxy's canonical 8-character play string is 8 × 0.5 = 4
beats, exactly one 4/4 bar.

**Clarification on record.** The owner's earlier phrasing "beat-based vs
cycle-based player" was clarified to mean the *update boundary* — when an
overwrite is heard — not the time unit and not pattern stretching. Strudel's
cycle-based model was considered and rejected for the default; see
[open decision 3](#3-cycle-stretched-musical-time).

**Source of truth.** `FoxDot/FoxDot/lib/Players.py:607,680,696,698`,
`FoxDot/FoxDot/lib/TempoClock.py:394-397`; Foxy's
[FOXDOT-PARITY.md](FOXDOT-PARITY.md#musical-time) and
`src/player.js:57-59` (`asDefaultDuration`).

**Status.** met.

**Verified by.** Reading `src/player.js:57-59` against the FoxDot lines above;
`npm test` (`test/player.test.js:46`, "advances by the resolved duration"). No
dedicated test asserts the default value itself, so this rests on code
inspection plus the parity notes.

---

## R3 — The update boundary is a per-player choice

**Statement.** A stopped player starts on a musical boundary; an overwrite of a
playing player is heard at the next step by default, and a performer can ask
for an aligned swap instead. The aligned choice is a sticky per-player setting,
not only a per-call option.

**Why.** Measured in FoxDot: a **stopped** player starts at the next bar
(`event_index` 4.0 with a 4-beat bar), while a **playing** player that is
overwritten is not re-quantised. After an overwrite at beat 2.0 the new pattern
was heard at beat 2.5, not at the bar end 4.0. The guard is
`if self.isplaying is False` (`FoxDot/FoxDot/lib/Players.py:874-905`). Foxy
matches both: a stopped player starts at the next bar, an overwrite is heard at
the next step (`updateQuantise = "step"`, `src/session.js:81`), and
`{quantise: "bar"}` is an extra aligned option FoxDot does not have.

**Current behaviour.** `quantise` is resolved per call from
`options.quantise`, then the player's `updateQuantise`/`defaultQuantise`, then a
session default (`src/player.js:142-147`). A sticky per-player policy is
available: `player.setQuantise(policy)`, `session.setQuantise(name, policy)` and
`voice.setQuantise(policy)` set it once for a voice, and it applies to every
later re-evaluation of that voice until it is changed. A per-call `quantise`
still wins for that call alone.

**Source of truth.** `FoxDot/FoxDot/lib/Players.py:874-905`;
[LIVECODING.md](LIVECODING.md#evaluation-semantics);
[ADR 0003](adr/0003-phase-continuous-reevaluation.md).

**Status.** met.

**Verified by.** `npm test` (`test/livecoding.test.js`: new player at next bar,
`quantise:false`, staged bar-quantised update, `quantise` passthrough, and the
sticky per-player policy: a bar-quantised swap waits for the bar and restarts
the pattern from its top, the policy survives later calls, and an invalid
policy throws).

---

## R4 — Pattern phase is continuous across a re-evaluation

**Statement.** Re-evaluating a playing player keeps its timing cursor and its
pattern cursor. The new pattern is indexed `step % newLength`, as FoxDot does.
Only an explicitly aligned update restarts the cursor at 0.

**Why.** FoxDot's cursor is an absolute step counter, `event_n`
(`FoxDot/FoxDot/lib/Players.py:702`), and the re-count block is guarded by
`if self.isplaying is False` (`Players.py:874-905`), so a playing player is
never re-counted. Measured on the owner's line `p1.play("x.", {dur: 1/4})`
re-evaluated repeatedly: with the old cursor reset, 10 of 20 hits landed off the
0.5-beat grid; with the current behaviour, 17 of 17 land on it
([ADR 0003](adr/0003-phase-continuous-reevaluation.md#context)).

**Source of truth.** `FoxDot/FoxDot/lib/Players.py:702,874-905`;
[ADR 0003](adr/0003-phase-continuous-reevaluation.md).

**Status.** met.

**Verified by.** `npm test` (`test/livecoding.test.js:85` "keeps timing phase
and the pattern cursor on update", `:101` "indexes a re-evaluated pattern by the
absolute step", `:141` aligned swap restarts).

---

## R5 — Play characters follow FoxDot's own table

**Statement.** A play character means what FoxDot says it means, mapped onto
sample banks the host actually has. A character with no faithful target is
silent, as it is in FoxDot, rather than mapped to an unrelated sound.

**Why.** FoxDot resolves a play character to a sample folder
(`FoxDot/FoxDot/lib/Buffers.py:31-124`): letters map to `<letter>/lower|upper`
(52 combinations, with meanings in `DESCRIPTIONS`, `Buffers.py:54-91`) and
punctuation maps to `_/<longname>`. Whitespace, `.` and any unmapped character
are silence (`Buffers.py:239-249`). Key meanings: `x` bass drum, `o` snare
drum, `-` closed hi-hat, `=` open hi-hat, `*` and `H` clap, `#` crash, `~` ride,
`s` shaker, `S` tambourine, `t` rimshot, `T` cowbell, `h` finger snaps, `d`
woodblock, `+` clicks.

The host's sample banks are `tidalcycles/uzu-drumkit` (`bd brk cb cp cr hh ht
lt misc mt oh rd rim sd sh tb`) plus `ndr0n/nsamples` and `quendera/qsamples`;
Dirt-Samples is commented out (`webdron/packages/core/loader.mjs:119-122`).

**Current behaviour.** `DEFAULT_PLAY_SAMPLE_MAP` (`src/sinks/superdough.js`) is
derived from FoxDot's table and mapped onto the banks the host loads:
`x`/`X` → `bd`, `o`/`O` → `sd`, `-` → `hh`, `=` → `oh`, `*`/`H` → `cp`,
`#` → `cr`, `~` → `rd`, `s` → `sh`, `S` → `tb`, `t` → `rim`, `T`/`e` → `cb`,
`D` → `sd`, and the remaining kicks, snares, toms and shakers. Characters with
no faithful target (`h` finger snaps, `d` woodblock, `r` metal, `+` clicks,
`^` "Donk", and the rest of the alphabet) are left out. An unmapped character
is silence, as in FoxDot, instead of being passed to superdough as an unloaded
sample name; a host that wants the character used as a raw sample name asks for
it with `unknownSample: "name"`.

**Source of truth.** `FoxDot/FoxDot/lib/Buffers.py:31-124,239-249`;
`webdron/packages/core/loader.mjs:119-122`; `src/sinks/superdough.js`.

**Status.** met.

**Verified by.** `npm test` (`test/superdough-sink.test.js`: every mapped
character resolves to its FoxDot meaning, an unmapped character produces no
sound at the sink, `sampleMap` overrides, `unknownSample: "name"` passes the
character through).

---

## R6 — Seamless host integration, with the patch series as source of truth

**Statement.** Foxy runs inside webdron without silent failures: it routes its
superdough orbit into webdron's master output and registers its plain-string
calls before user code compiles. What is tested is what is shipped.

**Why.** Two seams break Foxy silently if ignored ([HOST-SEAMS.md](HOST-SEAMS.md)):
webdron disables superdough's direct destination path, so a producer must
reserve an orbit with `nextOrbitNumber()` and connect it
(`patches/webdron/0001-*:44-45`, `patches/webdron/0003-*:172-173`); and
webdron's compiler lowers every double-quoted string to mini-notation unless a
call is declared with `registerPlainStringCall()`
(`patches/webdron/0002-*:41-44`, registration in `0003-*:95-102`).

**Current behaviour.** The plugin drives Foxy's scheduler from webdron's
audio-thread clock (`onClockTick`) and follows `onTempoChange` instead of
polling `cps` every 250 ms; the poll remains only as a fallback (ADR 0004).
`webdron/` is a local build of `patches/webdron/`, and it is now rebuilt from
the series with `tools/setup-webdron.sh`, so the smoke test runs against the
series itself rather than against a copy patched into the checkout. The
rebuild found that the series had been missing the `@foxy` alias the plugin
imports; that is fixed in the website patch
([HOST-SEAMS.md](HOST-SEAMS.md#checkout-vs-patch-series)).

**Source of truth.** `patches/webdron/` (all six patches and its `README.md`);
[HOST-SEAMS.md](HOST-SEAMS.md); [WEBDRON-INTEGRATION.md](WEBDRON-INTEGRATION.md).

**Status.** partially met.

**Verified by.** `npm run test:webdron` against a checkout built from
`patches/webdron/` (wiring, routing, compiler path, the teaching example
chips and the editor's globals in headless Chromium; `schedulingVerified: true`,
0 exceptions), and a manual audible check in a real browser (still outstanding
for v0.4).

---

## R7 — Verification must be honest

**Statement.** Claims are separated by kind: `npm test` proves the core,
`npm run test:webdron` proves wiring only, and audibility is proven by a human
listening in a real browser. A headless pass is never reported as proof of
sound.

**Why.** This is the project's own rule ([AGENTS.md](../AGENTS.md),
[CONTRIBUTING.md](../CONTRIBUTING.md#run-the-tests-first)): headless Chromium can
freeze `AudioContext.currentTime` with no audio device, so a green smoke test
can mean "scheduled" and nothing about "heard"
([HOST-SEAMS.md](HOST-SEAMS.md#what-the-smoke-test-can-and-cannot-verify)).

**Current behaviour.** v0.3 was confirmed by ear in a real browser. The v0.4
voice-facade change was verified through the real editor/compiler path and the
headless smoke, not by a new audible pass
([README.md](../README.md#how-this-was-built)). The manual audible rehearsal is
still the first open milestone ([ROADMAP.md](ROADMAP.md#next-milestones-ordered));
the roadmap's earlier "manual check passed" refers to the v0.3 release.

**Source of truth.** [AGENTS.md](../AGENTS.md); [CONTRIBUTING.md](../CONTRIBUTING.md);
[HOST-SEAMS.md](HOST-SEAMS.md); [RUNNING.md](RUNNING.md).

**Status.** partially met.

**Verified by.** `npm test`; `npm run test:webdron` (wiring only); a human
audible check (outstanding for v0.4).

---

## R8 — Nothing is left running after dispose

**Statement.** Sessions, schedulers and host adapters clear their timers and
subscriptions on `dispose()`. After dispose, no Foxy callback keeps running.

**Why.** A live set disposes and recreates sessions; a leaked interval keeps
touching a dead session and is a real resource leak. `FoxySession.dispose()`
stops the scheduler (which unsubscribes its tick source) and clears listeners
(`src/session.js`, `dispose`).

**Current behaviour.** The webdron plugin drives the scheduler from
`onClockTick` and follows `onTempoChange`; the 250 ms `cps` poll remains only
as a fallback. Its dispose wrapper unsubscribes the tick source, removes the
tempo listener and clears the fallback timer before tearing the session down
(`patches/webdron/0003-*.patch`).

**Source of truth.** `src/session.js` (`dispose`), `src/clock.js`
(`Scheduler.stop`), `patches/webdron/0003-*.patch`.

**Status.** met.

**Verified by.** `npm test` (`test/livecoding.test.js` "releases the tick source
when the session is disposed"; `test/clock.test.js` "drives the scheduler from
an injected tick source"), plus inspection of the plugin's dispose wrapper.

---

## R9 — Constraints

**Statement.** The core stays pure ESM with no runtime dependencies, no
`eval`/REPL, and one `FoxySession` owns identity, scheduling, quantisation,
errors and lifecycle. `FoxDot/` and `sc3-plugins/` are read-only references and
`webdron/` is never committed.

**Why.** These keep the library embeddable and the reference checkouts clean
([ADR 0001](adr/0001-live-session.md), [SPEC.md](SPEC.md#non-goals-for-v04),
[AGENTS.md](../AGENTS.md#boundaries)).

**Source of truth.** `package.json` (no `dependencies`); [AGENTS.md](../AGENTS.md);
[ADR 0001](adr/0001-live-session.md); [SPEC.md](SPEC.md).

**Status.** met.

**Verified by.** `npm test`; inspecting `package.json`; the repository ignore
rules that keep `webdron/`, `FoxDot/` and `sc3-plugins/` out of commits.

---

## R10 — The library stays usable standalone

**Statement.** Foxy runs in plain Node with no browser and no `AudioContext`.
The sink is injected, so a script or test can use a plain function.

**Why.** The core is the product; webdron is one host. Tests and standalone demos
must not need WebAudio ([SPEC.md](SPEC.md#public-api),
[README.md](../README.md#embedding-foxy-low-level-api)).

**Source of truth.** `src/index.js` exports; `createSession({sink})` and
`new Scheduler({sink})`; [README.md](../README.md#embedding-foxy-low-level-api).

**Status.** met.

**Verified by.** `npm test` runs the whole suite in Node with fake clocks and
sinks. For the record, Strudel can compute patterns in Node but cannot make sound
there without a host-provided `AudioContext`
(`/tmp/opencode/strudel/packages/superdough/audioContext.mjs:15-16,31-33`).

---

## R11 — The scheduler's tick source and lateness rule are musical

**Statement.** The scheduler can be driven by a host clock instead of
`setInterval`, and a late step is judged against its own length, not a whole
bar: a step later than its own duration is dropped, and a long gap skips the
backlog while keeping the phase.

**Why.** A `setInterval` tick is throttled in a background tab and delayed by a
main-thread stall. The old grace window was a whole bar, so a one-to-two-second
stall dumped a burst of stale notes into the sink (the audible "glitch"). A step
that is later than its own length has already overlapped the next one, so
playing it late is worse than a hole. The host's `AudioWorklet` clock is never
throttled (ADR 0004).

**Source of truth.** [ADR 0004](adr/0004-injectable-tick-and-tempo-events.md);
`src/clock.js` (`Scheduler.start`/`stop`, `tick`, `_graceBeat`);
`src/player.js` (the per-step duration in `advanceUntil`).

**Status.** met.

**Verified by.** `npm test` (`test/clock.test.js`: an injected tick source
drives `start()` and `stop()` calls its unsubscribe; `test/livecoding.test.js`:
a step late by less than its own length plays, a later one is dropped). The
before/after measurement is in
[journal/2026-12-09-foxdot-parity-and-phase-continuity/TECHNICAL-NOTES.md](../journal/2026-12-09-foxdot-parity-and-phase-continuity/TECHNICAL-NOTES.md).

---

## R12 — The sink and the clock share one time domain

**Statement.** A sink computes an event deadline in the clock's time domain,
and a deadline already in the past is clamped to now instead of being sent to
the audio backend.

**Why.** The superdough sink used to take its audio origin when the sink was
created, while `event.seconds` is relative to the clock's origin. A host that
created the clock and the sink a moment apart pushed every deadline later by
that gap, and a slightly late step could be refused (ADR 0004).

**Source of truth.** [ADR 0004](adr/0004-injectable-tick-and-tempo-events.md);
`src/sinks/superdough.js` (`originAudio`, `when`).

**Status.** met.

**Verified by.** `npm test` (`test/superdough-sink.test.js`: "clamps a deadline
that is already in the past to now"; the default origin is the clock's origin,
not the sink's creation time; and a deadline sits at its musical time with no
latency shift).

---

## Decisions

Each entry lists the options, what each costs, and what evidence settles it.
One of them (phase lock) is now a requirement and is kept here as the record of
how it was decided; the rest are still open.

### 1. Own clock versus a Strudel-backed pattern engine

**Facts.** Strudel's musical unit is the **cycle**: it has no beat-based time,
no per-player session semantics, and its scheduler drops late haps instead of
catching up (`/tmp/opencode/strudel/packages/core/cyclist.mjs:62-66`). webdron's
fork pins `@strudel/core` `^1.2.6` (`webdron/packages/core/package.json:66`) and
drives it through the removed `defaultOutput` API
(`webdron/packages/core/editor.mjs:57-63`).

**Options.**

| Option | Cost |
| --- | --- |
| Keep Foxy's own beat clock (current) | Maintain the clock, scheduler and tempo map; cannot reuse Strudel's pattern algebra. |
| Back patterns with `@strudel/core`, keep Foxy's clock | Learn a cycle-based engine and translate beats ↔ cycles; depend on an upstream API webdron already has to work around. |
| Adopt Strudel's scheduler too | Give up beat continuity, per-player quarantine and the FoxDot update semantics (R2–R4), and inherit late-hap drops. |

**What would settle it.** A requirement that only Strudel's pattern algebra can
meet, or a demonstrated defect in Foxy's beat continuity. Until then R2–R4
argue for the own clock.

### 2. The pattern-algebra backlog

**Facts.** FoxDot has `every`, `rev`, `var` and effect patterns (`verb`,
`delay`); Foxy has a subset ([FOXDOT-PARITY.md](FOXDOT-PARITY.md#partial-or-not-implemented),
[SPEC.md](SPEC.md#supported-pattern-surface)).

**Options.**

| Option | Cost |
| --- | --- |
| Borrow Strudel's pattern functions | A dependency and a cycle-shaped API to bridge into Foxy's beat-based patterns. |
| Implement in Foxy | Own the code and tests; keeps zero dependencies and the FoxDot vocabulary. |

**What would settle it.** A written list of the patterns performers actually
use, then a spike measuring how much bridging each borrowed function needs.

### 3. Cycle-stretched musical time

**Facts.** Strudel stretches patterns to the cycle. Foxy currently does not:
`dur` is a fixed number of beats (R2), so a pattern's length in beats is
independent of the bar.

**Options.**

| Option | Cost |
| --- | --- |
| Keep beat-based time (current default) | Patterns do not auto-fit a bar; the performer sets `dur`. |
| Add an opt-in cycle-stretched mode | A second time model to document and test; FoxDot parity would not hold in that mode. |

**What would settle it.** A rehearsal showing performers want auto-fitting
patterns, plus a decision on whether the mode is per player or per session.

### 4. Phase-locking Foxy's bar grid to the host's cycle grid (settled)

**Settled: lock it** — [ADR 0005](adr/0005-host-phase-lock.md), implemented as
R13's mechanism. Foxy's clock takes the host's cycle origin while the transport
is running; the "tempo sync only" option below is now only the fallback for a
host with no running transport.

**Facts.** webdron exports `scheduler` and `getCps()`
(`webdron/packages/core/transport.mjs:12,19`), and Strudel's `Cyclist.now()`
exists (`/tmp/opencode/strudel/packages/core/cyclist.mjs:153`), so the host's
cycle position can be read. One correction from the implementation: offsetting
the clock's `time` provider (the ADR's first draft) is a no-op, because
`timestamp = time() - origin`; the origin itself has to move.

**Options.**

| Option | Cost |
| --- | --- |
| Keep tempo sync only (rejected for a running transport) | Foxy and webdron patterns drift in phase even when the tempo matches — a flam that never resolves. |
| Lock the bar grid to the host cycle (chosen) | A host-specific coupling and a phase-alignment policy; must keep the clock monotonic (ADR 0002). |

**What settled it.** `test/clock.test.js` (anchored phase across a tempo
change, no playhead jump), `test/livecoding.test.js` (the next host bar) and
`test/superdough-sink.test.js` (one time domain), plus the audible A/B still
listed as open under R13.

### 5. Re-locking when the host grid moves (settled)

**Settled:** the session follows the host's grid —
[ADR 0006](adr/0006-re-lock-when-the-host-grid-moves.md), decided by a
grilling and recorded in
[the journal](../journal/2026-12-13-phase-lock-and-cleanup/README.md).

The correction is *measured* (the phase error within a bar) and never copied
from the host's origin — a host whose tempo changed has a piecewise map, so
its origin is not its grid. A voice can move with the grid (`small: "shift"`)
or join it and land on the downbeat (`small: "join"`); the policy is sticky
per voice, like `quantise`.

**What is still open:** the `small` default, which the owner settles by ear
(issue #2), and the form of the option (issue #14).

---

## R13 — Foxy must be synchronisable with Strudel

**Statement.** A performer must be able to play a Foxy voice and a Strudel
pattern in the same host and have them in phase: one downbeat, one tempo, no
flam between them.

**Why.** The host's editor is Strudel. A performer who writes a Foxy line and
an editor pattern expects them to line up; today they share the tempo but not
the phase, so the two downbeats sit at an arbitrary constant offset — a flam
that never resolves (ADR 0005). Being in phase is a requirement of the
product, not a refinement.

**Source of truth.** [ADR 0005](adr/0005-host-phase-lock.md);
`patches/webdron/0005-*.patch` (`transportPosition()`);
[HOST-SEAMS.md](HOST-SEAMS.md).

**Status.** implemented for a running host transport; the audible acceptance
is still pending. The plugin anchors Foxy's clock to the host's cycle origin
when `transportPosition().running` is true, and falls back to the session's own
origin otherwise. The lock is read
once, when the session is created: a transport started (or restarted) later
does not move Foxy's grid, because re-locking would jump every player's cursor
(ADR 0005's follow-up).

**Verified by.** `npm test` (`test/clock.test.js`: an origin anchors the
playhead, a time-provider offset does not, and an anchored clock keeps the
host's bar phase across a tempo change; `test/livecoding.test.js`: a new player
starts on the host's next bar and the adapters forward `origin`;
`test/superdough-sink.test.js`: deadlines sit at the host origin). The webdron
smoke can only assert the lock when a browser starts the host transport, which
headless Chromium does not, so it reports `phaseLock.verified: "fallback"` and
is **not** evidence for this requirement. The acceptance is the audible A/B:
`foxy phase lock` next to an editor kick should sound as one kick.

---

## Traceability

| Req | Implemented in | Proven by |
| --- | --- | --- |
| R1 | `src/patterns/`, `src/player.js`, `src/session.js`, webdron plugin | `npm test`; human listening |
| R2 | `src/player.js:57-59`, `src/clock.js` | FoxDot source (`Players.py:607,680,696,698`, `TempoClock.py:394-397`); `npm test` |
| R3 | `src/player.js` (`setQuantise`), `src/session.js` (`setQuantise`, voice facade) | `test/livecoding.test.js` (sticky per-player policy; bar-quantised swap) |
| R4 | `src/player.js` update branch, ADR 0003 | `test/livecoding.test.js:85,101,141` |
| R5 | `src/sinks/superdough.js` (`DEFAULT_PLAY_SAMPLE_MAP`, `resolvePlaySound`) | `test/superdough-sink.test.js` (FoxDot meanings, silence for unmapped characters) |
| R6 | `patches/webdron/0001-0003`, `src/sinks/webdron.js` | `npm run test:webdron` on a fresh checkout; manual audible check |
| R7 | docs and AGENTS.md | `npm test`; `npm run test:webdron`; human audible check |
| R8 | `src/session.js` (`dispose`), `src/clock.js` (`Scheduler.stop`), `patches/webdron/0003-*.patch` | `test/livecoding.test.js`, `test/clock.test.js`; plugin dispose inspection |
| R9 | `package.json`, `AGENTS.md`, ADR 0001 | `npm test`; `package.json` inspection |
| R10 | `src/index.js`, sink injection | `npm test` in plain Node |
| R11 | `src/clock.js` (`Scheduler`), `src/player.js` (`advanceUntil`) | `test/clock.test.js`, `test/livecoding.test.js`; ADR 0004 |
| R12 | `src/sinks/superdough.js` (`originAudio`, `when`) | `test/superdough-sink.test.js`; ADR 0004 |
| R13 | `src/clock.js` (`origin`), `patches/webdron/0003-0005` | `test/clock.test.js`, `test/livecoding.test.js`, `test/superdough-sink.test.js`; manual audible A/B (the smoke reports the lock, it is not proof) |

---

## Not requirements

Explicit non-goals, so the boundary is written down
([SPEC.md](SPEC.md#non-goals-for-v04),
[LIVECODING.md](LIVECODING.md#non-goals-v04),
[ROADMAP.md](ROADMAP.md#non-goals-for-02)):

- Collaborative or distributed clock sync (Flok, shared sessions).
- Full FoxDot parity: `>>` operator overloading, `PlayerKey`, `follow`, `solo`,
  `Pvar`, full synth/effect parity.
- A packaged build pipeline (bundler output, type definitions, release
  automation). The package currently ships source ESM.
- Editors other than webdron (a Flok adapter is a later milestone).
- Using the Strudel front end as the core architecture.

These can become requirements later, but a change that adds them is a scope
change, not a refactor.
