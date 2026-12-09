# Current State (pickup notes)

**Snapshot time:** 2026-12-09 (after the audio-route and compiler fixes)
**Repo:** `/home/violeta/git-repos/foxy`
**History:** [README.md](README.md) (what happened), [TECHNICAL-NOTES.md](TECHNICAL-NOTES.md) (mechanisms).

## What works now

- `npm test` -> **140 pass, 0 fail**.
- webdron `packages/core/tests/compile.test.mjs` -> **41 pass, 0 fail**.
- `npm run test:webdron` -> **PASS**:
  - one player survives re-evaluation, `foxy(name)` memoized
  - Foxy has a routed superdough `orbit` (audio reaches `masterOutput`)
  - a pitched `saw` voice starts
  - `setcps(1)` -> 240 bpm
  - `foxy drums` evaluated through the **real editor + compiler** starts every
    player with events
  - no page exceptions, no `[foxy]` console errors
  - `schedulingVerified: true` when the headless audio clock advances

## Not verified

- **Audibility in a real browser.** Headless Chromium can report a running
  `AudioContext` whose `currentTime` never advances. A running clock, a routed
  orbit and scheduled events prove wiring, not sound. This is the user's check.

## How to use it

Start webdron (`cd webdron && pnpm dev`), open `http://localhost:3000/`, click
once to unlock audio, start transport, then evaluate blocks in the editor
(`Ctrl+Enter` = block, `Ctrl+Shift+Enter` = whole document):

```js
p1.play("x.o-x.o-", {dur: 1/4})                  // one drum machine
p2.play("..o...o...o...o.", {dur: 1/8, amp: 0.8})
p3.play("-.-.-.-.-.-.-.-.", {dur: 1/16, amp: 0.35})
p4.play("saw", [0, 3, 5, 7], {dur: 1/4, oct: 4})

p1.play("x..ox..o", {dur: 1/4})   // update in place, no duplicate
foxy.stop("p1")                   // graceful, next step
foxy.hush()                       // silence now
foxy.only("p1")                   // keep one voice
foxy.status()
foxy.audioStatus()                // {state, currentTime, sampleRate, orbit}
```

A player name is only a label. In a play string each character selects a sample
(`x` kick, `o` snare, `-` closed hat, `=` open hat, `*` clap, `~` crash); `.` or
whitespace is a rest. Double-quoted strings work because the plugin registers
its globals with `registerPlainStringCall()`; single quotes work anywhere.

## Two fragile seams (read before changing)

1. **Orbit routing.** webdron sets `connectToDestination = () => {}`; anything
   playing superdough directly must reserve an orbit with
   `core.nextOrbitNumber()` and call `core.connectOrbitToMaster(orbit)`.
2. **Plain-string registration.** webdron's compiler turns double-quoted
   strings into mini-notation. Foxy globals must be registered with
   `registerPlainStringCall()` before user code compiles, or play strings arrive
   as `Pattern` objects and `Player.play()` throws
   `needs a non-empty synth name`.

Both are covered by tests. If a new Foxy global takes a string, register it.

## Git state

### Foxy (`main`)

- `0a36c42` feat(sinks): support a host-routed superdough orbit
- `dc58e03` feat(player): accept dot rests in play strings
- `87e0962` test(webdron): verify orbit routing and p1 voice labels
- `631002f` docs: document voice labels, dot rests and the webdron audio route
- `6ccbc3a` chore(webdron): point submodule at the audio-routing fix
- next commit: the compiler-seam fix, docs and this journal entry

### Webdron (submodule, ahead of `origin/master`, nothing pushed)

- `95819df` fix(foxy): route audio through the master and clarify drum strings
- next commit: `registerPlainStringCall()` + plugin registration + compile test

## Next steps

1. **User does the manual audible check** with sound on.
2. Decide whether to push the webdron commits and the Foxy submodule pointer.
3. Consider upstreaming `registerPlainStringCall` (or keeping it as a documented
   host hook) instead of carrying it as a local patch.
4. Remaining gaps: no Strudel cycle/phase lock (tempo only), basic pitched-synth
   mapping, no packaged build/types, no Flok adapter.
5. `.opencode/agent/` is an untracked leftover (old-format agent files; the
   tracked ones are in `.opencode/agents/`). Left untouched.
