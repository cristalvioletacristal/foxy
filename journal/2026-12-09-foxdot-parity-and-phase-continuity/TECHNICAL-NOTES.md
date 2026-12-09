# Technical notes

Mechanisms behind the claims in [README.md](README.md), with the measurements
that back them.

## 1. Musical time in FoxDot: beats, not cycles

`dur` is a beat count, not a cycle count. It advances the player's beat
position directly (`FoxDot/FoxDot/lib/Players.py:680`, `:696`) and is converted
to seconds only when the event is sent (`FoxDot/FoxDot/lib/TempoClock.py:394-397`).
Other beat-denominated APIs: `sus` (defaults to `dur`, `Players.py:599`,
`:852-862`), `delay` (`Players.py:1644`), `TimeVar` time
(`FoxDot/FoxDot/lib/TimeVar.py:222-232`), `Player.every(n)` and its `cycle=`
keyword (`FoxDot/FoxDot/lib/Repeat.py:235-248,265-294`), and `Clock.mod(n)`
(`TempoClock.py:518-521`).

This FoxDot revision has no `cps` symbol. Tempo is bpm-based, default 120
(`TempoClock.py:76`); a cycle is one 4/4 bar, `cps = bpm/240`. The default
`dur` is 0.5 for the sample player and 1 otherwise (`Players.py:607`), which
Foxy already matches (`src/player.js`, `asDefaultDuration`).

The full table and the steps-per-bar formula are in
[docs/FOXDOT-PARITY.md](../../docs/FOXDOT-PARITY.md#musical-time).

## 2. Phase-continuous re-evaluation

ADR [0003](../../docs/adr/0003-phase-continuous-reevaluation.md) is the
authority. The implementation points, by symbol:

- `src/player.js`, `play()` update branch: `const restart =
  isAlignedQuantise(quantise)` decides the cursor policy, and `if (restart)
  this.step = 0` is the only place an in-place update resets it.
- `src/player.js`, `advanceUntil()`: a staged update applies `if
  (pending.restart) this.step = 0` when it lands. `step` is advanced for
  emitted *and* skipped steps, so it stays an absolute counter.
- `src/player.js`, `play()` `!this.playing` branch: a fresh start sets
  `this.step = 0`.
- `src/player.js`, `isAlignedQuantise`: true, `"bar"`, `"beat"` or a finite
  number are aligned; `"step"`, `"now"` and `false` are not.
- `src/player.js`, `_quantiseBeat`: the policy table (`"step"` keeps
  `nextBeat` for updates; `"bar"`/`true` use `clock.nextBar()`).
- `src/patterns/pattern.js`, `Pattern.getitem`: already reduces the index
  modulo the pattern length, so `step % newLength` needs no extra work.

## 3. The dash character

FoxDot treats `-` as a rest. `FoxDot/docs/guides/gettingstarted.rst:59` shows
`d1 >> play("x-o-")`, and the sample player's default degree is a space
(`Players.py:610`).

Foxy does not: `src/player.js`, the rest predicate in `_expand`, treats only
`.` and whitespace as rests, and every other character goes to the sink. The
superdough sink maps `-` to the closed hat (`src/sinks/superdough.js`,
`DEFAULT_PLAY_SAMPLE_MAP`, `"-": "hh"`).

This was tested as a change (make `-` a rest) and rejected. `npm test` stayed
green, but `npm run test:webdron` failed the compiled-example check with
`[["p1",true,19],["p2",true,19],["p3",true,0]]`: the drums example plays
`p3.play("-.-.-.-.-.-.-.-.", {dur: 1/16, amp: 0.35})` and expects `-` to be a
hi-hat, so p3 produced no events. The change was reverted. After the revert
`npm test` is green and the webdron smoke passes. Conclusion: `-` is part of
the sink's sample alphabet, not a rest, and the FoxDot difference is deliberate.
See [docs/FOXDOT-PARITY.md](../../docs/FOXDOT-PARITY.md#deliberate-changes).

## 4. A/B measurement of the owner's line

The owner's line is `p1.play("x.", {dur: 1/4})`: two steps of 0.25 beat, so
every hit belongs on a 0.5-beat grid. Under the old behaviour each
re-evaluation restarted `step`, shifting the pattern against the grid; measured
over the run, **10 of 20 hits landed off the 0.5-beat grid**. With ADR 0003 the
cursor continues, and **17 of 17 hits landed on it**.

## 5. Audio stability still open

Unchanged from the previous entry, and not fixed here:

- **The `setInterval` scheduler drops missed steps.** After a stall longer than
  the lookahead window, `Scheduler.tick()` skips the steps it missed instead of
  catching up (`src/clock.js`, the `staleBefore` threshold).
- **The 250 ms `cps` poll can churn the tempo map.** With a drifting source,
  each poll can append a tempo segment and re-anchor the beat/second mapping.
- **The manual audible check is still owed.** Headless automation cannot verify
  sound; the webdron smoke only proves wiring.
