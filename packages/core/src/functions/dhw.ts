import { modeIncludesDhw } from '../model.js';
import { PRIORITY, type DhwRunKind, type TickContext } from '../types.js';
import { isNum } from '../util.js';

/**
 * DHW runs (forced hot water and sterilization).
 *
 * When a forced DHW run is started from the remote controller, the unit stores
 * its operating mode, switches to DHW only and restores the mode afterwards.
 * A forced run sent over MQTT skips those steps. This function adds them:
 * switch to DHW only, force the run, detect the end and restore the mode
 * (after a delay for a natural end, quickly after a manual stop).
 */
export function startDhwRun(ctx: TickContext, kind: DhwRunKind, owner: string, ensurePowerOn: boolean): boolean {
  const { mem, hp, cfg, ev, now } = ctx;
  if (mem.dhwRun && mem.dhwRun.phase !== 'finishing') {
    ev.info('dhwRun', 'dhwRun.already_running', `DHW run requested by ${owner} ignored: a ${mem.dhwRun.kind} run is already active`, { owner });
    return false;
  }
  if (hp.dhwInstalled === false) {
    ev.warn('dhwRun', 'dhwRun.no_tank', 'DHW run ignored: no DHW tank installed');
    return false;
  }
  if (kind === 'force' && isNum(hp.dhwTemp) && hp.dhwTemp >= cfg.dhw.upperThreshold) {
    ev.info('dhwRun', 'dhwRun.tank_warm', `DHW run requested by ${owner} skipped: tank already ${hp.dhwTemp} °C`, { owner, dhwTemp: hp.dhwTemp });
    return false;
  }
  if (hp.power === false && !ensurePowerOn) {
    ev.info('dhwRun', 'dhwRun.power_off', `DHW run requested by ${owner} skipped: heat pump is off`, { owner });
    return false;
  }
  mem.dhwRun = { kind, owner, phase: 'switching', startedAt: now, phaseSince: now, ensurePowerOn };
  ev.info('dhwRun', `dhwRun.start.${kind}`, `${kind === 'force' ? 'Forced DHW' : 'Sterilization'} run started (${owner})`, { owner, kind });
  return true;
}

export function stopDhwRun(ctx: TickContext, owner: string): void {
  const r = ctx.mem.dhwRun;
  if (!r || r.phase === 'finishing') return;
  r.phase = 'finishing';
  r.phaseSince = ctx.now;
  r.manualStop = true;
  r.restoreAt = ctx.now + 10_000;
  ctx.ev.info('dhwRun', 'dhwRun.stop', `DHW run stopped (${owner}), restoring operating mode in 10 s`, { owner });
}

export function runDhwRun(ctx: TickContext): void {
  const { mem, hp, cfg, now, ev } = ctx;
  const r = mem.dhwRun;
  const caps = ctx.caps;
  const available = caps.has('forceDhw.write') && caps.has('operatingMode.write');
  if (!r) {
    ctx.status.functions.dhwRun = { enabled: true, available, active: false, state: 'idle' };
    return;
  }
  const isSter = r.kind === 'sterilization';
  const prio = isSter ? PRIORITY.sterilization : PRIORITY.dhwRun;
  const unitFlag = isSter ? hp.sterilization : hp.forceDhw;
  const channel = isSter ? 'sterilization' : 'forceDhw';

  if (r.ensurePowerOn) ctx.claims.push({ channel: 'power', value: true, priority: prio, restore: true, owner: 'dhwRun' });

  switch (r.phase) {
    case 'switching': {
      ctx.claims.push({ channel: 'operatingMode', value: 'dhw', priority: prio, restore: true, owner: 'dhwRun' });
      // Panasonic only accepts a forced run in a mode with DHW; wait for the mode switch.
      if (modeIncludesDhw(hp.operatingMode) || now - r.phaseSince > 20_000) {
        r.phase = 'running';
        r.phaseSince = now;
      }
      break;
    }
    case 'running': {
      ctx.claims.push({ channel: 'operatingMode', value: 'dhw', priority: prio, restore: true, owner: 'dhwRun' });
      ctx.claims.push({ channel, value: true, priority: prio, restore: false, owner: 'dhwRun' });
      if (unitFlag === true && r.confirmedAt === undefined) r.confirmedAt = now;
      const target = isSter ? hp.sterilizationTemp ?? hp.dhwTarget : hp.dhwTarget;
      const nearTarget = isNum(hp.dhwTemp) && isNum(target) && hp.dhwTemp + 2 >= target;
      const ended = r.confirmedAt !== undefined && unitFlag === false && (nearTarget || now - r.confirmedAt > 60_000);
      if (ended) {
        r.phase = 'finishing';
        r.phaseSince = now;
        r.restoreAt = now + (isSter ? 10_000 : cfg.dhw.restoreDelayMin * 60_000);
        ev.info('dhwRun', 'dhwRun.ended', `DHW run ended, restoring operating mode in ${isSter ? '10 s' : `${cfg.dhw.restoreDelayMin} min`}`, { kind: r.kind });
      } else if (r.confirmedAt === undefined && now - r.phaseSince > 120_000) {
        ev.warn('dhwRun', 'dhwRun.not_confirmed', 'The heat pump did not confirm the DHW run, restoring');
        r.phase = 'finishing';
        r.phaseSince = now;
        r.restoreAt = now + 10_000;
      } else if (now - r.startedAt > 4 * 3600_000) {
        ev.warn('dhwRun', 'dhwRun.timeout', 'DHW run took longer than 4 hours, stopping');
        r.phase = 'finishing';
        r.phaseSince = now;
        r.restoreAt = now + 10_000;
        r.manualStop = true;
      }
      break;
    }
    case 'finishing': {
      if (r.manualStop && unitFlag === true) ctx.claims.push({ channel, value: false, priority: prio, restore: false, owner: 'dhwRun' });
      if (now < (r.restoreAt ?? now)) {
        ctx.claims.push({ channel: 'operatingMode', value: 'dhw', priority: prio, restore: true, owner: 'dhwRun' });
      } else {
        mem.dhwRun = undefined;
        ev.info('dhwRun', 'dhwRun.restored', 'Operating mode restored after DHW run');
      }
      break;
    }
  }
  const cur = mem.dhwRun;
  ctx.status.functions.dhwRun = {
    enabled: true,
    available,
    active: !!cur,
    state: cur ? `${cur.kind}:${cur.phase}` : 'idle',
    detail: cur ? { owner: cur.owner, startedAt: cur.startedAt, restoreAt: cur.restoreAt ?? null } : undefined,
  };
}

/** Starts a DHW run when the tank drops below a threshold. */
export function runAutoDhw(ctx: TickContext): void {
  const { cfg, hp, mem, now } = ctx;
  const a = cfg.autoDhw;
  const available = ctx.caps.has('forceDhw.write') && hp.dhwInstalled !== false;
  let state = a.enabled ? 'watching' : 'disabled';
  if (a.enabled && available && !mem.dhwRun && hp.power !== false && isNum(hp.dhwTemp)) {
    const recently = mem.autoDhw.lastStartedAt !== undefined && now - mem.autoDhw.lastStartedAt < 30 * 60_000;
    if (hp.dhwTemp <= a.lowerThreshold && hp.valve !== 'dhw' && !recently) {
      if (startDhwRun(ctx, 'force', 'autoDhw', false)) {
        mem.autoDhw.lastStartedAt = now;
        state = 'started';
      }
    }
  }
  if (mem.dhwRun?.owner === 'autoDhw') state = 'running';
  ctx.status.functions.autoDhw = {
    enabled: a.enabled,
    available,
    active: mem.dhwRun?.owner === 'autoDhw',
    state,
    detail: { threshold: a.lowerThreshold, dhwTemp: hp.dhwTemp ?? null },
  };
}

/** Timestamps used by schedule conditions. */
export function updateMarkers(ctx: TickContext): void {
  const { hp, mem, now } = ctx;
  if (isNum(hp.dhwTemp)) {
    if (hp.dhwTemp >= 60) mem.markers.lastDhwAt60At = now;
    if (isNum(hp.dhwTarget) && hp.dhwTemp >= hp.dhwTarget) mem.markers.lastDhwAtTargetAt = now;
  }
  if (mem.prev.sterilization === true && hp.sterilization === false) mem.markers.lastSterilizationAt = now;
}
