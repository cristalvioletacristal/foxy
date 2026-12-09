# Loose ends

Things left open, undone, or deliberately not decided in this session.

## 1. The manual audible check for v0.4 is still owed

The v0.3 manual check (real browser, sound on) is recorded as passed. The v0.4
voice facade has **not** been heard by a human. The README now says so
explicitly instead of implying the old check covers the new code.

The owner did play it — that is how the instability and the phase problem were
found — but that was a report of problems, not a sign-off.

## 2. The `webdron/` checkout is older than `patches/webdron/`

The nested checkout still contains the pre-v0.4 plugin: it has its own
`normalizePlayArgs` and the old `core.connectOrbitToMaster(orbit)` call. The
patch series is the source of truth, and the series and the checkout have
drifted apart over the last sessions.

To test the current code the patched plugin file was copied into the checkout,
the smoke was run, and the file was restored — the checkout is clean
(`git -C webdron status` empty).

Rebuild when it is needed:

```bash
mv webdron webdron.bak
tools/setup-webdron.sh
cd webdron && pnpm install && pnpm build:core && pnpm dev
```

`webdron.bak` keeps the old checkout and its local commits (`7049821` and
friends). Those commits are the *old* history of the webdron fork that the patch
series replaced; the series does not contain them, and the series is what should
survive. Decide whether to keep the old checkout for reference or delete it.

## 3. The version bump

`CHANGELOG.md` has an `[Unreleased]` section that now describes v0.4 and says
"Target: 0.4.0". `package.json` is still `0.3.0`, and the docs are labelled
"v0.4 (unreleased)".

Do not bump until the audio-architecture decision is made: the redesign in
[CURRENT-STATE.md](CURRENT-STATE.md#task-list-for-the-next-session) task 3 would
change the public API again, and pre-1.0 it is much cheaper to do both at once.

## 4. The tempo map has no upper bound on segments

`Clock._segments` grows by one entry per tempo change and is only ever scanned
linearly. Today the webdron plugin's tempo source is steady, so it stays at one
segment; a drifting source (or `setcps` used while Foxy plays) grows it without
limit. Worth a guard (collapse or cap segments) if Foxy keeps its own clock.

## 5. `session.voice` returns a frozen facade

`Object.freeze(voice)` keeps the handle immutable, which is right for a live
handle, but it also means a host cannot monkey-patch a method for a test. If a
host ever needs to, the facade should be built by the host rather than by the
session.

## 6. The `foxy` facade in the webdron plugin is not the same object as `session.voice`

The plugin's `foxy(name)` is an asynchronous proxy: the session does not exist
until webdron's audio is running, so calls are queued and replayed afterwards.
Its cache of proxies is not a player registry — every call resolves to
`session.voice(key)` — but it is still a per-name map that exists outside the
session, which is the kind of thing `AGENTS.md` warns about. If the redesign
lands, this proxy probably disappears with it.

## 7. Untouched by this session, still true

- No Strudel cycle/phase lock between Foxy's scheduler and webdron's.
- Pitched synth names pass through to superdough as `s`; only webdron's
  registered waveforms sound.
- No packaged build, no type definitions, no Flok adapter.
- The unmerged `foxdot-style-sugar` branch still overlaps with the play-string
  short form; see the 2026-12-09 audio-and-compiler entry's
  `CLEANUP.md#2a-unmerged-branch-foxdot-style-sugar`.
