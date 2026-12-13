# TODO

Scratch list. The source of truth for status is
[`docs/ROADMAP.md`](docs/ROADMAP.md); session history is in
[`journal/`](journal/). Keep this file short and move anything durable into
those two.

## Done in v0.2

- [x] `FoxySession` (`createSession`): one long-lived clock/scheduler/player
      registry/sink, stable `player(name)`, `play/stop/hush/only/status`.
- [x] FoxDot-style timing: new players next bar; re-evaluated players keep
      phase and restart at the edit boundary; tempo changes next bar.
- [x] Beat-continuous piecewise tempo map; `clock.bpm` immediate,
      `session.setBpm` quantized; tempo-aware audio durations.
- [x] Per-player scheduler error isolation + quarantine/report policy.
- [x] Webdron Nuxt plugin bound to superdough + live `cps`; `foxy()`/`p1..p9`
      globals; `@foxy` Vite alias (no hardcoded `/@fs`).
- [x] Adapters (`createFoxyRuntime`, `createWebdronBridge`) delegate to the
      session instead of keeping duplicate registries.
- [x] Live-coding tests (identity, re-evaluation, quantization, tempo
      continuity, error isolation, lifecycle).
- [x] Review hardening: stop cancels staged edits, `only()` silences foreign
      scheduler players, quarantine keeps the definition, past tempo beats throw,
      sink latency follows the clock, smoke test requires `setcps`.
- [x] In-editor test path: `foxy drums`, `foxy live set`, `foxy synth` and
      `foxy controls` examples auto-discovered by webdron (Settings → examples).
- [x] Audible in webdron: the plugin reserves a superdough orbit and routes it
      into `masterOutput`. Confirmed by ear in a real browser.
- [x] Play strings survive webdron's compiler: `registerPlainStringCall()`
      keeps `p1.play("x.o-x.o-")` literal instead of mini-notation.
- [x] `.` as a rest; `p1..p9` as voice labels in examples and docs.
- [x] Smoke test evaluates an example through the real editor/compiler.

## Next (integration)

- [ ] Rehearse a full set in one browser session: several voices, tempo change,
      `only`, `hush`, and edits mid-groove.
- [ ] Publish `foxy-live` to npm — deferred on purpose. Publish when a
      consumer exists (see `docs/PUBLISHING.md`), not before.
- [ ] Watch the GitHub Actions badge: the first public run failed on Node 22
      and 24 because `node --test test/` no longer means "search this
      directory" there. The test script now names the files explicitly.
- [ ] Propose the two webdron core patches upstream (orbit counter export,
      `registerPlainStringCall`) so the website-side patch is all that is
      left to fork.
- [x] Strudel phase/transport lock: Foxy's clock is anchored to the host's cycle
      origin when the transport is running (ADR 0005, `new Clock({origin})`);
      tempo sync alone was not enough. Re-locking after a transport restart is
      still open (it needs a session-level cursor rebase).
- [ ] Pitched synth mapping: define how Foxy synth names (`pads`, etc.) map to
      webdron/superdough synths or webdron graph nodes.
- [ ] Validate a full webdron set: multiple Foxy voices alongside `sd()`,
      tempo changes, re-evaluation under load, browser reload. (Foxy alone is
      confirmed audible; the `sd()` + Foxy mix is not.)
- [ ] Decide whether the Foxy plugin should ship in the webdron fork, as an
      installable Foxy host package, or as a patch series applied by
      `tools/setup-webdron.sh` (today's answer).

## Foxy core / API

- [ ] Expand `DEFAULT_PLAY_SAMPLE_MAP` with verified FoxDot→Dirt mappings
      (document provenance).
- [ ] Add `sample`/`n` default behavior options (e.g. fixed bank index, random
      policy) with tests.
- [ ] Package metadata: types (`.d.ts` or JSDoc TS), release notes.
- [ ] Consider a plugin/extension seam for hosts that do not use superdough.

## Flok

- [ ] Design Flok adapter surface (standalone Foxy, no webdron dependency):
      init, `play/stop`, tempo sync, evaluation sandbox expectations.
- [ ] Provide a browser ESM bundle/import path Flok can load.
- [ ] Test Foxy inside a Flok session (real audio).

## Validation

- [ ] Manual: Foxy pattern playing alongside webdron `sd()` in the same session
      (tempo matched).
- [ ] Manual: Foxy in Flok session.
- [x] Automated: live-coding gate in `test/livecoding.test.js`.
- [x] Automated: keep FoxDot oracle fixtures green (`npm test`).
