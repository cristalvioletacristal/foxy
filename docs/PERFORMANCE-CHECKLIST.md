# Performance checklist

Practical checklist for running Foxy live in webdron. Written for a non-expert performer.

Related: [WEBDRON-INTEGRATION.md](WEBDRON-INTEGRATION.md), [LIVECODING.md](LIVECODING.md), [ROADMAP.md](ROADMAP.md).

## 5-minute smoke (before a session)

1. Start webdron: `tools/setup-webdron.sh`, then `cd webdron && pnpm install && pnpm build:core && pnpm dev`, open `http://localhost:3000/`.
2. **Unlock audio:** click once in the page or press a key. Browsers keep audio suspended until a real user gesture, and that gesture is what unlocks it.
3. Open the sidebar (the arrow button on the right edge of the window, or `Ctrl+B`), click the gear (**⚙**) tab and click the **foxy drums** chip under **examples**. Evaluate the whole document (`Ctrl+Shift+Enter`) or the block at the caret (`Ctrl+Enter`).
4. **Hear it:** confirm the drum pattern is audible.
5. **Edit a voice:** change the kick line (for example `p1.play("x...x...x...x...", {dur: 1/8})`) and evaluate that block again. The pattern should change without a second copy starting.
6. **Change tempo:** evaluate `foxy.setBpm(150)` (or use the **foxy controls** example). The groove should speed up without a jump/restart.
7. **Silence:** evaluate `foxy.hush()`. Sound stops.

If any step fails, use the troubleshooting section before performing.

## Panic / recovery

| Need | What to do |
| --- | --- |
| Silence everything now | Evaluate `foxy.hush()` (or the hush block in **foxy controls**). |
| Stop one voice | Evaluate `foxy.stop("p1")` (replace `p1` with the voice name). |
| Keep only one voice | Evaluate `foxy.only("p1")`. |
| Check what Foxy thinks is happening | Evaluate `foxy.status()` and look at `running`, `bpm`, `players`, `lastError`. |
| Check audio engine | Evaluate `foxy.audioStatus()` and confirm `state: "running"` and `currentTime` increasing. |
| Bad edit broke a voice | Fix the code and re-evaluate that block. The broken voice is quarantined; other voices keep playing. |
| Nothing recovers | Reload the page, click to unlock audio, load an example, evaluate again. |

## Nothing is audible

Work down this list in order:

1. **Audio unlocked/running?** Evaluate `foxy.audioStatus()`. It returns `null` until a Foxy voice has been started (a block calling `p1.play(...)`); after that expect `state: "running"` and a `currentTime` that keeps increasing. If it is not running, click the page or press a key — that gesture resumes the context — and evaluate a block again.
2. **Tab focused / device ok?** Make sure the browser tab is active and system output is not muted.
3. **Volume/gain?** Check system volume, browser tab mute, and any `amp`/gain values in the pattern.
4. **Did the code run?** Confirm the block was evaluated (Ctrl+Enter). Re-evaluate the block.
5. **Console errors?** Open browser devtools console. A JS error may have prevented evaluation; a player error is also reported by `foxy.status().lastError`.
6. **Correct name/value?** For drums use a play string like `"x.o-x.o-"` (or an explicit `"play"` synth). Each character picks a sample: `x` kick, `o` snare, `-` closed hat, `.` rest. For pitched sounds, waveform names like `saw`/`sine`/`square` work; many other Foxy synth names pass through to superdough and only sound if that backend name exists.
7. **Orbit wired?** `foxy.audioStatus()` should show an `orbit` number. webdron disables superdough's direct destination connection; Foxy routes its orbit into `masterOutput` at startup.
8. **`needs a non-empty synth name`?** webdron's compiler rewrites double-quoted strings into mini-notation before Foxy sees them. The plugin registers `p1..p9`/`foxy` as plain-string hosts, so a current checkout should not do this; on an older webdron core use single quotes (`p1.play('x.o-x.o-')`) or update the plugin and `registerPlainStringCall`.

## Edits are late or duplicated

- **Late by about a bar:** normal for a new player. New players start at the next bar by default. Use `{quantise: false}` / `"now"` only when you intentionally want an immediate start.
- **Updated voice changed late:** updates default to `"step"` (next generated step). Use `{quantise: "bar"}` when you want the swap to land on a bar boundary.
- **Duplicated sound:** do not create players outside the session. Use `foxy("name")` / `session.voice("name")` / `session.play("name", ...)` so the name maps to one stable player. Re-evaluating the same name should update, not duplicate.
- **Still feels off:** there is a small scheduling lookahead/latency trade-off. Very low latency can make timing fragile; the default is tuned for stable playback. Report the exact case if it is musically noticeable.

## Bad code / player errors

- A player error is isolated: the failing voice is quarantined and reported; the clock and other players keep running.
- Check `foxy.status()` for `lastError` and the player's `errored` state.
- Recover by fixing the block and evaluating it again. You do not need to restart the whole set.
- `foxy.hush()` is always available as a clean silence.

## Pre-show run sheet

- [ ] webdron running (`tools/setup-webdron.sh`, then `cd webdron && pnpm dev`); page loaded.
- [ ] Browser audio unlocked (click/keypress) and a block evaluated.
- [ ] `foxy.audioStatus()` shows `state: "running"` and moving `currentTime`.
- [ ] Load **foxy drums**; confirm sound.
- [ ] Re-evaluate one voice; confirm no duplicate.
- [ ] Run `foxy.setBpm(...)`; confirm no jump.
- [ ] Run `foxy.hush()`; confirm silence.
- [ ] Keep the **foxy controls** example handy for `status`, `only`, `hush`, tempo.
- [ ] Know the recovery path: fix block -> re-evaluate; if stuck -> `foxy.hush()` or reload.

## Known limitation (automated/headless check)

`npm run test:webdron` requires the webdron dev server on `localhost:3000` and Chromium. It verifies wiring (plugin installed, player identity/memoization, examples present, tempo/cps path, no page exception) but may print `schedulingVerified: false`.

Reason: headless Chromium often has no audio device and `AudioContext.currentTime` can freeze around ~0.04 s, so the test cannot prove audible scheduling. Treat `schedulingVerified: false` as "wiring passed, audible sound not verified". Always do the manual 5-minute smoke above before a performance.
