# Session Journal: publish preparation, webdron as a patch series, GitHub instead of Codeberg

- **Date (local):** 2026-12-09
- **Repo:** `<home>/git-repos/foxy` (git `main`), local `webdron/` checkout (gitignored)
- **Authoring context:** OpenCode agent session working with user `violeta`
- **Continues:** [`../2026-12-09-webdron-audio-and-compiler/`](../2026-12-09-webdron-audio-and-compiler/)
- **Purpose of this entry:** make Foxy publishable (ignore rules, licence, package
  metadata, documentation), remove the need for a modified webdron checkout, and
  settle where the project lives — Codeberg was ruled out by its own terms of
  use, so it moved to GitHub.

## 1. What the user asked for

Three things, in order:

1. **Prepare the project for publishing on a remote**: check the gitignore, and
   explain what to do about the altered webdron checkout.
2. **Reduce the difference between webdron's remote and local repos** while
   still supporting Foxy — "don't mess with the project".
3. **Choose a host**: Codeberg turned out to ban "vibe-coded" projects, so
   GitLab, GitHub, or something else.

And, at the end: **should it go to npm at all**, given that this is for now a
personal project.

## 2. The webdron problem, and what replaced it

The situation was: eight local commits in `webdron/` (402 added lines), and a
gitlink in Foxy pointing at a commit **that existed on no remote**. There was
no `.gitmodules` file at all, so `git submodule status` failed and a fresh
clone got three empty directories.

Three options were weighed:

| Option | Verdict |
| --- | --- |
| Keep the modified checkout | Unreproducible; unreviewable; breaks clones |
| **Patch series in this repository** | Reproducible from upstream, reviewable, no fork needed |
| Fork webdron | Possible, but the delta still needs a home |

The patch series won. `patches/webdron/` holds four patches over a pinned
upstream commit (`090786d`), and `tools/setup-webdron.sh` clones upstream,
applies them and initialises webdron's own submodule. `webdron/` is now a
gitignored local checkout; the three directories are untouched on disk.

**Verified from a pristine upstream clone**: `setup-webdron.sh` → `pnpm install`
→ `pnpm build:core` → `pnpm dev` → `npm run test:webdron` **PASS** — the
example compiled through the real editor plays (`p1`/`p2`/`p3` with 15/14/58
events), `schedulingVerified: true`, 240 bpm, 0 page exceptions.

## 3. The delta got smaller

| | before | after |
| --- | --- | --- |
| core delta | +70 | **+53** |
| total delta | +402 | **+385** |

`connectOrbitToMaster()` re-implemented what upstream already exports
(`sdcontroller.getOrbit(n).output.connect(masterOutput)`), and the orbit counter
had been moved into `audio.mjs` for no reason. Keeping it in `kinds.mjs` turns
that core change into six lines, and the compiler hook into a self-contained
patch. Both are generic enough to propose upstream as PRs.

One trap, caught by the reviewer and worth remembering: `index.mjs` re-exports
names, so a patch that exports something a *later* patch defines breaks
`import("@webdron/core")` until the whole series is applied. The original
patch 1 did exactly that and failed with

```
SyntaxError: The requested module './compile.mjs' does not provide an export named 'registerPlainStringCall'
```

The series was regenerated so each core patch stands alone, and the rule is
now written into `patches/webdron/README.md` with the one-line check.

## 4. Repository hygiene

- **`.gitignore` did not exist.** Added: dependencies, build output, logs,
  environment files, editor/OS files, scratch, OpenCode runtime state (keeping
  `.agents/` and `.opencode/{agents,commands,skills}` tracked) and the three
  optional checkouts.
- **The three gitlinks were dropped** — they resolved to nothing, and a
  gitlink is not the place for an optional checkout.
- **`LICENSE` was missing** while `package.json` declared AGPL-3.0-or-later.
  The verbatim AGPL-3.0 text is now at the root, with attribution for the
  CC-BY-SA FoxDot-derived fixtures in `tools/fixtures/README.md`.
- **Personal paths were scrubbed** from the demo, the agent command and the
  journal; the demo now derives its repository root from its own URL.

## 5. The npm package is ready, but deliberately not published

`package.json` gained the metadata a public package needs: `files: ["src/"]`
(without it npm would have packed ~81 MB of vendored checkouts — now 14 files
and 38 kB), `sideEffects` (the play-string module registers a parser when it
loads), keywords, `repository`, `homepage`, `bugs`, `publishConfig`.

The name is `foxy-live`: `foxy` is taken on npm by an unrelated proxy tool.

**It is not published, on purpose.** npm is a distribution channel with a long
memory, and nothing consumes the package yet — the webdron integration imports
`src` through a Vite alias, not from npm. The trigger for publishing is
written down in `docs/PUBLISHING.md`: a consumer, a published dependency, a
tutorial, or a willingness to support it. Until then:

```bash
npm install --allow-git=all github:cristalvioletacristal/foxy
```

npm 12 refuses git dependencies by default (`EALLOWGIT`), so the flag is
needed. npm names the dependency after the package's own `name`, so the
import stays `foxy-live` either way — verified against the real GitHub URL,
not just a local path.

## 6. Codeberg ruled itself out

Codeberg's members voted (358–144, ~50 % turnout, July 2026) to amend its
terms of use to prohibit "vibe-coded projects". Its own guidance is
nuanced — side projects using few resources are "likely tolerated in
practice", but "projects written and maintained with heavy use of LLMs" are
named as no longer welcome. Foxy sits in both buckets, and their enforcement
signal is resource use versus the humans behind it.

So the repository moved to GitHub (`cristalvioletacristal/foxy`), which has no
restriction on AI-authored code and is where the audience for a JavaScript
live-coding library already is. The `v0.3.0` tag was moved with it before the
push, so the first published tarball would not carry dead Codeberg URLs; the
repository and the tag are now on GitHub.

## 7. The webdron upstream patches are still a Codeberg matter

The two core patches would go to <https://codeberg.org/ndr0n/webdron> — a
long-standing human project whose host now excludes "vibe-coded projects".
Codeberg's own guidance says incidental LLM contributions to such a project
are unlikely affected, but their list of cases that might no longer be
welcome includes "users sending LLM contributions in violation of project's
custom policies" ([their write-up](https://blog.codeberg.org/protecting-our-floss-commons-from-llms.html)).
The plan: open an issue describing the two problems first, disclose the AI
assistance, show how the patch was verified, and keep it to 6 + 47 lines. If
it is declined, nothing breaks: the series stays local and Foxy keeps
working.

## 8. Also fixed: a race in the smoke test

The webdron example chip inserts its text into the editor's CodeMirror
instance, and the chip's handler needs `editor.cm` — set only when the editor
mounts, after the async initialisation. On a cold start the click landed
before that and inserted nothing, so the document stayed empty and the
compiled-example check failed on a perfectly good checkout. The smoke now
clicks until the example appears in a pane, then focuses that pane.

That was the cause of a long false alarm: the reduced delta looked broken
because the *scratch environment* was broken (see
[TECHNICAL-NOTES.md](TECHNICAL-NOTES.md)).
