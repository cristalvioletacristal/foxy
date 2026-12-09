# Cleanup and loose-ends audit

Everything this session left behind, and what happened to it. Written so the
session can be closed without re-reading the whole conversation.

## 1. Scratch material (deliberately not committed)

| Path | What it was | Disposition |
| --- | --- | --- |
| `/tmp/opencode/webdron-v2/` | scratch clone of upstream webdron where the reduced delta was built and the patch series generated | Disposable. The series it produced is the source of truth now. |
| `/tmp/opencode/webdron-patches*/` | `git format-patch` output | Superseded by `patches/webdron/` in the repository. |
| `/tmp/opencode/webdron-setup-test*/` | checkouts built by `setup-webdron.sh` to prove the script works | Disposable; one of them was used for the final smoke run. |
| `/tmp/opencode/patch1-check/` | pristine checkout used to prove that patch 1 alone breaks webdron's core | Disposable; the proof is recorded in [TECHNICAL-NOTES.md](TECHNICAL-NOTES.md). |
| `/tmp/opencode/diag.mjs` | patched copy of the smoke script used to debug the chip race | Disposable; the fix is in `tools/webdron-smoke.mjs`. |
| `/tmp/opencode/npm-git-check/` | throwaway package used to check how npm names a git dependency | Disposable. |
| `/tmp/opencode/allowgit-check/` | throwaway consumer used to check npm 12's `EALLOWGIT` behaviour | Disposable. |

All of it lives under `/tmp/opencode/`, never in the repository. No dev server
was started by this session; the author's own webdron dev server was still
running on `:3000` when this entry was written, and it is not tracked by this
repository.

## 2. The user's own `webdron/` checkout

It is **unchanged as far as git is concerned**: still at `7049821`, no
tracked-file modifications, with the eight original local commits. (It has
been built and installed into, so `node_modules/` and the ignored build
output are present.) It is now gitignored and no longer the source of truth
for the webdron side — `patches/webdron/` is.

Two consequences worth knowing:

- The checkout and the patch series describe the same behaviour but not the
  same git history. Rebuilding the checkout with `tools/setup-webdron.sh`
  makes them identical; until then, treat the series as authoritative.
- Those eight commits exist on no remote. If webdron is ever forked for real,
  do it from the reduced series, not from this checkout.

## 3. The `v0.3.0` tag

Moved twice, both times before the push: first onto the release commit, then
onto the commit that retargets the repository to GitHub, so the published
tarball would not carry dead Codeberg URLs. The tag is now on the remote
alongside `main`.

## 4. Third-party content in the repository

`.agents/skills/` vendors eight skills from
[claude-skills-pro](https://github.com/Hahaknight/claude-skills-pro) (MIT);
`skills-lock.json` records the exact revisions. Only `geo-audit` carries its
own `LICENSE` file. The README now names the source and licence, and
`CONTRIBUTING.md` repeats it. Fine for an AGPL repository: MIT is compatible,
and the attribution is present.

`tools/fixtures/foxdot-fixtures.json` is derived from FoxDot (CC BY-SA 4.0) —
attribution and the exact revision are in `tools/fixtures/README.md`. FoxDot
is not vendored any more; it is a checkout, and the fixtures are committed.

## 5. Naming, settled

| Thing | Name | Note |
| --- | --- | --- |
| Project | Foxy | unchanged everywhere in prose and code |
| npm package | `foxy-live` (planned) | `foxy` is taken on npm by an unrelated proxy tool |
| Repository | `cristalvioletacristal/foxy` | GitHub; `package.json`'s `repository` field links the two |

The agent skill named `foxy-live` under `.opencode/skills/` is unrelated to
the npm package. Left alone.

## 6. Left to do, in order

1. **Push this session's changes.** The repository is already published
   (`cristalvioletacristal/foxy`, `main` and `v0.3.0` on the remote), but
   the fixes made in this session — the test script that works on Node 22
   and 24, the install instructions, and the corrected docs — are not yet on
   it. Until they are, the public CI badge is red and the public README
   still tells readers to install a package that does not exist.

   Then enable Issues and Actions, and set the description
   ("FoxDot-style live coding for JavaScript — npm: foxy-live") and topics.

2. **Publish to npm — deferred on purpose.** The trigger is in
   `docs/PUBLISHING.md`: a consumer, a published dependency, a tutorial, or a
   willingness to support it. Publishing early spends version numbers
   permanently for no gain.

3. **Rehearse a full set** — several voices, a tempo change mid-groove,
   `only`, `hush`, and edits under load. The only audible claim still only
   half-proven.

4. **Pitched synth mapping** — `pads` and other Foxy synth names are silent
   in webdron; only `sin`/`tri`/`sqr`/`saw`/`supersaw` are registered.

5. **Propose the two core patches upstream** to
   <https://codeberg.org/ndr0n/webdron>. Open an issue first, disclose the AI
   assistance, show the verification, keep it to 6 + 47 lines.

6. **Strudel cycle/phase lock** — tempo is synced; cycle and phase are not.

## 7. Things deliberately not done

- **No `npm publish`** — see above.
- **No webdron fork** — the patch series replaces it, and a fork can come
  later if upstream declines the core patches.
- **No `.npmignore`** — the `files` allowlist in `package.json` does that job.
- **No CI for the webdron smoke test** — it needs a browser with an audio
  device and a patched webdron checkout, and a headless pass proves wiring
  only. It stays a manual step before a release.
- **Historical journal entries were left as written** — they are snapshots.
