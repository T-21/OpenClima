import { useRef, useState } from 'react';
import { api, useStore } from '../api';
import { ConfigForm, FieldRows, SaveBar, useDraft, type FieldDef } from '../components/form';
import { Button, Pill, Row, Section, TextInput, toast } from '../components/ui';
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

function StatusPill({ state }: { state: string }) {
  return <Pill tone={state === 'connected' ? 'active' : state === 'disabled' ? 'neutral' : 'warn'}>{state}</Pill>;
}

function MqttSection() {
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
    <Section title={t('settings.connection')} aside={<StatusPill state={s.mqtt.state} />}>
      <div className="surface px-5 py-2">
        {s.mqtt.managed ? (
          <Row label={t('settings.broker')}>
            <span className="t-2">{t('settings.managed')}</span>
          </Row>
        ) : (
          <FieldRows
            fields={[
              { kind: 'text', path: 'mqtt.url', label: t('settings.broker'), placeholder: '192.168.1.10 or mqtt://host:1883' },
              { kind: 'text', path: 'mqtt.username', label: t('settings.user') },
              { kind: 'text', path: 'mqtt.password', label: t('settings.password'), type: 'password' },
            ]}
            draft={d.draft}
            set={d.set}
          />
        )}
        <FieldRows fields={[{ kind: 'text', path: 'heishamon.prefix', label: `${t('settings.heishamon')}: ${t('settings.prefix')}` }]} draft={d.draft} set={d.set} />
        {!s.mqtt.managed && (
          <Row label={t('test')} hint={s.mqtt.error}>
            <Button onClick={runTest} disabled={busy}>
              {busy ? '…' : t('test')}
            </Button>
            {test && (
              <span className={test.ok ? 'text-[var(--color-ok)]' : 'text-[var(--color-alert)]'}>
                {test.ok ? (test.prefixes.length ? `${t('setup.found')}: ${test.prefixes.join(', ')}` : t('setup.notFound')) : test.error}
              </span>
            )}
          </Row>
        )}
        <SaveBar dirty={d.dirty} onSave={d.save} onReset={d.reset} />
      </div>
      <p className="t-3 mt-2 text-[13px]">{tr('Tip: in HeishaMon, set the update interval to 5 seconds and the full resend to 300 seconds.', 'Tip: zet in HeishaMon het update-interval op 5 seconden en het volledig opnieuw versturen op 300 seconden.')}</p>
    </Section>
  );
}

function HaSection() {
  const t = useT();
  const s = useStore((x) => x.snap)!;
  const fields: FieldDef[] = [
    { kind: 'bool', path: 'homeassistant.discovery', label: t('settings.discovery') },
    { kind: 'text', path: 'homeassistant.discoveryPrefix', label: 'Discovery prefix' },
    { kind: 'text', path: 'homeassistant.baseTopic', label: 'Base topic' },
  ];
  if (!s.ha.managed)
    fields.push(
      { kind: 'bool', path: 'homeassistant.ws.enabled', label: t('settings.haWs') },
      { kind: 'text', path: 'homeassistant.ws.url', label: t('settings.haUrl'), placeholder: 'http://homeassistant.local:8123' },
      { kind: 'text', path: 'homeassistant.ws.token', label: t('settings.haToken'), type: 'password' },
    );
  return (
    <Section title={t('settings.ha')} aside={<StatusPill state={s.ha.state} />}>
      <div className="surface px-5 py-2">
        {s.ha.managed && (
          <Row label={t('settings.haWs')}>
            <span className="t-2">{t('settings.managed')}</span>
          </Row>
        )}
        <ConfigForm fields={fields} />
      </div>
    </Section>
  );
}

function PasswordSection() {
  const t = useT();
  const [pw, setPw] = useState('');
  return (
    <Section title={t('settings.security')}>
      <div className="surface px-5 py-2">
        <Row label={t('settings.newPassword')}>
          <TextInput ariaLabel={t('settings.newPassword')} type="password" value={pw} onChange={setPw} />
          <Button
            onClick={async () => {
              await api('auth/password', { body: { password: pw } });
              setPw('');
              toast(t('saved'));
            }}
          >
            {t('settings.setPassword')}
          </Button>
        </Row>
      </div>
    </Section>
  );
}

function BackupSection() {
  const t = useT();
  const tr = useTr();
  const nr = useRef<HTMLInputElement>(null);
  const cf = useRef<HTMLInputElement>(null);
  const [report, setReport] = useState<{ imported: string[]; skipped: string[] } | null>(null);
  const readJson = (f: File) => f.text().then((x) => JSON.parse(x) as unknown);
  return (
    <Section title={t('settings.backup')}>
      <div className="surface px-5 py-2">
        <Row label={t('settings.export')}>
          <a className="inline-flex min-h-9 items-center rounded-lg border b-line px-3.5 text-[14px] font-medium" href="api/config/export" download>
            {t('settings.export')}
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
          <Button onClick={() => cf.current?.click()}>{t('settings.import')}</Button>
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
          <Button onClick={() => nr.current?.click()}>{t('settings.importNr')}</Button>
        </Row>
        {report && (
          <div className="py-3 text-[14px]">
            <p>
              {tr('Imported', 'Overgenomen')}: {report.imported.join(', ')}
            </p>
            <p className="t-3">
              {tr('Set up again', 'Opnieuw instellen')}: {report.skipped.join('; ')}
            </p>
          </div>
        )}
      </div>
    </Section>
  );
}

export function SettingsPage() {
  const t = useT();
  const tr = useTr();
  const s = useStore((x) => x.snap);
  if (!s) return null;
  return (
    <div className="max-w-[860px]">
      <h1 className="mb-5 metric text-[38px] md:text-[44px]">{t('settings.title')}</h1>
      <Section title={t('settings.control')}>
        <div className="surface px-5 py-2">
          <ConfigForm
            fields={[
              {
                kind: 'select',
                path: 'control.mode',
                label: t('settings.controlMode'),
                options: (['active', 'shadow', 'readonly'] as const).map((m) => ({ value: m, label: t(`settings.mode.${m}`) })),
              },
              { kind: 'number', path: 'control.heatSetpointMin', label: t('settings.spMin'), unit: '°C', step: 1, min: 20, max: 60 },
              { kind: 'number', path: 'control.heatSetpointMax', label: t('settings.spMax'), unit: '°C', step: 1, min: 20, max: 75 },
              { kind: 'number', path: 'control.deadband', label: t('settings.deadband'), hint: tr('Extra margin before a whole-degree change is sent', 'Extra marge voordat een wijziging van een hele graad wordt verstuurd'), unit: 'K', step: 0.1, min: 0, max: 2 },
              { kind: 'number', path: 'control.reversalHoldSec', label: t('settings.reversal'), unit: 's', step: 30, min: 0 },
              { kind: 'bool', path: 'control.holdDuringDefrost', label: t('settings.holdDefrost') },
              { kind: 'text', path: 'zones.z1.name', label: tr('Name zone 1', 'Naam zone 1') },
              { kind: 'text', path: 'zones.z2.name', label: tr('Name zone 2', 'Naam zone 2') },
            ]}
          />
        </div>
      </Section>
      <MqttSection />
      <HaSection />
      <Section title={t('settings.general')}>
        <div className="surface px-5 py-2">
          <ConfigForm
            fields={[
              { kind: 'select', path: 'ui.language', label: t('settings.language'), options: [{ value: 'nl', label: 'Nederlands' }, { value: 'en', label: 'English' }] },
              {
                kind: 'select',
                path: 'ui.theme',
                label: tr('Theme', 'Thema'),
                options: [
                  { value: 'dark', label: tr('Dark', 'Donker') },
                  { value: 'light', label: tr('Light', 'Licht') },
                  { value: 'system', label: tr('Follow system', 'Systeem volgen') },
                ],
              },
              { kind: 'select', path: 'ui.timezone', label: t('settings.timezone'), options: TIMEZONES.map((z) => ({ value: z, label: z })) },
              { kind: 'number', path: 'stats.degreeDayBase', label: t('settings.ddBase'), unit: '°C', step: 0.5 },
              { kind: 'number', path: 'heishamon.commandIntervalMs', label: tr('Time between commands', 'Tijd tussen commando’s'), unit: 'ms', step: 100, min: 500 },
              { kind: 'number', path: 'heishamon.commandRetries', label: tr('Retries per command', 'Herhalingen per commando'), step: 1, min: 0, max: 5 },
            ]}
          />
        </div>
      </Section>
      {!s.addon && <PasswordSection />}
      <BackupSection />
      <p className="t-3 text-[12.5px]">
        OpenClima {s.version} · {s.hp.model.name ?? ''} · {s.capabilities.length} capabilities
      </p>
    </div>
  );
}
