import type { FunctionStatus, OperatingMode, ZoneId } from '@openclima/core';
import { ArrowRight, ChevronDown, Droplets, Gauge, Home as HomeIcon, ListChecks, ScrollText, Zap } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { action, patchConfig, useStore, type Snapshot } from '../api';
import { Chart, spark, usePalette } from '../components/Chart';
import { EventList } from '../components/events';
import { useHistory } from '../components/period';
import { SystemDiagram } from '../components/SystemDiagram';
import { Button, Card, cx, Dot, fmtL, Pill, Segmented, Select, Stat, Stepper, toast, Toggle } from '../components/ui';
import { stateLabel, useLang, useT, type Lang } from '../i18n';
import { FUNCTIONS, fnEnabled, fnStatus } from './functionDefs';

const MODE_LABELS: Record<Lang, Record<OperatingMode, string>> = {
  en: { heat: 'Heat', cool: 'Cool', auto: 'Auto', dhw: 'Hot water only', heat_dhw: 'Heat + hot water', cool_dhw: 'Cool + hot water', auto_dhw: 'Auto + hot water' },
  nl: { heat: 'Verwarmen', cool: 'Koelen', auto: 'Auto', dhw: 'Alleen warm water', heat_dhw: 'Verwarmen + warm water', cool_dhw: 'Koelen + warm water', auto_dhw: 'Auto + warm water' },
};
export const modeLabels = (lang: Lang) => MODE_LABELS[lang];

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

export const zoneName = (s: Snapshot, z: ZoneId) => s.config.zones[z].name || (z === 'z1' ? 'Zone 1' : 'Zone 2');

/** One phrase for the state of the whole unit. */
function unitState(s: Snapshot, t: (k: string) => string): { text: string; color: string } {
  const hp = s.hp;
  if (!hp.online) return { text: t('home.offline'), color: 'var(--color-alert)' };
  if (hp.power === false) return { text: t('home.off'), color: 'var(--ink-3)' };
  if (hp.defrosting) return { text: t('home.defrost'), color: 'var(--color-outside)' };
  if ((hp.compressorHz ?? 0) > 0) return hp.valve === 'dhw' ? { text: t('home.dhwMode'), color: 'var(--color-dhw)' } : { text: t('home.heating'), color: 'var(--color-flow)' };
  return { text: t('home.standby'), color: 'var(--color-gain)' };
}

/* ------------------------------------------------------------- controls */

function Controls({ s }: { s: Snapshot }) {
  const t = useT();
  const lang = useLang();
  const hp = s.hp;
  return (
    <div className="flex flex-wrap items-center gap-2.5">
      <label className="flex h-[38px] items-center gap-2.5 rounded-[12px] bg-[var(--panel-2)] pl-3.5 pr-2">
        <span className="text-[13.5px] font-bold">{t('home.power')}</span>
        <Toggle size="sm" checked={hp.power === true} onChange={(v) => run(action('power', { on: v }), t)} label={t('home.power')} />
      </label>
      <Select ariaLabel={t('home.mode')} value={(hp.operatingMode ?? 'heat') as OperatingMode} onChange={(m) => run(action('operatingMode', { mode: m }), t)} options={(Object.entries(modeLabels(lang)) as [OperatingMode, string][]).map(([value, label]) => ({ value, label }))} />
      <div className="flex items-center gap-1 rounded-[12px] bg-[var(--panel-2)] pl-3.5">
      <span className="text-[13.5px] font-bold">{t('home.quietShort')}</span>
      <Segmented
        ariaLabel={t('home.quiet')}
        value={String(hp.quietLevel ?? 0)}
        onChange={(v) => run(action('quietLevel', { value: Number(v) }), t)}
        options={[
          { value: '0', label: t('home.quietOff') },
          { value: '1', label: '1' },
          { value: '2', label: '2' },
          { value: '3', label: '3' },
        ]}
      />
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- zones */

type H = Record<string, [number, number][]>;

function ZoneCard({ s, z, h, from }: { s: Snapshot; z: ZoneId; h: H; from: number }) {
  const t = useT();
  const lang = useLang();
  const p = usePalette();
  const [open, setOpen] = useState(false);
  const cfg = s.config;
  const zc = s.status?.zones[z];
  const method = s.hp.heatControl ?? 'direct';
  const rtcOn = cfg.rtc[z].enabled;
  const controlled = cfg.zones[z].control;
  const cccDrives = controlled && method === 'direct' && cfg.ccc[z].enabled;
  const room = s.inputs.roomTemp[z].value;
  const key = z === 'z1' ? 'roomZ1' : 'roomZ2';
  const option = useMemo(() => spark(p, { data: h[key], color: p.room, unit: '°C', lang, from, to: Date.now(), name: t('zone.room') }), [h, p, lang, from]);
  const waterValue = method === 'curve' ? (controlled ? cfg.zones[z].manualShift : s.hp.zones[z].heatRequest) : controlled ? cfg.zones[z].manualSetpoint : s.hp.zones[z].waterTarget;
  const chain = zc
    ? ([
        [cfg.ccc[z].enabled && method === 'direct' ? t('fn.ccc.short') : t('zone.base'), zc.base, true],
        ['RTC', zc.rtc, rtcOn],
        [t('fn.nightReduction'), zc.nightReduction, cfg.nightReduction.enabled],
        ['SoftStart', zc.softStart, cfg.softStart.enabled],
      ] as [string, number | undefined, boolean][]).filter(([, , on]) => on)
    : [];

  return (
    <Card title={zoneName(s, z)} icon={HomeIcon} className="h-full" aside={zc?.held ? <Pill tone="muted">{t(`held.${zc.held}`)}</Pill> : undefined}>
      <div className="flex items-end justify-between gap-4">
        <Stat value={fmtL(room, 1, lang)} unit="°C" color="var(--color-room)" label={t('zone.room')} size="lg" />
        {controlled && zc?.target !== undefined && (
          <div className="text-right">
            <div className="metric glow text-[26px]" style={{ color: 'var(--color-flow)' }}>
              {zc.target}
              <span className="ml-0.5 text-[14px] font-bold">{method === 'curve' ? 'K' : '°'}</span>
            </div>
            <div className="t-3 mt-1.5 text-[12.5px] font-semibold">{method === 'curve' ? t('zone.shiftSent') : t('zone.final')}</div>
          </div>
        )}
      </div>
      <div className="-mx-1 mt-3">
        <Chart option={option} height={64} />
      </div>

      <div className="well mt-3 grid gap-3.5 px-4 py-3.5">
        {rtcOn && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13.5px] font-bold">{t('zone.roomSetpoint')}</span>
            <Stepper size="md" color="var(--color-room)" label={t('zone.roomSetpoint')} value={cfg.rtc[z].roomSetpoint} step={0.5} min={10} max={28} onChange={(v) => run(action('roomSetpoint', { zone: z, value: v }), t)} />
          </div>
        )}
        {!cccDrives && (
          <div className="flex items-center justify-between gap-3">
            <span className="text-[13.5px] font-bold">{method === 'curve' ? t('zone.shift') : t('zone.water')}</span>
            <Stepper size="md" label={method === 'curve' ? t('zone.shift') : t('zone.water')} unit={method === 'curve' ? 'K' : '°'} value={waterValue} step={1} min={method === 'curve' ? -5 : 20} max={method === 'curve' ? 5 : 60} onChange={(v) => run(action('zoneWater', { zone: z, value: v }), t)} />
          </div>
        )}
        {cccDrives && !rtcOn && <p className="t-3 text-[13px]">{t('zone.byCurve')}</p>}
      </div>

      {controlled && zc ? (
        <div className="mt-3 px-1">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="t-3 flex items-center gap-1.5 text-[13px] font-semibold hover:t-ink">
            <ChevronDown size={15} strokeWidth={2.4} className={cx('transition-transform', open && 'rotate-180')} />
            {t('zone.chain')}
          </button>
          {open && (
            <dl className="mt-2.5 grid gap-1.5 text-[13.5px]">
              {chain.map(([label, v], i) => (
                <div key={label} className="flex justify-between gap-3">
                  <dt className="t-2">{label}</dt>
                  <dd className="num font-bold">{i === 0 ? fmtL(v, 1, lang) : `${(v ?? 0) < 0 ? '-' : '+'} ${fmtL(Math.abs(v ?? 0), 1, lang)}`}</dd>
                </div>
              ))}
              <div className="flex justify-between gap-3 border-t b-line pt-1.5">
                <dt className="font-bold">{t('zone.calculated')}</dt>
                <dd className="num font-extrabold">{fmtL(zc.final, 1, lang)}</dd>
              </div>
            </dl>
          )}
        </div>
      ) : (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3 px-1">
          <span className="t-3 text-[13px]">{t('zone.notControlled')}</span>
          <Button size="sm" onClick={() => run(patchConfig({ zones: { [z]: { control: true } } }), t)}>
            {t('zone.manage')}
          </Button>
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------ hot water */

function DhwCard({ s, h, from }: { s: Snapshot; h: H; from: number }) {
  const t = useT();
  const lang = useLang();
  const p = usePalette();
  const dhwRun = s.dhwRun;
  const option = useMemo(() => spark(p, { data: h.dhw, color: p.dhw, unit: '°C', lang, from, to: Date.now(), target: h.dhwTarget, targetName: t('dhw.target'), name: t('dhw.tank') }), [h, p, lang, from]);
  return (
    <Card title={t('dhw.title')} icon={Droplets} className="h-full" aside={dhwRun ? <Pill tone="active">{stateLabel(t, dhwRun.phase)}</Pill> : s.hp.valve === 'dhw' ? <Pill tone="active">{t('home.dhwMode')}</Pill> : undefined}>
      <Stat value={fmtL(s.hp.dhwTemp, 1, lang)} unit="°C" color="var(--color-dhw)" label={t('dhw.tank')} size="lg" />
      <div className="-mx-1 mt-3">
        <Chart option={option} height={64} />
      </div>
      <div className="well mt-3 grid gap-3.5 px-4 py-3.5">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13.5px] font-bold">{t('dhw.target')}</span>
          <Stepper size="md" color="var(--color-dhw)" label={t('dhw.target')} value={s.hp.dhwTarget} step={1} min={40} max={75} onChange={(v) => run(action('dhwTarget', { value: v }), t)} />
        </div>
        <div className="grid grid-cols-2 gap-2">
          {dhwRun ? (
            <Button className="col-span-2" kind="danger" onClick={() => run(action('dhwRun', { kind: 'stop' }), t)}>
              {t('dhw.stop')}
            </Button>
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
    </Card>
  );
}

/* ----------------------------------------------------------- compressor */

function CompressorCard({ s, h, from }: { s: Snapshot; h: H; from: number }) {
  const t = useT();
  const lang = useLang();
  const p = usePalette();
  const hp = s.hp;
  const option = useMemo(() => spark(p, { data: h.hz, color: p.comp, unit: 'Hz', lang, from, to: Date.now(), name: t('home.compressor'), digits: 0 }), [h, p, lang, from]);
  const ss = s.config.softStart.enabled ? s.softStart.phase : undefined;
  return (
    <Card title={t('home.compressor')} icon={Gauge} className="h-full" aside={hp.defrosting ? <Pill tone="active">{t('home.defrost')}</Pill> : ss && ss !== 'idle' ? <Pill>SoftStart: {stateLabel(t, ss)}</Pill> : undefined}>
      <div className="flex items-end justify-between gap-4">
        <Stat value={String(hp.compressorHz ?? 0)} unit="Hz" color="var(--color-comp)" label={t('home.frequency')} size="lg" />
        <div className="grid grid-cols-2 gap-x-5 text-right">
          <Stat value={fmtL(hp.outletTemp, 1, lang)} unit="°" color="var(--color-flow)" label={t('home.flow')} size="sm" />
          <Stat value={fmtL(hp.inletTemp, 1, lang)} unit="°" color="var(--color-return)" label={t('home.return')} size="sm" />
        </div>
      </div>
      <div className="-mx-1 mt-3">
        <Chart option={option} height={64} />
      </div>
      <div className="well mt-3 px-4 py-3.5">
        <div className="label mb-2">{t('home.today')}</div>
        <dl className="grid grid-cols-3 gap-2">
          {[
            [t('home.starts'), String(s.today.compressorStarts)],
            [t('home.avgRun'), s.today.avgRunMinutes === null ? '–' : `${s.today.avgRunMinutes} min`],
            [t('home.defrosts'), String(s.today.defrosts)],
          ].map(([k, v]) => (
            <div key={k} className="flex flex-col-reverse">
              <dt className="t-3 text-[12px] font-semibold">{k}</dt>
              <dd className="num text-[19px] font-extrabold tracking-[-0.02em]">{v}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Card>
  );
}

/* -------------------------------------------------------------- energy */

function EnergyCard({ s }: { s: Snapshot }) {
  const t = useT();
  const lang = useLang();
  const pw = s.hp.power_;
  const usedW = (pw.heatConsumption ?? 0) + (pw.dhwConsumption ?? 0) + (pw.coolConsumption ?? 0);
  const madeW = (pw.heatProduction ?? 0) + (pw.dhwProduction ?? 0) + (pw.coolProduction ?? 0);
  const cop = usedW > 50 ? madeW / usedW : null;
  const d = s.today;
  return (
    <Card title={t('home.energy')} icon={Zap} className="lg:col-span-4" aside={<span className="font-semibold">{t('home.now')}</span>}>
      <div className="grid grid-cols-2 gap-x-4 gap-y-6">
        <Stat value={fmtL(usedW, 0, lang)} unit="W" arrow="down" color="var(--color-power)" label={t('home.consumption')} size="md" />
        <Stat value={fmtL(madeW, 0, lang)} unit="W" arrow="up" color="var(--color-heat)" label={t('home.heatDelivered')} size="md" />
      </div>
      <div className="mt-6">
        <Stat value={fmtL(cop, 1, lang)} color="var(--color-gain)" label={t('home.copNow')} size="xl" />
      </div>
      <div className="mt-6 border-t b-line pt-4">
        <div className="label mb-3">{t('home.today')}</div>
        <div className="grid grid-cols-3 gap-3">
          <Stat value={fmtL(d.consumptionKwh, 1, lang)} unit="kWh" color="var(--color-power)" label={t('home.used')} size="sm" />
          <Stat value={fmtL(d.productionKwh, 1, lang)} unit="kWh" color="var(--color-heat)" label={t('home.delivered')} size="sm" />
          <Stat value={fmtL(d.cop, 1, lang)} color="var(--color-gain)" label="COP" size="sm" />
        </div>
      </div>
    </Card>
  );
}

/* ---------------------------------------------------- active functions */

function FunctionsNow({ s, className }: { s: Snapshot; className?: string }) {
  const t = useT();
  const on = FUNCTIONS.filter((f) => fnEnabled(s, f));
  return (
    <Card
      title={t('home.functionsNow')}
      icon={ListChecks}
      className={className}
      aside={
        <Link to="/functions" className="font-semibold text-[var(--color-accent)] hover:underline">
          {t('home.allFunctions')}
        </Link>
      }
    >
      {on.length === 0 ? (
        <p className="t-3 text-[13.5px]">{t('home.noFunctions')}</p>
      ) : (
        <ul className="-mx-2 grid">
          {on.map((f) => {
            const st: FunctionStatus | undefined = fnStatus(s, f);
            const color = st?.active ? 'var(--color-accent)' : st && !st.available ? 'var(--color-warn)' : 'var(--ink-3)';
            return (
              <li key={f.id}>
                <Link to={`/functions/${f.id}`} className="group flex items-center gap-3 rounded-[12px] px-2 py-2.5 hover:bg-[var(--panel-2)]">
                  <Dot color={color} />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-bold">{t(f.title)}</span>
                  <span className="t-3 truncate text-[13px] font-semibold">{st ? stateLabel(t, st.state) : ''}</span>
                  <ArrowRight size={15} className="t-3 opacity-0 transition-opacity group-hover:opacity-100" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
      {s.pending.length > 0 && (
        <div className="well mt-3 flex items-center gap-2.5 px-3.5 py-2.5 text-[13px] font-semibold">
          <Dot color="var(--color-heat)" pulse />
          <span className="t-2 shrink-0">{t('status.pending', { n: s.pending.length })}:</span>
          <span className="truncate">{s.pending.map((x) => x.label).join(', ')}</span>
        </div>
      )}
    </Card>
  );
}

/* ----------------------------------------------------------------- page */

const SPARK_KEYS = ['roomZ1', 'roomZ2', 'dhw', 'dhwTarget', 'hz'];
const SPARK_SPAN = 6 * 3600_000;

export function HomePage() {
  const s = useStore((x) => x.snap);
  const events = useStore((x) => x.events);
  const t = useT();
  const lang = useLang();
  const [from] = useState(() => Date.now() - SPARK_SPAN);
  const [to] = useState(() => Date.now());
  const h = useHistory(SPARK_KEYS, from, to, true);
  if (!s) return null;
  const hp = s.hp;
  const zones: ZoneId[] = hp.activeZones === 'both' ? ['z1', 'z2'] : hp.activeZones === 'z2' ? ['z2'] : ['z1'];
  const st = unitState(s, t);
  const shown = events.filter((e) => e.level !== 'debug').slice(0, 7);
  const two = zones.length === 2;

  return (
    <div>
      <header className="mb-7 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <div className="t-3 text-[13.5px] font-semibold">{hp.model.name ?? t('home.power')}</div>
          <h1 className="mt-1 flex items-center gap-3 text-[30px] font-extrabold leading-tight tracking-[-0.03em] md:text-[36px]">
            <Dot color={st.color} pulse={(hp.compressorHz ?? 0) > 0} />
            {st.text}
          </h1>
        </div>
        <Controls s={s} />
      </header>

      <div className="grid gap-4 lg:grid-cols-12">
        <section className="card flex items-center overflow-hidden px-3 py-4 lg:col-span-8">
          <SystemDiagram hp={hp} inputs={s.inputs} />
        </section>
        <EnergyCard s={s} />

        {zones.map((z) => (
          <div key={z} className="lg:col-span-6 xl:col-span-4">
            <ZoneCard s={s} z={z} h={h} from={from} />
          </div>
        ))}
        {hp.dhwInstalled !== false && (
          <div className="lg:col-span-6 xl:col-span-4">
            <DhwCard s={s} h={h} from={from} />
          </div>
        )}
        <div className="lg:col-span-6 xl:col-span-4">
          <CompressorCard s={s} h={h} from={from} />
        </div>

        <FunctionsNow s={s} className={cx('lg:col-span-6', two ? 'xl:col-span-4' : 'xl:col-span-6')} />
        <Card
          title={t('home.recent')}
          icon={ScrollText}
          className={cx('lg:col-span-12', two ? 'xl:col-span-4' : 'xl:col-span-6')}
          aside={
            <Link to="/history/log" className="font-semibold text-[var(--color-accent)] hover:underline">
              {t('home.allEvents')}
            </Link>
          }
        >
          <EventList events={shown} lang={lang} now={s.now} compact />
        </Card>
      </div>
    </div>
  );
}
