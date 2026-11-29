import { BarChart, LineChart } from 'echarts/charts';
import { DataZoomComponent, GridComponent, LegendComponent, MarkAreaComponent, MarkLineComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { useEffect, useRef } from 'react';

echarts.use([LineChart, BarChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkAreaComponent, MarkLineComponent, CanvasRenderer]);

export type EOption = echarts.EChartsCoreOption;

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
}

export const COLORS = {
  power: '#8b5cf6',
  heat: '#f59e0b',
  hot: '#f97316',
  cold: '#3b82f6',
  green: '#22c55e',
  water: '#14b8a6',
  pink: '#ec4899',
  alert: '#ef4444',
  slate: '#8c8c93',
  // aliases used by older charts
  warm: '#f59e0b',
  violet: '#8b5cf6',
};

/** Shared look: no chart chrome, faint grid lines, values on the right. */
export function baseOption(opts: { legend?: boolean } = {}): EOption {
  const ink3 = cssVar('--ink-3');
  const line = cssVar('--line');
  const panel = cssVar('--panel-2');
  const ink = cssVar('--ink');
  return {
    animation: false,
    textStyle: { fontFamily: 'Figtree Variable, system-ui, sans-serif', color: ink3 },
    grid: { left: 4, right: 52, top: opts.legend ? 40 : 12, bottom: 28, containLabel: false },
    legend: opts.legend
      ? { top: 0, left: 0, icon: 'circle', itemWidth: 8, itemHeight: 8, itemGap: 14, textStyle: { color: ink3, fontSize: 12.5 } }
      : { show: false },
    tooltip: {
      trigger: 'axis',
      backgroundColor: panel,
      borderWidth: 0,
      textStyle: { color: ink, fontSize: 13 },
      axisPointer: { lineStyle: { color: ink3, type: 'solid', opacity: 0.4 } },
      valueFormatter: (v: unknown) => (typeof v === 'number' ? (Math.round(v * 10) / 10).toString() : String(v ?? '–')),
    },
    xAxis: {
      type: 'time',
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: ink3, hideOverlap: true, fontSize: 12.5 },
      splitLine: { show: false },
    },
    yAxis: {
      type: 'value',
      position: 'right',
      axisLabel: { color: ink3, fontSize: 12.5 },
      splitLine: { lineStyle: { color: line } },
      splitNumber: 4,
      scale: true,
    },
  };
}

/** Line with a vertical gradient fill, as an area chart. */
export function area(name: string, data: [number, number][] | undefined, color: string, extra: Record<string, unknown> = {}) {
  return {
    name,
    type: 'line',
    data: data ?? [],
    showSymbol: false,
    smooth: 0.25,
    lineStyle: { width: 2.2, color },
    itemStyle: { color },
    areaStyle: {
      color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
        { offset: 0, color: `${color}cc` },
        { offset: 1, color: `${color}10` },
      ]),
    },
    ...extra,
  };
}

/** Plain line. */
export function line(name: string, data: [number, number][] | undefined, color: string, extra: Record<string, unknown> = {}) {
  return { name, type: 'line', data: data ?? [], showSymbol: false, smooth: 0.2, lineStyle: { width: 2, color }, itemStyle: { color }, ...extra };
}

export function Chart({ option, height = 220, className }: { option: EOption; height?: number; className?: string }) {
  const el = useRef<HTMLDivElement>(null);
  const inst = useRef<echarts.ECharts | null>(null);
  useEffect(() => {
    if (!el.current) return;
    inst.current = echarts.init(el.current, undefined, { renderer: 'canvas' });
    const ro = new ResizeObserver(() => inst.current?.resize());
    ro.observe(el.current);
    return () => {
      ro.disconnect();
      inst.current?.dispose();
      inst.current = null;
    };
  }, []);
  useEffect(() => {
    inst.current?.setOption(option, { notMerge: true });
  }, [option]);
  return <div ref={el} className={className} style={{ height, width: '100%' }} />;
}
