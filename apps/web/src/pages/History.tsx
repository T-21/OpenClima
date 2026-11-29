import { Activity, Bug, Flame, Gauge, Search, Thermometer, TrendingDown, Zap } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, useStore, type DaySummary, type StoredEvent } from '../api';
import { Chart, dayBars, timeChart, usePalette, type SeriesDef } from '../components/Chart';
import { EventList, eventText } from '../components/events';
import { bands, PeriodPicker, sumSeries, useDays, useHistory, useRange } from '../components/period';
import { Button, Card, cx, Empty, fmtL, PageHeader, Segmented, Stat, Toggle } from '../components/ui';
import { useLang, useT, type Lang } from '../i18n';

function Tabs({ tab }: { tab: 'charts' | 'log' }) {
  const t = useT();
  return (
    <div className="inline-flex rounded-[12px] bg-[var(--panel-2)] p-[3px]" role="tablist">
      {(
        [
          ['charts', '/history', t('history.charts')],
          ['log', '/history/log', t('history.log')],
        ] as const
      ).map(([k, to, label]) => (
        <Link key={k} to={to} role="tab" aria-selected={tab === k} className={cx('flex h-8 items-center rounded-[9px] px-4 text-[13.5px] font-bold transition-colors', tab === k ? 'bg-[var(--panel-3)] t-ink' : 't-3 hover:t-ink')}>
          {label}
        </Link>
      ))}
    </div>
  );
}

/* --------------------------------------------------------------- charts */

const KEYS = 'outside,outlet,inlet,target,roomZ1,roomZ2,dhw,hz,setpointZ1,finalZ1,rtcZ1,rtcZ2,softStart,heatW,dhwW,heatProdW,dhwProdW,gridKw,defrost'.split(',');

const sum = (days: DaySummary[], k: keyof DaySummary) => days.reduce((a, d) => a + (typeof d[k] === 'number' ? (d[k] as number) : 0), 0);

function Kpis({ days, lang }: { days: DaySummary[]; lang: Lang }) {
  const t = useT();
  const used = sum(days, 'consumptionKwh');
  const made = sum(days, 'productionKwh');
  const starts = sum(days, 'compressorStarts');
  const hours = sum(days, 'compressorHours');
  const dd = sum(days, 'degreeDays');
  return (
    <section className="card grid grid-cols-2 gap-x-6 gap-y-6 px-5 py-5 sm:grid-cols-3 xl:grid-cols-6">
      <Stat value={fmtL(used, 1, lang)} unit="kWh" arrow="down" color="var(--color-power)" label={t('home.consumption')} size="md" />
      <Stat value={fmtL(made, 1, lang)} unit="kWh" arrow="up" color="var(--color-heat)" label={t('home.heatDelivered')} size="md" />
      <Stat value={fmtL(used > 0.05 ? made / used : null, 2, lang)} color="var(--color-gain)" label="COP" size="md" />
      <Stat value={fmtL(dd, 1, lang)} color="var(--color-outside)" label={t('history.degreeDays')} sub={dd > 0 ? `${fmtL(used / dd, 2, lang)} kWh ${t('history.perDd')}` : undefined} size="md" />
      <Stat value={String(starts)} color="var(--color-comp)" label={t('home.starts')} sub={starts ? `${t('home.avgRun').toLowerCase()} ${Math.round((hours * 60) / starts)} min` : undefined} size="md" />
      <Stat value={fmtL(hours, 1, lang)} unit={lang === 'nl' ? 'uur' : 'h'} color="var(--color-comp)" label={t('history.runtime')} sub={`${sum(days, 'defrosts')} ${t('home.defrosts').toLowerCase()}`} size="md" />
    </section>
  );
}

function Charts() {
  const t = useT();
  const lang = useLang();
  const p = usePalette();
  const range = useRange(lang);
  const h = useHistory(KEYS, range.from, range.to, range.live);
  const days = useDays(range.dates);
  const multi = range.dates.length > 1;
  const twoZones = (h.roomZ2?.length ?? 0) > 0;

  const o = useMemo(() => {
    const base = { from: range.from, to: range.end, lang, zoom: true, legend: true };
    const df = bands(h.defrost);
    const temps: SeriesDef[] = [
      { name: t('home.outside'), data: h.outside, color: p.outside, unit: '°C' },
      { name: t('home.flow'), data: h.outlet, color: p.flow, unit: '°C' },
      { name: t('home.return'), data: h.inlet, color: p.return, unit: '°C', width: 1.4 },
      { name: t('history.target'), data: h.target, color: p.ink3, unit: '°C', dashed: true, step: true, width: 1.3 },
      { name: twoZones ? `${t('zone.room')} 1` : t('zone.room'), data: h.roomZ1, color: p.room, unit: '°C' },
      ...(twoZones ? [{ name: `${t('zone.room')} 2`, data: h.roomZ2, color: p.gain, unit: '°C' }] : []),
      { name: t('dhw.title'), data: h.dhw, color: p.dhw, unit: '°C', width: 1.4 },
    ];
    const comp: SeriesDef[] = [
      { name: t('home.compressor'), data: h.hz, color: p.comp, unit: 'Hz', kind: 'area', axis: 1, digits: 0 },
      { name: t('history.sentSetpoint'), data: h.setpointZ1, color: p.heat, unit: '°C', step: true, width: 2 },
      { name: t('history.calculated'), data: h.finalZ1, color: p.heat, unit: '°C', dashed: true, width: 1.3 },
      { name: t('home.flow'), data: h.outlet, color: p.flow, unit: '°C', width: 1.4 },
    ];
    const corr: SeriesDef[] = [
      { name: 'SoftStart', data: h.softStart, color: p.soft, unit: 'K', step: true },
      { name: twoZones ? 'RTC 1' : 'RTC', data: h.rtcZ1, color: p.room, unit: 'K', step: true },
      ...(twoZones ? [{ name: 'RTC 2', data: h.rtcZ2, color: p.gain, unit: 'K', step: true }] : []),
    ];
    const grid = (h.gridKw ?? []).map(([x, v]) => [x, v * 1000] as [number, number]);
    const power: SeriesDef[] = [
      { name: t('home.consumption'), data: sumSeries(h.heatW, h.dhwW), color: p.power, unit: 'W', kind: 'area', digits: 0 },
      { name: t('home.heatDelivered'), data: sumSeries(h.heatProdW, h.dhwProdW), color: p.heat, unit: 'W', kind: 'area', digits: 0 },
      ...(grid.length ? [{ name: t('history.grid'), data: grid, color: p.gain, unit: 'W', width: 1.2, digits: 0 }] : []),
    ];
    const ds = range.dates;
    const byDate = new Map(days.map((d) => [d.date, d]));
    const col = (k: keyof DaySummary) => ds.map((d) => (byDate.get(d)?.[k] as number | null | undefined) ?? null);
    return {
      temps: timeChart(p, { ...base, series: temps, axis1: { unit: '°' }, bands: df }),
      comp: timeChart(p, { ...base, series: comp, axis1: { unit: '°' }, axis2: { unit: ' Hz', min: 0 }, bands: df }),
      corr: timeChart(p, { ...base, series: corr, axis1: { unit: ' K' } }),
      power: timeChart(p, { ...base, series: power, axis1: { unit: ' W', min: 0 } }),
      energy: dayBars(p, {
        lang,
        dates: ds,
        unit: '',
        legend: true,
        axis2: { unit: '' },
        bars: [
          { name: t('history.heating'), data: col('heatConsumptionKwh'), color: p.power, unit: 'kWh', stack: 'e' },
          { name: t('dhw.title'), data: col('dhwConsumptionKwh'), color: p.dhw, unit: 'kWh', stack: 'e' },
        ],
        lines: [{ name: 'COP', data: col('cop'), color: p.gain, unit: '', axis: 1, digits: 2 }],
      }),
      dd: dayBars(p, {
        lang,
        dates: ds,
        unit: '',
        legend: true,
        axis2: { unit: '' },
        bars: [{ name: t('history.degreeDays'), data: col('degreeDays'), color: p.outside, unit: '' }],
        lines: [
          { name: t('history.kwhPerDd'), data: col('kwhPerDegreeDay'), color: p.heat, unit: 'kWh', axis: 1, digits: 2 },
          { name: t('home.starts'), data: col('compressorStarts'), color: p.comp, unit: '', axis: 1, digits: 0 },
        ],
      }),
    };
  }, [h, days, range, p, lang, twoZones]);

  return (
    <div className="grid gap-4">
      <Kpis days={days} lang={lang} />
      <Card title={t('charts.temps')} icon={Thermometer} aside={<span className="hidden font-semibold sm:inline">{t('history.zoomHint')}</span>}>
        <Chart option={o.temps} height={340} group="history" />
      </Card>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={t('charts.compressor')} icon={Gauge} aside={<span className="font-semibold">{t('history.defrostBands')}</span>}>
          <Chart option={o.comp} height={280} group="history" />
        </Card>
        <Card title={t('history.corrections')} icon={TrendingDown}>
          <Chart option={o.corr} height={280} group="history" />
        </Card>
      </div>
      <Card title={t('charts.power')} icon={Zap}>
        <Chart option={o.power} height={280} group="history" />
      </Card>
      {multi && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card title={t('charts.daily')} icon={Flame}>
            <Chart option={o.energy} height={280} />
          </Card>
          <Card title={t('charts.dd')} icon={Activity}>
            <Chart option={o.dd} height={280} />
          </Card>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ log */

const FILTERS = ['all', 'commands', 'functions', 'warnings'] as const;
type Filter = (typeof FILTERS)[number];

function matches(e: StoredEvent, f: Filter): boolean {
  if (f === 'all') return true;
  if (f === 'warnings') return e.level === 'warn' || e.level === 'error';
  if (f === 'commands') return e.source === 'command' || e.source === 'shadow';
  return !['command', 'system', 'shadow', 'mqtt'].includes(e.source);
}

function Log() {
  const t = useT();
  const lang = useLang();
  const live = useStore((s) => s.events);
  const now = useStore((s) => s.snap?.now ?? Date.now());
  const [older, setOlder] = useState<StoredEvent[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [q, setQ] = useState('');
  const [debug, setDebug] = useState(false);
  const [dbg, setDbg] = useState<StoredEvent[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (debug) void api<StoredEvent[]>('events?limit=500&level=debug').then(setDbg);
  }, [debug]);

  const merged = debug ? dbg : [...live, ...older];
  const seen = new Set<string>();
  const list = merged.filter((e) => {
    const k = e.id !== undefined ? `id${e.id}` : `${e.ts}${e.code}${e.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return e.level !== 'debug' || debug;
  });
  const needle = q.trim().toLowerCase();
  const shown = list.filter((e) => matches(e, filter) && (!needle || eventText(e, lang).toLowerCase().includes(needle) || e.source.toLowerCase().includes(needle)));
  const oldest = list.reduce<number | undefined>((m, e) => (e.id !== undefined && (m === undefined || e.id < m) ? e.id : m), undefined);

  return (
    <div className="grid gap-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <Segmented ariaLabel={t('events.filter')} value={filter} onChange={setFilter} options={FILTERS.map((f) => ({ value: f, label: t(`events.${f}`) }))} className="no-scrollbar max-w-full overflow-x-auto" />
        <label className="field flex min-w-[200px] flex-1 items-center gap-2 sm:max-w-[320px]">
          <Search size={16} className="t-3 shrink-0" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('events.search')} className="w-full font-semibold" aria-label={t('events.search')} />
        </label>
        <label className="ml-auto flex h-[38px] items-center gap-2.5 rounded-[12px] bg-[var(--panel-2)] pl-3 pr-2 text-[13px] font-bold">
          <Bug size={15} className="t-3" />
          Debug
          <Toggle size="sm" checked={debug} onChange={setDebug} label="Debug" />
        </label>
      </div>
      {shown.length === 0 ? (
        <Empty icon={Search} title={t('events.none')} />
      ) : (
        <section className="card px-5 pb-3 pt-1">
          <EventList events={shown} lang={lang} now={now} grouped />
        </section>
      )}
      {!debug && oldest !== undefined && (
        <div className="text-center">
          <Button
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                setOlder([...older, ...(await api<StoredEvent[]>(`events?limit=200&before=${oldest}`))]);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t('events.more')}
          </Button>
        </div>
      )}
    </div>
  );
}

export function HistoryPage({ tab }: { tab: 'charts' | 'log' }) {
  const t = useT();
  const lang = useLang();
  return (
    <div>
      <PageHeader title={t('nav.history')} actions={<Tabs tab={tab} />}>
        {tab === 'charts' && (
          <div className="mt-5">
            <PeriodPicker lang={lang} />
          </div>
        )}
      </PageHeader>
      {tab === 'charts' ? <Charts /> : <Log />}
    </div>
  );
}
