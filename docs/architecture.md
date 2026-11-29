# Architecture

```
HeishaMon ──MQTT──► Adapter ──► HeatPumpState ─┐
Sensors (MQTT, HA, heat pump) ──► Inputs ──────┼─► Engine tick ──► Desired ──► Adapter ──► commands
Settings (SQLite) ─────────────────────────────┘        │
                                                        └─► events, status ──► dashboard, Home Assistant
```

## Packages

- **core**: the brand-neutral model (`HeatPumpState`), the settings schema (zod), the engine and
  all functions. No I/O. `tick()` is deterministic: same input, same output.
- **adapter-heishamon**: maps HeishaMon topics to the model and model commands to HeishaMon
  commands. Owns the command queue (rate limit, confirmation, retries).
- **server**: wires everything: MQTT connection, SQLite, sensor bindings, Home Assistant discovery
  and WebSocket client, API, WebSocket to the dashboard, statistics.

## The engine tick

Every 5 seconds and on relevant data changes, the server calls `tick()` with the heat pump state,
the resolved sensor inputs, the settings, the engine memory and any triggers (user actions).

Functions run in a fixed order and contribute:

- **claims** on channels (`power`, `operatingMode`, `dhwTarget`, `quietLevel`, `forceDhw`,
  `sterilization`, `pumpMaxDutyPercent`), with a priority and whether the previous value must be
  restored afterwards;
- **heat targets** per zone (the setpoint chain with deadband and back-and-forth hold);
- **events** with a stable `code` and parameters (translated in the dashboard);
- **status** per function for the dashboard and Home Assistant.

The arbiter resolves claims: the highest priority wins, and when the last restoring claim on a
channel ends, the value from before the first claim is sent back. A user change while a function
holds a channel is stored and applied afterwards.

Memory (SoftStart phase, running hot water run, leases, last sent setpoints) is persisted, so a
restart continues where it left off.

## Capabilities

Adapters declare capabilities (`heatRequest.write`, `quietMode.write`, `compressor.read`, …).
A function only runs when the adapter offers what it needs; otherwise its status is
`unavailable`.

## Writing an adapter for another heat pump

Implement `HeatPumpAdapter` from `packages/core/src/adapter.ts`:

1. fill `HeatPumpState` from your transport (MQTT topics, Modbus over a bridge, ESPHome over MQTT);
2. declare `capabilities` honestly;
3. implement `setChannel`, `setHeat`, `setCool`, `setCurve` and `action`, ideally with
   confirmation like `CommandManager` in the HeishaMon adapter;
4. add a simulator model if you can, so others can develop without the hardware.

Then add the adapter choice to the settings and the setup wizard.
