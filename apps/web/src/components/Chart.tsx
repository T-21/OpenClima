import { BarChart, LineChart } from 'echarts/charts';
import { DataZoomComponent, GridComponent, LegendComponent, MarkAreaComponent, TooltipComponent } from 'echarts/components';
import * as echarts from 'echarts/core';
import { CanvasRenderer } from 'echarts/renderers';
import { useEffect, useRef } from 'react';

echarts.use([LineChart, BarChart, GridComponent, TooltipComponent, LegendComponent, DataZoomComponent, MarkAreaComponent, CanvasRenderer]);

export type EOption = echarts.EChartsCoreOption;

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || '#888';
}

/** Shared chart look: quiet axes, thin lines, readable tooltip. */
export function baseOption(): EOption {
  const ink3 = cssVar('--ink-3');
  const line = cssVar('--line');
  const panel = cssVar('--panel');
  const ink = cssVar('--ink');
  return {
    animation: false,
    textStyle: { fontFamily: 'Barlow, system-ui, sans-serif', color: ink3 },
    grid: { left: 48, right: 48, top: 62, bottom: 30, containLabel: false },
    legend: { top: 0, left: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 4, textStyle: { color: ink3, fontSize: 12.5 } },
    tooltip: {
      trigger: 'axis',
      backgroundColor: panel,
      borderColor: line,
      textStyle: { color: ink, fontSize: 13 },
      valueFormatter: (v: unknown) => (typeof v === 'number' ? (Math.round(v * 10) / 10).toString() : String(v ?? '–')),
    },
    xAxis: { type: 'time', axisLine: { lineStyle: { color: line } }, axisLabel: { color: ink3, hideOverlap: true }, splitLine: { show: false } },
    yAxis: { type: 'value', axisLabel: { color: ink3 }, splitLine: { lineStyle: { color: line, opacity: 0.6 } }, scale: true },
  };
}

export function Chart({ option, height = 280, className }: { option: EOption; height?: number; className?: string }) {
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

export const COLORS = {
  cold: '#3f86b5',
  warm: '#e3a13a',
  hot: '#d06b32',
  water: '#2c8c80',
  alert: '#c8553d',
  slate: '#7f8d92',
  violet: '#7d6bb3',
};
