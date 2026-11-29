import type { FunctionId, FunctionStatus, ZoneId } from '@openclima/core';
import type { Snapshot } from '../api';

export type FnGroup = 'heat' | 'comp' | 'dhw' | 'cool';

export interface FnDef {
  /** Route id. */
  id: string;
  group: FnGroup;
  title: string;
  desc: string;
  /** Per zone (CCC, RTC): the engine id is `${base}.${zone}`. */
  zoned?: boolean;
  /** Engine function id (or base for zoned functions). */
  fid: string;
}

export const FUNCTIONS: FnDef[] = [
  { id: 'ccc', fid: 'ccc', group: 'heat', title: 'fn.ccc', desc: 'fn.ccc.d', zoned: true },
  { id: 'rtc', fid: 'rtc', group: 'heat', title: 'fn.rtc', desc: 'fn.rtc.d', zoned: true },
  { id: 'nightReduction', fid: 'nightReduction', group: 'heat', title: 'fn.nightReduction', desc: 'fn.nightReduction.d' },
  { id: 'rtcAutomation', fid: 'rtcAutomation', group: 'heat', title: 'fn.rtcAutomation', desc: 'fn.rtcAutomation.d' },
  { id: 'softStart', fid: 'softStart', group: 'comp', title: 'fn.softStart', desc: 'fn.softStart.d' },
  { id: 'softStartQuiet', fid: 'softStartQuiet', group: 'comp', title: 'fn.softStartQuiet', desc: 'fn.softStartQuiet.d' },
  { id: 'pumpSpeed', fid: 'pumpSpeed', group: 'comp', title: 'fn.pumpSpeed', desc: 'fn.pumpSpeed.d' },
  { id: 'autoDhw', fid: 'autoDhw', group: 'dhw', title: 'fn.autoDhw', desc: 'fn.autoDhw.d' },
  { id: 'solar2dhw', fid: 'solar2dhw', group: 'dhw', title: 'fn.solar2dhw', desc: 'fn.solar2dhw.d' },
  { id: 'cool', fid: 'cool', group: 'cool', title: 'fn.cool', desc: 'fn.cool.d' },
];

export const GROUPS: FnGroup[] = ['heat', 'comp', 'dhw', 'cool'];

export function activeZones(s: Snapshot): ZoneId[] {
  return s.hp.activeZones === 'both' ? ['z1', 'z2'] : s.hp.activeZones === 'z2' ? ['z2'] : ['z1'];
}

export function engineId(f: FnDef, z?: ZoneId): FunctionId {
  return (f.zoned ? `${f.fid}.${z ?? 'z1'}` : f.fid) as FunctionId;
}

/** Whether the function is on (for zoned functions: in at least one active zone). */
export function fnEnabledIn(s: Snapshot, f: FnDef, z: ZoneId): boolean {
  const c = s.config;
  switch (f.id) {
    case 'ccc':
      return c.ccc[z].enabled;
    case 'rtc':
      return c.rtc[z].enabled;
    case 'softStartQuiet':
      return c.softStart.quiet.enabled;
    default:
      return (c as unknown as Record<string, { enabled: boolean }>)[f.fid]?.enabled === true;
  }
}

export function fnEnabled(s: Snapshot, f: FnDef): boolean {
  return f.zoned ? activeZones(s).some((z) => fnEnabledIn(s, f, z)) : fnEnabledIn(s, f, 'z1');
}

export function fnStatus(s: Snapshot, f: FnDef, z?: ZoneId): FunctionStatus | undefined {
  const fs = s.status?.functions ?? {};
  if (!f.zoned) return fs[f.fid as FunctionId];
  if (z) return fs[engineId(f, z)];
  // Zoned without a zone: prefer an active one, then an enabled one.
  const list = activeZones(s)
    .filter((zz) => fnEnabledIn(s, f, zz))
    .map((zz) => fs[engineId(f, zz)])
    .filter(Boolean) as FunctionStatus[];
  return list.find((x) => x.active) ?? list[0];
}
