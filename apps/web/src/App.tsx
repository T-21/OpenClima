import { AlertTriangle, CalendarClock, ChartLine, Eye, LayoutDashboard, Settings, SlidersHorizontal, WifiOff } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { HashRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { api, connect, loadEvents, patchConfig, useStore } from './api';
import { Logo } from './components/Logo';
import { Button, cx, Dot, Toasts } from './components/ui';
import { useT } from './i18n';
import { FunctionsPage } from './pages/Functions';
import { HistoryPage } from './pages/History';
import { HomePage } from './pages/Home';
import { SchedulesPage } from './pages/Schedules';
import { SettingsPage } from './pages/Settings';
import { SetupWizard } from './pages/Setup';

const NAV = [
  { to: '/', key: 'nav.home', icon: LayoutDashboard },
  { to: '/functions', key: 'nav.functions', icon: SlidersHorizontal },
  { to: '/schedules', key: 'nav.schedules', icon: CalendarClock },
  { to: '/history', key: 'nav.history', icon: ChartLine },
  { to: '/settings', key: 'nav.settings', icon: Settings },
];

/** Dark by default; light or following the system when chosen in the settings. */
function useTheme() {
  const theme = useStore((s) => s.snap?.config.ui.theme) ?? 'dark';
  useEffect(() => {
    const m = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const light = theme === 'light' || (theme === 'system' && m.matches);
      document.documentElement.classList.toggle('light', light);
      document.documentElement.classList.toggle('dark', !light);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f3f3f6' : '#000000');
    };
    apply();
    m.addEventListener('change', apply);
    return () => m.removeEventListener('change', apply);
  }, [theme]);
}

function Login() {
  const t = useT();
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('auth/login', { body: { password: pw } });
      setErr('');
      connect();
      void loadEvents();
    } catch {
      setErr(t('login.wrong'));
    }
  };
  return (
    <div className="flex min-h-screen items-center justify-center p-6">
      <form onSubmit={submit} className="card w-full max-w-[360px] p-7">
        <div className="mb-6 flex items-center gap-3">
          <Logo size={36} />
          <span className="text-[20px] font-extrabold tracking-[-0.02em]">OpenClima</span>
        </div>
        <label className="label mb-1.5 block" htmlFor="pw">
          {t('login.password')}
        </label>
        <input id="pw" type="password" autoFocus className="field mb-3 w-full" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <p className="mb-3 text-[13.5px] font-semibold text-[var(--color-alert)]">{err}</p>}
        <Button kind="primary" type="submit" className="w-full">
          {t('login.submit')}
        </Button>
      </form>
    </div>
  );
}

function Banners() {
  const t = useT();
  const s = useStore((x) => x.snap);
  const conn = useStore((x) => x.conn);
  const box = 'mb-5 flex flex-wrap items-center gap-3 rounded-[16px] border px-4 py-3 text-[14px] font-semibold';
  if (conn === 'closed')
    return (
      <div className={cx(box, 'border-[color-mix(in_srgb,var(--color-alert)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-alert)_10%,transparent)] text-[var(--color-alert)]')}>
        <WifiOff size={18} /> {t('conn.closed')}
      </div>
    );
  if (!s) return null;
  const mode = s.config.control.mode;
  return (
    <>
      {!s.hp.online && (
        <div className={cx(box, 'border-[color-mix(in_srgb,var(--color-alert)_35%,transparent)] bg-[color-mix(in_srgb,var(--color-alert)_10%,transparent)] text-[var(--color-alert)]')}>
          <AlertTriangle size={18} /> {t('hp.offline')}
        </div>
      )}
      {mode !== 'active' && (
        <div className={cx(box, 'b-line bg-[var(--panel)]')}>
          <Eye size={18} className="text-[var(--color-outside)]" />
          <span className="t-2 min-w-0 flex-1 font-medium">{t(mode === 'shadow' ? 'mode.shadow' : 'mode.readonly')}</span>
          <Button size="sm" onClick={() => patchConfig({ control: { mode: 'active' } })}>
            {t('mode.switchActive')}
          </Button>
        </div>
      )}
    </>
  );
}

function ConnStatus() {
  const t = useT();
  const s = useStore((x) => x.snap);
  const conn = useStore((x) => x.conn);
  if (!s) return null;
  const ok = conn === 'open' && s.hp.online && s.mqtt.state === 'connected';
  const mode = s.config.control.mode;
  return (
    <div className="grid gap-1.5 px-3 text-[12.5px] font-semibold">
      <span className="flex items-center gap-2 t-2">
        <Dot color={ok ? 'var(--color-gain)' : 'var(--color-alert)'} />
        {ok ? t('status.online') : s.mqtt.state !== 'connected' ? t('status.noMqtt') : t('status.noHp')}
      </span>
      {mode !== 'active' && (
        <span className="flex items-center gap-2 t-3">
          <Dot color="var(--color-outside)" />
          {t(`settings.mode.${mode}`)}
        </span>
      )}
      {s.pending.length > 0 && (
        <span className="flex items-center gap-2 t-3">
          <Dot color="var(--color-heat)" pulse />
          {t('status.pending', { n: s.pending.length })}
        </span>
      )}
      <span className="t-3 mt-1 font-medium">v{s.version}</span>
    </div>
  );
}

function Shell() {
  const t = useT();
  const s = useStore((x) => x.snap);
  const [skipSetup, setSkipSetup] = useState(false);
  const loc = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  if (!s) return <div className="t-3 flex min-h-screen items-center justify-center font-semibold">{t('conn.connecting')}</div>;
  if (!s.config.ui.setupComplete && !skipSetup) return <SetupWizard onSkip={() => setSkipSetup(true)} />;
  const active = (to: string) => (to === '/' ? loc.pathname === '/' : loc.pathname.startsWith(to));
  return (
    <div className="min-h-screen md:flex">
      <nav aria-label="Main" className="sticky top-0 hidden h-screen w-[236px] shrink-0 flex-col border-r b-line px-3 pb-5 pt-6 md:flex">
        <div className="mb-9 flex items-center gap-3 px-3">
          <Logo />
          <span className="text-[18px] font-extrabold tracking-[-0.02em]">OpenClima</span>
        </div>
        <div className="grid gap-1">
          {NAV.map(({ to, key, icon: I }) => (
            <NavLink key={to} to={to} className={cx('flex h-11 items-center gap-3 rounded-[13px] px-3.5 text-[14.5px] font-bold transition-colors', active(to) ? 'bg-[var(--panel-2)] t-ink' : 't-3 hover:t-ink')}>
              <I size={19} strokeWidth={active(to) ? 2.4 : 2} aria-hidden className={active(to) ? 'text-[var(--color-accent)]' : undefined} />
              {t(key)}
            </NavLink>
          ))}
        </div>
        <div className="mt-auto">
          <ConnStatus />
        </div>
      </nav>

      <div className="min-w-0 flex-1">
        <div className="sticky top-0 z-30 flex h-14 items-center justify-between border-b b-line bg-[color-mix(in_srgb,var(--bg)_82%,transparent)] px-4 backdrop-blur-xl md:hidden">
          <span className="flex items-center gap-2.5">
            <Logo size={26} />
            <span className="text-[16px] font-extrabold tracking-[-0.02em]">OpenClima</span>
          </span>
          <Dot color={s.hp.online && s.mqtt.state === 'connected' ? 'var(--color-gain)' : 'var(--color-alert)'} />
        </div>
        <main className="mx-auto max-w-[1360px] px-4 pb-32 pt-5 md:px-8 md:pb-16 md:pt-9 xl:px-10">
          <Banners />
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/functions" element={<FunctionsPage />} />
            <Route path="/functions/:id" element={<FunctionsPage />} />
            <Route path="/schedules" element={<SchedulesPage />} />
            <Route path="/history" element={<HistoryPage tab="charts" />} />
            <Route path="/history/log" element={<HistoryPage tab="log" />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="/settings/:section" element={<SettingsPage />} />
            <Route path="/charts" element={<Navigate to="/history" replace />} />
            <Route path="/events" element={<Navigate to="/history/log" replace />} />
            <Route path="/sensors" element={<Navigate to="/settings/sensors" replace />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 border-t b-line bg-[color-mix(in_srgb,var(--bg)_86%,transparent)] pb-[env(safe-area-inset-bottom)] backdrop-blur-xl md:hidden">
        <div className="grid grid-cols-5">
          {NAV.map(({ to, key, icon: I }) => (
            <NavLink key={to} to={to} className={cx('flex h-[62px] flex-col items-center justify-center gap-1 text-[11px] font-bold', active(to) ? 't-ink' : 't-3')}>
              <I size={22} strokeWidth={active(to) ? 2.4 : 2} aria-hidden className={active(to) ? 'text-[var(--color-accent)]' : undefined} />
              {t(key)}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  );
}

export function App() {
  useTheme();
  const conn = useStore((x) => x.conn);
  useEffect(() => {
    connect();
    void loadEvents();
  }, []);
  return (
    <HashRouter>
      {conn === 'auth' ? <Login /> : <Shell />}
      <Toasts />
    </HashRouter>
  );
}
