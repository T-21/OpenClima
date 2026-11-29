/**
 * Brand-neutral heat pump data model.
 *
 * Adapters (HeishaMon, later others) translate their native data into this
 * model. Everything in the engine, the dashboard and the Home Assistant
 * integration works on this model only.
 */

export type ZoneId = 'z1' | 'z2';
export const ZONES: readonly ZoneId[] = ['z1', 'z2'] as const;

/** Operating modes that can be commanded. */
export type OperatingMode = 'heat' | 'cool' | 'auto' | 'dhw' | 'heat_dhw' | 'cool_dhw' | 'auto_dhw';
export const OPERATING_MODES: readonly OperatingMode[] = ['heat', 'cool', 'auto', 'dhw', 'heat_dhw', 'cool_dhw', 'auto_dhw'];

export type ValvePosition = 'room' | 'dhw';
/** How the heat pump calculates its water target: from its own curve, or a direct value. */
export type ControlMethod = 'curve' | 'direct';
export type ActiveZones = 'z1' | 'z2' | 'both';
export type ZoneSensorSetting = 'water' | 'external_thermostat' | 'internal_thermostat' | 'thermistor';

export interface CurvePoints {
  /** Water target at the low outside temperature (coldest point). */
  targetHigh?: number;
  /** Water target at the high outside temperature (warmest point). */
  targetLow?: number;
  outsideLow?: number;
  outsideHigh?: number;
}

export interface ZoneState {
  /** Heat request as reported: a shift (-5..5) in curve mode, an absolute temperature in direct mode. */
  heatRequest?: number;
  coolRequest?: number;
  /** Water target temperature the heat pump currently uses for this zone. */
  waterTarget?: number;
  waterTemp?: number;
  /** Temperature from the zone's wired room thermostat, if any. */
  thermostatTemp?: number;
  sensorSetting?: ZoneSensorSetting;
  heatCurve: CurvePoints;
  coolCurve: CurvePoints;
}

export interface PowerFlows {
  /** Electrical consumption in W. */
  heatConsumption?: number;
  heatProduction?: number;
  coolConsumption?: number;
  coolProduction?: number;
  dhwConsumption?: number;
  dhwProduction?: number;
}

export interface HeatPumpModelInfo {
  name?: string;
  capacityKw?: number;
  /** Panasonic T-CAP (keeps full capacity at low outside temperatures). */
  tcap?: boolean;
  description?: string;
}

export interface HeatPumpState {
  /** Gateway reachable and data fresh. */
  online: boolean;
  /** Epoch ms of the last received value. */
  lastUpdate?: number;
  power?: boolean;
  operatingMode?: OperatingMode;
  /** In auto modes: what the unit currently does. */
  autoSubMode?: 'heat' | 'cool';
  valve?: ValvePosition;
  compressorHz?: number;
  defrosting?: boolean;
  outsideTemp?: number;
  inletTemp?: number;
  outletTemp?: number;
  /** Main outlet water target. */
  mainTargetTemp?: number;
  dhwTemp?: number;
  dhwTarget?: number;
  forceDhw?: boolean;
  sterilization?: boolean;
  sterilizationTemp?: number;
  quietLevel?: number;
  powerfulMode?: number;
  holidayMode?: number;
  heatControl?: ControlMethod;
  coolControl?: ControlMethod;
  activeZones?: ActiveZones;
  zones: Record<ZoneId, ZoneState>;
  buffer: { installed?: boolean; temp?: number; delta?: number };
  dhwInstalled?: boolean;
  pumpFlow?: number;
  /** Maximum pump duty as a percentage (0-100). */
  pumpMaxDutyPercent?: number;
  waterPressure?: number;
  power_: PowerFlows;
  operationsHours?: number;
  operationsCounter?: number;
  error?: string;
  model: HeatPumpModelInfo;
  /** All raw values from the adapter, for diagnostics. */
  raw: Record<string, string | number>;
}

export function emptyHeatPumpState(): HeatPumpState {
  return {
    online: false,
    zones: {
      z1: { heatCurve: {}, coolCurve: {} },
      z2: { heatCurve: {}, coolCurve: {} },
    },
    buffer: {},
    power_: {},
    model: {},
    raw: {},
  };
}

export function modeIncludesDhw(m?: OperatingMode): boolean {
  return m === 'dhw' || m === 'heat_dhw' || m === 'cool_dhw' || m === 'auto_dhw';
}

/** True when the unit is in a mode where room heating can happen. */
export function isHeatingMode(s: Pick<HeatPumpState, 'operatingMode' | 'autoSubMode'>): boolean {
  const m = s.operatingMode;
  if (m === 'heat' || m === 'heat_dhw') return true;
  if (m === 'auto' || m === 'auto_dhw') return s.autoSubMode !== 'cool';
  return false;
}

export function isCoolingMode(s: Pick<HeatPumpState, 'operatingMode' | 'autoSubMode'>): boolean {
  const m = s.operatingMode;
  if (m === 'cool' || m === 'cool_dhw') return true;
  if (m === 'auto' || m === 'auto_dhw') return s.autoSubMode === 'cool';
  return false;
}

export function zoneActive(active: ActiveZones | undefined, zone: ZoneId): boolean {
  if (active === undefined) return zone === 'z1';
  return active === 'both' || active === zone;
}

/** Collapse auto sub modes so that a stored mode can be restored as a command. */
export function commandableMode(m: OperatingMode): OperatingMode {
  return m;
}
