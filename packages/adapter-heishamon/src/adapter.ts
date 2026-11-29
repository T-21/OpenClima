import {
  emptyHeatPumpState,
  type AdapterAction,
  type AdapterEvent,
  type Capability,
  type Channel,
  type ChannelValue,
  type CurvePoints,
  type HeatPumpAdapter,
  type HeatPumpState,
  type HeatTarget,
  type OperatingMode,
  type PendingCommandInfo,
  type ZoneId,
} from '@openclima/core';
import { CommandManager, type CommandEvent } from './commands.js';
import { applyTopic, dutyPercentToRaw, MODE_FROM_TOP4, MODE_TO_SET9 } from './topics.js';

export interface HeishaMonOptions {
  prefix: string;
  commandIntervalMs: number;
  commandTimeoutMs: number;
  commandRetries: number;
  /**
   * How a direct water setpoint is written.
   * curves: SetCurves zone.heat.target.high (works for water and thermostat sensor settings)
   * request: SetZ1HeatRequestTemperature (water sensor setting only)
   */
  directSetpointMethod?: 'curves' | 'request';
  /** No data for this long = offline (ms). */
  staleMs?: number;
}

export type Publisher = (topic: string, payload: string) => void;

const BASE_CAPS: Capability[] = [
  'power.write',
  'operatingMode.write',
  'heatRequest.write',
  'coolRequest.write',
  'curve.write',
  'dhwTarget.write',
  'forceDhw.write',
  'sterilization.write',
  'quietMode.write',
  'pumpDuty.write',
  'defrost.write',
  'powerfulMode.write',
  'holidayMode.write',
  'errorReset.write',
  'compressor.read',
  'defrost.read',
  'outletTemp.read',
  'buffer.read',
  'zone2.read',
  'energy.read',
];

const Z = (zone: ZoneId) => (zone === 'z1' ? 'Z1' : 'Z2');
const zoneKey = (zone: ZoneId) => (zone === 'z1' ? 'zone1' : 'zone2');

export class HeishaMonAdapter implements HeatPumpAdapter {
  readonly id = 'heishamon';
  readonly name = 'Panasonic Aquarea via HeishaMon';
  readonly capabilities = new Set<Capability>(BASE_CAPS);
  readonly state: HeatPumpState = emptyHeatPumpState();
  private readonly cmds: CommandManager;
  private listeners: ((e: AdapterEvent) => void)[] = [];
  private lwtOnline?: boolean;

  constructor(
    private opts: HeishaMonOptions,
    publish: Publisher,
  ) {
    this.cmds = new CommandManager(
      { intervalMs: opts.commandIntervalMs, timeoutMs: opts.commandTimeoutMs, retries: opts.commandRetries },
      publish,
      (e) => this.onCommandEvent(e),
    );
  }

  get prefix(): string {
    return this.opts.prefix.replace(/\/+$/, '');
  }

  updateOptions(opts: HeishaMonOptions): void {
    const prefixChanged = opts.prefix !== this.opts.prefix;
    this.opts = opts;
    this.cmds.setOptions({ intervalMs: opts.commandIntervalMs, timeoutMs: opts.commandTimeoutMs, retries: opts.commandRetries });
    if (prefixChanged) {
      this.cmds.clear();
      Object.assign(this.state, emptyHeatPumpState());
    }
  }

  onEvent(listener: (e: AdapterEvent) => void): void {
    this.listeners.push(listener);
  }

  private emit(e: AdapterEvent): void {
    for (const l of this.listeners) l(e);
  }

  subscriptions(): string[] {
    return [`${this.prefix}/#`];
  }

  handleMessage(topic: string, payload: string, now: number): boolean {
    const pre = `${this.prefix}/`;
    if (!topic.startsWith(pre)) return false;
    const suffix = topic.slice(pre.length);
    if (suffix.startsWith('commands/')) return false;
    if (suffix === 'LWT') {
      this.lwtOnline = payload.trim().toLowerCase() === 'online';
      this.state.raw.LWT = payload;
      this.updateOnline(now);
      return true;
    }
    const changed = applyTopic(this.state, suffix, payload);
    if (suffix.startsWith('main/') || suffix.startsWith('extra/')) {
      this.state.lastUpdate = now;
      this.updateOnline(now);
    }
    this.cmds.process(now);
    return changed;
  }

  private updateOnline(now: number): void {
    const fresh = this.state.lastUpdate !== undefined && now - this.state.lastUpdate < (this.opts.staleMs ?? 10 * 60_000);
    this.state.online = this.lwtOnline !== false && fresh && this.state.raw['main/Heatpump_State'] !== undefined;
  }

  process(now: number): void {
    this.updateOnline(now);
    this.cmds.process(now);
  }

  pendingCommands(): PendingCommandInfo[] {
    return this.cmds.pending().map((c) => ({ key: c.key, label: c.label, source: c.source, attempts: c.attempts, sentAt: c.sentAt, queuedAt: c.queuedAt }));
  }

  private send(key: string, command: string, payload: string | number, confirmed: () => boolean, source: string, label: string, now: number): void {
    this.cmds.enqueue({ key, topic: `${this.prefix}/commands/${command}`, payload: String(payload), confirmed, source, label }, now);
    this.cmds.process(now);
  }

  private raw(suffix: string): number | undefined {
    const v = this.state.raw[suffix];
    return typeof v === 'number' ? v : undefined;
  }

  setChannel(ch: Channel, value: ChannelValue, source: string, now: number): void {
    switch (ch) {
      case 'power': {
        const v = value ? 1 : 0;
        return this.send('power', 'SetHeatpump', v, () => this.raw('main/Heatpump_State') === v, source, `power ${v ? 'on' : 'off'}`, now);
      }
      case 'operatingMode': {
        const mode = value as OperatingMode;
        const v = MODE_TO_SET9[mode];
        if (v === undefined) return;
        return this.send(
          'operatingMode',
          'SetOperationMode',
          v,
          () => MODE_FROM_TOP4[this.raw('main/Operating_Mode_State') ?? -1]?.mode === mode,
          source,
          `operating mode ${mode}`,
          now,
        );
      }
      case 'dhwTarget': {
        const v = Math.round(Number(value));
        return this.send('dhwTarget', 'SetDHWTemp', v, () => this.raw('main/DHW_Target_Temp') === v, source, `DHW target ${v} °C`, now);
      }
      case 'quietLevel': {
        const v = Math.round(Number(value));
        return this.send('quietLevel', 'SetQuietMode', v, () => this.raw('main/Quiet_Mode_Level') === v, source, `quiet level ${v}`, now);
      }
      case 'forceDhw': {
        const v = value ? 1 : 0;
        return this.send('forceDhw', 'SetForceDHW', v, () => this.raw('main/Force_DHW_State') === v, source, `force DHW ${v ? 'on' : 'off'}`, now);
      }
      case 'sterilization': {
        const v = value ? 1 : 0;
        return this.send('sterilization', 'SetForceSterilization', v, () => this.raw('main/Sterilization_State') === v, source, `sterilization ${v ? 'on' : 'off'}`, now);
      }
      case 'pumpMaxDutyPercent': {
        const raw = dutyPercentToRaw(Number(value));
        return this.send(
          'pumpDuty',
          'SetMaxPumpDuty',
          raw,
          () => Math.abs((this.raw('main/Max_Pump_Duty') ?? -999) - raw) <= 1,
          source,
          `max pump duty ${Math.round(Number(value))}% (${raw})`,
          now,
        );
      }
    }
  }

  heatTargetReached(zone: ZoneId, target: HeatTarget): boolean {
    const zs = this.state.zones[zone];
    if (target.kind === 'shift') return zs.heatRequest === target.value;
    return zs.waterTarget === target.value || (this.directMethod(zone) === 'curves' ? zs.heatCurve.targetHigh === target.value : zs.heatRequest === target.value);
  }

  private directMethod(zone: ZoneId): 'curves' | 'request' {
    if (this.opts.directSetpointMethod === 'request' && this.state.zones[zone].sensorSetting === 'water') return 'request';
    return 'curves';
  }

  setHeat(zone: ZoneId, target: HeatTarget, source: string, now: number): void {
    const v = Math.round(target.value);
    if (target.kind === 'shift') {
      const clamped = Math.max(-5, Math.min(5, v));
      return this.send(
        `heat.${zone}`,
        `Set${Z(zone)}HeatRequestTemperature`,
        clamped,
        () => this.state.zones[zone].heatRequest === clamped,
        source,
        `${zone} heat shift ${clamped > 0 ? '+' : ''}${clamped}`,
        now,
      );
    }
    if (this.directMethod(zone) === 'request') {
      return this.send(`heat.${zone}`, `Set${Z(zone)}HeatRequestTemperature`, v, () => this.heatTargetReached(zone, { kind: 'direct', value: v }), source, `${zone} water setpoint ${v} °C`, now);
    }
    const body = { [zoneKey(zone)]: { heat: { target: { high: v } } } };
    return this.send(`heat.${zone}`, 'SetCurves', JSON.stringify(body), () => this.heatTargetReached(zone, { kind: 'direct', value: v }), source, `${zone} water setpoint ${v} °C`, now);
  }

  setCool(zone: ZoneId, value: number, source: string, now: number): void {
    const v = Math.round(value);
    return this.send(`cool.${zone}`, `Set${Z(zone)}CoolRequestTemperature`, v, () => this.state.zones[zone].coolRequest === v, source, `${zone} cool request ${v}`, now);
  }

  setCurve(zone: ZoneId, kind: 'heat' | 'cool', curve: CurvePoints, source: string, now: number): void {
    const c: Record<string, Record<string, number>> = {};
    if (curve.targetHigh !== undefined || curve.targetLow !== undefined) c.target = { ...(curve.targetHigh !== undefined ? { high: Math.round(curve.targetHigh) } : {}), ...(curve.targetLow !== undefined ? { low: Math.round(curve.targetLow) } : {}) };
    if (curve.outsideHigh !== undefined || curve.outsideLow !== undefined) c.outside = { ...(curve.outsideHigh !== undefined ? { high: Math.round(curve.outsideHigh) } : {}), ...(curve.outsideLow !== undefined ? { low: Math.round(curve.outsideLow) } : {}) };
    const body = { [zoneKey(zone)]: { [kind]: c } };
    const cur = kind === 'heat' ? this.state.zones[zone].heatCurve : this.state.zones[zone].coolCurve;
    const want = {
      targetHigh: curve.targetHigh !== undefined ? Math.round(curve.targetHigh) : undefined,
      targetLow: curve.targetLow !== undefined ? Math.round(curve.targetLow) : undefined,
      outsideHigh: curve.outsideHigh !== undefined ? Math.round(curve.outsideHigh) : undefined,
      outsideLow: curve.outsideLow !== undefined ? Math.round(curve.outsideLow) : undefined,
    };
    return this.send(
      `curve.${zone}.${kind}`,
      'SetCurves',
      JSON.stringify(body),
      () => (Object.keys(want) as (keyof CurvePoints)[]).every((k) => want[k] === undefined || cur[k] === want[k]),
      source,
      `${zone} ${kind} curve`,
      now,
    );
  }

  action(action: AdapterAction, value: number, source: string, now: number): void {
    switch (action) {
      case 'forceDefrost':
        return this.send('defrost', 'SetForceDefrost', 1, () => this.raw('main/Defrosting_State') === 1, source, 'force defrost', now);
      case 'resetError':
        return this.send('reset', 'SetReset', 1, () => true, source, 'reset error', now);
      case 'powerfulMode':
        return this.send('powerful', 'SetPowerfulMode', value, () => this.raw('main/Powerful_Mode_Time') === value, source, `powerful mode ${value}`, now);
      case 'holidayMode':
        return this.send('holiday', 'SetHolidayMode', value ? 1 : 0, () => (this.raw('main/Holiday_Mode_State') ?? 0) > 0 === !!value, source, `holiday mode ${value ? 'on' : 'off'}`, now);
      case 'activeZones':
        return this.send('zones', 'SetZones', value, () => this.raw('main/Zones_State') === value, source, `active zones ${value}`, now);
    }
  }

  private onCommandEvent(e: CommandEvent): void {
    const c = e.cmd;
    const params = { command: c.label, source: c.source, attempt: c.attempts };
    switch (e.type) {
      case 'sent':
        this.emit({ level: 'info', code: 'command.sent', message: `Command: ${c.label} (${c.source})${c.attempts > 1 ? `, attempt ${c.attempts}` : ''}`, params });
        break;
      case 'confirmed':
        this.emit({ level: 'debug', code: 'command.confirmed', message: `Confirmed: ${c.label} in ${Math.round(e.ms / 100) / 10} s`, params });
        break;
      case 'retry':
        this.emit({ level: 'warn', code: 'command.retry', message: `Not confirmed: ${c.label}, sending again`, params });
        break;
      case 'failed':
        this.emit({ level: 'error', code: 'command.failed', message: `Command failed after ${c.attempts} attempts: ${c.label}`, params });
        break;
      case 'dropped':
        if (e.reason === 'already_set') this.emit({ level: 'debug', code: 'command.skipped', message: `Skipped ${c.label}: already set`, params });
        break;
    }
  }
}
