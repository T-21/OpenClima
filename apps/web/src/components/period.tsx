import { ChevronLeft, ChevronRight, ChevronsRight } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { api, type DaySummary } from '../api';
import type { Lang } from '../i18n';
import { cx } from './ui';

export type PeriodKind = 'now' | 'day' | 'week' | 'month';

interface PeriodState {
  kind: PeriodKind;
  offset: number;
  set: (kind: PeriodKind) => void;
  shift: (d: number) => void;
  reset: () => void;
}

export const usePeriod = create<PeriodState>((set) => ({
  kind: 'now',
  offset: 0,
  set: (kind) => set({ kind, offset: 0 }),
  shift: (d) => set((s) => ({ offset: Math.max(0, s.offset + d) })),
  reset: () => set({ offset: 0 }),
}));

const DAY = 86_400_000;

export interface Range {
  from: number;
  to: number;
  /** Includes the current moment (live updates). */
  live: boolean;
  title: string;
  dates: string[];
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function periodRange(kind: PeriodKind, offset: number, lang: Lang, now = Date.now()): Range {
  const loc = lang === 'nl' ? 'nl-NL' : 'en-GB';
  const nl = lang === 'nl';
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  if (kind === 'now') return { from: now - 4 * 3600_000, to: now, live: true, title: nl ? 'Nu' : 'Now', dates: [ymd(today)] };
  if (kind === 'day') {
    const start = new Date(today.getTime() - offset * DAY);
    const end = new Date(start.getTime() + DAY);
    const title = offset === 0 ? (nl ? 'Vandaag' : 'Today') : offset === 1 ? (nl ? 'Gisteren' : 'Yesterday') : start.toLocaleDateString(loc, { weekday: 'short', day: 'numeric', month: 'short' });
    return { from: start.getTime(), to: Math.min(end.getTime(), now), live: offset === 0, title, dates: [ymd(start)] };
  }
  if (kind === 'week') {
    const dow = (today.getDay() + 6) % 7; // Monday = 0
    const start = new Date(today.getTime() - (dow + offset * 7) * DAY);
    const end = new Date(start.getTime() + 7 * DAY);
    const title = offset === 0 ? (nl ? 'Deze week' : 'This week') : offset === 1 ? (nl ? 'Vorige week' : 'Last week') : `${start.toLocaleDateString(loc, { day: 'numeric', month: 'short' })} – ${new Date(end.getTime() - DAY).toLocaleDateString(loc, { day: 'numeric', month: 'short' })}`;
    const dates = Array.from({ length: 7 }, (_, i) => ymd(new Date(start.getTime() + i * DAY)));
    return { from: start.getTime(), to: Math.min(end.getTime(), now), live: offset === 0, title, dates };
  }
  const start = new Date(today.getFullYear(), today.getMonth() - offset, 1);
  const end = new Date(today.getFullYear(), today.getMonth() - offset + 1, 1);
  const title = start.toLocaleDateString(loc, { month: 'long', year: start.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
  const days = Math.round((end.getTime() - start.getTime()) / DAY);
  const dates = Array.from({ length: days }, (_, i) => ymd(new Date(start.getTime() + i * DAY)));
  return { from: start.getTime(), to: Math.min(end.getTime(), now), live: offset === 0, title: title.charAt(0).toUpperCase() + title.slice(1), dates };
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

export function useHistory(keys: string[], range: Range): Series {
  const [data, setData] = useState<Series>({});
  const k = keys.join(',');
  useEffect(() => {
    let stop = false;
    const load = () =>
      api<{ series: Series }>(`history?keys=${k}&from=${range.from}&to=${range.live ? Date.now() : range.to}`)
        .then((r) => !stop && setData(r.series))
        .catch(() => undefined);
    void load();
    const i = range.live ? setInterval(load, 60_000) : undefined;
    return () => {
      stop = true;
      if (i) clearInterval(i);
    };
  }, [k, range.from, range.to, range.live]);
  return data;
}

export function useDays(range: Range): DaySummary[] {
  const [days, setDays] = useState<DaySummary[]>([]);
  useEffect(() => {
    void api<DaySummary[]>('stats/daily?days=400')
      .then((d) => setDays(d.filter((x) => range.dates.includes(x.date))))
      .catch(() => undefined);
  }, [range.dates.join(',')]);
  return days;
}

/** Sum of several series that share timestamps (missing values count as 0). */
export function sumSeries(...list: ([number, number][] | undefined)[]): [number, number][] {
  const m = new Map<number, number>();
  for (const s of list) for (const [t, v] of s ?? []) m.set(t, (m.get(t) ?? 0) + v);
  return [...m.entries()].sort((a, b) => a[0] - b[0]);
}

const KINDS: PeriodKind[] = ['now', 'day', 'week', 'month'];
const LABELS: Record<Lang, Record<PeriodKind, string>> = {
  nl: { now: 'Nu', day: 'Dag', week: 'Week', month: 'Maand' },
  en: { now: 'Now', day: 'Day', week: 'Week', month: 'Month' },
};

/** Floating period selector at the bottom of the screen. */
export function PeriodBar({ lang }: { lang: Lang }) {
  const { kind, offset, set, shift, reset } = usePeriod();
  const r = periodRange(kind, offset, lang);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-40 flex justify-center px-3 pb-[max(12px,env(safe-area-inset-bottom))] md:left-60">
      <div className="pointer-events-auto w-full max-w-md overflow-hidden rounded-[22px] border b-line bg-panel shadow-[0_10px_40px_rgba(0,0,0,0.55)]">
        {kind !== 'now' && (
          <div className="flex items-center justify-between px-2 py-1.5">
            <button type="button" aria-label="Previous" onClick={() => shift(1)} className="rounded-full p-2 hover:bg-[var(--panel-2)]">
              <ChevronLeft size={22} />
            </button>
            <span className="text-[16px] font-semibold">{r.title}</span>
            <span className="flex">
              <button type="button" aria-label="Next" disabled={offset === 0} onClick={() => shift(-1)} className="rounded-full p-2 hover:bg-[var(--panel-2)] disabled:opacity-25">
                <ChevronRight size={22} />
              </button>
              <button type="button" aria-label="Latest" disabled={offset === 0} onClick={reset} className="rounded-full p-2 hover:bg-[var(--panel-2)] disabled:opacity-25">
                <ChevronsRight size={22} />
              </button>
            </span>
          </div>
        )}
        <div className="grid grid-cols-4 gap-1 bg-[var(--bg)]/40 p-1.5" role="tablist" aria-label="Period">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={k === kind}
              onClick={() => set(k)}
              className={cx('rounded-2xl py-2.5 text-[15px] font-semibold transition-colors', k === kind ? 'bg-[var(--panel-2)] t-ink' : 't-2 hover:t-ink')}
            >
              {LABELS[lang][k]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
