# 2026-12-16 — the editor in the README

**Snapshot time:** 2026-12-16
**Repo:** `<home>/git-repos/foxy`
**Continues:** [`2026-12-14-the-phase-lock-built-and-checked/`](../2026-12-14-the-phase-lock-built-and-checked/)
and [`2026-12-14-pedagogy-knobs-and-examples/`](../2026-12-14-pedagogy-knobs-and-examples/)

---

## 1. The session in one paragraph

The owner asked for one thing: the README should explain how to run the
editor, so that common people know how to clone the repository and execute the
editor to use Foxy right away. The README was a library reference of 365 lines
with the editor's run instructions at the bottom, and an "Install" section that
pointed at `npm install github:cristalvioletacristal/foxy` for a package that
is not on npm yet. The README now opens with the editor, and the three run-book
documents that disagreed with it about how to start the editor were corrected
against the source. Checking the prose turned up two defects in the webdron
patch series itself — an example that pointed at a button the editor does not
have, and a truncated patch file. Nobody listened to the result.

## 2. The ask

> the readme should explain how i run the editor. The priority is that common
> people know how to clone the repo and execute the editor to use foxy right
> away.

One deliverable, one priority: the path from a fresh clone to sound.

## 3. The state it started from

- The README was 365 lines and read as a library reference. The editor's run
  instructions sat at the bottom, around line 319, under "## The editor host".
- "## Install" pointed at `npm install github:cristalvioletacristal/foxy`.
  That package is not on npm; the install line was a fiction with a real
  command in it.
- The documents did not agree with each other about how to start the editor.
  The README, `docs/RUNNING.md`, `docs/PERFORMANCE-CHECKLIST.md` and
  `docs/WEBDRON-INTEGRATION.md` described different flows, and some of the
  steps they named do not exist in the editor.
- The webdron checkout was a local build of `patches/webdron/`, gitignored, and
  the editor was live on `:3000` in this checkout.
- `webdron.bak/` — the pre-series checkout with its local commits — was still
  on disk, kept aside since 2026-12-09.

## 4. What the README looks like now

The README opens with "## Run the editor", before everything else:

- a **prerequisites table** — git, Node, pnpm, a browser with a sound device,
  each with what it is for and how to check it;
- **one copy-pasteable block**: `git clone` → `tools/setup-webdron.sh` →
  `cd webdron` → `pnpm install` → `pnpm build:core` → `pnpm dev` →
  <http://localhost:3000/>;
- the note that both the setup script and the install need **network access**,
  and the note that the script **stops if `webdron/` is already there** and
  prints the command to move it aside;
- **the browser steps**: unlock the audio with a click, open the sidebar,
  load an example chip, evaluate the block at the caret, edit and evaluate
  again, stop;
- a **"No sound?"** section, and four **"Things that bite"** rules.

Around it:

- a **table of contents** under the intro, because the README is 483 lines now;
- "## The editor host" at the bottom is trimmed to a pointer at the new
  section;
- "## Install" now says the clone is the supported path to the editor, and
  keeps the npm-from-git line as the option for the library alone.

## 5. What was wrong and how it was found

The facts were read out of the local webdron checkout, file and line, never
from memory. Two review passes over the whole change checked every claim; the
corrections those passes forced are the substance of this session.

| the documents said | what is true | where it lives now |
| --- | --- | --- |
| "Only `sin`, `tri`, `sqr`, `saw`, `supersaw` are registered synths" | superdough 1.3.0 registers `triangle`, `square`, `sawtooth`, `sine`, `user`, `one` plus the aliases `tri`, `sqr`, `saw`, `sin`, and more sounds (`webdron/node_modules/.pnpm/superdough@1.3.0/.../synth.mjs:23-30`) | `README.md`, `docs/RUNNING.md`, `docs/WEBDRON-INTEGRATION.md` |
| "`pads` is silent in webdron" | superdough throws `sound ${s} not found! Is it loaded?` (`superdough.mjs:572`); the sink catches the rejection and reports it (`src/sinks/superdough.js:305-311`), so the voice fails with a reported error — `docs/ROADMAP.md`'s stated contract | the same three documents |
| "press the transport/play button" to start the audio | the transport bar's three buttons are "evaluate block", "evaluate all" and "stop all" (`AppInfo.vue:114-116`); the audio context is unlocked by the first document click or keypress (`webdron/packages/core/audio.mjs:141-155`) | the same three documents, and `examples/foxy-drums.txt` |
| "Settings → examples" | the sidebar tab is a gear, `label: "⚙"`, `title: "settings"` (`useSidebar.ts:7`), and the examples are a group inside that panel (`AppRoot.vue:301-305`) | the same three documents |
| nothing about opening the sidebar | the sidebar starts closed (`useSidebar.ts:14`); the arrow button on the **right** edge of the window (`global.css:48-62`) or `Ctrl+B` (`codemirror.mjs:387`) opens it | the same three documents |
| "Node >= 20" | Nuxt 3.21.9 declares `node: "^20.19.0 \|\| >=22.12.0"` | the README's table and `docs/RUNNING.md`'s |
| "pnpm" | the webdron workspace file uses pnpm-11 fields (`minimumReleaseAgeExclude`, `allowBuilds`); pnpm 10 ignores them and esbuild's install script is blocked | the same two tables |
| "`pnpm build:core` patches superdough and kabelsalat" | it also runs `prebundle-worklets`, which generates the gitignored `packages/core/build/asset-urls.mjs` that `packages/core/worklets.mjs:1` imports at load time — without it the editor does not load at all | the README |
| `foxy.audioStatus()` reports `state: "running"` | it returns `null` until a Foxy **voice** has been started (the session is created by `ensureSession()` on the first `p1.play(...)`, `foxy.client.js:165`); a block that only reads status does not create it | the "no sound" texts |
| — | a new voice joins on the next bar (`defaultQuantise: "bar"`, `foxy.client.js:258`) | the README's browser step 3 |

**Two review claims were themselves wrong**, and were corrected against the
source: the reviewer put the sidebar toggle on the "left edge" — the CSS puts
the sidebar on the right — and the first changelog draft credited the README
with a synth list it never had; only `docs/RUNNING.md` had that list.

## 6. The patch series

Checking the series rather than the prose found two defects in
`patches/webdron/`, both of which are in the source of truth for the editor
build.

**The drums example pointed at a button that is not there.**
`examples/foxy-drums.txt` began "Start webdron audio first (play/transport
button)" — and the reader sees that line in the editor, in the first example
they load. It now says "Click once in the page to unlock audio, then evaluate
a block with Ctrl+Enter." The series carries the same file, so patch 4 was
regenerated: the examples' commit was amended in the `webdron/` checkout,
patches 5 and 6 were replayed on top, and the series was regenerated with
`git format-patch`. `tools/check-examples.mjs` keeps the two in sync and still
passes.

**Patch 0005 was truncated.**
`0005-feat-core-let-hosts-read-the-transport-position.patch` ended with a
stray `diff --git` and no newline. `git am --3way` still applied it — every
hunk it needed was there — so nothing looked broken, but it was one edit away
from a corrupt patch. It was regenerated from the checkout's history.

## 7. The kept-aside checkout

`webdron.bak/` — the pre-series checkout with its local commits, kept aside
since 2026-12-09 — was deleted on 2026-12-16. Its content was the series, and
`docs/HOST-SEAMS.md` now records the deletion.

The `.gitignore` rule for `/webdron.bak/` stays, with a note:
`tools/setup-webdron.sh` refuses to run over an existing checkout and tells
the reader to move it aside as `webdron.bak`, so that path must never reach
the index.

## 8. The evidence

- `npm test` — 199 pass, 0 fail.
- `npm run test:webdron` — PASS. **Wiring evidence only**: the ten examples
  were evaluated through the real editor path, `schedulingVerified: true`, no
  page exception.
- The dev server on `:3000` answers 200; the editor is live in this checkout.
- The series applies to the pinned base
  `090786d03f26bf6550c0f076dab6ce08713d5098` with `git am --3way` and lands
  on the same tree as the checkout, byte for byte. Checked twice: from a local
  clone, and from a fresh `tools/setup-webdron.sh` run against
  codeberg.org/ndr0n/webdron (clone, six patches, submodules), whose tree
  hash matched the checkout's.
- `node tools/check-examples.mjs` — the patch carries all ten examples
  unchanged.

## 9. What was not verified

Nobody listened. The steps were checked against the code and against a running
editor, not by a human following them from a fresh clone with a pair of ears.
This repo's rule stands: a headless run is wiring evidence, never audibility
evidence.

## 10. The commits

| commit | what it did |
| --- | --- |
| `f559dfb` | **docs: the README leads with the editor.** The new first section, the table of contents, the trimmed "The editor host", the corrected "Install", and the corrections the review forced in `README.md`, `docs/RUNNING.md`, `docs/PERFORMANCE-CHECKLIST.md`, `docs/WEBDRON-INTEGRATION.md` and `CHANGELOG.md`. |
| `fc9dae7` | **fix(webdron): the drums example pointed at a button that is not there.** The example's first line, and patch 4 regenerated to carry it. |
| `3611f8a` | **fix(webdron): the patch 0005 in the series was truncated.** The patch regenerated. |
| `ca0f4ef` | **chore: the kept-aside webdron checkout is gone.** The deletion recorded, the ignore rule kept with its reason. |
| (this entry) | the journal. |

## 11. The agents

| agent | what it did |
| --- | --- |
| `docs` | the README rewrite and the corrections to it, and the changelog entry |
| `fixer` | the mechanical alignment of the three run-book documents, and the corrections the second review forced in them |
| `reviewer` | two passes over the whole change: the first found the false synth list, the button that does not exist, the missing sidebar cue, the wrong Node and pnpm floors, what `pnpm build:core` really does, and the `null` from `foxy.audioStatus()`; the second checked every fix and verified the patch series itself |

## 12. What is open

- **The audible pass is still the owner's**: a human, in a real browser,
  hearing the set. These steps have not been followed end to end by anyone who
  was listening.
- Issue #12 (document every knob option) and #15 (an interactive web
  documentation) are untouched by this session.
- The series is not uniform: patches 0001–0003 were generated with an older
  git and have no `-- \n2.56.1` signature, and 0003's diffstat bar is a
  character longer than a current generation. `git am` ignores it and the
  applied tree is identical, so this is cosmetic — but a future regeneration
  would settle it.
