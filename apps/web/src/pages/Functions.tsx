import { rtcCorrection, type ZoneId } from '@openclima/core';
import { Download, Plus, Trash2, Upload } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { action, patchConfig, useStore, type Snapshot } from '../api';
import { Chart, num, usePalette, type EOption } from '../components/Chart';
import { ConfigForm, FieldRows, SaveBar, useDraft, type FieldDef } from '../components/form';
import { BackLink, ListItem, SplitView } from '../components/split';
import { Button, Card, cx, Dot, fmtL, NumberInput, PageHeader, Pill, Segmented, Stat, Toggle, useMedia } from '../components/ui';
import { stateLabel, useLang, useT, type Lang } from '../i18n';
import { activeZones, engineId, FUNCTIONS, fnEnabled, fnEnabledIn, fnStatus, GROUPS, type FnDef } from './functionDefs';
import { run, zoneName } from './Home';

function useTr() {
  const lang = useLang();
  return (en: string, nl: string) => (lang === 'nl' ? nl : en);
}

/* --------------------------------------------------------------- list */

function FnList({ s, selected }: { s: Snapshot; selected?: string }) {
  const t = useT();
  const zones = activeZones(s);
  return (
    <div className="grid gap-5">
      {GROUPS.map((g) => (
        <section key={g}>
          <h2 className="label mb-1.5 px-3">{t(`fn.group.${g}`)}</h2>
          <div className="grid gap-0.5">
            {FUNCTIONS.filter((f) => f.group === g).map((f) => {
              const on = fnEnabled(s, f);
              const st = fnStatus(s, f);
              const color = !on ? 'var(--line-2)' : st?.active ? 'var(--color-accent)' : st && !st.available ? 'var(--color-warn)' : 'var(--ink-3)';
              const sub = !on ? t('state.disabled') : f.zoned && zones.length > 1 ? zones.filter((z) => fnEnabledIn(s, f, z)).map((z) => zoneName(s, z)).join(', ') : st ? stateLabel(t, st.state) : t('state.ok');
              const canToggle = !f.zoned || zones.length === 1;
              return (
                <ListItem
                  key={f.id}
                  to={`/functions/${f.id}`}
                  active={selected === f.id}
                  title={t(f.title)}
                  sub={sub}
                  leading={<Dot color={color} />}
                  trailing={canToggle ? <Toggle size="sm" label={t(f.title)} checked={on} onChange={(v) => run(action('function', { id: engineId(f, zones[0]), on: v }), t)} /> : undefined}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------- detail */

function DetailHeader({ s, f, zone, setZone }: { s: Snapshot; f: FnDef; zone: ZoneId; setZone: (z: ZoneId) => void }) {
  const t = useT();
  const zones = activeZones(s);
  const on = fnEnabledIn(s, f, zone);
  const st = fnStatus(s, f, f.zoned ? zone : undefined);
  const tone = !on ? 'muted' : st?.active ? 'active' : st && !st.available ? 'warn' : 'neutral';
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 max-w-[62ch]">
          <div className="label mb-1">{t(`fn.group.${f.group}`)}</div>
          <h1 className="text-[26px] font-extrabold leading-tight tracking-[-0.03em] md:text-[30px]">{t(f.title)}</h1>
          <p className="t-2 mt-1.5 text-[14px]">{t(f.desc)}</p>
        </div>
        <div className="flex items-center gap-3">
          <Pill tone={tone}>{on ? (st ? stateLabel(t, st.state) : t('state.ok')) : t('state.disabled')}</Pill>
          <Toggle label={t(f.title)} checked={on} onChange={(v) => run(action('function', { id: engineId(f, zone), on: v }), t)} />
        </div>
      </div>
      {f.zoned && zones.length > 1 && (
        <div className="mt-4">
          <Segmented value={zone} onChange={setZone} options={zones.map((z) => ({ value: z, label: zoneName(s, z) }))} />
        </div>
      )}
    </Card>
  );
}

/* CCC ------------------------------------------------------------------ */

function cccOption(p: ReturnType<typeof usePalette>, lang: Lang, pts: { outside: number; water: number }[], now: { outside?: number; value?: number }, hpCurve: { outsideLow?: number; outsideHigh?: number; targetLow?: number; targetHigh?: number }, names: { ccc: string; hp: string; now: string }): EOption {
  const xs = pts.map((x) => x.outside);
  const lo = Math.min(-20, ...xs) - 2;
  const hi = Math.max(20, ...xs) + 2;
  const sorted = [...pts].sort((a, b) => a.outside - b.outside);
  const line = [[lo, sorted[0]?.water], ...sorted.map((x) => [x.outside, x.water]), [hi, sorted[sorted.length - 1]?.water]];
  const series: unknown[] = [
    {
      name: names.ccc,
      type: 'line',
      data: line,
      symbol: 'circle',
      symbolSize: (_: unknown, prm: { dataIndex: number }) => (prm.dataIndex === 0 || prm.dataIndex === line.length - 1 ? 0 : 9),
      lineStyle: { width: 2.6, color: p.flow, ...(p.dark ? { shadowColor: p.flow, shadowBlur: 10 } : {}) },
      itemStyle: { color: p.flow, borderColor: p.panel, borderWidth: 2 },
      areaStyle: { color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: `${p.flow}40` }, { offset: 1, color: `${p.flow}00` }] } },
    },
  ];
  if (hpCurve.outsideLow !== undefined && hpCurve.targetHigh !== undefined && hpCurve.outsideHigh !== undefined && hpCurve.targetLow !== undefined)
    series.push({
      name: names.hp,
      type: 'line',
      symbol: 'none',
      data: [
        [lo, hpCurve.targetHigh],
        [hpCurve.outsideLow, hpCurve.targetHigh],
        [hpCurve.outsideHigh, hpCurve.targetLow],
        [hi, hpCurve.targetLow],
      ],
      lineStyle: { width: 1.5, type: [5, 4], color: p.ink3 },
      itemStyle: { color: p.ink3 },
    });
  if (now.outside !== undefined && now.value !== undefined)
    series.push({ name: names.now, type: 'scatter', data: [[now.outside, now.value]], symbolSize: 14, itemStyle: { color: p.room, borderColor: p.panel, borderWidth: 3, shadowColor: p.room, shadowBlur: p.dark ? 14 : 0 }, z: 5 });
  return {
    animation: false,
    textStyle: { fontFamily: 'Manrope Variable, system-ui, sans-serif' },
    grid: { left: 8, right: 50, top: 36, bottom: 40 },
    legend: { top: 0, left: 0, icon: 'roundRect', itemWidth: 12, itemHeight: 4, itemGap: 18, textStyle: { color: p.ink2, fontSize: 12.5, fontWeight: 600 } },
    tooltip: {
      trigger: 'axis',
      backgroundColor: p.panel3,
      borderColor: p.line2,
      textStyle: { color: p.ink, fontSize: 12.5 },
      extraCssText: 'border-radius:12px;',
      axisPointer: { type: 'line', lineStyle: { color: p.ink3 } },
      formatter: (ps: { seriesName: string; value: number[]; color: string }[]) =>
        `<div style="color:${p.ink3};font-size:11.5px;font-weight:600;margin-bottom:4px">${names.now === 'Now' ? 'Outside' : 'Buiten'} ${num(ps[0]?.value[0], lang)}°</div>` +
        ps.map((x) => `<div style="display:flex;justify-content:space-between;gap:18px"><span style="color:${p.ink2}">${x.seriesName}</span><b>${num(x.value[1], lang)}°</b></div>`).join(''),
    },
    xAxis: {
      type: 'value',
      min: lo,
      max: hi,
      interval: 5,
      axisLine: { onZero: false, lineStyle: { color: p.line } },
      axisTick: { show: false },
      axisLabel: { color: p.ink3, fontSize: 11.5, formatter: '{value}°' },
      splitLine: { show: false },
      name: names.now === 'Now' ? 'outside' : 'buiten',
      nameLocation: 'middle',
      nameGap: 26,
      nameTextStyle: { color: p.ink3, fontSize: 11.5, fontWeight: 600 },
    },
    yAxis: { type: 'value', position: 'right', scale: true, splitNumber: 4, axisLabel: { color: p.ink3, fontSize: 11.5, formatter: '{value}°' }, splitLine: { lineStyle: { color: p.line, type: [3, 4] } } },
    series,
  };
}

function CccEditor({ s, zone }: { s: Snapshot; zone: ZoneId }) {
  const tr = useTr();
  const t = useT();
  const lang = useLang();
  const p = usePalette();
  const path = `ccc.${zone}.points`;
  const d = useDraft([path]);
  const pts = (d.draft[path] as { outside: number; water: number }[] | undefined) ?? [];
  const sorted = [...pts].sort((a, b) => b.outside - a.outside);
  const outside = s.inputs.outsideTemp.value;
  const value = s.status?.zones[zone].ccc;
  const setPts = (x: { outside: number; water: number }[]) => d.set(path, x);
  const hpCurve = s.hp.zones[zone].heatCurve;
  const option = useMemo(() => cccOption(p, lang, sorted, { outside, value }, hpCurve, { ccc: tr('This curve', 'Deze stooklijn'), hp: tr('Heat pump curve', 'Curve warmtepomp'), now: tr('Now', 'Nu') }), [JSON.stringify(sorted), outside, value, JSON.stringify(hpCurve), p, lang]);

  return (
    <>
      <Card title={tr('Curve', 'Stooklijn')}>
        <div className="mb-4 flex flex-wrap gap-x-8 gap-y-3">
          <Stat value={fmtL(outside, 1, lang)} unit="°C" color="var(--color-outside)" label={tr('Outside now', 'Buiten nu')} size="md" />
          <Stat value={fmtL(value, 1, lang)} unit="°C" color="var(--color-flow)" label={tr('Water from the curve', 'Water volgens stooklijn')} size="md" />
        </div>
        <Chart option={option} height={300} />
        {s.hp.heatControl === 'curve' && <p className="t-3 mt-2 text-[13px]">{tr('The heat pump is in curve mode: this curve is a reference. Write it to the heat pump to apply it.', 'De warmtepomp staat in curve mode: deze stooklijn is een referentie. Schrijf hem naar de warmtepomp om hem toe te passen.')}</p>}
      </Card>
      <Card title={tr('Points', 'Punten')}>
        <div className="grid grid-cols-[1fr_1fr_auto] items-center gap-x-3 gap-y-2">
          <span className="label">{tr('Outside', 'Buiten')}</span>
          <span className="label">{tr('Water', 'Water')}</span>
          <span />
          {sorted.map((pt, i) => (
            <Fragment3 key={i}>
              <NumberInput ariaLabel="outside" width="w-full" value={pt.outside} step={1} unit="°C" onChange={(v) => setPts(sorted.map((q, j) => (j === i ? { ...q, outside: v } : q)))} />
              <NumberInput ariaLabel="water" width="w-full" value={pt.water} step={0.5} unit="°C" onChange={(v) => setPts(sorted.map((q, j) => (j === i ? { ...q, water: v } : q)))} />
              <Button kind="ghost" icon={Trash2} title={t('delete')} disabled={sorted.length <= 2} onClick={() => setPts(sorted.filter((_, j) => j !== i))} />
            </Fragment3>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <Button icon={Plus} disabled={sorted.length >= 6} onClick={() => setPts([...sorted, { outside: (sorted[sorted.length - 1]?.outside ?? 0) - 5, water: (sorted[sorted.length - 1]?.water ?? 30) + 2 }])}>
            {tr('Point', 'Punt')}
          </Button>
          <span className="flex-1" />
          <Button kind="ghost" icon={Download} onClick={() => run(action('importCurve', { zone }), t)}>
            {tr('From heat pump', 'Van warmtepomp')}
          </Button>
          <Button kind="ghost" icon={Upload} onClick={() => run(action('exportCurve', { zone }), t)}>
            {tr('To heat pump', 'Naar warmtepomp')}
          </Button>
        </div>
        <SaveBar dirty={d.dirty} onSave={d.save} onReset={d.reset} />
      </Card>
    </>
  );
}

function Fragment3({ children }: { children: ReactNode }) {
  return <>{children}</>;
}

/* RTC ------------------------------------------------------------------ */

type Band = { dt: number; correction: number };

function rtcOption(p: ReturnType<typeof usePalette>, lang: Lang, rule: (dt: number) => number, bounds: [number, number], nowDt: number | undefined, label: { x: string; now: string }): EOption {
  const [left, right] = bounds;
  const steps: [number, number][] = [];
  for (let x = Math.round(left * 100); x <= Math.round(right * 100); x += 2) steps.push([x / 100, rule(x / 100)]);
  const series: unknown[] = [
    {
      name: 'RTC',
      type: 'line',
      showSymbol: false,
      data: steps,
      lineStyle: { width: 2.4, color: p.room, ...(p.dark ? { shadowColor: p.room, shadowBlur: 10 } : {}) },
      areaStyle: { color: `${p.room}22` },
    },
  ];
  if (nowDt !== undefined) series.push({ name: label.now, type: 'scatter', data: [[Math.max(left, Math.min(right, nowDt)), rule(nowDt)]], symbolSize: 13, itemStyle: { color: p.flow, borderColor: p.panel, borderWidth: 3, shadowColor: p.flow, shadowBlur: p.dark ? 12 : 0 }, z: 5 });
  return {
    animation: false,
    textStyle: { fontFamily: 'Manrope Variable, system-ui, sans-serif' },
    grid: { left: 8, right: 50, top: 14, bottom: 40 },
    tooltip: {
      trigger: 'axis',
      backgroundColor: p.panel3,
      borderColor: p.line2,
      textStyle: { color: p.ink, fontSize: 12.5 },
      extraCssText: 'border-radius:12px;',
      axisPointer: { type: 'line', lineStyle: { color: p.ink3 } },
      formatter: (ps: { value: number[] }[]) => {
        const x = ps[0]?.value[0] ?? 0;
        return `<span style="color:${p.ink3}">${label.x}</span> <b>${x > 0 ? '+' : ''}${num(x, lang, 2)} K</b><br/><span style="color:${p.ink3}">RTC</span> <b>${num(rule(x), lang)} K</b>`;
      },
    },
    xAxis: { type: 'value', min: left, max: right, axisLine: { onZero: false, lineStyle: { color: p.line } }, axisTick: { show: false }, axisLabel: { color: p.ink3, fontSize: 11.5, formatter: (v: number) => `${v > 0 ? '+' : ''}${num(v, lang)}` }, splitLine: { show: false }, name: label.x, nameLocation: 'middle', nameGap: 26, nameTextStyle: { color: p.ink3, fontSize: 11.5, fontWeight: 600 } },
    yAxis: { type: 'value', position: 'right', axisLabel: { color: p.ink3, fontSize: 11.5, formatter: (v: number) => `${v > 0 ? '+' : ''}${v} K` }, splitLine: { lineStyle: { color: p.line, type: [3, 4] } } },
    series,
  };
}

function RtcEditor({ s, zone }: { s: Snapshot; zone: ZoneId }) {
  const tr = useTr();
  const lang = useLang();
  const p = usePalette();
  const base = `rtc.${zone}`;
  const d = useDraft([`${base}.roomSetpoint`, `${base}.hot`, `${base}.cold`, `${base}.extreme`]);
  const hot = (d.draft[`${base}.hot`] as Band[]) ?? [];
  const cold = (d.draft[`${base}.cold`] as Band[]) ?? [];
  const ex = (d.draft[`${base}.extreme`] as Band & { interpolate: boolean }) ?? { dt: -2, correction: 6, interpolate: false };
  const room = s.inputs.roomTemp[zone].value;
  const sp = Number(d.draft[`${base}.roomSetpoint`] ?? 20);
  const dt = room !== undefined ? room - sp : undefined;
  const corr = s.status?.zones[zone].rtc;
  const option = useMemo(() => {
    const cfg = { ...s.config.rtc[zone], hot, cold, extreme: ex };
    const left = Math.min(ex.dt, ...cold.map((b) => b.dt)) - 0.6;
    const right = Math.max(0.6, ...hot.map((b) => b.dt)) + 0.6;
    return rtcOption(p, lang, (x) => rtcCorrection(cfg, x), [left, right], dt, { x: tr('room minus setpoint', 'kamer min setpoint'), now: tr('Now', 'Nu') });
  }, [JSON.stringify([cold, hot, ex]), dt, p, lang]);

  const bandTable = (key: 'hot' | 'cold', rows: Band[]) => (
    <div className="well p-4">
      <div className="mb-3 flex items-center gap-2 text-[14px] font-bold">
        <Dot color={key === 'hot' ? 'var(--color-flow)' : 'var(--color-outside)'} />
        {key === 'hot' ? tr('Room too warm', 'Kamer te warm') : tr('Room too cold', 'Kamer te koud')}
      </div>
      <div className="grid grid-cols-[1fr_1fr_auto] items-center gap-x-2.5 gap-y-2">
        <span className="label">{tr('From', 'Vanaf')}</span>
        <span className="label">{tr('Correction', 'Correctie')}</span>
        <span />
        {rows.map((r, i) => (
          <Fragment3 key={i}>
            <NumberInput ariaLabel="dt" width="w-full" value={r.dt} step={0.1} unit="K" onChange={(v) => d.set(`${base}.${key}`, rows.map((x, j) => (j === i ? { ...x, dt: v } : x)))} />
            <NumberInput ariaLabel="correction" width="w-full" value={r.correction} step={0.5} unit="K" onChange={(v) => d.set(`${base}.${key}`, rows.map((x, j) => (j === i ? { ...x, correction: v } : x)))} />
            <Button kind="ghost" size="sm" icon={Trash2} title="Delete" onClick={() => d.set(`${base}.${key}`, rows.filter((_, j) => j !== i))} />
          </Fragment3>
        ))}
      </div>
      <Button
        kind="ghost"
        size="sm"
        icon={Plus}
        className="mt-2"
        onClick={() => d.set(`${base}.${key}`, [...rows, key === 'hot' ? { dt: (rows[rows.length - 1]?.dt ?? 0) + 0.3, correction: (rows[rows.length - 1]?.correction ?? 0) - 1 } : { dt: (rows[rows.length - 1]?.dt ?? 0) - 0.3, correction: (rows[rows.length - 1]?.correction ?? 0) + 1 }])}
      >
        {tr('Band', 'Band')}
      </Button>
    </div>
  );

  return (
    <>
      <Card title={tr('Correction', 'Correctie')}>
        <div className="mb-4 flex flex-wrap gap-x-8 gap-y-3">
          <Stat value={fmtL(room, 1, lang)} unit="°C" color="var(--color-room)" label={tr('Room', 'Kamer')} size="md" />
          <Stat value={dt === undefined ? '–' : `${dt > 0 ? '+' : ''}${fmtL(dt, 1, lang)}`} unit="K" label={tr('Versus setpoint', 'T.o.v. setpoint')} size="md" />
          <Stat value={corr === undefined ? '–' : `${corr > 0 ? '+' : ''}${fmtL(corr, 1, lang)}`} unit="K" color="var(--color-flow)" label={tr('Correction on water', 'Correctie op water')} size="md" />
        </div>
        <Chart option={option} height={240} />
      </Card>
      <Card title={tr('Settings', 'Instellingen')}>
        <FieldRows fields={[{ kind: 'number', path: `${base}.roomSetpoint`, label: tr('Room setpoint', 'Kamer-setpoint'), unit: '°C', step: 0.5 }]} draft={d.draft} set={d.set} />
        <p className="t-3 mb-4 mt-1 text-[13px]">{tr('The difference between room and setpoint selects a correction on the water temperature. Example: room 0.6 K too cold gives +2 K water.', 'Het verschil tussen kamer en setpoint bepaalt de correctie op de watertemperatuur. Voorbeeld: kamer 0,6 K te koud geeft +2 K water.')}</p>
        <div className="grid gap-3 xl:grid-cols-2">
          {bandTable('cold', cold)}
          {bandTable('hot', hot)}
        </div>
        <div className="well mt-3 flex flex-wrap items-center gap-3 p-4 text-[13.5px]">
          <span className="font-bold">{tr('Very cold', 'Erg koud')}</span>
          <span className="t-3">{tr('at or below', 'op of onder')}</span>
          <NumberInput ariaLabel="extreme dt" value={ex.dt} step={0.1} unit="K" onChange={(v) => d.set(`${base}.extreme`, { ...ex, dt: v })} />
          <span className="t-3">{tr('gives', 'geeft')}</span>
          <NumberInput ariaLabel="extreme correction" value={ex.correction} step={0.5} unit="K" onChange={(v) => d.set(`${base}.extreme`, { ...ex, correction: v })} />
          <label className="flex items-center gap-2.5 sm:ml-auto">
            <Toggle size="sm" checked={ex.interpolate} label="interpolate" onChange={(v) => d.set(`${base}.extreme`, { ...ex, interpolate: v })} />
            <span className="font-semibold">{tr('Increase gradually', 'Geleidelijk oplopen')}</span>
          </label>
        </div>
        <SaveBar dirty={d.dirty} onSave={d.save} onReset={d.reset} />
      </Card>
    </>
  );
}

/* SoftStart ------------------------------------------------------------- */

const PHASES = ['startup', 'evaluating', 'stable', 'ending', 'done'] as const;

function SoftStartLive({ s }: { s: Snapshot }) {
  const t = useT();
  const tr = useTr();
  const lang = useLang();
  const m = s.softStart;
  const idx = PHASES.indexOf(m.phase as (typeof PHASES)[number]);
  return (
    <Card title={tr('This run', 'Deze run')} aside={m.phase === 'defrost' ? <Pill tone="active">{stateLabel(t, 'defrost')}</Pill> : undefined}>
      <ol className="grid grid-cols-5 gap-1.5" aria-label="SoftStart phases">
        {PHASES.map((ph, i) => (
          <li key={ph} className="min-w-0">
            <div className={cx('h-1.5 rounded-full', i <= idx ? 'bg-[var(--color-soft)]' : 'bg-[var(--panel-3)]')} style={i === idx ? { boxShadow: '0 0 calc(10px * var(--glow)) var(--color-soft)' } : undefined} />
            <div className={cx('mt-2 truncate text-[12px] font-bold', i === idx ? 't-ink' : 't-3')}>{stateLabel(t, ph)}</div>
          </li>
        ))}
      </ol>
      <div className="mt-5 flex flex-wrap gap-x-8 gap-y-3">
        <Stat value={`${(m.correction ?? 0) > 0 ? '+' : ''}${fmtL(m.correction, 1, lang)}`} unit="K" color="var(--color-soft)" label={tr('Correction', 'Correctie')} size="md" />
        <Stat value={String(s.hp.compressorHz ?? 0)} unit="Hz" color="var(--color-comp)" label="Compressor" size="md" />
        <Stat value={String(m.restarts)} label={tr('Startup repeats', 'Startup herhaald')} size="md" />
      </div>
    </Card>
  );
}

/* Generic live facts --------------------------------------------------- */

function Facts({ items }: { items: { label: string; value: string; unit?: string; color?: string }[] }) {
  return (
    <Card>
      <div className="flex flex-wrap gap-x-10 gap-y-4">
        {items.map((x) => (
          <Stat key={x.label} value={x.value} unit={x.unit} color={x.color} label={x.label} size="md" />
        ))}
      </div>
    </Card>
  );
}

function SettingsCard({ fields, note }: { fields: FieldDef[]; note?: ReactNode }) {
  const tr = useTr();
  return (
    <Card title={tr('Settings', 'Instellingen')}>
      <ConfigForm fields={fields} />
      {note && <p className="t-3 mt-3 text-[13px]">{note}</p>}
    </Card>
  );
}

function FnDetail({ s, f, zone }: { s: Snapshot; f: FnDef; zone: ZoneId }) {
  const t = useT();
  const tr = useTr();
  const lang = useLang();
  const zones = activeZones(s);
  const fs = s.status?.functions ?? {};
  const zoneOpts = zones.map((z) => ({ value: z, label: zoneName(s, z) }));
  switch (f.id) {
    case 'ccc':
      return <CccEditor key={zone} s={s} zone={zone} />;
    case 'rtc':
      return <RtcEditor key={zone} s={s} zone={zone} />;
    case 'softStart':
      return (
        <>
          <SoftStartLive s={s} />
          <SettingsCard
            fields={[
              { kind: 'number', path: 'softStart.totalDurationSec', label: tr('Total duration', 'Totale duur'), unit: 'min', scale: 60, step: 1 },
              { kind: 'number', path: 'softStart.startupDurationSec', label: tr('Startup phase', 'Startup-fase'), unit: 'min', scale: 60, step: 1 },
              { kind: 'number', path: 'softStart.startupMaxDt', label: tr('Startup: setpoint above flow', 'Startup: setpoint boven aanvoer'), unit: 'K', step: 0.5 },
              { kind: 'number', path: 'softStart.startupStepDelaySec', label: tr('Startup: wait before raising', 'Startup: wachttijd voor verhogen'), unit: 's', step: 10 },
              { kind: 'number', path: 'softStart.stableStepDelaySec', label: tr('Stable: wait before raising', 'Stabiel: wachttijd voor verhogen'), unit: 's', step: 10 },
              { kind: 'number', path: 'softStart.endingStepDelaySec', label: tr('Release: 1 K step every', 'Loslaten: stap van 1 K elke'), unit: 's', step: 30 },
              { kind: 'number', path: 'softStart.lowerLimit', label: tr('Lowest correction', 'Laagste correctie'), unit: 'K', step: 1 },
              { kind: 'number', path: 'softStart.upperLimit', label: tr('Highest correction', 'Hoogste correctie'), unit: 'K', step: 1 },
              { kind: 'number', path: 'softStart.relaxedHz', label: tr('Relaxed compressor frequency', 'Rustige compressorfrequentie'), hint: tr('0 = automatic (36 Hz T-CAP below 5 °C, else 21 Hz)', '0 = automatisch (36 Hz T-CAP onder 5 °C, anders 21 Hz)'), unit: 'Hz', step: 1 },
              { kind: 'number', path: 'softStart.maxRestarts', label: tr('Repeat startup at most', 'Startup maximaal herhalen'), unit: '×', step: 1, min: 0, max: 10 },
              { kind: 'bool', path: 'softStart.restartAfterDefrost', label: tr('Restart SoftStart after a defrost', 'SoftStart opnieuw starten na defrost') },
            ]}
          />
        </>
      );
    case 'softStartQuiet':
      return (
        <SettingsCard
          fields={[
            { kind: 'select', path: 'softStart.quiet.activeLevel', label: tr('Quiet level while waiting and at run start', 'Stille stand bij wachten en begin van run'), numeric: true, options: [0, 1, 2, 3].map((n) => ({ value: String(n), label: String(n) })) },
            { kind: 'select', path: 'softStart.quiet.defaultLevel', label: tr('Quiet level otherwise', 'Stille stand verder'), numeric: true, options: [0, 1, 2, 3].map((n) => ({ value: String(n), label: String(n) })) },
            { kind: 'number', path: 'softStart.quiet.durationMin', label: tr('Keep quiet after a start for', 'Na een start stil houden'), unit: 'min', step: 1 },
          ]}
          note={!s.config.softStart.enabled ? tr('Works only together with SoftStart.', 'Werkt alleen samen met SoftStart.') : undefined}
        />
      );
    case 'nightReduction':
      return (
        <>
          <Facts items={[{ label: tr('Active now', 'Nu actief'), value: s.config.nightReduction.active ? t('yes') : t('no'), color: s.config.nightReduction.active ? 'var(--color-accent)' : undefined }]} />
          <SettingsCard
            fields={[
              { kind: 'bool', path: 'nightReduction.active', label: tr('Active now', 'Nu actief'), hint: tr('Usually switched by a schedule.', 'Meestal geschakeld door een planning.') },
              { kind: 'number', path: 'nightReduction.waterCorrection', label: tr('Water temperature correction', 'Correctie watertemperatuur'), unit: 'K', step: 0.5 },
              { kind: 'number', path: 'nightReduction.roomOffset', label: tr('Room setpoint offset (RTC)', 'Verschuiving kamer-setpoint (RTC)'), unit: 'K', step: 0.5 },
            ]}
          />
        </>
      );
    case 'rtcAutomation':
      return (
        <SettingsCard
          fields={[
            { kind: 'select', path: 'rtcAutomation.zone', label: t('fn.zone'), options: zoneOpts },
            { kind: 'number', path: 'rtcAutomation.offAboveDt', label: tr('Pause when the room is above setpoint by', 'Pauzeren als de kamer zoveel boven setpoint is'), unit: 'K', step: 0.1 },
            { kind: 'number', path: 'rtcAutomation.onBelowDt', label: tr('Resume at (room minus setpoint)', 'Hervatten bij (kamer min setpoint)'), unit: 'K', step: 0.1 },
            {
              kind: 'select',
              path: 'rtcAutomation.offAction',
              label: tr('How to pause', 'Hoe pauzeren'),
              options: [
                { value: 'auto', label: tr('Hot water only if possible, else off', 'Alleen warm water als het kan, anders uit') },
                { value: 'power', label: tr('Switch the heat pump off', 'Warmtepomp uitzetten') },
                { value: 'dhwOnly', label: tr('Hot water only', 'Alleen warm water') },
              ],
            },
          ]}
        />
      );
    case 'pumpSpeed':
      return (
        <SettingsCard
          fields={[
            { kind: 'number', path: 'pumpSpeed.idlePercent', label: tr('Standby (compressor off)', 'Stand-by (compressor uit)'), unit: '%', step: 5, min: 0, max: 100 },
            { kind: 'number', path: 'pumpSpeed.heatPercent', label: tr('Room heating', 'Ruimteverwarming'), unit: '%', step: 5, min: 0, max: 100 },
            { kind: 'number', path: 'pumpSpeed.dhwPercent', label: tr('Hot water', 'Warm water'), unit: '%', step: 5, min: 0, max: 100 },
          ]}
        />
      );
    case 'autoDhw':
      return (
        <>
          <Facts items={[{ label: tr('Tank now', 'Boiler nu'), value: fmtL(s.hp.dhwTemp, 1, lang), unit: '°C', color: 'var(--color-dhw)' }]} />
          <SettingsCard
            fields={[
              { kind: 'number', path: 'autoDhw.lowerThreshold', label: tr('Start below', 'Starten onder'), unit: '°C', step: 1 },
              { kind: 'number', path: 'dhw.restoreDelayMin', label: t('settings.restoreDelay'), unit: 'min', step: 1 },
              { kind: 'number', path: 'dhw.upperThreshold', label: t('settings.upper'), unit: '°C', step: 1 },
            ]}
          />
        </>
      );
    case 'solar2dhw':
      return (
        <>
          <Facts
            items={[
              { label: tr('Export now', 'Teruglevering nu'), value: fmtL(fs.solar2dhw?.detail?.exportKw as number | undefined, 2, lang), unit: 'kW', color: 'var(--color-gain)' },
              { label: tr('Exported today', 'Vandaag teruggeleverd'), value: fmtL(fs.solar2dhw?.detail?.exportTodayKwh as number | undefined, 1, lang), unit: 'kWh', color: 'var(--color-heat)' },
            ]}
          />
          <SettingsCard
            note={tr('Needs a grid power sensor (P1). Set it under Settings, Sensors.', 'Heeft een netvermogen-sensor (P1) nodig. Stel die in onder Instellingen, Sensoren.')}
            fields={[
              {
                kind: 'select',
                path: 'solar2dhw.method',
                label: tr('Start when', 'Starten als'),
                options: [
                  { value: 'power', label: tr('export power is above the threshold', 'terugleververmogen boven de drempel') },
                  { value: 'exportToday', label: tr('exported today reaches the threshold', 'teruglevering vandaag de drempel haalt') },
                  { value: 'netToday', label: tr('net result today reaches the threshold', 'netto resultaat vandaag de drempel haalt') },
                ],
              },
              { kind: 'number', path: 'solar2dhw.thresholdKw', label: tr('Power threshold', 'Vermogensdrempel'), unit: 'kW', step: 0.1 },
              { kind: 'number', path: 'solar2dhw.thresholdKwh', label: tr('Energy threshold', 'Energiedrempel'), unit: 'kWh', step: 0.5 },
              { kind: 'number', path: 'solar2dhw.sustainSec', label: tr('Must hold for', 'Moet aanhouden'), unit: 's', step: 30 },
              { kind: 'number', path: 'solar2dhw.dhwTarget', label: tr('Hot water target during the run', 'Warmwater-doel tijdens de run'), unit: '°C', step: 1 },
              { kind: 'bool', path: 'solar2dhw.useForceDhw', label: tr('Use a forced DHW run', 'Gebruik een geforceerde DHW-run') },
              { kind: 'bool', path: 'solar2dhw.powerOnIfOff', label: tr('Turn the heat pump on if it is off', 'Warmtepomp aanzetten als hij uit staat') },
              { kind: 'bool', path: 'solar2dhw.stopOnImport', label: tr('Stop when importing again', 'Stoppen bij weer afnemen') },
              { kind: 'number', path: 'solar2dhw.completionDelayMin', label: tr('Wait after reaching target', 'Wachten na bereiken doel'), unit: 'min', step: 1 },
              { kind: 'number', path: 'solar2dhw.maxRunsPerDay', label: tr('Runs per day', 'Runs per dag'), step: 1, min: 1, max: 10 },
            ]}
          />
        </>
      );
    case 'cool':
      return (
        <>
          <Facts
            items={[
              { label: tr('Dew point', 'Dauwpunt'), value: fmtL(fs.cool?.detail?.dewPoint as number | undefined, 1, lang), unit: '°C', color: 'var(--color-outside)' },
              { label: tr('Lowest allowed', 'Laagst toegestaan'), value: fmtL(fs.cool?.detail?.lowerLimit as number | undefined, 1, lang), unit: '°C', color: 'var(--color-room)' },
            ]}
          />
          <SettingsCard
            fields={[
              { kind: 'select', path: 'cool.zone', label: t('fn.zone'), options: zoneOpts },
              { kind: 'number', path: 'cool.setpoint', label: tr('Cooling water setpoint', 'Koelwater-setpoint'), unit: '°C', step: 0.5 },
              { kind: 'number', path: 'cool.dewPointMargin', label: tr('Margin above dew point', 'Marge boven dauwpunt'), unit: 'K', step: 0.5 },
              { kind: 'number', path: 'cool.minSetpoint', label: tr('Never below', 'Nooit lager dan'), unit: '°C', step: 0.5 },
              { kind: 'bool', path: 'cool.overrideSafety', label: tr('Ignore the dew point', 'Dauwpunt negeren'), hint: tr('Not recommended: risk of condensation.', 'Niet aanbevolen: kans op condens.') },
            ]}
          />
        </>
      );
    default:
      return null;
  }
}

/* --------------------------------------------------------------- page */

export function FunctionsPage() {
  const s = useStore((x) => x.snap);
  const { id } = useParams();
  const t = useT();
  const tr = useTr();
  const wide = useMedia('(min-width: 1024px)');
  const [zone, setZone] = useState<ZoneId>('z1');
  if (!s) return null;
  const f = FUNCTIONS.find((x) => x.id === id) ?? (wide ? FUNCTIONS[0] : undefined);
  const zones = activeZones(s);
  const z = zones.includes(zone) ? zone : zones[0]!;
  const notControlled = zones.filter((zz) => !s.config.zones[zz].control);

  const list = (
    <div>
      {!wide && <PageHeader title={t('nav.functions')} sub={t('setup.safe')} />}
      {wide && <h1 className="mb-5 px-3 text-[30px] font-extrabold tracking-[-0.03em]">{t('nav.functions')}</h1>}
      <FnList s={s} selected={f?.id} />
    </div>
  );

  const detail = f ? (
    <div className="grid gap-4">
      <BackLink to="/functions">{t('nav.functions')}</BackLink>
      {f.group === 'heat' && notControlled.length > 0 && (
        <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 text-[13.5px]">
          <span className="t-2 font-semibold">
            {tr('Heat functions only work for zones that OpenClima manages.', 'Verwarmingsfuncties werken alleen voor zones die OpenClima beheert.')} ({notControlled.map((zz) => zoneName(s, zz)).join(', ')})
          </span>
          <div className="flex gap-2">
            {notControlled.map((zz) => (
              <Button key={zz} size="sm" onClick={() => run(patchConfig({ zones: { [zz]: { control: true } } }), t)}>
                {t('zone.manage')}
              </Button>
            ))}
          </div>
        </div>
      )}
      <DetailHeader s={s} f={f} zone={z} setZone={setZone} />
      <FnDetail s={s} f={f} zone={z} />
    </div>
  ) : null;

  return <SplitView list={list} detail={detail} showDetail={!!id} />;
}
