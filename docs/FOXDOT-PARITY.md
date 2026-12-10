# FoxDot parity notes

This file records what Foxy copies, what it deliberately changes, and what is
not implemented yet. Oracle checks run against a checkout of FoxDot (not part of this
repository) with
`tools/extract-fixtures.py`.

## Copied semantics

- Infinite modular pattern indexing and negative indices.
- Nested `Pattern` lacing: a nested pattern consumes one value per outer cycle.
- `PGroup` as a simultaneous group inside a pattern.
- Lists inside a `PGroup` are laced into a `Pattern` of groups, as in FoxDot.
- Mixed `PGroup`/`Pattern` arithmetic returns a `Pattern` of groups.
- Arithmetic lacing by LCM of the **raw** data lengths (not expanded lengths).
- Division by zero in pattern arithmetic yields `0` (FoxDot behavior).
- `midi(scale, octave, degree, root)` including fractional degrees and
  microtones.
- MIDI note 69 = A4 = 440 Hz.
- Scale degree 0, octave 5 = MIDI 60 for the major scale (FoxDot convention).
- Play-string lacing with `()`, sub-sequences with `[]`, random choice with
  `{}`, and layering with `<>`.
- **`|` is a sample-reference delimiter, not a Hangdrum step.** FoxDot's
  `DESCRIPTIONS` lists `'|' : "Hangdrum"` (`FoxDot/FoxDot/lib/Buffers.py:80`),
  but `|` is absent from `nonalpha` (`Buffers.py:33-52`), so
  `_symbolToDir.__call__` (`Buffers.py:112-124`) returns `None` for it,
  `getBufferFromSymbol` (`Buffers.py:239-245`) returns the silent `nil` buffer
  (`Buffer('', 0)`, `Buffers.py:150`), and the sample player sends nothing when
  `buf == 0` (`FoxDot/FoxDot/lib/Players.py:1640`, buffer set at `:1683`). In a
  play string `|` never reaches resolution at all: `feed` treats it as the
  opening `|…|` delimiter (`FoxDot/FoxDot/lib/Patterns/Parse.py:123-158`, with
  exactly a character plus a sample number at `:138-154`) and the
  single-character fallback excludes it (`Parse.py:249`). A bare or unclosed
  `|` is therefore a parse error, not a step — measured against the checkout:
  `ParsePlayString("|")`, `"x|"`, and `"x|o-"` raise `ValueError` (via
  `next_char_index`, `FoxDot/FoxDot/lib/Patterns/PlayString.py:50-54`, which
  catches `IndexError` while `list.index` raises `ValueError`), and
  `"||"`/`"x||"` raise `ParseError` for empty `||` delimiters
  (`Parse.py:132-136`); driving a real `Player` (`"play1"`, stubbed
  `TempoClock.schedule`/`start`) with the parser bypassed via
  `Pattern(["|"])` gave `degree='|'`, `buf=0`, and no OSC queued. Foxy copies
  the delimiter semantics (`src/patterns/playstring.js:153-165`,
  `SampleRef` at `:47-58`, expanded in `src/player.js:368-373`): a bare `|`
  raises Foxy's typed `PlayStringError` for the missing close
  (`playstring.js:75-79`) instead of FoxDot's leaked `ValueError`, and there is
  no `|` entry in `DEFAULT_PLAY_SAMPLE_MAP` (`src/sinks/superdough.js:38-66`),
  so a programmatically supplied `"|"` degree is silence in the sink too
  (`resolvePlaySound`, `src/sinks/superdough.js:75-87`).
- `TimeVar` value selection by beat, with per-value durations.
- Phase-continuous re-evaluation: a re-evaluated playing player keeps its
  absolute step counter, so a new pattern is indexed `step % newLength`, exactly
  as FoxDot indexes `event_n % newLength`. A fresh start resets the counter (as
  FoxDot's `reset()` does). An aligned update (`quantise: "bar"`, `"beat"`,
  `true`, or a beat number) restarts it at 0 as an escape hatch. FoxDot's
  `dur`-change rephase is deliberately *not* copied. See
  [ADR 0003](adr/0003-phase-continuous-reevaluation.md).

## Musical time

FoxDot's musical time unit is the **beat**, not the cycle. `dur` advances a
player's beat position with no unit conversion
(`FoxDot/FoxDot/lib/Players.py:680`, `:696`), and beats become seconds only at
send time: `beat_dur(n) = (60.0/bpm)*n`
(`FoxDot/FoxDot/lib/TempoClock.py:394-397`). Foxy's event contract is
beat-denominated too, so the two agree on the unit.

| API | Unit | FoxDot source |
| --- | --- | --- |
| `dur` | beats | `Players.py:680,696` |
| `sus` | beats (defaults to `dur`) | `Players.py:599`, `:852-862` |
| `delay` | beats | `Players.py:1644` |
| `TimeVar` time | beats | `FoxDot/FoxDot/lib/TimeVar.py:222-232` |
| `Player.every(n)` / `cycle=` | beats | `FoxDot/FoxDot/lib/Repeat.py:235-248,265-294` |
| `Clock.mod(n)` | the next beat multiple of `n` | `TempoClock.py:518-521` |

Default `dur` is `0.5` for the sample player (`play`) and `1` otherwise
(`Players.py:607`). Foxy's `asDefaultDuration` matches (`src/player.js:43-45`):
`"play"` → 0.5, else 1.

**No `cps` in this FoxDot revision.** `grep -rn cps FoxDot/` (excluding `.git`)
returns nothing. Tempo is bpm-based, default 120 (`TempoClock.py:76`). A cycle
(one 4/4 bar) is a derived notion: `cps = bpm/240`, so 120 bpm ⇒ 0.5 cps and one
cycle = 2.000 s. Bar length is `(meter[0]/meter[1])*4` (`TempoClock.py:386-388`);
`next_bar()` steps by `meter[0]` beats (`TempoClock.py:686-689`).

**Steps per bar.** Steps per bar = `bar_length / dur`. At the default `dur` an
8-character play string is 8 × 0.5 beat = 4 beats = exactly one 4/4 bar
(2.000 s at 120 bpm), and one step is 0.25 s at 120 bpm. A 4-character string is
2 beats and loops twice per bar.

**Pattern phase on re-evaluation.** FoxDot's cursor is the absolute step counter
`event_n` (`Players.py:702`, `:1427-1433`), and re-assigning a playing player
does not reset it: the re-quantise/re-count block is guarded by
`if self.isplaying is False` (`Players.py:874-905`). The new pattern is indexed
by the continuing counter, i.e. `event_n % newLength`. Measured: re-assigning a
5-character pattern at `event_n = 18` produced index `18 % 5 = 3` at beat 9.0,
mid-bar, with no rescheduling. The exception is changing `dur`, which re-phases
the player onto the new dur grid anchored at beat 0 (`dur_updated()`
`Players.py:779-785`; `count()` `:707-777`).

**Fresh-player start.** FoxDot quantises a fresh assignment to the next bar
(`Players.py:891-897`; `next_bar()` at `TempoClock.py:686-689` is the next
multiple of `meter[0]` beats, never "now"). Foxy's live session defaults to the
same (`defaultQuantise = "bar"`, `src/session.js:80`) and `nextBar()` is likewise
always the next bar (`src/clock.js:178-182`). A raw `Player` with no session
default starts "now" instead (`src/player.js`, the `starting ? "now" : "step"`
default).

## Deliberate changes

- **No operator overloading.** JavaScript cannot overload `+`/`|`/`&`, so Foxy
  uses `.add()`, `.mul()`, `.pipe()`, `.zip()`, etc. Free helpers mirror names.
- **No `>>`.** `p1.play("pads", ...)` replaces `p1 >> pads(...)`.
  `p1` is a voice, not an instrument binding. The live voice facade also accepts
  the short drum form: `p1.play("x.o-x.o-")` means
  `p1 >> play("x.o-x.o-")`. The explicit low-level form is
  `p1.play("play", "x.o-x.o-")`; the repeated "play" is the method name plus the
  percussion synth name, not two instruments.
- **`.` rests.** Foxy accepts `.` as a silence step in play strings (and keeps
  whitespace working for FoxDot compatibility). This makes beats readable:
  `"x.o-x.o-"`.
- **Play characters follow FoxDot's table.** The superdough sink's
  `DEFAULT_PLAY_SAMPLE_MAP` is derived from FoxDot's own character table
  (`FoxDot/FoxDot/lib/Buffers.py:31-124`, meanings in `DESCRIPTIONS` at
  `:54-91`), mapped onto the sample banks the host loads. A character with no
  faithful target is silent, as it is in FoxDot (`Buffers.py:239-249`), rather
  than pointing at an unrelated sound; `unknownSample: "name"` opts into using
  the character as a raw sample name. `.` and whitespace remain rests.
- **`-` is a sample character, not a rest.** FoxDot spells a rest as `-`
  (`FoxDot/docs/guides/gettingstarted.rst:59`, `play("x-o-")`; its sample
  player defaults to the silent degree `" "`,
  `FoxDot/FoxDot/lib/Players.py:610`). Foxy's core treats only `.` and
  whitespace as rests (`src/player.js`, the rest predicate in `_expand`) and
  passes every other character to the sink; the superdough backend maps `-` to
  the closed hat (`src/sinks/superdough.js`, `DEFAULT_PLAY_SAMPLE_MAP`),
  consistent with FoxDot's character table. This is deliberate: the core is
  backend-agnostic, so the sink's sample alphabet decides what a character
  means.
- **No globals in the core.** Clock, scheduler, and players are explicit
  objects. `V()` can use a module-level default clock for convenience, and a
  host (the webdron plugin) may install `p1..p9`/`foxy` globals.
- **Sink boundary.** FoxDot sends OSC to SuperCollider. Foxy calls a `sink`
  function; the sink decides how to render.
- **Deterministic tests.** Random patterns accept a seeded RNG; FoxDot uses the
  global `random` module.
- **Two tempo setters.** Low-level `clock.bpm = x` is immediate and
  beat-continuous (for external cps followers). The live-coding setter
  `session.bpm = x` is quantized to the next bar, matching FoxDot's default.
- **Update boundary.** Re-evaluating a playing player keeps its `nextBeat`; the
  pattern cursor continues by default, or restarts from the top when the update
  is quantised to an aligned boundary (`{quantise: "bar"}`, `"beat"`, `true`, or
  a beat number).

## Partial or not implemented

| Area | v0.4 status |
| --- | --- |
| `()` play-string lacing | implemented |
| `[]` play-string sub-hits | parsed into a tagged group; sink decides |
| `{}` random choice | parsed into `PRand` |
| `<>` layering | parsed like lacing |
| `\|…\|` sample references (`\|x2\|`) | parsed into `SampleRef`; a bare `\|` is a parse error, not a Hangdrum step (see Copied semantics) |
| `.` / whitespace rests | implemented (player emits no event for that step) |
| Generator patterns (`PRand`, `PSeq`, …) | only `PRand` |
| `Pvar` pattern-valued time variables | not yet |
| `mapvar`, `PlayerKey`, `follow`, `solo` | not yet |
| Effects (`verb`, `delay`, `room`, …) | passed through as options only |
| Synth definitions / sample banks | backend concern |
| Tempo changes scheduled at next bar | implemented (`session.setBpm`; `clock.bpm = x` remains immediate/continuous) |
| Live player registry / re-evaluation | implemented (`FoxySession`; one player per name) |
| Player error quarantine | implemented (session default; opt out with `onPlayerError: "continue"`) |
| `Clock.clear()` global stop | implemented as `session.hush()` / `scheduler.clear()` |
| Pattern comparisons (`==`, `>`, …) | not yet |
| `PRand` parity in tests | seeded, so values are deterministic but not FoxDot-identical |

## Oracle fixtures

`tools/extract-fixtures.py` imports the FoxDot checkout and writes
`tools/fixtures/foxdot-fixtures.json`. Re-run it when parity is in doubt:

```bash
python3 tools/extract-fixtures.py
```

The script is read-only with respect to `FoxDot/`.
