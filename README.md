# OpenClima

Open source heat pump control with a modern dashboard and Home Assistant integration.
First adapter: **Panasonic Aquarea via [HeishaMon](https://github.com/Egyras/HeishaMon)**.

OpenClima runs next to your heat pump (on a Raspberry Pi, a NAS, a server or as a
Home Assistant add-on), reads everything HeishaMon publishes and steers the heat pump
with functions that make it run low and long: a custom heating curve with any outside
sensor, room temperature correction, SoftStart after every compressor start, night
reduction, smart hot water and solar surplus use.

- **Local.** No cloud, no account. MQTT in, MQTT out.
- **Safe by design.** Every function starts off. Shadow mode lets you compare with your
  current control before OpenClima sends anything. Each command is confirmed by the heat
  pump, rate limited and retried.
- **Explains itself.** Every change has a reason in the log: which function, which value,
  why it was held back.
- **Home Assistant native.** An *OpenClima* device with climate, water heater, switches,
  numbers and statistics appears automatically (MQTT discovery). Any HA sensor can be an
  input.

## Install

### Home Assistant add-on (easiest)

1. Settings → Add-ons → Add-on store → ⋮ → **Repositories** → add
   `https://github.com/T-21/OpenClima`.
2. Install **OpenClima**, start it and open it from the sidebar.

The add-on uses Home Assistant's MQTT broker and sensors automatically. See
[addon/DOCS.md](addon/DOCS.md).

### Docker

```bash
docker run -d --name openclima --restart unless-stopped \
  -p 8099:8099 -v openclima-data:/data \
  ghcr.io/t-21/openclima:latest
```

Open `http://<host>:8099` and follow the setup. With Docker Compose (optionally including a
Mosquitto broker): [deploy/compose.yaml](deploy/compose.yaml).

Images are built for `amd64` and `arm64`.

## Functions

| Function | What it does |
| --- | --- |
| Custom compensation curve (CCC) | Water temperature from the outside temperature, with 2 to 6 curve points and any outside sensor. |
| Room temperature correction (RTC) | Raises or lowers the water temperature when a room is too cold or too warm. |
| SoftStart | After a compressor start, holds the setpoint just above the flow temperature so the compressor modulates down quickly, then releases it step by step. |
| SoftStart quiet mode | Quiet level between runs and during the first minutes of a run. |
| Night reduction | Lower water temperature and optional room setpoint offset, switched by schedules. |
| Pause heating when too warm | Heating off (or hot water only) when a room is clearly too warm. |
| Pump speed | Maximum pump speed per state: standby, room heating, hot water. |
| Auto hot water | Starts a hot water run below a tank temperature. |
| Solar²DHW | Heats the tank with surplus solar power (P1 meter). |
| Cooling with dew point protection | Keeps cooling water above the dew point. |
| Schedules | Any action at set times, with conditions that skip it. |

Details: [docs/functions.md](docs/functions.md).

## Documentation

- [Functions](docs/functions.md): what each function does and how to set it up
- [Home Assistant](docs/home-assistant.md): entities and MQTT topics
- [Sensors](docs/sensors.md): using external sensors
- [Coming from HeishaMoNR](docs/migration-heishamonr.md)
- [Architecture](docs/architecture.md): for contributors and new heat pump adapters
- [Development](CONTRIBUTING.md)

## Other heat pumps

OpenClima is brand-neutral inside: functions work on a generic heat pump model and declare
the capabilities they need. Panasonic via HeishaMon is the first adapter. Adapters for other
brands are welcome, see [docs/architecture.md](docs/architecture.md).

## License

[AGPL-3.0](LICENSE). Contributions are accepted under the [Contributor License Agreement](CLA.md).

The heat pump model table is derived from HeishaMon (MPL-2.0), see [NOTICE](NOTICE).
"Panasonic" and "Aquarea" are trademarks of Panasonic Holdings Corporation; OpenClima is not
affiliated with Panasonic.
