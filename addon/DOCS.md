# OpenClima add-on

OpenClima controls a heat pump locally. The first supported heat pump is a
Panasonic Aquarea with a [HeishaMon](https://github.com/Egyras/HeishaMon) board.

## What the add-on does for you

- It uses the MQTT broker of Home Assistant (the Mosquitto add-on) automatically.
  There is nothing to fill in.
- It can read any Home Assistant sensor as input (outside temperature, room
  temperature, humidity, P1 grid power), without a token.
- It creates an **OpenClima** device in Home Assistant with climate, water heater,
  switches, numbers and statistics (MQTT discovery).
- The dashboard opens from the sidebar (ingress).

## Getting started

1. Make sure HeishaMon sends its data to the same MQTT broker as Home Assistant.
2. Start the add-on and open **OpenClima** in the sidebar.
3. Follow the setup: choose the language and check the HeishaMon base topic
   (default `panasonic_heat_pump`).
4. All functions start switched off. Switch them on one at a time and check the
   behaviour for a few days before adding the next one.

If you still run another controller (for example HeishaMoNR in Node-RED), start
in **shadow mode**: OpenClima then logs what it would send without sending it.

## Direct access outside Home Assistant

Port 8099 is disabled by default. If you enable it, set a dashboard password
first (Settings → Dashboard password).
