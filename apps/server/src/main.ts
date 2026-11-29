import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createHttp } from './http.js';
import { Runtime, type RuntimeEnv } from './runtime.js';
import { Store } from './store.js';

const VERSION = process.env.OPENCLIMA_VERSION ?? '0.1.0';
const DATA = process.env.OPENCLIMA_DATA ?? '/data';
const WEB = process.env.OPENCLIMA_WEB ?? join(process.cwd(), 'web');
const PORT = Number(process.env.PORT ?? process.env.OPENCLIMA_PORT ?? 8099);
const HOST = process.env.OPENCLIMA_HOST ?? '0.0.0.0';

/**
 * In a Home Assistant add-on the Supervisor provides the MQTT broker
 * credentials and access to the HA API. No manual setup needed.
 */
async function addonEnv(): Promise<RuntimeEnv['overrides'] | undefined> {
  const token = process.env.SUPERVISOR_TOKEN;
  if (!token) return undefined;
  const overrides: NonNullable<RuntimeEnv['overrides']> = { haWs: { url: 'ws://supervisor/core/websocket', token } };
  try {
    const r = await fetch('http://supervisor/services/mqtt', { headers: { Authorization: `Bearer ${token}` } });
    if (r.ok) {
      const j = (await r.json()) as { data?: { host: string; port: number; username?: string; password?: string; ssl?: boolean } };
      const d = j.data;
      if (d?.host) {
        overrides.mqtt = { url: `${d.ssl ? 'mqtts' : 'mqtt'}://${d.host}:${d.port}`, username: d.username ?? '', password: d.password ?? '' };
        console.log(`Using MQTT broker from Home Assistant: ${d.host}:${d.port}`);
      }
    } else console.warn(`No MQTT service from the Supervisor (${r.status}); configure MQTT in the dashboard`);
  } catch (e) {
    console.warn('Supervisor MQTT lookup failed', (e as Error).message);
  }
  return overrides;
}

async function main() {
  // Add-on options (options.json) can preset a few values.
  let addonOptions: Record<string, unknown> = {};
  try {
    addonOptions = JSON.parse(readFileSync(join(DATA, 'options.json'), 'utf8'));
  } catch {
    /* not an add-on, or no options */
  }
  const overrides = await addonEnv();
  const store = new Store(join(DATA, 'openclima.sqlite'));
  const rt = new Runtime(store, { version: VERSION, addon: !!process.env.SUPERVISOR_TOKEN, overrides });
  if (typeof addonOptions.log_level === 'string') console.log(`log level: ${addonOptions.log_level}`);
  const app = await createHttp(rt, WEB);
  rt.start();
  await app.listen({ port: PORT, host: HOST });
  console.log(`OpenClima ${VERSION} listening on http://${HOST}:${PORT} (data: ${DATA})`);

  const shutdown = async () => {
    console.log('Shutting down');
    rt.stop();
    await app.close();
    store.close();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
