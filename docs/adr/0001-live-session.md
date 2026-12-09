# ADR 0001 — One live session owns identity and scheduling

- **Status:** accepted
- **Date:** 2026-12-08

## Context

Foxy currently has three player registries:

- `src/runtime.js` (`createFoxyRuntime`) on `main`,
- `src/session.js` on the `foxdot-style-sugar` branch,
- an inline `Map` in `webdron/packages/website/plugins/foxy.client.js`.

`createWebdronBridge().player(name)` returns a new `Player` on every call, so
re-evaluating a block creates duplicate scheduler players. There is no single
place that owns "the live set": identity, lifecycle, quantization, errors and
backend wiring are spread across adapters.

## Decision

Introduce `FoxySession` (`createSession`) as the one layer that owns:

- the clock and scheduler,
- the name -> `Player` registry,
- the sink/backend,
- quantization policy for new players and updates,
- error routing and player quarantine,
- lifecycle (`start`/`pause`/`hush`/`only`/`dispose`) and `status()`.

`createFoxyRuntime` and `createWebdronBridge` become thin adapters over the
session; they must not own registries of their own. Hosts (webdron, standalone)
evaluate code and call `session.play(...)`. Foxy core does not `eval`.

## Consequences

- One player per name is enforced in one place; the duplicate-player bug cannot
  reappear in an adapter.
- Adapters get smaller and tests target one seam.
- `createWebdronBridge().player()` becomes memoized; `createFoxyRuntime` keeps
  its callable shape but delegates.
- The `foxdot-style-sugar` `session()` helper is not merged; its syntax sugar can
  be revisited after the live session exists.
- Breaking change is acceptable pre-1.0; the event object contract stays stable.

## Alternatives considered

- **Keep registries per adapter.** Rejected: this is the current bug.
- **Make `Player` own the registry.** Rejected: a voice should not know about
  other voices or the backend.
- **Put the registry in `Scheduler`.** Rejected: the scheduler should stay a
  timing engine; identity and policy belong to the session.
