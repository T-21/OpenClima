import { useState } from 'react';
import { api, patchConfig, useStore } from '../api';
import { Logo } from '../components/Logo';
import { Button, cx, Segmented, TextInput, toast, Toggle } from '../components/ui';
import { translate, type Lang } from '../i18n';

/** First-run wizard: language, MQTT broker, HeishaMon base topic, start mode. */
export function SetupWizard({ onSkip }: { onSkip: () => void }) {
  const s = useStore((x) => x.snap)!;
  const [lang, setLang] = useState<Lang>(navigator.language.startsWith('nl') ? 'nl' : 'en');
  const t = (k: string) => translate(lang, k);
  const [step, setStep] = useState(0);
  const [url, setUrl] = useState(s.config.mqtt.url);
  const [user, setUser] = useState(s.config.mqtt.username);
  const [pw, setPw] = useState(s.config.mqtt.password);
  const [prefix, setPrefix] = useState(s.config.heishamon.prefix);
  const [found, setFound] = useState<string[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [shadow, setShadow] = useState(true);
  const managed = s.mqtt.managed;

  const test = async () => {
    setBusy(true);
    setErr('');
    try {
      const r = await api<{ ok: boolean; error?: string; prefixes: string[] }>('mqtt/test', { body: { url, username: user, password: pw } });
      if (!r.ok) setErr(r.error ?? 'Error');
      else {
        setFound(r.prefixes);
        if (r.prefixes.length && !r.prefixes.includes(prefix)) setPrefix(r.prefixes[0]!);
      }
      return r.ok;
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    try {
      await patchConfig({
        ui: { language: lang, setupComplete: true, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Amsterdam' },
        ...(managed ? {} : { mqtt: { url, username: user, password: pw } }),
        heishamon: { prefix },
        control: { mode: shadow ? 'shadow' : 'active' },
      });
    } catch (e) {
      toast((e as Error).message, 'warn');
    }
  };

  const steps = [
    <div key="lang" className="grid gap-3">
      <h2 className="text-[19px] font-extrabold tracking-[-0.02em]">{t('setup.lang')}</h2>
      <Segmented value={lang} onChange={setLang} options={[{ value: 'nl' as Lang, label: 'Nederlands' }, { value: 'en' as Lang, label: 'English' }]} />
    </div>,
    <div key="mqtt" className="grid gap-3">
      <h2 className="text-[19px] font-extrabold tracking-[-0.02em]">{t('setup.mqtt')}</h2>
      <p className="t-2 text-[14px]">{managed ? t('settings.managed') : t('setup.mqtt.d')}</p>
      {!managed && (
        <>
          <label className="grid gap-1">
            <span className="label">{t('settings.broker')}</span>
            <TextInput value={url} onChange={setUrl} placeholder="mqtt://192.168.1.10:1883" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1">
              <span className="label">{t('settings.user')}</span>
              <TextInput value={user} onChange={setUser} />
            </label>
            <label className="grid gap-1">
              <span className="label">{t('settings.password')}</span>
              <TextInput type="password" value={pw} onChange={setPw} />
            </label>
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={test} disabled={busy || !url}>
              {busy ? '…' : t('test')}
            </Button>
            {err && <span className="text-[14px] text-[var(--color-alert)]">{err}</span>}
            {found && <span className="text-[14px] text-[var(--color-gain)]">{found.length ? `${t('setup.found')}: ${found.join(', ')}` : t('setup.notFound')}</span>}
          </div>
        </>
      )}
      <label className="grid gap-1">
        <span className="label">
          {t('settings.heishamon')}: {t('settings.prefix')}
        </span>
        <TextInput value={prefix} onChange={setPrefix} />
      </label>
    </div>,
    <div key="start" className="grid gap-4">
      <h2 className="text-[19px] font-extrabold tracking-[-0.02em]">{t('setup.finish')}</h2>
      <p className="t-2 text-[14.5px]">{t('setup.safe')}</p>
      <label className="well flex items-center justify-between gap-4 px-4 py-3.5">
        <span className="text-[13.5px] font-semibold">{t('setup.shadow')}</span>
        <Toggle checked={shadow} onChange={setShadow} label="shadow" />
      </label>
    </div>,
  ];

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="card w-full max-w-[520px] p-7">
        <div className="mb-6 flex items-center gap-3">
          <Logo size={34} />
          <h1 className="text-[20px] font-extrabold tracking-[-0.02em]">{t('setup.title')}</h1>
        </div>
        <div className="mb-6 grid grid-cols-3 gap-1.5">
          {steps.map((_, i) => (
            <div key={i} className={cx('h-1 rounded-full', i <= step ? 'bg-[var(--color-accent)]' : 'bg-[var(--panel-3)]')} />
          ))}
        </div>
        {steps[step]}
        <div className="mt-8 flex items-center justify-between">
          <Button kind="ghost" onClick={step === 0 ? onSkip : () => setStep(step - 1)}>
            {step === 0 ? t('setup.skip') : t('setup.back')}
          </Button>
          {step < steps.length - 1 ? (
            <Button kind="primary" onClick={() => setStep(step + 1)}>
              {t('setup.next')}
            </Button>
          ) : (
            <Button kind="primary" onClick={finish}>
              {t('setup.finish')}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
