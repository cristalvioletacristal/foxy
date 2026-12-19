# Foxy

FoxDot-style live coding for JavaScript, built on a tiny beat clock and a
pluggable event sink. Foxy keeps the parts of FoxDot that shape how you write
music — players, lacing patterns, play strings, scales, and `TimeVar`s — without
embedding Python, SuperCollider, or a second audio engine.

The core is pure ESM with no runtime dependencies. A sink turns events into
WebAudio notes. A webdron plugin is included for live coding in the browser.

[Run the editor](#run-the-editor) · [Examples](#examples) · [Status](#status) ·
[Install](#install) · [Quick start](#quick-start) ·
[Live coding](#live-coding) ·
[Embedding Foxy](#embedding-foxy-low-level-api) · [Patterns](#patterns) ·
[Scales and time](#scales-and-time) · [Event contract](#event-contract) ·
[Verification](#verification) · [Documents](#documents) ·
[The editor host](#the-editor-host) ·
[How this was built](#how-this-was-built) · [Licence](#licence) ·
[Non-goals](#non-goals-for-v04)

## Run the editor

Foxy runs in the [webdron](https://codeberg.org/ndr0n/webdron) browser editor.
webdron is **not** part of this repository: `tools/setup-webdron.sh` clones
upstream at a pinned commit, applies Foxy's patch series from
`patches/webdron/`, and creates `./webdron/`. That directory is gitignored, so
a fresh clone does not contain it — the setup script is a required step, not an
optional one.

The editor is also published online at
<https://cristalvioletacristal.github.io/foxy/>.
[`docs/DEPLOYING.md`](docs/DEPLOYING.md) covers how that site is built and
what a session there can and cannot do; the section below stays the local
path.

### Prerequisites

| Need | Why | Check |
| --- | --- | --- |
| git | clones this repo and the editor host | `git --version` |
| Node >= 20.19 or >= 22.12 | the editor host (Nuxt); Foxy's own core needs >= 20 | `node -v` |
| pnpm >= 11 | the webdron workspace (its `pnpm-workspace.yaml` uses pnpm-11 fields) | `pnpm -v` |
| a browser with a sound device | the only real proof of audibility | manual |

Foxy core has no runtime dependencies and no lockfile, so `npm install` is not
needed for it. The `pnpm install` below belongs to the webdron workspace.

### Clone, build, start

```bash
# 1. clone Foxy
git clone https://github.com/cristalvioletacristal/foxy.git
cd foxy

# 2. build the editor host: clones webdron at the pinned commit and applies
#    Foxy's patch series into ./webdron
tools/setup-webdron.sh

# 3. install and build the webdron workspace
cd webdron
pnpm install
pnpm build:core

# 4. serve the editor
pnpm dev                        # -> http://localhost:3000/
```

Both steps need network access: the script clones webdron from codeberg.org
and `pnpm install` pulls the workspace from the npm registry.

If `webdron/` is already there, `tools/setup-webdron.sh` stops and prints the
command to move it aside; a fresh clone has none.

`pnpm build:core` generates the worklet and WASM bundle
(`packages/core/build/asset-urls.mjs`) that `@webdron/core` imports when it
loads, and patches superdough and kabelsalat. Without it the editor does not
load at all, so run it once after the first `pnpm install` in a new checkout
(and again after `pnpm run clear`). `pnpm dev` serves the
editor on <http://localhost:3000/>.

### In the browser

1. Open <http://localhost:3000/> and click once in the page, or press a key.
   The browser keeps audio suspended until a real user gesture, and that
   gesture is what unlocks it.
2. Open the sidebar — the arrow button on the right edge of the window, or
   `Ctrl+B` — and click the gear (⚙) tab. Under **examples**, click the
   `foxy drums` chip (or `foxy live set`, `foxy synth`, `foxy controls`).
   Clicking a chip replaces the editor content with that example.
3. Put the caret on the `p1.play(...)` line and press `Ctrl+Enter` (or click ▶
   in the transport bar at the bottom). That evaluates the block at the caret
   and starts the sound — a new voice joins on the next bar. `Ctrl+Shift+Enter`
   (or ▶▶) evaluates the whole document.
4. Edit the block and evaluate it again, for example
   `p1.play("x.o-x.o-x.o-x.o-", {dur: 1/8})`. The voice is updated in place,
   not duplicated.
5. `Ctrl+.` (or `Ctrl+h`, or the ■ button in the same bar) is webdron's
   stop-all. It silences the editor's patterns *and* Foxy's voices.

The plugin installs `p1..p9`, `p(name)` and `foxy(name)`, plus
`foxy.status()`, `foxy.setBpm(150)`, `foxy.only("p1")`, `foxy.hush()` and
`foxy.audioStatus()`.

### No sound?

Evaluate `foxy.audioStatus()`. It returns `null` until a Foxy voice has been
started (a block calling `p1.play(...)`); after that it must report
`state: "running"` and a
`currentTime` that keeps increasing. A `currentTime` stuck near 0 means the
audio context never started — a browser or gesture problem, not a Foxy bug.

### Things that bite

- Play strings must be plain strings. Double quotes work because the patch
  series registers those calls with webdron's compiler; single quotes always
  work.
- webdron registers the waveform synths `sine`, `triangle`, `square` and
  `sawtooth` (aliases `sin`, `tri`, `sqr`, `saw`) plus `supersaw` (and a few
  more superdough sounds). A name like
  `pads` is a valid Foxy synth but is not registered there, so the voice fails
  with a reported error (`sound pads not found! Is it loaded?`) instead of
  sounding.
- Tempo follows webdron's live `cps`.
- Foxy's bar grid follows the host's cycle grid (ADR 0005, ADR 0006).

The full run book — the headless smoke test, the standalone demos, and how to
shut down — is [`docs/RUNNING.md`](docs/RUNNING.md).

## Examples

The editor examples live in [`examples/`](examples/) — plain text files, one per
example, written to be read first and then run one block at a time. The webdron
patch series carries the same files, and a test checks that the two agree.

## Status

v0.4.0 is released, and the re-lock that follows a moving host grid is on
`main` and not yet released. Implemented and tested: patterns, play strings, scales, clock,
scheduler, `TimeVar`, players, `FoxySession`, and the `voice` live facade — the
live-coding layer that keeps one player per name and applies edits on musical
boundaries. Audio rendering is deliberately outside this package (the webdron
plugin wires it to superdough).

The project is **Foxy**. The npm package is planned as **`foxy-live`** — `foxy`
is taken on npm by an unrelated project — and the repository is at
<https://github.com/cristalvioletacristal/foxy>.

## Install

Foxy is not on npm yet; see [`docs/PUBLISHING.md`](docs/PUBLISHING.md) for
when it will be and why. The clone is the supported path to the editor — see
[Run the editor](#run-the-editor). To embed the library in another project,
install it from the repository:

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

Live coding is a long-lived session you re-evaluate, not a script that runs
once. In the webdron editor, click once in the page to unlock audio and
evaluate:

```js
p1.play("x.o-x.o-", {dur: 1/4});
p2.play("saw", [0, 3, 7], {dur: 1/4, oct: 4});
```

Re-evaluate `p1` with a different string to update that voice; the set keeps
playing. The name `p1` is a voice label; it does not select a drum. The
webdron plugin installs `p1..p9`, `p(name)` and `foxy(name)`.

The same live API is available from JavaScript through a session:

```js
import {createSession} from "foxy-live";

const session = createSession({
  bpm: 120,
  sink: (event) => { /* send the event to your audio backend */ },
});
const p1 = session.voice("p1");
const p2 = session.voice("p2");

p1.play("x.o-x.o-", {dur: 0.5});       // percussion synth "play"
p2.play("saw", [0, 3, 7], {dur: 0.5}); // pitched synth + notes
session.start();
```

`session.voice(name)` is the live-coding handle and is stable for a name.
`session.player(name)` returns the lower-level `Player`, whose explicit call is
`play(synth, value, options)`.

### Reading the syntax

`p1` is a **voice** — the part you re-edit while the music keeps playing.
`.play(...)` gives that voice a pattern. In FoxDot:

```python
p1 >> play("x.o-x.o-")   # voice p1 uses the "play" percussion synth
p1 >> pads([0, 2, 4])    # same voice, different synth
```

Foxy's live form mirrors that:

| FoxDot | Foxy live voice | Explicit low-level form |
| --- | --- | --- |
| `p1 >> play("x.o-x.o-")` | `p1.play("x.o-x.o-", {dur})` | `p1.play("play", "x.o-x.o-", {dur})` |
| `p1 >> pads([0, 2, 4])` | `p1.play("pads", [0, 2, 4], {dur})` | same |

The collision is only in the name: `.play()` is the method, and `"play"` is the
percussion synth. There is one voice and one synth, not two instruments.
`p1.play("x.o-x.o-")` supplies `"play"` for you. Other synths take notes or
patterns, not play strings.

### Drums and play strings

One player can play a whole drum machine. Pass a play string as the first
argument (the live form), or after the explicit `"play"` synth; each character
selects a sample, and `.` is a rest:

```js
p1.play("x.o-x.o-", {dur: 1/4});
// Same thing, explicit low-level Player#play form:
p1.play("play", "x.o-x.o-", {dur: 1/4});
```

The default character map is FoxDot-flavoured: `x` kick, `o` snare, `-` closed
hat, `=` open hat, `*` clap, `~` ride cymbal, `#` crash. Whitespace also acts as
a rest for FoxDot compatibility. A player name is only a voice label, so `p1`
and `foxy("drums")` address different voices but produce the same samples for
the same string. Running both starts two drum machines.

Use separate players when you want to mix the rows independently. Use a pitched
synth name plus note values for melodic voices:

```js
p1.play("x...x...x...x...", {dur: 1/8});
p2.play("saw", [0, 0, 7, 5], {dur: 1/2, oct: 2});
```

## Live coding

A performance needs one long-lived session, not a fresh script per
`Ctrl+Enter`. `createSession()` owns the clock, scheduler, players and sink:

```js
import {createSession} from "foxy-live";

const session = createSession({
  sink: (event) => { /* send the event to your audio backend */ },
  bpm: 120,
  defaultQuantise: "bar",   // new players start on the next bar
  updateQuantise: "step",   // re-evaluated players keep their phase
});

session.start();

const drums = session.voice("drums");
drums.play("x.o-x.o-", {dur: 0.5});
drums.play("x..ox..o", {dur: 0.5}); // updates the same player
session.stop("drums");
session.hush();

session.bpm = 140;                 // queued for the next bar
session.setBpm(140, {at: "now"});  // immediate, beat-continuous
session.status();                  // bar/beat/players/last error
```

`session.play("drums", "play", "x.o-x.o-", {dur: 0.5})` is the same operation
with the explicit `play(synth, value, options)` form.

Rules that matter live:

- `session.player(name)` is stable; re-evaluating a name never creates a second
  scheduler entry.
- New players start at `nextBar()`. Existing players keep `nextBeat` and their
  pattern cursor (the new pattern continues at `step % newLength`); use
  `{quantise: "bar"}` to restart from the top on the bar.
- **The policy options** are the knobs, and they are policies rather than
  sounds: `quantise` is where *this* update is heard (one call only),
  `update-quantise` is the sticky policy for later ones, and
  `relock-when` / `relock-phase` / `relock-small` are the voice's re-lock
  policy (when it joins a new grid, whether it keeps its place in the pattern,
  and what a sub-bar correction does). They can also be set at runtime:
  `voice.setQuantise(policy)`, `voice.setRelock(policy)`.
- `session.bpm = x` / `session.setBpm(x)` are quantized by default; the playhead
  never jumps when bpm changes. The low-level `clock.bpm = x` setter is
  immediate and beat-continuous.
- A player that throws is quarantined, reported, and does not stop the clock or
  the other players.
- `hush()` silences everything now; `only(name)` keeps one voice.

See `docs/LIVECODING.md` for the full contract.

## Embedding Foxy (low-level API)

Hosts that do not need the live session can wire the clock, scheduler and players
themselves. This is the standalone/test surface, not the recommended live API:

```js
import {Clock, Scheduler, Player} from "foxy-live";

const clock = new Clock({bpm: 120, meter: 4});
const scheduler = new Scheduler({
  clock,
  sink: (event) => {
    // event.beat is musical time; event.seconds is relative to the clock's origin.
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

A `Player` constructed with a scheduler registers itself with it. `p1.stop()`
stops at the next step; `p1.reset()` clears the player so it can be reused. The
`Player#play` signature is always explicit: `play(synth, value, options)`. Use
`createSession()`/`session.voice(name)` when you want the short
`play("x.o-x.o-", options)` form.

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
p1.play("pads", [0, 2], {dur: 0.5, amp: V([0.2, 0.8], 8, {clock: session.clock})});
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
- `docs/DEPLOYING.md` — how the editor is published online, and what a session there can and cannot do.
- `docs/PUBLISHING.md` — how the repository and the npm package are published.
- `docs/SPEC.md` — core contract and error model.
- `docs/LIVECODING.md` — live session semantics, quantization and errors.
- `docs/WEBDRON-INTEGRATION.md` — the webdron plugin and superdough sink.
- `docs/FOXDOT-PARITY.md` — what is copied, changed, and not implemented.
- `patches/webdron/README.md` — how Foxy is added to webdron without forking it.
- `docs/adr/` — architecture decisions (session layer, tempo continuity).

## The editor host

Foxy runs in the [webdron](https://codeberg.org/ndr0n/webdron) browser
editor. webdron is not vendored here and this is not a fork of it: the
changes webdron needs to host Foxy live in `patches/webdron/` as a
reviewable patch series over a pinned upstream commit, and
`tools/setup-webdron.sh` builds the checkout from upstream plus that series.

`webdron/` is gitignored. It is a local build product and must never be
committed.

For the commands, see [Run the editor](#run-the-editor); for the full run
book, [`docs/RUNNING.md`](docs/RUNNING.md); for the series itself,
[`patches/webdron/README.md`](patches/webdron/README.md).

## How this was built

Foxy was built with heavy AI assistance: an agent wrote most of the code and
the owner directed, reviewed and tested it. The repository carries the
evidence rather than asking you to take that on trust.

- `npm test` — 199 cases, including the live-coding contract gate.
- `npm run test:webdron` — drives the real webdron editor and its compiler.
- Audible playback was confirmed by ear in a real browser for v0.3. The v0.4
  voice-facade change is verified through the real editor/compiler path and the
  headless smoke, not by a new audible pass; a headless pass cannot prove sound,
  so it is reported as wiring evidence only.
- `journal/` records what was tried, what failed, and how each fix was checked.
- `docs/adr/` records the decisions and what they trade away.

AI-assisted contributions are welcome. A patch nobody can explain or verify,
that no test covers, will be closed.

## Licence

AGPL-3.0-or-later (see [`LICENSE`](LICENSE)). The parity fixtures in
`tools/fixtures/` are derived from FoxDot (CC BY-SA 4.0) — attribution is in
[`tools/fixtures/README.md`](tools/fixtures/README.md).

The agent skills vendored under `.agents/skills/` come from
[claude-skills-pro](https://github.com/Hahaknight/claude-skills-pro) and
[mattpocock/skills](https://github.com/mattpocock/skills) (both MIT).
`skills-lock.json` records the revisions of the twelve it pins — the eight
claude-skills-pro samples and the four mattpocock ones. Eight more come from
the claude-skills-pro full pack and four have no recorded source; those
twelve are not pinned, and `geo-audit` is the only skill carrying its own
`LICENSE` file.

## Non-goals for v0.4

Python `>>` syntax, the FoxDot IDE, OSC/SuperCollider transport, MIDI, FoxDot
sample banks, and 1:1 SuperCollider synth/effect parity. (The Strudel
phase/cycle lock is **not** a non-goal: Foxy's bar grid follows the host's
cycle grid — ADR 0005 and ADR 0006.) `FoxDot/` and `sc3-plugins/` are untouched by this package. Changes
inside `webdron/` are limited to adding Foxy support.
