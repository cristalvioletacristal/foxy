# Current State (pickup notes)

**Snapshot time:** 2026-12-09 (after the voice facade landed, and after the owner
reported audio instability and a pattern that would not stay on the beat)
**Repo:** `<home>/git-repos/foxy`
**History:** [README.md](README.md) (what happened), [TECHNICAL-NOTES.md](TECHNICAL-NOTES.md)
(mechanisms and measurements), [CLEANUP.md](CLEANUP.md) (loose ends).

## What works now

- `npm test` -> **155 pass, 0 fail**.
- `npm run test:webdron` -> **PASS** *when the patched plugin is installed*
  (see "the stale checkout" below):
  - `foxy.play(name, playString, options)` keeps the default `"play"` synth
  - `foxy.player(name)` returns the session player
  - a bad facade call reaches `foxy.status().lastError` with `player: "p1"`
  - `foxy.player` / `foxy.only` / `foxy.stop` work through the **real editor and
    compiler** path (not `Runtime.evaluate`)
  - `schedulingVerified: true`, orbit `0`, 0 exceptions
- The live-coding syntax the owner asked for is in the README and in core:
  `session.voice(name).play("x.o-x.o-", {dur})`.

## What does not work yet

1. **The audio is not stable.** The owner heard the bpm wobble and glitches. One
   mechanism is confirmed (a stalled scheduler *drops* notes — see
   [TECHNICAL-NOTES.md](TECHNICAL-NOTES.md#2-a-stalled-scheduler-drops-notes));
   the tempo wobble is not yet explained.
2. **A re-evaluated pattern does not stay on the beat.** The pattern cursor
   restarts at the edit boundary, so the line drifts by up to one step each time
   it is re-evaluated. Possibly worse: Foxy's `dur` is in beats while FoxDot's is
   in cycles, so the pattern may simply be the wrong length.

## Task list for the next session

Ordered by what unblocks the rest.

1. **Answer the `dur` unit question.** Read FoxDot's `Player`/`Clock` in the
   `FoxDot/` checkout (read-only — `AGENTS.md` keeps it off limits for *changes*;
   reading it to settle a fact is the point of the next session). Question:
   is FoxDot's `dur` a fraction of a 4-beat cycle, or a number of beats? Record
   the answer in `docs/FOXDOT-PARITY.md` either way, because today it is not
   written down at all. If FoxDot's `dur` is cycle-based, every Foxy pattern is
   the wrong length and that is the real "not the same beat" bug.
2. **Measure the wobble before fixing it.** In the browser, for 60 s:
   - log `foxy.status().bpm` every 250 ms (does the *reported* bpm flicker?)
   - log the interval between successive scheduler ticks and the audio-clock
     delta (`audio.currentTime` vs `clock.timestamp`)
   - log the actual inter-onset times of one kick from the sink, not the
     scheduled ones
   Then say which of these it is: tempo, phase, or the clock's origin offset.
   A browser-side probe under `/tmp/opencode/` (the pattern from the 2026-12-09
   audio-and-compiler entry) is the fastest way in.
3. **Decide the audio architecture** (the owner's own question):
   - *keep Foxy's scheduler and fix it* — tick from an audio-clock callback
     instead of `setInterval` (webdron's worklet clock is the reference
     implementation), catch up on late ticks instead of dropping notes, and
     re-anchor the tempo map only when the tempo really changes;
   - *adopt webdron/Strudel's scheduler* — Foxy becomes a front end that parses
     FoxDot syntax into Strudel patterns, and the host owns time, tempo and
     audio. This matches the owner's framing ("the important part is FoxDot's
     syntax, not a new livecoding audio implementation") and fits FoxDot's
     cycle-based musical time better.
   Record the decision and its cost in an ADR under `docs/adr/`.
4. **Fix pattern phase on edit.** Whatever the architecture, decide and document
   what a re-evaluation does to a playing pattern's phase. Options: keep the
   cursor, swap at the next cycle/bar boundary, or swap at the next boundary of
   the pattern's own cycle length. FoxDot's behaviour is the reference — check
   it in the same pass as task 1.
5. **Then the manual audible check** of the live syntax in a real browser, with
   sound on, for a couple of minutes of continuous editing. That check is still
   owed for v0.4.
6. **Release.** `CHANGELOG.md` has an `[Unreleased]` section targeting 0.4.0;
   `package.json` is still `0.3.0`. Fold and bump when the design decision above
   is settled — the API is pre-1.0 and cheap to change now.

## How to use it today

Start webdron (`cd webdron && pnpm dev`), open `http://localhost:3000/`, click
once to unlock audio, start the transport, then evaluate blocks:

```js
p1.play("x.o-x.o-", {dur: 1/4})        // one drum machine, synth "play"
p2.play("saw", [0, 3, 5, 7], {dur: 1/4, oct: 4})
p1.play("x..ox..o", {dur: 1/4})        // update in place, no duplicate
foxy.stop("p1")                        // graceful, before the next step
foxy.hush()                            // silence now
foxy.only("p1")                        // keep one voice
foxy.status()                          // {running, bpm, beat, bar, players, lastError}
```

`p1` is a **voice**, not a drum. `.play(...)` is the method; the synth is the
first argument. `p1.play("x.o-x.o-")` means "voice p1, percussion synth `play`" —
the same thing as FoxDot's `p1 >> play("x.o-x.o-")`.

## The stale checkout — read this before running the smoke test

`webdron/` in the working tree is **older than `patches/webdron/`**: it still has
the old `normalizePlayArgs` in the plugin and the old `connectOrbitToMaster`
orbit call. The patch series is the source of truth.

The v0.4 smoke run in this session was done by copying the patched plugin file
into the checkout, running the test, and restoring the file. The checkout was
left clean. To test the real thing:

```bash
mv webdron webdron.bak
tools/setup-webdron.sh          # clones upstream at the pinned base, applies the series
cd webdron && pnpm install && pnpm build:core && pnpm dev
```

`webdron.bak` holds the old checkout, including its local commits; decide its
fate separately (see [CLEANUP.md](CLEANUP.md)).

## Git state

`main`, three commits ahead of `9d339b8`:

- `088924a` `feat(session): add the live voice facade for live-coding syntax`
- `132ead0` `feat(webdron): drive the editor plugin through the session voice facade`
- `6516394` `docs: lead the README with the live-coding syntax`
- plus the journal commit for this entry

Nothing is pushed from this session; the remote is GitHub
(`cristalvioletacristal/foxy`) and `main` was published at v0.3.0.

## Fragile seams (unchanged from the last entry, still true)

1. **Orbit routing.** webdron disables superdough's direct destination path;
   anything calling superdough must reserve an orbit and connect it to
   `masterOutput`.
2. **Plain-string registration.** webdron's compiler lowers every double-quoted
   string to mini-notation. Every Foxy global that takes a string must be
   registered with `registerPlainStringCall()` — `foxy` now covers
   `play`/`player`/`stop`/`only`, and `p1..p9`/`p` cover `play`. If a new global
   takes a string, register it, and add a compiler-path check: `Runtime.evaluate`
   in the smoke test bypasses the compiler and will not catch it.
