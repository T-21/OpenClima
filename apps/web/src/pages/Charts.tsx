import { useMemo } from 'react';
import { area, baseOption, Chart, COLORS, line, type EOption } from '../components/Chart';
import { PeriodBar, sumSeries, useDays, useHistory, useRange, type Range } from '../components/period';
import { useLang, useT } from '../i18n';

function useTr() {
  const lang = useLang();
  return useMemo(() => (en: string, nl: string) => (lang === 'nl' ? nl : en), [lang]);
}

function xRange(range: Range) {
  return { min: range.from, max: range.live ? Date.now() : range.to };
}

function Card({ title, aside, children }: { title: string; aside?: string; children: React.ReactNode }) {
  return (
    <section className="surface px-5 pb-3 pt-4">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="text-[19px] font-bold">{title}</h2>
        {aside && <span className="t-3 text-[13px]">{aside}</span>}
      </div>
      {children}
    </section>
  );
}

const KEYS = 'outside,outlet,inlet,target,roomZ1,roomZ2,dhw,hz,setpointZ1,finalZ1,softStart,heatW,dhwW,heatProdW,dhwProdW,gridKw,defrost'.split(',');

export function ChartsPage() {
  const t = useT();
  const tr = useTr();
  const lang = useLang();
  const range = useRange(lang);
  const s = useHistory(KEYS, range);
  const days = useDays(range);

  const opts = useMemo(() => {
    const defrost: [{ xAxis: number }, { xAxis: number }][] = [];
    let start: number | undefined;
    for (const [ts, v] of s.defrost ?? []) {
      if (v >= 0.5 && start === undefined) start = ts;
      if (v < 0.5 && start !== undefined) {
        defrost.push([{ xAxis: start }, { xAxis: ts }]);
        start = undefined;
      }
    }
    const mark = { markArea: { silent: true, itemStyle: { color: 'rgba(59,130,246,0.2)' }, data: defrost } };
    const dashed = (c: string) => ({ lineStyle: { width: 1.4, type: 'dashed', color: c } });
    const b = baseOption({ legend: true });
    const bx = { ...(b.xAxis as object), ...xRange(range) };
    const by = b.yAxis as object;
    const unit = (formatter: string) => ({ ...((by as { axisLabel?: object }).axisLabel ?? {}), formatter });

    const temps = {
      ...b,
      xAxis: bx,
      yAxis: { ...by, axisLabel: unit('{value}°') },
      series: [
        line(tr('Outside', 'Buiten'), s.outside, COLORS.cold, mark),
        line(tr('Flow', 'Aanvoer'), s.outlet, COLORS.hot),
        line(tr('Return', 'Retour'), s.inlet, COLORS.heat),
        line(tr('Target', 'Doel'), s.target, COLORS.slate, dashed(COLORS.slate)),
        line(tr('Room', 'Kamer'), s.roomZ1, COLORS.water),
        ...(s.roomZ2?.length ? [line(tr('Room zone 2', 'Kamer zone 2'), s.roomZ2, COLORS.green)] : []),
        line(tr('Hot water', 'Warm water'), s.dhw, COLORS.pink, { lineStyle: { width: 1.4, color: COLORS.pink } }),
      ],
    } as EOption;

    const comp = {
      ...b,
      xAxis: bx,
      yAxis: [
        { ...by, position: 'left', min: 0, splitLine: { show: false }, axisLabel: unit('{value} Hz') },
        { ...by, axisLabel: unit('{value}°') },
      ],
      grid: { ...(b.grid as object), left: 52, right: 56 },
      series: [
        area('Compressor', s.hz, COLORS.water, mark),
        line(tr('Sent setpoint', 'Verstuurde setpoint'), s.setpointZ1, COLORS.heat, { yAxisIndex: 1, step: 'end', smooth: false }),
        line(tr('Calculated', 'Berekend'), s.finalZ1, COLORS.heat, { yAxisIndex: 1, ...dashed(COLORS.heat) }),
        line(tr('Flow', 'Aanvoer'), s.outlet, COLORS.hot, { yAxisIndex: 1 }),
        line('SoftStart', s.softStart, COLORS.power, { yAxisIndex: 1, step: 'end', smooth: false, lineStyle: { width: 1.4, color: COLORS.power } }),
      ],
    } as EOption;

    const grid = (s.gridKw ?? []).map(([x, v]) => [x, v * 1000] as [number, number]);
    const power = {
      ...b,
      xAxis: bx,
      series: [
        area(tr('Consumption', 'Verbruik'), sumSeries(s.heatW, s.dhwW), COLORS.power),
        area(tr('Heat delivered', 'Warmte geleverd'), sumSeries(s.heatProdW, s.dhwProdW), COLORS.heat),
        ...(grid.length ? [line(tr('Grid (+ import)', 'Net (+ afname)'), grid, COLORS.green, { lineStyle: { width: 1, color: COLORS.green } })] : []),
      ],
    } as EOption;

    const x = days.map((d) => d.date.slice(5));
    const cat = { ...(b.xAxis as object), type: 'category', data: x, min: undefined, max: undefined };
    const daily = {
      ...b,
      xAxis: cat,
      yAxis: [
        { ...by, min: 0, axisLabel: unit('{value} kWh') },
        { ...by, position: 'left', min: 0, splitLine: { show: false } },
      ],
      grid: { ...(b.grid as object), left: 52, right: 56 },
      series: [
        { name: tr('Heating', 'Verwarming'), type: 'bar', stack: 'e', barMaxWidth: 22, data: days.map((d) => d.heatConsumptionKwh), itemStyle: { color: COLORS.power } },
        { name: tr('Hot water', 'Warm water'), type: 'bar', stack: 'e', barMaxWidth: 22, data: days.map((d) => d.dhwConsumptionKwh), itemStyle: { color: COLORS.pink, borderRadius: [6, 6, 0, 0] } },
        { name: 'COP', type: 'line', yAxisIndex: 1, data: days.map((d) => d.cop), lineStyle: { color: COLORS.green, width: 2 }, itemStyle: { color: COLORS.green }, symbolSize: 6 },
      ],
    } as EOption;

    const dd = {
      ...b,
      xAxis: cat,
      yAxis: [
        { ...by, min: 0 },
        { ...by, position: 'left', min: 0, splitLine: { show: false } },
      ],
      grid: { ...(b.grid as object), left: 52, right: 56 },
      series: [
        { name: tr('Degree days', 'Graaddagen'), type: 'bar', barMaxWidth: 22, data: days.map((d) => d.degreeDays), itemStyle: { color: COLORS.cold, borderRadius: [6, 6, 0, 0] } },
        { name: tr('kWh per degree day', 'kWh per graaddag'), type: 'line', data: days.map((d) => d.kwhPerDegreeDay), lineStyle: { color: COLORS.heat }, itemStyle: { color: COLORS.heat }, symbolSize: 6 },
        { name: tr('Compressor starts', 'Compressorstarts'), type: 'line', yAxisIndex: 1, data: days.map((d) => d.compressorStarts), lineStyle: { color: COLORS.slate, type: 'dashed' }, itemStyle: { color: COLORS.slate }, symbolSize: 4 },
        { name: tr('Avg. RTC correction', 'Gem. RTC-correctie'), type: 'line', data: days.map((d) => d.rtcAvgZ1), lineStyle: { color: COLORS.water, width: 1.6 }, itemStyle: { color: COLORS.water }, symbolSize: 4 },
      ],
    } as EOption;
    return { temps, comp, power, daily, dd };
  }, [s, days, range, tr]);

  const multiDay = range.dates.length > 1;
  return (
    <div className="pb-40">
      <div className="t-3 text-[17px] font-semibold">{t('nav.charts')}</div>
      <h1 className="metric mb-5 text-[46px] md:text-[54px]">{range.title}</h1>
      <div className="grid gap-4 xl:grid-cols-2">
        <Card title={t('charts.temps')}>
          <Chart option={opts.temps} height={290} />
        </Card>
        <Card title={t('charts.compressor')} aside={tr('Blue bands: defrost', 'Blauwe banden: defrost')}>
          <Chart option={opts.comp} height={290} />
        </Card>
        <Card title={t('charts.power')}>
          <Chart option={opts.power} height={260} />
        </Card>
        {multiDay && (
          <>
            <Card title={t('charts.daily')}>
              <Chart option={opts.daily} height={260} />
            </Card>
            <Card title={t('charts.dd')}>
              <Chart option={opts.dd} height={260} />
            </Card>
          </>
        )}
      </div>
      <PeriodBar lang={lang} />
    </div>
  );
}
