import { isHeatingMode, ZONES, zoneActive } from '../model.js';
import { PRIORITY, type SoftStartPhase, type TickContext } from '../types.js';
import { isNum, round1, stickyCeil } from '../util.js';

/**
 * SoftStart
 *
 * After a compressor start, a Panasonic runs at high frequency until the
 * return water nears the target. SoftStart lowers the water setpoint to just
 * above the actual outlet temperature, so the unit's own controller sees
 * "almost there" and modulates down quickly. Then the restriction is lifted
 * step by step. Result: the compressor runs low and long.
 *
 * Phases after a compressor start:
 *  - startup:    setpoint = outlet + startupMaxDt, at least base - 5, at most base + 7
 *  - evaluating: 10 s, setpoint = outlet - 1
 *  - stable:     setpoint = outlet - 1, limited to base + [lowerLimit, upperLimit].
 *                If the compressor is still above the relaxed frequency, startup is repeated.
 *  - ending:     the correction moves 1 K toward 0 every endingStepDelaySec
 *  - done:       no correction until the compressor stops
 * Decreases are applied at once, increases wait for the phase's step delay.
 */
export function runSoftStart(ctx: TickContext, startWater: { z1?: number; z2?: number }): number {
  const { cfg, hp, mem, now, ev } = ctx;
  const ss = cfg.softStart;
  const m = mem.softStart;
  const hz = hp.compressorHz ?? 0;
  const compressorOn = hz > 0;

  // Start value: the highest of the active controlled zones.
  let base: number | undefined;
  for (const z of ZONES) {
    if (!zoneActive(hp.activeZones, z)) continue;
    const v = startWater[z];
    if (isNum(v)) base = base === undefined ? v : Math.max(base, v);
  }

  const available = ctx.caps.has('compressor.read') && ctx.caps.has('outletTemp.read') && ctx.caps.has('heatRequest.write');
  const anyControlled = ZONES.some((z) => cfg.zones[z].control && zoneActive(hp.activeZones, z));
  const setStatus = (state: string, active: boolean) => {
    ctx.status.functions.softStart = {
      enabled: ss.enabled,
      available: available && anyControlled,
      active,
      state,
      detail: {
        phase: m.phase,
        correction: m.correction,
        compressorHz: hz,
        restarts: m.restarts,
        sinceStart: m.cycleStartedAt ? Math.round((now - m.cycleStartedAt) / 1000) : null,
      },
    };
  };

  const setPhase = (p: SoftStartPhase) => {
    if (m.phase !== p) {
      m.phase = p;
      m.phaseSince = now;
      if (ss.enabled && p !== 'idle') ev.info('softStart', `softStart.phase.${p}`, `SoftStart: phase ${p}`, { phase: p, correction: m.correction });
    }
  };
  const reset = () => {
    m.correction = 0;
    m.cycleStartedAt = undefined;
    m.lastIncreaseAt = undefined;
    m.lastStepAt = undefined;
    m.lastOutletCeil = undefined;
    m.restarts = 0;
    setPhase('idle');
  };

  if (!ss.enabled || !available || !anyControlled) {
    if (m.phase !== 'idle' || m.correction !== 0) reset();
    setStatus(ss.enabled ? (anyControlled ? 'unavailable' : 'zone_not_controlled') : 'disabled', false);
    runQuiet(ctx, compressorOn);
    return 0;
  }

  const heatingRoom = hp.power !== false && isHeatingMode(hp) && hp.valve !== 'dhw' && hp.sterilization !== true;

  if (hp.defrosting) {
    if (m.phase !== 'defrost' && m.phase !== 'idle') {
      // Defrost interrupts the cycle; correction is not applied during defrost.
      setPhase('defrost');
      m.correction = 0;
    }
    setStatus('defrost', false);
    runQuiet(ctx, compressorOn);
    return 0;
  }
  if (m.phase === 'defrost') {
    if (ss.restartAfterDefrost) {
      m.cycleStartedAt = undefined;
      m.restarts = 0;
      setPhase('idle');
    } else {
      setPhase('done');
    }
  }

  if (!compressorOn || !heatingRoom || base === undefined) {
    if (m.phase !== 'idle') {
      if (m.phase !== 'done' || !compressorOn) ev.info('softStart', 'softStart.end', 'SoftStart: cycle ended', { reason: !compressorOn ? 'compressor_off' : 'not_heating' });
      reset();
    }
    setStatus(compressorOn ? 'waiting_heating' : 'waiting_compressor', false);
    runQuiet(ctx, compressorOn);
    return 0;
  }

  if (m.phase === 'idle') {
    m.cycleStartedAt = now;
    m.restarts = m.restarts ?? 0;
    m.lastOutletCeil = undefined;
    setPhase('startup');
  }
  if (m.phase === 'done') {
    m.correction = 0;
    setStatus('done', false);
    runQuiet(ctx, compressorOn);
    return 0;
  }

  const outlet = hp.outletTemp;
  if (!isNum(outlet)) {
    setStatus('no_outlet_temp', m.correction !== 0);
    runQuiet(ctx, compressorOn);
    return m.correction;
  }
  const bufferOn = hp.buffer.installed === true;
  const outletEff = bufferOn && isNum(hp.buffer.delta) ? outlet - (hp.buffer.delta + 2) : outlet;
  const bufferFloor = (margin: number) => (bufferOn && isNum(hp.buffer.temp) && hp.buffer.temp - margin < base ? hp.buffer.temp - margin : undefined);
  const outletCeil = stickyCeil(outletEff, m.lastOutletCeil, 0.3);
  m.lastOutletCeil = outletCeil;

  const elapsed = (now - (m.cycleStartedAt ?? now)) / 1000;
  const startupEnd = ss.startupDurationSec;
  const evalEnd = startupEnd + 10;

  if (m.phase === 'startup' && elapsed >= startupEnd) setPhase('evaluating');
  if (m.phase === 'evaluating' && elapsed >= evalEnd) {
    setPhase('stable');
    m.lastStepAt = now;
  }
  if (m.phase === 'stable' && elapsed >= ss.totalDurationSec) {
    setPhase('ending');
    m.lastStepAt = now;
  }

  let wanted = m.correction;
  let stepDelay = 0;
  switch (m.phase) {
    case 'startup': {
      let sp = Math.max(base - 5, outletCeil + ss.startupMaxDt);
      sp = Math.min(sp, base + 7);
      const f = bufferFloor(2);
      if (f !== undefined && sp < f) sp = f;
      wanted = sp - base;
      stepDelay = ss.startupStepDelaySec;
      break;
    }
    case 'evaluating': {
      let sp = outletCeil - 1;
      const f = bufferFloor(1);
      if (f !== undefined && sp < f) sp = f;
      wanted = sp - base;
      stepDelay = 0;
      break;
    }
    case 'stable': {
      const relaxed = ss.relaxedHz > 0 ? ss.relaxedHz : hp.model.tcap && (hp.outsideTemp ?? 0) < 5 ? 36 : 21;
      if (hz > relaxed && m.restarts < ss.maxRestarts && now - (m.phaseSince ?? now) >= ss.stableStepDelaySec * 1000) {
        m.restarts += 1;
        m.cycleStartedAt = now;
        ev.info('softStart', 'softStart.restart', `SoftStart: compressor still at ${hz} Hz (> ${relaxed} Hz), startup repeated (${m.restarts}/${ss.maxRestarts})`, {
          hz,
          relaxed,
          restarts: m.restarts,
        });
        setPhase('startup');
        let sp = Math.max(base - 5, outletCeil + ss.startupMaxDt);
        sp = Math.min(sp, base + 7);
        wanted = sp - base;
        stepDelay = ss.startupStepDelaySec;
        break;
      }
      let sp = outletCeil - 1;
      const f = bufferFloor(1);
      if (f !== undefined && sp < f) sp = f;
      wanted = Math.min(ss.upperLimit, Math.max(ss.lowerLimit, sp - base));
      stepDelay = ss.stableStepDelaySec;
      break;
    }
    case 'ending': {
      if (now - (m.lastStepAt ?? 0) >= ss.endingStepDelaySec * 1000) {
        m.lastStepAt = now;
        if (Math.abs(m.correction) <= 1) wanted = 0;
        else wanted = m.correction + (m.correction < 0 ? 1 : -1);
      }
      if (wanted === 0 && m.correction === 0) {
        setPhase('done');
      }
      stepDelay = 0;
      break;
    }
  }
  wanted = round1(wanted);

  if (wanted < m.correction) {
    m.correction = wanted;
    // An increase must wait a full step delay after the last change.
    m.lastIncreaseAt = now;
  } else if (wanted > m.correction) {
    if (stepDelay === 0 || m.lastIncreaseAt === undefined || now - m.lastIncreaseAt >= stepDelay * 1000) {
      m.correction = wanted;
      m.lastIncreaseAt = now;
    }
  }
  if (m.phase === 'ending' && m.correction === 0) setPhase('done');

  setStatus(m.phase, m.correction !== 0);
  runQuiet(ctx, compressorOn);
  return m.correction;
}

/**
 * SoftStart quiet add-on: puts the unit in a quiet level while waiting for
 * the next run and during the first minutes of a run, then returns to the
 * default level. Not active during DHW.
 */
function runQuiet(ctx: TickContext, compressorOn: boolean): void {
  const { cfg, hp, mem, now } = ctx;
  const q = cfg.softStart.quiet;
  const enabled = cfg.softStart.enabled && q.enabled;
  const available = ctx.caps.has('quietMode.write') && ctx.caps.has('compressor.read');
  if (!enabled || !available) {
    mem.quiet.runStartedAt = undefined;
    ctx.status.functions.softStartQuiet = { enabled, available, active: false, state: enabled ? 'unavailable' : 'disabled' };
    return;
  }
  if (compressorOn && mem.quiet.runStartedAt === undefined) mem.quiet.runStartedAt = now;
  if (!compressorOn) mem.quiet.runStartedAt = undefined;

  let level = q.defaultLevel;
  let state = 'default';
  const inDhw = hp.valve === 'dhw' || hp.sterilization === true;
  if (!inDhw && hp.defrosting !== true) {
    if (!compressorOn) {
      level = q.activeLevel;
      state = 'waiting_run';
    } else if (mem.quiet.runStartedAt !== undefined && now - mem.quiet.runStartedAt < q.durationMin * 60_000) {
      level = q.activeLevel;
      state = 'run_start';
    }
  } else if (inDhw) state = 'dhw';
  ctx.claims.push({ channel: 'quietLevel', value: level, priority: PRIORITY.softStartQuiet, restore: false, owner: 'softStartQuiet' });
  ctx.status.functions.softStartQuiet = { enabled, available, active: level !== q.defaultLevel, state, detail: { level } };
}
