import type { OperatingMode, ZoneId } from '@openclima/core';
import { Link } from 'react-router-dom';
import { action, patchConfig, useStore, type Snapshot } from '../api';
import { EventList } from '../components/events';
import { SystemDiagram } from '../components/SystemDiagram';
import { Button, cx, fmt, Pill, Section, Select, Stepper, toast, Toggle } from '../components/ui';
import { stateLabel, useLang, useT } from '../i18n';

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

function Header({ s }: { s: Snapshot }) {
  const t = useT();
  const lang = useLang();
  const hp = s.hp;
  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <label className="flex items-center gap-2.5">
        <Toggle checked={hp.power === true} onChange={(v) => run(action('power', { on: v }), t)} label={t('home.power')} />
        <span className="font-medium">{t('home.power')}</span>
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
      {hp.model.name && <span className="t-3 ml-auto text-[13px]">{hp.model.name}</span>}
    </div>
  );
}

function Zone({ s, z }: { s: Snapshot; z: ZoneId }) {
  const t = useT();
  const cfg = s.config;
  const zc = s.status?.zones[z];
  const room = s.inputs.roomTemp[z];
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
    <div className="surface p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-[16px] font-semibold">{cfg.zones[z].name || (z === 'z1' ? 'Zone 1' : 'Zone 2')}</h3>
          <div className="t-3 text-[13px]">
            {t('zone.room')}{' '}
            <span className={cx('num text-[15px] font-semibold', room.stale ? 't-3' : 't-ink')}>{fmt(room.value)}°</span>
            {room.origin === 'heatpump' && <span className="ml-1">({t('sensors.fromHp')})</span>}
            {room.stale && room.value !== undefined && <span className="ml-1 text-[var(--color-alert)]">{t('sensors.stale')}</span>}
          </div>
        </div>
        {zc?.target !== undefined && controlled && (
          <div className="text-right">
            <div className="num text-[26px] font-semibold leading-none">
              {zc.target}
              <span className="t-3 text-[14px]">{method === 'curve' ? ' K' : '°'}</span>
            </div>
            <div className="t-3 text-[12.5px]">{t('zone.final')}</div>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-x-8 gap-y-4">
        {rtcOn && (
          <div>
            <div className="t-2 mb-1.5 text-[13px]">{t('zone.roomSetpoint')}</div>
            <Stepper label={t('zone.roomSetpoint')} value={cfg.rtc[z].roomSetpoint} step={0.5} min={10} max={28} onChange={(v) => run(action('roomSetpoint', { zone: z, value: v }), t)} />
          </div>
        )}
        {!(controlled && method === 'direct' && cfg.ccc[z].enabled) && (
        <div>
          <div className="t-2 mb-1.5 text-[13px]">{method === 'curve' ? t('zone.shift') : t('zone.water')}</div>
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
      </div>

      {controlled && zc ? (
        <div className="mt-5 border-t b-line pt-3">
          <div className="t-3 mb-1.5 text-[12.5px]">{t('zone.chain')}</div>
          <div className="num flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[15px]">
            {chain
              .filter(([, , on]) => on)
              .map(([label, v], i) => (
                <span key={label} className="whitespace-nowrap">
                  {i > 0 && <span className="t-3 mr-2">{(v ?? 0) < 0 ? '−' : '+'}</span>}
                  <span className="font-semibold">{i === 0 ? fmt(v, 1) : fmt(Math.abs(v ?? 0), 1)}</span>
                  <span className="t-3 ml-1 font-sans text-[12.5px]">{label}</span>
                </span>
              ))}
            <span className="t-3">=</span>
            <span className="font-semibold">{fmt(zc.final, 1)}</span>
            {zc.held && <Pill>{t(`held.${zc.held}`)}</Pill>}
          </div>
        </div>
      ) : (
        <div className="mt-5 flex items-center justify-between gap-3 border-t b-line pt-3">
          <span className="t-3 text-[13px]">{t('zone.notControlled')}</span>
          <Button onClick={() => run(patchConfig({ zones: { [z]: { control: true } } }), t)}>{t('zone.manage')}</Button>
        </div>
      )}
    </div>
  );
}

function Dhw({ s }: { s: Snapshot }) {
  const t = useT();
  const hp = s.hp;
  if (hp.dhwInstalled === false) return null;
  const run_ = s.dhwRun;
  return (
    <div className="surface p-5">
      <div className="mb-4 flex items-start justify-between">
        <div>
          <h3 className="text-[16px] font-semibold">{t('dhw.title')}</h3>
          <div className="t-3 text-[13px]">
            {t('dhw.tank')} <span className="num t-ink text-[15px] font-semibold">{fmt(hp.dhwTemp)}°</span>
          </div>
        </div>
        {run_ && <Pill tone="warm">{stateLabel(t, run_.phase)}</Pill>}
      </div>
      <div className="t-2 mb-1.5 text-[13px]">{t('dhw.target')}</div>
      <Stepper label={t('dhw.target')} value={hp.dhwTarget} step={1} min={40} max={75} onChange={(v) => run(action('dhwTarget', { value: v }), t)} />
      <div className="mt-5 flex flex-wrap gap-2 border-t b-line pt-3">
        {run_ ? (
          <Button onClick={() => run(action('dhwRun', { kind: 'stop' }), t)}>{t('dhw.stop')}</Button>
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

function Today({ s }: { s: Snapshot }) {
  const t = useT();
  const d = s.today;
  const items: [string, string, string?][] = [
    [t('home.consumed'), fmt(d.consumptionKwh, 1), 'kWh'],
    [t('home.produced'), fmt(d.productionKwh, 1), 'kWh'],
    [t('home.cop'), d.cop === null ? '–' : d.cop.toFixed(2)],
    [t('home.starts'), String(d.compressorStarts)],
    [t('home.avgRun'), d.avgRunMinutes === null ? '–' : String(d.avgRunMinutes), 'min'],
    [t('home.defrosts'), String(d.defrosts)],
  ];
  return (
    <dl className="grid grid-cols-3 gap-x-4 gap-y-4 sm:grid-cols-6">
      {items.map(([k, v, u]) => (
        <div key={k}>
          <dt className="t-3 text-[13px]">{k}</dt>
          <dd className="num text-[22px] font-semibold leading-tight">
            {v}
            {u && <span className="t-3 ml-1 text-[13px] font-medium">{u}</span>}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function HomePage() {
  const s = useStore((x) => x.snap);
  const events = useStore((x) => x.events);
  const t = useT();
  const lang = useLang();
  if (!s) return null;
  const zones: ZoneId[] = s.hp.activeZones === 'both' ? ['z1', 'z2'] : s.hp.activeZones === 'z2' ? ['z2'] : ['z1'];
  const shown = events.filter((e) => e.level !== 'debug' && e.source !== 'shadow').slice(0, 8);
  return (
    <div>
      <Header s={s} />
      <div className="mb-8 -mx-2">
        <SystemDiagram hp={s.hp} inputs={s.inputs} />
      </div>
      <div className="mb-8 grid gap-4 lg:grid-cols-3">
        {zones.map((z) => (
          <Zone key={z} s={s} z={z} />
        ))}
        <Dhw s={s} />
      </div>
      <div className="grid gap-8 lg:grid-cols-[1fr_1.2fr]">
        <Section title={t('home.today')}>
          <Today s={s} />
        </Section>
        <Section
          title={t('home.recent')}
          aside={
            <Link to="/events" className="text-[13.5px] text-[var(--color-water)] hover:underline">
              {t('home.allEvents')}
            </Link>
          }
        >
          <EventList events={shown} lang={lang} now={s.now} compact />
        </Section>
      </div>
    </div>
  );
}
