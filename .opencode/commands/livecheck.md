Run the Foxy live-coding checks and report the result.

1. Run `npm test` in the repository root.
2. Check whether the webdron dev server is reachable at `http://localhost:3000/` (for example `curl -s -o /dev/null -w "%{http_code}" http://localhost:3000/`).
3. If reachable, run `npm run test:webdron` in the repository root. If not reachable, skip it and say why (needs `tools/setup-webdron.sh` then `cd webdron && pnpm dev`, and Chromium).
4. Summarize:
   - `npm test`: pass/fail and counts if shown.
   - `npm run test:webdron`: pass/fail/skipped.
   - `schedulingVerified`: true/false/not reported (explain that headless Chromium can freeze `AudioContext.currentTime` with no audio device).
   - Manual audible check still required? Answer yes unless a real browser audio check was actually performed.
5. Do not claim audible sound was verified by the headless smoke test. Do not fix code unless asked; report failures with the key error.
