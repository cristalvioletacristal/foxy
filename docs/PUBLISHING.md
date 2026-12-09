# Publishing Foxy

How Foxy is published: the git remote on Codeberg, the npm package, and
what has to be true before either.

## Where things live

| Thing | Location |
| --- | --- |
| Repository | <https://codeberg.org/violeta/foxy> |
| npm package | `foxy-live` (to be published; <https://www.npmjs.com/package/foxy-live>) |
| Licence | AGPL-3.0-or-later (`LICENSE`) |
| Editor host | webdron, extended by a patch series — see [`patches/webdron/README.md`](../patches/webdron/README.md) |

`foxy` itself is taken on npm (an unrelated proxy tool), so the package is
published as `foxy-live`. The repository keeps the shorter name.

## First push

The repository has no remote yet. Create the empty repository on Codeberg
first (no README, no licence — the history comes from here), then:

```bash
git remote add origin https://codeberg.org/violeta/foxy.git
git push -u origin main
```

Tags and releases are pushed with the branch:

```bash
git tag -a v0.3.0 -m "v0.3.0"
git push origin main --tags
```

Nothing in this repository points at a fork of webdron any more: the
webdron support is a patch series under `patches/webdron/`, applied by
`tools/setup-webdron.sh`. A clone of Foxy is therefore self-contained.

## Release checklist

1. `npm test` — 140 tests, 0 fail.
2. `npm run test:webdron` — needs the webdron dev server and Chromium.
   Wiring evidence only; the audible check stays human.
3. Update `CHANGELOG.md`: fold `[Unreleased]` into the new version, and bump
   `package.json`.
4. `git commit` the version bump.
5. `npm version 0.3.0` — refuses a dirty tree, so it comes after the commit;
   it writes the version and creates the annotated tag.
6. `git push origin main --tags`.
7. `npm publish` (after `npm login`). `publishConfig.access` is already
   `public`, so no extra flag is needed.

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
