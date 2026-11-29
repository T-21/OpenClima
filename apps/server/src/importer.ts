/**
 * Import settings from a HeishaMoNR (Node-RED) persistent context file
 * (context/global/global.json). Only settings are imported; sensor wiring
 * and schedules are Node-RED specific and must be set up again.
 */

type J = Record<string, any>;
const n = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : undefined);
const on = (v: unknown) => v === 1 || v === true || v === '1';

export interface ImportResult {
  patch: J;
  imported: string[];
  skipped: string[];
}

export function importHeishaMoNR(globalJson: unknown): ImportResult {
  const g = (typeof globalJson === 'object' && globalJson !== null ? globalJson : {}) as J;
  // Some exports wrap the store: { file: {...} } or { global: {...} }
  const src: J = g.F_CCC || g.F_RTC || g.F_SS ? g : (g.file ?? g.global ?? g);
  const patch: J = {};
  const imported: string[] = [];
  const skipped: string[] = [];
  const set = (path: string[], value: unknown) => {
    if (value === undefined) return;
    let o = patch;
    for (const p of path.slice(0, -1)) o = o[p] ??= {};
    o[path[path.length - 1]!] = value;
  };
  const curveMode = n(src.TOP76_Heating_Mode) === 0;

  for (const z of ['z1', 'z2'] as const) {
    const c = src.F_CCC?.[z];
    if (c) {
      const pts = [
        [n(c.ot1), n(c.wt1)],
        [n(c.ot2), n(c.wt2)],
        [n(c.ot3), n(c.wt3)],
      ].filter(([o, w]) => o !== undefined && w !== undefined) as [number, number][];
      if (pts.length >= 2) set(['ccc', z, 'points'], pts.map(([outside, water]) => ({ outside, water })));
      set(['ccc', z, 'enabled'], on(c.state));
      const sp = n(c.SP_DIRECT_virt);
      if (sp !== undefined) set(['zones', z, curveMode ? 'manualShift' : 'manualSetpoint'], sp);
      set(['zones', z, 'control'], true);
      imported.push(`CCC ${z}`);
    }
    const r = src.F_RTC?.[z];
    if (r) {
      set(['rtc', z, 'enabled'], on(r.state));
      set(['rtc', z, 'roomSetpoint'], n(r.setpoint));
      const band = (i: number) => ({ dt: n(r[`t${i}_limit`]), correction: n(r[`t${i}_correction`]) });
      const hot = [band(3), band(2), band(1)].filter((b) => b.dt !== undefined && b.correction !== undefined && b.dt > 0);
      const cold = [band(4), band(5), band(6)].filter((b) => b.dt !== undefined && b.correction !== undefined && b.dt < 0);
      if (hot.length) set(['rtc', z, 'hot'], hot);
      if (cold.length) set(['rtc', z, 'cold'], cold);
      const t7 = n(r.t7_limit);
      const c7 = n(r.t7_correction_value);
      if (t7 !== undefined && c7 !== undefined) set(['rtc', z, 'extreme'], { dt: t7, correction: c7, interpolate: on(r.incremental_setpoints_state) });
      imported.push(`RTC ${z}`);
    }
  }

  const ra = src.F_RTC;
  if (ra && (ra.automation_power_state !== undefined || ra.automation_OM_state !== undefined)) {
    const p = on(ra.automation_power_state);
    const o = on(ra.automation_OM_state);
    set(['rtcAutomation', 'enabled'], p || o);
    set(['rtcAutomation', 'offAction'], p && o ? 'auto' : o ? 'dhwOnly' : 'power');
    const a = n(ra.automation_on_limit);
    const b = n(ra.automation_off_limit);
    if (a !== undefined && b !== undefined) {
      set(['rtcAutomation', 'offAboveDt'], Math.max(a, b));
      set(['rtcAutomation', 'onBelowDt'], Math.min(a, b));
    }
    if (ra.automation_target_zone === 'zone2') set(['rtcAutomation', 'zone'], 'z2');
    imported.push('RTC automation');
  }

  const ss = src.F_SS;
  if (ss) {
    set(['softStart', 'enabled'], on(ss.state));
    set(['softStart', 'totalDurationSec'], n(ss.total_duration));
    set(['softStart', 'startupDurationSec'], n(ss.phase_1_duration));
    set(['softStart', 'startupStepDelaySec'], n(ss.phase_1_delay_time));
    set(['softStart', 'startupMaxDt'], n(ss.phase_1_max_dT));
    set(['softStart', 'stableStepDelaySec'], n(ss.phase_2_delay_time));
    set(['softStart', 'endingStepDelaySec'], n(ss.phase_3_delay_time));
    set(['softStart', 'upperLimit'], n(ss.upperlimit_correction));
    set(['softStart', 'lowerLimit'], n(ss.lowerlimit_correction));
    if (ss.reset_after_defrost !== undefined) set(['softStart', 'restartAfterDefrost'], on(ss.reset_after_defrost));
    if (ss.QM_state !== undefined) {
      set(['softStart', 'quiet', 'enabled'], on(ss.QM_state));
      set(['softStart', 'quiet', 'activeLevel'], n(ss.QM_active_level));
      set(['softStart', 'quiet', 'defaultLevel'], n(ss.QM_default_level));
      set(['softStart', 'quiet', 'durationMin'], n(ss.QM_duration));
    }
    imported.push('SoftStart');
  }

  const nr = src.NightReductionWaterTemp;
  if (nr) {
    set(['nightReduction', 'enabled'], true);
    set(['nightReduction', 'active'], on(nr.state));
    set(['nightReduction', 'waterCorrection'], n(nr.correction));
    imported.push('Night reduction');
  }

  const ps = src.F_ReducePumpSpeed;
  if (ps) {
    const pct = (raw: unknown) => {
      const v = n(raw);
      return v === undefined ? undefined : Math.round(((v - 64) / 190) * 100);
    };
    set(['pumpSpeed', 'enabled'], on(ps.state));
    set(['pumpSpeed', 'idlePercent'], pct(ps.LowSpeed));
    set(['pumpSpeed', 'heatPercent'], pct(ps.HEATSpeed));
    set(['pumpSpeed', 'dhwPercent'], pct(ps.DHWSpeed));
    imported.push('Pump speed');
  }

  const so = src.F_SOLAR;
  if (so) {
    const method = so.detection_method === 'kWh_prod' ? 'exportToday' : so.detection_method === 'kWh_result' ? 'netToday' : 'power';
    set(['solar2dhw', 'enabled'], on(so.state));
    set(['solar2dhw', 'method'], method);
    const th = n(so.threshold);
    if (th !== undefined) set(['solar2dhw', method === 'power' ? 'thresholdKw' : 'thresholdKwh'], Math.abs(th));
    set(['solar2dhw', 'dhwTarget'], n(so.dhw_sp_high));
    if (so.power_override !== undefined) set(['solar2dhw', 'powerOnIfOff'], on(so.power_override));
    if (so.use_force_dhw !== undefined) set(['solar2dhw', 'useForceDhw'], on(so.use_force_dhw));
    if (so.fallback !== undefined) set(['solar2dhw', 'stopOnImport'], on(so.fallback));
    set(['solar2dhw', 'completionDelayMin'], n(so.delay_after_completion));
    imported.push('Solar²DHW');
    skipped.push('P1 meter connection (set it up under Sensors)');
  }

  const co = src.F_COOL;
  if (co) {
    set(['cool', 'setpoint'], n(co.setpoint_requested));
    set(['cool', 'dewPointMargin'], n(co.safety_margin));
    set(['cool', 'minSetpoint'], n(co.manual_setpoint_lower_limit));
    if (co.override_safety !== undefined) set(['cool', 'overrideSafety'], co.override_safety === true);
    imported.push('Cool');
  }

  if (src.DHW_automation_state !== undefined) {
    set(['autoDhw', 'enabled'], on(src.DHW_automation_state));
    set(['autoDhw', 'lowerThreshold'], n(src.DHW_threshold_lower));
    imported.push('Auto DHW');
  }
  set(['dhw', 'upperThreshold'], n(src.DHW_threshold_upper));
  const lo = n(src.HEAT_SP_lower_limit);
  const hi = n(src.HEAT_SP_upper_limit);
  if (lo !== undefined) set(['control', 'heatSetpointMin'], Math.max(20, lo));
  if (hi !== undefined) set(['control', 'heatSetpointMax'], Math.min(75, hi));
  if (lo !== undefined || hi !== undefined) imported.push('Heat setpoint limits');

  if (Object.keys(src).some((k) => /^Schedule_\d+_/.test(k))) skipped.push('Schedules (create them again under Schedules)');
  skipped.push('Sensor wiring from Node-RED link nodes (choose sources under Sensors)');

  // Start safely: shadow mode, so the user can compare before OpenClima takes over.
  set(['control', 'mode'], 'shadow');
  return { patch, imported, skipped };
}
