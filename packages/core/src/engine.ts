import { absorbUserSet, resolveClaims } from './arbiter.js';
import { EventSink } from './events.js';
import { runAutoDhw, runDhwRun, startDhwRun, stopDhwRun, updateMarkers } from './functions/dhw.js';
import { finalizeHeat, prepareHeat } from './functions/heat.js';
import { runCool, runPumpSpeed, runRtcAutomation, runSolar2Dhw } from './functions/other.js';
import { runSoftStart } from './functions/softStart.js';
import { runScheduler } from './scheduler.js';
import { emptyMemory, type Channel, type Desired, type EngineMemory, type EngineStatus, type TickContext, type TickInput, type TickResult } from './types.js';

function freshStatus(): EngineStatus {
  return {
    functions: {},
    zones: {
      z1: { controlled: false, rtc: 0, nightReduction: 0, softStart: 0 },
      z2: { controlled: false, rtc: 0, nightReduction: 0, softStart: 0 },
    },
    claims: [],
  };
}

/** Make sure persisted memory from an older version has every field. */
export function normalizeMemory(m: unknown): EngineMemory {
  const base = emptyMemory();
  if (!m || typeof m !== 'object') return base;
  const src = m as Partial<EngineMemory>;
  return {
    ...base,
    ...src,
    heat: { ...base.heat, ...(src.heat ?? {}) },
    softStart: { ...base.softStart, ...(src.softStart ?? {}) },
    rtc: { ...base.rtc, ...(src.rtc ?? {}) },
    solar: { ...base.solar, ...(src.solar ?? {}) },
    scheduler: { ...base.scheduler, ...(src.scheduler ?? {}), lastFired: { ...(src.scheduler?.lastFired ?? {}) } },
    markers: { ...(src.markers ?? {}) },
    prev: { ...(src.prev ?? {}) },
    leases: { ...(src.leases ?? {}) },
    quiet: { ...(src.quiet ?? {}) },
    autoDhw: { ...(src.autoDhw ?? {}) },
    rtcAutomation: { ...base.rtcAutomation, ...(src.rtcAutomation ?? {}) },
  };
}

/**
 * One engine step. Pure apart from the memory object, which is cloned:
 * same input gives the same output, which makes replay tests possible.
 */
export function tick(input: TickInput): TickResult {
  const mem = structuredClone(input.mem);
  const ev = new EventSink(input.now);
  const desired: Desired = { channels: {}, heat: {}, cool: {} };
  const ctx: TickContext = {
    now: input.now,
    hp: input.hp,
    inputs: input.inputs,
    cfg: input.config,
    mem,
    caps: input.caps,
    ev,
    claims: [],
    status: freshStatus(),
    scheduled: [],
  };
  const absorbed: Channel[] = [];

  const hp = input.hp;
  if (mem.prev.online !== undefined && mem.prev.online !== hp.online) {
    if (hp.online) ev.info('system', 'gateway.online', 'Heat pump gateway online');
    else ev.warn('system', 'gateway.offline', 'Heat pump gateway offline');
  }
  if (mem.prev.defrosting !== undefined && mem.prev.defrosting !== hp.defrosting && hp.defrosting !== undefined) {
    ev.info('system', hp.defrosting ? 'defrost.start' : 'defrost.end', hp.defrosting ? 'Defrost started' : 'Defrost finished');
  }

  updateMarkers(ctx);

  for (const t of input.triggers ?? []) {
    if (t.type === 'startDhwRun') startDhwRun(ctx, t.kind, t.owner, t.ensurePowerOn ?? false);
    else if (t.type === 'stopDhwRun') stopDhwRun(ctx, t.owner);
    else if (t.type === 'userSet' && absorbUserSet(ctx, t.channel, t.value)) absorbed.push(t.channel);
  }

  if (hp.online) {
    runScheduler(ctx);
    runSolar2Dhw(ctx);
    runAutoDhw(ctx);
    runDhwRun(ctx);
    runRtcAutomation(ctx);
    runPumpSpeed(ctx);
    const start = prepareHeat(ctx);
    const ss = runSoftStart(ctx, { z1: start.z1.startWater, z2: start.z2.startWater });
    finalizeHeat(ctx, ss, desired.heat);
    runCool(ctx, desired.cool);
    resolveClaims(ctx, desired);
  } else {
    // Without data we cannot judge anything: keep memory, claim nothing.
    prepareHeat(ctx);
  }

  mem.prev = {
    compressorOn: (hp.compressorHz ?? 0) > 0,
    defrosting: hp.defrosting,
    forceDhw: hp.forceDhw,
    sterilization: hp.sterilization,
    online: hp.online,
  };

  return { mem, desired, events: ev.events, status: ctx.status, scheduled: ctx.scheduled, absorbed };
}
