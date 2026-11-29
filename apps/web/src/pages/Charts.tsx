import { useEffect, useMemo, useState } from 'react';
import { api, type DaySummary } from '../api';
import { baseOption, Chart, COLORS, type EOption } from '../components/Chart';
import { cx, Section } from '../components/ui';
import { useLang, useT } from '../i18n';

type Series = Record<string, [number, number][]>;
const RANGES = [6, 24, 72, 168] as const;

function useTr() {
  const lang = useLang();
  return (en: string, nl: string) => (lang === 'nl' ? nl : en);
}

function line(name: string, data: [number, number][] | undefined, color: string, extra: Record<string, unknown> = {}) {
  return { name, type: 'line', data: data ?? [], showSymbol: false, lineStyle: { width: 1.8, color }, itemStyle: { color }, connectNulls: false, ...extra };
}

function defrostAreas(d: [number, number][] | undefined): [{ xAxis: number }, { xAxis: number }][] {
  const out: [{ xAxis: number }, { xAxis: number }][] = [];
  let start: number | undefined;
  for (const [t, v] of d ?? []) {
    if (v >= 0.5 && start === undefined) start = t;
    if (v < 0.5 && start !== undefined) {
      out.push([{ xAxis: start }, { xAxis: t }]);
      start = undefined;
    }
  }
  if (start !== undefined && d?.length) out.push([{ xAxis: start }, { xAxis: d[d.length - 1]![0] }]);
  return out;
}

export function ChartsPage() {
  const t = useT();
  const tr = useTr();
  const [hours, setHours] = useState<number>(24);
  const [series, setSeries] = useState<Series>({});
  const [days, setDays] = useState<DaySummary[]>([]);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      const keys = 'outside,outlet,inlet,target,roomZ1,roomZ2,dhw,hz,setpointZ1,finalZ1,softStart,heatW,dhwW,heatProdW,dhwProdW,gridKw,defrost';
      const r = await api<{ series: Series }>(`history?keys=${keys}&hours=${hours}`);
      if (!stop) setSeries(r.series);
    };
    void load();
    const i = setInterval(load, 60_000);
    return () => {
      stop = true;
      clearInterval(i);
    };
  }, [hours]);
  useEffect(() => {
    void api<DaySummary[]>('stats/daily?days=31').then(setDays);
  }, []);

  const defrost = useMemo(() => defrostAreas(series.defrost), [series.defrost]);
  const mark = { markArea: { silent: true, itemStyle: { color: 'rgba(63,134,181,0.12)' }, data: defrost } };

  const temps = useMemo<EOption>(() => {
    const b = baseOption();
    return {
      ...b,
      yAxis: { ...(b.yAxis as object), axisLabel: { formatter: '{value}°' } },
      series: [
        line(tr('Outside', 'Buiten'), series.outside, COLORS.cold, mark),
        line(tr('Flow', 'Aanvoer'), series.outlet, COLORS.hot),
        line(tr('Return', 'Retour'), series.inlet, COLORS.warm),
        line(tr('Target', 'Doel'), series.target, COLORS.slate, { lineStyle: { width: 1.2, type: 'dashed', color: COLORS.slate } }),
        line(tr('Room', 'Kamer'), series.roomZ1, COLORS.water),
        ...(series.roomZ2?.length ? [line(tr('Room zone 2', 'Kamer zone 2'), series.roomZ2, COLORS.violet)] : []),
        line(tr('Hot water', 'Warm water'), series.dhw, '#b0549a', { lineStyle: { width: 1.2, color: '#b0549a' } }),
      ],
    } as EOption;
  }, [series, tr]);

  const comp = useMemo<EOption>(() => {
    const b = baseOption();
    return {
      ...b,
      yAxis: [
        { ...(b.yAxis as object), name: 'Hz', min: 0 },
        { ...(b.yAxis as object), name: '°C', position: 'right', splitLine: { show: false } },
      ],
      series: [
        line(tr('Compressor', 'Compressor'), series.hz, COLORS.slate, { areaStyle: { opacity: 0.12 }, ...mark }),
        line(tr('Sent setpoint', 'Verstuurde setpoint'), series.setpointZ1, COLORS.warm, { yAxisIndex: 1, step: 'end' }),
        line(tr('Calculated', 'Berekend'), series.finalZ1, COLORS.warm, { yAxisIndex: 1, lineStyle: { width: 1, type: 'dotted', color: COLORS.warm } }),
        line(tr('Flow', 'Aanvoer'), series.outlet, COLORS.hot, { yAxisIndex: 1 }),
        line('SoftStart', series.softStart, COLORS.water, { yAxisIndex: 1, step: 'end', lineStyle: { width: 1.2, color: COLORS.water } }),
      ],
    } as EOption;
  }, [series, tr]);

  const power = useMemo<EOption>(() => {
    const b = baseOption();
    const grid = (series.gridKw ?? []).map(([x, v]) => [x, v * 1000] as [number, number]);
    return {
      ...b,
      yAxis: { ...(b.yAxis as object), name: 'W' },
      series: [
        line(tr('Heating consumption', 'Verbruik verwarming'), series.heatW, COLORS.hot, { areaStyle: { opacity: 0.1 } }),
        line(tr('Hot water consumption', 'Verbruik warm water'), series.dhwW, '#b0549a', { areaStyle: { opacity: 0.1 } }),
        line(tr('Heat produced', 'Warmte geleverd'), series.heatProdW, COLORS.warm),
        ...(grid.length ? [line(tr('Grid (+ import)', 'Net (+ afname)'), grid, COLORS.cold, { lineStyle: { width: 1, color: COLORS.cold } })] : []),
      ],
    } as EOption;
  }, [series, tr]);

  const daily = useMemo<EOption>(() => {
    const b = baseOption();
    const x = days.map((d) => d.date.slice(5));
    return {
      ...b,
      xAxis: { ...(b.xAxis as object), type: 'category', data: x },
      yAxis: [
        { ...(b.yAxis as object), name: 'kWh', min: 0 },
        { ...(b.yAxis as object), name: 'COP', position: 'right', min: 0, splitLine: { show: false } },
      ],
      series: [
        { name: tr('Heating', 'Verwarming'), type: 'bar', stack: 'e', barMaxWidth: 26, data: days.map((d) => d.heatConsumptionKwh), itemStyle: { color: COLORS.hot } },
        { name: tr('Hot water', 'Warm water'), type: 'bar', stack: 'e', barMaxWidth: 26, data: days.map((d) => d.dhwConsumptionKwh), itemStyle: { color: '#b0549a' } },
        { name: 'COP', type: 'line', yAxisIndex: 1, data: days.map((d) => d.cop), lineStyle: { color: COLORS.water, width: 2 }, itemStyle: { color: COLORS.water }, symbolSize: 5 },
      ],
    } as EOption;
  }, [days, tr]);

  const dd = useMemo<EOption>(() => {
    const b = baseOption();
    const x = days.map((d) => d.date.slice(5));
    return {
      ...b,
      xAxis: { ...(b.xAxis as object), type: 'category', data: x },
      yAxis: [
        { ...(b.yAxis as object), name: tr('degree days', 'graaddagen'), min: 0 },
        { ...(b.yAxis as object), name: tr('starts', 'starts'), position: 'right', min: 0, splitLine: { show: false } },
      ],
      series: [
        { name: tr('Degree days', 'Graaddagen'), type: 'bar', barMaxWidth: 26, data: days.map((d) => d.degreeDays), itemStyle: { color: COLORS.cold, opacity: 0.6 } },
        { name: tr('kWh per degree day', 'kWh per graaddag'), type: 'line', data: days.map((d) => d.kwhPerDegreeDay), lineStyle: { color: COLORS.hot }, itemStyle: { color: COLORS.hot }, symbolSize: 5 },
        { name: tr('Compressor starts', 'Compressorstarts'), type: 'line', yAxisIndex: 1, data: days.map((d) => d.compressorStarts), lineStyle: { color: COLORS.slate, type: 'dashed' }, itemStyle: { color: COLORS.slate }, symbolSize: 4 },
        { name: tr('Avg. RTC correction', 'Gem. RTC-correctie'), type: 'line', yAxisIndex: 0, data: days.map((d) => d.rtcAvgZ1), lineStyle: { color: COLORS.water, width: 1.5 }, itemStyle: { color: COLORS.water }, symbolSize: 4 },
      ],
    } as EOption;
  }, [days, tr]);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-[24px] font-semibold">{t('nav.charts')}</h1>
        <div className="inline-flex rounded-lg border b-line p-0.5" role="tablist" aria-label="Range">
          {RANGES.map((h) => (
            <button key={h} type="button" role="tab" aria-selected={h === hours} onClick={() => setHours(h)} className={cx('rounded-md px-3 py-1 text-[13.5px]', h === hours ? 'bg-[var(--line)] font-semibold' : 't-2')}>
              {h < 48 ? `${h} ${tr('h', 'u')}` : `${h / 24} ${tr('days', 'dagen')}`}
            </button>
          ))}
        </div>
      </div>
      <Section title={t('charts.temps')}>
        <div className="surface p-4">
          <Chart option={temps} />
        </div>
      </Section>
      <Section title={t('charts.compressor')} aside={<span className="t-3 text-[13px]">{tr('Blue bands: defrost', 'Blauwe banden: defrost')}</span>}>
        <div className="surface p-4">
          <Chart option={comp} />
        </div>
      </Section>
      <Section title={t('charts.power')}>
        <div className="surface p-4">
          <Chart option={power} height={240} />
        </div>
      </Section>
      <div className="grid gap-x-6 lg:grid-cols-2">
        <Section title={t('charts.daily')}>
          <div className="surface p-4">
            <Chart option={daily} height={260} />
          </div>
        </Section>
        <Section title={t('charts.dd')}>
          <div className="surface p-4">
            <Chart option={dd} height={260} />
          </div>
        </Section>
      </div>
    </div>
  );
}
