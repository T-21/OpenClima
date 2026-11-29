# Home Assistant

## Entities

With *Create entities in Home Assistant* on (default), OpenClima publishes an **OpenClima** device
through MQTT discovery. Home Assistant needs the MQTT integration on the same broker.

| Type | Entities |
| --- | --- |
| Climate | Zone 1 / Zone 2: room setpoint (RTC), mode off/heat/cool/auto, room temperature. Shown when RTC is on for the zone. |
| Water heater | Hot water: target, tank temperature; mode *performance* starts a hot water run. |
| Select | Operating mode, quiet mode, control mode (active/shadow/read-only). |
| Switch | Heat pump; zone managed by OpenClima; each function; night reduction active. |
| Number | Room setpoint, water setpoint and curve shift per zone; night reduction correction; auto hot water threshold. |
| Button | Start hot water run, start sterilization, stop hot water run, force defrost, reset error. |
| Sensor | Water target, CCC value, RTC correction, room temperature per zone; outside; SoftStart correction and phase; hot water run; compressor frequency; flow and return; power; COP now and today; energy consumed/produced today; starts today; degree days; last event. |
| Binary sensor | Gateway online, compressor running, defrosting, heating hot water, Solar²DHW active, heating paused, heat pump error. |

Zone 2 entities appear when zone 2 is active on the heat pump.

## MQTT topics

| Topic | Contents |
| --- | --- |
| `openclima/status` | `online` / `offline` (retained, last will) |
| `openclima/state` | JSON document with all entity values (retained) |
| `openclima/set/<key>` | Commands, for example `openclima/set/room_setpoint_z1` → `21.5`, `openclima/set/fn_softStart` → `ON`, `openclima/set/force_dhw` → `PRESS` |

The base topic and discovery prefix can be changed in the settings.

## Home Assistant sensors as input

- **Add-on**: works without configuration.
- **Docker / other**: enable *Use Home Assistant entities as sensors*, enter the Home Assistant
  address and a long-lived access token (Profile → Security → Long-lived access tokens).

Then choose *Home Assistant* as source on the Sensors page.

## Existing heishamon-homeassistant integration

The [heishamon-homeassistant](https://github.com/kamaradclimber/heishamon-homeassistant)
integration exposes HeishaMon's raw values. It works fine next to OpenClima. Avoid having both
change the same settings: when OpenClima manages a zone, change its setpoint through OpenClima.
