import type { FunctionId, OperatingMode, Schedule, ScheduleAction, ScheduleCondition, ZoneId } from '@openclima/core';
import { CalendarClock, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { patchConfig, useStore } from '../api';
import { Button, Card, cx, Empty, Modal, NumberInput, PageHeader, Select, TextInput, toast, Toggle } from '../components/ui';
import { useLang, useT } from '../i18n';
import { modeLabels } from './Home';

const DAYS = { en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], nl: ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'] };
const ORDER = [1, 2, 3, 4, 5, 6, 0];

type ActionType = ScheduleAction['type'];
type CondType = ScheduleCondition['type'];

const FUNCTIONS: FunctionId[] = ['ccc.z1', 'ccc.z2', 'rtc.z1', 'rtc.z2', 'rtcAutomation', 'softStart', 'softStartQuiet', 'nightReduction', 'pumpSpeed', 'cool', 'autoDhw', 'solar2dhw'];

function fnLabel(t: (k: string) => string, f: FunctionId): string {
  const [base, zone] = f.split('.');
  return `${t(`fn.${base}`)}${zone ? ` (zone ${zone.slice(1)})` : ''}`;
}

function useTr() {
  const lang = useLang();
  return (en: string, nl: string) => (lang === 'nl' ? nl : en);
}

function actionLabels(tr: (en: string, nl: string) => string): Record<ActionType, string> {
  return {
    power: tr('Heat pump on or off', 'Warmtepomp aan of uit'),
    roomSetpoint: tr('Room setpoint', 'Kamer-setpoint'),
    waterSetpoint: tr('Water setpoint or shift', 'Water-setpoint of shift'),
    nightReduction: tr('Night reduction', 'Nachtverlaging'),
    forceDhw: tr('Heat hot water', 'Warm water maken'),
    sterilization: tr('Sterilization run', 'Legionella-run'),
    dhwTarget: tr('Hot water target', 'Warmwater-doel'),
    quietLevel: tr('Quiet mode', 'Stille stand'),
    operatingMode: tr('Operating mode', 'Bedrijfsmodus'),
    function: tr('Switch a function', 'Functie schakelen'),
  };
}

function condLabels(tr: (en: string, nl: string) => string): Record<CondType, string> {
  return {
    dhwTempAbove: tr('hot water is above', 'warm water is boven'),
    sinceSterilizationLessThanHours: tr('last sterilization less than … hours ago', 'laatste legionella-run minder dan … uur geleden'),
    sinceDhwAtTargetLessThanHours: tr('hot water was at target less than … hours ago', 'warm water minder dan … uur geleden op doel'),
    sinceLastTriggerLessThanHours: tr('this schedule ran less than … hours ago', 'deze planning minder dan … uur geleden draaide'),
    outsideAbove: tr('outside is above', 'buiten is boven'),
    outsideBelow: tr('outside is below', 'buiten is onder'),
    roomAbove: tr('room is above', 'kamer is boven'),
    roomBelow: tr('room is below', 'kamer is onder'),
  };
}

function defaultAction(type: ActionType): ScheduleAction {
  switch (type) {
    case 'power':
      return { type, value: true };
    case 'roomSetpoint':
      return { type, zone: 'z1', value: 21 };
    case 'waterSetpoint':
      return { type, zone: 'z1', value: 30 };
    case 'nightReduction':
      return { type, value: true };
    case 'forceDhw':
      return { type };
    case 'sterilization':
      return { type };
    case 'dhwTarget':
      return { type, value: 50 };
    case 'quietLevel':
      return { type, value: 0 };
    case 'operatingMode':
      return { type, value: 'heat_dhw' };
    case 'function':
      return { type, function: 'softStart', value: true };
  }
}

function defaultCond(type: CondType): ScheduleCondition {
  if (type === 'roomAbove' || type === 'roomBelow') return { type, zone: 'z1', value: 21 };
  const v: Record<string, number> = { dhwTempAbove: 45, sinceSterilizationLessThanHours: 72, sinceDhwAtTargetLessThanHours: 12, sinceLastTriggerLessThanHours: 12, outsideAbove: 15, outsideBelow: 0 };
  return { type, value: v[type] ?? 0 } as ScheduleCondition;
}

function describe(a: ScheduleAction, tr: (en: string, nl: string) => string, lang: 'en' | 'nl', t: (k: string) => string): string {
  const L = actionLabels(tr);
  switch (a.type) {
    case 'power':
      return `${L.power}: ${a.value ? tr('on', 'aan') : tr('off', 'uit')}`;
    case 'roomSetpoint':
      return `${L.roomSetpoint} ${a.zone === 'z1' ? 'zone 1' : 'zone 2'}: ${a.value} °C`;
    case 'waterSetpoint':
      return `${L.waterSetpoint} ${a.zone === 'z1' ? 'zone 1' : 'zone 2'}: ${a.value}`;
    case 'nightReduction':
      return `${L.nightReduction}: ${a.value ? tr('on', 'aan') : tr('off', 'uit')}`;
    case 'dhwTarget':
      return `${L.dhwTarget}: ${a.value} °C`;
    case 'quietLevel':
      return `${L.quietLevel}: ${a.value}`;
    case 'operatingMode':
      return `${L.operatingMode}: ${modeLabels(lang)[a.value]}`;
    case 'function':
      return `${fnLabel(t, a.function)}: ${a.value ? tr('on', 'aan') : tr('off', 'uit')}`;
    default:
      return L[a.type];
  }
}

function Editor({ value, onSave, onClose }: { value: Schedule; onSave: (s: Schedule) => void; onClose: () => void }) {
  const t = useT();
  const tr = useTr();
  const lang = useLang();
  const [s, setS] = useState<Schedule>(value);
  const a = s.action;
  const AL = actionLabels(tr);
  const CL = condLabels(tr);
  const zoneSel = (zone: ZoneId, set: (z: ZoneId) => void) => (
    <Select ariaLabel="zone" value={zone} onChange={set} options={[{ value: 'z1', label: 'Zone 1' }, { value: 'z2', label: 'Zone 2' }]} />
  );
  return (
    <Modal
      open
      onClose={onClose}
      title={value.name || t('sched.new')}
      footer={
        <>
          <Button kind="ghost" onClick={onClose}>
            {t('cancel')}
          </Button>
          <Button kind="primary" onClick={() => onSave(s)}>
            {t('save')}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <label className="grid gap-1">
          <span className="label">{t('sched.name')}</span>
          <TextInput value={s.name} onChange={(name) => setS({ ...s, name })} placeholder={tr('e.g. Morning comfort', 'bijv. Ochtend comfort')} />
        </label>
        <div className="flex flex-wrap gap-6">
          <label className="grid gap-1">
            <span className="label">{t('sched.time')}</span>
            <input type="time" className="field num font-bold" value={s.time} onChange={(e) => setS({ ...s, time: e.target.value })} />
          </label>
          <div className="grid gap-1">
            <span className="label">{t('sched.days')}</span>
            <div className="flex gap-1">
              {ORDER.map((d) => {
                const on = s.days.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setS({ ...s, days: on ? s.days.filter((x) => x !== d) : [...s.days, d].sort() })}
                    className={cx('h-9 w-9 rounded-full text-[12.5px] font-bold transition-colors', on ? 'bg-[var(--color-accent)] text-[var(--on-accent)]' : 'bg-[var(--panel-3)] t-2 hover:t-ink')}
                  >
                    {DAYS[lang][d]}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid gap-1">
          <span className="label">{t('sched.action')}</span>
          <div className="flex flex-wrap items-center gap-2">
            <Select ariaLabel={t('sched.action')} value={a.type} onChange={(type) => setS({ ...s, action: defaultAction(type) })} options={(Object.keys(AL) as ActionType[]).map((k) => ({ value: k, label: AL[k] }))} />
            {(a.type === 'power' || a.type === 'nightReduction') && (
              <Select ariaLabel="value" value={a.value ? 'on' : 'off'} onChange={(v) => setS({ ...s, action: { ...a, value: v === 'on' } })} options={[{ value: 'on', label: tr('on', 'aan') }, { value: 'off', label: tr('off', 'uit') }]} />
            )}
            {(a.type === 'roomSetpoint' || a.type === 'waterSetpoint') && (
              <>
                {zoneSel(a.zone, (zone) => setS({ ...s, action: { ...a, zone } }))}
                <NumberInput ariaLabel="value" value={a.value} step={a.type === 'roomSetpoint' ? 0.5 : 1} unit={a.type === 'roomSetpoint' ? '°C' : ''} onChange={(value) => setS({ ...s, action: { ...a, value } })} />
              </>
            )}
            {a.type === 'dhwTarget' && <NumberInput ariaLabel="value" value={a.value} step={1} unit="°C" min={40} max={75} onChange={(value) => setS({ ...s, action: { ...a, value } })} />}
            {a.type === 'quietLevel' && (
              <Select ariaLabel="value" value={String(a.value)} onChange={(v) => setS({ ...s, action: { ...a, value: Number(v) } })} options={[0, 1, 2, 3].map((n) => ({ value: String(n), label: String(n) }))} />
            )}
            {a.type === 'operatingMode' && (
              <Select ariaLabel="value" value={a.value} onChange={(value) => setS({ ...s, action: { ...a, value } })} options={(Object.entries(modeLabels(lang)) as [OperatingMode, string][]).map(([v, l]) => ({ value: v, label: l }))} />
            )}
            {a.type === 'function' && (
              <>
                <Select ariaLabel="function" value={a.function} onChange={(f) => setS({ ...s, action: { ...a, function: f } })} options={FUNCTIONS.map((f) => ({ value: f, label: fnLabel(t, f) }))} />
                <Select ariaLabel="value" value={a.value ? 'on' : 'off'} onChange={(v) => setS({ ...s, action: { ...a, value: v === 'on' } })} options={[{ value: 'on', label: tr('on', 'aan') }, { value: 'off', label: tr('off', 'uit') }]} />
              </>
            )}
          </div>
          {a.type === 'waterSetpoint' && <span className="t-3 text-[12.5px]">{tr('Absolute °C in direct mode, shift in K in curve mode.', 'Absolute °C in direct mode, shift in K in curve mode.')}</span>}
        </div>

        <label className="well flex items-center justify-between gap-3 px-4 py-3">
          <span className="text-[13.5px] font-semibold">{t('sched.powerOn')}</span>
          <Toggle checked={s.ensurePowerOn} label={t('sched.powerOn')} onChange={(v) => setS({ ...s, ensurePowerOn: v })} />
        </label>

        <div className="grid gap-2">
          <span className="label">{t('sched.conditions')}</span>
          {s.conditions.map((c, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Select ariaLabel="condition" value={c.type} onChange={(type) => setS({ ...s, conditions: s.conditions.map((x, j) => (j === i ? defaultCond(type) : x)) })} options={(Object.keys(CL) as CondType[]).map((k) => ({ value: k, label: CL[k] }))} />
              {(c.type === 'roomAbove' || c.type === 'roomBelow') && zoneSel(c.zone, (zone) => setS({ ...s, conditions: s.conditions.map((x, j) => (j === i ? { ...c, zone } : x)) }))}
              <NumberInput ariaLabel="value" value={c.value} step={c.type.startsWith('since') ? 1 : 0.5} unit={c.type.startsWith('since') ? 'h' : '°C'} onChange={(value) => setS({ ...s, conditions: s.conditions.map((x, j) => (j === i ? ({ ...c, value } as ScheduleCondition) : x)) })} />
              <Button kind="ghost" size="sm" icon={Trash2} title={t('delete')} onClick={() => setS({ ...s, conditions: s.conditions.filter((_, j) => j !== i) })} />
            </div>
          ))}
          <div>
            <Button kind="ghost" size="sm" icon={Plus} onClick={() => setS({ ...s, conditions: [...s.conditions, defaultCond('outsideAbove')] })}>
              {t('sched.addCondition')}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

/** Today's schedules on a 24-hour line. */
function Timeline({ list, lang }: { list: Schedule[]; lang: 'en' | 'nl' }) {
  const now = new Date();
  const dow = now.getDay();
  const today = list.filter((x) => x.enabled && x.days.includes(dow));
  const pos = (hhmm: string) => {
    const [h, m] = hhmm.split(':').map(Number);
    return (((h ?? 0) * 60 + (m ?? 0)) / 1440) * 100;
  };
  const nowPos = ((now.getHours() * 60 + now.getMinutes()) / 1440) * 100;
  return (
    <Card title={lang === 'nl' ? 'Vandaag' : 'Today'} aside={<span className="font-semibold">{today.length} {lang === 'nl' ? 'acties' : 'actions'}</span>}>
      <div className="relative mt-6 h-12">
        <div className="absolute inset-x-0 top-5 h-[3px] rounded-full bg-[var(--panel-3)]" />
        <div className="absolute left-0 top-5 h-[3px] rounded-full bg-[var(--color-accent)] opacity-40" style={{ width: `${nowPos}%` }} />
        <div className="absolute top-1 h-10 w-[2px] -translate-x-1/2 rounded-full bg-[var(--color-accent)]" style={{ left: `${nowPos}%`, boxShadow: '0 0 calc(10px * var(--glow)) var(--color-accent)' }} />
        {today.map((x) => (
          <div key={x.id} className="group absolute top-[13px] -translate-x-1/2" style={{ left: `${pos(x.time)}%` }}>
            <div className="h-[17px] w-[17px] rounded-full border-[3px] border-[var(--panel)] bg-[var(--color-soft)]" style={{ boxShadow: '0 0 calc(10px * var(--glow)) var(--color-soft)' }} />
            <div className="pointer-events-none absolute bottom-6 left-1/2 hidden -translate-x-1/2 whitespace-nowrap rounded-[10px] border b-line bg-[var(--panel-3)] px-2.5 py-1.5 text-[12px] font-bold group-hover:block">
              {x.time} {x.name}
            </div>
          </div>
        ))}
        <div className="t-3 absolute inset-x-0 top-9 flex justify-between text-[11.5px] font-semibold">
          {['00', '06', '12', '18', '24'].map((h) => (
            <span key={h}>{h}:00</span>
          ))}
        </div>
      </div>
    </Card>
  );
}

export function SchedulesPage() {
  const s = useStore((x) => x.snap);
  const t = useT();
  const tr = useTr();
  const lang = useLang();
  const [edit, setEdit] = useState<Schedule | null>(null);
  if (!s) return null;
  const list = [...s.config.schedules].sort((a, b) => a.time.localeCompare(b.time));
  const save = async (next: Schedule[]) => {
    try {
      const r = await patchConfig({ schedules: next });
      if (!r.ok) toast(r.message ?? 'Error', 'warn');
      else toast(t('saved'));
    } catch (e) {
      toast((e as Error).message, 'warn');
    }
  };
  const upsert = (sc: Schedule) => {
    const exists = s.config.schedules.some((x) => x.id === sc.id);
    void save(exists ? s.config.schedules.map((x) => (x.id === sc.id ? sc : x)) : [...s.config.schedules, sc]);
    setEdit(null);
  };
  const fresh = (): Schedule => ({ id: crypto.randomUUID().slice(0, 8), enabled: true, name: '', days: [0, 1, 2, 3, 4, 5, 6], time: '07:00', action: { type: 'roomSetpoint', zone: 'z1', value: 21 }, ensurePowerOn: false, conditions: [] });
  const add = (
    <Button kind="primary" icon={Plus} onClick={() => setEdit(fresh())}>
      {t('sched.new')}
    </Button>
  );

  return (
    <div>
      <PageHeader title={t('sched.title')} sub={t('sched.sub')} actions={list.length > 0 ? add : undefined} />
      {list.length === 0 ? (
        <Empty icon={CalendarClock} title={t('sched.emptyTitle')} action={add}>
          {t('sched.empty')}
        </Empty>
      ) : (
        <div className="grid gap-4">
          <Timeline list={list} lang={lang} />
          <section className="card divide-y divide-[var(--line)] overflow-hidden">
            {list.map((sc) => (
              <div key={sc.id} className={cx('flex flex-wrap items-center gap-x-5 gap-y-2 px-5 py-4 transition-opacity', !sc.enabled && 'opacity-45')}>
                <span className="metric w-[76px] text-[26px]">{sc.time}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[14.5px] font-bold">{sc.name || describe(sc.action, tr, lang, t)}</div>
                  <div className="t-3 truncate text-[13px] font-semibold">
                    {sc.name ? describe(sc.action, tr, lang, t) : ''}
                    {sc.conditions.length > 0 && `${sc.name ? ' · ' : ''}${sc.conditions.length} ${tr('condition(s)', 'voorwaarde(n)')}`}
                  </div>
                </div>
                <div className="flex gap-1" aria-label={t('sched.days')}>
                  {ORDER.map((d) => (
                    <span key={d} className={cx('flex h-6 w-6 items-center justify-center rounded-full text-[10.5px] font-extrabold', sc.days.includes(d) ? 'bg-[color-mix(in_srgb,var(--color-accent)_16%,transparent)] text-[var(--color-accent)]' : 'bg-[var(--panel-2)] t-3')}>
                      {DAYS[lang][d]!.slice(0, lang === 'nl' ? 2 : 1)}
                    </span>
                  ))}
                </div>
                <div className="flex items-center gap-1">
                  <Toggle size="sm" label={t('sched.enabled')} checked={sc.enabled} onChange={(enabled) => save(s.config.schedules.map((x) => (x.id === sc.id ? { ...x, enabled } : x)))} />
                  <Button kind="ghost" size="sm" icon={Pencil} title={t('edit')} onClick={() => setEdit(sc)} className="ml-2" />
                  <Button kind="ghost" size="sm" icon={Trash2} title={t('delete')} onClick={() => save(s.config.schedules.filter((x) => x.id !== sc.id))} />
                </div>
              </div>
            ))}
          </section>
        </div>
      )}
      {edit && <Editor value={edit} onSave={upsert} onClose={() => setEdit(null)} />}
    </div>
  );
}
