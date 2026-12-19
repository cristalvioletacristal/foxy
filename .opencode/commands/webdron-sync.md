---
description: Rebuild the webdron checkout from the patch series and prove there is no drift
agent: explorer
subagent: true
---

The local `webdron/` checkout is a gitignored build of `patches/webdron/`, and
it drifts: it still carries the pre-v0.4 plugin. A smoke test run against the
stale checkout does not test the current code — that has already produced a
misleading "PASS".

What to do:

1. **Report the drift first.** Compare the checkout with the series:
   ```bash
   git -C webdron log --oneline -3
   git -C webdron status --porcelain
   grep -n "normalizePlayArgs\|session.voice" webdron/packages/website/plugins/foxy.client.js
   ```
   Say plainly whether the checkout matches the series.
2. **Apply the series to a scratch worktree** and compare the plugin file with
   the checkout's:
   ```bash
   REPO="$(git rev-parse --show-toplevel)"
   git -C webdron worktree add /tmp/opencode/webdron-check 090786d03f26bf6550c0f076dab6ce08713d5098
   cd /tmp/opencode/webdron-check && git am "$REPO"/patches/webdron/000*.patch
   diff /tmp/opencode/webdron-check/packages/website/plugins/foxy.client.js \
        "$REPO"/webdron/packages/website/plugins/foxy.client.js
   ```
   Derive the repository's own path from `git rev-parse --show-toplevel`: the
   checkout is not always at the same place on every machine.
   Report the difference (or that there is none).
3. **Check the series applies cleanly and the core still loads on its own**
   (the rule in `patches/webdron/README.md`):
   ```bash
   cd /tmp/opencode/webdron-check
   node -e "import('./packages/core/index.mjs').then(() => console.log('core loads'))"
   ```
4. **If the checkout is stale, say so and stop.** Do not overwrite the
   checkout: rebuilding it is `tools/setup-webdron.sh` plus
   `cd webdron && pnpm install && pnpm build:core && pnpm dev`, and that is the
   owner's call. If the owner asks for it, copy the plugin file (and any other
   file the series changed) into the checkout, then leave `git -C webdron status`
   showing exactly what was copied.

Report: whether the checkout matches the series, the exact difference, and the
cleanliness of the series itself. Do not commit anything.
