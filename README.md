# Foxy

FoxDot-style live coding for JavaScript, built on a tiny beat clock and a
pluggable event sink. Foxy keeps the parts of FoxDot that shape how you write
music — players, lacing patterns, play strings, scales, and `TimeVar`s — without
embedding Python, SuperCollider, or a second audio engine.

The core is pure ESM with no runtime dependencies. A sink turns events into
WebAudio notes. A webdron plugin is included for live coding in the browser.

## Status

v0.3 is implemented and tested: patterns, play strings, scales, clock,
scheduler, `TimeVar`, players, and `FoxySession` — the live-coding layer that
keeps one player per name and applies edits on musical boundaries. Audio
rendering is deliberately outside this package (the webdron plugin wires it to
superdough).

The project is **Foxy**. The npm package is planned as **`foxy-live`** — `foxy`
is taken on npm by an unrelated project — and the repository is at
<https://github.com/cristalvioletacristal/foxy>.

## Install

Foxy is not on npm yet; see [`docs/PUBLISHING.md`](docs/PUBLISHING.md) for
when it will be and why. Install it from the repository for now:

```bash
npm install --allow-git=all github:cristalvioletacristal/foxy
```

npm 12 refuses git dependencies unless they are allowed (`--allow-git=all`,
or `allow-git=root` in `.npmrc` once the dependency is in your
`package.json`). npm names the dependency after the package's own `name`, so
the import stays the same either way:

```js
import {createSession} from "foxy-live";
```

The core is pure ESM with no runtime dependencies and ships as source.

## Quick start

```js
import {Clock, Scheduler, Player} from "foxy-live";

const clock = new Clock({bpm: 120, meter: 4});
const scheduler = new Scheduler({
  clock,
  sink: (event) => {
    // event.beat is musical time; event.seconds is relative to clock start.
    console.log(event.player, event.synth, event.degree, event.freq ?? "");
  },
});

const p1 = new Player("p1", {clock, scheduler});
p1.play("pads", [0, 2, 4], {dur: 0.5, oct: 5, scale: "major"});

const drums = new Player("drums", {clock, scheduler});
drums.play("play", "x.o-x.o-", {dur: 0.5});

// Browser host: start the lookahead loop. Tests call scheduler.tick() directly.
scheduler.start();
```

`Player` registers itself with the scheduler. `p1.stop()` stops at the next
step; `p1.reset()` clears the player so it can be reused.

### Drums and play strings

One player can play a whole drum machine. Pass a play string to `play`; each
character selects a sample, and `.` is a rest:

```js
p1.play("play", "x.o-x.o-", {dur: 1/4});
```

The default character map is FoxDot-flavoured: `x` kick, `o` snare, `-` closed
hat, `=` open hat, `*` clap, `~` crash. Whitespace also acts as a rest for
FoxDot compatibility. A player name is only a voice label, so `p1` and `drums`
play the same samples for the same string:

```js
p1.play("play", "x.o-x.o-", {dur: 1/4});
drums.play("play", "x.o-x.o-", {dur: 1/4}); // explicit synth name
```

Use separate players when you want to mix the rows independently. Use a synth
name plus note values for pitched voices:

```js
drums.play("play", "x...x...x...x...", {dur: 1/8});
bass.play("saw", [0, 0, 7, 5], {dur: 1/2, oct: 2});
```

## Live coding

A performance needs one long-lived session, not a fresh script per
`Ctrl+Enter`. `createSession()` owns the clock, scheduler, players and sink:

```js
import {createSession} from "foxy-live";

const session = createSession({
  sink: (event) => render(event),
  bpm: 120,
  defaultQuantise: "bar",   // new players start on the next bar
  updateQuantise: "step",   // re-evaluated players keep their phase
});

session.start();

session.play("drums", "play", "x.o-x.o-", {dur: 0.5});
session.play("drums", "play", "x..ox..o", {dur: 0.5}); // updates the same player
session.stop("drums");
session.hush();

session.bpm = 140;                 // queued for the next bar
session.setBpm(140, {at: "now"});  // immediate, beat-continuous
session.status();                  // bar/beat/players/last error
```

Rules that matter live:

- `session.player(name)` is stable; re-evaluating a name never creates a second
  scheduler entry.
- New players start at `nextBar()`. Existing players keep `nextBeat` and restart
  their pattern cursor at the swap boundary.
- Tempo changes are quantized by default; the playhead never jumps when bpm
  changes.
- A player that throws is quarantined, reported, and does not stop the clock or
  the other players.
- `hush()` silences everything now; `only(name)` keeps one voice.

See `docs/LIVECODING.md` for the full contract.

## Patterns

```js
import {P, PGroup, PRand, parsePlayString} from "foxy-live";

P([0, 1, 2])                 // cycles forever
P(0, 2, 4)                   // PGroup: simultaneous values (a chord)
P([0, 1, 2, [3, 4]])         // laced: 0,1,2,3, 0,1,2,4, ...
P([0, 1, 2]).add(7).rotate(1)

P("x.o-x.o-")                // play string
parsePlayString("x[--]o-")   // [] sub-hits
parsePlayString("x{-o}")     // {} random choice
```

JavaScript cannot overload operators, so arithmetic and composition use
methods: `.add()`, `.sub()`, `.mul()`, `.div()`, `.pipe()`, `.zip()`. Free
functions such as `add(a, b)` and `pipe(a, b)` are also exported.

## Scales and time

```js
import {Scale, midi, midiToFreq, V} from "foxy-live";

midi(Scale.major, 5, 0);      // 60
midiToFreq(69);               // 440

const cutoff = V([200, 800], 4);        // changes every 4 beats
const fade = V.lin([0, 1], 8);          // linear interpolation
const wobble = V.exp([100, 1000], 4);   // exponential-ish interpolation
```

Use a `TimeVar` anywhere an option accepts a pattern:

```js
p1.play("pads", [0, 2], {dur: 0.5, amp: V([0.2, 0.8], 8, {clock})});
```

`V()` falls back to a module-level default clock; pass `{clock}` or call
`setDefaultClock(clock)` when you use a custom clock.

## Event contract

Each event is a plain object:

```js
{
  player: "p1",
  synth: "pads",
  beat: 4,
  seconds: 1.25,       // seconds from this clock's origin
  dur: 0.5,            // beats
  sus: 1,              // beats
  amp: 1,
  degree: 2,
  oct: 5,
  root: 0,
  scale: [0, 2, 4, 5, 7, 9, 11],
  midinote: 64,
  freq: 329.6275569128699,
  rate: 1,
  pan: 0,
  sample: 0,
  delay: 0
}
```

Effect/backend options (`room`, `verb`, `lpf`, …) are resolved per event and
passed through. For `synth === "play"`, `degree` is the sample character and
`midinote`/`freq` are `null`.

## Verification

```bash
npm test
```

The suite uses Node's built-in test runner and compares pattern, play-string,
scale, and `midi()` behaviour against fixtures extracted from a checkout of
FoxDot source:

```bash
git clone https://github.com/Qirky/FoxDot.git FoxDot   # once
python3 tools/extract-fixtures.py
```

This script only reads `FoxDot/`, which is not part of this repository.

## Documents

- `docs/RUNNING.md` — how to run the tests, the webdron editor, the demos and the headless smoke test.
- `docs/PUBLISHING.md` — how the repository and the npm package are published.
- `docs/SPEC.md` — core contract and error model.
- `docs/LIVECODING.md` — live session semantics, quantization and errors.
- `docs/WEBDRON-INTEGRATION.md` — the webdron plugin and superdough sink.
- `docs/FOXDOT-PARITY.md` — what is copied, changed, and not implemented.
- `patches/webdron/README.md` — how Foxy is added to webdron without forking it.
- `docs/adr/` — architecture decisions (session layer, tempo continuity).

## The editor host

Foxy runs in the [webdron](https://codeberg.org/ndr0n/webdron) browser
editor. webdron is not vendored here: the changes it needs to host Foxy live
in `patches/webdron/` as a patch series, and `tools/setup-webdron.sh` builds
the checkout from upstream plus that series.

```bash
tools/setup-webdron.sh
cd webdron && pnpm install && pnpm build:core && pnpm dev
```

## How this was built

Foxy was built with heavy AI assistance: an agent wrote most of the code and
the owner directed, reviewed and tested it. The repository carries the
evidence rather than asking you to take that on trust.

- `npm test` — 140 cases, including the live-coding contract gate.
- `npm run test:webdron` — drives the real webdron editor and its compiler.
- Audible playback was confirmed by ear in a real browser; a headless pass
  cannot prove sound, so it is reported as wiring evidence only.
- `journal/` records what was tried, what failed, and how each fix was checked.
- `docs/adr/` records the decisions and what they trade away.

AI-assisted contributions are welcome. A patch nobody can explain or verify,
that no test covers, will be closed.

## Licence

AGPL-3.0-or-later (see [`LICENSE`](LICENSE)). The parity fixtures in
`tools/fixtures/` are derived from FoxDot (CC BY-SA 4.0) — attribution is in
[`tools/fixtures/README.md`](tools/fixtures/README.md).

The agent skills vendored under `.agents/skills/` come from
[claude-skills-pro](https://github.com/Hahaknight/claude-skills-pro) (MIT);
`skills-lock.json` records the exact revisions.

## Non-goals for v0.3

Python `>>` syntax, the FoxDot IDE, OSC/SuperCollider transport, MIDI, FoxDot
sample banks, Strudel phase/cycle lock, and 1:1 SuperCollider synth/effect
parity. `FoxDot/` and `sc3-plugins/` are untouched by this package. Changes
inside `webdron/` are limited to adding Foxy support.
