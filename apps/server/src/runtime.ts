import { EventEmitter } from 'node:events';
import { HeishaMonAdapter } from '@openclima/adapter-heishamon';
import {
  actualChannelValue,
  channelIsClaimed,
  emptyInputs,
  emptyMemory,
  isNum,
  mergeConfig,
  normalizeMemory,
  parseConfig,
  redactConfig,
  stripMaskedSecrets,
  tick,
  type Channel,
  type ChannelValue,
  type Config,
  type EngineEvent,
  type EngineMemory,
  type FunctionId,
  type Inputs,
  type OperatingMode,
  type ScheduledActionRequest,
  type TickResult,
  type Trigger,
  type ZoneId,
} from '@openclima/core';
import { HaDiscovery } from './ha/discovery.js';
import { HaClient } from './ha/ws.js';
import { MqttConnection } from './mqtt.js';
import { SensorHub } from './sensors.js';
import { StatsRecorder, summarizeDay } from './stats.js';
import type { Store } from './store.js';

export interface RuntimeEnv {
  version: string;
  /** Running as a Home Assistant add-on. */
  addon: boolean;
  /** Settings forced by the environment (add-on): MQTT from the Supervisor, HA API. */
  overrides?: { mqtt?: Partial<Config['mqtt']>; haWs?: { url: string; token: string } };
}

export interface ActionResult {
  ok: boolean;
  message?: string;
  deferred?: boolean;
}

const FUNCTION_PATHS: Record<FunctionId, (on: boolean) => unknown> = {
  'ccc.z1': (on) => ({ ccc: { z1: { enabled: on } } }),
  'ccc.z2': (on) => ({ ccc: { z2: { enabled: on } } }),
  'rtc.z1': (on) => ({ rtc: { z1: { enabled: on } } }),
  'rtc.z2': (on) => ({ rtc: { z2: { enabled: on } } }),
  rtcAutomation: (on) => ({ rtcAutomation: { enabled: on } }),
  softStart: (on) => ({ softStart: { enabled: on } }),
  softStartQuiet: (on) => ({ softStart: { quiet: { enabled: on } } }),
  nightReduction: (on) => ({ nightReduction: { enabled: on } }),
  pumpSpeed: (on) => ({ pumpSpeed: { enabled: on } }),
  cool: (on) => ({ cool: { enabled: on } }),
  autoDhw: (on) => ({ autoDhw: { enabled: on } }),
  solar2dhw: (on) => ({ solar2dhw: { enabled: on } }),
};

export function functionEnabled(cfg: Config, id: FunctionId): boolean {
  switch (id) {
    case 'ccc.z1':
      return cfg.ccc.z1.enabled;
    case 'ccc.z2':
      return cfg.ccc.z2.enabled;
    case 'rtc.z1':
      return cfg.rtc.z1.enabled;
    case 'rtc.z2':
      return cfg.rtc.z2.enabled;
    case 'softStartQuiet':
      return cfg.softStart.quiet.enabled;
    default:
      return (cfg[id] as { enabled: boolean }).enabled;
  }
}

/**
 * The running system: connections, engine loop, command dispatch, user
 * actions from the dashboard, Home Assistant and the scheduler.
 */
export class Runtime extends EventEmitter {
  cfg: Config;
  mem: EngineMemory;
  readonly mqtt: MqttConnection;
  readonly adapter: HeishaMonAdapter;
  readonly ha = new HaClient();
  readonly sensors: SensorHub;
  readonly stats: StatsRecorder;
  readonly discovery: HaDiscovery;
  last?: TickResult;
  inputs: Inputs = emptyInputs();
  private shadow = new Map<string, string>();
  private timers: NodeJS.Timeout[] = [];
  private tickPending?: NodeJS.Timeout;
  private memDirty = false;
  private sensorTopics = new Set<string>();
  private lastBroadcast = 0;
  private broadcastTimer?: NodeJS.Timeout;
  readonly startedAt = Date.now();
  lastEventText = '';

  constructor(
    readonly store: Store,
    readonly env: RuntimeEnv,
  ) {
    super();
    this.setMaxListeners(100);
    this.cfg = parseConfig(store.getJson('config') ?? {});
    this.mem = normalizeMemory(store.getJson('memory') ?? emptyMemory());
    // Connection state from before the restart says nothing about now.
    this.mem.prev.online = undefined;
    this.mqtt = new MqttConnection({ topic: `${this.cfg.homeassistant.baseTopic}/status`, online: 'online', offline: 'offline' });
    this.adapter = new HeishaMonAdapter(this.heishaOptions(), (t, p) => this.mqtt.publish(t, p));
    this.sensors = new SensorHub((id) => this.ha.value(id));
    this.stats = new StatsRecorder(store, () => this.cfg.ui.timezone, () => this.cfg.stats.degreeDayBase);
    this.discovery = new HaDiscovery(this);

    this.adapter.onEvent((e) => this.emitEvent({ ts: Date.now(), level: e.level, source: 'command', code: e.code, message: e.message, params: e.params }));
    this.mqtt.onMessage((topic, payload) => this.onMqtt(topic, payload));
    this.mqtt.onStatus((s) => {
      if (s.state !== 'disabled') this.emitEvent({
        ts: Date.now(),
        level: s.state === 'error' ? 'warn' : 'info',
        source: 'system',
        code: `mqtt.${s.state}`,
        message: `MQTT ${s.state}${s.error ? `: ${s.error}` : ''}`,
      });
      if (s.state === 'connected') this.discovery.publishAll();
      this.scheduleBroadcast();
    });
    this.ha.onStatus(() => this.scheduleBroadcast());
    this.ha.onChange((id) => {
      if (this.sensors.entities(this.cfg).has(id)) this.scheduleTick(500);
    });
  }

  /** Effective config with environment overrides applied. */
  private effectiveMqtt(): Config['mqtt'] {
    return { ...this.cfg.mqtt, ...(this.env.overrides?.mqtt ?? {}) };
  }

  private heishaOptions() {
    const h = this.cfg.heishamon;
    return { prefix: h.prefix, commandIntervalMs: h.commandIntervalMs, commandTimeoutMs: h.commandTimeoutMs, commandRetries: h.commandRetries };
  }

  start(): void {
    this.connectMqtt();
    this.connectHa();
    this.timers.push(setInterval(() => this.adapter.process(Date.now()), 1000));
    this.timers.push(setInterval(() => this.runTick(), 5000));
    this.timers.push(setInterval(() => this.sample(), 60_000));
    this.timers.push(setInterval(() => this.persistMemory(), 5000));
    this.timers.push(setInterval(() => this.store.prune(Date.now()), 6 * 3600_000));
    this.emitEvent({ ts: Date.now(), level: 'info', source: 'system', code: 'system.start', message: `OpenClima ${this.env.version} started` });
    this.runTick();
  }

  stop(): void {
    for (const t of this.timers) clearInterval(t);
    this.persistMemory(true);
    this.stats.persist();
    this.mqtt.disconnect();
    this.ha.stop();
  }

  private connectMqtt(): void {
    this.mqtt.connect(this.effectiveMqtt());
    for (const t of this.adapter.subscriptions()) this.mqtt.subscribe(t);
    this.mqtt.subscribe(`${this.cfg.homeassistant.baseTopic}/set/#`);
    this.refreshSensorSubscriptions();
  }

  private connectHa(): void {
    const o = this.env.overrides?.haWs;
    if (o) return this.ha.start(o.url, o.token);
    const w = this.cfg.homeassistant.ws;
    if (w.enabled) this.ha.start(w.url, w.token);
    else this.ha.stop();
  }

  private refreshSensorSubscriptions(): void {
    const topics = this.sensors.topics(this.cfg);
    this.sensors.setWatched(topics);
    const prefix = `${this.adapter.prefix}/`;
    const keep = new Set<string>();
    for (const t of topics) if (t.startsWith(prefix)) keep.add(t);
    this.mqtt.setSubscriptions(this.sensorTopics, [...topics].filter((t) => !t.startsWith(prefix)));
  }

  private onMqtt(topic: string, payload: string): void {
    const now = Date.now();
    const base = `${this.cfg.homeassistant.baseTopic}/set/`;
    if (topic.startsWith(base)) {
      void this.discovery.handleCommand(topic.slice(base.length), payload);
      return;
    }
    let relevant = false;
    if (this.sensors.handleMqtt(topic, payload, now)) relevant = true;
    if (this.adapter.handleMessage(topic, payload, now)) relevant = true;
    if (relevant) this.scheduleTick(1000);
  }

  private scheduleTick(ms: number): void {
    if (this.tickPending) return;
    this.tickPending = setTimeout(() => {
      this.tickPending = undefined;
      this.runTick();
    }, ms);
  }

  emitEvent(e: EngineEvent): void {
    if (e.level !== 'debug') {
      this.store.addEvent(e);
      if (e.source !== 'shadow') this.lastEventText = e.message;
    }
    this.emit('event', e);
    if (e.level === 'warn' || e.level === 'error') console.warn(`[${e.source}] ${e.message}`);
  }

  runTick(triggers: Trigger[] = []): TickResult {
    const now = Date.now();
    const hp = this.adapter.state;
    this.inputs = this.sensors.read(this.cfg, hp, now, this.stats.gridToday());
    const r = tick({ now, hp, inputs: this.inputs, config: this.cfg, mem: this.mem, caps: this.adapter.capabilities, triggers });
    this.mem = r.mem;
    this.memDirty = true;
    this.last = r;
    for (const e of r.events) this.emitEvent(e);
    this.apply(r, now);
    for (const a of r.scheduled) void this.executeScheduled(a);
    this.stats.update(now, hp, this.inputs, r.status);
    this.discovery.publishState();
    this.scheduleBroadcast();
    return r;
  }

  private apply(r: TickResult, now: number): void {
    const mode = this.cfg.control.mode;
    if (mode === 'readonly' || !this.adapter.state.online) return;
    const hp = this.adapter.state;
    const owners = new Map(r.status.claims.map((c) => [c.channel, c.owner]));
    const send = (key: string, value: string, label: string, fn: () => void) => {
      if (mode === 'shadow') {
        if (this.shadow.get(key) !== value) {
          this.shadow.set(key, value);
          this.emitEvent({ ts: now, level: 'info', source: 'shadow', code: 'shadow.would_send', message: `Shadow mode: would send ${label}`, params: { key, value } });
        }
        return;
      }
      fn();
    };
    for (const [ch, value] of Object.entries(r.desired.channels) as [Channel, ChannelValue][]) {
      const actual = actualChannelValue(hp, ch);
      const same = ch === 'pumpMaxDutyPercent' && typeof actual === 'number' ? Math.abs(actual - Number(value)) < 1 : actual === value;
      if (same) {
        this.shadow.delete(ch);
        continue;
      }
      const owner = owners.get(ch) ?? 'restore';
      send(ch, String(value), `${ch} → ${String(value)} (${owner})`, () => this.adapter.setChannel(ch, value, owner, now));
    }
    for (const [z, t] of Object.entries(r.desired.heat) as [ZoneId, NonNullable<TickResult['desired']['heat'][ZoneId]>][]) {
      if (this.adapter.heatTargetReached(z, t)) {
        this.shadow.delete(`heat.${z}`);
        continue;
      }
      send(`heat.${z}`, `${t.kind}:${t.value}`, `${z} ${t.kind === 'direct' ? 'setpoint' : 'shift'} ${t.value}`, () => this.adapter.setHeat(z, t, 'engine', now));
    }
    for (const [z, v] of Object.entries(r.desired.cool) as [ZoneId, number][]) {
      if (hp.zones[z].coolRequest === v) continue;
      send(`cool.${z}`, String(v), `${z} cool ${v}`, () => this.adapter.setCool(z, v, 'cool', now));
    }
  }

  private persistMemory(force = false): void {
    if (!this.memDirty && !force) return;
    this.memDirty = false;
    this.store.setJson('memory', this.mem);
  }

  private sample(): void {
    const hp = this.adapter.state;
    const st = this.last?.status;
    const now = Date.now();
    const i = this.inputs;
    this.store.addSamples(now, {
      outside: i.outsideTemp.value,
      outsideHp: hp.outsideTemp,
      inlet: hp.inletTemp,
      outlet: hp.outletTemp,
      target: hp.mainTargetTemp,
      dhw: hp.dhwTemp,
      dhwTarget: hp.dhwTarget,
      hz: hp.compressorHz,
      flow: hp.pumpFlow,
      roomZ1: i.roomTemp.z1.value,
      roomZ2: i.roomTemp.z2.value,
      setpointZ1: st?.zones.z1.target,
      setpointZ2: st?.zones.z2.target,
      finalZ1: st?.zones.z1.final,
      finalZ2: st?.zones.z2.final,
      rtcZ1: st?.zones.z1.rtc,
      rtcZ2: st?.zones.z2.rtc,
      softStart: st?.zones.z1.softStart,
      heatW: hp.power_.heatConsumption,
      heatProdW: hp.power_.heatProduction,
      dhwW: hp.power_.dhwConsumption,
      dhwProdW: hp.power_.dhwProduction,
      gridKw: i.gridPowerKw.stale ? undefined : i.gridPowerKw.value,
      humidity: i.roomHumidity.value,
      defrost: hp.defrosting === undefined ? undefined : hp.defrosting ? 1 : 0,
      valveDhw: hp.valve === undefined ? undefined : hp.valve === 'dhw' ? 1 : 0,
    });
    this.stats.persist();
  }

  private scheduleBroadcast(): void {
    const wait = Math.max(0, 1000 - (Date.now() - this.lastBroadcast));
    if (this.broadcastTimer) return;
    this.broadcastTimer = setTimeout(() => {
      this.broadcastTimer = undefined;
      this.lastBroadcast = Date.now();
      this.emit('state', this.snapshot());
    }, wait);
  }

  snapshotToday() {
    return summarizeDay(this.stats.today);
  }

  snapshot() {
    const hp = this.adapter.state;
    return {
      version: this.env.version,
      addon: this.env.addon,
      now: Date.now(),
      hp,
      inputs: this.inputs,
      rawSensors: this.sensors.rawByRole,
      status: this.last?.status,
      desired: this.last?.desired,
      leases: this.mem.leases,
      softStart: this.mem.softStart,
      dhwRun: this.mem.dhwRun ?? null,
      config: redactConfig(this.cfg),
      capabilities: [...this.adapter.capabilities],
      pending: this.adapter.pendingCommands(),
      mqtt: { ...this.mqtt.status, managed: !!this.env.overrides?.mqtt },
      ha: { ...this.ha.status, managed: !!this.env.overrides?.haWs },
      today: summarizeDay(this.stats.today),
    };
  }

  /* ---------------------------------------------------------- actions */

  private guard(): ActionResult | undefined {
    if (this.cfg.control.mode === 'readonly') return { ok: false, message: 'Read-only mode: no commands are sent' };
    if (!this.adapter.state.online) return { ok: false, message: 'Heat pump gateway is offline' };
    return undefined;
  }

  /** Set a channel directly (power, mode, DHW target, quiet level, pump duty). */
  setChannel(ch: Channel, value: ChannelValue, source: string): ActionResult {
    const g = this.guard();
    if (g) return g;
    const r = this.runTick([{ type: 'userSet', channel: ch, value }]);
    if (r.absorbed.includes(ch)) return { ok: true, deferred: true, message: 'Applied when the running function is done' };
    this.adapter.setChannel(ch, value, source, Date.now());
    this.emitEvent({ ts: Date.now(), level: 'info', source, code: 'user.set', message: `${source}: ${ch} → ${String(value)}`, params: { channel: ch, value: String(value) } });
    if (channelIsClaimed(this.mem, ch)) return { ok: true, message: 'A function controls this value and may change it again' };
    return { ok: true };
  }

  setPower(on: boolean, source: string): ActionResult {
    return this.setChannel('power', on, source);
  }

  setOperatingMode(mode: OperatingMode, source: string): ActionResult {
    return this.setChannel('operatingMode', mode, source);
  }

  /** Water setpoint (direct) or shift (curve) for a zone. */
  setZoneWater(zone: ZoneId, value: number, source: string): ActionResult {
    const method = this.adapter.state.heatControl ?? 'direct';
    if (this.cfg.zones[zone].control) {
      const patch = method === 'curve' ? { zones: { [zone]: { manualShift: value } } } : { zones: { [zone]: { manualSetpoint: value } } };
      return this.patchConfig(patch, source);
    }
    const g = this.guard();
    if (g) return g;
    this.adapter.setHeat(zone, { kind: method === 'curve' ? 'shift' : 'direct', value }, source, Date.now());
    return { ok: true };
  }

  setRoomSetpoint(zone: ZoneId, value: number, source: string): ActionResult {
    return this.patchConfig({ rtc: { [zone]: { roomSetpoint: value } } }, source);
  }

  setFunction(id: FunctionId, on: boolean, source: string): ActionResult {
    return this.patchConfig(FUNCTION_PATHS[id](on), source);
  }

  dhwRun(kind: 'force' | 'sterilization' | 'stop', source: string, ensurePowerOn = false): ActionResult {
    const g = this.guard();
    if (g) return g;
    const t: Trigger = kind === 'stop' ? { type: 'stopDhwRun', owner: source } : { type: 'startDhwRun', kind, owner: source, ensurePowerOn };
    this.runTick([t]);
    return { ok: true };
  }

  adapterAction(action: 'forceDefrost' | 'resetError', source: string): ActionResult {
    const g = this.guard();
    if (g) return g;
    this.adapter.action(action, 1, source, Date.now());
    return { ok: true };
  }

  /** Copy the CCC curve to the heat pump's own curve (2 points: coldest and warmest). */
  exportCurve(zone: ZoneId, source: string): ActionResult {
    const g = this.guard();
    if (g) return g;
    const pts = [...this.cfg.ccc[zone].points].sort((a, b) => a.outside - b.outside);
    const cold = pts[0]!;
    const warm = pts[pts.length - 1]!;
    this.adapter.setCurve(zone, 'heat', { outsideLow: cold.outside, targetHigh: cold.water, outsideHigh: warm.outside, targetLow: warm.water }, source, Date.now());
    return { ok: true, message: pts.length > 2 ? 'The heat pump curve has 2 points: the coldest and warmest point were sent' : undefined };
  }

  /** Copy the heat pump's own curve into the CCC settings. */
  importCurve(zone: ZoneId, source: string): ActionResult {
    const c = this.adapter.state.zones[zone].heatCurve;
    if (!isNum(c.outsideLow) || !isNum(c.outsideHigh) || !isNum(c.targetHigh) || !isNum(c.targetLow)) return { ok: false, message: 'The heat pump has not reported its curve yet' };
    return this.patchConfig(
      {
        ccc: {
          [zone]: {
            points: [
              { outside: c.outsideHigh, water: c.targetLow },
              { outside: c.outsideLow, water: c.targetHigh },
            ],
          },
        },
      },
      source,
    );
  }

  patchConfig(patch: unknown, source: string): ActionResult {
    let next: Config;
    try {
      next = mergeConfig(this.cfg, stripMaskedSecrets(patch));
    } catch (e) {
      return { ok: false, message: `Invalid settings: ${(e as Error).message}` };
    }
    return this.replaceConfig(next, source);
  }

  replaceConfig(next: Config, source: string): ActionResult {
    const prev = this.cfg;
    this.cfg = next;
    this.store.setJson('config', next);
    const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
    if (changed(prev.mqtt, next.mqtt)) this.connectMqtt();
    if (changed(prev.heishamon, next.heishamon)) {
      if (prev.heishamon.prefix !== next.heishamon.prefix) for (const t of this.adapter.subscriptions()) this.mqtt.unsubscribe(t);
      this.adapter.updateOptions(this.heishaOptions());
      for (const t of this.adapter.subscriptions()) this.mqtt.subscribe(t);
    }
    if (changed(prev.homeassistant.ws, next.homeassistant.ws)) this.connectHa();
    if (changed(prev.sensors, next.sensors)) this.refreshSensorSubscriptions();
    if (prev.homeassistant.baseTopic !== next.homeassistant.baseTopic) {
      this.mqtt.unsubscribe(`${prev.homeassistant.baseTopic}/set/#`);
      this.mqtt.subscribe(`${next.homeassistant.baseTopic}/set/#`);
    }
    if (prev.control.mode !== next.control.mode) {
      this.shadow.clear();
      this.emitEvent({ ts: Date.now(), level: 'info', source, code: 'control.mode', message: `Control mode: ${next.control.mode}`, params: { mode: next.control.mode } });
    }
    const sections = (Object.keys(next) as (keyof Config)[]).filter((k) => k !== 'auth' && changed(prev[k], next[k]));
    if (sections.length && source !== 'scheduler-internal') {
      this.emitEvent({ ts: Date.now(), level: 'info', source, code: 'config.changed', message: `Settings changed (${source}): ${sections.join(', ')}`, params: { sections: sections.join(', '), by: source } });
    }
    this.discovery.onConfigChanged(prev, next);
    this.emit('config', redactConfig(next));
    this.runTick();
    return { ok: true };
  }

  private async executeScheduled(a: ScheduledActionRequest): Promise<void> {
    const src = `scheduler:${a.name}`;
    if (a.ensurePowerOn && this.adapter.state.power === false) this.setPower(true, src);
    const act = a.action;
    let r: ActionResult = { ok: true };
    switch (act.type) {
      case 'power':
        r = this.setPower(act.value, src);
        break;
      case 'waterSetpoint':
        r = this.setZoneWater(act.zone, act.value, src);
        break;
      case 'roomSetpoint':
        r = this.setRoomSetpoint(act.zone, act.value, src);
        break;
      case 'quietLevel':
        r = this.cfg.softStart.enabled && this.cfg.softStart.quiet.enabled ? this.patchConfig({ softStart: { quiet: { defaultLevel: act.value } } }, src) : this.setChannel('quietLevel', act.value, src);
        break;
      case 'operatingMode':
        r = this.setOperatingMode(act.value, src);
        break;
      case 'dhwTarget':
        r = this.setChannel('dhwTarget', act.value, src);
        break;
      case 'function':
        r = this.setFunction(act.function, act.value, src);
        break;
      case 'nightReduction':
        r = this.patchConfig({ nightReduction: { active: act.value } }, src);
        break;
      case 'forceDhw':
      case 'sterilization':
        break;
    }
    if (!r.ok) this.emitEvent({ ts: Date.now(), level: 'warn', source: 'scheduler', code: 'scheduler.failed', message: `Schedule "${a.name}" could not run: ${r.message ?? ''}` });
  }
}
