import type { HeatPumpState, OperatingMode, ZoneSensorSetting } from '@openclima/core';
import { MODELS } from './data/models.js';

/** TOP4 values. 7 and 8 are auto modes that are currently cooling. */
export const MODE_FROM_TOP4: Record<number, { mode: OperatingMode; sub?: 'heat' | 'cool' }> = {
  0: { mode: 'heat' },
  1: { mode: 'cool' },
  2: { mode: 'auto', sub: 'heat' },
  3: { mode: 'dhw' },
  4: { mode: 'heat_dhw' },
  5: { mode: 'cool_dhw' },
  6: { mode: 'auto_dhw', sub: 'heat' },
  7: { mode: 'auto', sub: 'cool' },
  8: { mode: 'auto_dhw', sub: 'cool' },
};

/** SET9 values. */
export const MODE_TO_SET9: Record<OperatingMode, number> = {
  heat: 0,
  cool: 1,
  auto: 2,
  dhw: 3,
  heat_dhw: 4,
  cool_dhw: 5,
  auto_dhw: 6,
};

const SENSOR: Record<number, ZoneSensorSetting> = { 0: 'water', 1: 'external_thermostat', 2: 'internal_thermostat', 3: 'thermistor' };

export function dutyRawToPercent(raw: number): number {
  return Math.round(((raw - 64) / 190) * 100);
}
export function dutyPercentToRaw(pct: number): number {
  return Math.round(64 + (Math.min(100, Math.max(0, pct)) / 100) * 190);
}

export function modelInfo(id: number): HeatPumpState['model'] {
  const row = MODELS.find((m) => m[0] === id);
  if (!row) return { name: `Unknown model (${id})` };
  const [, odu, kit, kw, type] = row;
  return {
    name: kit !== odu ? `${kit} (${odu})` : odu,
    capacityKw: kw ?? undefined,
    tcap: /T-CAP/i.test(type),
    description: type,
  };
}

type Setter = (s: HeatPumpState, v: number) => void;

const n = (setter: Setter): Setter => setter;

/**
 * Topic suffix (after the base topic) → how it updates the model.
 * Unlisted topics are still stored in `raw`.
 */
export const TOPIC_SETTERS: Record<string, Setter> = {
  'main/Heatpump_State': n((s, v) => (s.power = v === 1)),
  'main/Pump_Flow': n((s, v) => (s.pumpFlow = v)),
  'main/Force_DHW_State': n((s, v) => (s.forceDhw = v === 1)),
  'main/Operating_Mode_State': n((s, v) => {
    const m = MODE_FROM_TOP4[v];
    if (m) {
      s.operatingMode = m.mode;
      s.autoSubMode = m.sub;
    }
  }),
  'main/Main_Inlet_Temp': n((s, v) => (s.inletTemp = v)),
  'main/Main_Outlet_Temp': n((s, v) => (s.outletTemp = v)),
  'main/Main_Target_Temp': n((s, v) => (s.mainTargetTemp = v)),
  'main/Compressor_Freq': n((s, v) => (s.compressorHz = v)),
  'main/DHW_Target_Temp': n((s, v) => (s.dhwTarget = v)),
  'main/DHW_Temp': n((s, v) => (s.dhwTemp = v)),
  'main/Operations_Hours': n((s, v) => (s.operationsHours = v)),
  'main/Operations_Counter': n((s, v) => (s.operationsCounter = v)),
  'main/Outside_Temp': n((s, v) => (s.outsideTemp = v)),
  'main/Heat_Power_Production': n((s, v) => (s.power_.heatProduction = v)),
  'main/Heat_Power_Consumption': n((s, v) => (s.power_.heatConsumption = v)),
  'main/Cool_Power_Production': n((s, v) => (s.power_.coolProduction = v)),
  'main/Cool_Power_Consumption': n((s, v) => (s.power_.coolConsumption = v)),
  'main/DHW_Power_Production': n((s, v) => (s.power_.dhwProduction = v)),
  'main/DHW_Power_Consumption': n((s, v) => (s.power_.dhwConsumption = v)),
  'extra/Heat_Power_Consumption_Extra': n((s, v) => (s.power_.heatConsumption = v)),
  'extra/Cool_Power_Consumption_Extra': n((s, v) => (s.power_.coolConsumption = v)),
  'extra/DHW_Power_Consumption_Extra': n((s, v) => (s.power_.dhwConsumption = v)),
  'extra/Heat_Power_Production_Extra': n((s, v) => (s.power_.heatProduction = v)),
  'extra/Cool_Power_Production_Extra': n((s, v) => (s.power_.coolProduction = v)),
  'extra/DHW_Power_Production_Extra': n((s, v) => (s.power_.dhwProduction = v)),
  'main/Powerful_Mode_Time': n((s, v) => (s.powerfulMode = v)),
  'main/Quiet_Mode_Level': n((s, v) => (s.quietLevel = v)),
  'main/Holiday_Mode_State': n((s, v) => (s.holidayMode = v)),
  'main/ThreeWay_Valve_State': n((s, v) => (s.valve = v === 1 ? 'dhw' : 'room')),
  'main/Defrosting_State': n((s, v) => (s.defrosting = v === 1)),
  'main/Z1_Heat_Request_Temp': n((s, v) => (s.zones.z1.heatRequest = v)),
  'main/Z1_Cool_Request_Temp': n((s, v) => (s.zones.z1.coolRequest = v)),
  'main/Z2_Heat_Request_Temp': n((s, v) => (s.zones.z2.heatRequest = v)),
  'main/Z2_Cool_Request_Temp': n((s, v) => (s.zones.z2.coolRequest = v)),
  'main/Z1_Heat_Curve_Target_High_Temp': n((s, v) => (s.zones.z1.heatCurve.targetHigh = v)),
  'main/Z1_Heat_Curve_Target_Low_Temp': n((s, v) => (s.zones.z1.heatCurve.targetLow = v)),
  'main/Z1_Heat_Curve_Outside_High_Temp': n((s, v) => (s.zones.z1.heatCurve.outsideHigh = v)),
  'main/Z1_Heat_Curve_Outside_Low_Temp': n((s, v) => (s.zones.z1.heatCurve.outsideLow = v)),
  'main/Z2_Heat_Curve_Target_High_Temp': n((s, v) => (s.zones.z2.heatCurve.targetHigh = v)),
  'main/Z2_Heat_Curve_Target_Low_Temp': n((s, v) => (s.zones.z2.heatCurve.targetLow = v)),
  'main/Z2_Heat_Curve_Outside_High_Temp': n((s, v) => (s.zones.z2.heatCurve.outsideHigh = v)),
  'main/Z2_Heat_Curve_Outside_Low_Temp': n((s, v) => (s.zones.z2.heatCurve.outsideLow = v)),
  'main/Z1_Cool_Curve_Target_High_Temp': n((s, v) => (s.zones.z1.coolCurve.targetHigh = v)),
  'main/Z1_Cool_Curve_Target_Low_Temp': n((s, v) => (s.zones.z1.coolCurve.targetLow = v)),
  'main/Z1_Cool_Curve_Outside_High_Temp': n((s, v) => (s.zones.z1.coolCurve.outsideHigh = v)),
  'main/Z1_Cool_Curve_Outside_Low_Temp': n((s, v) => (s.zones.z1.coolCurve.outsideLow = v)),
  'main/Room_Thermostat_Temp': n((s, v) => (s.zones.z1.thermostatTemp = v)),
  'main/Second_Room_Thermostat_Temp': n((s, v) => (s.zones.z2.thermostatTemp = v)),
  'main/Z1_Water_Temp': n((s, v) => (s.zones.z1.waterTemp = v)),
  'main/Z2_Water_Temp': n((s, v) => (s.zones.z2.waterTemp = v)),
  'main/Z1_Water_Target_Temp': n((s, v) => (s.zones.z1.waterTarget = v)),
  'main/Z2_Water_Target_Temp': n((s, v) => (s.zones.z2.waterTarget = v)),
  'main/Buffer_Temp': n((s, v) => (s.buffer.temp = v)),
  'main/Buffer_Installed': n((s, v) => (s.buffer.installed = v === 1)),
  'main/Buffer_Tank_Delta': n((s, v) => (s.buffer.delta = v)),
  'main/DHW_Installed': n((s, v) => (s.dhwInstalled = v === 1)),
  'main/Sterilization_State': n((s, v) => (s.sterilization = v === 1)),
  'main/Sterilization_Temp': n((s, v) => (s.sterilizationTemp = v)),
  'main/Heating_Mode': n((s, v) => (s.heatControl = v === 1 ? 'direct' : 'curve')),
  'main/Cooling_Mode': n((s, v) => (s.coolControl = v === 1 ? 'direct' : 'curve')),
  'main/Zones_State': n((s, v) => (s.activeZones = v === 1 ? 'z2' : v === 2 ? 'both' : 'z1')),
  'main/Max_Pump_Duty': n((s, v) => (s.pumpMaxDutyPercent = dutyRawToPercent(v))),
  'main/Z1_Sensor_Settings': n((s, v) => (s.zones.z1.sensorSetting = SENSOR[v])),
  'main/Z2_Sensor_Settings': n((s, v) => (s.zones.z2.sensorSetting = SENSOR[v])),
  'main/Water_Pressure': n((s, v) => (s.waterPressure = v)),
  'main/Heat_Pump_Model': n((s, v) => {
    const tcap = s.model.tcap;
    s.model = { ...modelInfo(v), ...(tcap !== undefined && s.raw['main/Heat_Pump_Type'] !== undefined ? { tcap } : {}) };
  }),
  'main/Heat_Pump_Type': n((s, v) => (s.model.tcap = v === 1)),
  'main/Heat_Pump_Capacity': n((s, v) => (s.model.capacityKw = v)),
};

/** Topics with a text payload. */
export const TEXT_TOPICS = new Set(['main/Error', 'LWT', 'ip', 'stats', 'log', 'rules/state']);

export function applyTopic(s: HeatPumpState, suffix: string, payload: string): boolean {
  if (suffix === 'main/Error') {
    s.error = payload;
    s.raw[suffix] = payload;
    return true;
  }
  if (TEXT_TOPICS.has(suffix)) {
    s.raw[suffix] = payload.length > 200 ? payload.slice(0, 200) : payload;
    return false;
  }
  const v = Number(payload);
  if (!Number.isFinite(v)) {
    s.raw[suffix] = payload.slice(0, 200);
    return false;
  }
  const prev = s.raw[suffix];
  s.raw[suffix] = v;
  const setter = TOPIC_SETTERS[suffix];
  // -1 / -128 means "unknown" on HeishaMon for many state topics
  if (setter && !(v === -128)) setter(s, v);
  return prev !== v;
}
