---
description: Guide the manual audible check of a Foxy release in a real browser
---

Guide the human audible check and record the outcome. This check cannot be
automated: a headless browser proves wiring, never sound.

## Before the check

1. The webdron dev server must be running (`cd webdron && pnpm dev`).
2. The checkout must carry the **patched** plugin — see `/webdron-sync`. The
   local checkout is a gitignored build of `patches/webdron/` and is often
   stale, which means the check would be of the wrong code.
3. Open `http://localhost:3000/`, click once to unlock audio, start the
   transport. The AudioContext must be running (`foxy.audioStatus()`).

## The checklist

Ask the human to do each of these and say what they heard. Record the answer
verbatim — "it drifted" and "it did not drift" are different findings, and so
is "I could not tell".

1. **Sound at all.** `p1.play("x.o-x.o-", {dur: 1/4})` — is there a kick and a
   snare, in time, at the right tempo?
2. **The pattern character.** `p3.play("-.-.-.-.-.-.-.-.", {dur: 1/16})` — is
   that a closed hi-hat (it is a closed hat in both FoxDot and superdough),
   and is `p1.play("h", ...)` silent (FoxDot's "h" is a finger snap, which the
   loaded sample pack cannot provide, so Foxy is silent)?
3. **Phase under re-evaluation.** Re-evaluate the *same* line several times
   while it plays. The pattern must stay locked to the beat and must not walk
   across the bar. (This is ADR 0003.)
4. **Phase across a length change.** Re-evaluate with a *different* number of
   characters. The new pattern must enter where the cursor is
   (`step % newLength`), not from the top, and must not jump the bar.
5. **The update boundary.** `p1.setQuantise("bar")`, then re-evaluate: that
   voice's changes must now land on the bar instead of the next step.
   `p1.setQuantise("step")` puts it back.
6. **Tempo.** `setcps(0.6)` (or `foxy.setBpm(150)`): the tempo must follow and
   the playhead must not jump. `foxy.status().bpm` must not flicker.
7. **A stall.** Switch to another tab for a minute and come back. The music
   must resume in time, not as a burst of stale notes, and not with a hole
   bigger than a beat or two. (This is ADR 0004.)
8. **Errors.** Evaluate `p1.play("")` — the voice must report the error and the
   other voices must keep playing. Then `foxy.hush()`: everything must stop
   immediately.
9. **Identity.** Evaluate the same line again — there must be no doubled or
   overlapping voice.

## Record

Write the result into the journal entry for the release
(`journal/<date>-<slug>/CURRENT-STATE.md`): what was checked, what was heard,
and — plainly — what was **not** checked. If anything surprised the human,
that is the most valuable line in the file; quote it.
