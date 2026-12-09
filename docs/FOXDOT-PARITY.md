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
- `TimeVar` value selection by beat, with per-value durations.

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
- **Update boundary.** Re-evaluating a playing player keeps its `nextBeat` and
  restarts the pattern cursor on the next generated step by default; pass
  `{quantise: "bar"}` to stage the swap at the next bar.

## Partial or not implemented

| Area | v0.4 status |
| --- | --- |
| `()` play-string lacing | implemented |
| `[]` play-string sub-hits | parsed into a tagged group; sink decides |
| `{}` random choice | parsed into `PRand` |
| `<>` layering | parsed like lacing |
| `||` sample indices | parsed into `SampleRef` |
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
