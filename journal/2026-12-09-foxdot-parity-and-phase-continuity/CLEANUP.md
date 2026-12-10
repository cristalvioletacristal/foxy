# Cleanup and loose ends

| Item | State | Note |
| --- | --- | --- |
| `-` as a rest | **Closed: not doing it** | FoxDot rests on `-`, but superdough maps it to the closed hat. Making it a rest broke `p3` in the webdron example (0 events). Documented as a deliberate difference in `docs/FOXDOT-PARITY.md`. |
| Manual audible check | **Open** | Headless smoke proves wiring only. Rehearse in a real browser. |
| `setInterval` scheduler | **Closed** | The scheduler is pumped by the host's audio-thread clock (`onClockTick`), which the browser never throttles, and a step may be late by at most its own length (ADR 0004). A long stall still skips the missed steps — those notes cannot be played late — but the stall itself no longer comes from a throttled timer. |
| 250 ms `cps` polling | **Closed** | The plugin follows the host's tempo event (`onTempoChange`), so the map is only re-anchored when the tempo really changed; the poll remains only as a fallback, and it is released on dispose (ADR 0004). |
| Stale `webdron/` checkout | **Closed** | `webdron/` is now rebuilt from `patches/webdron/` with `tools/setup-webdron.sh`; the series is the only source of truth. |
| `webdron.bak/` backup | **Open** | Keep or delete the old checkout? ~490 MB (mostly `node_modules`); its git history is 12 MB. |
