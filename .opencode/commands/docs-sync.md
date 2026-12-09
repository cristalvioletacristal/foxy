---
description: Sync roadmap, changelog, and journal with the current repo state
agent: docs
subagent: true
---

Update the project documentation for the current state. Gather facts first:

Current commits:

!`git log --oneline -12`

Working tree:

!`git status --short`

Nested webdron state:

!`git -C webdron log --oneline -8`

!`git -C webdron status -sb`

Then:

1. Run `npm test` and record the pass/fail counts.
2. If `http://localhost:3000/` is reachable, run `npm run test:webdron` and record its result plus `schedulingVerified`. If not reachable, say it was skipped and why.
3. Update only `docs/ROADMAP.md`, `CHANGELOG.md`, `AGENTS.md`, and the newest `journal/*/CURRENT-STATE.md` so they match the facts.
4. Keep phase status, next milestones, commit ranges, and test counts accurate. Move completed items out of "next".
5. Never claim audible scheduling was verified by the headless smoke test. A human must confirm sound in a real browser.

Report which files changed and anything you could not verify.
