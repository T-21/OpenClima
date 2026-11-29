# Contributing

## Development setup

Requirements: Node.js 22.13 or newer, pnpm 10.

```bash
pnpm install
pnpm dev:sim      # simulated heat pump + embedded MQTT broker on localhost:1883
pnpm dev          # server on :8099 and dashboard on :5173 (with hot reload)
```

Open http://localhost:5173, enter `localhost` as broker in the setup and the simulator
appears as a heat pump. Simulator options: `--speed 10` (faster than real time),
`--p1` (simulated P1 meter on `sim/p1/power`).

```bash
pnpm test         # unit tests and an end-to-end test against the simulator
pnpm typecheck
pnpm build
```

## Repository layout

| Path | Contents |
| --- | --- |
| `packages/core` | Brand-neutral model, settings schema, engine and all functions. Pure code, no I/O. |
| `packages/adapter-heishamon` | HeishaMon topics and commands, confirmed command queue. |
| `apps/server` | Runtime: MQTT, SQLite, API, WebSocket, Home Assistant integration. |
| `apps/web` | Dashboard (React, Vite, Tailwind, ECharts). |
| `tools/simulator` | Simulated Panasonic heat pump on HeishaMon topics. |
| `addon` | Home Assistant add-on. |
| `deploy` | Docker Compose and Mosquitto example. |

See [docs/architecture.md](docs/architecture.md) for how the engine works.

## Guidelines

- Functions live in `packages/core/src/functions` and must stay pure: they read the
  tick context and return claims, heat targets and events. Time comes from `ctx.now`.
- Every behaviour change in a function gets a test in `packages/core/test`.
- Anything that changes the heat pump must be visible in the log with a reason.
- User-facing text: plain language, sentence case. Add Dutch and English strings in
  `apps/web/src/i18n.ts`.

## Pull requests

Contributions are accepted under the [Contributor License Agreement](CLA.md). The CLA
Assistant bot asks you to sign on your first pull request.
