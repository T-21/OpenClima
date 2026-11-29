# OpenClima: notes for coding agents

- Monorepo with pnpm workspaces. Node 22.13+ (uses `node:sqlite`).
- `pnpm test` must stay green; `pnpm typecheck` must pass.
- Functions in `packages/core/src/functions` are pure: no timers, no I/O, time from `ctx.now`.
  They push claims (`ctx.claims`), heat targets and events. Add a test for every behaviour change.
- Never send commands from core. The server applies `TickResult.desired` through the adapter.
- Every change to the heat pump must be explainable from the log (event with source and reason).
- Dashboard strings live in `apps/web/src/i18n.ts` (en + nl). Keep common IT and heat pump terms in
  English in the Dutch texts (setpoint, SoftStart, DHW, shift, entity).
- Author: Toine Pel. License: AGPL-3.0 with CLA.
