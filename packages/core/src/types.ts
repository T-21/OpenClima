import type { CapabilitySet } from './capabilities.js';
import type { Config, FunctionId, ScheduleAction } from './config.js';
import type { EventSink } from './events.js';
import type { HeatPumpState, OperatingMode, ZoneId } from './model.js';

export interface SensorReading {
  value?: number;
  /** Epoch ms of the value. */
  ts?: number;
  stale: boolean;
  /** Where the value came from. */
  origin: 'binding' | 'heatpump' | 'none';
}

export const noReading = (): SensorReading => ({ stale: true, origin: 'none' });

/** Sensor values resolved by the server from bindings, after scaling, smoothing and fallback. */
export interface Inputs {
  outsideTemp: SensorReading;
  roomTemp: Record<ZoneId, SensorReading>;
  coolRoomTemp: SensorReading;
  roomHumidity: SensorReading;
  /** Normalized: positive = import from grid, negative = export (kW). */
  gridPowerKw: SensorReading;
  /** Energy today, integrated from grid power (kWh). */
  gridToday: { importKwh: number; exportKwh: number };
}

export function emptyInputs(): Inputs {
  return {
    outsideTemp: noReading(),
    roomTemp: { z1: noReading(), z2: noReading() },
    coolRoomTemp: noReading(),
    roomHumidity: noReading(),
    gridPowerKw: noReading(),
    gridToday: { importKwh: 0, exportKwh: 0 },
  };
}

/** Outputs of the heat pump that functions can claim. */
export type Channel = 'power' | 'operatingMode' | 'dhwTarget' | 'quietLevel' | 'forceDhw' | 'sterilization' | 'pumpMaxDutyPercent';
export const CHANNELS: readonly Channel[] = ['power', 'operatingMode', 'dhwTarget', 'quietLevel', 'forceDhw', 'sterilization', 'pumpMaxDutyPercent'];
export type ChannelValue = boolean | number | OperatingMode;

/**
 * A function's wish for a channel during this tick. Claims are re-declared
 * every tick; a claim that is not declared anymore is released.
 * With `restore`, the value from before the first restoring claim is put
 * back when all restoring claims are gone.
 */
export interface Claim {
  channel: Channel;
  value: ChannelValue;
  priority: number;
  restore: boolean;
  owner: string;
}

export interface HeatTarget {
  kind: 'direct' | 'shift';
  /** Integer value to send. */
  value: number;
}

export interface Desired {
  channels: Partial<Record<Channel, ChannelValue>>;
  heat: Partial<Record<ZoneId, HeatTarget>>;
  cool: Partial<Record<ZoneId, number>>;
}

export interface FunctionStatus {
  enabled: boolean;
  /** The adapter and current configuration allow the function to run. */
  available: boolean;
  /** The function is influencing the heat pump right now. */
  active: boolean;
  /** Short machine readable state, e.g. "startup", "waiting", "blocked:defrost". */
  state: string;
  detail?: Record<string, number | string | boolean | null>;
}

export interface ZoneComputation {
  controlled: boolean;
  method?: 'curve' | 'direct';
  /** Manual setpoint or CCC result (water °C) before corrections. */
  base?: number;
  ccc?: number;
  rtc: number;
  nightReduction: number;
  softStart: number;
  /** Final unrounded value (°C for direct, K for shift). */
  final?: number;
  /** Integer value that is (or would be) sent. */
  target?: number;
  /** Why the target was not changed, if held. */
  held?: string;
}

export type StatusKey = FunctionId | 'dhwRun' | 'scheduler';

export interface EngineStatus {
  functions: Partial<Record<StatusKey, FunctionStatus>>;
  zones: Record<ZoneId, ZoneComputation>;
  claims: Claim[];
}

export type DhwRunKind = 'force' | 'sterilization';

export interface DhwRunMem {
  kind: DhwRunKind;
  owner: string;
  phase: 'switching' | 'running' | 'finishing';
  startedAt: number;
  phaseSince: number;
  ensurePowerOn: boolean;
  /** When the forced state was seen active on the unit. */
  confirmedAt?: number;
  /** Restore the operating mode at this time. */
  restoreAt?: number;
  manualStop?: boolean;
}

export type SoftStartPhase = 'idle' | 'startup' | 'evaluating' | 'stable' | 'ending' | 'done' | 'defrost';

export interface SoftStartMem {
  phase: SoftStartPhase;
  cycleStartedAt?: number;
  phaseSince?: number;
  correction: number;
  lastIncreaseAt?: number;
  lastStepAt?: number;
  restarts: number;
  lastOutletCeil?: number;
}

export interface SolarMem {
  day?: string;
  runsToday: number;
  active: boolean;
  startedAt?: number;
  conditionSince?: number;
  importSince?: number;
  completeSince?: number;
}

export interface LeaseMem {
  owners: Record<string, { value: ChannelValue; since: number }>;
  restoreValue?: ChannelValue;
  hasRestore?: boolean;
  restoring?: { value: ChannelValue; since: number };
}

export interface EngineMemory {
  version: 1;
  leases: Partial<Record<Channel, LeaseMem>>;
  heat: Record<ZoneId, { sent?: number; sentAt?: number; lastDir?: 1 | -1; method?: 'curve' | 'direct' }>;
  softStart: SoftStartMem;
  quiet: { runStartedAt?: number };
  rtc: Record<ZoneId, { correction: number }>;
  rtcAutomation: { off: boolean; since?: number };
  dhwRun?: DhwRunMem;
  autoDhw: { lastStartedAt?: number };
  solar: SolarMem;
  scheduler: { lastFired: Record<string, number>; lastMinuteKey?: string };
  markers: { lastSterilizationAt?: number; lastDhwAtTargetAt?: number; lastDhwAt60At?: number };
  prev: { compressorOn?: boolean; defrosting?: boolean; forceDhw?: boolean; sterilization?: boolean; online?: boolean };
}

export function emptyMemory(): EngineMemory {
  return {
    version: 1,
    leases: {},
    heat: { z1: {}, z2: {} },
    softStart: { phase: 'idle', correction: 0, restarts: 0 },
    quiet: {},
    rtc: { z1: { correction: 0 }, z2: { correction: 0 } },
    rtcAutomation: { off: false },
    autoDhw: {},
    solar: { runsToday: 0, active: false },
    scheduler: { lastFired: {} },
    markers: {},
    prev: {},
  };
}

export type Trigger =
  | { type: 'startDhwRun'; kind: DhwRunKind; owner: string; ensurePowerOn?: boolean }
  | { type: 'stopDhwRun'; owner: string }
  /** A user (dashboard, HA, scheduler) set a channel. While a function holds the channel, the value is kept for restore. */
  | { type: 'userSet'; channel: Channel; value: ChannelValue };

export interface TickInput {
  now: number;
  hp: HeatPumpState;
  inputs: Inputs;
  config: Config;
  mem: EngineMemory;
  caps: CapabilitySet;
  triggers?: Trigger[];
}

export interface ScheduledActionRequest {
  scheduleId: string;
  name: string;
  action: ScheduleAction;
  ensurePowerOn: boolean;
}

export interface TickResult {
  mem: EngineMemory;
  desired: Desired;
  events: import('./events.js').EngineEvent[];
  status: EngineStatus;
  /** Schedule actions the server must carry out (config changes and direct commands). */
  scheduled: ScheduledActionRequest[];
  /** Triggers whose user value was absorbed into a restore slot (the server should not send them). */
  absorbed: Channel[];
}

export interface TickContext {
  now: number;
  hp: HeatPumpState;
  inputs: Inputs;
  cfg: Config;
  mem: EngineMemory;
  caps: CapabilitySet;
  ev: EventSink;
  claims: Claim[];
  status: EngineStatus;
  scheduled: ScheduledActionRequest[];
}

/** Claim priorities: higher wins. */
export const PRIORITY = {
  sterilization: 90,
  dhwRun: 80,
  solar: 70,
  rtcAutomation: 50,
  softStartQuiet: 40,
  pumpSpeed: 30,
} as const;
