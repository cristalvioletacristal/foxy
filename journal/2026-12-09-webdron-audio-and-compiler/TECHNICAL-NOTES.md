# Technical Notes (for the next agent)

Companion to [README.md](README.md). Facts that are easy to forget and were
expensive to learn.

## The webdron audio chain

```
superdough voice → orbit gain → ???
```

`initializeAudio()` in `webdron/packages/core/audio.mjs` does:

- `sdcontroller.output.disconnect()`
- `sdcontroller.output.connectToDestination = () => {}` — a deliberate no-op

so **nothing** reaches the speakers through superdough's normal path. webdron
then builds its own chain:

```
masterOutput (gain, default −6 dB) → masterLimiter (ceiling −1 dB) → destination
```

`getOrbit(n)` creates an orbit gain but does **not** connect it, because the
destination hook was replaced. A producer therefore has to:

```js
const orbit = core.nextOrbitNumber();
core.connectOrbitToMaster(orbit);   // orbit.output.connect(masterOutput)
```

and then pass `orbit` to whatever schedules superdough voices.

Consequences:

- Any host integration that calls `superdough()` directly is silent until it
  does the above. This is exactly what happened to Foxy.
- Two independent orbit counters would eventually collide. `kinds.mjs` used a
  private `orbits++`; it now uses the shared `nextOrbitNumber()`.
- `foxy.audioStatus()` returns `{state, currentTime, sampleRate, orbit}` so a
  performer can see whether the route exists.

## How webdron turns source into running code

```
editor → tryEvaluate({text, from, to}) → compile() → runAll() → commitOne()
```

`compile()` (pure) desugars, parses with acorn, and classifies each statement.
String handling happens in `lowerStrings()`:

- **double-quoted** → `p(mnot(offset, "…"))` (mini-notation pattern)
- **single-quoted / template** → left as a literal string
- exceptions: property names, subscripts, and calls that take plain strings

"Calls that take plain strings" used to mean only:

- `FOREIGN_PLAIN` = `samples`, `soundAlias`, `registerSound`
- functions/generators declared with `rawStrings`
- chain methods declared with `rawStrings`, and only when the call sits on a
  signal (`isSignalCall`) — a pattern may have a same-named method that wants
  mini-notation

Foxy's `p1.play(...)` is a **host global**, not a webdron function, so it hit
none of these and received a `Pattern`.

### The seam added for hosts

```js
// compile.mjs
const hostPlainStringCalls = new Set();

export function registerPlainStringCall(object, method = "play") {
    hostPlainStringCalls.add(object);          // p1("…")
    hostPlainStringCalls.add(`${object}.${method}`); // p1.play("…")
}
```

`hostCallName(node)` walks `callee.object` back through `CallExpression` /
`MemberExpression` to the root identifier, so `foxy("drums").play("x.o", …)`
resolves to `foxy.play` and **both** strings stay literal.

`index.mjs` re-exports it. The plugin registers `p1..p9`, `p`, `foxy` at module
scope so registration happens before the first block is compiled.

If you add another Foxy global with string arguments, register it there.
Otherwise the failure is a `Pattern` reaching a string parameter, which usually
surfaces as a confusing "empty"/"invalid" error from the callee.

## Debugging recipe (CDP)

`tools/webdron-smoke.mjs` is the durable version; these were the one-off probes:

1. Launch headless Chromium with `--remote-debugging-port`, attach via
   `Runtime.enable` + `Page.enable`.
2. Unlock audio with a **real** `Input.dispatchKeyEvent` (a programmatic
   `button.click()` is not a trusted gesture, so the AudioContext can stay
   suspended).
3. Click the example chip: `.chip` (not `.chips .chip`), and wait for hydration
   before querying, otherwise the list is empty.
4. Focus `.cm-content`, then `Input.dispatchKeyEvent` with `modifiers: 10`
   (Ctrl + Shift) + Enter = evaluate whole document. Plain Ctrl+Enter (`2`)
   evaluates only the current block/line.
5. Collect `Runtime.consoleAPICalled` and `Runtime.exceptionThrown`.

Traps:

- **Do not `JSON.stringify` Strudel patterns** — they contain `BigInt`, and the
  probe dies with `Do not know how to serialize a BigInt`, hiding the real
  argument. Describe `typeof`, constructor name and `Object.keys` instead.
- Console output that merely starts with `[foxy]` includes the normal
  `[foxy] ready — …` log. Filter on `type === "error"` before treating it as a
  failure.
- `Runtime.evaluate` **does not go through `compile()`**. A smoke test built only
  on it cannot catch a string-lowering bug. The compiler path needs the editor
  keyboard shortcut (or a direct `compile()` unit test).

## Play strings: characters vs rests

| Character | Sample (default map) |
| --- | --- |
| `x` | `bd` |
| `o` | `sd` |
| `-` | `hh` |
| `=` | open hat |
| `*` | clap |
| `~` | crash |

`.` and whitespace are rests. `-` is **not** a placeholder — it is a closed
hi-hat, which is why `play("----")` on a "snare" player sounded like hats.

The player handles rests, not the parser: `Player._expand()` returns early for
`"."` or a blank string, so the step is consumed without emitting an event.
Parser output is unchanged (rests are ordinary characters), which keeps the
play-string AST and event contract stable.

## Timing facts

- `Clock` uses a piecewise tempo map; `clock.now()` never jumps on a bpm change.
- Durations come from `clock.beatDuration(beats, atBeat)`; `beatsToSeconds()` is
  an absolute position conversion and is wrong for note length.
- `clock.bpm = x` is immediate and beat-continuous. `session.setBpm(x)` is
  next-bar quantised. Numeric past tempo beats throw `RangeError`.
- `test/clock.test.js` must freeze the clock (`time: () => 0`) when asserting
  exact seconds, because the setter samples real time to keep phase continuous.

## Verification commands

```bash
# Foxy core
npm test                                   # 140 tests

# webdron core (from webdron/)
node --test packages/core/tests/compile.test.mjs

# end-to-end wiring (needs webdron dev server + Chromium)
CHROME=/path/to/chrome npm run test:webdron
```
