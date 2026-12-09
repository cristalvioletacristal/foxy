# Session Journal: audible Foxy + play strings that survive webdron's compiler

- **Date (local):** 2026-12-09
- **Repo:** `/home/violeta/git-repos/foxy` (git `main`), nested `webdron/` checkout
- **Authoring context:** OpenCode agent session (assistant) working with user `violeta`
- **Continues:** [`../2026-12-08-foxy-livecoding-webdron-session/`](../2026-12-08-foxy-livecoding-webdron-session/)
- **Purpose of this entry:** close out the two things that stopped Foxy being usable in
  webdron — it made no sound, and drum strings threw a `TypeError` — and record how
  both were proven.

## 1. What the user asked for

Pick up the live-coding work and make it actually usable in the webdron editor:
one persistent session, in-place re-evaluation, audible playback. Two concrete
complaints drove the work:

1. **Foxy was silent in webdron** while webdron's own `sd()` audio worked. The
   session reported players running, so scheduling looked fine.
2. **Pasting the examples threw an error:**
   `[foxy] TypeError: Player.play() needs a non-empty synth name`.

The API also felt wrong to read on a projector screen: a player named `bd` that
played a whole drum pattern implied the name selected the sample. It does not.
The name is only a voice label.

## 2. Why Foxy was silent (fixed)

webdron replaces superdough's direct destination connection
(`sdcontroller.output.connectToDestination = () => {}`) and mixes every producer
through its own `masterOutput` (gain → limiter → speakers). webdron's `sd()`
patterns reach it through a superdough **orbit**. Foxy called superdough
directly and never joined that chain, so it scheduled correctly and played into
nothing.

Fix, in webdron core (Foxy support only):

- `audio.mjs` now owns one session-wide orbit counter: `nextOrbitNumber()`.
- `connectOrbitToMaster(n)` wires an orbit's output into `masterOutput`.
- `kinds.mjs` uses the same allocator, so Foxy and pattern nodes cannot collide.
- The plugin reserves an orbit, connects it, passes it to the sink, and reports
  it in `foxy.audioStatus()`.

Foxy side: `createSuperdoughSink({orbit})` validates the number and adds it to
the superdough value; `createFoxyRuntime` / `createWebdronBridge` pass it
through.

Result: a headless routing probe showed nonzero Foxy output at the master
(sine peak `0.0902`, drums `0.0150`) with samples `bd`/`sd`/`hh` loaded.

## 3. Why the drum strings threw (fixed)

The error only appeared when code was evaluated in the editor, not when calling
`p1.play(...)` from the console. That difference pointed at webdron's compiler.

`webdron/packages/core/compile.mjs` rewrites **every double-quoted string** into
mini-notation: `"x.o-x.o-"` becomes `p(mnot(offset, "x.o-x.o-"))`. It only
skips this for callees declared to take plain strings (`rawStrings`), for a few
foreign functions (`samples`, `soundAlias`, `registerSound`), and for chain
methods declared that way on a signal.

`p1.play(...)` is none of those. It is a plain host global, so Foxy received a
Strudel `Pattern` object instead of a string, and `Player.play()` rejected it as
an empty synth name. The message was technically correct and completely
unhelpful: the user passed a string, and it never arrived as one.

Fix, a small explicit host seam in webdron core:

```js
// compile.mjs
registerPlainStringCall("p1");          // p1(...) and p1.play(...) take plain strings
registerPlainStringCall("foxy", "play");
```

The plugin registers `p1..p9`, `p`, and `foxy` at module scope, before any user
code compiles. Registration covers both `object(...)` and `object.method(...)`,
and the method matcher walks the callee chain so `foxy("drums").play(...)` keeps
**both** the voice name and the play string literal.

Single quotes are a no-change fallback (`p1.play('x.o-x.o-')`) because webdron
already leaves single-quoted text alone. That is documented so the library still
works against an unmodified webdron core.

## 4. Making the API readable

- **One `play` call = one drum machine.** Each character selects a sample:
  `x` kick, `o` snare, `-` closed hat, `=` open hat, `*` clap, `~` crash.
- **`.` is a rest.** Whitespace still works for FoxDot compatibility. The old
  examples used `-` as filler, which is a *hi-hat*, so `foxy("sd").play("----")`
  also triggered hats. That was the source of the confusion.
- **Player names are labels.** Examples and docs now use `p1..p9` (facades that
  already existed) instead of `bd`/`hh`/`bass`.

`Player._expand()` now returns early for `.` and blank strings, occupying the
step without emitting an event. `test/player.test.js` asserts the four steps of
`"x.o "` produce `x`, rest, `o`, rest.

## 5. How the bug was found (and the trap in the way)

The existing smoke test called Foxy through `Runtime.evaluate`, which **bypasses
webdron's compiler**, so it had been green the whole time the examples were
broken. Two throwaway probes under `/tmp/opencode/` closed that gap:

1. `eval-probe.mjs` clicked each example chip, focused the editor, sent
   Ctrl+Shift+Enter through CDP, and captured console output. Reproduced the
   `TypeError` on all four examples.
2. `args-probe.mjs` monkey-patched `Player.prototype.play` in the page to
   describe its arguments. The first version itself threw
   `Do not know how to serialize a BigInt` — Strudel patterns contain `BigInt`
   fields. Describing types/keys instead of `JSON.stringify` revealed argument 0
   was an `_f2` instance with `polyJoin`, `query`, `steps` — a `Pattern`.

That was the moment the cause became obvious.

## 6. Regression coverage

- **webdron** `packages/core/tests/compile.test.mjs`: 41 pass. New test asserts
  `p1.play("x.o-x.o-", {dur: 1/8, scale: "minor"})` keeps both strings and emits
  no `mnot`, and that `foxy("drums").play("x.o", ...)` keeps the voice name.
- **Foxy** `tools/webdron-smoke.mjs`: now evaluates the `foxy drums` example
  through the real editor (chip click + Ctrl+Shift+Enter) and requires every
  player to be playing with `eventsPlayed > 0`; also collects `[foxy]`
  `console.error` output and fails on any.
- **The test was proven to bite:** with `registerPlainStringCall` temporarily
  removed, the smoke failed with
  `an evaluated example did not play through the compiler: [["p1",false,0],…]`.
  Restored, it passes.
- A one-line flake fix: `test/clock.test.js` now freezes time
  (`time: () => 0`), because the tempo setter derives real seconds and could
  land on `0.99900007` instead of `1` on a millisecond boundary.

### Results

| Check | Result |
| --- | --- |
| `npm test` (Foxy) | 140 pass, 0 fail |
| webdron `compile.test.mjs` | 41 pass, 0 fail |
| `npm run test:webdron` | PASS — `schedulingVerified: true`, orbit `0`, `exceptions: 0`, compiled example players `p1/p2/p3` playing with `15/15/60` events |
| Manual audible check (user, real browser) | **PASS** — all four examples sound; edits update in place |

Loose ends, leftover-agent salvage and the push decision are in
[CLEANUP.md](CLEANUP.md).

## 7. Decisions worth keeping

- **Refactor, not rewrite.** `FoxySession` remains the only owner of clock,
  scheduler, registry, sink, quantisation, errors and lifecycle. Adapters stay
  thin and hold no registry.
- **Host seams are explicit and small.** One orbit allocator, one plain-string
  registration function. No eval, no host-specific branching inside Foxy core.
- **Honesty about audio.** A running clock, a routed orbit and scheduled events
  prove wiring, not audibility. Headless Chromium can report `running` with a
  stalled `currentTime`. The smoke says `schedulingVerified: false` rather than
  pretending, and the last mile stays a human check.
- **webdron changes stay Foxy-only.** Reviewed `d2f14ad..HEAD`: the only files
  touched are `audio.mjs`, `kinds.mjs`, `compile.mjs`, `nuxt.config.ts`, the
  plugin and the four examples. Nothing unrelated was introduced, so nothing
  needed reverting.

## 8. What is left

- **Manual audible check: PASSED.** The user confirmed in a real browser that
  all four examples sound and that re-evaluating a block updates the voice in
  place. Everything the automated checks could not prove is now verified.
- **No Foxy remote is configured**, so nothing can be pushed yet; all history is
  on this machine. Decide on a host, then push `main`. webdron is 8 commits
  ahead of `origin/master` (someone else's Codeberg repo) — treat that decision
  separately. See [CLEANUP.md](CLEANUP.md#4-should-we-push) for the reasoning
  and the version question.
- The unmerged `foxdot-style-sugar` branch predates the session layer and
  duplicates the play-string short form now handled by the plugin. Rebase-and-
  keep or delete; do not merge blind. See
  [CLEANUP.md](CLEANUP.md#2a-unmerged-branch-foxdot-style-sugar).
- `registerPlainStringCall` is a webdron core change made for Foxy. Worth
  upstreaming or documenting as a supported host hook rather than carrying it
  as a patch.
- No Strudel cycle/phase lock (tempo sync only); basic pitched-synth mapping;
  no packaged build/types.
- No full-set rehearsal yet: the manual check proved sound and in-place edits,
  not a long set under constant editing.
- `.opencode/agent/` (wrong-format agent files) and `.opencode/command/` (empty)
  were leftovers from an earlier config attempt. Their one useful idea became
  `.opencode/agents/reviewer.md`; both directories were removed. Details in
  [CLEANUP.md](CLEANUP.md).
