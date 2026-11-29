import type { Config } from '../config.js';
import { isHeatingMode, zoneActive, ZONES, type ZoneId } from '../model.js';
import type { TickContext, ZoneComputation } from '../types.js';
import { clamp, curveIsValid, interpolateCurve, isNum, round1 } from '../util.js';

/* ------------------------------------------------------------------ CCC */

export interface CccResult {
  value?: number;
  state: 'ok' | 'disabled' | 'invalid_curve' | 'no_outside_temp';
}

/** Custom Compensation Curve: water target from outside temperature. */
export function computeCcc(cfg: Config['ccc']['z1'], outside: number | undefined): CccResult {
  if (!curveIsValid(cfg.points)) return { state: 'invalid_curve' };
  if (!isNum(outside) || outside < -50) return { state: 'no_outside_temp' };
  const v = interpolateCurve(cfg.points, outside);
  return v === undefined ? { state: 'invalid_curve' } : { value: round1(v), state: cfg.enabled ? 'ok' : 'disabled' };
}

/* ------------------------------------------------------------------ RTC */

/** Room temperature margin (K) before RTC moves to another band. */
export const RTC_HYST = 0.1;

/**
 * Room Temperature Correction: shifts the water target depending on how far
 * the room is from its setpoint. dt = room - setpoint (positive = too warm).
 */
export function rtcCorrection(cfg: Config['rtc']['z1'], dt: number): number {
  let corr = 0;
  const hot = [...cfg.hot].filter((b) => b.dt > 0).sort((a, b) => a.dt - b.dt);
  for (const b of hot) if (dt >= b.dt) corr = b.correction;
  if (corr !== 0) return corr;

  const cold = [...cfg.cold].filter((b) => b.dt < 0).sort((a, b) => b.dt - a.dt);
  for (const b of cold) if (dt <= b.dt) corr = b.correction;

  const ex = cfg.extreme;
  const lastCold = cold[cold.length - 1];
  if (dt <= ex.dt) return ex.correction;
  if (ex.interpolate && lastCold && ex.dt < lastCold.dt && dt < lastCold.dt) {
    const f = (lastCold.dt - dt) / (lastCold.dt - ex.dt);
    return round1(lastCold.correction + f * (ex.correction - lastCold.correction));
  }
  return corr;
}

export function effectiveRoomSetpoint(cfg: Config, zone: ZoneId): number {
  const nr = cfg.nightReduction;
  const off = nr.enabled && nr.active ? nr.roomOffset : 0;
  return cfg.rtc[zone].roomSetpoint + off;
}

/* ------------------------------------------------------ heat pipeline */

/**
 * Step 1: everything except SoftStart. Stores the start value SoftStart
 * needs (water °C before SoftStart) and fills zone status.
 */
export function prepareHeat(ctx: TickContext): Record<ZoneId, { startWater?: number }> {
  const { cfg, hp, inputs, mem, status } = ctx;
  const out: Record<ZoneId, { startWater?: number }> = { z1: {}, z2: {} };
  const method = hp.heatControl;
  const nr = cfg.nightReduction.enabled && cfg.nightReduction.active ? cfg.nightReduction.waterCorrection : 0;

  status.functions.nightReduction = {
    enabled: cfg.nightReduction.enabled,
    available: true,
    active: cfg.nightReduction.enabled && cfg.nightReduction.active,
    state: cfg.nightReduction.enabled ? (cfg.nightReduction.active ? 'active' : 'inactive') : 'disabled',
    detail: { waterCorrection: cfg.nightReduction.waterCorrection, roomOffset: cfg.nightReduction.roomOffset },
  };

  for (const z of ZONES) {
    const zc: ZoneComputation = { controlled: false, rtc: 0, nightReduction: 0, softStart: 0 };
    status.zones[z] = zc;
    const zoneOn = zoneActive(hp.activeZones, z);

    // CCC
    const ccc = computeCcc(cfg.ccc[z], inputs.outsideTemp.value);
    zc.ccc = ccc.value;
    status.functions[`ccc.${z}`] = {
      enabled: cfg.ccc[z].enabled,
      available: zoneOn,
      active: cfg.ccc[z].enabled && ccc.state === 'ok' && cfg.zones[z].control,
      state: ccc.state === 'ok' && !cfg.zones[z].control ? 'zone_not_controlled' : ccc.state,
      detail: { value: ccc.value ?? null, outside: inputs.outsideTemp.value ?? null },
    };

    // RTC
    const rtcCfg = cfg.rtc[z];
    const room = inputs.roomTemp[z];
    let rtc = 0;
    let rtcState = 'disabled';
    if (rtcCfg.enabled) {
      if (room.stale || !isNum(room.value)) {
        rtcState = 'no_room_temp';
        rtc = mem.rtc[z].correction; // keep last known correction rather than jumping to 0
      } else {
        const sp = effectiveRoomSetpoint(cfg, z);
        const dt = room.value - sp;
        rtc = rtcCorrection(rtcCfg, round1(dt));
        // Hysteresis: a room temperature hovering on a band boundary keeps the current band.
        const prev = mem.rtc[z].correction;
        if (rtc !== prev && (rtcCorrection(rtcCfg, round1(dt + RTC_HYST)) === prev || rtcCorrection(rtcCfg, round1(dt - RTC_HYST)) === prev)) rtc = prev;
        rtcState = 'ok';
        if (rtc !== mem.rtc[z].correction) {
          ctx.ev.info(`rtc.${z}`, 'rtc.correction', `RTC ${z}: correction ${mem.rtc[z].correction} → ${rtc} K (room ${round1(room.value)} °C, setpoint ${sp} °C)`, {
            zone: z,
            from: mem.rtc[z].correction,
            to: rtc,
            room: round1(room.value),
            setpoint: sp,
          });
        }
      }
    } else {
      mem.rtc[z].correction = 0;
    }
    if (rtcCfg.enabled) mem.rtc[z].correction = rtc;
    status.functions[`rtc.${z}`] = {
      enabled: rtcCfg.enabled,
      available: zoneOn,
      active: rtcCfg.enabled && rtc !== 0 && cfg.zones[z].control,
      state: rtcState,
      detail: { correction: rtc, room: room.value ?? null, setpoint: effectiveRoomSetpoint(cfg, z) },
    };

    zc.rtc = rtcCfg.enabled ? rtc : 0;
    zc.nightReduction = nr;
    zc.controlled = cfg.zones[z].control && zoneOn && !!method;
    if (!method) continue;
    zc.method = method;

    if (method === 'direct') {
      const base = cfg.ccc[z].enabled && isNum(ccc.value) && ccc.state === 'ok' ? ccc.value : cfg.zones[z].manualSetpoint;
      zc.base = base;
      out[z].startWater = base + zc.rtc + nr;
    } else {
      // Curve mode: the unit computes the water target; we send a shift.
      zc.base = cfg.zones[z].manualShift;
      const curveWater = isNum(ccc.value) ? ccc.value : undefined;
      const unitTarget = hp.zones[z].waterTarget;
      const curNoShift = isNum(unitTarget) && isNum(hp.zones[z].heatRequest) ? unitTarget - hp.zones[z].heatRequest : curveWater;
      if (isNum(curNoShift)) out[z].startWater = curNoShift + zc.base + zc.rtc + nr;
    }
  }
  return out;
}

/**
 * Step 2: apply the SoftStart correction, clamp, round and suppress
 * flapping. Writes the desired heat targets.
 */
export function finalizeHeat(ctx: TickContext, softStartCorrection: number, desiredHeat: TickContextDesiredHeat): void {
  const { cfg, hp, mem, status, now } = ctx;
  const ctl = cfg.control;
  const heating = hp.power !== false && isHeatingMode(hp);

  for (const z of ZONES) {
    const zc = status.zones[z];
    zc.softStart = softStartCorrection;
    if (!zc.controlled || !zc.method || zc.base === undefined) continue;
    const zm = mem.heat[z];
    if (zm.method && zm.method !== zc.method) {
      zm.sent = undefined;
      zm.lastDir = undefined;
    }
    zm.method = zc.method;

    let final: number;
    let lo: number;
    let hi: number;
    if (zc.method === 'direct') {
      final = zc.base + zc.rtc + zc.nightReduction + softStartCorrection;
      lo = Math.max(20, ctl.heatSetpointMin);
      hi = ctl.heatSetpointMax;
    } else {
      final = zc.base + zc.rtc + zc.nightReduction + softStartCorrection;
      lo = -5;
      hi = 5;
    }
    final = round1(clamp(final, lo, hi));
    zc.final = final;

    const current = zc.method === 'direct' ? hp.zones[z].waterTarget ?? hp.zones[z].heatRequest : hp.zones[z].heatRequest;
    const prevSent = zm.sent ?? (isNum(current) ? current : undefined);
    let target = Math.round(final);

    if (!heating) {
      zc.held = 'not_heating';
      zc.target = prevSent;
      if (prevSent !== undefined) desiredHeat[z] = { kind: zc.method === 'direct' ? 'direct' : 'shift', value: prevSent };
      continue;
    }
    if (hp.defrosting && ctl.holdDuringDefrost && prevSent !== undefined) {
      zc.held = 'defrost';
      target = prevSent;
    } else if (prevSent !== undefined && target !== prevSent) {
      const dir: 1 | -1 = target > prevSent ? 1 : -1;
      // Deadband: the unrounded value must clearly pass the half-degree boundary.
      const passes = Math.abs(final - prevSent) >= 0.5 + ctl.deadband;
      // SoftStart decreases are never delayed: they are the point of the function.
      const softStartDown = dir === -1 && softStartCorrection < 0;
      const reversal = zm.lastDir !== undefined && dir !== zm.lastDir && zm.sentAt !== undefined && now - zm.sentAt < ctl.reversalHoldSec * 1000;
      const bigJump = Math.abs(target - prevSent) >= 3;
      if (!passes && !softStartDown && !bigJump) {
        zc.held = 'deadband';
        target = prevSent;
      } else if (reversal && !bigJump && !softStartDown) {
        zc.held = 'reversal_hold';
        target = prevSent;
      }
    }

    if (target !== zm.sent) {
      if (zm.sent !== undefined) zm.lastDir = target > zm.sent ? 1 : -1;
      if (zm.sent !== undefined || !isNum(current) || current !== target) {
        ctx.ev.info(`heat.${z}`, 'heat.target', `Zone ${z}: ${zc.method === 'direct' ? 'setpoint' : 'shift'} ${prevSent ?? '?'} → ${target}`, {
          zone: z,
          method: zc.method,
          from: prevSent ?? null,
          to: target,
          final,
        });
      }
      zm.sent = target;
      zm.sentAt = now;
    }
    zc.target = target;
    desiredHeat[z] = { kind: zc.method === 'direct' ? 'direct' : 'shift', value: target };
  }
}

export type TickContextDesiredHeat = Partial<Record<ZoneId, { kind: 'direct' | 'shift'; value: number }>>;
