import { SensorFilter, type Config, type HeatPumpState, type Inputs, type SensorBinding, type SensorReading } from '@openclima/core';

export interface EntityValue {
  state: string;
  attributes: Record<string, unknown>;
  ts: number;
}

export function getPath(obj: unknown, path: string): unknown {
  if (!path) return obj;
  let cur: unknown = obj;
  for (const part of path.split('.')) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

export function parsePayload(payload: string, jsonPath?: string): number | undefined {
  const p = payload.trim();
  if (!jsonPath) {
    const n = Number(p);
    if (Number.isFinite(n)) return n;
    try {
      const j = JSON.parse(p);
      for (const k of ['value', 'state', 'temperature', 'power']) {
        const v = Number((j as Record<string, unknown>)?.[k]);
        if (Number.isFinite(v)) return v;
      }
    } catch {
      /* not JSON */
    }
    return undefined;
  }
  try {
    const v = Number(getPath(JSON.parse(p), jsonPath));
    return Number.isFinite(v) ? v : undefined;
  } catch {
    return undefined;
  }
}

type Role = 'outsideTemp' | 'roomTemp.z1' | 'roomTemp.z2' | 'coolRoomTemp' | 'roomHumidity' | 'gridPower';

/** Resolves sensor bindings into the engine inputs. */
export class SensorHub {
  private mqttValues = new Map<string, { payload: string; ts: number }>();
  private filters = new Map<string, { sig: string; f: SensorFilter; lastTs?: number; lastOut?: number }>();
  /** Raw (unfiltered, unscaled) last values per role, for the UI. */
  readonly rawByRole: Partial<Record<Role, number>> = {};

  constructor(private readonly haValue: (entityId: string) => EntityValue | undefined) {}

  /** Topics that bindings need. */
  topics(cfg: Config): Set<string> {
    const s = new Set<string>();
    for (const b of this.bindings(cfg)) if (b.binding.source === 'mqtt' && b.binding.topic) s.add(b.binding.topic);
    return s;
  }

  entities(cfg: Config): Set<string> {
    const s = new Set<string>();
    for (const b of this.bindings(cfg)) if (b.binding.source === 'homeassistant' && b.binding.entityId) s.add(b.binding.entityId);
    return s;
  }

  handleMqtt(topic: string, payload: string, now: number): boolean {
    if (!this.mqttWatch.has(topic)) return false;
    this.mqttValues.set(topic, { payload, ts: now });
    return true;
  }

  private mqttWatch = new Set<string>();
  setWatched(topics: Set<string>): void {
    this.mqttWatch = topics;
  }

  private bindings(cfg: Config): { role: Role; binding: SensorBinding }[] {
    const s = cfg.sensors;
    return [
      { role: 'outsideTemp', binding: s.outsideTemp },
      { role: 'roomTemp.z1', binding: s.roomTemp.z1 },
      { role: 'roomTemp.z2', binding: s.roomTemp.z2 },
      { role: 'coolRoomTemp', binding: s.coolRoomTemp },
      { role: 'roomHumidity', binding: s.roomHumidity },
      { role: 'gridPower', binding: s.gridPower },
    ];
  }

  private readHeatpump(hp: HeatPumpState, key: string | undefined): { value?: number; ts?: number } {
    if (!key) return {};
    const v = key in hp.raw ? hp.raw[key] : getPath(hp, key);
    return typeof v === 'number' && Number.isFinite(v) ? { value: v, ts: hp.lastUpdate } : {};
  }

  private readBinding(b: SensorBinding, hp: HeatPumpState): { value?: number; ts?: number } {
    switch (b.source) {
      case 'none':
        return {};
      case 'heatpump':
        return this.readHeatpump(hp, b.key);
      case 'mqtt': {
        if (!b.topic) return {};
        const m = this.mqttValues.get(b.topic);
        if (!m) return {};
        return { value: parsePayload(m.payload, b.jsonPath), ts: m.ts };
      }
      case 'homeassistant': {
        if (!b.entityId) return {};
        const e = this.haValue(b.entityId);
        if (!e) return {};
        const raw = b.attribute ? e.attributes[b.attribute] : e.state;
        const v = Number(raw);
        return Number.isFinite(v) ? { value: v, ts: e.ts } : {};
      }
    }
  }

  private resolve(role: Role, b: SensorBinding, hp: HeatPumpState, now: number, fallbackKey?: string): SensorReading {
    const r = this.readBinding(b, hp);
    if (r.value !== undefined) this.rawByRole[role] = r.value;
    const fresh = r.value !== undefined && r.ts !== undefined && now - r.ts <= b.maxAgeSec * 1000;
    if (r.value !== undefined && fresh) {
      let v = r.value * b.scale + b.offset;
      if (b.smoothing !== 'none') {
        const sig = `${b.source}|${b.topic ?? b.entityId ?? b.key}|${b.smoothing}`;
        let f = this.filters.get(role);
        if (!f || f.sig !== sig) {
          f = { sig, f: new SensorFilter(b.smoothing) };
          this.filters.set(role, f);
        }
        if (f.lastTs !== r.ts) {
          f.lastOut = f.f.update(r.ts!, v);
          f.lastTs = r.ts;
        }
        v = f.lastOut ?? v;
      }
      return { value: Math.round(v * 100) / 100, ts: r.ts, stale: false, origin: b.source === 'heatpump' ? 'heatpump' : 'binding' };
    }
    if (fallbackKey && b.fallbackToHeatpump && b.source !== 'heatpump') {
      const fb = this.readHeatpump(hp, fallbackKey);
      if (fb.value !== undefined && hp.online) return { value: fb.value, ts: fb.ts, stale: false, origin: 'heatpump' };
    }
    return { value: r.value, ts: r.ts, stale: true, origin: r.value === undefined ? 'none' : 'binding' };
  }

  read(cfg: Config, hp: HeatPumpState, now: number, gridToday: Inputs['gridToday']): Inputs {
    const s = cfg.sensors;
    const grid = this.resolve('gridPower', s.gridPower, hp, now);
    if (grid.value !== undefined) {
      let kw = s.gridPower.unit === 'W' ? grid.value / 1000 : grid.value;
      if (s.gridPower.sign === 'exportPositive') kw = -kw;
      grid.value = Math.round(kw * 1000) / 1000;
    }
    return {
      outsideTemp: this.resolve('outsideTemp', s.outsideTemp, hp, now, 'outsideTemp'),
      roomTemp: {
        z1: this.resolve('roomTemp.z1', s.roomTemp.z1, hp, now, 'zones.z1.thermostatTemp'),
        z2: this.resolve('roomTemp.z2', s.roomTemp.z2, hp, now, 'zones.z2.thermostatTemp'),
      },
      coolRoomTemp: this.resolve('coolRoomTemp', s.coolRoomTemp, hp, now),
      roomHumidity: this.resolve('roomHumidity', s.roomHumidity, hp, now),
      gridPowerKw: grid,
      gridToday,
    };
  }
}
