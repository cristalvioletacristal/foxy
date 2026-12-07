#!/usr/bin/env python3
"""Extract FoxDot pattern/scale semantics as JSON fixtures.

Read-only with respect to the vendored FoxDot tree. Run from the repo root:

    python3 tools/extract-fixtures.py

The output is consumed by Foxy's tests to keep parity honest.
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FOXDOT = ROOT / "FoxDot"
sys.path.insert(0, str(FOXDOT))

# FoxDot prints SuperCollider connection warnings on import; keep stdout clean.
import contextlib
import io

with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
    from FoxDot.lib.Patterns import P, PGroup, Pattern
    from FoxDot.lib.Patterns.Main import metaPattern, GeneratorPattern
    from FoxDot.lib.Patterns.PGroups import PGroupPrime
    from FoxDot.lib.Patterns.Generators import PRand
    from FoxDot.lib.Patterns.Parse import ParsePlayString
    from FoxDot.lib.Scale import Scale, midi, miditofreq
    from FoxDot.lib.Root import Root


def ser(value):
    """Serialize patterns into a stable, language-neutral shape."""
    if isinstance(value, PGroupPrime):
        return {"type": "PGroupPrime", "kind": type(value).__name__,
                "data": [ser(item) for item in value.data]}
    if isinstance(value, Pattern):
        return {"type": "Pattern", "data": [ser(item) for item in value.data]}
    if isinstance(value, PGroup):
        return {"type": "PGroup", "data": [ser(item) for item in value.data]}
    if isinstance(value, GeneratorPattern):
        return {"type": type(value).__name__, "data": [ser(item) for item in value.data]}
    if isinstance(value, (int, float, str, bool)) or value is None:
        return value
    return {"type": type(value).__name__, "repr": repr(value)}


def sample_index(pat, count):
    return [ser(pat[i]) for i in range(count)]


def collect():
    fixtures = {}
    patterns = {
        "cycle": P[0, 1, 2],
        "nested_lace": P[0, 1, 2, [3, 4]],
        "negative": P[0, 1, 2],
        "group": P(0, 2, 4),
        "group_in_pattern": P[0, (1, 2), 3],
        "scalar": Pattern(5),
        "empty": Pattern(),
        "chars": P["x-o-"],
        "square": P["x[--]o-"],
    }
    for name, pat in patterns.items():
        fixtures.setdefault("patterns", {})[name] = {
            "data": ser(pat),
            "len": len(pat),
            "values": sample_index(pat, 8) if len(pat) else [],
        }

    fixtures["patterns"]["negative"]["values"] = [ser(patterns["negative"][i]) for i in range(-4, 4)]

    ops = {
        "add": lambda: P[0, 1, 2] + P[10, 20],
        "radd": lambda: 10 + P[0, 1, 2],
        "mul": lambda: P[1, 2, 3] * 2,
        "div_zero": lambda: P[1, 2, 3] / 0,
        "group_add": lambda: P(0, 2, 4) + 10,
    }
    for name, fn in ops.items():
        pat = fn()
        fixtures.setdefault("operations", {})[name] = {
            "data": ser(pat),
            "values": sample_index(pat, 6),
            "len": len(pat),
        }

    methods = {
        "rotate": lambda: P[0, 1, 2, 3].rotate(1),
        "palindrome": lambda: P[0, 1, 2].palindrome(),
        "palindrome_trim": lambda: P[0, 1, 2, 3].palindrome(1),
        "stutter": lambda: P[0, 1, 2].stutter(2),
        "stutter_list": lambda: P[0, 1, 2, 3].stutter([1, 3]),
        "every": lambda: P[0, 1, 2, 3].every(2, "rotate", 1),
        "mirror": lambda: ~P[0, 1, 2, 3],
        "pipe": lambda: P[0, 1, 2] | P[10, 20],
        "zip": lambda: P[0, 1, 2] & P[10, 20],
        "loop": lambda: P[0, 1].loop(3),
        "trim": lambda: P[0, 1, 2, 3, 4].trim(2),
    }
    for name, fn in methods.items():
        pat = fn()
        fixtures.setdefault("methods", {})[name] = {
            "data": ser(pat),
            "values": sample_index(pat, 8),
            "len": len(pat),
        }

    scale_cases = {
        "major_oct5_deg0": lambda: midi(Scale.major, 5, 0),
        "major_oct5_deg7": lambda: midi(Scale.major, 5, 7),
        "major_oct5_deg1_5": lambda: midi(Scale.major, 5, 1.5),
        "minor_oct4_deg0": lambda: midi(Scale.minor, 4, 0),
        "chromatic_oct4_deg3": lambda: midi(Scale.chromatic, 4, 3),
        "major_root_d": lambda: midi(Scale.major, 5, 0, 2),
    }
    for name, fn in scale_cases.items():
        fixtures.setdefault("scale", {})[name] = fn()

    fixtures["scale"]["definitions"] = {
        "major": list(Scale.major),
        "minor": list(Scale.minor),
        "chromatic": list(Scale.chromatic),
        "majorPentatonic": list(Scale.majorPentatonic),
        "minorPentatonic": list(Scale.minorPentatonic),
    }
    fixtures["scale"]["freq"] = {
        "midiToFreq69": miditofreq(69),
        "midiToFreq60": miditofreq(60),
    }
    fixtures["scale"]["roots"] = {
        name: int(Root.default(name))
        for name in ["C", "C#", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
    }

    play_strings = {
        "plain": "x-o-",
        "nested": "x(xo)-",
        "square": "x[--]o-",
        "curly": "x{-o}",
        "angle": "x<xo>-",
        "sole_round": "(xo)",
        "sole_angle": "<xo>",
        "layered_angles": "<x><o>",
        "layered_complex": "<x ><  o[ o]>< -(-=)>",
        "angle_context": "a<x o>b",
    }
    fixtures["playstrings"] = {
        name: {
            "raw": ser(ParsePlayString(text)),
            "pattern": ser(Pattern().fromString(text)),
            "values": sample_index(Pattern().fromString(text), 8),
        }
        for name, text in play_strings.items()
    }

    return fixtures


if __name__ == "__main__":
    out = ROOT / "tools" / "fixtures" / "foxdot-fixtures.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(collect(), indent=2, sort_keys=True) + "\n")
    print(f"wrote {out.relative_to(ROOT)}")
