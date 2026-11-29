import type { FunctionId, FunctionStatus, ZoneId } from '@openclima/core';
import { ChevronDown, Download, Plus, Trash2, Upload } from 'lucide-react';
import { useMemo, useState, type ReactNode } from 'react';
import { action, patchConfig, useStore, type Snapshot } from '../api';
import { baseOption, Chart, COLORS, type EOption } from '../components/Chart';
import { ConfigForm, FieldRows, SaveBar, useDraft, type FieldDef } from '../components/form';
import { Button, cx, fmt, NumberInput, Pill, Toggle } from '../components/ui';
import { stateLabel, useLang, useT } from '../i18n';
import { run } from './Home';

function useTr() {
  const lang = useLang();
  return (en: string, nl: string) => (lang === 'nl' ? nl : en);
}

function Panel({ id, statusKey, title, desc, status, enabled, children, defaultOpen }: { id: FunctionId; statusKey?: string; title: string; desc: string; status?: FunctionStatus; enabled: boolean; children: ReactNode; defaultOpen?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(!!defaultOpen);
  const tone = !enabled ? 'neutral' : status?.active ? 'active' : status && !status.available ? 'warn' : 'neutral';
  return (
    <div className="surface mb-3 overflow-hidden" id={statusKey ?? id}>
      <div className="flex items-center gap-4 px-5 py-4">
        <button type="button" className="flex min-w-0 flex-1 items-start gap-3 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
          <ChevronDown size={18} className={cx('t-3 mt-0.5 shrink-0 transition-transform', open && 'rotate-180')} aria-hidden />
          <span className="min-w-0">
            <span className="block text-[15.5px] font-semibold">{title}</span>
            <span className="t-3 block text-[13.5px] leading-snug">{desc}</span>
          </span>
        </button>
        {status && enabled && <Pill tone={tone}>{stateLabel(t, status.state)}</Pill>}
        <Toggle label={title} checked={enabled} onChange={(on) => run(action('function', { id, on }), t)} />
      </div>
      {open && <div className="border-t b-line px-5 py-4">{children}</div>}
    </div>
  );
}

function ZoneTabs({ zones, zone, setZone }: { zones: ZoneId[]; zone: ZoneId; setZone: (z: ZoneId) => void }) {
  if (zones.length < 2) return null;
  return (
    <div className="mb-3 inline-flex rounded-lg border b-line p-0.5" role="tablist">
      {zones.map((z) => (
        <button key={z} type="button" role="tab" aria-selected={z === zone} onClick={() => setZone(z)} className={cx('rounded-md px-3 py-1 text-[13.5px]', z === zone ? 'bg-[var(--line)] font-semibold' : 't-2')}>
          {z === 'z1' ? 'Zone 1' : 'Zone 2'}
        </button>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------ CCC */

function CccEditor({ s, zone }: { s: Snapshot; zone: ZoneId }) {
  const tr = useTr();
  const t = useT();
  const path = `ccc.${zone}.points`;
  const d = useDraft([path]);
  const pts = (d.draft[path] as { outside: number; water: number }[] | undefined) ?? [];
  const sorted = [...pts].sort((a, b) => b.outside - a.outside);
  const outside = s.inputs.outsideTemp.value;
  const value = s.status?.zones[zone].ccc;
  const setPts = (p: { outside: number; water: number }[]) => d.set(path, p);
  const hpCurve = s.hp.zones[zone].heatCurve;

  const option = useMemo<EOption>(() => {
    const b = baseOption();
    const xs = sorted.map((p) => p.outside);
    const lo = Math.min(-20, ...xs) - 2;
    const hi = Math.max(20, ...xs) + 2;
    const line = [...sorted].sort((a, b) => a.outside - b.outside);
    const data = [[lo, line[0]?.water], ...line.map((p) => [p.outside, p.water]), [hi, line[line.length - 1]?.water]];
    const series: unknown[] = [
      { name: 'CCC', type: 'line', data, symbolSize: 7, lineStyle: { width: 2.5, color: COLORS.warm }, itemStyle: { color: COLORS.warm } },
    ];
    if (hpCurve.outsideLow !== undefined && hpCurve.targetHigh !== undefined && hpCurve.outsideHigh !== undefined && hpCurve.targetLow !== undefined) {
      series.push({
        name: tr('Heat pump curve', 'Curve warmtepomp'),
        type: 'line',
        data: [
          [lo, hpCurve.targetHigh],
          [hpCurve.outsideLow, hpCurve.targetHigh],
          [hpCurve.outsideHigh, hpCurve.targetLow],
          [hi, hpCurve.targetLow],
        ],
        symbol: 'none',
        lineStyle: { width: 1.5, type: 'dashed', color: COLORS.slate },
        itemStyle: { color: COLORS.slate },
      });
    }
    if (outside !== undefined && value !== undefined)
      series.push({ name: tr('Now', 'Nu'), type: 'line', data: [[outside, value]], symbolSize: 13, itemStyle: { color: COLORS.water }, lineStyle: { opacity: 0 } });
    return {
      ...b,
      tooltip: { ...(b.tooltip as object), trigger: 'item', formatter: (p: { value: number[]; seriesName: string }) => `${p.seriesName}: ${p.value[0]}° → ${p.value[1]}°` },
      xAxis: { ...(b.xAxis as object), type: 'value', name: tr('outside °C', 'buiten °C'), nameLocation: 'middle', nameGap: 24, min: lo, max: hi, axisLine: { onZero: false, lineStyle: { color: 'var(--line)' } } },
      yAxis: { ...(b.yAxis as object), name: tr('water °C', 'water °C'), axisLine: { show: false } },
      series,
    } as EOption;
  }, [JSON.stringify(sorted), outside, value, JSON.stringify(hpCurve)]);

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <div>
        <table className="w-full text-[14px]">
          <thead>
            <tr className="t-3 text-left text-[13px]">
              <th className="pb-2 font-normal">{tr('Outside', 'Buiten')}</th>
              <th className="pb-2 font-normal">{tr('Water', 'Water')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {sorted.map((p, i) => (
              <tr key={i}>
                <td className="py-1">
                  <NumberInput ariaLabel="outside" value={p.outside} step={1} unit="°C" onChange={(v) => setPts(sorted.map((q, j) => (j === i ? { ...q, outside: v } : q)))} />
                </td>
                <td className="py-1">
                  <NumberInput ariaLabel="water" value={p.water} step={0.5} unit="°C" onChange={(v) => setPts(sorted.map((q, j) => (j === i ? { ...q, water: v } : q)))} />
                </td>
                <td className="py-1 text-right">
                  <Button kind="ghost" title={t('delete')} disabled={sorted.length <= 2} onClick={() => setPts(sorted.filter((_, j) => j !== i))}>
                    <Trash2 size={15} />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button disabled={sorted.length >= 6} onClick={() => setPts([...sorted, { outside: (sorted[sorted.length - 1]?.outside ?? 0) - 5, water: (sorted[sorted.length - 1]?.water ?? 30) + 2 }])}>
            <Plus size={15} /> {tr('Point', 'Punt')}
          </Button>
          <Button onClick={() => run(action('importCurve', { zone }), t)} title={tr('Copy the heat pump curve here', 'Neem de curve van de warmtepomp over')}>
            <Download size={15} /> {tr('From heat pump', 'Van warmtepomp')}
          </Button>
          <Button onClick={() => run(action('exportCurve', { zone }), t)} title={tr('Write this curve to the heat pump', 'Schrijf deze curve naar de warmtepomp')}>
            <Upload size={15} /> {tr('To heat pump', 'Naar warmtepomp')}
          </Button>
        </div>
        <p className="t-3 mt-3 text-[13px]">
          {tr('Now', 'Nu')}: {fmt(outside)}° {tr('outside', 'buiten')} → <span className="num t-ink font-semibold">{fmt(value)}°</span>{' '}
          {s.hp.heatControl === 'curve' && tr('(heat pump in curve mode: this curve is only used as reference; export it to apply)', '(warmtepomp in curve mode: deze curve dient als referentie; exporteer om toe te passen)')}
        </p>
        <SaveBar dirty={d.dirty} onSave={d.save} onReset={d.reset} />
      </div>
      <Chart option={option} height={260} />
    </div>
  );
}

/* ------------------------------------------------------------ RTC */

function RtcEditor({ zone }: { zone: ZoneId }) {
  const tr = useTr();
  const base = `rtc.${zone}`;
  const d = useDraft([`${base}.roomSetpoint`, `${base}.hot`, `${base}.cold`, `${base}.extreme`]);
  const hot = (d.draft[`${base}.hot`] as { dt: number; correction: number }[]) ?? [];
  const cold = (d.draft[`${base}.cold`] as { dt: number; correction: number }[]) ?? [];
  const ex = (d.draft[`${base}.extreme`] as { dt: number; correction: number; interpolate: boolean }) ?? { dt: -2, correction: 6, interpolate: false };
  const bandTable = (key: 'hot' | 'cold', rows: { dt: number; correction: number }[]) => (
    <div>
      <div className="t-2 mb-1 text-[13.5px] font-medium">{key === 'hot' ? tr('Too warm', 'Te warm') : tr('Too cold', 'Te koud')}</div>
      {rows.map((r, i) => (
        <div key={i} className="mb-1.5 flex flex-wrap items-center gap-2 text-[13.5px]">
          <span className="t-3 w-24">{key === 'hot' ? tr('from +', 'vanaf +') : tr('from ', 'vanaf ')}</span>
          <NumberInput ariaLabel="dt" value={r.dt} step={0.1} unit="K" onChange={(v) => d.set(`${base}.${key}`, rows.map((x, j) => (j === i ? { ...x, dt: v } : x)))} />
          <span className="t-3">→</span>
          <NumberInput ariaLabel="correction" value={r.correction} step={0.5} unit="K" onChange={(v) => d.set(`${base}.${key}`, rows.map((x, j) => (j === i ? { ...x, correction: v } : x)))} />
          <Button kind="ghost" onClick={() => d.set(`${base}.${key}`, rows.filter((_, j) => j !== i))}>
            <Trash2 size={14} />
          </Button>
        </div>
      ))}
      <Button kind="ghost" onClick={() => d.set(`${base}.${key}`, [...rows, key === 'hot' ? { dt: (rows[rows.length - 1]?.dt ?? 0) + 0.3, correction: (rows[rows.length - 1]?.correction ?? 0) - 1 } : { dt: (rows[rows.length - 1]?.dt ?? 0) - 0.3, correction: (rows[rows.length - 1]?.correction ?? 0) + 1 }])}>
        <Plus size={14} /> {tr('Band', 'Band')}
      </Button>
    </div>
  );
  return (
    <div>
      <FieldRows
        fields={[{ kind: 'number', path: `${base}.roomSetpoint`, label: tr('Room setpoint', 'Kamer-setpoint'), unit: '°C', step: 0.5 }]}
        draft={d.draft}
        set={d.set}
      />
      <p className="t-3 my-3 text-[13px]">
        {tr(
          'The difference between room and setpoint selects a correction for the water temperature. Example: room 0.6 K too cold → +2 K water.',
          'Het verschil tussen kamer en setpoint bepaalt de correctie op de watertemperatuur. Voorbeeld: kamer 0,6 K te koud → +2 K water.',
        )}
      </p>
      <div className="grid gap-6 md:grid-cols-2">
        {bandTable('hot', hot)}
        {bandTable('cold', cold)}
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2 border-t b-line pt-3 text-[13.5px]">
        <span className="t-2 font-medium">{tr('Very cold', 'Erg koud')}</span>
        <span className="t-3">{tr('at or below', 'op of onder')}</span>
        <NumberInput ariaLabel="extreme dt" value={ex.dt} step={0.1} unit="K" onChange={(v) => d.set(`${base}.extreme`, { ...ex, dt: v })} />
        <span className="t-3">→</span>
        <NumberInput ariaLabel="extreme correction" value={ex.correction} step={0.5} unit="K" onChange={(v) => d.set(`${base}.extreme`, { ...ex, correction: v })} />
        <label className="ml-3 flex items-center gap-2">
          <Toggle checked={ex.interpolate} label="interpolate" onChange={(v) => d.set(`${base}.extreme`, { ...ex, interpolate: v })} />
          <span>{tr('gradual steps up to this value', 'geleidelijk oplopen tot deze waarde')}</span>
        </label>
      </div>
      <SaveBar dirty={d.dirty} onSave={d.save} onReset={d.reset} />
    </div>
  );
}

/* -------------------------------------------------------- SoftStart */

const PHASES = ['startup', 'evaluating', 'stable', 'ending', 'done'] as const;

function SoftStartLive({ s }: { s: Snapshot }) {
  const t = useT();
  const tr = useTr();
  const m = s.softStart;
  const active = PHASES.indexOf(m.phase as (typeof PHASES)[number]);
  return (
    <div className="mb-4">
      <ol className="flex flex-wrap items-center gap-1.5" aria-label="SoftStart phases">
        {PHASES.map((p, i) => (
          <li key={p} className={cx('rounded-full border px-2.5 py-0.5 text-[12.5px]', i === active ? 'border-[var(--color-water)] bg-[var(--color-water)] text-white' : i < active ? 'b-line t-2' : 'b-line t-3')}>
            {stateLabel(t, p)}
          </li>
        ))}
        {m.phase === 'defrost' && <li className="rounded-full bg-[var(--color-cold)] px-2.5 py-0.5 text-[12.5px] text-white">{stateLabel(t, 'defrost')}</li>}
      </ol>
      <p className="t-3 mt-2 text-[13px]">
        {tr('Correction', 'Correctie')} <span className="num t-ink font-semibold">{fmt(m.correction, 1)} K</span> · {tr('compressor', 'compressor')}{' '}
        <span className="num t-ink font-semibold">{s.hp.compressorHz ?? 0} Hz</span> · {tr('repeats', 'herhalingen')} {m.restarts}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------- page */

export function FunctionsPage() {
  const s = useStore((x) => x.snap);
  const tr = useTr();
  const t = useT();
  const [cccZone, setCccZone] = useState<ZoneId>('z1');
  const [rtcZone, setRtcZone] = useState<ZoneId>('z1');
  if (!s) return null;
  const cfg = s.config;
  const fs = s.status?.functions ?? {};
  const zones: ZoneId[] = s.hp.activeZones === 'both' ? ['z1', 'z2'] : s.hp.activeZones === 'z2' ? ['z2'] : ['z1'];
  const notControlled = zones.filter((z) => !cfg.zones[z].control);

  const ss: FieldDef[] = [
    { kind: 'number', path: 'softStart.totalDurationSec', label: tr('Total duration', 'Totale duur'), unit: 'min', scale: 60, step: 1 },
    { kind: 'number', path: 'softStart.startupDurationSec', label: tr('Startup phase', 'Startup-fase'), unit: 'min', scale: 60, step: 1 },
    { kind: 'number', path: 'softStart.startupMaxDt', label: tr('Startup: setpoint above flow temperature', 'Startup: setpoint boven aanvoertemperatuur'), unit: 'K', step: 0.5 },
    { kind: 'number', path: 'softStart.startupStepDelaySec', label: tr('Startup: wait before raising', 'Startup: wachttijd voor verhogen'), unit: 's', step: 10 },
    { kind: 'number', path: 'softStart.stableStepDelaySec', label: tr('Stable: wait before raising', 'Stabiel: wachttijd voor verhogen'), unit: 's', step: 10 },
    { kind: 'number', path: 'softStart.endingStepDelaySec', label: tr('Release: 1 K step every', 'Loslaten: stap van 1 K elke'), unit: 's', step: 30 },
    { kind: 'number', path: 'softStart.lowerLimit', label: tr('Lowest correction', 'Laagste correctie'), unit: 'K', step: 1 },
    { kind: 'number', path: 'softStart.upperLimit', label: tr('Highest correction', 'Hoogste correctie'), unit: 'K', step: 1 },
    { kind: 'number', path: 'softStart.relaxedHz', label: tr('Relaxed compressor frequency', 'Rustige compressorfrequentie'), hint: tr('0 = automatic (36 Hz T-CAP below 5 °C, else 21 Hz)', '0 = automatisch (36 Hz T-CAP onder 5 °C, anders 21 Hz)'), unit: 'Hz', step: 1 },
    { kind: 'number', path: 'softStart.maxRestarts', label: tr('Repeat startup at most', 'Startup maximaal herhalen'), unit: '×', step: 1, min: 0, max: 10 },
    { kind: 'bool', path: 'softStart.restartAfterDefrost', label: tr('Restart SoftStart after a defrost', 'SoftStart opnieuw starten na defrost') },
  ];

  return (
    <div>
      <h1 className="mb-1 metric text-[38px] md:text-[44px]">{t('nav.functions')}</h1>
      <p className="t-2 mb-5 max-w-[70ch] text-[14.5px]">{t('setup.safe')}</p>
      {notControlled.length > 0 && (
        <div className="surface mb-5 flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-[14px]">
          <span className="t-2">
            {tr('Heat functions only work for zones managed by OpenClima.', 'Verwarmingsfuncties werken alleen voor zones die OpenClima beheert.')} ({notControlled.map((z) => (z === 'z1' ? 'Zone 1' : 'Zone 2')).join(', ')})
          </span>
          <div className="flex gap-2">
            {notControlled.map((z) => (
              <Button key={z} onClick={() => run(patchConfig({ zones: { [z]: { control: true } } }), t)}>
                {t('zone.manage')} ({z === 'z1' ? 'Zone 1' : 'Zone 2'})
              </Button>
            ))}
          </div>
        </div>
      )}

      <Panel id={`ccc.${cccZone}` as FunctionId} title={t('fn.ccc')} desc={t('fn.ccc.d')} status={fs[`ccc.${cccZone}`]} enabled={cfg.ccc[cccZone].enabled}>
        <ZoneTabs zones={zones} zone={cccZone} setZone={setCccZone} />
        <CccEditor key={cccZone} s={s} zone={cccZone} />
      </Panel>

      <Panel id={`rtc.${rtcZone}` as FunctionId} title={t('fn.rtc')} desc={t('fn.rtc.d')} status={fs[`rtc.${rtcZone}`]} enabled={cfg.rtc[rtcZone].enabled}>
        <ZoneTabs zones={zones} zone={rtcZone} setZone={setRtcZone} />
        <RtcEditor key={rtcZone} zone={rtcZone} />
      </Panel>

      <Panel id="softStart" title={t('fn.softStart')} desc={t('fn.softStart.d')} status={fs.softStart} enabled={cfg.softStart.enabled}>
        <SoftStartLive s={s} />
        <ConfigForm fields={ss} />
      </Panel>

      <Panel id="softStartQuiet" title={t('fn.softStartQuiet')} desc={t('fn.softStartQuiet.d')} status={fs.softStartQuiet} enabled={cfg.softStart.quiet.enabled}>
        <ConfigForm
          fields={[
            { kind: 'select', path: 'softStart.quiet.activeLevel', label: tr('Quiet level while waiting and at run start', 'Stille stand bij wachten en begin van run'), numeric: true, options: [0, 1, 2, 3].map((n) => ({ value: String(n), label: String(n) })) },
            { kind: 'select', path: 'softStart.quiet.defaultLevel', label: tr('Quiet level otherwise', 'Stille stand verder'), numeric: true, options: [0, 1, 2, 3].map((n) => ({ value: String(n), label: String(n) })) },
            { kind: 'number', path: 'softStart.quiet.durationMin', label: tr('Keep quiet after a start for', 'Na een start stil houden gedurende'), unit: 'min', step: 1 },
          ]}
        />
        {!cfg.softStart.enabled && <p className="t-3 mt-2 text-[13px]">{tr('Works only together with SoftStart.', 'Werkt alleen samen met SoftStart.')}</p>}
      </Panel>

      <Panel id="nightReduction" title={t('fn.nightReduction')} desc={t('fn.nightReduction.d')} status={fs.nightReduction} enabled={cfg.nightReduction.enabled}>
        <ConfigForm
          fields={[
            { kind: 'bool', path: 'nightReduction.active', label: tr('Active now', 'Nu actief') },
            { kind: 'number', path: 'nightReduction.waterCorrection', label: tr('Water temperature correction', 'Correctie watertemperatuur'), unit: 'K', step: 0.5 },
            { kind: 'number', path: 'nightReduction.roomOffset', label: tr('Room setpoint offset (RTC)', 'Verschuiving kamer-setpoint (RTC)'), unit: 'K', step: 0.5 },
          ]}
        />
      </Panel>

      <Panel id="rtcAutomation" title={t('fn.rtcAutomation')} desc={t('fn.rtcAutomation.d')} status={fs.rtcAutomation} enabled={cfg.rtcAutomation.enabled}>
        <ConfigForm
          fields={[
            { kind: 'select', path: 'rtcAutomation.zone', label: t('fn.zone'), options: zones.map((z) => ({ value: z, label: z === 'z1' ? 'Zone 1' : 'Zone 2' })) },
            { kind: 'number', path: 'rtcAutomation.offAboveDt', label: tr('Pause when the room is above setpoint by', 'Pauzeren als de kamer zoveel boven setpoint is'), unit: 'K', step: 0.1 },
            { kind: 'number', path: 'rtcAutomation.onBelowDt', label: tr('Resume at (room minus setpoint)', 'Hervatten bij (kamer min setpoint)'), unit: 'K', step: 0.1 },
            {
              kind: 'select',
              path: 'rtcAutomation.offAction',
              label: tr('How to pause', 'Hoe pauzeren'),
              options: [
                { value: 'auto', label: tr('Hot water only when possible, otherwise off', 'Alleen warm water als dat kan, anders uit') },
                { value: 'power', label: tr('Switch the heat pump off', 'Warmtepomp uitzetten') },
                { value: 'dhwOnly', label: tr('Hot water only', 'Alleen warm water') },
              ],
            },
          ]}
        />
      </Panel>

      <Panel id="pumpSpeed" title={t('fn.pumpSpeed')} desc={t('fn.pumpSpeed.d')} status={fs.pumpSpeed} enabled={cfg.pumpSpeed.enabled}>
        <ConfigForm
          fields={[
            { kind: 'number', path: 'pumpSpeed.idlePercent', label: tr('Standby (compressor off)', 'Stand-by (compressor uit)'), unit: '%', step: 5, min: 0, max: 100 },
            { kind: 'number', path: 'pumpSpeed.heatPercent', label: tr('Room heating', 'Ruimteverwarming'), unit: '%', step: 5, min: 0, max: 100 },
            { kind: 'number', path: 'pumpSpeed.dhwPercent', label: tr('Hot water', 'Warm water'), unit: '%', step: 5, min: 0, max: 100 },
          ]}
        />
      </Panel>

      <Panel id="autoDhw" title={t('fn.autoDhw')} desc={t('fn.autoDhw.d')} status={fs.autoDhw} enabled={cfg.autoDhw.enabled}>
        <ConfigForm
          fields={[
            { kind: 'number', path: 'autoDhw.lowerThreshold', label: tr('Start below', 'Starten onder'), unit: '°C', step: 1 },
            { kind: 'number', path: 'dhw.restoreDelayMin', label: t('settings.restoreDelay'), unit: 'min', step: 1 },
            { kind: 'number', path: 'dhw.upperThreshold', label: t('settings.upper'), unit: '°C', step: 1 },
          ]}
        />
      </Panel>

      <Panel id="solar2dhw" title={t('fn.solar2dhw')} desc={t('fn.solar2dhw.d')} status={fs.solar2dhw} enabled={cfg.solar2dhw.enabled}>
        {fs.solar2dhw?.detail && (
          <p className="t-3 mb-3 text-[13px]">
            {tr('Export now', 'Teruglevering nu')} <span className="num t-ink font-semibold">{fmt(fs.solar2dhw.detail.exportKw as number, 2)} kW</span> · {tr('exported today', 'vandaag teruggeleverd')}{' '}
            <span className="num t-ink font-semibold">{fmt(fs.solar2dhw.detail.exportTodayKwh as number, 1)} kWh</span>
          </p>
        )}
        <ConfigForm
          fields={[
            {
              kind: 'select',
              path: 'solar2dhw.method',
              label: tr('Start when', 'Starten als'),
              options: [
                { value: 'power', label: tr('export power is above the threshold', 'het terugleververmogen boven de drempel is') },
                { value: 'exportToday', label: tr('energy exported today reaches the threshold', 'de teruglevering vandaag de drempel haalt') },
                { value: 'netToday', label: tr('net result today reaches the threshold', 'het netto resultaat vandaag de drempel haalt') },
              ],
            },
            { kind: 'number', path: 'solar2dhw.thresholdKw', label: tr('Power threshold', 'Vermogensdrempel'), unit: 'kW', step: 0.1 },
            { kind: 'number', path: 'solar2dhw.thresholdKwh', label: tr('Energy threshold', 'Energiedrempel'), unit: 'kWh', step: 0.5 },
            { kind: 'number', path: 'solar2dhw.sustainSec', label: tr('Must hold for', 'Moet aanhouden gedurende'), unit: 's', step: 30 },
            { kind: 'number', path: 'solar2dhw.dhwTarget', label: tr('Hot water target during the run', 'Warmwater-doel tijdens de run'), unit: '°C', step: 1 },
            { kind: 'bool', path: 'solar2dhw.useForceDhw', label: tr('Use a forced DHW run', 'Gebruik een geforceerde DHW-run') },
            { kind: 'bool', path: 'solar2dhw.powerOnIfOff', label: tr('Turn the heat pump on if it is off', 'Warmtepomp aanzetten als hij uit staat') },
            { kind: 'bool', path: 'solar2dhw.stopOnImport', label: tr('Stop when importing again', 'Stoppen bij weer afnemen') },
            { kind: 'number', path: 'solar2dhw.completionDelayMin', label: tr('Wait after reaching target', 'Wachten na bereiken doel'), unit: 'min', step: 1 },
            { kind: 'number', path: 'solar2dhw.maxRunsPerDay', label: tr('Runs per day', 'Runs per dag'), step: 1, min: 1, max: 10 },
          ]}
        />
        <p className="t-3 mt-2 text-[13px]">{tr('Needs a grid power sensor (P1). Set it under Sensors.', 'Heeft een netvermogen-sensor (P1) nodig. Stel die in onder Sensoren.')}</p>
      </Panel>

      <Panel id="cool" title={t('fn.cool')} desc={t('fn.cool.d')} status={fs.cool} enabled={cfg.cool.enabled}>
        {fs.cool?.detail && (
          <p className="t-3 mb-3 text-[13px]">
            {tr('Dew point', 'Dauwpunt')} <span className="num t-ink font-semibold">{fmt(fs.cool.detail.dewPoint as number)}°</span> · {tr('lowest allowed', 'laagst toegestaan')}{' '}
            <span className="num t-ink font-semibold">{fmt(fs.cool.detail.lowerLimit as number)}°</span>
          </p>
        )}
        <ConfigForm
          fields={[
            { kind: 'select', path: 'cool.zone', label: t('fn.zone'), options: zones.map((z) => ({ value: z, label: z === 'z1' ? 'Zone 1' : 'Zone 2' })) },
            { kind: 'number', path: 'cool.setpoint', label: tr('Cooling water setpoint', 'Koelwater-setpoint'), unit: '°C', step: 0.5 },
            { kind: 'number', path: 'cool.dewPointMargin', label: tr('Margin above dew point', 'Marge boven dauwpunt'), unit: 'K', step: 0.5 },
            { kind: 'number', path: 'cool.minSetpoint', label: tr('Never below', 'Nooit lager dan'), unit: '°C', step: 0.5 },
            { kind: 'bool', path: 'cool.overrideSafety', label: tr('Ignore the dew point (not recommended)', 'Dauwpunt negeren (niet aanbevolen)') },
          ]}
        />
      </Panel>
    </div>
  );
}
