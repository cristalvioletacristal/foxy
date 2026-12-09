# Cleanup and loose-ends audit

Everything this session left behind, and what happened to it. Written so the
session can be closed without re-reading the whole conversation.

## 1. The leftover `.opencode/agent/` directory

**What it was:** three untracked files written in an older, wrong shape —
`docs.md` contained bare JSON with no frontmatter, `reviewer.md` was JSON with
`edit: "deny"`, and `tester.md` was a copy-paste of the reviewer with different
permissions. All three named a non-existent `mode`/`permission` schema, and
`tester.md` said "Never modify files" while allowing edits to tests. Nothing in
the repo referenced them; the tracked versions live in `.opencode/agents/`.

**Why it existed:** a first attempt at agent configuration before the current
`.opencode/{agents,commands,skills}/` layout was settled. The tracked layout has
one docs agent, a `livecheck` command, a `docs-sync` command, and the
`foxy-live` skill.

**Also found:** an empty sibling directory `.opencode/command` (singular),
created in the same attempt. Empty directories are invisible to git, so it
survived in the working tree only. Removed with its files.

**Inspiration worth keeping:** exactly one idea — a **read-only reviewer** that
ranks findings by severity and never edits. `tester` was rejected: its
description was wrong, its prompt contradicted its permissions, and test quality
is already covered by the global `test-forge` skill plus the `foxy-live` skill's
"add a regression test for every behavior change" rule. The `docs` idea was
already implemented, better, in `.opencode/agents/docs.md` (frontmatter,
permission list, repo-specific facts).

**What was salvaged:** `.opencode/agents/reviewer.md`, rewritten in the current
V2 frontmatter format (`description`, `mode: subagent`, `permissions` list) with
Foxy's real invariants (player identity, clock continuity, quarantine, event
contract, the two webdron seams, honest audio claims), shell allowed for
`git diff`/tests but `git push` and `git reset --hard` denied. Referenced from
`AGENTS.md`.

**Disposition:** `.opencode/agent/` and `.opencode/command/` deleted;
`.opencode/agents/reviewer.md` committed.

**Check:** the shape was verified against the OpenCode V2 agents documentation,
not guessed. The old files used V1-era keys that V2 no longer reads, which is
why they had no effect.

## 2. Loose ends from the conversation

| Item | Status |
| --- | --- |
| Foxy silent in webdron | Fixed: orbit reserved and routed to `masterOutput`. Confirmed audible by the user. |
| `needs a non-empty synth name` | Fixed: `registerPlainStringCall()` keeps play strings literal. Confirmed by the user in the editor. |
| Confusing drum API / player names | Fixed: `p1..p9` labels, one play call per drum machine, character→sample table in docs. |
| `.` rests | Implemented; whitespace kept for FoxDot compatibility. Tests added. |
| Webdron examples | Rewritten around voice labels and dot rests; all four play. |
| Docs drift after the changes | README, SPEC, LIVECODING, WEBDRON-INTEGRATION, PERFORMANCE-CHECKLIST, ROADMAP, CHANGELOG, FOXDOT-PARITY updated. |
| Smoke test gave false confidence | Now evaluates an example through the real editor + compiler and fails on `[foxy]` console errors. Proven to fail when the fix is removed. |
| Clock test flake (`0.99900007`) | Fixed by freezing clock time. |
| Bypassing webdron's real audio context | Fixed earlier in the cycle (plugin binds `core.ac`). |
| Webdron commit review for bloat (`d2f14ad..HEAD`) | Done. Only Foxy-support files changed: `audio.mjs`, `kinds.mjs`, `compile.mjs`, `nuxt.config.ts`, the plugin, the four examples. Nothing to revert. |
| `package-lock.json` at the repo root | One-off artifact from an npm/npx run during the session (260 bytes, no dependencies). Deleted. It has not reappeared after `npm test` / `npm run test:webdron`. |
| `opencode.json` briefly showed an `agent-hub` MCP block | Not present in the committed file; that edit was reverted. No action. |
| Throwaway probes in `/tmp/opencode/` | Deliberately not committed. Their durable form is `tools/webdron-smoke.mjs`; the method is written down in `TECHNICAL-NOTES.md`. |
| `.opencode/agent/` (wrong-format files) and `.opencode/command/` (empty) | Documented and removed; one idea salvaged as `.opencode/agents/reviewer.md`. See section 1. |
| Historical journal examples that are now wrong | Left as written (they are snapshots), with a pointer at the top of the 2026-12-08 entry marking it historical. |
| `FoxDot/` and `sc3-plugins/` | Untouched, as required. |

## 3. Verification at close

| Check | Result |
| --- | --- |
| `npm test` | 140 pass, 0 fail |
| webdron `compile.test.mjs` | 41 pass, 0 fail |
| `npm run test:webdron` | PASS — orbit `0`, `schedulingVerified: true`, compiled example players emit events, 0 exceptions, 0 `[foxy]` errors |
| Manual audible check (user, real browser) | **PASS** — all four examples sound; re-evaluating a block updates in place |
| Foxy working tree | clean after the closing commits |
| Webdron working tree | clean; HEAD matches the recorded Foxy gitlink |
| Submodule pointer | `7049821`, identical to `webdron` HEAD |

## 4. Should we push?

Not yet, and there is no technical pressure to.

- All Foxy work is committed on `main`; all webdron work is committed locally
  (ahead of `origin/master`, nothing pushed). A local commit is as durable as a
  local branch — pushing only matters for backup and sharing.
- The user's own criterion ("after I'm sure it's working fine") is the right
  one. Suggested trigger: after one full rehearsal (multiple players, a tempo
  change, `only`, `hush`, and edits mid-groove).
- When pushing: webdron points at a Codeberg remote and is a nested checkout.
  `AGENTS.md` says not to push or rewrite it unless asked. Decide separately
  whether the webdron commits should go upstream at all, or stay as a local
  integration branch.
- Before or with the push, pick the version: `CHANGELOG.md` still has these
  changes under `[Unreleased]`. The orbit support is a feature and the compiler
  seam is a fix, so `0.2.1` (patch, since `orbit` is additive and nothing
  breaks) or `0.3.0` (minor, if treated as a feature release). Nothing has been
  tagged.

## 5. Genuinely open (not blocking closure)

1. `registerPlainStringCall()` is a webdron core change made for Foxy. Upstream
   it, or keep it documented as a host hook, rather than carrying it silently.
2. No Strudel cycle/phase lock — Foxy follows tempo, not the transport position.
3. Pitched synth mapping is basic (waveform names only; `pads` is silent unless
   the host registers it).
4. No packaged build or types for Foxy.
5. No full-set rehearsal yet: the manual check proved sound and in-place edits,
   not a 30-minute set under edits.
