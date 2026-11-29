import { configSchema, mergeConfig, defaultConfig } from '@openclima/core';
import { describe, expect, it } from 'vitest';
import { importHeishaMoNR } from '../src/importer.js';
import { parsePayload } from '../src/sensors.js';

const sample = {
  TOP76_Heating_Mode: 1,
  F_CCC: {
    z1: { state: 1, ot1: 15, ot2: 5, ot3: -10, wt1: 25, wt2: 29, wt3: 36, SP_DIRECT_virt: 28, setpoint: 27.1 },
  },
  F_RTC: {
    z1: {
      state: 1,
      setpoint: 21,
      t1_limit: 1.5,
      t2_limit: 1,
      t3_limit: 0.3,
      t4_limit: -0.2,
      t5_limit: -0.5,
      t6_limit: -1,
      t7_limit: -2,
      t1_correction: -3,
      t2_correction: -2,
      t3_correction: -1,
      t4_correction: 1,
      t5_correction: 2,
      t6_correction: 3,
      t7_correction_value: 8,
      incremental_setpoints_state: 1,
    },
    automation_power_state: 1,
    automation_OM_state: 0,
    automation_on_limit: 1.2,
    automation_off_limit: 0.2,
    automation_target_zone: 'zone1',
  },
  F_SS: {
    state: 1,
    total_duration: 2400,
    phase_1_duration: 900,
    phase_1_delay_time: 60,
    phase_1_max_dT: 2,
    phase_2_delay_time: 180,
    phase_3_delay_time: 300,
    upperlimit_correction: 2,
    lowerlimit_correction: -5,
    reset_after_defrost: 0,
    QM_state: 1,
    QM_active_level: 3,
    QM_default_level: 0,
    QM_duration: 7,
  },
  F_ReducePumpSpeed: { state: 1, LowSpeed: 64, HEATSpeed: 254, DHWSpeed: 159 },
  F_SOLAR: { state: 0, detection_method: 'kW', threshold: -1.8, dhw_sp_high: 60, power_override: 0, use_force_dhw: 1, fallback: 1, delay_after_completion: 10 },
  NightReductionWaterTemp: { state: 0, correction: -2 },
  DHW_automation_state: 1,
  DHW_threshold_lower: 38,
  DHW_threshold_upper: 70,
  HEAT_SP_lower_limit: 22,
  HEAT_SP_upper_limit: 45,
  Schedule_1_state: 1,
};

describe('HeishaMoNR import', () => {
  it('maps settings into a valid OpenClima config', () => {
    const r = importHeishaMoNR(sample);
    const cfg = mergeConfig(defaultConfig(), r.patch);
    expect(configSchema.safeParse(cfg).success).toBe(true);
    expect(cfg.ccc.z1.points).toEqual([
      { outside: 15, water: 25 },
      { outside: 5, water: 29 },
      { outside: -10, water: 36 },
    ]);
    expect(cfg.zones.z1).toMatchObject({ control: true, manualSetpoint: 28 });
    expect(cfg.rtc.z1.hot).toEqual([
      { dt: 0.3, correction: -1 },
      { dt: 1, correction: -2 },
      { dt: 1.5, correction: -3 },
    ]);
    expect(cfg.rtc.z1.extreme).toEqual({ dt: -2, correction: 8, interpolate: true });
    expect(cfg.rtcAutomation).toMatchObject({ enabled: true, offAction: 'power', offAboveDt: 1.2, onBelowDt: 0.2 });
    expect(cfg.softStart).toMatchObject({ enabled: true, totalDurationSec: 2400, startupDurationSec: 900, restartAfterDefrost: false });
    expect(cfg.softStart.quiet).toMatchObject({ enabled: true, activeLevel: 3, durationMin: 7 });
    expect(cfg.pumpSpeed).toMatchObject({ idlePercent: 0, heatPercent: 100, dhwPercent: 50 });
    expect(cfg.solar2dhw).toMatchObject({ method: 'power', thresholdKw: 1.8, dhwTarget: 60 });
    expect(cfg.autoDhw).toMatchObject({ enabled: true, lowerThreshold: 38 });
    expect(cfg.control).toMatchObject({ mode: 'shadow', heatSetpointMin: 22, heatSetpointMax: 45 });
    expect(r.skipped.some((s) => s.startsWith('Schedules'))).toBe(true);
  });

  it('reports nothing for an unrelated file', () => {
    expect(importHeishaMoNR({ foo: 1 }).imported).toEqual([]);
  });
});

describe('sensor payloads', () => {
  it('parses plain numbers and JSON', () => {
    expect(parsePayload('21.5')).toBe(21.5);
    expect(parsePayload('{"temperature": 20.1, "humidity": 50}')).toBe(20.1);
    expect(parsePayload('{"power": -1200}')).toBe(-1200);
    expect(parsePayload('{"data":[{"value":3}]}', 'data.0.value')).toBe(3);
    expect(parsePayload('unavailable')).toBeUndefined();
  });
});
