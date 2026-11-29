import WebSocket from 'ws';
import type { EntityValue } from '../sensors.js';

export interface HaStatus {
  state: 'disabled' | 'connecting' | 'connected' | 'auth_failed' | 'error';
  error?: string;
  version?: string;
  since: number;
}

export interface HaEntityInfo {
  entityId: string;
  name: string;
  state: string;
  unit?: string;
  deviceClass?: string;
}

/**
 * Minimal Home Assistant WebSocket API client: reads entity states and
 * follows their changes. Used for sensor bindings to HA entities.
 */
export class HaClient {
  private ws?: WebSocket;
  private id = 1;
  private retry?: NodeJS.Timeout;
  private ping?: NodeJS.Timeout;
  private stopped = true;
  private pending = new Map<number, (msg: Record<string, unknown>) => void>();
  readonly entities = new Map<string, EntityValue & { name?: string; unit?: string; deviceClass?: string }>();
  status: HaStatus = { state: 'disabled', since: Date.now() };
  private listeners: ((entityId: string) => void)[] = [];
  private statusListeners: ((s: HaStatus) => void)[] = [];

  onChange(l: (entityId: string) => void): void {
    this.listeners.push(l);
  }
  onStatus(l: (s: HaStatus) => void): void {
    this.statusListeners.push(l);
  }

  private setStatus(s: Omit<HaStatus, 'since'>): void {
    this.status = { ...s, since: Date.now() };
    for (const l of this.statusListeners) l(this.status);
  }

  start(url: string, token: string): void {
    this.stop();
    if (!url || !token) {
      this.setStatus({ state: 'disabled' });
      return;
    }
    this.stopped = false;
    this.open(url, token);
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.retry);
    clearInterval(this.ping);
    if (this.ws) {
      this.ws.removeAllListeners();
      this.ws.on('error', () => undefined);
      this.ws.close();
      this.ws = undefined;
    }
  }

  private open(url: string, token: string): void {
    this.setStatus({ state: 'connecting' });
    const wsUrl = normalizeHaUrl(url);
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl, { rejectUnauthorized: false, handshakeTimeout: 10_000 });
    } catch (e) {
      this.setStatus({ state: 'error', error: (e as Error).message });
      return this.scheduleRetry(url, token);
    }
    this.ws = ws;
    ws.on('message', (data) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(data.toString());
      } catch {
        return;
      }
      if (msg.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: token }));
      else if (msg.type === 'auth_invalid') {
        this.setStatus({ state: 'auth_failed', error: String(msg.message ?? 'invalid token') });
        this.stopped = true;
        ws.close();
      } else if (msg.type === 'auth_ok') {
        this.setStatus({ state: 'connected', version: String(msg.ha_version ?? '') });
        this.send({ type: 'get_states' }, (r) => {
          for (const s of (r.result as Record<string, unknown>[]) ?? []) this.store(s);
        });
        this.send({ type: 'subscribe_events', event_type: 'state_changed' });
        clearInterval(this.ping);
        this.ping = setInterval(() => this.send({ type: 'ping' }), 30_000);
      } else if (msg.type === 'result' || msg.type === 'pong') {
        const cb = this.pending.get(Number(msg.id));
        if (cb) {
          this.pending.delete(Number(msg.id));
          cb(msg);
        }
      } else if (msg.type === 'event') {
        const ev = msg.event as { data?: { entity_id?: string; new_state?: Record<string, unknown> } };
        if (ev?.data?.new_state) this.store(ev.data.new_state);
      }
    });
    ws.on('error', (e) => this.setStatus({ state: 'error', error: e.message }));
    ws.on('close', () => {
      clearInterval(this.ping);
      if (!this.stopped) {
        if (this.status.state === 'connected') this.setStatus({ state: 'connecting' });
        this.scheduleRetry(url, token);
      }
    });
  }

  private scheduleRetry(url: string, token: string): void {
    clearTimeout(this.retry);
    this.retry = setTimeout(() => !this.stopped && this.open(url, token), 10_000);
  }

  private send(msg: Record<string, unknown>, cb?: (r: Record<string, unknown>) => void): void {
    if (this.ws?.readyState !== WebSocket.OPEN) return;
    const id = this.id++;
    if (cb) this.pending.set(id, cb);
    this.ws.send(JSON.stringify({ id, ...msg }));
  }

  private store(s: Record<string, unknown>): void {
    const id = String(s.entity_id ?? '');
    if (!id) return;
    const attrs = (s.attributes as Record<string, unknown>) ?? {};
    const changed = Date.parse(String(s.last_updated ?? s.last_changed ?? '')) || Date.now();
    this.entities.set(id, {
      state: String(s.state ?? ''),
      attributes: attrs,
      ts: changed,
      name: typeof attrs.friendly_name === 'string' ? attrs.friendly_name : undefined,
      unit: typeof attrs.unit_of_measurement === 'string' ? attrs.unit_of_measurement : undefined,
      deviceClass: typeof attrs.device_class === 'string' ? attrs.device_class : undefined,
    });
    for (const l of this.listeners) l(id);
  }

  value(entityId: string): EntityValue | undefined {
    const e = this.entities.get(entityId);
    if (!e) return undefined;
    // HA only updates last_updated on change; a steady sensor is still valid.
    return { ...e, ts: Math.max(e.ts, this.status.state === 'connected' ? Date.now() - 60_000 : 0) };
  }

  /** Numeric entities for the sensor picker. */
  list(): HaEntityInfo[] {
    const out: HaEntityInfo[] = [];
    for (const [id, e] of this.entities) {
      if (!/^(sensor|input_number|number|climate|weather)\./.test(id)) continue;
      if (!Number.isFinite(Number(e.state)) && !id.startsWith('climate.') && !id.startsWith('weather.')) continue;
      out.push({ entityId: id, name: e.name ?? id, state: e.state, unit: e.unit, deviceClass: e.deviceClass });
    }
    return out.sort((a, b) => a.entityId.localeCompare(b.entityId));
  }
}

export function normalizeHaUrl(url: string): string {
  let u = url.trim().replace(/\/+$/, '');
  if (u.startsWith('http://')) u = `ws://${u.slice(7)}`;
  else if (u.startsWith('https://')) u = `wss://${u.slice(8)}`;
  else if (!/^wss?:\/\//.test(u)) u = `ws://${u}`;
  if (!u.endsWith('/api/websocket') && !u.endsWith('/core/websocket')) u += '/api/websocket';
  return u;
}
