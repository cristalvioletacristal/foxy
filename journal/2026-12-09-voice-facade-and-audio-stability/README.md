# Session Journal: the live-coding syntax, and what the audio actually does

> **Historical snapshot. The cursor behaviour measured in §3a was changed by
> [ADR 0003](../../docs/adr/0003-phase-continuous-reevaluation.md): a
> re-evaluated player now keeps its pattern cursor instead of restarting it.
> Continued by
> [`../2026-12-09-foxdot-parity-and-phase-continuity/`](../2026-12-09-foxdot-parity-and-phase-continuity/).**
> The `dur`-unit hypothesis in §3a was also disproved after this entry — the
> units were right all along; the phase was not.

- **Date (local):** 2026-12-09
- **Repo:** `<home>/git-repos/foxy` (git `main`), nested `webdron/` checkout
- **Authoring context:** OpenCode agent session (assistant) working with user `violeta`
- **Continues:** [`../2026-12-09-publish-prep-and-github-switch/`](../2026-12-09-publish-prep-and-github-switch/)
- **Purpose of this entry:** land the live-coding syntax the owner asked for, then
  record honestly what the audio does when it is played, because the owner heard
  instability and a pattern that would not stay on the beat — and because the
  answer points at a bigger design question than a bug fix.

## 1. What the user asked for

The owner read the README and concluded Foxy "is still designed not for livecoding".
The first example was engine construction:

```js
const p1 = new Player("p1", {clock, scheduler});
p1.play("pads", [0, 2, 4], {dur: 0.5, oct: 5, scale: "major"});
const drums = new Player("drums", {clock, scheduler});
drums.play("play", "x.o-x.o-", {dur: 0.5});
```

The owner expected the live-coding one-liner and read the API as asking for the
instrument twice — once after the dot, once inside the parentheses:

```js
p1.play("x.o-x.o-", {dur: 0.5});
```

**What that reading was missing.** `p1` is a *voice*, not an instrument binding, and
`.play()` is the method, not the instrument. The instrument is the first argument.
So `p1.play("play", "x.o-x.o-")` is the transliteration of FoxDot's
`p1 >> play("x.o-x.o-")`: the method name and the percussion synth happen to be
called "play". There was one instrument in that line, not two.

But the *shape* was still wrong for live coding, and the owner was right about
that: the short form existed only inside the webdron plugin's own argument
normaliser, it did not exist in Foxy core, and the README never showed it. In
core, `p1.play("x.o-x.o-", {dur: 0.5})` did not throw — it silently produced an
event whose synth name was the play string. No sound, no error.

## 2. What was built

**`session.voice(name)`** is now the live-coding handle. It is stable for a name,
delegates to the same `Player`, and is cached per player rather than in a second
registry:

```js
const p1 = session.voice("p1");
p1.play("x.o-x.o-", {dur: 0.5});       // synth "play" (drums)
p1.play("saw", [0, 3, 7], {dur: 0.5}); // explicit synth + notes
```

The low-level `Player#play(synth, value, options)` stays explicit, and now
*rejects* an options object passed as the pattern instead of accepting it as a
silent no-sound bug.

The webdron plugin stopped keeping its own copy of the argument rules and now
forwards to `session.voice(name)`; `foxy.play(name, ...)` forwards its arguments
unchanged (it used to pass a default `{}` as the third argument, which turned the
play string into a synth name). Facade errors reach `session.reportError`, so
`foxy.status().lastError` sees them with the voice name.

`foxy.player`, `foxy.stop` and `foxy.only` are now declared as plain-string
calls. Without that, the editor compiler lowered `foxy.only("p1")` to a
mini-notation pattern, the voice name became `"[object Object]"`, and `only()`
hushed *every* voice.

The README now leads with the live syntax, explains the FoxDot mapping in a
table, and keeps the raw `Clock`/`Scheduler`/`Player` API in an embedding
section. The low-level API was never wrong — it was just the first thing a reader
saw.

## 3. Then the owner played it, and reported two problems

> the audio is not very stable, and if i repeatedly run a line such as
> `p1.play("x.", {dur: 1/4})`, it doesnt keep looping in the same beat. the beat
> problem i think is just a quantization matter, but the audio instability is
> probably serious: the bpm oscillates a bit and there are some sound glitches.

Both were taken seriously, and both were measured rather than guessed.

### 3a. The pattern does not stay on the beat — measured

Re-evaluating a playing player **restarts the pattern cursor at the edit
boundary** (`step = 0` at the swap). Probe output, with `dur: 1/4` and the string
`"x."` (two steps, a quarter beat each):

```
before re-evaluation: [[0, 'x']]
after  re-evaluation: [[0, 'x'], [0.5, 'x']]
step cursor: 1   nextBeat: 0.75
```

The kick that was due at beat 0.25 moved to beat 0.5. Every re-evaluation moves
the pattern by up to one step relative to the bar, so a line that is re-evaluated
often drifts across the beat instead of locking to it.

> **Superseded (measured after this entry): the cursor is no longer reset.**
> [ADR 0003](../../docs/adr/0003-phase-continuous-reevaluation.md) made
> re-evaluation phase-continuous: a playing player keeps its step counter and
> indexes the new pattern by `step % newLength`, as FoxDot does, so the
> pattern no longer drifts across the beat. The measurement above describes
> the behaviour before that change. That part is a
quantisation/phase decision, and the owner is right that it is a quantisation
matter — but "quantisation" here means *pattern phase*, not *when the swap
happens*.

**Open question, and it may be bigger than phase.** Foxy's `dur` is in **beats**:
one step advances `nextBeat` by `dur` beats. FoxDot's `dur` is in **cycles**
(1 cycle = 4 beats) — that has to be confirmed against the FoxDot source, which
this session did not read (`AGENTS.md` keeps `FoxDot/` off limits). If it holds,
then the same FoxDot line is a different length in Foxy: FoxDot's `dur: 1/4` is
one beat per character, Foxy's `dur: 1/4` is a quarter of a beat, so `"x."` is
half a beat long in Foxy and two beats long in FoxDot. The owner's line would
then not be drifting — it would be playing four times too fast, which *feels*
like "not the same beat". **Confirm this before touching phase logic**; it is
task 1 in [CURRENT-STATE.md](CURRENT-STATE.md).

> **Correction (measured after this entry): this hypothesis is disproven.**
> FoxDot's `dur` is in **beats**, not cycles, so the factor is 1.0 and Foxy's
> units already match. The real divergence is pattern phase on re-evaluation.
> Confirmed facts and citations: [docs/FOXDOT-PARITY.md](../../docs/FOXDOT-PARITY.md#musical-time).

### 3b. The audio is not stable — one mechanism confirmed, one still open

**Confirmed: a stalled scheduler drops notes instead of catching up.** Foxy's
scheduler ticks on `setInterval` and, when a tick arrives late, skips the steps
it missed (`staleBefore = nowBeat - max(2 * lookaheadBeats, barLength())`).
Measured with a kick every beat:

| gap before the next tick | kicks emitted |
| --- | --- |
| 0.5 s | all of them |
| 1.5 s | all of them |
| 3 s | beats 0 and 6 only — five kicks dropped |
| 6 s | beats 0 and 12 only |

A browser throttles timers in a background tab, and a long main-thread stall
does the same thing. Anything longer than the lookahead window therefore produces
**audible gaps** — the "glitches".

**The host already solved this and Foxy ignored it.** webdron does not schedule
with `setInterval`. `webdron/packages/core/audio.mjs` runs a small AudioWorklet
on the real-time audio thread that ticks every 2048 frames (~43 ms at 48 kHz),
with the comment:

> the scheduler setInterval replacement — never throttled by the browser.

Foxy's `Scheduler.start()` is `setInterval(..., 25)`. That is the single strongest
candidate for the instability, and it is a structural difference, not a tuning
knob.

**Open: the tempo wobble.** webdron's `cps` is a plain number (`setcps` writes
it), so with a steady source Foxy's bpm is steady too — the plugin polls
`cps` every 250 ms and `Clock._addSegment` returns early when the bpm is
unchanged. But the poll is not free of consequences:

- With a *drifting* tempo source the clock appends one tempo segment per poll
  (measured: 240 jittery polls → 240 segments, each lookup a linear scan), and
  every re-anchor shifts the beat↔second mapping, which shifts the deadlines of
  events already scheduled. A steady source keeps the list at 1 segment, so this
  is a latent risk rather than the current cause — but it becomes the cause the
  moment anyone uses `setcps` in the editor while Foxy is playing.
- Foxy computes each event's audio deadline as `originAudio + event.seconds +
  latency`, where `event.seconds` comes from the tempo map. Any tempo change
  between two consecutive events changes the gap between their deadlines by a
  few milliseconds — audible as a wobble.
- The `bpm` the owner sees in `foxy.status()` is read from the tempo map, so a
  re-anchored map can also make the *reported* bpm flicker.

**Not yet ruled out:** the gap between Foxy's own clock and the audio clock.
Foxy's clock origin is taken when the `Clock` is created; the sink's
`originAudio` is taken later, when the sink is created. The difference is a
constant offset (a constant latency), not a wobble — but it was never measured.

## 4. The bigger question the owner raised

> maybe we don't need an original audio infrastructure, maybe we can use webdron's
> or strudel's. actually, the most important part of foxy is being able to use
> foxdot's syntax, not making a new livecoding audio implementation.

This is the right question, and the measurements above support it:

| | Foxy today | webdron / Strudel |
| --- | --- | --- |
| musical time | **beats** (`dur` in beats) | **cycles** (`cps`, 1 cycle = 4 beats) |
| scheduler tick | `setInterval(25 ms)`, browser-throttled | AudioWorklet on the audio thread (~43 ms), never throttled |
| late tick | drops the missed notes | catches up on its own clock |
| tempo | Foxy's own piecewise map, polled from `cps` | the host's `cps`, one source of truth |
| audio | calls `superdough` directly, bypassing the host transport | `playHap` → `superdough`, with `begin`/cycle alignment and `scheduleAt` |

The middle column is the one that matters for the owner's stated product: **FoxDot
syntax only transfers 1:1 onto a cycle-based clock.** Foxy's beat-based clock
cannot carry FoxDot's `dur` without a unit conversion, which is very likely the
root of the "not the same beat" complaint.

The shape this suggests, if the owner wants it:

```
FoxDot source  --(Foxy parser)-->  Strudel Pattern / hap  --(webdron scheduler)-->  superdough
```

Foxy would become a front end: parse `p1 >> play("x.o-")`, `p1 >> pads([0,2,4])`,
`>>`/`~`/`^` operators, `P(...)`, `var`, `play()` strings, and hand the result to
webdron's scheduler. The session, the clock, the lookahead scheduler and the
tempo map would all go away — and with them every timing bug in this file.

What that costs: Foxy would only work inside a webdron/Strudel host (or with
Strudel pulled in as a dependency), the standalone Node use case would need a
different answer, and the "one session owns the process" contract would move to
the host. What it buys: the stability problems above are somebody else's
already-solved problem, and the syntax — the actual product — gets a clock it
was designed for.

This was **not** decided in this session. The decision needs the `dur` unit
question answered first, because it changes what "FoxDot syntax" has to mean.

## 5. Results

| Check | Result |
| --- | --- |
| `npm test` | **155 pass, 0 fail** |
| `npm run test:webdron` (patched plugin) | **PASS** — `schedulingVerified: true`, orbit `0`, `exceptions: 0`, `lastError.player: "p1"`, `foxy.player`/`only`/`stop` verified through the real editor/compiler path |
| `git am` of `patches/webdron/*.patch` onto the pinned base | applies cleanly; plugin 266 lines, blob `f44dbff` |
| Manual audible check of the v0.4 syntax | **NOT DONE** — the owner had to stop and play it; that is where this session's questions came from |
| Reviewer agent | go, after two rounds of findings (plain-string registration was a real blocker) |

## 6. Commits

- `088924a` `feat(session): add the live voice facade for live-coding syntax`
- `132ead0` `feat(webdron): drive the editor plugin through the session voice facade`
- `6516394` `docs: lead the README with the live-coding syntax`
- `docs(journal): record this session`

## 7. What is next

See [CURRENT-STATE.md](CURRENT-STATE.md) for the pickup notes and the task list,
[TECHNICAL-NOTES.md](TECHNICAL-NOTES.md) for the mechanisms and the measurements,
and [CLEANUP.md](CLEANUP.md) for the loose ends (stale `webdron/` checkout, the
version bump, the manual audible check that is still owed).
