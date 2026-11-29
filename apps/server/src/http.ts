import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import fastifyCookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import fastifyWebsocket from '@fastify/websocket';
import { configSchema, functionIdSchema, OPERATING_MODES, redactConfig, type Channel, type EngineEvent, type OperatingMode } from '@openclima/core';
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import { z } from 'zod';
import { hashPassword, Sessions, verifyPassword } from './auth.js';
import { importHeishaMoNR } from './importer.js';
import { testMqtt } from './mqtt.js';
import type { ActionResult, Runtime } from './runtime.js';
import { summarizeDay } from './stats.js';

const COOKIE = 'oc_session';
const zone = z.enum(['z1', 'z2']);

const actions = {
  power: z.object({ on: z.boolean() }),
  operatingMode: z.object({ mode: z.enum(OPERATING_MODES as [OperatingMode, ...OperatingMode[]]) }),
  dhwTarget: z.object({ value: z.number().min(30).max(75) }),
  quietLevel: z.object({ value: z.number().int().min(0).max(3) }),
  pumpDuty: z.object({ value: z.number().min(0).max(100) }),
  zoneWater: z.object({ zone, value: z.number().min(-5).max(75) }),
  roomSetpoint: z.object({ zone, value: z.number().min(5).max(30) }),
  function: z.object({ id: functionIdSchema, on: z.boolean() }),
  dhwRun: z.object({ kind: z.enum(['force', 'sterilization', 'stop']), ensurePowerOn: z.boolean().optional() }),
  forceDefrost: z.object({}).passthrough(),
  resetError: z.object({}).passthrough(),
  exportCurve: z.object({ zone }),
  importCurve: z.object({ zone }),
  controlMode: z.object({ mode: z.enum(['active', 'shadow', 'readonly']) }),
  nightReduction: z.object({ active: z.boolean() }),
} as const;

export async function createHttp(rt: Runtime, webDir: string): Promise<FastifyInstance> {
  const app = Fastify({ logger: false, bodyLimit: 10 * 1024 * 1024, trustProxy: true });
  const sessions = new Sessions();
  await app.register(fastifyCookie);
  await app.register(fastifyWebsocket);

  const trusted = (req: FastifyRequest) => rt.env.addon && (req.socket.remoteAddress === '172.30.32.2' || req.socket.remoteAddress === '::ffff:172.30.32.2');
  const authRequired = () => !!rt.cfg.auth.passwordHash;
  const authed = (req: FastifyRequest) => !authRequired() || trusted(req) || sessions.valid(req.cookies[COOKIE]);

  app.addHook('onRequest', async (req, reply) => {
    const url = req.url.split('?')[0]!;
    if (!url.startsWith('/api/')) return;
    if (url === '/api/health' || url.startsWith('/api/auth/')) return;
    if (!authed(req)) return reply.code(401).send({ ok: false, message: 'Login required' });
  });

  const reply = (r: ActionResult, res: FastifyReply) => res.code(r.ok ? 200 : 400).send(r);

  /* ------------------------------------------------------------ auth */
  app.get('/api/health', async () => ({ ok: true, version: rt.env.version }));
  app.get('/api/auth/status', async (req) => ({ required: authRequired(), authenticated: authed(req), addon: rt.env.addon }));
  app.post('/api/auth/login', async (req, res) => {
    const body = z.object({ password: z.string() }).safeParse(req.body);
    if (!body.success || !authRequired() || !verifyPassword(body.data.password, rt.cfg.auth.passwordHash)) {
      await new Promise((r) => setTimeout(r, 600));
      return res.code(401).send({ ok: false, message: 'Wrong password' });
    }
    const token = sessions.create();
    res.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 30 * 86400 });
    return { ok: true };
  });
  app.post('/api/auth/logout', async (req, res) => {
    sessions.revoke(req.cookies[COOKIE]);
    res.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });
  app.post('/api/auth/password', async (req, res) => {
    if (authRequired() && !authed(req)) return res.code(401).send({ ok: false, message: 'Login required' });
    const body = z.object({ password: z.string().max(200) }).safeParse(req.body);
    if (!body.success) return res.code(400).send({ ok: false });
    const hash = body.data.password ? hashPassword(body.data.password) : '';
    const next = structuredClone(rt.cfg);
    next.auth.passwordHash = hash;
    rt.replaceConfig(next, 'dashboard');
    sessions.clear();
    if (hash) {
      const token = sessions.create();
      res.setCookie(COOKIE, token, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 30 * 86400 });
    }
    return { ok: true };
  });

  /* ----------------------------------------------------------- state */
  app.get('/api/state', async () => rt.snapshot());
  app.get('/api/config', async () => redactConfig(rt.cfg));
  app.patch('/api/config', async (req, res) => {
    const r = rt.patchConfig(req.body, 'dashboard');
    return res.code(r.ok ? 200 : 400).send({ ...r, config: redactConfig(rt.cfg) });
  });
  app.get('/api/config/export', async (_req, res) => {
    const c = redactConfig(rt.cfg);
    c.mqtt.password = '';
    c.homeassistant.ws.token = '';
    c.auth.passwordHash = '';
    res.header('content-disposition', 'attachment; filename="openclima-settings.json"');
    return c;
  });
  app.post('/api/config/import', async (req, res) => {
    const parsed = configSchema.safeParse(req.body);
    if (!parsed.success) return res.code(400).send({ ok: false, message: parsed.error.message });
    const next = parsed.data;
    // keep secrets and connection when the file has none
    if (!next.mqtt.password) next.mqtt.password = rt.cfg.mqtt.password;
    if (!next.homeassistant.ws.token) next.homeassistant.ws.token = rt.cfg.homeassistant.ws.token;
    next.auth.passwordHash = rt.cfg.auth.passwordHash;
    return reply(rt.replaceConfig(next, 'import'), res);
  });

  app.post<{ Params: { name: string } }>('/api/actions/:name', async (req, res) => {
    const name = req.params.name as keyof typeof actions;
    const schema = actions[name];
    if (!schema) return res.code(404).send({ ok: false, message: 'Unknown action' });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) return res.code(400).send({ ok: false, message: parsed.error.message });
    const b = parsed.data as any;
    const src = 'dashboard';
    let r: ActionResult;
    switch (name) {
      case 'power':
        r = rt.setPower(b.on, src);
        break;
      case 'operatingMode':
        r = rt.setOperatingMode(b.mode, src);
        break;
      case 'dhwTarget':
        r = rt.setChannel('dhwTarget', Math.round(b.value), src);
        break;
      case 'quietLevel':
        r = rt.setChannel('quietLevel', b.value, src);
        break;
      case 'pumpDuty':
        r = rt.setChannel('pumpMaxDutyPercent' as Channel, b.value, src);
        break;
      case 'zoneWater':
        r = rt.setZoneWater(b.zone, b.value, src);
        break;
      case 'roomSetpoint':
        r = rt.setRoomSetpoint(b.zone, b.value, src);
        break;
      case 'function':
        r = rt.setFunction(b.id, b.on, src);
        break;
      case 'dhwRun':
        r = rt.dhwRun(b.kind, src, b.ensurePowerOn ?? false);
        break;
      case 'forceDefrost':
      case 'resetError':
        r = rt.adapterAction(name, src);
        break;
      case 'exportCurve':
        r = rt.exportCurve(b.zone, src);
        break;
      case 'importCurve':
        r = rt.importCurve(b.zone, src);
        break;
      case 'controlMode':
        r = rt.patchConfig({ control: { mode: b.mode } }, src);
        break;
      case 'nightReduction':
        r = rt.patchConfig({ nightReduction: { active: b.active } }, src);
        break;
      default:
        r = { ok: false, message: 'Unknown action' };
    }
    return reply(r, res);
  });

  /* ---------------------------------------------------------- history */
  app.get<{ Querystring: { limit?: string; before?: string; level?: string; source?: string } }>('/api/events', async (req) => {
    const q = req.query;
    return rt.store.events({ limit: q.limit ? Number(q.limit) : 200, before: q.before ? Number(q.before) : undefined, minLevel: q.level, source: q.source });
  });
  app.get<{ Querystring: { keys?: string; hours?: string; from?: string; to?: string } }>('/api/history', async (req) => {
    const keys = (req.query.keys ?? 'outside,outlet,inlet,target').split(',').filter(Boolean).slice(0, 20);
    const to = req.query.to ? Number(req.query.to) : Date.now();
    const hours = Math.min(Number(req.query.hours ?? 24), 24 * 30);
    const from = req.query.from ? Number(req.query.from) : to - hours * 3600_000;
    const span = to - from;
    const bucket = span <= 12 * 3600_000 ? 0 : span <= 3 * 86_400_000 ? 5 * 60_000 : 30 * 60_000;
    return { from, to, bucket, series: rt.store.samples(keys, from, to, bucket) };
  });
  app.get<{ Querystring: { days?: string } }>('/api/stats/daily', async (req) => {
    const days = Math.min(Number(req.query.days ?? 31), 400);
    const list = rt.store.days(days).map((d) => summarizeDay(d));
    const today = rt.snapshotToday();
    const i = list.findIndex((d) => d.date === today.date);
    if (i >= 0) list[i] = today;
    else list.push(today);
    return list;
  });

  /* ------------------------------------------------------ connections */
  app.get<{ Querystring: { filter?: string } }>('/api/mqtt/topics', async (req) => {
    const f = (req.query.filter ?? '').toLowerCase();
    const out: { topic: string; payload: string; ts: number }[] = [];
    for (const [topic, v] of rt.mqtt.seen) if (!f || topic.toLowerCase().includes(f)) out.push({ topic, ...v });
    return out.sort((a, b) => a.topic.localeCompare(b.topic)).slice(0, 500);
  });
  app.post('/api/mqtt/test', async (req) => {
    const b = z.object({ url: z.string(), username: z.string().default(''), password: z.string().default(''), rejectUnauthorized: z.boolean().default(true) }).parse(req.body);
    const pw = b.password === '********' ? rt.cfg.mqtt.password : b.password;
    return testMqtt({ url: b.url, username: b.username, password: pw, clientId: '', rejectUnauthorized: b.rejectUnauthorized });
  });
  app.get('/api/ha/entities', async () => rt.ha.list());
  app.get('/api/ha/discovery', async () => rt.discovery.describe());
  app.post('/api/import/heishamonr', async (req, res) => {
    const result = importHeishaMoNR(req.body);
    if (result.imported.length === 0) return res.code(400).send({ ok: false, message: 'No HeishaMoNR settings found in this file', ...result });
    const r = rt.patchConfig(result.patch, 'import');
    rt.emitEvent({ ts: Date.now(), level: 'info', source: 'import', code: 'import.heishamonr', message: `Imported from HeishaMoNR: ${result.imported.join(', ')}` });
    return res.code(r.ok ? 200 : 400).send({ ...r, imported: result.imported, skipped: result.skipped });
  });

  /* -------------------------------------------------------- websocket */
  app.get('/api/ws', { websocket: true }, (socket, req) => {
    if (!authed(req)) {
      socket.close(4401, 'Login required');
      return;
    }
    const send = (type: string, data: unknown) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify({ type, data }));
    };
    send('snapshot', rt.snapshot());
    const onState = (s: unknown) => send('state', s);
    const onEvent = (e: EngineEvent) => send('event', e);
    rt.on('state', onState);
    rt.on('event', onEvent);
    socket.on('close', () => {
      rt.off('state', onState);
      rt.off('event', onEvent);
    });
  });

  /* ----------------------------------------------------------- static */
  const dir = resolve(webDir);
  if (existsSync(dir)) {
    await app.register(fastifyStatic, { root: dir, prefix: '/', index: ['index.html'], wildcard: false });
    app.setNotFoundHandler((req, res) => {
      if (req.url.startsWith('/api/')) return res.code(404).send({ ok: false, message: 'Not found' });
      return res.sendFile('index.html');
    });
  } else {
    app.get('/', async () => `OpenClima ${rt.env.version}: dashboard not built (${dir})`);
  }
  return app;
}
