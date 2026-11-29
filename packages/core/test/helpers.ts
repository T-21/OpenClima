import {
  defaultConfig,
  emptyHeatPumpState,
  emptyInputs,
  emptyMemory,
  tick,
  type Capability,
  type Config,
  type EngineMemory,
  type HeatPumpState,
  type Inputs,
  type TickResult,
  type Trigger,
} from '../src/index.js';

export const ALL_CAPS = new Set<Capability>([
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
  'compressor.read',
  'defrost.read',
  'outletTemp.read',
  'buffer.read',
  'zone2.read',
]);

export function hpState(over: Partial<HeatPumpState> = {}): HeatPumpState {
  const s = emptyHeatPumpState();
  Object.assign(s, {
    online: true,
    power: true,
    operatingMode: 'heat_dhw',
    valve: 'room',
    compressorHz: 0,
    defrosting: false,
    outsideTemp: 5,
    outletTemp: 28,
    inletTemp: 25,
    dhwTemp: 48,
    dhwTarget: 50,
    forceDhw: false,
    sterilization: false,
    quietLevel: 0,
    heatControl: 'direct',
    activeZones: 'z1',
    dhwInstalled: true,
  } satisfies Partial<HeatPumpState>);
  s.zones.z1.waterTarget = 30;
  s.zones.z1.heatRequest = 30;
  Object.assign(s, over);
  return s;
}

export class Sim {
  now = Date.UTC(2026, 10, 30, 10, 0, 0);
  mem: EngineMemory = emptyMemory();
  hp: HeatPumpState;
  inputs: Inputs = emptyInputs();
  cfg: Config;
  last!: TickResult;
  log: TickResult[] = [];

  constructor(cfg?: (c: Config) => void, hp?: Partial<HeatPumpState>) {
    this.cfg = defaultConfig();
    cfg?.(this.cfg);
    this.hp = hpState(hp);
    this.inputs.outsideTemp = { value: 5, ts: this.now, stale: false, origin: 'heatpump' };
  }

  step(sec = 5, triggers: Trigger[] = []): TickResult {
    this.now += sec * 1000;
    this.last = tick({ now: this.now, hp: this.hp, inputs: this.inputs, config: this.cfg, mem: this.mem, caps: ALL_CAPS, triggers });
    this.mem = this.last.mem;
    this.log.push(this.last);
    // Simulate an obedient heat pump for channels and heat targets.
    for (const [ch, v] of Object.entries(this.last.desired.channels)) {
      if (ch === 'power') this.hp.power = v as boolean;
      if (ch === 'operatingMode') this.hp.operatingMode = v as never;
      if (ch === 'dhwTarget') this.hp.dhwTarget = v as number;
      if (ch === 'quietLevel') this.hp.quietLevel = v as number;
      if (ch === 'forceDhw') this.hp.forceDhw = v as boolean;
      if (ch === 'sterilization') this.hp.sterilization = v as boolean;
      if (ch === 'pumpMaxDutyPercent') this.hp.pumpMaxDutyPercent = v as number;
    }
    for (const [z, t] of Object.entries(this.last.desired.heat)) {
      if (!t) continue;
      const zone = this.hp.zones[z as 'z1' | 'z2'];
      zone.heatRequest = t.value;
      if (t.kind === 'direct') zone.waterTarget = t.value;
    }
    return this.last;
  }

  run(seconds: number, stepSec = 5): void {
    for (let t = 0; t < seconds; t += stepSec) this.step(stepSec);
  }

  events(code?: string) {
    return this.log.flatMap((r) => r.events).filter((e) => !code || e.code.startsWith(code));
  }
}
