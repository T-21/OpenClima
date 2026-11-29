import { createServer, type AddressInfo, type Server } from 'node:net';
import { Aedes } from 'aedes';
import mqtt from 'mqtt';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Runtime } from '../../../apps/server/src/runtime.js';
import { Store } from '../../../apps/server/src/store.js';
import { command, initialState, step, topics } from '../src/model.js';

/**
 * End to end: embedded broker + simulated HeishaMon + the real runtime.
 * Checks that OpenClima reads the heat pump, sends a setpoint and that the
 * heat pump confirms it.
 */
describe('end to end with the simulator', () => {
  let server: Server;
  let broker: Awaited<ReturnType<typeof Aedes.createBroker>>;
  let sim: mqtt.MqttClient;
  let rt: Runtime;
  const state = initialState(Date.now());
  const sent: string[] = [];
  const events: { code: string; source: string }[] = [];

  beforeAll(async () => {
    broker = await Aedes.createBroker();
    server = createServer(broker.handle);
    await new Promise<void>((r) => server.listen(0, r));
    const port = (server.address() as AddressInfo).port;
    sim = mqtt.connect(`mqtt://127.0.0.1:${port}`);
    await new Promise<void>((r) => sim.on('connect', () => r()));
    sim.subscribe('panasonic_heat_pump/commands/#');
    const publish = () => {
      for (const [k, v] of Object.entries(topics(state))) sim.publish(`panasonic_heat_pump/${k}`, String(v), { retain: true });
    };
    sim.on('message', (t, p) => {
      const name = t.split('/').pop()!;
      sent.push(`${name}=${p.toString()}`);
      command(state, name, p.toString());
      step(state, 1);
      setTimeout(publish, 200);
    });
    sim.publish('panasonic_heat_pump/LWT', 'Online', { retain: true });
    publish();

    rt = new Runtime(new Store(':memory:'), { version: 'test', addon: false });
    rt.patchConfig({ mqtt: { url: `mqtt://127.0.0.1:${port}` }, ui: { setupComplete: true } }, 'test');
    rt.on('event', (e) => events.push(e));
    rt.start();
  });

  afterAll(async () => {
    rt.stop();
    sim.end(true);
    await new Promise<void>((r) => broker.close(() => r()));
    server.close();
  });

  const waitFor = async (fn: () => boolean, ms = 8000) => {
    const t0 = Date.now();
    while (!fn()) {
      if (Date.now() - t0 > ms) throw new Error('timeout');
      await new Promise((r) => setTimeout(r, 100));
    }
  };

  it('reads the heat pump', async () => {
    await waitFor(() => rt.adapter.state.online && rt.adapter.state.outletTemp !== undefined);
    expect(rt.adapter.state.model.name).toContain('WH-UD09JE5');
  });

  it('sends a managed setpoint through SetCurves and gets it confirmed', async () => {
    rt.patchConfig({ zones: { z1: { control: true, manualSetpoint: 33 } } }, 'test');
    await waitFor(() => sent.some((s) => s.startsWith('SetCurves=') && s.includes('"high":33')));
    await waitFor(() => rt.adapter.state.zones.z1.waterTarget === 33);
    await waitFor(() => events.some((e) => e.code === 'command.confirmed'));
  });

  it('runs a forced DHW run with operating mode switch', async () => {
    rt.dhwRun('force', 'test');
    await waitFor(() => sent.includes('SetOperationMode=3'));
    await waitFor(() => sent.includes('SetForceDHW=1'), 10000);
  });

  it('sends nothing in shadow mode', async () => {
    rt.dhwRun('stop', 'test');
    rt.patchConfig({ control: { mode: 'shadow' } }, 'test');
    const before = sent.length;
    rt.patchConfig({ zones: { z1: { manualSetpoint: 36 } } }, 'test');
    await new Promise((r) => setTimeout(r, 2500));
    expect(sent.slice(before).some((s) => s.includes('"high":36'))).toBe(false);
    expect(rt.store.events({ source: 'shadow' }).length).toBeGreaterThan(0);
  });
});
