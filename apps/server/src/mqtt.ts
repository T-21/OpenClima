import mqtt, { type IClientOptions, type MqttClient } from 'mqtt';

export interface MqttSettings {
  url: string;
  username: string;
  password: string;
  clientId: string;
  rejectUnauthorized: boolean;
}

export interface MqttStatus {
  state: 'disabled' | 'connecting' | 'connected' | 'error';
  error?: string;
  url?: string;
  since: number;
}

type Handler = (topic: string, payload: string) => void;

/** Normalizes "192.168.1.10" or "host:1883" to an MQTT URL. */
export function normalizeUrl(url: string): string {
  const u = url.trim();
  if (!u) return '';
  if (/^(mqtts?|wss?|tcp|ssl):\/\//i.test(u)) return u;
  return `mqtt://${u}${/:\d+$/.test(u) ? '' : ':1883'}`;
}

/**
 * MQTT connection with automatic reconnect. Subscriptions are restored after
 * every reconnect. Remembers recently seen topics for the sensor picker.
 */
export class MqttConnection {
  private client?: MqttClient;
  private subs = new Set<string>();
  private handlers: Handler[] = [];
  private statusListeners: ((s: MqttStatus) => void)[] = [];
  readonly seen = new Map<string, { payload: string; ts: number }>();
  status: MqttStatus = { state: 'disabled', since: Date.now() };

  constructor(private readonly will?: { topic: string; online: string; offline: string }) {}

  onMessage(h: Handler): void {
    this.handlers.push(h);
  }
  onStatus(h: (s: MqttStatus) => void): void {
    this.statusListeners.push(h);
  }

  private setStatus(s: Omit<MqttStatus, 'since'>): void {
    this.status = { ...s, since: Date.now() };
    for (const l of this.statusListeners) l(this.status);
  }

  connect(settings: MqttSettings): void {
    this.disconnect();
    const url = normalizeUrl(settings.url);
    if (!url) {
      this.setStatus({ state: 'disabled' });
      return;
    }
    const opts: IClientOptions = {
      clientId: settings.clientId || `openclima-${Math.random().toString(16).slice(2, 10)}`,
      username: settings.username || undefined,
      password: settings.password || undefined,
      reconnectPeriod: 5000,
      connectTimeout: 15_000,
      rejectUnauthorized: settings.rejectUnauthorized,
      protocolVersion: 4,
      ...(this.will ? { will: { topic: this.will.topic, payload: Buffer.from(this.will.offline), retain: true, qos: 1 as const } } : {}),
    };
    this.setStatus({ state: 'connecting', url });
    const c = mqtt.connect(url, opts);
    this.client = c;
    c.on('connect', () => {
      this.setStatus({ state: 'connected', url });
      if (this.will) c.publish(this.will.topic, this.will.online, { retain: true, qos: 1 });
      if (this.subs.size) c.subscribe([...this.subs], { qos: 0 });
    });
    c.on('reconnect', () => this.setStatus({ state: 'connecting', url }));
    c.on('error', (err) => this.setStatus({ state: 'error', url, error: err.message }));
    c.on('close', () => {
      if (this.status.state === 'connected') this.setStatus({ state: 'connecting', url });
    });
    c.on('message', (topic, buf) => {
      const payload = buf.toString('utf8');
      if (this.seen.size > 5000 && !this.seen.has(topic)) {
        const oldest = this.seen.keys().next().value;
        if (oldest !== undefined) this.seen.delete(oldest);
      }
      this.seen.set(topic, { payload: payload.slice(0, 500), ts: Date.now() });
      for (const h of this.handlers) {
        try {
          h(topic, payload);
        } catch (e) {
          console.error('mqtt handler error', e);
        }
      }
    });
  }

  disconnect(): void {
    if (this.client) {
      if (this.will && this.client.connected) this.client.publish(this.will.topic, this.will.offline, { retain: true });
      this.client.end(true);
      this.client.removeAllListeners();
      this.client = undefined;
    }
  }

  subscribe(topic: string): void {
    if (this.subs.has(topic)) return;
    this.subs.add(topic);
    if (this.client?.connected) this.client.subscribe(topic, { qos: 0 });
  }

  unsubscribe(topic: string): void {
    if (!this.subs.delete(topic)) return;
    if (this.client?.connected) this.client.unsubscribe(topic);
  }

  /** Replace a group of subscriptions. */
  setSubscriptions(group: Set<string>, next: Iterable<string>, keep: Set<string> = new Set()): void {
    const n = new Set(next);
    for (const t of group) if (!n.has(t) && !keep.has(t)) this.unsubscribe(t);
    for (const t of n) this.subscribe(t);
    group.clear();
    for (const t of n) group.add(t);
  }

  publish(topic: string, payload: string, opts: { retain?: boolean } = {}): void {
    if (!this.client?.connected) return;
    this.client.publish(topic, payload, { retain: opts.retain ?? false, qos: 0 });
  }

  get connected(): boolean {
    return !!this.client?.connected;
  }
}

/** One-off connection test used by the setup wizard. Also lists HeishaMon base topics it sees within a few seconds. */
export async function testMqtt(settings: MqttSettings, listenMs = 4000): Promise<{ ok: boolean; error?: string; prefixes: string[]; topics: number }> {
  const url = normalizeUrl(settings.url);
  if (!url) return { ok: false, error: 'No broker address', prefixes: [], topics: 0 };
  return new Promise((resolve) => {
    const prefixes = new Set<string>();
    let topics = 0;
    const c = mqtt.connect(url, {
      clientId: `openclima-test-${Math.random().toString(16).slice(2, 8)}`,
      username: settings.username || undefined,
      password: settings.password || undefined,
      connectTimeout: 8000,
      reconnectPeriod: 0,
      rejectUnauthorized: settings.rejectUnauthorized,
    });
    const done = (r: { ok: boolean; error?: string }) => {
      c.end(true);
      resolve({ ...r, prefixes: [...prefixes], topics });
    };
    const timer = setTimeout(() => done({ ok: false, error: 'Timeout' }), 10_000);
    c.on('error', (e) => {
      clearTimeout(timer);
      done({ ok: false, error: e.message });
    });
    c.on('connect', () => {
      clearTimeout(timer);
      c.subscribe('#');
      setTimeout(() => done({ ok: true }), listenMs);
    });
    c.on('message', (t) => {
      topics += 1;
      const m = /^(.+)\/main\/Heatpump_State$/.exec(t);
      if (m) prefixes.add(m[1]!);
    });
  });
}
