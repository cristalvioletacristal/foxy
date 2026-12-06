---
name: State-of-the-Art Engineering
description: Guides planning, implementation, review, refactoring, and LLM-assisted coding with validated, production-proven practices. Use when asked for best practices, state-of-the-art or production-ready work, technical decisions, bug fixes, system/API/UI design, dependency choices, code review, or improvements to security, reliability, performance, accessibility, or maintainability.
---

# State-of-the-Art Engineering

Use for code, design, architecture, reviews, and AI-generated changes. "State-of-the-art" means current, proven, and documented for this stack — not novel or unverified.

## Non-negotiables
- **Inspect first:** read relevant code, tests, configs, and docs before editing. Follow project instructions and conventions (AGENTS.md, README/CONTRIBUTING, CI, scripts, naming, module boundaries).
- **Ground claims:** verify behavior/APIs against existing code or official docs. Never invent APIs, flags, config keys, file paths, or dependencies.
- **Smallest sound change:** meet acceptance criteria with minimal blast radius. No speculative abstractions, drive-by refactors, or unrelated formatting churn.
- **Secure/correct by default:** handle edge cases; validate untrusted input; enforce authz at the resource boundary; protect secrets/PII; fail safely with actionable errors.
- **Proven over hype:** prefer stdlib/platform and existing project patterns; add dependencies only when mature, maintained, licensed appropriately, and clearly worth the cost.
- **Verified:** run relevant checks. If a check cannot run, state exactly what was skipped and the residual risk.
- **Ground claims:** verify behavior/APIs against existing code or official docs. Never invent APIs, flags, config keys, file paths, or dependencies.
- **Research when needed:** for unfamiliar APIs, version-specific behavior, or “best practice/state-of-the-art” claims, consult current primary docs/standards (use web search/fetch when local context is insufficient). Prefer official/standards sources over secondary blogs, and state the evidence/basis for the choice.
- **Smallest sound change:** meet acceptance criteria with minimal blast radius. No speculative abstractions, drive-by refactors, or unrelated formatting churn.

## Workflow
1. **Clarify** - capture goal, non-goals, acceptance criteria, and constraints (compatibility, security, performance, UX, timeline). Make the smallest safe assumption when ambiguous and state it.
2. **Map context** - locate the owning code path, tests, contracts/schemas, and quality gates. Identify commands the project already uses (package scripts, Makefile, task runner, CI).
3. **Choose approach** - pick the simplest proven option that fits constraints. Prefer reversible changes; use feature flags/toggles for risky rollouts.
4. **Implement** - define explicit contracts/types at boundaries; keep data flow clear; use clear names; remove dead code; keep comments for non-obvious intent only.
5. **Verify** - run the narrowest relevant check first (targeted test/lint/typecheck), then broader required gates. Add or update tests when behavior changes.
6. **Report** - summarize what changed, why, commands/checks run, results, and remaining risks/gaps.

## Decision heuristics
- **Use a dependency when:** stdlib/existing dep is insufficient, the problem is non-trivial (crypto, auth, parsing, date/time zones), and the package is actively maintained, widely adopted, and small enough for the need. Otherwise prefer built-in code.
- **Change an API when:** the contract is explicit, versioned or backward-compatible (expand/contract), and callers/tests/docs are updated together.
- **Optimize when:** a measurement/profile/budget shows a problem, or obvious waste is clear (N+1, repeated heavy work, unbounded memory/load). State the evidence.
- **Refactor when:** it reduces risk or unlocks the requested change. Keep refactors separate from behavior changes when possible.
- **Deviate from convention when:** the existing pattern is unsafe, deprecated, or blocks correctness; document the reason and migration impact.

## Domain checks (apply when relevant)
- **Contracts/APIs:** typed or schema-validated inputs/outputs; consistent errors/status codes; pagination/limits for lists; compatibility/versioning for breaking changes.
- **Reliability:** timeouts on I/O; bounded retries with backoff+jitter only for safe/idempotent operations; idempotency keys where needed; cleanup resources; bound concurrency and payload sizes.
- **Security/privacy:** OWASP basics (validate input, encode output for context, least privilege, deny-by-default authz); no secrets in code/logs; parameterized queries; safe defaults (TLS, CSRF/CORS as applicable); vetted/pinned dependencies.
- **Performance:** avoid N+1 and unbounded work; stream/paginate large datasets; cache only with explicit keys, TTL/invalidation, and correctness guarantees.
- **UI/accessibility:** semantic controls and labels; keyboard/focus/visible focus; contrast and non-color cues; WCAG 2.2 AA where applicable; loading/empty/error/success/disabled states; responsive/mobile-safe; reuse design system tokens/components.
- **Data/migrations:** versioned, repeatable, tested migrations; prefer backward-compatible rollout (expand/contract); enforce integrity constraints; plan backfill/rollback for destructive changes.
- **Observability/ops:** structured logs/metrics/traces for critical paths; actionable errors without leaking secrets/PII; include correlation IDs where available.

## LLM coding protocol
- **Spec:** state goal, context, constraints, acceptance criteria, and non-goals before generating code.
- **Context pack:** include only relevant files, interfaces, errors/logs, tests, and conventions.
- **Slice:** make one coherent change at a time; keep diffs reviewable.
- **Oracle:** add or identify the test/check that proves the change; run it after each slice.
- **Audit as untrusted:** review generated code for wrong assumptions, invented APIs/deps, security/privacy issues, data loss, error-handling gaps, and missing edge cases.
- **Minimal diff:** accept only task-needed changes; reject unrelated refactors/format churn.
- **Refactor after green:** simplify only after behavior is verified.

## Review mode (bugs/PRs/AI-generated patches)
- Check behavior first: does it meet the requirement and preserve intended existing behavior?
- Check boundaries: input validation, authz, errors, timeouts/retries, resource cleanup, data integrity.
- Check evidence: tests/checks cover the change and key edge cases; claims match actual code/docs.
- Flag risk: security/privacy issues, breaking changes, missing rollback/migration safety, unverifiable assumptions.

## Micro-patterns
- **Bug fix:** reproduce -> add failing test/check -> smallest fix at root cause -> rerun targeted checks.
- **New endpoint:** follow existing route/auth/schema patterns -> validate input -> enforce authz -> return consistent errors -> add happy/edge/auth tests.
- **UI change:** reuse component/token -> semantic/labelled control -> keyboard/focus/contrast -> loading/empty/error states -> responsive check.
- **Dependency choice:** prove need -> compare stdlib/existing dep -> check maintenance/license/security footprint -> document reason.
- **LLM patch review:** read diff line-by-line -> verify APIs exist -> run checks -> reject invented or out-of-scope code.

## Done checklist
- [ ] Requirement met; assumptions and non-goals stated when relevant.
- [ ] Existing patterns/gates followed, or deviation justified.
- [ ] Boundaries handled (validation, authz, errors, timeouts/resources) where relevant.
- [ ] Security/privacy/performance/a11y/data impact considered where relevant.
- [ ] Tests/checks run and reported; gaps/risks explicitly named.
- [ ] Diff is minimal and reviewable; no secrets, debug leftovers, dead code, or invented APIs/deps.
