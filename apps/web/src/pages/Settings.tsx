import type { SensorReading } from '@openclima/core';
import { Cable, Download, FileUp, Gauge, House, Palette, Radio, ShieldCheck, Upload } from 'lucide-react';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useParams } from 'react-router-dom';
import { api, useStore, type Snapshot } from '../api';
import { ConfigForm, FieldRows, SaveBar, useDraft, type FieldDef } from '../components/form';
import { BackLink, ListItem, SplitView } from '../components/split';
import { Button, Card, Dot, fmtL, NumberInput, PageHeader, Pill, Row, Select, TextInput, toast, Toggle, useMedia } from '../components/ui';
import { useLang, useT } from '../i18n';

function useTr() {
  const lang = useLang();
  return (en: string, nl: string) => (lang === 'nl' ? nl : en);
}

const TIMEZONES = (() => {
  try {
    return (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? ['Europe/Amsterdam', 'UTC'];
  } catch {
    return ['Europe/Amsterdam', 'UTC'];
  }
})();

function connColor(state: string) {
  return state === 'connected' ? 'var(--color-gain)' : state === 'disabled' ? 'var(--ink-3)' : 'var(--color-alert)';
}

function StatusPill({ state }: { state: string }) {
  const t = useT();
  return (
    <Pill tone={state === 'connected' ? 'active' : state === 'disabled' ? 'muted' : 'alert'}>
      <Dot color={connColor(state)} />
      {t(`link.${state}`)}
    </Pill>
  );
}

/* ------------------------------------------------------------ sections */

function General() {
  const t = useT();
  const tr = useTr();
  const s = useStore((x) => x.snap)!;
  return (
    <Card title={t('settings.general')}>
      <ConfigForm
        fields={[
          { kind: 'select', path: 'ui.language', label: t('settings.language'), options: [{ value: 'nl', label: 'Nederlands' }, { value: 'en', label: 'English' }] },
          {
            kind: 'select',
            path: 'ui.theme',
            label: t('settings.theme'),
            options: [
              { value: 'dark', label: tr('Dark', 'Donker') },
              { value: 'light', label: tr('Light', 'Licht') },
              { value: 'system', label: tr('Follow system', 'Systeem volgen') },
            ],
          },
          { kind: 'select', path: 'ui.timezone', label: t('settings.timezone'), options: TIMEZONES.map((z) => ({ value: z, label: z })) },
          { kind: 'text', path: 'zones.z1.name', label: tr('Name zone 1', 'Naam zone 1'), placeholder: 'Zone 1' },
          ...(s.hp.activeZones === 'both' || s.hp.activeZones === 'z2' ? [{ kind: 'text', path: 'zones.z2.name', label: tr('Name zone 2', 'Naam zone 2'), placeholder: 'Zone 2' } as FieldDef] : []),
          { kind: 'number', path: 'stats.degreeDayBase', label: t('settings.ddBase'), unit: '°C', step: 0.5 },
        ]}
      />
    </Card>
  );
}

function Control() {
  const t = useT();
  const tr = useTr();
  return (
    <Card title={t('settings.control')}>
      <ConfigForm
        fields={[
          {
            kind: 'select',
            path: 'control.mode',
            label: t('settings.controlMode'),
            hint: tr('Shadow: functions run and log what they would send, without sending.', 'Shadow: functies rekenen en loggen wat ze zouden sturen, zonder te sturen.'),
            options: (['active', 'shadow', 'readonly'] as const).map((m) => ({ value: m, label: t(`settings.mode.${m}`) })),
          },
          { kind: 'number', path: 'control.heatSetpointMin', label: t('settings.spMin'), unit: '°C', step: 1, min: 20, max: 60 },
          { kind: 'number', path: 'control.heatSetpointMax', label: t('settings.spMax'), unit: '°C', step: 1, min: 20, max: 75 },
          { kind: 'number', path: 'control.deadband', label: t('settings.deadband'), hint: tr('Extra margin before a whole-degree change is sent', 'Extra marge voordat een wijziging van een hele graad wordt verstuurd'), unit: 'K', step: 0.1, min: 0, max: 2 },
          { kind: 'number', path: 'control.reversalHoldSec', label: t('settings.reversal'), hint: tr('A change in the opposite direction waits this long', 'Een wijziging in de andere richting wacht zo lang'), unit: 's', step: 30, min: 0 },
          { kind: 'bool', path: 'control.holdDuringDefrost', label: t('settings.holdDefrost') },
        ]}
      />
    </Card>
  );
}

function Mqtt() {
  const t = useT();
  const tr = useTr();
  const s = useStore((x) => x.snap)!;
  const d = useDraft(['mqtt.url', 'mqtt.username', 'mqtt.password', 'heishamon.prefix']);
  const [test, setTest] = useState<{ ok: boolean; error?: string; prefixes: string[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const runTest = async () => {
    setBusy(true);
    try {
      setTest(await api('mqtt/test', { body: { url: d.draft['mqtt.url'], username: d.draft['mqtt.username'], password: d.draft['mqtt.password'] } }));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <Card title={t('settings.connection')} aside={<StatusPill state={s.mqtt.state} />}>
        {s.mqtt.managed ? (
          <Row label={t('settings.broker')}>
            <span className="t-2 font-semibold">{t('settings.managed')}</span>
          </Row>
        ) : (
          <FieldRows
            fields={[
              { kind: 'text', path: 'mqtt.url', label: t('settings.broker'), placeholder: 'mqtt://192.168.1.10:1883' },
              { kind: 'text', path: 'mqtt.username', label: t('settings.user') },
              { kind: 'text', path: 'mqtt.password', label: t('settings.password'), type: 'password' },
            ]}
            draft={d.draft}
            set={d.set}
          />
        )}
        <FieldRows fields={[{ kind: 'text', path: 'heishamon.prefix', label: `HeishaMon ${t('settings.prefix').toLowerCase()}`, hint: 'panasonic_heat_pump' }]} draft={d.draft} set={d.set} />
        {!s.mqtt.managed && (
          <Row label={t('settings.testConn')} hint={s.mqtt.error}>
            {test && (
              <span className={test.ok ? 'text-[13px] font-semibold text-[var(--color-gain)]' : 'text-[13px] font-semibold text-[var(--color-alert)]'}>
                {test.ok ? (test.prefixes.length ? `${t('setup.found')}: ${test.prefixes.join(', ')}` : t('setup.notFound')) : test.error}
              </span>
            )}
            <Button size="sm" icon={Cable} onClick={runTest} disabled={busy}>
              {busy ? '…' : t('test')}
            </Button>
          </Row>
        )}
        <SaveBar dirty={d.dirty} onSave={d.save} onReset={d.reset} />
      </Card>
      <Card title={tr('Commands', 'Commando’s')}>
        <ConfigForm
          fields={[
            { kind: 'number', path: 'heishamon.commandIntervalMs', label: tr('Time between commands', 'Tijd tussen commando’s'), unit: 'ms', step: 100, min: 500 },
            { kind: 'number', path: 'heishamon.commandRetries', label: tr('Retries per command', 'Herhalingen per commando'), hint: tr('A command counts as sent once the heat pump reports the new value.', 'Een commando telt als verstuurd zodra de warmtepomp de nieuwe waarde meldt.'), step: 1, min: 0, max: 5 },
          ]}
        />
        <p className="t-3 mt-3 text-[13px]">{tr('Tip: in HeishaMon, set the update interval to 5 seconds and the full resend to 300 seconds.', 'Tip: zet in HeishaMon het update-interval op 5 seconden en het volledig opnieuw versturen op 300 seconden.')}</p>
      </Card>
    </>
  );
}

function HomeAssistant() {
  const t = useT();
  const s = useStore((x) => x.snap)!;
  const fields: FieldDef[] = [
    { kind: 'bool', path: 'homeassistant.discovery', label: t('settings.discovery') },
    { kind: 'text', path: 'homeassistant.discoveryPrefix', label: 'Discovery prefix' },
    { kind: 'text', path: 'homeassistant.baseTopic', label: 'Base topic' },
  ];
  const ws: FieldDef[] = [
    { kind: 'bool', path: 'homeassistant.ws.enabled', label: t('settings.haWs') },
    { kind: 'text', path: 'homeassistant.ws.url', label: t('settings.haUrl'), placeholder: 'http://homeassistant.local:8123' },
    { kind: 'text', path: 'homeassistant.ws.token', label: t('settings.haToken'), type: 'password' },
  ];
  return (
    <>
      <Card title={t('settings.haEntities')}>
        <ConfigForm fields={fields} />
      </Card>
      <Card title={t('settings.haWs')} aside={<StatusPill state={s.ha.state} />}>
        {s.ha.managed ? (
          <Row label={t('settings.haConn')}>
            <span className="t-2 font-semibold">{t('settings.managed')}</span>
          </Row>
        ) : (
          <ConfigForm fields={ws} />
        )}
      </Card>
    </>
  );
}

/* --------------------------------------------------------------- sensors */

type Role = 'outsideTemp' | 'roomTemp.z1' | 'roomTemp.z2' | 'coolRoomTemp' | 'roomHumidity' | 'gridPower';
const ROLES: Role[] = ['outsideTemp', 'roomTemp.z1', 'roomTemp.z2', 'coolRoomTemp', 'roomHumidity', 'gridPower'];
const FALLBACK: Partial<Record<Role, boolean>> = { outsideTemp: true, 'roomTemp.z1': true, 'roomTemp.z2': true };
const cfgPath = (r: Role) => (r.startsWith('roomTemp') ? `sensors.roomTemp.${r.split('.')[1]}` : `sensors.${r}`);

function reading(s: Snapshot, r: Role): SensorReading {
  if (r === 'roomTemp.z1') return s.inputs.roomTemp.z1;
  if (r === 'roomTemp.z2') return s.inputs.roomTemp.z2;
  if (r === 'gridPower') return s.inputs.gridPowerKw;
  return s.inputs[r];
}

function hpKeys(s: Snapshot): { value: string; label: string }[] {
  const base = [
    { value: 'outsideTemp', label: 'Outside_Temp' },
    { value: 'zones.z1.thermostatTemp', label: 'Room_Thermostat_Temp' },
    { value: 'zones.z2.thermostatTemp', label: 'Second_Room_Thermostat_Temp' },
  ];
  const raw = Object.entries(s.hp.raw)
    .filter(([k, v]) => typeof v === 'number' && (k.startsWith('1wire/') || k.startsWith('s0/') || k.startsWith('main/')))
    .map(([k, v]) => ({ value: k, label: `${k} (${v})` }))
    .sort((a, b) => (a.value.startsWith('main/') ? 1 : 0) - (b.value.startsWith('main/') ? 1 : 0) || a.value.localeCompare(b.value));
  return [...base, ...raw];
}

function SensorCard({ s, role, topics, entities }: { s: Snapshot; role: Role; topics: { topic: string; payload: string }[]; entities: { entityId: string; name: string; state: string; unit?: string }[] }) {
  const t = useT();
  const lang = useLang();
  const p = cfgPath(role);
  const fields = ['source', 'key', 'topic', 'jsonPath', 'entityId', 'attribute', 'scale', 'offset', 'maxAgeSec', 'smoothing', 'fallbackToHeatpump', ...(role === 'gridPower' ? ['unit', 'sign'] : [])];
  const d = useDraft(fields.map((f) => `${p}.${f}`));
  const g = (f: string) => d.draft[`${p}.${f}`];
  const set = (f: string, v: unknown) => d.set(`${p}.${f}`, v);
  const src = String(g('source') ?? 'none');
  const r = reading(s, role);
  const unit = role === 'roomHumidity' ? '%' : role === 'gridPower' ? 'kW' : '°C';
  const preview = src === 'mqtt' ? topics.find((x) => x.topic === g('topic'))?.payload : undefined;
  const listId = `topics-${role}`;
  return (
    <Card
      title={t(`sensors.role.${role}`)}
      aside={
        <span className="flex items-center gap-2">
          {r.stale && r.value !== undefined && <Pill tone="warn">{t('sensors.stale')}</Pill>}
          {!r.stale && r.origin === 'heatpump' && src !== 'heatpump' && <Pill tone="muted">{t('sensors.fromHp')}</Pill>}
          <span className="num text-[18px] font-extrabold t-ink">
            {fmtL(r.value, role === 'gridPower' ? 2 : 1, lang)}
            <span className="t-3 ml-1 text-[12.5px] font-bold">{unit}</span>
          </span>
        </span>
      }
    >
      <Row label={t('sensors.source')}>
        <Select ariaLabel={t('sensors.source')} value={src} onChange={(v) => set('source', v)} options={(['none', 'heatpump', 'mqtt', 'homeassistant'] as const).map((v) => ({ value: v, label: t(`sensors.${v}`) }))} />
      </Row>
      {src === 'heatpump' && (
        <Row label={t('sensors.key')}>
          <Select ariaLabel={t('sensors.key')} className="max-w-[22rem]" value={String(g('key') ?? '')} onChange={(v) => set('key', v)} options={[{ value: '', label: t('sensors.pick') }, ...hpKeys(s)]} />
        </Row>
      )}
      {src === 'mqtt' && (
        <>
          <Row label={t('sensors.topic')} hint={preview !== undefined ? `${t('sensors.now')}: ${preview.slice(0, 120)}` : undefined}>
            <TextInput ariaLabel={t('sensors.topic')} list={listId} className="w-full sm:w-80" value={String(g('topic') ?? '')} onChange={(v) => set('topic', v)} placeholder="home/livingroom/temperature" />
            <datalist id={listId}>
              {topics.slice(0, 300).map((x) => (
                <option key={x.topic} value={x.topic}>
                  {x.payload.slice(0, 40)}
                </option>
              ))}
            </datalist>
          </Row>
          <Row label={t('sensors.jsonPath')} hint={t('sensors.jsonHint')}>
            <TextInput ariaLabel={t('sensors.jsonPath')} className="w-56" value={String(g('jsonPath') ?? '')} onChange={(v) => set('jsonPath', v)} placeholder="temperature" />
          </Row>
        </>
      )}
      {src === 'homeassistant' && (
        <>
          <Row label={t('sensors.entity')} hint={s.ha.state !== 'connected' ? `Home Assistant: ${t(`link.${s.ha.state}`)}` : undefined}>
            <Select
              ariaLabel={t('sensors.entity')}
              className="max-w-[24rem]"
              value={String(g('entityId') ?? '')}
              onChange={(v) => set('entityId', v)}
              options={[{ value: '', label: t('sensors.pick') }, ...entities.map((e) => ({ value: e.entityId, label: `${e.name} (${e.state}${e.unit ? ` ${e.unit}` : ''})` }))]}
            />
          </Row>
          <Row label={t('sensors.attribute')} hint={t('sensors.attrHint')}>
            <TextInput ariaLabel={t('sensors.attribute')} className="w-56" value={String(g('attribute') ?? '')} onChange={(v) => set('attribute', v)} placeholder="current_temperature" />
          </Row>
        </>
      )}
      {src !== 'none' && (
        <>
          {role === 'gridPower' && (
            <>
              <Row label={t('sensors.unit')}>
                <Select ariaLabel={t('sensors.unit')} value={String(g('unit') ?? 'W')} onChange={(v) => set('unit', v)} options={[{ value: 'W', label: 'W' }, { value: 'kW', label: 'kW' }]} />
              </Row>
              <Row label={t('sensors.sign')}>
                <Select ariaLabel={t('sensors.sign')} value={String(g('sign') ?? 'importPositive')} onChange={(v) => set('sign', v)} options={[{ value: 'importPositive', label: t('sensors.import') }, { value: 'exportPositive', label: t('sensors.export') }]} />
              </Row>
            </>
          )}
          <Row label={t('sensors.correct')} hint={t('sensors.correctHint')}>
            <NumberInput ariaLabel={t('sensors.scale')} value={Number(g('scale') ?? 1)} step={0.1} unit="×" onChange={(v) => set('scale', v)} />
            <NumberInput ariaLabel={t('sensors.offset')} value={Number(g('offset') ?? 0)} step={0.1} unit="+" onChange={(v) => set('offset', v)} />
          </Row>
          <Row label={t('sensors.maxAge')}>
            <NumberInput ariaLabel={t('sensors.maxAge')} value={Number(g('maxAgeSec') ?? 1800) / 60} step={1} min={1} unit="min" onChange={(v) => set('maxAgeSec', Math.round(v * 60))} />
          </Row>
          {role !== 'gridPower' && (
            <Row label={t('sensors.smoothing')}>
              <Select ariaLabel={t('sensors.smoothing')} value={String(g('smoothing') ?? 'none')} onChange={(v) => set('smoothing', v)} options={[{ value: 'none', label: t('sensors.smooth.none') }, { value: 'light', label: t('sensors.smooth.light') }, { value: 'strong', label: t('sensors.smooth.strong') }]} />
            </Row>
          )}
          {FALLBACK[role] && src !== 'heatpump' && (
            <Row label={t('sensors.fallback')}>
              <Toggle label={t('sensors.fallback')} checked={g('fallbackToHeatpump') !== false} onChange={(v) => set('fallbackToHeatpump', v)} />
            </Row>
          )}
        </>
      )}
      <SaveBar dirty={d.dirty} onSave={d.save} onReset={d.reset} />
    </Card>
  );
}

function Sensors() {
  const s = useStore((x) => x.snap)!;
  const t = useT();
  const [topics, setTopics] = useState<{ topic: string; payload: string }[]>([]);
  const [entities, setEntities] = useState<{ entityId: string; name: string; state: string; unit?: string }[]>([]);
  const haState = s.ha.state;
  useEffect(() => {
    void api<{ topic: string; payload: string }[]>('mqtt/topics').then(setTopics).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (haState === 'connected') void api<typeof entities>('ha/entities').then(setEntities).catch(() => undefined);
  }, [haState]);
  const roles = useMemo(() => ROLES.filter((r) => r !== 'roomTemp.z2' || s.hp.activeZones !== 'z1'), [s.hp.activeZones]);
  return (
    <>
      <p className="t-2 px-1 text-[14px]">{t('sensors.intro')}</p>
      {roles.map((r) => (
        <SensorCard key={r} s={s} role={r} topics={topics} entities={entities} />
      ))}
    </>
  );
}

/* ---------------------------------------------------------------- system */

function System() {
  const t = useT();
  const tr = useTr();
  const s = useStore((x) => x.snap)!;
  const [pw, setPw] = useState('');
  const nr = useRef<HTMLInputElement>(null);
  const cf = useRef<HTMLInputElement>(null);
  const [report, setReport] = useState<{ imported: string[]; skipped: string[] } | null>(null);
  const readJson = (f: File) => f.text().then((x) => JSON.parse(x) as unknown);
  return (
    <>
      {!s.addon && (
        <Card title={t('settings.security')}>
          <Row label={t('settings.newPassword')} hint={t('settings.newPassword.d')}>
            <TextInput ariaLabel={t('settings.newPassword')} type="password" value={pw} onChange={setPw} className="w-full sm:w-56" />
            <Button
              size="sm"
              onClick={async () => {
                await api('auth/password', { body: { password: pw } });
                setPw('');
                toast(t('saved'));
              }}
            >
              {t('settings.setPassword')}
            </Button>
          </Row>
        </Card>
      )}
      <Card title={t('settings.backup')}>
        <Row label={t('settings.export')} hint={tr('All settings as a JSON file. Passwords and tokens are left out.', 'Alle instellingen als JSON-bestand. Wachtwoorden en tokens worden weggelaten.')}>
          <a className="inline-flex h-8 items-center gap-2 rounded-[11px] bg-[var(--panel-3)] px-3 text-[13px] font-bold hover:bg-[var(--line-2)]" href="api/config/export" download>
            <Download size={15} /> {t('settings.download')}
          </a>
        </Row>
        <Row label={t('settings.import')}>
          <input
            ref={cf}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                await api('config/import', { body: await readJson(f) });
                toast(t('saved'));
              } catch (err) {
                toast((err as Error).message, 'warn');
              }
            }}
          />
          <Button size="sm" icon={Upload} onClick={() => cf.current?.click()}>
            {t('settings.choose')}
          </Button>
        </Row>
        <Row label={t('settings.importNr')} hint={t('settings.importNr.d')}>
          <input
            ref={nr}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              if (!f) return;
              try {
                setReport(await api('import/heishamonr', { body: await readJson(f) }));
              } catch (err) {
                toast((err as Error).message, 'warn');
              }
            }}
          />
          <Button size="sm" icon={FileUp} onClick={() => nr.current?.click()}>
            global.json
          </Button>
        </Row>
        {report && (
          <div className="well mt-2 grid gap-1 p-4 text-[13.5px]">
            <p>
              <b>{tr('Imported', 'Overgenomen')}:</b> {report.imported.join(', ') || '–'}
            </p>
            <p className="t-2">
              <b>{tr('Set up again', 'Opnieuw instellen')}:</b> {report.skipped.join('; ') || '–'}
            </p>
          </div>
        )}
      </Card>
      <Card title={t('settings.about')}>
        <dl className="grid gap-y-2 text-[13.5px] sm:grid-cols-[180px_1fr]">
          <dt className="t-3 font-semibold">OpenClima</dt>
          <dd className="font-bold">{s.version}</dd>
          <dt className="t-3 font-semibold">{t('settings.model')}</dt>
          <dd className="font-bold">{s.hp.model.name ?? '–'}</dd>
          <dt className="t-3 font-semibold">Capabilities</dt>
          <dd className="t-2 font-semibold">{s.capabilities.length}</dd>
          <dt className="t-3 font-semibold">{tr('Running as', 'Draait als')}</dt>
          <dd className="font-bold">{s.addon ? 'Home Assistant add-on' : 'Docker / standalone'}</dd>
        </dl>
      </Card>
    </>
  );
}

/* ------------------------------------------------------------------ page */

type SectionId = 'general' | 'control' | 'mqtt' | 'homeassistant' | 'sensors' | 'system';

export function SettingsPage() {
  const t = useT();
  const s = useStore((x) => x.snap);
  const { section } = useParams();
  const wide = useMedia('(min-width: 1024px)');
  if (!s) return null;
  const sections: { id: SectionId; icon: typeof Gauge; title: string; sub: ReactNode; el: ReactNode }[] = [
    { id: 'general', icon: Palette, title: t('settings.general'), sub: t('settings.general.d'), el: <General /> },
    { id: 'control', icon: Gauge, title: t('settings.control'), sub: t(`settings.mode.${s.config.control.mode}`), el: <Control /> },
    { id: 'mqtt', icon: Cable, title: t('settings.mqttSection'), sub: t(`link.${s.mqtt.state}`), el: <Mqtt /> },
    { id: 'homeassistant', icon: House, title: 'Home Assistant', sub: s.config.homeassistant.discovery ? t('settings.haOn') : t('state.disabled'), el: <HomeAssistant /> },
    { id: 'sensors', icon: Radio, title: t('sensors.title'), sub: t('sensors.sub'), el: <Sensors /> },
    { id: 'system', icon: ShieldCheck, title: t('settings.system'), sub: t('settings.system.d'), el: <System /> },
  ];
  const cur = sections.find((x) => x.id === section) ?? (wide ? sections[0] : undefined);

  const list = (
    <div>
      {wide ? <h1 className="mb-5 px-3 text-[30px] font-extrabold tracking-[-0.03em]">{t('settings.title')}</h1> : <PageHeader title={t('settings.title')} />}
      <div className="grid gap-0.5">
        {sections.map((x) => {
          const I = x.icon;
          return (
            <ListItem
              key={x.id}
              to={`/settings/${x.id}`}
              active={cur?.id === x.id}
              title={x.title}
              sub={x.sub}
              leading={
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-[var(--panel-3)]">
                  <I size={16} strokeWidth={2.2} className={cur?.id === x.id ? 'text-[var(--color-accent)]' : 't-2'} />
                </span>
              }
            />
          );
        })}
      </div>
    </div>
  );
  const detail = cur ? (
    <div className="grid gap-4">
      <BackLink to="/settings">{t('settings.title')}</BackLink>
      <h2 className="px-1 text-[26px] font-extrabold tracking-[-0.03em] md:text-[30px]">{cur.title}</h2>
      {cur.el}
    </div>
  ) : null;
  return <SplitView list={list} detail={detail} showDetail={!!section} />;
}

