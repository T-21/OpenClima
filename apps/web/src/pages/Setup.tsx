import { useState } from 'react';
import { api, patchConfig, useStore } from '../api';
import { Button, cx, TextInput, toast, Toggle } from '../components/ui';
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
      <h2 className="text-[18px] font-semibold">{t('setup.lang')}</h2>
      <div className="flex gap-2">
        {(['nl', 'en'] as Lang[]).map((l) => (
          <button key={l} type="button" onClick={() => setLang(l)} className={cx('rounded-lg border px-4 py-2', l === lang ? 'border-[var(--color-water)] bg-[var(--color-water)] text-white' : 'b-line')}>
            {l === 'nl' ? 'Nederlands' : 'English'}
          </button>
        ))}
      </div>
    </div>,
    <div key="mqtt" className="grid gap-3">
      <h2 className="text-[18px] font-semibold">{t('setup.mqtt')}</h2>
      <p className="t-2 text-[14px]">{managed ? t('settings.managed') : t('setup.mqtt.d')}</p>
      {!managed && (
        <>
          <label className="grid gap-1">
            <span className="t-2 text-[13px]">{t('settings.broker')}</span>
            <TextInput value={url} onChange={setUrl} placeholder="192.168.1.10" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1">
              <span className="t-2 text-[13px]">{t('settings.user')}</span>
              <TextInput value={user} onChange={setUser} />
            </label>
            <label className="grid gap-1">
              <span className="t-2 text-[13px]">{t('settings.password')}</span>
              <TextInput type="password" value={pw} onChange={setPw} />
            </label>
          </div>
          <div className="flex items-center gap-3">
            <Button onClick={test} disabled={busy || !url}>
              {busy ? '…' : t('test')}
            </Button>
            {err && <span className="text-[14px] text-[var(--color-alert)]">{err}</span>}
            {found && <span className="text-[14px] text-[var(--color-ok)]">{found.length ? `${t('setup.found')}: ${found.join(', ')}` : t('setup.notFound')}</span>}
          </div>
        </>
      )}
      <label className="grid gap-1">
        <span className="t-2 text-[13px]">
          {t('settings.heishamon')}: {t('settings.prefix')}
        </span>
        <TextInput value={prefix} onChange={setPrefix} />
      </label>
    </div>,
    <div key="start" className="grid gap-4">
      <h2 className="text-[18px] font-semibold">{t('setup.finish')}</h2>
      <p className="t-2 text-[14.5px]">{t('setup.safe')}</p>
      <label className="flex items-start gap-3">
        <Toggle checked={shadow} onChange={setShadow} label="shadow" />
        <span className="text-[14px]">{t('setup.shadow')}</span>
      </label>
    </div>,
  ];

  return (
    <div className="flex min-h-full items-center justify-center p-4">
      <div className="surface w-full max-w-lg p-6">
        <div className="mb-5 flex items-center gap-2.5">
          <img src="./favicon.svg" alt="" className="h-8 w-8" />
          <h1 className="text-[20px] font-semibold">{t('setup.title')}</h1>
          <span className="t-3 num ml-auto text-[13px]">
            {step + 1}/{steps.length}
          </span>
        </div>
        {steps[step]}
        <div className="mt-6 flex items-center justify-between">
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
