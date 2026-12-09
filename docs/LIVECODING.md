# Foxy live-coding contract (v0.2)

**Status:** proposed. This is the contract the implementation and tests must satisfy.
**Audience:** Foxy core, webdron adapter, and anyone building an editor host.

Live coding is not "run the program once". A performer keeps one musical process
alive for the whole set and sends it **patches** by re-evaluating blocks of code.
The clock never restarts; a bad block never stops the music.

## Goal

- One long-lived session owns the clock, scheduler, players and audio sink.
- `Ctrl+Enter` re-evaluates a block against that session.
- Re-evaluating a player name **updates the same player**; it never creates a
  second scheduler entry.
- Changes land on a musical boundary, not wherever `Date.now()` happened to be.
- The clock keeps running through errors, edits, and tempo changes.

## Non-goals (v0.2)

- No JavaScript `eval`/REPL inside Foxy core. The host (webdron) evaluates code;
  Foxy exposes a session API the host calls.
- No Strudel cycle/phase lock yet. Tempo sync only.
- No Flok adapter, collab sync, distributed clocks, or persisted sessions.
- No full FoxDot surface (`>>`, `PlayerKey`, `follow`, `solo`, `Pvar`).
- No change to the event object contract unless an ADR amends it.
- `foxdot-style-sugar` is not merged. Its `session()` registry is superseded by
  `FoxySession`; its syntax sugar can be revisited separately.

## Public API

```js
import {createSession} from "foxy-live";

const session = createSession({
  sink: (event) => {},        // required in practice; defaults to a no-op
  bpm: 120,
  meter: [4, 4],
  time: () => audio.currentTime, // seconds; omit for wall clock
  latency: 0.1,               // clock/sink latency
  lookahead: 0.1,             // scheduler lookahead (seconds)
  defaultQuantise: "bar",     // new players
  updateQuantise: "step",     // players that are already playing
  onError: (payload) => {},   // {error, player, time, event}
});

session.player("drums");                      // stable Player for name "drums"
session.play("drums", "play", "x.o-x.o-", {dur: 0.5}); // create-or-update
session.stop("drums");                        // graceful: next step
session.hush();                               // silence all players now
session.only("drums");                        // stop every other player
session.start();                      // start scheduler timer
session.pause();                      // stop scheduling, keep state
session.dispose();                    // stop timer, clear listeners

session.bpm;                          // active bpm
session.bpm = 140;                    // queue tempo change at next bar
session.setBpm(140, {at: "now"});     // immediate, beat-continuous

session.status();
// {running, bpm, beat, bar, players: [{name, playing, synth, nextBeat,
//  eventsPlayed, errored}], lastError}
```

`session.player(name)` is the only supported way to obtain a live player. Calling
it twice with the same name returns the same object. Raw `new Player(...)` stays
available for standalone scripts and tests.

## Evaluation semantics

| Situation | Default | Override |
| --- | --- | --- |
| New player | starts at `clock.nextBar()` | `{quantise: false}` / `{quantise: "now"}` |
| New player, explicit beat | — | `{quantise: "beat"}` or `{quantise: <beat>}` |
| Existing player | keeps `nextBeat`; new pattern starts at step 0 on the next generated step | `{quantise: "bar"}` stages the swap to the next bar |
| Tempo change | `session.bpm = x` / `session.setBpm(x)` applies at next bar | `setBpm(x, {at: "now"})` |
| External cps sync | continuous, beat-continuous | `syncClockBpm` uses the immediate setter |
| Stop | `player.stop()` stops before the next step | `session.hush()` silences now |

`PLAYER` lifecycle rules:

1. `play()` on a stopped player starts it; `play()` on a playing player stages an
   update. Pattern cursor (`step`) resets to 0 at the swap boundary; timing
   cursor (`nextBeat`) is preserved for updates.
2. `eventsPlayed` is not reset by an update; it is reset when a player starts.
3. An update cannot un-send events already inside the scheduler lookahead. The
   contract is "no replay and no duplicate player", not "retroactive silence".
4. `stop()` is graceful and cancels a staged update; `hush()`/`reset()` stop now
   and clear all pending state.

## Clock and tempo

- Beats are canonical. `Clock#now()` is monotonic and never jumps when bpm
  changes.
- The clock keeps a piecewise tempo map `(startBeat, startSeconds, bpm)`.
  `secondsToBeats`/`beatsToSeconds` use the segment covering the requested time
  or beat.
- `clock.bpm = x` is **immediate** and beat-continuous (safe for external cps
  followers). `session.bpm = x` and `clock.scheduleBpm(x, {at})` are quantized.
- `nextBar()` is always the *next* bar, even on a bar line (FoxDot behaviour).
- A numeric `scheduleBpm` beat in the past throws `RangeError` instead of being
  silently moved to "now".
- `Scheduler.tick()` never rewinds and never replays history.

## Errors and lifecycle

- `Scheduler.tick()` wraps each player in `try/catch`; one player cannot starve
  the others.
- Errors surface through `session.on("error", handler)` / `onError` as one
  payload: `{error, player, time, event}` (`player` is a name or `null`).
  Default player policy is **quarantine**: mark `player.errored`, stop that
  player, keep the clock and every other player running. Option:
  `onPlayerError: "continue"`.
- Sink errors (sync or async) are routed to the same payload via
  `session.reportError(error, player, event)`; they do not quarantine the
  player or stop the clock.
- `status()` is the editor's source of truth for bar/beat, active players and the
  last error. It must never throw.
- `hush()` stops all players and cancels pending edits. `dispose()` also stops
  the timer and drops listeners.

## webdron adapter (host)

Changes inside `webdron/` are allowed **only** for Foxy support.

- the webdron plugin (`packages/website/plugins/foxy.client.js` in the webdron
  checkout) creates one `FoxySession`
  bound to webdron's `AudioContext` and `globalThis.cps`.
- It installs `window.foxy(name)` synchronously, so webdron's evaluator accepts
  the name (`session.mjs` allows `name in globalThis` and `with(scope)` falls
  through to globals).
- `foxy("drums").play("x.o-x.o-", {dur: 0.5})` maps to
  `session.play("drums", "play", "x.o-x.o-", {dur: 0.5})`.
- `p1..p9` are installed as FoxDot-style voice labels. In a play string each
  character selects a sample (`x` kick, `o` snare, `-` closed hat, `.` rest), so
  `p1.play("x.o-x.o-")` is one drum machine, not a kick-only player.
- `foxy.hush()`, `foxy.stop(name)`, `foxy.status()` delegate to the session.
- `p(name)` returns the same facade as `foxy(name)`.
- The plugin registers those globals with `registerPlainStringCall()` from
  `@webdron/core` before any user code is compiled. webdron rewrites
  double-quoted strings into mini-notation, so without this declaration
  `p1.play("x.o-x.o-")` reaches Foxy as a `Pattern`, not a string.
- Tempo: read `globalThis.cps` (live getter) and map `cps -> bpm` with
  `beatsPerCycle = 4`; follow continuously. `Clock` stays beat-continuous.
- A zero-webdron-change fallback may be documented (external userscript that
  imports an adapter served by Vite), but the plugin is the supported path.

## Test scenarios (v0.2 gate)

1. Re-evaluating one name keeps exactly one player and does not duplicate events.
2. A new player starts at the next bar; `{quantise: false}` starts immediately.
3. Updating a playing player keeps `nextBeat` and starts the new pattern at
   step 0 on the next generated step.
4. Tempo 120 -> 240 at t=1s keeps `clock.now()` continuous (no jump, no burst).
5. `session.setBpm` applies at the next bar; `setBpm(..., {at:"now"})` applies now.
6. One player throws: the other player still advances, the error is reported, and
   the scheduler keeps running.
7. `hush()` stops all players; `only(name)` keeps only one.
8. `status()` reports bar/beat/players/last error without throwing.

## Decisions confirmed for v0.2

- Existing-player updates use `"step"` by default; `"bar"` is opt-in.
- Player errors quarantine the player by default; `onPlayerError: "continue"`
  keeps it in the scheduler.
- `session.bpm` is bar-quantized while `clock.bpm` is immediate and
  beat-continuous.
- The webdron plugin imports Foxy through the `@foxy` Vite alias to `foxy/src`
  (override with `FOXY_SRC`), not a hardcoded `/@fs` path.
- `foxy(name)` memoizes its facade per name; the session player is the stable
  identity.
- Audio durations use `clock.beatDuration(beats, atBeat)`; `beatsToSeconds` is
  only for absolute positions.
