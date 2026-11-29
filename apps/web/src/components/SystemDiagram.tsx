import type { HeatPumpState, Inputs } from '@openclima/core';
import { useEffect, useState } from 'react';
import { useLang, useT } from '../i18n';

/** Water temperature to colour: blue when cold, cyan, amber around 35 °C, orange and red when hot. */
export function tempColor(t: number | undefined): string {
  if (t === undefined || !Number.isFinite(t)) return 'var(--ink-3)';
  const stops: [number, [number, number, number]][] = [
    [16, [96, 165, 250]],
    [26, [34, 211, 238]],
    [34, [251, 191, 36]],
    [44, [251, 146, 60]],
    [56, [248, 113, 113]],
  ];
  if (t <= stops[0]![0]) return rgb(stops[0]![1]);
  for (let i = 0; i < stops.length - 1; i++) {
    const [a, ca] = stops[i]!;
    const [b, cb] = stops[i + 1]!;
    if (t <= b) {
      const f = (t - a) / (b - a);
      return rgb([0, 1, 2].map((k) => Math.round(ca[k]! + f * (cb[k]! - ca[k]!))) as [number, number, number]);
    }
  }
  return rgb(stops[stops.length - 1]![1]);
}
const rgb = (c: [number, number, number]) => `rgb(${c[0]} ${c[1]} ${c[2]})`;

function useWide() {
  const q = '(min-width: 760px)';
  const [wide, setWide] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q);
    const f = () => setWide(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return wide;
}

let LOC = 'nl-NL';
const f1 = (v?: number) => (v === undefined || !Number.isFinite(v) ? '–' : v.toLocaleString(LOC, { minimumFractionDigits: 1, maximumFractionDigits: 1 }));
const f0 = (v?: number) => (v === undefined || !Number.isFinite(v) ? '–' : Math.round(v).toString());

/**
 * The heat pump as a live system: outside air, the unit with its
 * compressor, the water loop coloured by temperature, and where the heat
 * goes (rooms or hot water tank).
 */
export function SystemDiagram({ hp, inputs }: { hp: HeatPumpState; inputs: Inputs }) {
  const t = useT();
  LOC = useLang() === 'nl' ? 'nl-NL' : 'en-GB';
  const wide = useWide();
  const hz = hp.compressorHz ?? 0;
  const flowing = (hp.pumpFlow ?? 0) > 0.5;
  const toDhw = hp.valve === 'dhw';
  const outside = inputs.outsideTemp.value ?? hp.outsideTemp;
  const flowC = tempColor(hp.outletTemp);
  const retC = tempColor(hp.inletTemp);
  const status = hp.power === false ? t('home.off') : hp.defrosting ? t('home.defrost') : hz > 0 ? (toDhw ? t('home.dhwMode') : t('home.compressor')) : t('home.standby');
  const dhwFill = hp.dhwTemp !== undefined && hp.dhwTarget ? Math.max(0.08, Math.min(1, (hp.dhwTemp - 20) / Math.max(1, hp.dhwTarget - 20))) : 0;
  const room1 = inputs.roomTemp.z1.value;
  const room2 = hp.activeZones === 'both' || hp.activeZones === 'z2' ? inputs.roomTemp.z2.value : undefined;

  // Compressor gauge: 0..80 Hz on a 270° arc
  const R = 46;
  const arc = (frac: number) => {
    const a0 = (135 * Math.PI) / 180;
    const a1 = a0 + frac * ((270 * Math.PI) / 180);
    const p = (a: number) => [Math.cos(a) * R, Math.sin(a) * R];
    const [x0, y0] = p(a0);
    const [x1, y1] = p(a1);
    return `M ${x0} ${y0} A ${R} ${R} 0 ${frac > 2 / 3 ? 1 : 0} 1 ${x1} ${y1}`;
  };
  const hzFrac = Math.min(1, hz / 80);

  type P2 = [number, number];
  const L: { w: number; h: number; outside: P2; unit: P2; pipeX0: number; pipeX1: number; flowY: number; retY: number; house: P2; tank: P2 } = wide
    ? { w: 780, h: 300, outside: [60, 150], unit: [228, 150], pipeX0: 298, pipeX1: 522, flowY: 112, retY: 188, house: [700, 88], tank: [700, 222] }
    : { w: 380, h: 560, outside: [70, 70], unit: [190, 190], pipeX0: 0, pipeX1: 0, flowY: 0, retY: 0, house: [100, 455], tank: [290, 462] };

  const unit = (
    <g transform={`translate(${L.unit[0]} ${L.unit[1]})`}>
      <rect x={-64} y={-70} width={128} height={140} rx={22} fill="var(--panel-2)" stroke="var(--line-2)" strokeWidth={1} />
      <path d={arc(1)} fill="none" stroke="var(--panel-3)" strokeWidth={7} strokeLinecap="round" />
      {hz > 0 && <path d={arc(hzFrac)} fill="none" stroke={hp.defrosting ? 'var(--color-outside)' : 'var(--color-comp)'} strokeWidth={14} strokeLinecap="round" filter="url(#oc-blur)" style={{ opacity: 'calc(0.55 * var(--glow))' }} />}
      {hz > 0 && <path d={arc(hzFrac)} fill="none" stroke={hp.defrosting ? 'var(--color-outside)' : 'var(--color-comp)'} strokeWidth={7} strokeLinecap="round" />}
      <text textAnchor="middle" y={6} className="num" fontSize={32} fontWeight={800} fill="var(--ink)" letterSpacing={-1}>
        {hz}
      </text>
      <text textAnchor="middle" y={26} fontSize={12} fontWeight={600} fill="var(--ink-3)">
        Hz
      </text>
      <text textAnchor="middle" y={92} fontSize={13.5} fontWeight={700} fill="var(--ink-2)">
        {status}
      </text>
    </g>
  );

  const outsideEl = (
    <g transform={`translate(${L.outside[0]} ${L.outside[1]})`}>
      <text textAnchor="middle" className="num" fontSize={38} fontWeight={800} fill="var(--color-outside)">
        {f1(outside)}°
      </text>
      <text textAnchor="middle" y={22} fontSize={13} fontWeight={600} fill="var(--ink-3)">
        {t('home.outside')}
      </text>
    </g>
  );

  const house = (x: number, y: number) => (
    <g transform={`translate(${x} ${y})`} opacity={toDhw ? 0.45 : 1}>
      <path d="M -52 8 L 0 -38 L 52 8 L 52 58 L -52 58 Z" fill="var(--panel-2)" stroke={toDhw ? 'var(--line-2)' : 'var(--color-room)'} strokeWidth={2} strokeLinejoin="round" />
      <text textAnchor="middle" y={room2 !== undefined ? 26 : 36} className="num" fontSize={room2 !== undefined ? 20 : 26} fontWeight={800} fill="var(--ink)">
        {f1(room1)}°
      </text>
      {room2 !== undefined && (
        <text textAnchor="middle" y={48} className="num" fontSize={16} fontWeight={700} fill="var(--ink-2)">
          {f1(room2)}°
        </text>
      )}
      <text textAnchor="middle" y={78} fontSize={13} fontWeight={600} fill="var(--ink-3)">
        {t('zone.room')}
      </text>
    </g>
  );

  const tank = (x: number, y: number) =>
    hp.dhwInstalled === false ? null : (
      <g transform={`translate(${x} ${y})`} opacity={toDhw ? 1 : 0.75}>
        <clipPath id="tankclip">
          <rect x={-26} y={-34} width={52} height={76} rx={20} />
        </clipPath>
        <rect x={-26} y={-34} width={52} height={76} rx={20} fill="var(--panel-2)" stroke={toDhw ? 'var(--color-dhw)' : 'var(--line-2)'} strokeWidth={2} />
        <rect clipPath="url(#tankclip)" x={-26} y={42 - 76 * dhwFill} width={52} height={76 * dhwFill} fill="var(--color-dhw)" opacity={0.28} />
        <text textAnchor="middle" y={10} className="num" fontSize={19} fontWeight={800} fill="var(--ink)">
          {f0(hp.dhwTemp)}°
        </text>
        <text textAnchor="middle" y={62} fontSize={13} fontWeight={600} fill="var(--ink-3)">
          {t('dhw.tank')} · {f0(hp.dhwTarget)}°
        </text>
      </g>
    );

  if (wide) {
    const xh = L.house[0] - 56;
    const pipe = (y: number, color: string, label: string, value: string, below: boolean) => (
      <g>
        <path d={`M ${L.pipeX0} ${y} H ${L.pipeX1}`} stroke={color} strokeWidth={12} strokeLinecap="round" fill="none" filter="url(#oc-blur)" style={{ opacity: 'calc(0.5 * var(--glow))' }} />
        <path d={`M ${L.pipeX0} ${y} H ${L.pipeX1}`} stroke={color} strokeWidth={6} strokeLinecap="round" fill="none" />
        {flowing && <path className="pipe-flow" d={below ? `M ${L.pipeX1} ${y} H ${L.pipeX0}` : `M ${L.pipeX0} ${y} H ${L.pipeX1}`} stroke="white" strokeOpacity={0.6} strokeWidth={2} fill="none" />}
        <text x={(L.pipeX0 + L.pipeX1) / 2} y={below ? y + 28 : y - 16} textAnchor="middle" fontSize={13} fontWeight={600} fill="var(--ink-3)">
          {label}{' '}
          <tspan className="num" fontSize={20} fontWeight={800} fill="var(--ink)">
            {value}°
          </tspan>
        </text>
      </g>
    );
    return (
      <svg viewBox={`0 0 ${L.w} ${L.h}`} className="h-auto w-full" role="img" aria-label="Heat pump system">
        <defs><filter id="oc-blur" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="5" /></filter></defs>
        {outsideEl}
        <path d={`M 112 150 H 158`} stroke="var(--line-2)" strokeWidth={2} strokeDasharray="2 7" strokeLinecap="round" />
        {unit}
        {pipe(L.flowY, flowC, t('home.flow'), f1(hp.outletTemp), false)}
        {pipe(L.retY, retC, t('home.return'), f1(hp.inletTemp), true)}
        <text x={L.pipeX0 + 6} y={150 + 5} fontSize={13} fontWeight={600} fill="var(--ink-3)">
          {t('home.target')}{' '}
          <tspan className="num" fontWeight={800} fill="var(--ink-2)">
            {f0(hp.mainTargetTemp)}°
          </tspan>
        </text>
        {/* branches */}
        <path d={`M ${L.pipeX1} ${L.flowY} C ${L.pipeX1 + 60} ${L.flowY}, ${xh - 60} ${L.house[1] + 30}, ${xh} ${L.house[1] + 30}`} stroke={toDhw ? 'var(--line-2)' : flowC} strokeWidth={4} fill="none" />
        <path d={`M ${L.pipeX1} ${L.flowY} C ${L.pipeX1 + 60} ${L.flowY}, ${L.tank[0] - 90} ${L.tank[1] + 4}, ${L.tank[0] - 28} ${L.tank[1] + 4}`} stroke={toDhw ? flowC : 'var(--line-2)'} strokeWidth={4} fill="none" />
        {house(L.house[0], L.house[1])}
        {tank(L.tank[0], L.tank[1])}
      </svg>
    );
  }

  // Narrow: vertical layout
  return (
    <svg viewBox={`0 0 ${L.w} ${L.h}`} className="h-auto w-full" role="img" aria-label="Heat pump system">
      <defs><filter id="oc-blur" x="-20%" y="-50%" width="140%" height="200%"><feGaussianBlur stdDeviation="5" /></filter></defs>
      {outsideEl}
      {unit}
      <path d="M 165 300 V 365" stroke={flowC} strokeWidth={6} strokeLinecap="round" />
      <path d="M 215 300 V 365" stroke={retC} strokeWidth={6} strokeLinecap="round" />
      {flowing && <path className="pipe-flow" d="M 165 300 V 365" stroke="white" strokeOpacity={0.6} strokeWidth={2} />}
      <text x={150} y={340} textAnchor="end" fontSize={12} fontWeight={600} fill="var(--ink-3)">
        {t('home.flow')}{' '}
        <tspan className="num" fontSize={18} fontWeight={800} fill="var(--ink)">
          {f1(hp.outletTemp)}°
        </tspan>
      </text>
      <text x={230} y={340} fontSize={12} fontWeight={600} fill="var(--ink-3)">
        <tspan className="num" fontSize={18} fontWeight={800} fill="var(--ink)">
          {f1(hp.inletTemp)}°
        </tspan>{' '}
        {t('home.return')}
      </text>
      <path d="M 165 365 C 165 385, 100 380, 100 410" stroke={toDhw ? 'var(--line-2)' : flowC} strokeWidth={4} fill="none" />
      <path d="M 165 365 C 165 385, 290 380, 290 420" stroke={toDhw ? flowC : 'var(--line-2)'} strokeWidth={4} fill="none" />
      {house(L.house[0], L.house[1])}
      {tank(L.tank[0], L.tank[1])}
      <text x={310} y={80} textAnchor="middle" fontSize={12} fontWeight={600} fill="var(--ink-3)">
        {t('home.target')}
      </text>
      <text x={310} y={60} textAnchor="middle" className="num" fontSize={24} fontWeight={800} fill="var(--ink-2)">
        {f0(hp.mainTargetTemp)}°
      </text>
    </svg>
  );
}
