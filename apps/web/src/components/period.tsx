import { ChevronLeft, ChevronRight, ChevronsRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { api, type DaySummary } from '../api';
import type { Lang } from '../i18n';
import { Segmented } from './ui';

export type PeriodKind = 'day' | 'week' | 'month';

interface PeriodState {
  kind: PeriodKind;
  offset: number;
  set: (kind: PeriodKind) => void;
  shift: (d: number) => void;
  reset: () => void;
}

/** The period chosen on the history page; kept while switching tabs. */
export const usePeriod = create<PeriodState>((set) => ({
  kind: 'day',
  offset: 0,
  set: (kind) => set({ kind, offset: 0 }),
  shift: (d) => set((s) => ({ offset: Math.max(0, s.offset + d) })),
  reset: () => set({ offset: 0 }),
}));

const DAY = 86_400_000;

export interface Range {
  from: number;
  /** End of the period (may lie in the future for the current period). */
  end: number;
  /** Last moment with data: now for the current period. */
  to: number;
  live: boolean;
  title: string;
  dates: string[];
}

export function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function periodRange(kind: PeriodKind, offset: number, lang: Lang, now = Date.now()): Range {
  const loc = lang === 'nl' ? 'nl-NL' : 'en-GB';
  const nl = lang === 'nl';
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  let start: Date;
  let end: Date;
  let title: string;
  if (kind === 'day') {
    start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    end = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset + 1);
    title = offset === 0 ? (nl ? 'Vandaag' : 'Today') : offset === 1 ? (nl ? 'Gisteren' : 'Yesterday') : cap(start.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long' }));
  } else if (kind === 'week') {
    const dow = (today.getDay() + 6) % 7; // Monday = 0
    start = new Date(today.getFullYear(), today.getMonth(), today.getDate() - dow - offset * 7);
    end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 7);
    const last = new Date(end.getTime() - DAY);
    title = offset === 0 ? (nl ? 'Deze week' : 'This week') : offset === 1 ? (nl ? 'Vorige week' : 'Last week') : `${start.toLocaleDateString(loc, { day: 'numeric', month: 'short' })} - ${last.toLocaleDateString(loc, { day: 'numeric', month: 'short' })}`;
  } else {
    start = new Date(today.getFullYear(), today.getMonth() - offset, 1);
    end = new Date(today.getFullYear(), today.getMonth() - offset + 1, 1);
    title = cap(start.toLocaleDateString(loc, { month: 'long', year: start.getFullYear() === today.getFullYear() ? undefined : 'numeric' }));
  }
  const dates: string[] = [];
  for (let d = new Date(start); d < end; d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)) dates.push(ymd(d));
  return { from: start.getTime(), end: end.getTime(), to: Math.min(end.getTime(), now), live: offset === 0, title, dates };
}

export function useRange(lang: Lang): Range {
  const { kind, offset } = usePeriod();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const i = setInterval(() => setTick((t) => t + 1), 60_000);
    return () => clearInterval(i);
  }, []);
  return useMemo(() => periodRange(kind, offset, lang), [kind, offset, lang, tick]);
}

export type Series = Record<string, [number, number][]>;

/** Sampled values for a time window; refreshed every minute while the window includes now. */
export function useHistory(keys: string[], from: number, to: number, live: boolean): Series {
  const [data, setData] = useState<Series>({});
  const k = keys.join(',');
  useEffect(() => {
    let stop = false;
    const load = () =>
      api<{ series: Series }>(`history?keys=${k}&from=${from}&to=${live ? Date.now() : to}`)
        .then((r) => !stop && setData(r.series))
        .catch(() => undefined);
    void load();
    const i = live ? setInterval(load, 60_000) : undefined;
    return () => {
      stop = true;
      if (i) clearInterval(i);
    };
  }, [k, from, to, live]);
  return data;
}

/** Daily totals for the given dates (missing days are left out). */
export function useDays(dates: string[]): DaySummary[] {
  const [days, setDays] = useState<DaySummary[]>([]);
  const key = dates.join(',');
  useEffect(() => {
    let stop = false;
    const load = () =>
      api<DaySummary[]>('stats/daily?days=400')
        .then((d) => !stop && setDays(d.filter((x) => dates.includes(x.date))))
        .catch(() => undefined);
    void load();
    const i = setInterval(load, 120_000);
    return () => {
      stop = true;
      clearInterval(i);
    };
  }, [key]);
  return days;
}

/** Sum of several series that share timestamps (missing values count as 0). */
export function sumSeries(...list: ([number, number][] | undefined)[]): [number, number][] {
  const m = new Map<number, number>();
  for (const s of list) for (const [t, v] of s ?? []) m.set(t, (m.get(t) ?? 0) + v);
  return [...m.entries()].sort((a, b) => a[0] - b[0]);
}

/** Start and end of each run where the series is 1 (e.g. defrost). */
export function bands(series: [number, number][] | undefined): [number, number][] {
  const out: [number, number][] = [];
  let start: number | undefined;
  let last = 0;
  for (const [ts, v] of series ?? []) {
    if (v >= 0.5 && start === undefined) start = ts;
    if (v < 0.5 && start !== undefined) {
      out.push([start, ts]);
      start = undefined;
    }
    last = ts;
  }
  if (start !== undefined) out.push([start, last]);
  return out;
}

const LABELS: Record<Lang, Record<PeriodKind, string>> = {
  nl: { day: 'Dag', week: 'Week', month: 'Maand' },
  en: { day: 'Day', week: 'Week', month: 'Month' },
};

/** Period selector: day, week or month, and stepping back and forth. */
export function PeriodPicker({ lang }: { lang: Lang }) {
  const { kind, offset, set, shift, reset } = usePeriod();
  const r = periodRange(kind, offset, lang);
  const nl = lang === 'nl';
  const nav = 'flex h-8 w-8 items-center justify-center rounded-[9px] t-2 transition-colors hover:bg-[var(--panel-3)] hover:t-ink disabled:opacity-25 disabled:hover:bg-transparent';
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <Segmented ariaLabel={nl ? 'Periode' : 'Period'} value={kind} onChange={set} options={(['day', 'week', 'month'] as const).map((k) => ({ value: k, label: LABELS[lang][k] }))} />
      <div className="flex items-center rounded-[12px] bg-[var(--panel-2)] p-[3px]">
        <button type="button" className={nav} aria-label={nl ? 'Vorige' : 'Previous'} onClick={() => shift(1)}>
          <ChevronLeft size={18} strokeWidth={2.4} />
        </button>
        <span className="min-w-[9.5rem] px-1 text-center text-[13.5px] font-bold">{r.title}</span>
        <button type="button" className={nav} aria-label={nl ? 'Volgende' : 'Next'} disabled={offset === 0} onClick={() => shift(-1)}>
          <ChevronRight size={18} strokeWidth={2.4} />
        </button>
        <button type="button" className={nav} aria-label={nl ? 'Naar nu' : 'Latest'} disabled={offset === 0} onClick={reset}>
          <ChevronsRight size={18} strokeWidth={2.4} />
        </button>
      </div>
    </div>
  );
}
