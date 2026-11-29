import { BarChart, LineChart, ScatterChart } from 'echarts/charts';
import { AxisPointerComponent, DataZoomComponent, GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLang, type Lang } from '../i18n';
import { cx } from './ui';

echarts.use([LineChart, BarChart, ScatterChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkAreaComponent, MarkLineComponent, AxisPointerComponent, CanvasRenderer]);

export type EOption = echarts.EChartsCoreOption;
type Pt = [number, number];

/* ---------------------------------------------------------------- palette */

const VARS = ['ink', 'ink-2', 'ink-3', 'line', 'line-2', 'panel', 'panel-2', 'panel-3'] as const;
const COLS = ['power', 'heat', 'flow', 'return', 'room', 'outside', 'dhw', 'gain', 'comp', 'soft', 'alert', 'accent'] as const;
export type Palette = Record<(typeof COLS)[number] | 'ink' | 'ink2' | 'ink3' | 'line' | 'line2' | 'panel' | 'panel2' | 'panel3', string> & { dark: boolean };

function readPalette(): Palette {
  const cs = getComputedStyle(document.documentElement);
  const v = (n: string) => cs.getPropertyValue(n).trim() || '#888';
  const p = { dark: !document.documentElement.classList.contains('light') } as Palette;
  for (const k of VARS) (p as unknown as Record<string, string>)[k.replace('-', '')] = v(`--${k}`);
  for (const k of COLS) p[k] = v(`--color-${k}`);
  return p;
}

/** Colours resolved from CSS, refreshed when the theme changes. */
export function usePalette(): Palette {
  const [p, setP] = useState(readPalette);
  useEffect(() => {
    const mo = new MutationObserver(() => setP(readPalette()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => mo.disconnect();
  }, []);
  return p;
}

const alpha = (hex: string, a: number) => {
  const h = hex.replace('#', '');
  if (h.length !== 6) return hex;
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
};

/* ---------------------------------------------------------- formatting */

const loc = (lang: Lang) => (lang === 'nl' ? 'nl-NL' : 'en-GB');
/** Axis numbers: no forced decimals. */
const ax = (v: number, lang: Lang) => v.toLocaleString(loc(lang), { maximumFractionDigits: Math.abs(v) < 1 && v !== 0 ? 2 : 1 });
export function num(v: unknown, lang: Lang, digits = 1): string {
  if (typeof v !== 'number' || !Number.isFinite(v)) return '–';
  return v.toLocaleString(loc(lang), { maximumFractionDigits: digits, minimumFractionDigits: Math.abs(v) >= 100 ? 0 : Math.min(digits, 1) });
}

function timeLabel(ts: number, span: number, lang: Lang): string {
  const d = new Date(ts);
  if (span > 2.5 * 86_400_000) {
    if (d.getHours() === 0 && d.getMinutes() === 0) return d.toLocaleDateString(loc(lang), { weekday: span < 9 * 86_400_000 ? 'short' : undefined, day: 'numeric', month: span < 9 * 86_400_000 ? undefined : 'short' });
    return d.toLocaleTimeString(loc(lang), { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleTimeString(loc(lang), { hour: '2-digit', minute: '2-digit' });
}

/* -------------------------------------------------------------- series */

export interface SeriesDef {
  name: string;
  data: Pt[] | undefined;
  color: string;
  unit: string;
  kind?: 'area' | 'line';
  axis?: 0 | 1;
  dashed?: boolean;
  step?: boolean;
  width?: number;
  digits?: number;
}

/** Break the line where samples are missing (server down, no data). */
function withGaps(data: Pt[] | undefined): (Pt | [number, null])[] {
  if (!data || data.length < 3) return data ?? [];
  const steps = data.slice(1).map((d, i) => d[0] - data[i]![0]).sort((a, b) => a - b);
  const median = steps[Math.floor(steps.length / 2)] ?? 60_000;
  const limit = Math.max(5 * 60_000, median * 3);
  const out: (Pt | [number, null])[] = [data[0]!];
  for (let i = 1; i < data.length; i++) {
    if (data[i]![0] - data[i - 1]![0] > limit) out.push([data[i - 1]![0] + median, null]);
    out.push(data[i]!);
  }
  return out;
}

function buildSeries(s: SeriesDef, p: Palette) {
  const glow = p.dark ? { shadowColor: alpha(s.color, 0.7), shadowBlur: 10 } : {};
  return {
    name: s.name,
    type: 'line',
    data: withGaps(s.data),
    yAxisIndex: s.axis ?? 0,
    showSymbol: false,
    symbol: 'circle',
    symbolSize: 7,
    sampling: 'lttb',
    smooth: s.step ? false : 0.2,
    step: s.step ? 'end' : undefined,
    connectNulls: false,
    lineStyle: { width: s.width ?? (s.kind === 'area' ? 2.2 : 1.8), color: s.color, type: s.dashed ? [5, 4] : 'solid', ...(s.dashed ? {} : glow) },
    itemStyle: { color: s.color, borderColor: p.panel, borderWidth: 2 },
    emphasis: { focus: 'none', lineStyle: { width: (s.width ?? 2) + 0.6 } },
    areaStyle:
      s.kind === 'area'
        ? {
            color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
              { offset: 0, color: alpha(s.color, p.dark ? 0.38 : 0.24) },
              { offset: 1, color: alpha(s.color, 0) },
            ]),
          }
        : undefined,
  };
}

function tooltipBox(p: Palette) {
  return {
    backgroundColor: alpha(p.panel3.length === 7 ? p.panel3 : '#202024', 0.96),
    borderColor: p.line2,
    borderWidth: 1,
    padding: [10, 12],
    extraCssText: 'border-radius:12px;box-shadow:0 12px 32px rgba(0,0,0,.45);backdrop-filter:blur(6px);',
    textStyle: { color: p.ink, fontSize: 12.5, fontFamily: 'Manrope Variable, system-ui, sans-serif' },
  };
}

function row(color: string, name: string, value: string, p: Palette, dashed?: boolean) {
  const mark = dashed
    ? `<span style="display:inline-block;width:10px;height:0;border-top:2px dashed ${color};margin-right:8px;vertical-align:middle"></span>`
    : `<span style="display:inline-block;width:8px;height:8px;border-radius:9px;background:${color};margin-right:9px;box-shadow:0 0 6px ${color}"></span>`;
  return `<div style="display:flex;align-items:center;justify-content:space-between;gap:18px;line-height:1.75"><span style="color:${p.ink2}">${mark}${name}</span><b style="font-variant-numeric:tabular-nums;font-weight:700">${value}</b></div>`;
}

export interface TimeChartOpts {
  series: SeriesDef[];
  from: number;
  to: number;
  lang: Lang;
  legend?: boolean;
  zoom?: boolean;
  /** Second axis (left) for series with axis: 1. */
  axis2?: { unit: string; min?: number };
  axis1?: { unit: string; min?: number; max?: number };
  bands?: [number, number][];
  bandLabel?: string;
  grid?: { top?: number; bottom?: number };
}

/** A time-based chart: synced crosshair, zoom by scroll, pinch or drag, unit-aware tooltip. */
export function timeChart(p: Palette, o: TimeChartOpts): EOption {
  const span = o.to - o.from;
  const units = new Map(o.series.map((s) => [s.name, s]));
  const axisBase = {
    type: 'value',
    scale: true,
    splitNumber: 4,
    axisLine: { show: false },
    axisTick: { show: false },
  };
  const yAxis: unknown[] = [
    {
      ...axisBase,
      position: 'right',
      min: o.axis1?.min,
      max: o.axis1?.max,
      axisLabel: { color: p.ink3, fontSize: 11.5, margin: 10, formatter: (v: number) => `${ax(v, o.lang)}${o.axis1?.unit ?? ''}` },
      splitLine: { lineStyle: { color: p.line, type: [3, 4] } },
    },
  ];
  if (o.axis2)
    yAxis.push({
      ...axisBase,
      position: 'left',
      min: o.axis2.min,
      axisLabel: { color: p.ink3, fontSize: 11.5, margin: 10, formatter: (v: number) => `${ax(v, o.lang)}${o.axis2?.unit ?? ''}` },
      splitLine: { show: false },
    });
  const series: unknown[] = o.series.map((s) => buildSeries(s, p));
  if (o.bands?.length && series[0])
    (series[0] as Record<string, unknown>).markArea = {
      silent: true,
      itemStyle: { color: alpha(p.outside.length === 7 ? p.outside : '#60a5fa', 0.13) },
      label: { show: false },
      data: o.bands.map(([a, b]) => [{ xAxis: a, name: o.bandLabel }, { xAxis: b }]),
    };
  const top = o.grid?.top ?? (o.legend ? 42 : 14);
  const bottom = o.grid?.bottom ?? (o.zoom ? 58 : 28);
  return {
    animation: false,
    textStyle: { fontFamily: 'Manrope Variable, system-ui, sans-serif' },
    grid: { left: o.axis2 ? 46 : 6, right: 54, top, bottom },
    legend: o.legend
      ? {
          type: 'scroll',
          top: 0,
          left: 0,
          right: o.zoom ? 140 : 0,
          pageIconColor: p.ink2,
          pageIconInactiveColor: p.line2,
          pageIconSize: 10,
          pageTextStyle: { color: p.ink3, fontSize: 11 },
          icon: 'roundRect',
          itemWidth: 12,
          itemHeight: 4,
          itemGap: 18,
          textStyle: { color: p.ink2, fontSize: 12.5, fontWeight: 600 },
          inactiveColor: p.line2,
        }
      : { show: false },
    tooltip: {
      trigger: 'axis',
      confine: true,
      ...tooltipBox(p),
      axisPointer: { type: 'line', lineStyle: { color: p.ink3, width: 1, type: 'solid' }, label: { show: false } },
      formatter: (params: { seriesName: string; value: Pt; color: string }[]) => {
        if (!params.length) return '';
        const ts = params[0]!.value[0];
        const d = new Date(ts);
        const head = d.toLocaleString(loc(o.lang), { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        const rows = params
          .filter((x) => x.value && typeof x.value[1] === 'number' && units.has(x.seriesName))
          .map((x) => {
            const s = units.get(x.seriesName);
            return row(s?.color ?? x.color, x.seriesName, `${num(x.value[1], o.lang, s?.digits ?? 1)} ${s?.unit ?? ''}`, p, s?.dashed);
          })
          .join('');
        return `<div style="color:${p.ink3};font-size:11.5px;font-weight:600;margin-bottom:4px">${head}</div>${rows}`;
      },
    },
    xAxis: {
      type: 'time',
      min: o.from,
      max: o.to,
      axisLine: { show: true, lineStyle: { color: p.line } },
      axisTick: { show: false },
      axisLabel: { color: p.ink3, fontSize: 11.5, hideOverlap: true, margin: 12, formatter: (v: number) => timeLabel(v, span, o.lang) },
      splitLine: { show: false },
      axisPointer: { snap: false },
    },
    yAxis,
    dataZoom: o.zoom
      ? [
          { type: 'inside', xAxisIndex: 0, filterMode: 'none', zoomOnMouseWheel: 'ctrl', moveOnMouseWheel: 'shift', moveOnMouseMove: false, preventDefaultMouseMove: false },
          {
            type: 'slider',
            xAxisIndex: 0,
            filterMode: 'none',
            height: 22,
            bottom: 6,
            borderColor: 'transparent',
            backgroundColor: p.panel2,
            fillerColor: alpha(p.accent.length === 7 ? p.accent : '#22d3ee', 0.12),
            showDataShadow: false,
            handleIcon: 'path://M-3,-9 h6 a3,3 0 0 1 3,3 v12 a3,3 0 0 1 -3,3 h-6 a3,3 0 0 1 -3,-3 v-12 a3,3 0 0 1 3,-3 z',
            handleSize: '100%',
            handleStyle: { color: p.ink2, borderColor: 'transparent' },
            moveHandleSize: 0,
            textStyle: { color: p.ink3, fontSize: 11 },
            labelFormatter: (v: number) => timeLabel(v, 0, o.lang),
            brushSelect: false,
          },
        ]
      : [],
    series,
  };
}

/** Bars per day (category axis). */
export function dayBars(
  p: Palette,
  o: { lang: Lang; dates: string[]; bars: { name: string; data: (number | null)[]; color: string; unit: string; stack?: string }[]; lines?: { name: string; data: (number | null)[]; color: string; unit: string; axis?: 0 | 1; digits?: number }[]; axis2?: { unit: string }; legend?: boolean; unit: string },
): EOption {
  const cats = o.dates.map((d) => new Date(`${d}T12:00:00`).toLocaleDateString(loc(o.lang), o.dates.length <= 8 ? { weekday: 'short', day: 'numeric' } : { day: 'numeric' }));
  const units = new Map<string, { unit: string; color: string; digits?: number }>([...o.bars.map((b) => [b.name, b] as const), ...(o.lines ?? []).map((l) => [l.name, l] as const)]);
  const lastIdx = o.bars.length - 1;
  return {
    animation: false,
    textStyle: { fontFamily: 'Manrope Variable, system-ui, sans-serif' },
    grid: { left: o.axis2 ? 46 : 6, right: 54, top: o.legend ? 44 : 14, bottom: 28 },
    legend: o.legend ? { type: 'scroll', pageIconColor: p.ink2, pageIconInactiveColor: p.line2, pageIconSize: 10, pageTextStyle: { color: p.ink3, fontSize: 11 }, top: 0, left: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 4, itemGap: 18, textStyle: { color: p.ink2, fontSize: 12.5, fontWeight: 600 }, inactiveColor: p.line2 } : { show: false },
    tooltip: {
      trigger: 'axis',
      confine: true,
      ...tooltipBox(p),
      axisPointer: { type: 'shadow', shadowStyle: { color: alpha(p.ink3.length === 7 ? p.ink3 : '#75757e', 0.12) } },
      formatter: (params: { seriesName: string; value: number | null; dataIndex: number; color: string }[]) => {
        const i = params[0]?.dataIndex ?? 0;
        const head = new Date(`${o.dates[i]}T12:00:00`).toLocaleDateString(loc(o.lang), { weekday: 'long', day: 'numeric', month: 'long' });
        return `<div style="color:${p.ink3};font-size:11.5px;font-weight:600;margin-bottom:4px">${head}</div>${params
          .map((x) => {
            const u = units.get(x.seriesName);
            return row(u?.color ?? x.color, x.seriesName, x.value === null || x.value === undefined ? '–' : `${num(x.value, o.lang, u?.digits ?? 1)} ${u?.unit ?? ''}`, p);
          })
          .join('')}`;
      },
    },
    xAxis: { type: 'category', data: cats, axisLine: { lineStyle: { color: p.line } }, axisTick: { show: false }, axisLabel: { color: p.ink3, fontSize: 11.5, hideOverlap: true, margin: 12 } },
    yAxis: [
      { type: 'value', position: 'right', min: 0, splitNumber: 4, axisLabel: { color: p.ink3, fontSize: 11.5, formatter: (v: number) => `${ax(v, o.lang)}${o.unit}` }, splitLine: { lineStyle: { color: p.line, type: [3, 4] } } },
      ...(o.axis2 ? [{ type: 'value', position: 'left', min: 0, splitNumber: 4, axisLabel: { color: p.ink3, fontSize: 11.5, formatter: (v: number) => `${ax(v, o.lang)}${o.axis2?.unit ?? ''}` }, splitLine: { show: false } }] : []),
    ],
    series: [
      ...o.bars.map((b, i) => ({
        name: b.name,
        type: 'bar',
        stack: b.stack,
        data: b.data,
        barMaxWidth: 26,
        barCategoryGap: '34%',
        itemStyle: { color: b.color, borderRadius: !b.stack || i === lastIdx ? [6, 6, 2, 2] : 0, ...(p.dark ? { shadowColor: alpha(b.color, 0.5), shadowBlur: 10 } : {}) },
        emphasis: { itemStyle: { color: b.color } },
      })),
      ...(o.lines ?? []).map((l) => ({
        name: l.name,
        type: 'line',
        yAxisIndex: l.axis ?? 0,
        data: l.data,
        smooth: 0.2,
        symbol: 'circle',
        symbolSize: 7,
        lineStyle: { color: l.color, width: 2, ...(p.dark ? { shadowColor: alpha(l.color, 0.7), shadowBlur: 8 } : {}) },
        itemStyle: { color: l.color, borderColor: p.panel, borderWidth: 2 },
      })),
    ],
  };
}

/** Small chart without axes for cards: a line with a soft fill and a tooltip. */
export function spark(p: Palette, o: { data: Pt[] | undefined; color: string; unit: string; lang: Lang; from: number; to: number; target?: Pt[]; targetName?: string; name: string; digits?: number }): EOption {
  const series: SeriesDef[] = [{ name: o.name, data: o.data, color: o.color, unit: o.unit, kind: 'area', digits: o.digits }];
  if (o.target) series.push({ name: o.targetName ?? '', data: o.target, color: p.ink3, unit: o.unit, dashed: true, width: 1.3, step: true });
  // Start where the data starts when there is less history than the window.
  const first = o.data?.[0]?.[0];
  const from = first !== undefined && first > o.from ? first : o.from;
  const base = timeChart(p, { series, from, to: o.to, lang: o.lang, grid: { top: 6, bottom: 6 } }) as Record<string, unknown>;
  return {
    ...base,
    grid: { left: 0, right: 0, top: 6, bottom: 4 },
    xAxis: { ...(base.xAxis as object), show: false },
    yAxis: { type: 'value', scale: true, show: false },
  };
}

/* ------------------------------------------------------------ component */

export function Chart({ option, height = 220, className, group }: { option: EOption; height?: number; className?: string; group?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  const [zoomed, setZoomed] = useState(false);
  const [sel, setSel] = useState<[number, number] | null>(null);
  const zoomable = useRef(false);
  zoomable.current = Array.isArray((option as { dataZoom?: unknown[] }).dataZoom) && ((option as { dataZoom: unknown[] }).dataZoom.length > 0);
  const lang = useLang();
  useEffect(() => {
    if (!el.current) return;
    const c = echarts.init(el.current, undefined, { renderer: 'canvas' });
    inst.current = c;
    if (group) {
      c.group = group;
      echarts.connect(group);
    }
    c.on('datazoom', () => {
      const dz = (c.getOption() as { dataZoom?: { start?: number; end?: number }[] }).dataZoom?.[0];
      setZoomed(!!dz && ((dz.start ?? 0) > 0.5 || (dz.end ?? 100) < 99.5));
    });
    // Drag across the plot to zoom into that stretch (mouse only; touch uses pinch).
    if (window.matchMedia('(pointer: fine)').matches) {
      const zr = c.getZr();
      let sx: number | null = null;
      zr.on('mousedown', (e) => {
        if (zoomable.current && c.containPixel({ gridIndex: 0 }, [e.offsetX, e.offsetY])) sx = e.offsetX;
      });
      zr.on('mousemove', (e) => {
        if (sx !== null && Math.abs(e.offsetX - sx) > 4) setSel([Math.min(sx, e.offsetX), Math.max(sx, e.offsetX)]);
      });
      const end = (e: { offsetX: number }) => {
        if (sx !== null && Math.abs(e.offsetX - sx) > 8) {
          const a = c.convertFromPixel({ xAxisIndex: 0 }, Math.min(sx, e.offsetX)) as unknown as number;
          const b = c.convertFromPixel({ xAxisIndex: 0 }, Math.max(sx, e.offsetX)) as unknown as number;
          c.dispatchAction({ type: 'dataZoom', startValue: a, endValue: b });
          setZoomed(true);
        }
        sx = null;
        setSel(null);
      };
      zr.on('mouseup', end);
      zr.on('globalout', () => {
        sx = null;
        setSel(null);
      });
    }
    const ro = new ResizeObserver(() => c.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      c.dispose();
      inst.current = null;
    };
  }, [group]);
  useEffect(() => {
    const c = inst.current;
    if (!c) return;
    const dz = (c.getOption() as { dataZoom?: { start?: number; end?: number }[] } | undefined)?.dataZoom?.[0];
    c.setOption(option, { notMerge: true });
    // Keep the zoom window when live data refreshes.
    if (dz && zoomed) c.dispatchAction({ type: 'dataZoom', start: dz.start, end: dz.end });
  }, [option]);
  return (
    <div className={cx('relative', className)}>
      <div ref={el} style={{ height, width: '100%' }} className={zoomable.current ? 'cursor-crosshair' : undefined} />
      {sel && <div className="pointer-events-none absolute top-0 rounded-md border border-[var(--color-accent)] bg-[color-mix(in_srgb,var(--color-accent)_10%,transparent)]" style={{ left: sel[0], width: sel[1] - sel[0], height: height - 40 }} />}
      {zoomed && (
        <button
          type="button"
          onClick={() => {
            inst.current?.dispatchAction({ type: 'dataZoom', start: 0, end: 100 });
            setZoomed(false);
          }}
          className="absolute right-0 top-0 z-10 inline-flex h-7 items-center gap-1.5 rounded-full bg-[var(--panel-3)] px-3 text-[12px] font-bold t-ink shadow-lg hover:bg-[var(--line-2)]"
        >
          <RotateCcw size={13} strokeWidth={2.4} /> {lang === 'nl' ? 'Zoom resetten' : 'Reset zoom'}
        </button>
      )}
    </div>
  );
}
