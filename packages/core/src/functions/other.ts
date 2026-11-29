import { isCoolingMode, modeIncludesDhw } from '../model.js';
import { PRIORITY, type TickContext } from '../types.js';
import { dewPoint, isNum, localParts, round1 } from '../util.js';
import { effectiveRoomSetpoint } from './heat.js';
import { startDhwRun } from './dhw.js';

/* ------------------------------------------------------- RTC automation */

/**
 * Switches heating off (power off, or DHW only when the mode includes DHW)
 * when the room is clearly too warm, and back on when it has cooled down.
 */
export function runRtcAutomation(ctx: TickContext): void {
  const { cfg, hp, mem, inputs, now, ev } = ctx;
  const a = cfg.rtcAutomation;
  const st = mem.rtcAutomation;
  const room = inputs.roomTemp[a.zone];
  const sp = effectiveRoomSetpoint(cfg, a.zone);
  const available = ctx.caps.has('power.write') && ctx.caps.has('operatingMode.write');

  const finish = (state: string) => {
    ctx.status.functions.rtcAutomation = {
      enabled: a.enabled,
      available,
      active: st.off,
      state,
      detail: { zone: a.zone, room: room.value ?? null, setpoint: sp, offAboveDt: a.offAboveDt, onBelowDt: a.onBelowDt },
    };
  };

  if (!a.enabled || !available) {
    st.off = false;
    return finish(a.enabled ? 'unavailable' : 'disabled');
  }
  if (a.onBelowDt >= a.offAboveDt) {
    st.off = false;
    return finish('invalid_thresholds');
  }
  // Never interfere with DHW runs, solar runs or cooling.
  if (mem.dhwRun || mem.solar.active || isCoolingMode(hp)) {
    if (st.off) return claimOff(ctx, 'paused');
    return finish('paused');
  }
  if (room.stale || !isNum(room.value)) {
    if (st.off) return claimOff(ctx, 'no_room_temp');
    return finish('no_room_temp');
  }
  const dt = round1(room.value - sp);
  if (!st.off && dt >= a.offAboveDt && hp.power !== false) {
    st.off = true;
    st.since = now;
    ev.info('rtcAutomation', 'rtcAutomation.off', `Room ${a.zone} is ${dt} K above setpoint: heating paused`, { zone: a.zone, dt });
  } else if (st.off && dt <= a.onBelowDt) {
    st.off = false;
    st.since = now;
    ev.info('rtcAutomation', 'rtcAutomation.on', `Room ${a.zone} is back at ${dt} K: heating resumed`, { zone: a.zone, dt });
  }
  if (st.off) return claimOff(ctx, 'heating_paused');
  return finish('watching');

  function claimOff(c: TickContext, state: string) {
    const mode = a.offAction === 'auto' ? (modeIncludesDhw(hp.operatingMode) || mem.leases.operatingMode?.restoreValue !== undefined ? 'dhwOnly' : 'power') : a.offAction;
    if (mode === 'dhwOnly') c.claims.push({ channel: 'operatingMode', value: 'dhw', priority: PRIORITY.rtcAutomation, restore: true, owner: 'rtcAutomation' });
    else c.claims.push({ channel: 'power', value: false, priority: PRIORITY.rtcAutomation, restore: true, owner: 'rtcAutomation' });
    finish(state);
  }
}

/* ----------------------------------------------------------- Pump speed */

/** Different maximum pump duty for idle, room heating and DHW. */
export function runPumpSpeed(ctx: TickContext): void {
  const { cfg, hp } = ctx;
  const p = cfg.pumpSpeed;
  const available = ctx.caps.has('pumpDuty.write') && ctx.caps.has('compressor.read');
  if (!p.enabled || !available) {
    ctx.status.functions.pumpSpeed = { enabled: p.enabled, available, active: false, state: p.enabled ? 'unavailable' : 'disabled' };
    return;
  }
  if (hp.power === false || hp.defrosting) {
    ctx.status.functions.pumpSpeed = { enabled: true, available, active: false, state: hp.defrosting ? 'defrost' : 'power_off' };
    return;
  }
  let mode: 'standby' | 'heat' | 'dhw';
  if (hp.valve === 'dhw' || hp.sterilization) mode = 'dhw';
  else if ((hp.compressorHz ?? 0) > 0) mode = 'heat';
  else mode = 'standby';
  const pct = mode === 'dhw' ? p.dhwPercent : mode === 'heat' ? p.heatPercent : p.idlePercent;
  ctx.claims.push({ channel: 'pumpMaxDutyPercent', value: pct, priority: PRIORITY.pumpSpeed, restore: false, owner: 'pumpSpeed' });
  ctx.status.functions.pumpSpeed = { enabled: true, available, active: true, state: mode, detail: { percent: pct } };
}

/* ------------------------------------------------------------------ Cool */

/** Cooling with a setpoint that stays above the dew point to prevent condensation. */
export function runCool(ctx: TickContext, desiredCool: Partial<Record<'z1' | 'z2', number>>): void {
  const { cfg, hp, inputs } = ctx;
  const c = cfg.cool;
  const available = ctx.caps.has('coolRequest.write');
  const status = (state: string, active: boolean, detail?: Record<string, number | string | boolean | null>) => {
    ctx.status.functions.cool = { enabled: c.enabled, available, active, state, ...(detail ? { detail } : {}) };
  };
  if (!c.enabled || !available) return status(c.enabled ? 'unavailable' : 'disabled', false);
  if (hp.coolControl === 'curve') return status('curve_mode', false);

  const t = inputs.coolRoomTemp;
  const rh = inputs.roomHumidity;
  let dew: number | undefined;
  if (!t.stale && !rh.stale && isNum(t.value) && isNum(rh.value)) dew = round1(dewPoint(t.value, rh.value));
  const lowerLimit = dew !== undefined ? round1(dew + c.dewPointMargin) : undefined;
  let sp = Math.ceil(c.setpoint);
  if (!c.overrideSafety) {
    if (lowerLimit !== undefined && sp < lowerLimit) sp = Math.ceil(lowerLimit);
    if (sp < c.minSetpoint) sp = Math.ceil(c.minSetpoint);
  }
  if (sp > 20) sp = 20;
  const detail = { dewPoint: dew ?? null, lowerLimit: lowerLimit ?? null, setpoint: sp, requested: c.setpoint };
  if (hp.power === false || !isCoolingMode(hp)) return status('not_cooling', false, detail);
  desiredCool[c.zone] = sp;
  status(dew === undefined ? 'no_dew_point' : 'ok', true, detail);
}

/* ------------------------------------------------------------- Solar²DHW */

/**
 * Uses surplus solar power to heat the DHW tank: when export exceeds a
 * threshold (or enough energy was exported today), raise the DHW target
 * and start a DHW run. Once a day by default.
 */
export function runSolar2Dhw(ctx: TickContext): void {
  const { cfg, hp, mem, inputs, now, ev } = ctx;
  const s = cfg.solar2dhw;
  const m = mem.solar;
  const available = ctx.caps.has('dhwTarget.write') && ctx.caps.has('operatingMode.write') && hp.dhwInstalled !== false;
  const day = localParts(now, cfg.ui.timezone).date;
  if (m.day !== day) {
    m.day = day;
    m.runsToday = 0;
  }
  const grid = inputs.gridPowerKw;
  const exportKw = !grid.stale && isNum(grid.value) ? -grid.value : undefined;
  const detail = {
    method: s.method,
    exportKw: exportKw ?? null,
    exportTodayKwh: round1(inputs.gridToday.exportKwh),
    netTodayKwh: round1(inputs.gridToday.exportKwh - inputs.gridToday.importKwh),
    runsToday: m.runsToday,
  };
  const status = (state: string) => {
    ctx.status.functions.solar2dhw = { enabled: s.enabled, available, active: m.active, state, detail };
  };

  if (!s.enabled || !available) {
    if (m.active) stop('disabled');
    return status(s.enabled ? 'unavailable' : 'disabled');
  }

  if (m.active) {
    ctx.claims.push({ channel: 'dhwTarget', value: s.dhwTarget, priority: PRIORITY.solar, restore: true, owner: 'solar2dhw' });
    if (!s.useForceDhw) ctx.claims.push({ channel: 'operatingMode', value: 'dhw', priority: PRIORITY.solar, restore: true, owner: 'solar2dhw' });
    if (s.powerOnIfOff) ctx.claims.push({ channel: 'power', value: true, priority: PRIORITY.solar, restore: true, owner: 'solar2dhw' });

    if (isNum(hp.dhwTemp) && hp.dhwTemp >= s.dhwTarget) {
      m.completeSince = m.completeSince ?? now;
      if (now - m.completeSince >= s.completionDelayMin * 60_000) stop('completed');
      return status('completing');
    }
    if (s.method === 'power' && s.stopOnImport && exportKw !== undefined && exportKw < -0.2) {
      m.importSince = m.importSince ?? now;
      if (now - m.importSince >= s.sustainSec * 1000) stop('importing');
    } else m.importSince = undefined;
    if (m.active && m.startedAt !== undefined && now - m.startedAt > s.maxDurationMin * 60_000) stop('max_duration');
    return status(m.active ? 'running' : 'stopped');
  }

  if (m.runsToday >= s.maxRunsPerDay) return status('done_today');
  if (mem.dhwRun) return status('dhw_run_active');
  if (hp.power === false && !s.powerOnIfOff) return status('power_off');
  if (isNum(hp.dhwTemp) && hp.dhwTemp >= s.dhwTarget - 2) return status('tank_warm');

  let condition = false;
  if (s.method === 'power') {
    if (exportKw === undefined) return status('no_grid_power');
    if (exportKw >= s.thresholdKw) {
      m.conditionSince = m.conditionSince ?? now;
      condition = now - m.conditionSince >= s.sustainSec * 1000;
    } else m.conditionSince = undefined;
  } else if (s.method === 'exportToday') {
    condition = inputs.gridToday.exportKwh >= s.thresholdKwh;
  } else {
    condition = inputs.gridToday.exportKwh - inputs.gridToday.importKwh >= s.thresholdKwh;
  }
  if (!condition) return status('waiting');

  m.active = true;
  m.startedAt = now;
  m.runsToday += 1;
  m.completeSince = undefined;
  m.importSince = undefined;
  m.conditionSince = undefined;
  ev.info('solar2dhw', 'solar2dhw.start', `Solar²DHW: surplus detected, heating DHW to ${s.dhwTarget} °C`, { target: s.dhwTarget });
  ctx.claims.push({ channel: 'dhwTarget', value: s.dhwTarget, priority: PRIORITY.solar, restore: true, owner: 'solar2dhw' });
  if (s.powerOnIfOff) ctx.claims.push({ channel: 'power', value: true, priority: PRIORITY.solar, restore: true, owner: 'solar2dhw' });
  if (s.useForceDhw) startDhwRun(ctx, 'force', 'solar2dhw', s.powerOnIfOff);
  else ctx.claims.push({ channel: 'operatingMode', value: 'dhw', priority: PRIORITY.solar, restore: true, owner: 'solar2dhw' });
  status('running');

  function stop(reason: string) {
    m.active = false;
    m.completeSince = undefined;
    m.importSince = undefined;
    ev.info('solar2dhw', `solar2dhw.stop.${reason}`, `Solar²DHW stopped: ${reason}`, { reason });
    if (mem.dhwRun?.owner === 'solar2dhw' && mem.dhwRun.phase !== 'finishing') {
      mem.dhwRun.phase = 'finishing';
      mem.dhwRun.phaseSince = now;
      mem.dhwRun.restoreAt = now + 10_000;
      mem.dhwRun.manualStop = reason !== 'completed';
    }
  }
}
