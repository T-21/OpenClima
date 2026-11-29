# Sensors

On the Sensors page you choose, per value, where it comes from:

| Value | Used by | Fallback |
| --- | --- | --- |
| Outside temperature | CCC, statistics, schedule conditions | heat pump outside sensor |
| Room temperature zone 1 / 2 | RTC, pause heating, climate entities | heat pump room thermostat (if wired) |
| Room temperature for cooling, room humidity | Cooling with dew point protection | none |
| Grid power (P1) | Solar²DHW, statistics | none |

## Sources

- **Heat pump**: any value HeishaMon publishes, including 1-wire sensors (`1wire/<id>`) and S0
  meters (`s0/Watt/1`).
- **MQTT topic**: any topic on the broker. Plain numbers work directly; for JSON, enter the field
  (`temperature`, `ENERGY.Power`, `data.0.value`). Without a field, `value`, `state`,
  `temperature` and `power` are tried.
- **Home Assistant**: any numeric entity; optionally an attribute (for example
  `current_temperature` of a climate entity).

Per sensor:

- **Multiply / add** for unit conversion or calibration.
- **Stale after**: without an update for this long the value counts as missing. Room sensors then
  fall back to the heat pump (if enabled); RTC keeps its last correction.
- **Smoothing**: light or strong filtering for noisy room sensors.

## Grid power (P1)

Choose the unit (W or kW) and what a positive value means. Most P1 meters (DSMR Reader, HomeWizard,
Home Assistant DSMR) report net power with *positive = import*. OpenClima integrates the power into
today's import and export energy.
