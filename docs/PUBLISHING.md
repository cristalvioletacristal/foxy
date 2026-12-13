# Publishing Foxy

How Foxy is published: the Git remote on GitHub, the npm package, and what
has to be true before either.

**Status: the repository is published on GitHub; the npm package does not
exist yet.** `main` and the release tags are pushed, and the work is tracked
in GitHub issues. Everything below about npm is the runbook for the day it
happens — see [When to publish](#when-to-publish) for the trigger.

## Where things live

| Thing | Location |
| --- | --- |
| Repository | <https://github.com/cristalvioletacristal/foxy> |
| npm package | `foxy-live` (to be published; <https://www.npmjs.com/package/foxy-live>) |
| Licence | AGPL-3.0-or-later (`LICENSE`) |
| Editor host | webdron, extended by a patch series — see [`patches/webdron/README.md`](../patches/webdron/README.md) |

`foxy` itself is taken on npm (an unrelated proxy tool), so the package is
planned as `foxy-live`. The repository keeps the shorter name, and the npm
`repository` field is what links the two.

Until the package exists, install from the repository:

```bash
npm install --allow-git=all github:cristalvioletacristal/foxy
```

npm 12 disables git dependencies by default (`EALLOWGIT`); `--allow-git=all`
re-enables them, or set `allow-git=root` in `.npmrc` once the dependency is
listed in your `package.json`. npm names the dependency after the package's
own `name`, so the import is `foxy-live` either way.

## The remote

The repository is already on GitHub as `cristalvioletacristal/foxy`, with
`main` and the `v0.3.0` tag pushed. `origin` points at it.

To publish a new version:

```bash
git push origin main
git push origin v0.4.0        # name the tag; --tags would push every tag you have
```

`main` is the integration branch and is always green: work lands as a pull
request from a branch, CI runs on it (Node 20, 22, 24, 26), and the release
is a tag on top of it. The changelog section for the version is the release
note; `package.json`'s `version` is bumped with it.

`--tags` pushes every tag in the repository, including any you have not
looked at yet, so name the one you mean.

Turn on the repository settings that matter:

- **Issues** — the `bugs` URL in `package.json` points there.
- **Actions** — the test workflow runs on every push.
- **Description** — "FoxDot-style live coding for JavaScript — npm: foxy-live".
  The repo is named `foxy` and the package `foxy-live`; the description is
  where that difference is explained.
- **Topics** — `live-coding`, `foxdot`, `webaudio`, `superdough`, `patterns`,
  `music`.

## When to publish

Not "when the code is ready" — it is not ready, and never will be in that
sense. Publish when one of these is true:

1. Someone other than the author asks to use it.
2. Foxy becomes a dependency of something already published (a Flok adapter,
   a webdron plugin package, a hosted demo).
3. A tutorial or workshop needs `npm install foxy-live` to work.
4. The author is ready to say "I will support this", which for many projects
   means 1.0.

Waiting costs almost nothing: the name `foxy-live` is unlikely to be squatted,
and if it ever is, the scope `@cristalvioletacristal/foxy` belongs to the
author permanently.

Nothing in this repository points at a fork of webdron any more: the
webdron support is a patch series under `patches/webdron/`, applied by
`tools/setup-webdron.sh`. A clone of Foxy is therefore self-contained.

## Continuous integration

`.github/workflows/test.yml` runs `npm test` on Node 20, 22, 24 and 26 for
every push and pull request. It needs no secrets and no install step, because
the core has no dependencies.

`npm test` is `node --test test/*.test.js` — an explicit file list on purpose.
`node --test test/` (a directory) stopped meaning "search this directory" in
Node 22 and fails with `Cannot find module .../test`, which is what broke the
first public CI run on Node 22 and 24.

The webdron smoke test is **not** in CI on purpose: it needs a browser with an
audio device and a patched webdron checkout, and a headless pass only proves
wiring. Run it by hand before a release.

## Release checklist

1. `npm test` — 155 tests, 0 fail.
2. `npm run test:webdron` — needs the webdron dev server and Chromium.
   Wiring evidence only; the audible check stays human.
3. Update `CHANGELOG.md`: fold `[Unreleased]` into the new version, and bump
   `package.json`.
4. `git commit` the version bump.
5. `npm version <next-version>` — refuses a dirty tree, so it comes after the
   commit; it writes the version and creates the annotated tag.
6. `git push origin main` then `git push origin v<next-version>` (name the tag —
   do not use `--tags`).
7. `npm publish` (after `npm login`). `publishConfig.access` is already
   `public`, so no extra flag is needed.

To publish with a provenance attestation instead of a plain upload, run
`npm publish --provenance` from a GitHub Actions job with
`permissions: id-token: write` and an `NPM_TOKEN` repository secret. That
binds the tarball to the workflow run; it is optional and can be added later
without changing the package.

Publish once, not repeatedly: every `package@version` you publish is consumed
permanently. A version can be unpublished within the first 72 hours provided
nothing depends on it; after that only if it has no dependents, under 300
downloads in the last week, and a single maintainer. Do not publish
placeholder versions to reserve a name — they spend a version number and
clutter the search results.

## What ships on npm

`package.json` sets `"files": ["src/"]`, so the tarball contains the
library source and nothing else — no test suite, no fixtures, no journal,
no vendored checkouts. The package ships ESM source as it does today; there
is no build step and no type definitions yet.

`"sideEffects": ["./src/patterns/playstring.js"]` is deliberate: that
module registers Foxy's play-string parser when it is loaded, so bundlers
must keep it.

Imports in the published package are internal to `src/`; there are no
runtime dependencies and no build-time dependencies.

## Versioning

SemVer, pre-1.0 but treated as 1.0 rules:

- **patch** — bug fixes with the same external behaviour.
- **minor** — additive: new API, new option, new capability.
- **major** — anything a consumer could depend on changing: removed or
  renamed API, changed defaults, stricter validation.

The package name is part of the public contract on npm; changing it is a
major event for consumers even though the repository name is not.

## Licence notes

- Foxy is AGPL-3.0-or-later; `LICENSE` carries the full text.
- `tools/fixtures/foxdot-fixtures.json` is derived from FoxDot
  (CC BY-SA 4.0) — attribution is in `tools/fixtures/README.md`.
- webdron is AGPL-3.0-or-later as well, so the editor integration is
  licence-compatible. Its own licence travels with the webdron checkout.
