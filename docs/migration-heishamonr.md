# Coming from HeishaMoNR

OpenClima is an independent reimplementation of the functions known from the HeishaMoNR
Node-RED flow, with a new architecture. Names map as follows:

| HeishaMoNR | OpenClima |
| --- | --- |
| WAR / CCC | Custom compensation curve |
| RTC, RTC automations | Room temperature correction, Pause heating when too warm |
| SoftStart, SoftStart Quietmode | SoftStart, SoftStart quiet mode |
| NightReduction | Night reduction |
| Pumpspeed | Pump speed |
| Solar²DHW | Solar²DHW |
| COOL | Cooling with dew point protection |
| DHW automation | Auto hot water |
| MQTT block (block all / custom / unrestricted) | Control mode (read-only / shadow / active) |
| `[WP Personal]` link nodes for sensors | Sensors page |

## Importing your settings

1. Find `global.json` in the Node-RED data folder: `context/global/global.json`
   (with the Node-RED app in Home Assistant it is usually
   `addon_configs/<id>_nodered/context/global/global.json`).
2. In OpenClima: Settings → Backup and import → **Import from HeishaMoNR**.

Imported: CCC curves and manual setpoints, RTC bands and setpoints, RTC automation, SoftStart
and its quiet mode, night reduction, pump speeds, Solar²DHW, cooling, auto hot water and the
setpoint limits. Not imported: sensor wiring and schedules; set those up on the Sensors and
Schedules pages.

After the import OpenClima is in **shadow mode**.

## Switching over

1. Run both side by side for a few days: HeishaMoNR active, OpenClima in shadow mode. Compare the
   *would send* lines in the OpenClima log with what HeishaMoNR does.
2. Set HeishaMoNR's MQTT block to *block all*.
3. Switch OpenClima to *active*.
4. Keep the Node-RED flow (blocked) for a while as a fallback.

## Differences you will notice

- Setpoint changes are held back when they would only go back and forth (deadband and
  back-and-forth hold). SoftStart decreases still go through immediately.
- During defrost the setpoint is held instead of jumping to the base value (setting).
- State survives restarts: a SoftStart cycle or hot water run continues after an update.
- Every change in the log names the function or person that caused it.
