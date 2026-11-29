import type { Schedule, ScheduleCondition } from './config.js';
import type { TickContext } from './types.js';
import { isNum, localParts } from './util.js';
import { startDhwRun } from './functions/dhw.js';

const HOUR = 3600_000;

/** Returns the reason a condition blocks the action, or undefined. */
export function conditionBlocks(ctx: TickContext, sched: Schedule, c: ScheduleCondition): string | undefined {
  const { hp, inputs, mem, now } = ctx;
  const since = (ts: number | undefined) => (ts === undefined ? Infinity : (now - ts) / HOUR);
  switch (c.type) {
    case 'dhwTempAbove':
      return isNum(hp.dhwTemp) && hp.dhwTemp > c.value ? `DHW ${hp.dhwTemp} °C > ${c.value} °C` : undefined;
    case 'sinceSterilizationLessThanHours':
      return since(mem.markers.lastSterilizationAt) < c.value ? `sterilization less than ${c.value} h ago` : undefined;
    case 'sinceDhwAtTargetLessThanHours':
      return since(mem.markers.lastDhwAtTargetAt) < c.value ? `DHW at target less than ${c.value} h ago` : undefined;
    case 'sinceLastTriggerLessThanHours':
      return since(mem.scheduler.lastFired[sched.id]) < c.value ? `last run less than ${c.value} h ago` : undefined;
    case 'outsideAbove': {
      const v = inputs.outsideTemp.value;
      return isNum(v) && v > c.value ? `outside ${v} °C > ${c.value} °C` : undefined;
    }
    case 'outsideBelow': {
      const v = inputs.outsideTemp.value;
      return isNum(v) && v < c.value ? `outside ${v} °C < ${c.value} °C` : undefined;
    }
    case 'roomAbove': {
      const v = inputs.roomTemp[c.zone].value;
      return isNum(v) && v > c.value ? `room ${c.zone} ${v} °C > ${c.value} °C` : undefined;
    }
    case 'roomBelow': {
      const v = inputs.roomTemp[c.zone].value;
      return isNum(v) && v < c.value ? `room ${c.zone} ${v} °C < ${c.value} °C` : undefined;
    }
  }
}

/**
 * Runs once per local minute. Fires the schedules due in that minute.
 * Forced DHW and sterilization are handled here; all other actions are
 * handed to the server, which changes settings or sends commands.
 */
export function runScheduler(ctx: TickContext): void {
  const { cfg, mem, now, ev } = ctx;
  const lp = localParts(now, cfg.ui.timezone);
  const key = `${lp.date} ${lp.hhmm}`;
  const enabledCount = cfg.schedules.filter((s) => s.enabled).length;
  ctx.status.functions.scheduler = { enabled: enabledCount > 0, available: true, active: false, state: 'ok', detail: { schedules: enabledCount } };
  if (mem.scheduler.lastMinuteKey === key) return;
  const first = mem.scheduler.lastMinuteKey === undefined;
  mem.scheduler.lastMinuteKey = key;
  if (first) return; // do not fire right after a (re)start for the current minute

  for (const s of cfg.schedules) {
    if (!s.enabled || s.time !== lp.hhmm || !s.days.includes(lp.weekday)) continue;
    const blocked = s.conditions.map((c) => conditionBlocks(ctx, s, c)).filter((x): x is string => !!x);
    const label = s.name || s.id;
    if (blocked.length) {
      ev.info('scheduler', 'scheduler.blocked', `Schedule "${label}" skipped: ${blocked.join(', ')}`, { schedule: label, reason: blocked.join(', ') });
      continue;
    }
    mem.scheduler.lastFired[s.id] = now;
    ev.info('scheduler', 'scheduler.fired', `Schedule "${label}": ${describeAction(s)}`, { schedule: label, action: s.action.type });
    if (s.action.type === 'forceDhw') startDhwRun(ctx, 'force', `scheduler:${label}`, s.ensurePowerOn);
    else if (s.action.type === 'sterilization') startDhwRun(ctx, 'sterilization', `scheduler:${label}`, s.ensurePowerOn);
    else ctx.scheduled.push({ scheduleId: s.id, name: label, action: s.action, ensurePowerOn: s.ensurePowerOn });
  }
}

export function describeAction(s: Pick<Schedule, 'action'>): string {
  const a = s.action;
  switch (a.type) {
    case 'power':
      return `power ${a.value ? 'on' : 'off'}`;
    case 'waterSetpoint':
      return `water setpoint ${a.zone} ${a.value}`;
    case 'roomSetpoint':
      return `room setpoint ${a.zone} ${a.value} °C`;
    case 'forceDhw':
      return 'forced DHW run';
    case 'sterilization':
      return 'sterilization run';
    case 'quietLevel':
      return `quiet level ${a.value}`;
    case 'operatingMode':
      return `operating mode ${a.value}`;
    case 'dhwTarget':
      return `DHW target ${a.value} °C`;
    case 'function':
      return `${a.function} ${a.value ? 'on' : 'off'}`;
    case 'nightReduction':
      return `night reduction ${a.value ? 'on' : 'off'}`;
  }
}
