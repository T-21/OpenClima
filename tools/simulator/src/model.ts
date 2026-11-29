/**
 * A simple, plausible model of a Panasonic air-to-water heat pump with a
 * DHW tank and one heated room. Not physics-accurate; good enough to see
 * functions react: compressor overshoot after a start, defrosts, DHW runs,
 * modulation and room temperature changes.
 */
export interface SimState {
  t: number;
  power: boolean;
  mode: number; // TOP4
  heatingMode: number; // TOP76: 0 curve, 1 direct
  zones: number; // TOP94
  z1Request: number; // TOP27
  z1Target: number; // TOP42
  curve: { targetHigh: number; targetLow: number; outsideHigh: number; outsideLow: number };
  dhwTarget: number;
  dhwTemp: number;
  forceDhw: boolean;
  sterilization: boolean;
  quiet: number;
  maxDuty: number;
  valve: number; // 0 room 1 dhw
  hz: number;
  running: boolean;
  runStart: number;
  runSecondsSinceDefrost: number;
  defrosting: boolean;
  defrostUntil: number;
  inlet: number;
  outlet: number;
  room: number;
  outside: number;
  counter: number;
  hours: number;
  heatW: number;
  heatProdW: number;
  dhwW: number;
  dhwProdW: number;
  flow: number;
  error: string;
}

export function initialState(t: number): SimState {
  return {
    t,
    power: true,
    mode: 4,
    heatingMode: 1,
    zones: 0,
    z1Request: 30,
    z1Target: 30,
    curve: { targetHigh: 30, targetLow: 25, outsideHigh: 15, outsideLow: -10 },
    dhwTarget: 50,
    dhwTemp: 47,
    forceDhw: false,
    sterilization: false,
    quiet: 0,
    maxDuty: 254,
    valve: 0,
    hz: 0,
    running: false,
    runStart: 0,
    runSecondsSinceDefrost: 0,
    defrosting: false,
    defrostUntil: 0,
    inlet: 27,
    outlet: 28,
    room: 20.6,
    outside: 5,
    counter: 12000,
    hours: 9000,
    heatW: 0,
    heatProdW: 0,
    dhwW: 0,
    dhwProdW: 0,
    flow: 0,
    error: 'No error',
  };
}

const heatingModes = new Set([0, 2, 4, 6]);
const dhwModes = new Set([3, 4, 5, 6, 8]);

export function waterTarget(s: SimState): number {
  if (s.heatingMode === 1) return s.z1Target;
  const c = s.curve;
  const o = Math.min(c.outsideHigh, Math.max(c.outsideLow, s.outside));
  const f = (o - c.outsideLow) / (c.outsideHigh - c.outsideLow || 1);
  return Math.round(c.targetHigh + f * (c.targetLow - c.targetHigh) + s.z1Request);
}

/** Advance the model by dt seconds. */
export function step(s: SimState, dt: number): void {
  s.t += dt * 1000;
  const hour = new Date(s.t).getUTCHours() + new Date(s.t).getUTCMinutes() / 60;
  s.outside = Math.round((5 + 3 * Math.sin(((hour - 9) / 24) * 2 * Math.PI)) * 10) / 10;

  // DHW demand
  const wantDhw = s.power && (s.forceDhw || s.sterilization || (dhwModes.has(s.mode) && s.dhwTemp < s.dhwTarget - 8) || s.mode === 3 && s.dhwTemp < s.dhwTarget - 3);
  const tankTarget = s.sterilization ? 65 : s.dhwTarget;
  if (wantDhw && s.dhwTemp < tankTarget) s.valve = 1;
  if (s.valve === 1 && (s.dhwTemp >= tankTarget || !s.power)) {
    s.valve = 0;
    s.forceDhw = false;
    s.sterilization = false;
  }

  const target = s.valve === 1 ? Math.min(tankTarget + 5, 65) : waterTarget(s);
  const heatingAllowed = s.power && (s.valve === 1 || heatingModes.has(s.mode));

  // Defrost
  if (s.defrosting && s.t >= s.defrostUntil) s.defrosting = false;
  if (!s.defrosting && s.running && s.outside < 7 && s.runSecondsSinceDefrost > 50 * 60) {
    s.defrosting = true;
    s.defrostUntil = s.t + 5 * 60_000;
    s.runSecondsSinceDefrost = 0;
  }

  // Compressor on/off with hysteresis on the return water
  const ref = s.valve === 1 ? s.dhwTemp + 5 : s.inlet;
  if (!heatingAllowed) s.running = false;
  else if (!s.running && ref < target - 2) {
    s.running = true;
    s.runStart = s.t;
    s.counter += 1;
  } else if (s.running && s.outlet > target + 1.5 && s.valve === 0) s.running = false;

  if (s.running && !s.defrosting) {
    const sinceStart = (s.t - s.runStart) / 1000;
    const err = target - s.outlet;
    let hz = 18 + err * 9;
    // The internal controller ramps up hard after a start until it nears the target.
    if (sinceStart < 600 && err > 1) hz = Math.max(hz, 48 + Math.min(15, err * 2));
    const maxHz = [75, 60, 50, 40][s.quiet] ?? 75;
    s.hz = Math.round(Math.max(16, Math.min(maxHz, hz)));
    s.runSecondsSinceDefrost += dt;
    s.hours += dt / 3600;
  } else s.hz = 0;

  // Water
  s.flow = s.running || s.valve === 1 ? Math.round(((s.maxDuty - 64) / 190) * 15 + 5) : 0;
  const capacityKw = s.hz * 0.12;
  if (s.defrosting) {
    s.outlet += (s.inlet - 4 - s.outlet) * Math.min(1, dt / 120);
  } else if (s.hz > 0) {
    s.outlet += (s.inlet + capacityKw * 0.9 - s.outlet) * Math.min(1, dt / 60);
  } else {
    s.outlet += (s.inlet - s.outlet) * Math.min(1, dt / 300);
  }
  const emitterLoss = (s.inlet - s.room) * 0.0025 * dt;
  if (s.valve === 0) s.inlet += (s.outlet - s.inlet) * Math.min(1, dt / 90) - emitterLoss * 0.3;
  else s.inlet += (s.room + 4 - s.inlet) * Math.min(1, dt / 600);

  // Room and tank
  const roomGain = s.valve === 0 && s.flow > 0 ? (s.outlet - s.room) * 0.00006 * dt : (s.inlet - s.room) * 0.00001 * dt;
  s.room += roomGain - (s.room - s.outside) * 0.000012 * dt;
  if (s.valve === 1 && s.hz > 0) s.dhwTemp += capacityKw * 0.0015 * dt;
  else s.dhwTemp -= 0.0003 * dt;

  // Power
  const cop = Math.max(1.6, 5.2 - 0.075 * (s.outlet - s.outside));
  const elec = s.hz > 0 ? s.hz * 22 + 60 : s.flow > 0 ? 35 : 12;
  const prod = s.hz > 0 ? elec * cop : 0;
  s.heatW = s.valve === 0 ? Math.round(elec) : 0;
  s.heatProdW = s.valve === 0 ? Math.round(prod) : 0;
  s.dhwW = s.valve === 1 ? Math.round(elec) : 0;
  s.dhwProdW = s.valve === 1 ? Math.round(prod) : 0;
}

export function topics(s: SimState): Record<string, string | number> {
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const target = s.valve === 1 ? s.dhwTarget : waterTarget(s);
  return {
    'main/Heatpump_State': s.power ? 1 : 0,
    'main/Operating_Mode_State': s.mode,
    'main/Pump_Flow': r2(s.flow),
    'main/Force_DHW_State': s.forceDhw ? 1 : 0,
    'main/Main_Inlet_Temp': r2(s.inlet),
    'main/Main_Outlet_Temp': r2(s.outlet),
    'main/Main_Target_Temp': target,
    'main/Compressor_Freq': s.hz,
    'main/DHW_Target_Temp': s.dhwTarget,
    'main/DHW_Temp': r1(s.dhwTemp),
    'main/Operations_Hours': Math.floor(s.hours),
    'main/Operations_Counter': s.counter,
    'main/Outside_Temp': Math.round(s.outside),
    'main/Heat_Power_Production': s.heatProdW,
    'main/Heat_Power_Consumption': s.heatW,
    'main/DHW_Power_Production': s.dhwProdW,
    'main/DHW_Power_Consumption': s.dhwW,
    'main/Cool_Power_Production': 0,
    'main/Cool_Power_Consumption': 0,
    'main/Powerful_Mode_Time': 0,
    'main/Quiet_Mode_Level': s.quiet,
    'main/Holiday_Mode_State': 0,
    'main/ThreeWay_Valve_State': s.valve,
    'main/Defrosting_State': s.defrosting ? 1 : 0,
    'main/Z1_Heat_Request_Temp': s.heatingMode === 1 ? s.z1Target : s.z1Request,
    'main/Z1_Cool_Request_Temp': 18,
    'main/Z1_Heat_Curve_Target_High_Temp': s.heatingMode === 1 ? s.z1Target : s.curve.targetHigh,
    'main/Z1_Heat_Curve_Target_Low_Temp': s.curve.targetLow,
    'main/Z1_Heat_Curve_Outside_High_Temp': s.curve.outsideHigh,
    'main/Z1_Heat_Curve_Outside_Low_Temp': s.curve.outsideLow,
    'main/Room_Thermostat_Temp': r1(s.room),
    'main/Z1_Water_Temp': r1(s.outlet),
    'main/Z1_Water_Target_Temp': s.heatingMode === 1 ? s.z1Target : waterTarget(s),
    'main/Z2_Water_Target_Temp': 0,
    'main/Error': s.error,
    'main/Sterilization_State': s.sterilization ? 1 : 0,
    'main/Sterilization_Temp': 65,
    'main/Heating_Mode': s.heatingMode,
    'main/Cooling_Mode': 1,
    'main/Heat_Pump_Model': 8,
    'main/Zones_State': s.zones,
    'main/Max_Pump_Duty': s.maxDuty,
    'main/Z1_Sensor_Settings': 0,
    'main/Z2_Sensor_Settings': 0,
    'main/Buffer_Installed': 0,
    'main/DHW_Installed': 1,
    'main/Heat_Delta': 5,
    'main/Water_Pressure': 1.8,
  };
}

/** Apply a HeishaMon command. Returns false for unknown commands. */
export function command(s: SimState, name: string, payload: string): boolean {
  const v = Number(payload);
  switch (name) {
    case 'SetHeatpump':
      s.power = v === 1;
      return true;
    case 'SetOperationMode':
      if (v >= 0 && v <= 6) s.mode = v;
      return true;
    case 'SetZ1HeatRequestTemperature':
      if (s.heatingMode === 1) s.z1Target = Math.max(20, Math.min(60, v));
      else s.z1Request = Math.max(-5, Math.min(5, v));
      return true;
    case 'SetCurves': {
      try {
        const j = JSON.parse(payload) as { zone1?: { heat?: { target?: { high?: number; low?: number }; outside?: { high?: number; low?: number } } } };
        const h = j.zone1?.heat;
        if (h?.target?.high !== undefined) {
          s.curve.targetHigh = h.target.high;
          if (s.heatingMode === 1) s.z1Target = h.target.high;
        }
        if (h?.target?.low !== undefined) s.curve.targetLow = h.target.low;
        if (h?.outside?.high !== undefined) s.curve.outsideHigh = h.outside.high;
        if (h?.outside?.low !== undefined) s.curve.outsideLow = h.outside.low;
      } catch {
        return false;
      }
      return true;
    }
    case 'SetDHWTemp':
      s.dhwTarget = Math.max(40, Math.min(75, v));
      return true;
    case 'SetQuietMode':
      s.quiet = Math.max(0, Math.min(3, v));
      return true;
    case 'SetForceDHW':
      s.forceDhw = v === 1 && [3, 4, 5, 6].includes(s.mode);
      return true;
    case 'SetForceSterilization':
      s.sterilization = v === 1;
      return true;
    case 'SetMaxPumpDuty':
      s.maxDuty = Math.max(64, Math.min(254, v));
      return true;
    case 'SetForceDefrost':
      s.defrosting = true;
      s.defrostUntil = s.t + 4 * 60_000;
      return true;
    case 'SetZones':
      s.zones = v;
      return true;
    case 'SetReset':
      s.error = 'No error';
      return true;
    default:
      return false;
  }
}
