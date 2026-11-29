import type { OperatingMode, ZoneId } from '@openclima/core';
import { ChevronDown, Droplets, Flame, Gauge, Home as HomeIcon, Plug, Sun, Thermometer } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { action, patchConfig, useStore, type DaySummary, type Snapshot } from '../api';
import { area, baseOption, COLORS, line, type EOption } from '../components/Chart';
import { EventList } from '../components/events';
import { MetricCard } from '../components/MetricCard';
import { PeriodBar, sumSeries, useDays, useHistory, useRange, type Range, type Series } from '../components/period';
import { SystemDiagram } from '../components/SystemDiagram';
import { Button, cx, fmt, Pill, Select, Stepper, toast, Toggle } from '../components/ui';
import { stateLabel, useLang, useT, type Lang } from '../i18n';

const MODE_LABELS: Record<'en' | 'nl', Record<OperatingMode, string>> = {
  en: { heat: 'Heat', cool: 'Cool', auto: 'Auto', dhw: 'Hot water only', heat_dhw: 'Heat + hot water', cool_dhw: 'Cool + hot water', auto_dhw: 'Auto + hot water' },
  nl: { heat: 'Verwarmen', cool: 'Koelen', auto: 'Auto', dhw: 'Alleen warm water', heat_dhw: 'Verwarmen + warm water', cool_dhw: 'Koelen + warm water', auto_dhw: 'Auto + warm water' },
};
export const modeLabels = (lang: 'en' | 'nl') => MODE_LABELS[lang];

export async function run(p: Promise<{ ok: boolean; message?: string; deferred?: boolean }>, t: (k: string) => string) {
  try {
    const r = await p;
    if (r.message) toast(r.message, r.ok ? 'ok' : 'warn');
    else if (!r.ok) toast('Failed', 'warn');
    return r;
  } catch (e) {
    toast((e as Error).message || t('unsaved'), 'warn');
    return { ok: false };
  }
}

const fmtL = (v: number | null | undefined, digits: number, lang: Lang) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '–';
  return v.toLocaleString(lang === 'nl' ? 'nl-NL' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
};

function chartOf(series: unknown[], range: Range): EOption {
  const b = baseOption();
  return { ...b, xAxis: { ...(b.xAxis as object), min: range.from, max: range.live ? Date.now() : range.to }, series } as EOption;
}

function sumDays(days: DaySummary[], k: keyof DaySummary): number {
  return days.reduce((a, d) => a + (typeof d[k] === 'number' ? (d[k] as number) : 0), 0);
}
function avg(series: [number, number][] | undefined): number | undefined {
  if (!series?.length) return undefined;
  return series.reduce((a, [, v]) => a + v, 0) / series.length;
}

/* ------------------------------------------------------------------ cards */

function SystemCard({ s }: { s: Snapshot }) {
  const t = useT();
  const lang = useLang();
  const hp = s.hp;
  return (
    <section className="surface overflow-hidden px-3 pb-3 pt-4 md:col-span-2">
      <SystemDiagram hp={hp} inputs={s.inputs} />
      <div className="mt-2 flex flex-wrap items-center gap-3 rounded-2xl bg-[var(--panel-2)] px-4 py-3">
        <label className="flex items-center gap-2.5">
          <Toggle checked={hp.power === true} onChange={(v) => run(action('power', { on: v }), t)} label={t('home.power')} />
          <span className="font-semibold">{t('home.power')}</span>
        </label>
        <Select
          ariaLabel="Operating mode"
          value={(hp.operatingMode ?? 'heat') as OperatingMode}
          onChange={(m) => run(action('operatingMode', { mode: m }), t)}
          options={(Object.entries(modeLabels(lang)) as [OperatingMode, string][]).map(([value, label]) => ({ value, label }))}
        />
        <Select
          ariaLabel="Quiet mode"
          value={String(hp.quietLevel ?? 0)}
          onChange={(v) => run(action('quietLevel', { value: Number(v) }), t)}
          options={[0, 1, 2, 3].map((n) => ({ value: String(n), label: n === 0 ? (lang === 'nl' ? 'Stil: uit' : 'Quiet: off') : `${lang === 'nl' ? 'Stil' : 'Quiet'}: ${n}` }))}
        />
      </div>
    </section>
  );
}

function ZoneControls({ s, z }: { s: Snapshot; z: ZoneId }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const cfg = s.config;
  const zc = s.status?.zones[z];
  const method = s.hp.heatControl ?? 'direct';
  const rtcOn = cfg.rtc[z].enabled;
  const controlled = cfg.zones[z].control;
  const waterValue = method === 'curve' ? cfg.zones[z].manualShift : cfg.zones[z].manualSetpoint;
  const unitWater = method === 'curve' ? s.hp.zones[z].heatRequest : s.hp.zones[z].waterTarget;
  const chain: [string, number | undefined, boolean][] = zc
    ? [
        [cfg.ccc[z].enabled && method === 'direct' ? 'CCC' : t('zone.base'), zc.base, true],
        ['RTC', zc.rtc, rtcOn],
        [t('fn.nightReduction'), zc.nightReduction, cfg.nightReduction.enabled],
        ['SoftStart', zc.softStart, cfg.softStart.enabled],
      ]
    : [];
  return (
    <div className="mt-3 rounded-2xl bg-[var(--panel-2)] px-4 py-3.5">
      <div className="flex flex-wrap gap-x-8 gap-y-4">
        {rtcOn && (
          <div>
            <div className="t-3 mb-1.5 text-[13px]">{t('zone.roomSetpoint')}</div>
            <Stepper label={t('zone.roomSetpoint')} value={cfg.rtc[z].roomSetpoint} step={0.5} min={10} max={28} onChange={(v) => run(action('roomSetpoint', { zone: z, value: v }), t)} />
          </div>
        )}
        {!(controlled && method === 'direct' && cfg.ccc[z].enabled) && (
          <div>
            <div className="t-3 mb-1.5 text-[13px]">{method === 'curve' ? t('zone.shift') : t('zone.water')}</div>
            <Stepper
              size={rtcOn ? 'md' : 'lg'}
              label={method === 'curve' ? t('zone.shift') : t('zone.water')}
              unit={method === 'curve' ? 'K' : '°C'}
              value={controlled ? waterValue : unitWater}
              step={1}
              min={method === 'curve' ? -5 : 20}
              max={method === 'curve' ? 5 : 60}
              onChange={(v) => run(action('zoneWater', { zone: z, value: v }), t)}
            />
          </div>
        )}
        {controlled && zc?.target !== undefined && (
          <div className="ml-auto text-right">
            <div className="t-3 mb-1.5 text-[13px]">{t('zone.final')}</div>
            <div className="metric text-[30px]">
              {zc.target}
              <span className="t-3 ml-0.5 text-[15px] font-semibold">{method === 'curve' ? 'K' : '°C'}</span>
            </div>
          </div>
        )}
      </div>
      {controlled && zc ? (
        <>
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="t-3 mt-3 flex items-center gap-1.5 text-[13px] hover:t-ink">
            <ChevronDown size={15} className={cx('transition-transform', open && 'rotate-180')} />
            {t('zone.chain')}
            {zc.held && <Pill>{t(`held.${zc.held}`)}</Pill>}
          </button>
          {open && (
            <div className="num mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[15px]">
              {chain
                .filter(([, , on]) => on)
                .map(([label, v], i) => (
                  <span key={label} className="whitespace-nowrap">
                    {i > 0 && <span className="t-3 mr-2">{(v ?? 0) < 0 ? '−' : '+'}</span>}
                    <span className="font-bold">{i === 0 ? fmt(v, 1) : fmt(Math.abs(v ?? 0), 1)}</span>
                    <span className="t-3 ml-1 font-sans text-[12.5px]">{label}</span>
                  </span>
                ))}
              <span className="t-3">=</span>
              <span className="font-bold">{fmt(zc.final, 1)}</span>
            </div>
          )}
        </>
      ) : (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <span className="t-3 text-[13px]">{t('zone.notControlled')}</span>
          <Button onClick={() => run(patchConfig({ zones: { [z]: { control: true } } }), t)}>{t('zone.manage')}</Button>
        </div>
      )}
    </div>
  );
}

function DhwControls({ s }: { s: Snapshot }) {
  const t = useT();
  const run_ = s.dhwRun;
  return (
    <div className="mt-3 flex flex-wrap items-center gap-4 rounded-2xl bg-[var(--panel-2)] px-4 py-3.5">
      <div>
        <div className="t-3 mb-1.5 text-[13px]">{t('dhw.target')}</div>
        <Stepper label={t('dhw.target')} value={s.hp.dhwTarget} step={1} min={40} max={75} size="md" onChange={(v) => run(action('dhwTarget', { value: v }), t)} />
      </div>
      <div className="ml-auto flex flex-wrap gap-2">
        {run_ ? (
          <>
            <Pill tone="warm">{stateLabel(t, run_.phase)}</Pill>
            <Button onClick={() => run(action('dhwRun', { kind: 'stop' }), t)}>{t('dhw.stop')}</Button>
          </>
        ) : (
          <>
            <Button kind="primary" onClick={() => run(action('dhwRun', { kind: 'force' }), t)}>
              {t('dhw.start')}
            </Button>
            <Button onClick={() => run(action('dhwRun', { kind: 'sterilization' }), t)}>{t('dhw.sterilize')}</Button>
          </>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- page */

const KEYS = ['outside', 'outlet', 'inlet', 'target', 'roomZ1', 'roomZ2', 'dhw', 'dhwTarget', 'hz', 'heatW', 'dhwW', 'heatProdW', 'dhwProdW', 'defrost'];

export function HomePage() {
  const s = useStore((x) => x.snap);
  const events = useStore((x) => x.events);
  const t = useT();
  const lang = useLang();
  const range = useRange(lang);
  const h: Series = useHistory(KEYS, range);
  const days = useDays(range);
  const live = range.live && range.to - range.from <= 6 * 3600_000;

  const charts = useMemo(() => {
    const consumption = sumSeries(h.heatW, h.dhwW);
    const production = sumSeries(h.heatProdW, h.dhwProdW);
    const defrostAreas: [{ xAxis: number }, { xAxis: number }][] = [];
    let start: number | undefined;
    for (const [ts, v] of h.defrost ?? []) {
      if (v >= 0.5 && start === undefined) start = ts;
      if (v < 0.5 && start !== undefined) {
        defrostAreas.push([{ xAxis: start }, { xAxis: ts }]);
        start = undefined;
      }
    }
    const dashed = { lineStyle: { width: 1.4, type: 'dashed', color: COLORS.slate } };
    return {
      power: chartOf([area('W', consumption, COLORS.power)], range),
      heat: chartOf([area('W', production, COLORS.heat)], range),
      flow: chartOf([area(t('home.flow'), h.outlet, COLORS.hot), line(t('home.return'), h.inlet, COLORS.heat, { lineStyle: { width: 1.4, color: COLORS.heat } }), line(t('home.target'), h.target, COLORS.slate, dashed)], range),
      hz: chartOf([area('Hz', h.hz, COLORS.water, { markArea: { silent: true, itemStyle: { color: 'rgba(59,130,246,0.2)' }, data: defrostAreas } })], range),
      roomZ1: chartOf([area('°C', h.roomZ1, COLORS.water)], range),
      roomZ2: chartOf([area('°C', h.roomZ2, COLORS.water)], range),
      dhw: chartOf([area('°C', h.dhw, COLORS.pink), line(t('dhw.target'), h.dhwTarget, COLORS.slate, dashed)], range),
      outside: chartOf([area('°C', h.outside, COLORS.cold)], range),
    };
  }, [h, range, t]);

  if (!s) return null;
  const hp = s.hp;
  const zones: ZoneId[] = hp.activeZones === 'both' ? ['z1', 'z2'] : hp.activeZones === 'z2' ? ['z2'] : ['z1'];
  const p = hp.power_;
  const consumedW = (p.heatConsumption ?? 0) + (p.dhwConsumption ?? 0) + (p.coolConsumption ?? 0);
  const producedW = (p.heatProduction ?? 0) + (p.dhwProduction ?? 0) + (p.coolProduction ?? 0);
  const copNow = consumedW > 50 ? producedW / consumedW : null;
  const consumedKwh = sumDays(days, 'consumptionKwh');
  const producedKwh = sumDays(days, 'productionKwh');
  const copPeriod = consumedKwh > 0.05 ? producedKwh / consumedKwh : null;
  const starts = sumDays(days, 'compressorStarts');
  const hours = sumDays(days, 'compressorHours');
  const defrosts = sumDays(days, 'defrosts');
  const ddays = sumDays(days, 'degreeDays');
  const shown = events.filter((e) => e.level !== 'debug' && e.source !== 'shadow').slice(0, 8);
  const room = (z: ZoneId) => (live ? s.inputs.roomTemp[z].value : avg(h[z === 'z1' ? 'roomZ1' : 'roomZ2']));
  const dd = lang === 'nl' ? 'graaddagen' : 'degree days';

  return (
    <div className="pb-40">
      <header className="mb-5 flex items-end justify-between gap-4">
        <div>
          <div className="t-3 text-[17px] font-semibold">{hp.model.name ?? 'OpenClima'}</div>
          <h1 className="metric text-[46px] md:text-[54px]">{range.title}</h1>
        </div>
      </header>

      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
        {live && <SystemCard s={s} />}

        <MetricCard
          color={COLORS.power}
          arrow="down"
          value={live ? fmtL(consumedW, 0, lang) : fmtL(consumedKwh, 1, lang)}
          unit={live ? 'W' : 'kWh'}
          label={lang === 'nl' ? 'Stroomverbruik' : 'Electricity used'}
          aside={live ? `${fmtL(s.today.consumptionKwh, 1, lang)} kWh` : undefined}
          icon={Plug}
          chart={charts.power}
        />
        <MetricCard
          color={COLORS.heat}
          arrow="up"
          value={live ? fmtL(producedW, 0, lang) : fmtL(producedKwh, 1, lang)}
          unit={live ? 'W' : 'kWh'}
          label={lang === 'nl' ? 'Warmte geleverd' : 'Heat delivered'}
          aside={`COP ${fmtL(live ? copNow : copPeriod, 1, lang)}`}
          icon={Flame}
          chart={charts.heat}
        />

        {zones.map((z) => (
          <MetricCard
            key={z}
            color={COLORS.water}
            value={fmtL(room(z), 1, lang)}
            unit="°C"
            label={`${t('zone.room')} · ${s.config.zones[z].name || (z === 'z1' ? 'Zone 1' : 'Zone 2')}`}
            aside={s.config.rtc[z].enabled ? `${lang === 'nl' ? 'doel' : 'target'} ${fmtL(s.config.rtc[z].roomSetpoint, 1, lang)}°` : undefined}
            icon={HomeIcon}
            chart={z === 'z1' ? charts.roomZ1 : charts.roomZ2}
            chartHeight={150}
          >
            {live && <ZoneControls s={s} z={z} />}
          </MetricCard>
        ))}

        <MetricCard
          color={COLORS.hot}
          value={fmtL(live ? hp.outletTemp : avg(h.outlet), 1, lang)}
          unit="°C"
          label={t('home.flow')}
          aside={live ? `${t('home.target')} ${fmtL(hp.mainTargetTemp, 0, lang)}°` : undefined}
          icon={Thermometer}
          chart={charts.flow}
        />

        <MetricCard
          color={COLORS.water}
          value={live ? String(hp.compressorHz ?? 0) : fmtL(hours, 1, lang)}
          unit={live ? 'Hz' : lang === 'nl' ? 'uur' : 'h'}
          label={live ? t('home.compressor') : lang === 'nl' ? 'Compressor gedraaid' : 'Compressor running'}
          aside={live ? (hp.defrosting ? t('home.defrost') : s.config.softStart.enabled ? `SoftStart: ${stateLabel(t, s.softStart.phase)}` : undefined) : undefined}
          icon={Gauge}
          chart={charts.hz}
        >
          <dl className="mt-1 grid grid-cols-3 gap-2 border-t b-line pt-3">
            {[
              [t('home.starts'), String(live ? s.today.compressorStarts : starts)],
              [t('home.avgRun'), live ? (s.today.avgRunMinutes === null ? '–' : `${s.today.avgRunMinutes} min`) : starts ? `${Math.round((hours * 60) / starts)} min` : '–'],
              [t('home.defrosts'), String(live ? s.today.defrosts : defrosts)],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="t-3 text-[13px]">{k}</dt>
                <dd className="text-[20px] font-bold">{v}</dd>
              </div>
            ))}
          </dl>
        </MetricCard>

        {hp.dhwInstalled !== false && (
          <MetricCard
            color={COLORS.pink}
            value={fmtL(live ? hp.dhwTemp : avg(h.dhw), live ? 1 : 0, lang)}
            unit="°C"
            label={t('dhw.title')}
            aside={`${t('dhw.target')} ${fmtL(hp.dhwTarget, 0, lang)}°`}
            icon={Droplets}
            chart={charts.dhw}
            chartHeight={150}
          >
            {live && <DhwControls s={s} />}
          </MetricCard>
        )}

        <MetricCard
          color={COLORS.cold}
          value={fmtL(live ? s.inputs.outsideTemp.value : avg(h.outside), 1, lang)}
          unit="°C"
          label={t('home.outside')}
          aside={live ? (s.today.degreeDays !== null ? `${fmtL(s.today.degreeDays, 1, lang)} ${dd}` : undefined) : `${fmtL(ddays, 1, lang)} ${dd}`}
          icon={Sun}
          chart={charts.outside}
          chartHeight={150}
        />

        <section className="surface px-5 py-4 md:col-span-2 2xl:col-span-1">
          <div className="mb-2 flex items-baseline justify-between">
            <h2 className="text-[19px] font-bold">{t('home.recent')}</h2>
            <Link to="/events" className="text-[14px] font-medium text-[var(--color-water)] hover:underline">
              {t('home.allEvents')}
            </Link>
          </div>
          <EventList events={shown} lang={lang} now={s.now} compact />
        </section>
      </div>
      <PeriodBar lang={lang} />
    </div>
  );
}
