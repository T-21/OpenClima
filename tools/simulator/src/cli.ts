import { createServer } from 'node:net';
import mqtt from 'mqtt';
import { command, initialState, step, topics } from './model.js';

/**
 * Usage: pnpm dev:sim [-- --broker] [--url mqtt://host:1883] [--prefix panasonic_heat_pump] [--speed 10] [--p1]
 *  --broker  start an embedded MQTT broker on port 1883 (no Mosquitto needed)
 *  --speed   run the model faster than real time
 *  --p1      also publish a simulated P1 meter on sim/p1/power (W, import positive) with solar export around noon
 */
const args = process.argv.slice(2);
const arg = (name: string, def?: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? (args[i + 1] && !args[i + 1]!.startsWith('--') ? args[i + 1] : 'true') : def;
};

async function startBroker(port: number) {
  const { Aedes } = await import('aedes');
  const aedes = await Aedes.createBroker();
  const server = createServer(aedes.handle);
  await new Promise<void>((r) => server.listen(port, r));
  console.log(`embedded MQTT broker on mqtt://localhost:${port}`);
}

async function main() {
  const port = Number(arg('port', '1883'));
  if (arg('broker')) await startBroker(port);
  const url = arg('url', `mqtt://localhost:${port}`)!;
  const prefix = arg('prefix', 'panasonic_heat_pump')!;
  const speed = Number(arg('speed', '1'));
  const p1 = !!arg('p1');
  const s = initialState(Date.now());
  const client = mqtt.connect(url, { will: { topic: `${prefix}/LWT`, payload: Buffer.from('Offline'), retain: true, qos: 0 } });
  const last = new Map<string, string>();
  let full = 0;

  const publish = (all: boolean) => {
    for (const [k, v] of Object.entries(topics(s))) {
      const p = String(v);
      if (all || last.get(k) !== p) {
        client.publish(`${prefix}/${k}`, p, { retain: true });
        last.set(k, p);
      }
    }
    if (p1) {
      const h = new Date(s.t).getUTCHours() + new Date(s.t).getUTCMinutes() / 60;
      const solar = Math.max(0, Math.sin(((h - 6) / 12) * Math.PI)) * 4200;
      const house = 350 + s.heatW + s.dhwW;
      client.publish('sim/p1/power', JSON.stringify({ power: Math.round(house - solar) }));
    }
  };

  client.on('connect', () => {
    console.log(`simulating HeishaMon on ${url} with prefix "${prefix}" (speed x${speed})`);
    client.publish(`${prefix}/LWT`, 'Online', { retain: true });
    client.subscribe(`${prefix}/commands/#`);
    publish(true);
  });
  client.on('message', (topic, buf) => {
    const name = topic.slice(`${prefix}/commands/`.length);
    const payload = buf.toString();
    const ok = command(s, name, payload);
    console.log(`${ok ? 'command' : 'UNKNOWN'} ${name} = ${payload}`);
    // HeishaMon answers after the next poll of the heat pump.
    setTimeout(() => publish(false), 1500);
  });

  setInterval(() => {
    step(s, 5 * speed);
    full += 1;
    publish(full % 12 === 0);
  }, 5000);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
