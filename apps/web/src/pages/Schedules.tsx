import type { FunctionId, OperatingMode, Schedule, ScheduleAction, ScheduleCondition, ZoneId } from '@openclima/core';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { patchConfig, useStore } from '../api';
import { Button, cx, Modal, NumberInput, Select, TextInput, toast, Toggle } from '../components/ui';
import { useLang, useT } from '../i18n';
import { modeLabels } from './Home';

const DAYS = { en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], nl: ['zo', 'ma', 'di', 'wo', 'do', 'vr', 'za'] };
const ORDER = [1, 2, 3, 4, 5, 6, 0];

type ActionType = ScheduleAction['type'];
type CondType = ScheduleCondition['type'];

const FUNCTIONS: FunctionId[] = ['ccc.z1', 'ccc.z2', 'rtc.z1', 'rtc.z2', 'rtcAutomation', 'softStart', 'softStartQuiet', 'nightReduction', 'pumpSpeed', 'cool', 'autoDhw', 'solar2dhw'];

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

function describe(a: ScheduleAction, tr: (en: string, nl: string) => string, lang: 'en' | 'nl'): string {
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
      return `${a.function}: ${a.value ? tr('on', 'aan') : tr('off', 'uit')}`;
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
          <span className="t-2 text-[13px]">{t('sched.name')}</span>
          <TextInput value={s.name} onChange={(name) => setS({ ...s, name })} placeholder={tr('e.g. Morning comfort', 'bijv. Ochtend comfort')} />
        </label>
        <div className="flex flex-wrap gap-6">
          <label className="grid gap-1">
            <span className="t-2 text-[13px]">{t('sched.time')}</span>
            <input type="time" className="field num" value={s.time} onChange={(e) => setS({ ...s, time: e.target.value })} />
          </label>
          <div className="grid gap-1">
            <span className="t-2 text-[13px]">{t('sched.days')}</span>
            <div className="flex gap-1">
              {ORDER.map((d) => {
                const on = s.days.includes(d);
                return (
                  <button
                    key={d}
                    type="button"
                    aria-pressed={on}
                    onClick={() => setS({ ...s, days: on ? s.days.filter((x) => x !== d) : [...s.days, d].sort() })}
                    className={cx('h-9 w-10 rounded-lg border text-[13px]', on ? 'border-[var(--color-water)] bg-[var(--color-water)] text-white' : 'b-line t-2')}
                  >
                    {DAYS[lang][d]}
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <div className="grid gap-1">
          <span className="t-2 text-[13px]">{t('sched.action')}</span>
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
                <Select ariaLabel="function" value={a.function} onChange={(f) => setS({ ...s, action: { ...a, function: f } })} options={FUNCTIONS.map((f) => ({ value: f, label: f }))} />
                <Select ariaLabel="value" value={a.value ? 'on' : 'off'} onChange={(v) => setS({ ...s, action: { ...a, value: v === 'on' } })} options={[{ value: 'on', label: tr('on', 'aan') }, { value: 'off', label: tr('off', 'uit') }]} />
              </>
            )}
          </div>
          {a.type === 'waterSetpoint' && <span className="t-3 text-[12.5px]">{tr('Absolute °C in direct mode, shift in K in curve mode.', 'Absolute °C in direct mode, shift in K in curve mode.')}</span>}
        </div>

        <label className="flex items-center gap-3">
          <Toggle checked={s.ensurePowerOn} label={t('sched.powerOn')} onChange={(v) => setS({ ...s, ensurePowerOn: v })} />
          <span className="text-[14px]">{t('sched.powerOn')}</span>
        </label>

        <div className="grid gap-2 border-t b-line pt-3">
          <span className="t-2 text-[13px]">{t('sched.conditions')}</span>
          {s.conditions.map((c, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2">
              <Select ariaLabel="condition" value={c.type} onChange={(type) => setS({ ...s, conditions: s.conditions.map((x, j) => (j === i ? defaultCond(type) : x)) })} options={(Object.keys(CL) as CondType[]).map((k) => ({ value: k, label: CL[k] }))} />
              {(c.type === 'roomAbove' || c.type === 'roomBelow') && zoneSel(c.zone, (zone) => setS({ ...s, conditions: s.conditions.map((x, j) => (j === i ? { ...c, zone } : x)) }))}
              <NumberInput ariaLabel="value" value={c.value} step={c.type.startsWith('since') ? 1 : 0.5} unit={c.type.startsWith('since') ? 'h' : '°C'} onChange={(value) => setS({ ...s, conditions: s.conditions.map((x, j) => (j === i ? ({ ...c, value } as ScheduleCondition) : x)) })} />
              <Button kind="ghost" onClick={() => setS({ ...s, conditions: s.conditions.filter((_, j) => j !== i) })}>
                <Trash2 size={14} />
              </Button>
            </div>
          ))}
          <div>
            <Button kind="ghost" onClick={() => setS({ ...s, conditions: [...s.conditions, defaultCond('outsideAbove')] })}>
              <Plus size={14} /> {t('sched.addCondition')}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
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

  return (
    <div>
      <div className="mb-5 flex items-center justify-between gap-3">
        <h1 className="metric text-[38px] md:text-[44px]">{t('sched.title')}</h1>
        <Button kind="primary" onClick={() => setEdit(fresh())}>
          <Plus size={16} /> {t('sched.new')}
        </Button>
      </div>
      {list.length === 0 ? (
        <div className="surface t-2 max-w-[60ch] p-6 text-[14.5px]">{t('sched.empty')}</div>
      ) : (
        <ul className="surface divide-y divide-[var(--line)]">
          {list.map((sc) => (
            <li key={sc.id} className={cx('flex flex-wrap items-center gap-4 px-5 py-3.5', !sc.enabled && 'opacity-55')}>
              <span className="num w-16 text-[22px] font-semibold">{sc.time}</span>
              <div className="min-w-0 flex-1">
                <div className="text-[14.5px] font-medium">{sc.name || describe(sc.action, tr, lang)}</div>
                <div className="t-3 text-[13px]">
                  {sc.name && <>{describe(sc.action, tr, lang)} · </>}
                  {sc.days.length === 7 ? tr('every day', 'elke dag') : ORDER.filter((d) => sc.days.includes(d)).map((d) => DAYS[lang][d]).join(' ')}
                  {sc.conditions.length > 0 && <> · {sc.conditions.length} {tr('condition(s)', 'voorwaarde(n)')}</>}
                </div>
              </div>
              <Toggle label={t('sched.enabled')} checked={sc.enabled} onChange={(enabled) => save(s.config.schedules.map((x) => (x.id === sc.id ? { ...x, enabled } : x)))} />
              <Button kind="ghost" title={t('edit')} onClick={() => setEdit(sc)}>
                <Pencil size={15} />
              </Button>
              <Button kind="ghost" title={t('delete')} onClick={() => save(s.config.schedules.filter((x) => x.id !== sc.id))}>
                <Trash2 size={15} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {edit && <Editor value={edit} onSave={upsert} onClose={() => setEdit(null)} />}
    </div>
  );
}
