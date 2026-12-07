# FoxDot parity notes

This file records what Foxy copies, what it deliberately changes, and what is
not implemented yet. Oracle checks run against the vendored `FoxDot/` tree with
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
- **No globals by default.** Clock, scheduler, and players are explicit objects.
  `V()` can use a module-level default clock for convenience.
- **Sink boundary.** FoxDot sends OSC to SuperCollider. Foxy calls a `sink`
  function; the sink decides how to render.
- **Deterministic tests.** Random patterns accept a seeded RNG; FoxDot uses the
  global `random` module.

## Partial or not implemented

| Area | v1 status |
| --- | --- |
| `()` play-string lacing | implemented |
| `[]` play-string sub-hits | parsed into a tagged group; sink decides |
| `{}` random choice | parsed into `PRand` |
| `<>` layering | parsed like lacing |
| `||` sample indices | parsed into `SampleRef` |
| Generator patterns (`PRand`, `PSeq`, …) | only `PRand` |
| `Pvar` pattern-valued time variables | not yet |
| `mapvar`, `PlayerKey`, `follow`, `solo` | not yet |
| Effects (`verb`, `delay`, `room`, …) | passed through as options only |
| Synth definitions / sample banks | backend concern |
| Tempo changes scheduled at next bar | v1 applies immediately |
| `Clock.clear()` / global player registry | scheduler-level only |
| Pattern comparisons (`==`, `>`, …) | not yet |
| `PRand` parity in tests | seeded, so values are deterministic but not FoxDot-identical |

## Oracle fixtures

`tools/extract-fixtures.py` imports the vendored FoxDot tree and writes
`tools/fixtures/foxdot-fixtures.json`. Re-run it when parity is in doubt:

```bash
python3 tools/extract-fixtures.py
```

The script is read-only with respect to `FoxDot/`.
