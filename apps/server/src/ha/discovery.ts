import { isCoolingMode, OPERATING_MODES, type Config, type FunctionId, type OperatingMode, type ZoneId } from '@openclima/core';
import type { ActionResult, Runtime } from '../runtime.js';
import { functionEnabled } from '../runtime.js';

type Component = 'sensor' | 'binary_sensor' | 'switch' | 'number' | 'select' | 'button' | 'climate' | 'water_heater';
type Val = string | number | boolean | null | undefined;

interface Entity {
  key: string;
  component: Component;
  name: string;
  icon?: string;
  config?: Record<string, unknown>;
  /** Values this entity needs in the state document. */
  values?: (rt: Runtime) => Record<string, Val>;
  /** Command handlers by sub topic (key, or key_mode / key_temp for climate). */
  commands?: Record<string, (rt: Runtime, payload: string) => ActionResult>;
  /** Whether to publish the entity at all. */
  visible?: (cfg: Config, rt: Runtime) => boolean;
  enabledByDefault?: boolean;
}

const onOff = (b: boolean | undefined) => (b === undefined ? null : b ? 'ON' : 'OFF');
const r1 = (n: number | undefined | null) => (typeof n === 'number' && Number.isFinite(n) ? Math.round(n * 10) / 10 : null);
const num = (p: string) => Number(p);
const zones: ZoneId[] = ['z1', 'z2'];

function switchFn(id: FunctionId, name: string, icon: string, visible?: Entity['visible']): Entity {
  const key = `fn_${id.replace('.', '_')}`;
  return {
    key,
    component: 'switch',
    name,
    icon,
    config: { entity_category: 'config' },
    values: (rt) => ({ [key]: onOff(functionEnabled(rt.cfg, id)) }),
    commands: { [key]: (rt, p) => rt.setFunction(id, p === 'ON', 'homeassistant') },
    visible,
  };
}

function zoneVisible(z: ZoneId) {
  return (_c: Config, rt: Runtime) => z === 'z1' || rt.adapter.state.activeZones === 'both' || rt.adapter.state.activeZones === 'z2';
}

function buildEntities(): Entity[] {
  const E: Entity[] = [];

  /* ---------- climate per zone (room setpoint through RTC) */
  for (const z of zones) {
    const k = `climate_${z}`;
    E.push({
      key: k,
      component: 'climate',
      name: z === 'z1' ? 'Zone 1' : 'Zone 2',
      visible: (c, rt) => c.rtc[z].enabled && zoneVisible(z)(c, rt),
      config: {
        modes: ['off', 'heat', 'cool', 'auto'],
        min_temp: 15,
        max_temp: 26,
        temp_step: 0.5,
        precision: 0.1,
        temperature_unit: 'C',
      },
      values: (rt) => {
        const hp = rt.adapter.state;
        const m = hp.operatingMode;
        const mode = hp.power === false ? 'off' : m === 'auto' || m === 'auto_dhw' ? 'auto' : m === 'cool' || m === 'cool_dhw' ? 'cool' : m === 'dhw' ? 'off' : 'heat';
        const action = hp.power === false ? 'off' : (hp.compressorHz ?? 0) > 0 && hp.valve !== 'dhw' ? (isCoolingMode(hp) ? 'cooling' : 'heating') : 'idle';
        return {
          [`${k}_mode`]: hp.power === undefined ? null : mode,
          [`${k}_action`]: action,
          [`${k}_target`]: rt.cfg.rtc[z].roomSetpoint,
          [`${k}_current`]: r1(rt.inputs.roomTemp[z].value),
        };
      },
      commands: {
        [`${k}_temp`]: (rt, p) => rt.setRoomSetpoint(z, num(p), 'homeassistant'),
        [`${k}_mode`]: (rt, p) => {
          if (p === 'off') return rt.setPower(false, 'homeassistant');
          const cur = rt.adapter.state.operatingMode;
          const dhw = cur === 'dhw' || cur === 'heat_dhw' || cur === 'cool_dhw' || cur === 'auto_dhw' || rt.adapter.state.dhwInstalled;
          const target = (p === 'heat' ? (dhw ? 'heat_dhw' : 'heat') : p === 'cool' ? (dhw ? 'cool_dhw' : 'cool') : dhw ? 'auto_dhw' : 'auto') as OperatingMode;
          if (rt.adapter.state.power === false) rt.setPower(true, 'homeassistant');
          return rt.setOperatingMode(target, 'homeassistant');
        },
      },
    });
  }

  /* ---------- water heater */
  E.push({
    key: 'dhw',
    component: 'water_heater',
    name: 'Hot water',
    visible: (_c, rt) => rt.adapter.state.dhwInstalled !== false,
    config: { modes: ['heat_pump', 'performance'], min_temp: 40, max_temp: 75, precision: 1, temperature_unit: 'C' },
    values: (rt) => ({
      dhw_mode: rt.mem.dhwRun ? 'performance' : 'heat_pump',
      dhw_target: rt.adapter.state.dhwTarget ?? null,
      dhw_current: r1(rt.adapter.state.dhwTemp),
    }),
    commands: {
      dhw_temp: (rt, p) => rt.setChannel('dhwTarget', Math.round(num(p)), 'homeassistant'),
      dhw_mode: (rt, p) => (p === 'performance' ? rt.dhwRun('force', 'homeassistant') : rt.dhwRun('stop', 'homeassistant')),
    },
  });

  /* ---------- selects */
  E.push({
    key: 'operating_mode',
    component: 'select',
    name: 'Operating mode',
    icon: 'mdi:hvac',
    config: { options: [...OPERATING_MODES] },
    values: (rt) => ({ operating_mode: rt.adapter.state.operatingMode ?? null }),
    commands: { operating_mode: (rt, p) => (OPERATING_MODES.includes(p as OperatingMode) ? rt.setOperatingMode(p as OperatingMode, 'homeassistant') : { ok: false }) },
  });
  E.push({
    key: 'quiet_level',
    component: 'select',
    name: 'Quiet mode',
    icon: 'mdi:volume-low',
    config: { options: ['0', '1', '2', '3'] },
    values: (rt) => ({ quiet_level: rt.adapter.state.quietLevel === undefined ? null : String(rt.adapter.state.quietLevel) }),
    commands: { quiet_level: (rt, p) => rt.setChannel('quietLevel', Number(p), 'homeassistant') },
  });
  E.push({
    key: 'control_mode',
    component: 'select',
    name: 'Control mode',
    icon: 'mdi:shield-sync',
    config: { options: ['active', 'shadow', 'readonly'], entity_category: 'config' },
    values: (rt) => ({ control_mode: rt.cfg.control.mode }),
    commands: { control_mode: (rt, p) => rt.patchConfig({ control: { mode: p } }, 'homeassistant') },
  });

  /* ---------- switches */
  E.push({
    key: 'power',
    component: 'switch',
    name: 'Heat pump',
    icon: 'mdi:heat-pump',
    values: (rt) => ({ power: onOff(rt.adapter.state.power) }),
    commands: { power: (rt, p) => rt.setPower(p === 'ON', 'homeassistant') },
  });
  for (const z of zones) {
    E.push({
      key: `control_${z}`,
      component: 'switch',
      name: `${z === 'z1' ? 'Zone 1' : 'Zone 2'} managed by OpenClima`,
      icon: 'mdi:robot',
      config: { entity_category: 'config' },
      visible: zoneVisible(z),
      values: (rt) => ({ [`control_${z}`]: onOff(rt.cfg.zones[z].control) }),
      commands: { [`control_${z}`]: (rt, p) => rt.patchConfig({ zones: { [z]: { control: p === 'ON' } } }, 'homeassistant') },
    });
  }
  E.push(switchFn('ccc.z1', 'CCC zone 1', 'mdi:chart-bell-curve'));
  E.push(switchFn('ccc.z2', 'CCC zone 2', 'mdi:chart-bell-curve', zoneVisible('z2')));
  E.push(switchFn('rtc.z1', 'RTC zone 1', 'mdi:home-thermometer'));
  E.push(switchFn('rtc.z2', 'RTC zone 2', 'mdi:home-thermometer', zoneVisible('z2')));
  E.push(switchFn('rtcAutomation', 'RTC automation', 'mdi:power-sleep'));
  E.push(switchFn('softStart', 'SoftStart', 'mdi:speedometer-slow'));
  E.push(switchFn('softStartQuiet', 'SoftStart quiet mode', 'mdi:volume-off'));
  E.push(switchFn('nightReduction', 'Night reduction available', 'mdi:weather-night'));
  E.push(switchFn('pumpSpeed', 'Pump speed', 'mdi:pump'));
  E.push(switchFn('cool', 'Cooling with dew point protection', 'mdi:snowflake-thermometer'));
  E.push(switchFn('autoDhw', 'Auto DHW', 'mdi:water-boiler-auto'));
  E.push(switchFn('solar2dhw', 'Solar²DHW', 'mdi:solar-power'));
  E.push({
    key: 'night_reduction_active',
    component: 'switch',
    name: 'Night reduction',
    icon: 'mdi:weather-night',
    values: (rt) => ({ night_reduction_active: onOff(rt.cfg.nightReduction.active) }),
    commands: { night_reduction_active: (rt, p) => rt.patchConfig({ nightReduction: { active: p === 'ON' } }, 'homeassistant') },
  });

  /* ---------- numbers */
  for (const z of zones) {
    const zn = z === 'z1' ? 'zone 1' : 'zone 2';
    E.push({
      key: `room_setpoint_${z}`,
      component: 'number',
      name: `Room setpoint ${zn}`,
      icon: 'mdi:home-thermometer-outline',
      visible: zoneVisible(z),
      config: { min: 10, max: 28, step: 0.5, unit_of_measurement: '°C', device_class: 'temperature', mode: 'box' },
      values: (rt) => ({ [`room_setpoint_${z}`]: rt.cfg.rtc[z].roomSetpoint }),
      commands: { [`room_setpoint_${z}`]: (rt, p) => rt.setRoomSetpoint(z, num(p), 'homeassistant') },
    });
    E.push({
      key: `water_setpoint_${z}`,
      component: 'number',
      name: `Water setpoint ${zn}`,
      icon: 'mdi:thermometer-water',
      visible: zoneVisible(z),
      config: { min: 20, max: 60, step: 1, unit_of_measurement: '°C', device_class: 'temperature', mode: 'box' },
      values: (rt) => ({ [`water_setpoint_${z}`]: rt.cfg.zones[z].manualSetpoint }),
      commands: { [`water_setpoint_${z}`]: (rt, p) => rt.patchConfig({ zones: { [z]: { manualSetpoint: num(p) } } }, 'homeassistant') },
    });
    E.push({
      key: `water_shift_${z}`,
      component: 'number',
      name: `Curve shift ${zn}`,
      icon: 'mdi:arrow-up-down',
      visible: zoneVisible(z),
      config: { min: -5, max: 5, step: 1, unit_of_measurement: 'K', mode: 'box' },
      values: (rt) => ({ [`water_shift_${z}`]: rt.cfg.zones[z].manualShift }),
      commands: { [`water_shift_${z}`]: (rt, p) => rt.patchConfig({ zones: { [z]: { manualShift: num(p) } } }, 'homeassistant') },
    });
  }
  E.push({
    key: 'night_reduction_correction',
    component: 'number',
    name: 'Night reduction water correction',
    icon: 'mdi:weather-night',
    config: { min: -10, max: 0, step: 0.5, unit_of_measurement: 'K', mode: 'box', entity_category: 'config' },
    values: (rt) => ({ night_reduction_correction: rt.cfg.nightReduction.waterCorrection }),
    commands: { night_reduction_correction: (rt, p) => rt.patchConfig({ nightReduction: { waterCorrection: num(p) } }, 'homeassistant') },
  });
  E.push({
    key: 'auto_dhw_threshold',
    component: 'number',
    name: 'Auto DHW start below',
    icon: 'mdi:water-thermometer',
    config: { min: 20, max: 60, step: 1, unit_of_measurement: '°C', mode: 'box', entity_category: 'config' },
    values: (rt) => ({ auto_dhw_threshold: rt.cfg.autoDhw.lowerThreshold }),
    commands: { auto_dhw_threshold: (rt, p) => rt.patchConfig({ autoDhw: { lowerThreshold: num(p) } }, 'homeassistant') },
  });

  /* ---------- buttons */
  const btn = (key: string, name: string, icon: string, fn: (rt: Runtime) => ActionResult, visible?: Entity['visible']): Entity => ({
    key,
    component: 'button',
    name,
    icon,
    commands: { [key]: (rt) => fn(rt) },
    visible,
  });
  E.push(btn('force_dhw', 'Start DHW run', 'mdi:water-boiler', (rt) => rt.dhwRun('force', 'homeassistant')));
  E.push(btn('sterilization', 'Start sterilization', 'mdi:bacteria-outline', (rt) => rt.dhwRun('sterilization', 'homeassistant')));
  E.push(btn('stop_dhw_run', 'Stop DHW run', 'mdi:stop', (rt) => rt.dhwRun('stop', 'homeassistant')));
  E.push(btn('force_defrost', 'Force defrost', 'mdi:snowflake-melt', (rt) => rt.adapterAction('forceDefrost', 'homeassistant')));
  E.push(btn('reset_error', 'Reset error', 'mdi:alert-remove', (rt) => rt.adapterAction('resetError', 'homeassistant')));

  /* ---------- sensors */
  const sensor = (key: string, name: string, v: (rt: Runtime) => Val, cfg: Record<string, unknown> = {}, visible?: Entity['visible'], enabledByDefault = true): Entity => ({
    key,
    component: 'sensor',
    name,
    config: cfg,
    values: (rt) => ({ [key]: v(rt) }),
    visible,
    enabledByDefault,
  });
  const temp = { unit_of_measurement: '°C', device_class: 'temperature', state_class: 'measurement' };
  const energy = { unit_of_measurement: 'kWh', device_class: 'energy', state_class: 'total_increasing' };
  for (const z of zones) {
    const zn = z === 'z1' ? 'zone 1' : 'zone 2';
    E.push(sensor(`target_${z}`, `Water target ${zn}`, (rt) => rt.last?.status.zones[z].target ?? null, { ...temp, icon: 'mdi:target' }, zoneVisible(z)));
    E.push(sensor(`ccc_${z}`, `CCC ${zn}`, (rt) => r1(rt.last?.status.zones[z].ccc), { ...temp, icon: 'mdi:chart-bell-curve' }, zoneVisible(z)));
    E.push(sensor(`rtc_${z}`, `RTC correction ${zn}`, (rt) => rt.last?.status.zones[z].rtc ?? null, { unit_of_measurement: 'K', state_class: 'measurement', icon: 'mdi:delta' }, zoneVisible(z)));
    E.push(sensor(`room_${z}`, `Room temperature ${zn}`, (rt) => r1(rt.inputs.roomTemp[z].value), temp, zoneVisible(z)));
  }
  E.push(sensor('outside', 'Outside temperature', (rt) => r1(rt.inputs.outsideTemp.value), temp));
  E.push(sensor('softstart_correction', 'SoftStart correction', (rt) => rt.mem.softStart.correction, { unit_of_measurement: 'K', state_class: 'measurement', icon: 'mdi:speedometer-slow' }));
  E.push(
    sensor('softstart_phase', 'SoftStart phase', (rt) => rt.mem.softStart.phase, {
      device_class: 'enum',
      options: ['idle', 'startup', 'evaluating', 'stable', 'ending', 'done', 'defrost'],
      icon: 'mdi:progress-clock',
    }),
  );
  E.push(sensor('dhw_run', 'DHW run', (rt) => (rt.mem.dhwRun ? `${rt.mem.dhwRun.kind}:${rt.mem.dhwRun.phase}` : 'idle'), { icon: 'mdi:water-boiler' }));
  E.push(sensor('compressor_hz', 'Compressor frequency', (rt) => rt.adapter.state.compressorHz ?? null, { unit_of_measurement: 'Hz', state_class: 'measurement', icon: 'mdi:sine-wave' }));
  E.push(sensor('outlet', 'Outlet temperature', (rt) => r1(rt.adapter.state.outletTemp), temp));
  E.push(sensor('inlet', 'Inlet temperature', (rt) => r1(rt.adapter.state.inletTemp), temp));
  E.push(
    sensor('consumption_w', 'Power consumption', (rt) => {
      const p = rt.adapter.state.power_;
      const v = (p.heatConsumption ?? 0) + (p.dhwConsumption ?? 0) + (p.coolConsumption ?? 0);
      return rt.adapter.state.online ? v : null;
    }, { unit_of_measurement: 'W', device_class: 'power', state_class: 'measurement' }),
  );
  E.push(
    sensor('cop_live', 'COP', (rt) => {
      const p = rt.adapter.state.power_;
      const c = (p.heatConsumption ?? 0) + (p.dhwConsumption ?? 0) + (p.coolConsumption ?? 0);
      const pr = (p.heatProduction ?? 0) + (p.dhwProduction ?? 0) + (p.coolProduction ?? 0);
      return c > 50 ? Math.round((pr / c) * 100) / 100 : null;
    }, { state_class: 'measurement', icon: 'mdi:gauge' }),
  );
  E.push(sensor('cop_today', 'COP today', (rt) => rt.snapshotToday().cop, { state_class: 'measurement', icon: 'mdi:gauge' }));
  E.push(sensor('energy_consumed_today', 'Energy consumed today', (rt) => rt.snapshotToday().consumptionKwh, energy));
  E.push(sensor('energy_produced_today', 'Heat produced today', (rt) => rt.snapshotToday().productionKwh, energy));
  E.push(sensor('compressor_starts_today', 'Compressor starts today', (rt) => rt.snapshotToday().compressorStarts, { state_class: 'total_increasing', icon: 'mdi:counter' }));
  E.push(sensor('degree_days_today', 'Degree days today', (rt) => rt.snapshotToday().degreeDays, { state_class: 'measurement', icon: 'mdi:calendar-today' }, undefined, false));
  E.push(sensor('last_event', 'Last event', (rt) => rt.lastEventText.slice(0, 250), { icon: 'mdi:message-text', entity_category: 'diagnostic' }));

  /* ---------- binary sensors */
  const bin = (key: string, name: string, v: (rt: Runtime) => boolean | undefined, cfg: Record<string, unknown> = {}): Entity => ({
    key,
    component: 'binary_sensor',
    name,
    config: cfg,
    values: (rt) => ({ [key]: onOff(v(rt)) }),
  });
  E.push(bin('online', 'Heat pump gateway', (rt) => rt.adapter.state.online, { device_class: 'connectivity', entity_category: 'diagnostic' }));
  E.push(bin('compressor', 'Compressor running', (rt) => (rt.adapter.state.compressorHz === undefined ? undefined : rt.adapter.state.compressorHz > 0), { device_class: 'running' }));
  E.push(bin('defrosting', 'Defrosting', (rt) => rt.adapter.state.defrosting, { icon: 'mdi:snowflake-melt' }));
  E.push(bin('valve_dhw', 'Heating hot water', (rt) => (rt.adapter.state.valve === undefined ? undefined : rt.adapter.state.valve === 'dhw'), { icon: 'mdi:valve' }));
  E.push(bin('solar_active', 'Solar²DHW active', (rt) => rt.mem.solar.active, { icon: 'mdi:solar-power' }));
  E.push(bin('heating_paused', 'Heating paused by RTC automation', (rt) => rt.mem.rtcAutomation.off, { icon: 'mdi:pause-circle' }));
  E.push(bin('error', 'Heat pump error', (rt) => (rt.adapter.state.error === undefined ? undefined : !/^(No error|H00|-1|)$/i.test(rt.adapter.state.error)), { device_class: 'problem' }));

  return E;
}

/**
 * Home Assistant MQTT discovery: one OpenClima device with entities for
 * controls, functions and statistics. All states share one JSON topic.
 */
export class HaDiscovery {
  private entities = buildEntities();
  private published = new Set<string>();
  private lastState = '';
  private handlers = new Map<string, (rt: Runtime, payload: string) => ActionResult>();

  constructor(private readonly rt: Runtime) {
    for (const e of this.entities) for (const [k, h] of Object.entries(e.commands ?? {})) this.handlers.set(k, h);
  }

  private get base(): string {
    return this.rt.cfg.homeassistant.baseTopic;
  }

  private topicFor(e: Entity): string {
    return `${this.rt.cfg.homeassistant.discoveryPrefix}/${e.component}/openclima/${e.key}/config`;
  }

  private device() {
    const m = this.rt.adapter.state.model;
    return {
      identifiers: ['openclima'],
      name: 'OpenClima',
      manufacturer: 'OpenClima',
      model: m.name ? `Panasonic ${m.name}` : 'Heat pump',
      sw_version: this.rt.env.version,
    };
  }

  private payload(e: Entity): Record<string, unknown> {
    const b = this.base;
    const st = `${b}/state`;
    const tpl = (k: string) => `{{ value_json.${k} }}`;
    const p: Record<string, unknown> = {
      name: e.name,
      unique_id: `openclima_${e.key}`,
      object_id: `openclima_${e.key}`,
      device: this.device(),
      origin: { name: 'OpenClima', sw_version: this.rt.env.version, support_url: 'https://github.com/T-21/OpenClima' },
      availability_topic: `${b}/status`,
      ...(e.icon ? { icon: e.icon } : {}),
      ...(e.enabledByDefault === false ? { enabled_by_default: false } : {}),
    };
    switch (e.component) {
      case 'sensor':
      case 'binary_sensor':
        Object.assign(p, { state_topic: st, value_template: tpl(e.key) });
        if (e.component === 'binary_sensor') Object.assign(p, { payload_on: 'ON', payload_off: 'OFF' });
        break;
      case 'switch':
        Object.assign(p, { state_topic: st, value_template: tpl(e.key), command_topic: `${b}/set/${e.key}`, payload_on: 'ON', payload_off: 'OFF' });
        break;
      case 'number':
      case 'select':
        Object.assign(p, { state_topic: st, value_template: tpl(e.key), command_topic: `${b}/set/${e.key}` });
        break;
      case 'button':
        Object.assign(p, { command_topic: `${b}/set/${e.key}`, payload_press: 'PRESS' });
        break;
      case 'climate':
        Object.assign(p, {
          mode_state_topic: st,
          mode_state_template: tpl(`${e.key}_mode`),
          mode_command_topic: `${b}/set/${e.key}_mode`,
          action_topic: st,
          action_template: tpl(`${e.key}_action`),
          temperature_state_topic: st,
          temperature_state_template: tpl(`${e.key}_target`),
          temperature_command_topic: `${b}/set/${e.key}_temp`,
          current_temperature_topic: st,
          current_temperature_template: tpl(`${e.key}_current`),
        });
        break;
      case 'water_heater':
        Object.assign(p, {
          mode_state_topic: st,
          mode_state_template: tpl('dhw_mode'),
          mode_command_topic: `${b}/set/dhw_mode`,
          temperature_state_topic: st,
          temperature_state_template: tpl('dhw_target'),
          temperature_command_topic: `${b}/set/dhw_temp`,
          current_temperature_topic: st,
          current_temperature_template: tpl('dhw_current'),
        });
        break;
    }
    Object.assign(p, e.config ?? {});
    return p;
  }

  publishAll(): void {
    const cfg = this.rt.cfg;
    if (!this.rt.mqtt.connected) return;
    if (!cfg.homeassistant.discovery) {
      this.removeAll();
      return;
    }
    for (const e of this.entities) {
      const t = this.topicFor(e);
      const show = e.visible ? e.visible(cfg, this.rt) : true;
      if (show) {
        this.rt.mqtt.publish(t, JSON.stringify(this.payload(e)), { retain: true });
        this.published.add(t);
      } else {
        this.rt.mqtt.publish(t, '', { retain: true });
        this.published.delete(t);
      }
    }
    this.lastState = '';
    this.publishState();
  }

  removeAll(): void {
    for (const e of this.entities) this.rt.mqtt.publish(this.topicFor(e), '', { retain: true });
    this.published.clear();
  }

  private lastVisibility = '';
  publishState(): void {
    if (!this.rt.mqtt.connected || !this.rt.cfg.homeassistant.discovery) return;
    const vis = this.entities.map((e) => (e.visible ? (e.visible(this.rt.cfg, this.rt) ? 1 : 0) : 1)).join('') + (this.rt.adapter.state.model.name ?? '');
    if (vis !== this.lastVisibility) {
      this.lastVisibility = vis;
      this.publishAll();
      return;
    }
    const doc: Record<string, Val> = {};
    for (const e of this.entities) Object.assign(doc, e.values?.(this.rt) ?? {});
    const s = JSON.stringify(doc);
    if (s === this.lastState) return;
    this.lastState = s;
    this.rt.mqtt.publish(`${this.base}/state`, s, { retain: true });
  }

  onConfigChanged(prev: Config, next: Config): void {
    if (prev.homeassistant.discovery !== next.homeassistant.discovery || prev.homeassistant.discoveryPrefix !== next.homeassistant.discoveryPrefix || prev.homeassistant.baseTopic !== next.homeassistant.baseTopic) {
      this.lastVisibility = '';
    }
  }

  async handleCommand(sub: string, payload: string): Promise<void> {
    const h = this.handlers.get(sub);
    if (!h) return;
    const r = h(this.rt, payload.trim());
    if (!r.ok) this.rt.emitEvent({ ts: Date.now(), level: 'warn', source: 'homeassistant', code: 'ha.command_failed', message: `Home Assistant command ${sub} failed: ${r.message ?? ''}` });
    this.lastState = '';
    this.publishState();
  }

  /** Entity list for the documentation page in the dashboard. */
  describe(): { key: string; component: string; name: string }[] {
    return this.entities.map((e) => ({ key: e.key, component: e.component, name: e.name }));
  }
}
