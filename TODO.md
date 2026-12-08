# TODO

## Next (integration)

- [ ] Webdron real integration: expose a proper in-webdron Foxy test path (not only `/@fs` demo), e.g. a dev command/panel or documented console API that uses webdron's loaded `ac` + `superdough` + `getCps()` and can run alongside `sd()`.
- [ ] Phase/transport alignment: decide and implement sync depth.
  - [ ] Tempo sync is done (shared AudioContext + cps/bpm mapping).
  - [ ] Evaluate Strudel-cycle/phase lock options: drive Foxy from webdron scheduler, or compile Foxy patterns into Strudel patterns/haps.
- [ ] Pitched synth mapping: define how Foxy synth names (`pads`, etc.) map to webdron/superdough synths or webdron graph nodes.

## Foxy core / API

- [ ] Expand `DEFAULT_PLAY_SAMPLE_MAP` with verified FoxDot->Dirt mappings (document provenance).
- [ ] Add `sample`/`n` default behavior options (e.g. fixed bank index, random policy) with tests.
- [ ] Package metadata: `exports` for sinks, README install/usage, types (`.d.ts` or JSDoc TS), versioning/release notes.
- [ ] Consider small "livecoding ergonomics" helpers (`p()` registry/factory, stop-all, hush) without breaking standalone design.

## Flok

- [ ] Design Flok adapter surface (standalone Foxy, no webdron dependency): init, `play/stop`, tempo sync, evaluation sandbox expectations.
- [ ] Provide a browser ESM bundle/import path Flok can load.
- [ ] Test Foxy inside a Flok session (real audio).

## Validation

- [ ] Manual: Foxy pattern playing alongside webdron `sd()` in the same session (tempo matched).
- [ ] Manual: Foxy in Flok session.
- [ ] Automated: keep FoxDot oracle fixtures green (`npm test`).
