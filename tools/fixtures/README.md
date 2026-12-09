# Fixtures

`foxdot-fixtures.json` holds pattern, play-string, scale and `midi()`
behaviour extracted from [FoxDot](https://github.com/Qirky/FoxDot), so the
test suite can compare Foxy against the original semantics instead of
against our own expectations.

## Provenance

| | |
| --- | --- |
| Source | FoxDot, <https://github.com/Qirky/FoxDot> |
| Revision | `affae587ab7b2a5f93102302254de16dd72d4c50` (`master`) |
| Licence | Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0) — `FoxDot/LICENSE` |
| Extracted with | `python3 tools/extract-fixtures.py` |

CC BY-SA 4.0 is one-way compatible with GPLv3 and later, so this material
can be redistributed inside this AGPL-licensed project provided the
attribution above is kept and share-alike terms are respected for the
fixtures themselves.

FoxDot is not vendored in this repository. To regenerate the fixtures, clone
it next to the repository and run the script:

```bash
git clone https://github.com/Qirky/FoxDot.git FoxDot
python3 tools/extract-fixtures.py
```

The script only reads `FoxDot/`; it writes `tools/fixtures/foxdot-fixtures.json`.
