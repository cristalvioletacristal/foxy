# Technical Notes (for the next agent)

Companion to [README.md](README.md). Facts that are easy to forget and were
expensive to learn.

## Why the reduced webdron delta is smaller

The original eight local commits added 402 lines. Two of them were avoidable:

- `connectOrbitToMaster(n)` in `packages/core/audio.mjs` was new code, but
  upstream already exports what it needs: `sdcontroller` and `masterOutput`
  are exported from `audio.mjs`, and `kinds.mjs` shows the pattern path doing
  `const orbit = sdcontroller.getOrbit(live.orbit); orbit.output.connect(...)`.
  The plugin can do that itself.
- The orbit counter was moved from `kinds.mjs` into `audio.mjs` so both could
  share it. That move is unnecessary: `kinds.mjs` can export the counter it
  already keeps, and the plugin takes a number from it.

Result: patch 1 is `packages/core/kinds.mjs` (+5/-2) and one export line in
`packages/core/index.mjs`; patch 2 is `packages/core/compile.mjs` (+33/-9),
its export line, and a unit test.

**The rule that came out of this:** a core patch must leave webdron's core
loadable *on its own*. `packages/core/index.mjs` re-exports names, so

```
export {registerPlainStringCall} from "./compile.mjs";
```

in patch 1 breaks `import("@webdron/core")` until patch 2 lands:

```
SyntaxError: The requested module './compile.mjs' does not provide an export named 'registerPlainStringCall'
```

Check it from inside a webdron checkout:

```bash
cd webdron
git am ../patches/webdron/0001-*.patch
node -e "import('./packages/core/index.mjs').then(() => console.log('core loads'))"
```

(The import needs `pnpm build:core` first: `packages/core/build/asset-urls.mjs`
and `packages/core/jsdoc/docs.json` are build outputs, and the kabelsalat
step rewrites a file under `node_modules/`. Without them the import fails
for unrelated reasons and hides the real error.)

## The example chip needs a mounted editor

webdron's example chip (`packages/website/components/AppExamples.vue`) inserts
its text into the editor:

```js
if (editor?.cm) {
    editor.cm.dispatch({changes: {from: 0, to: editor.cm.state.doc.length, insert: example.code}});
}
```

`editor.cm` is assigned in the `webdronEditor` constructor, but `setEditor()`
only runs after the **async** `initializeEditor()` (which awaits
`getStateFromHash()`). On a cold start the chip's click lands before that and
silently does nothing — the document stays empty.

Consequences for anything that drives the editor:

- Click the chip **until** the text appears in a `.cm-content` pane.
- Focus the pane that *contains* the example, not the first pane — the site
  has several editors.
- The dispatch replaces the whole document, so repeated clicks are
  idempotent; they cannot duplicate text.

## Two module instances look exactly like a broken patch

The reduced delta appeared to break webdron: the compiled-example check failed,
`p3` never appeared, the editor stayed empty. The cause was **not** the patch.

In the scratch checkout I had symlinked `node_modules` from the user's
checkout. pnpm's workspace links then resolved `@webdron/core` to *that*
checkout's `packages/core`, while the component's relative import
(`../../core/editor.mjs`) resolved to the scratch copy. Two `host.mjs`
instances, two `editor` objects — the chip's handler saw an `editor` whose
`cm` was never set.

The tell: `window.webdronSetCode(...)` inserted text fine (it uses the
app's instance) while the chip did nothing (it uses the component's).

**Lesson:** in a scratch checkout, do a real `pnpm install` — the store is warm
and it takes seconds — and never symlink another checkout's `node_modules`.
Verify a reduced delta against a *faithful* build before believing it.

## npm names a git dependency after the package, not the repo

```bash
npm install --allow-git=all github:cristalvioletacristal/foxy
```

adds `"foxy-live": "github:..."` to the consumer's `package.json`, because the
dependency key comes from the installed package's own `name` field. So the
import in the docs stays `foxy-live` even before the package is published.
Verified against the real GitHub URL, not just a local path.

npm 12 refuses git dependencies by default (`EALLOWGIT`), so the flag is
needed; `allow-git=root` in `.npmrc` is enough once the dependency is listed
in the consumer's `package.json`.

## npm versions are permanent

From the npm unpublish policy:

- Within 72 hours of publishing, a package can be unpublished if nothing
  depends on it.
- After that, only if it has no dependents, **fewer than 300 downloads in the
  last week**, and a single maintainer.
- `package@version` can never be reused, even after unpublishing; unpublish
  cannot be undone; a fully unpublished name is blocked for 24 hours.
- Otherwise the option is `npm deprecate`.

That is why publishing is deferred here rather than used as a placeholder:
`foxy-live` costs nothing to hold, and a scope
(`@cristalvioletacristal/foxy`) is the fallback if the unscoped name is ever
taken.

## Codeberg's rules, in their own words

The motion (July 2026, 358–144) amends the terms of use to prohibit
"vibe-coded projects". Their guidance:

- *Unlikely affected:* active communities, significant pre-LLM history,
  incidental LLM contributions from others.
- *Likely tolerated:* side projects and experiments that use very few
  resources.
- *Might no longer be welcome:* projects created by LLM agents autonomously,
  **projects written and maintained with heavy use of LLMs**, resource use out
  of proportion to the people involved, LLM-ecosystem tooling.

No mass deletion is planned; moderation is case by case. GitHub has no
restriction on AI-authored code. Its related policy is the separate
"Synthetic Media and AI Tools" document (about deceptive content, not
authorship), and GitHub sells Copilot.

## What npm actually shipped

What each layer does, measured:

| configuration | tarball | unpacked | files |
| --- | --- | --- | --- |
| as committed (`files: ["src/"]`) | 38 kB | 129 kB | **14** |
| `files` removed, `.gitignore` kept | 154 kB | 497 kB | 81 |
| `files` **and** the checkout lines removed from `.gitignore` | 44 MB | 82 MB | 2134 |

So the `files` allowlist is what keeps the test suite, docs, journal and
agent skills out of the tarball; the ~81 MB figure additionally needs the
`.gitignore` checkout exclusions to be absent, because npm honours
`.gitignore` only when there is no `.npmignore`. Adding an `.npmignore`
would disable that and re-admit the checkouts — which is why the repository
has none. `npm pack --dry-run` is the check.

## The one thing a headless run cannot tell you

`schedulingVerified: true` means events were emitted and the orbit was routed.
It does not mean anything was audible: headless Chromium can report a running
`AudioContext` whose `currentTime` never advances when there is no audio
device. The manual check (real browser, real speakers) is the only proof, and
it was done by the author on 2026-12-09.
