# Foxy live-coding contract (v0.4.0 released; the re-lock of ADR 0006 is on `main`, unreleased)

**Status:** implemented. This is the contract the implementation and tests must satisfy.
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

## Non-goals (v0.4)

- No JavaScript `eval`/REPL inside Foxy core. The host (webdron) evaluates code;
  Foxy exposes a session API the host calls.
- No Flok adapter, collab sync, distributed clocks, or persisted sessions.
- No host that cannot describe its grid. The re-lock is a session-level
  rebase (ADR 0006): a host that publishes a grid — an origin and a rate — can
  be followed, whatever the grid does afterwards.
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
  origin: undefined,          // audio time of musical zero (a host's grid)
  lookahead: 0.1,             // scheduler lookahead (seconds)
  tickSource: (cb) => () => {}, // host clock tick; default is setInterval
  lateGrace: null,           // seconds; caps each step's own-length window
  defaultQuantise: "bar",     // new players
  updateQuantise: "step",     // players that are already playing
  relock: undefined,          // the default re-lock policy: {when, phase, small}
  onError: (payload) => {},   // {error, player, time, event}
});

const drums = session.voice("drums");         // stable live handle for name "drums"
const bass = session.voice("bass");
drums.play("x.o-x.o-", {dur: 0.5});           // synth "play" (drums)
bass.play("saw", [0, 3, 7], {dur: 0.5});      // explicit synth + notes
session.play("drums", "play", "x.o-x.o-", {dur: 0.5}); // explicit Player#play form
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
//  eventsPlayed, errored}], lastError, relock}
```

`session.voice(name)` is the live-coding handle: it is stable for a name, and
its `play(string, options)` form supplies the percussion synth `"play"`. An
explicit `play(synth, value, options)` call still works. `session.player(name)`
returns the lower-level `Player` with the explicit signature only. Calling either
accessor twice with the same name returns the same underlying player. Raw
`new Player(...)` stays available for standalone scripts and tests.

## Evaluation semantics

| Situation | Default | Override |
| --- | --- | --- |
| New player | starts at `clock.nextBar()` | `{quantise: false}` / `{quantise: "now"}` |
| New player, explicit beat | — | `{quantise: "beat"}` or `{quantise: <beat>}` |
| Existing player | keeps `nextBeat` and the pattern cursor (`step % newLength`) | `{quantise: "bar"}` stages the swap to the next bar and restarts the cursor |
| Per-voice update boundary | sticky policy from `player.setQuantise` / `session.setQuantise(name, …)` / `voice.setQuantise` | a per-call `{quantise}` wins for that call only |
| Tempo change | `session.bpm = x` / `session.setBpm(x)` applies at next bar | `setBpm(x, {at: "now"})` |
| External cps sync | continuous, beat-continuous | `syncClockBpm` uses the immediate setter |
| Stop | `player.stop()` stops before the next step | `session.hush()` silences now |

`PLAYER` lifecycle rules:

1. `play()` on a stopped player starts it; `play()` on a playing player stages an
   update. The pattern cursor (`step`) continues across an update, so the new
   pattern is indexed `step % newLength` (as in FoxDot); an aligned update
   (`"bar"`, `"beat"`, `true`, a beat number) restarts it at 0. The timing cursor
   (`nextBeat`) is preserved for updates. See ADR 0003. The policy is sticky per
   player: `setQuantise(policy)` changes it (`voice.quantise` reads it), and a
   per-call `quantise` still wins for that call.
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
- The scheduler is pumped by an injectable **tick source**: a function that
  takes a callback and returns an unsubscribe. The default wraps `setInterval`;
  a host passes its audio-thread clock (`createSession({tickSource})`), and
  `stop()`/`dispose()` unsubscribe.
- A step may be late by at most its own length (the duration of that step).
  A step later than that is dropped, not played late; a gap longer than a bar
  skips the backlog and keeps the phase. `lateGrace` caps that window (seconds,
  converted at the scheduled beat, so it follows the tempo and can only make it
  tighter); `resumeAfter` is the gap after which the backlog is skipped.
- A sink schedules in the clock's time domain: the superdough sink defaults its
  audio origin to the clock's origin and clamps a past deadline to now.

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
  the timer (calling the tick source's unsubscribe) and drops listeners.

## webdron adapter (host)

Changes inside `webdron/` are allowed **only** for Foxy support.

- the webdron plugin (`packages/website/plugins/foxy.client.js` in the webdron
  checkout) creates one `FoxySession`
  bound to webdron's `AudioContext` and `globalThis.cps`.
- It installs `window.foxy(name)` synchronously, so webdron's evaluator accepts
  the name (`session.mjs` allows `name in globalThis` and `with(scope)` falls
  through to globals).
- `foxy("drums").play("x.o-x.o-", {dur: 0.5})` maps to
  `session.voice("drums").play("x.o-x.o-", {dur: 0.5})`, which is
  `session.play("drums", "play", "x.o-x.o-", {dur: 0.5})` in the explicit form.
- `p1..p9` are installed as FoxDot-style voice labels. In a play string each
  character selects a sample (`x` kick, `o` snare, `-` closed hat, `.` rest), so
  `p1.play("x.o-x.o-")` is one drum machine, not a kick-only player.
- `foxy.hush()`, `foxy.stop(name)`, `foxy.status()` delegate to the session.
- `foxy.setQuantise(name, policy)` and `foxy.setRelock(name, policy)` set a
  voice's sticky policies; the voice facades (`p1.setQuantise(...)`,
  `p1.setRelock(...)`) set the same policies on their own voice. The voice
  name is a plain string in the editor, so these methods are registered as
  plain-string calls: without that, the name arrives as a mini-notation
  pattern and the call fails.
- The plugin follows the host's tempo on the tempo event and **watches the
  host's grid**: when the grid moves — a tempo change, a transport that starts
  or restarts — it asks the session to follow and logs one line. The re-lock is
  reported in `status().relock`.
- `p(name)` returns the same facade as `foxy(name)`.
- The plugin's `foxy(name)` has the same short `play(...)` call shape as
  `session.voice(name)`, plus `stop`; it is asynchronous while the session
  starts. `foxy.player(name)` returns the raw `Player` once the session is
  ready.
- `createFoxyRuntime()` returns a callable function: `createFoxyRuntime()(name)`
  is `session.voice(name)` (also `createFoxyRuntime().voice(name)`); its
  `.player(name)` returns the raw `Player`. `createWebdronBridge().player(name)`
  is always the raw `Player`; use `bridge.voice(name)` for the short form.
- The plugin registers those globals with `registerPlainStringCall()` from
  `@webdron/core` before any user code is compiled. webdron rewrites
  double-quoted strings into mini-notation, so without this declaration
  `p1.play("x.o-x.o-")` reaches Foxy as a `Pattern`, not a string.
- Tempo: the plugin passes webdron's `onClockTick` as the scheduler tick source
  and follows `onTempoChange`; reading `globalThis.cps` (live getter) and
  mapping `cps -> bpm` with `beatsPerCycle = 4` remains only as a fallback.
  Both the tick subscription and the tempo listener/timer are released on
  dispose. `Clock` stays beat-continuous.
- A zero-webdron-change fallback may be documented (external userscript that
  imports an adapter served by Vite), but the plugin is the supported path.

## Test scenarios (v0.4 gate)

1. Re-evaluating one name keeps exactly one player and does not duplicate events.
2. A new player starts at the next bar; `{quantise: false}` starts immediately.
3. Updating a playing player keeps `nextBeat` and the pattern cursor; an
   aligned update restarts the cursor (ADR 0003).
4. Tempo 120 -> 240 at t=1s keeps `clock.now()` continuous (no jump, no burst).
5. `session.setBpm` applies at the next bar; `setBpm(..., {at:"now"})` applies now.
6. One player throws: the other player still advances, the error is reported, and
   the scheduler keeps running.
7. `hush()` stops all players; `only(name)` keeps only one.
8. `status()` reports bar/beat/players/last error without throwing.
9. `session.voice(name)` is stable, shares `session.player(name)`, and its short
   `play("x.o-", options)` form emits `synth: "play"` without duplicating the
   player. Explicit `play("play", ...)` and `play("saw", notes, ...)` still work.
10. An injected tick source drives the scheduler; `stop()`/`dispose()` calls its
    unsubscribe.
11. A step late by less than its own length plays; a step later than its own
    length is dropped; a long gap keeps phase.
12. A sticky per-player quantise policy survives re-evaluations; a per-call
    policy wins once, and an invalid policy throws.
13. A superdough deadline in the past is clamped to now, and the sink's default
    origin is the clock's origin.
14. A clock created with a host `origin` starts at the host's phase: a new
    player's next bar is the host's next bar, and its sink deadlines sit at the
    host origin. A constant offset on the `time` provider is **not** an anchor
    (it cancels in `timestamp`).
15. A clock whose origin moves (`reanchor`) takes everything with it: the
    scheduler keeps ticking, no step is replayed or dropped, and the voices
    either move with the grid (a sub-bar correction) or join the new bar grid
    (a bigger one). The re-lock is reported in `status().relock`.
16. A policy is a policy, not a sound option. `quantise` is where *this*
    update is heard; `update-quantise` is the sticky policy for later ones;
    `relock-when`, `relock-phase` and `relock-small` are the voice's re-lock
    policy. They are written flat in the play call
    (`{"relock-small": "join"}`), they are sticky, and they never reach the
    sink.

## Decisions confirmed for v0.4

- Existing-player updates use `"step"` by default; `"bar"` is opt-in.
- Player errors quarantine the player by default; `onPlayerError: "continue"`
  keeps it in the scheduler.
- `session.bpm` is bar-quantized while `clock.bpm` is immediate and
  beat-continuous.
- The webdron plugin imports Foxy through the `@foxy` Vite alias to `foxy/src`
  (override with `FOXY_SRC`), not a hardcoded `/@fs` path.
- `foxy(name)` / `session.voice(name)` memoize one facade per name; the session
  player is the stable identity, and every facade call delegates to it.
- Audio durations use `clock.beatDuration(beats, atBeat)`; `beatsToSeconds` is
  only for absolute positions.
