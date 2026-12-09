# Cleanup and loose ends

| Item | State | Note |
| --- | --- | --- |
| `-` as a rest | **Closed: not doing it** | FoxDot rests on `-`, but superdough maps it to the closed hat. Making it a rest broke `p3` in the webdron example (0 events). Documented as a deliberate difference in `docs/FOXDOT-PARITY.md`. |
| Manual audible check | **Open** | Headless smoke proves wiring only. Rehearse in a real browser. |
| `setInterval` scheduler | **Open** | A long stall still drops the missed steps instead of catching up. |
| 250 ms `cps` polling | **Open** | A drifting tempo source can append one tempo segment per poll and re-anchor the map. |
| Stale `webdron/` checkout | Known | `patches/webdron/` is the source of truth; `tools/setup-webdron.sh` rebuilds it. |
