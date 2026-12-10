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

The first two items are addressed by [section 6](#6-adr-0004-the-tick-source-and-the-lateness-rule)
(ADR 0004); the manual check is still owed. The bullets below record the state
before ADR 0004:

- **The `setInterval` scheduler drops missed steps.** After a stall longer than
  the lookahead window, `Scheduler.tick()` skips the steps it missed instead of
  catching up (`src/clock.js`, the `staleBefore` threshold).
- **The 250 ms `cps` poll can churn the tempo map.** With a drifting source,
  each poll can append a tempo segment and re-anchor the beat/second mapping.
- **The manual audible check is still owed.** Headless automation cannot verify
  sound; the webdron smoke only proves wiring.


## 6. ADR 0004: the tick source and the lateness rule

ADR [0004](../../docs/adr/0004-injectable-tick-and-tempo-events.md) is the
authority.

**Tick source.** `Scheduler` takes `tickSource(callback) -> unsubscribe`
(`src/clock.js`, `Scheduler.start`/`stop`). The webdron plugin passes
`core.onClockTick`; the default still wraps `setInterval`. `createSession`
forwards it, and `src/session.js` applies it to an injected scheduler too.

**Lateness.** The rule is judged per step, inside `Player.advanceUntil`, with
the duration that step has already resolved: a step later than its own length
is dropped, and a step that is not due is never resolved at all (a generator
duration is drawn once per step, not once per tick). `graceSeconds`
(`lateGrace`, default one beat at the current tempo) and the lookahead are
converted with the tempo at the beat being scheduled, not with the clock's
current bpm. `resumeAfter` (default one bar) still skips the backlog after a
real gap, keeping phase. `lateGrace`/`resumeAfter` override both.

**A/B measurement.** A kick every beat (`"x.x.x.x."`, `dur: 0.5`) on a fake
clock, then a stall of N seconds (the clock jumps forward and one tick is
delivered), counting the kicks emitted after the stall. Old code `220ea51`
against new `a85a225`:

| stall | old (bar-sized grace) | new (step-duration grace) |
| --- | --- | --- |
| 0.5 s | 1 kick (beat 1) | 1 kick (beat 1) |
| 1.5 s | **3 kicks at once (beats 1, 2, 3)** - stale notes dumped into the sink | **1 kick (beat 3)** - the player resumes in time |
| 3 s | 1 kick (beat 6) | 1 kick (beat 6) |
| 6 s | 1 kick (beat 12) | 1 kick (beat 12) |

The old rule turned a stall of roughly one to two seconds into a burst of stale
notes - the audible "glitch"; the new rule drops the notes that are later than
their own length and resumes in time. Long stalls behave the same in both:
those notes cannot be played late, so the player skips them and resumes at the
current position, keeping its phase. What prevents long stalls is the tick
source: the host's AudioWorklet clock, which the browser never throttles.

**Reproduction.** A fake clock whose `time` provider jumps forward, one
`scheduler.tick(gap)` after the jump, and the sink collecting the events.

**Sink clock domain.** `createSuperdoughSink` defaults
`originAudio = getTime() - clock.timestamp` and clamps
`when = max(getTime(), deadline)`, so a host that created the clock and the
sink a moment apart no longer shifts every deadline, and a slightly late step
still sounds.

## 7. The sample-map audit

`DEFAULT_PLAY_SAMPLE_MAP` (`src/sinks/superdough.js`) is now derived from
FoxDot's character table (`FoxDot/FoxDot/lib/Buffers.py:31-124`; meanings in
`DESCRIPTIONS` at `:54-91`). FoxDot resolves a letter to `<letter>/lower|upper`
and punctuation to `_/<longname>`, and treats an unmapped character as silence
(`Buffers.py:239-249`).

Wrong entries that were fixed:

| char | old | FoxDot meaning | new |
| --- | --- | --- | --- |
| `h` | hh | finger snaps | silent (no faithful bank) |
| `H` | hh | clap | cp |
| `s` | sd | shaker | sh |
| `S` | sd | tambourine | tb |
| `d` | bd | woodblock | silent |
| `D` | bd | dirty snare | sd |
| `+` | hh | clicks | silent |
| `~` | cr | ride cymbal | rd |
| `^` | hh | "Donk" | silent |
| `r`/`R` | rd | metal | silent |

The targets are the banks webdron loads (`tidalcycles/uzu-drumkit`: bd brk cb
cp cr hh ht lt misc mt oh rd rim sd sh tb). Characters with no faithful target
are left out; `resolvePlaySound` returns `null`, `eventToSuperdough` returns
`null`, and the sink emits nothing. `unknownSample: "name"` opts into using the
character as a raw sample name. `-` stays `hh` and `.`/whitespace stay rests.

## 8. Rebuilding the webdron checkout from the series

`tools/setup-webdron.sh` cloned upstream at the pinned base
(`090786d03f26bf6550c0f076dab6ce08713d5098`), applied all five patches, and
fetched webdron's submodules; then `pnpm install`, `pnpm build:core` and
`pnpm dev`. The previous checkout was moved aside to `webdron.bak/` (keep or
delete still open: ~490 MB, mostly `node_modules`, with 12 MB of git history).

The rebuild exposed a gap in the series. The editor plugin imports
`"@foxy/index.js"` (`patches/webdron/0003-*.patch`), but the series did not add
the Vite alias that resolves `@foxy`. The old checkout carried that alias in
its own fork history, so the integration worked there while the series was
incomplete: a checkout built from the series alone could not resolve Foxy at
all. The alias and the `fs.allow` entries Foxy's source needs are now in patch
3, where the series README always said they lived.

The smoke test now runs against that checkout directly, with no plugin file
copied in and restored afterwards. It passes (`schedulingVerified: true`,
0 exceptions) and also asserts the teaching example chips (`foxy characters`,
`foxy patterns`, `foxy quantise`, `foxy timevar`, `foxy phase lock`) and that
the editor's globals reach `foxy.V`, `foxy.P`, `foxy.TimeVar` and
`foxy.parsePlayString`.
