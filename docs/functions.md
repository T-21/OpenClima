# Functions

All functions start switched off. Configure them in this order, one at a time, and watch the
result for a few days before adding the next:

1. **CCC** (the base water temperature)
2. **RTC** (correction from the room)
3. **SoftStart** (how each run starts)

Then the rest, as you need them. When you think a function misbehaves, switch it off first and
see whether the behaviour changes.

## How the water setpoint is made

For every zone that OpenClima manages (*Let OpenClima manage this zone*):

```
direct mode:  base (CCC or manual setpoint) + RTC + night reduction + SoftStart  → clamp → round → send
curve mode:   manual shift + RTC + night reduction + SoftStart                    → clamp −5…+5 → round → send
```

The dashboard shows this chain per zone. Before a new whole-degree value is sent, three guards
apply:

- **Deadband** (default 0.3 K): the unrounded value must clearly pass the half-degree boundary.
- **Back-and-forth hold** (default 240 s): a change in the opposite direction of the previous one
  waits. A gradual ramp in one direction is not delayed.
- **Defrost hold**: the setpoint stays unchanged while the unit defrosts.

SoftStart decreases and jumps of 3 K or more always go through immediately.

In direct mode OpenClima writes the setpoint with `SetCurves` (zone heat target), which works for
both water and thermostat sensor settings. In curve mode it writes the shift with
`SetZ1HeatRequestTemperature`.

## Custom compensation curve (CCC)

Water temperature from the outside temperature, interpolated between 2 to 6 points. The curve
uses the *outside temperature* sensor, which can be any sensor (a sensor in the shade, a weather
station, a Home Assistant weather entity). The heat pump's own sensor is often affected by sun.

- In **direct** mode the CCC result is the base setpoint.
- In **curve** mode the heat pump uses its own curve. *From heat pump* copies that curve into
  OpenClima; *To heat pump* writes OpenClima's coldest and warmest point to the heat pump.

## Room temperature correction (RTC)

`dt = room − room setpoint`. Bands select a correction:

| Example band | Correction |
| --- | --- |
| dt ≥ +1.0 | −3 K |
| dt ≥ +0.6 | −2 K |
| dt ≥ +0.3 | −1 K |
| between | 0 |
| dt ≤ −0.3 | +1 K |
| dt ≤ −0.6 | +2 K |
| dt ≤ −1.0 | +3 K |
| dt ≤ *very cold* | custom (optionally reached gradually) |

A room temperature hovering on a band boundary keeps the current band (0.1 K hysteresis). When the
room sensor is stale, the last correction is kept rather than dropping to zero.
Statistics show the *average RTC correction per day*: if it is high every day, the CCC curve is
too low.

## SoftStart

After a compressor start a Panasonic runs at high frequency until the return water nears the
target. SoftStart lowers the setpoint to just above the flow temperature; the unit's controller
then sees "almost there" and modulates down within minutes. The compressor runs low and long,
which means a higher COP and fewer starts.

| Phase | Setpoint | Notes |
| --- | --- | --- |
| startup | flow + *startup margin*, at least base − 5, at most base + 7 | increases wait *startup step delay* |
| evaluating | flow − 1 | 10 seconds |
| stable | flow − 1, limited to base + [lowest, highest correction] | if the compressor stays above the relaxed frequency, startup repeats (at most *repeat startup*) |
| releasing | correction moves 1 K toward 0 every *release step* | |
| done | no correction until the compressor stops | |

The flow temperature is rounded up with hysteresis, so a flow temperature hovering around a whole
degree does not make the setpoint flip. With a buffer tank, the buffer delta is taken into account
and the setpoint never drops below the buffer temperature.

*Restart SoftStart after a defrost* (default on) starts a fresh cycle after every defrost.

Relaxed frequency: 36 Hz for T-CAP units below 5 °C outside, otherwise 21 Hz (or a fixed value).

### SoftStart quiet mode

Puts the unit in a quiet level while waiting for the next run and during the first minutes of a
run, then returns to the default level. Not active during hot water and defrost. A schedule that
sets the quiet level changes the default level while this add-on is on.

## Night reduction

While *active*: water correction (for example −2 K) and an optional room setpoint offset for RTC.
Switch *active* with two schedules (evening on, morning off).

## Pause heating when too warm

When the room is *off above* kelvin above its setpoint, heating pauses:

- *Hot water only when possible, otherwise off* (default): switches to DHW-only when the operating
  mode includes hot water, otherwise switches the heat pump off.
- *Switch the heat pump off*
- *Hot water only*

It resumes when the room drops to *resume at*. The previous state is restored. Not active during
hot water runs, Solar²DHW or cooling.

## Hot water runs

A forced hot water run from the remote controller stores the operating mode, switches to hot water
only and restores the mode afterwards. Over MQTT those steps are skipped, so OpenClima does them:

1. switch to *DHW only*, 2. force the run, 3. detect the end (the unit drops the force flag and the
tank is near target), 4. restore the operating mode after *restore delay* (10 s after a manual stop
or a sterilization run).

A mode change you make during a run is kept and applied when the run ends.

### Auto hot water

Starts a run when the tank drops below a temperature (at most once per 30 minutes).

## Solar²DHW

Heats the tank with surplus solar power. Needs a grid power sensor (P1).

- *Start when*: export power above a threshold for a while, energy exported today, or net result
  today.
- During the run the hot water target is raised; afterwards the previous target is restored.
- Optional: turn the heat pump on, use a forced run, stop when importing again, maximum runs per
  day, maximum duration.

## Pump speed

Maximum pump duty for standby (compressor off), room heating and hot water. Too low causes many
stops and starts; too high keeps the compressor at high frequency for longer.

## Cooling with dew point protection

The cooling water setpoint never drops below the dew point of the room plus a margin (needs room
temperature and humidity sensors) and never below a minimum. Works with cooling in direct mode.

## Schedules

Each schedule has a time, days, one action and optional conditions. Every condition *skips* the
action when true:

- hot water above …, outside above/below …, room above/below …
- last sterilization / hot water at target / this schedule less than … hours ago

Actions: heat pump on/off, room setpoint, water setpoint or shift, night reduction on/off, heat
hot water, sterilization, hot water target, quiet level, operating mode, switch a function.

Turn off the heat pump's own weekly schedule to avoid conflicts.

## Control modes

- **Active**: functions send commands.
- **Shadow**: functions run and log *would send …*; manual actions still work. Use this to compare
  with another controller.
- **Read-only**: nothing is sent at all.
