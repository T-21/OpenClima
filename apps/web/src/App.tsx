import { CalendarClock, ChartLine, Gauge, Radio, ScrollText, Settings, SlidersHorizontal } from 'lucide-react';
import { useEffect, useState, type FormEvent } from 'react';
import { HashRouter, NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { api, connect, loadEvents, patchConfig, useStore } from './api';
import { Button, cx, Toasts } from './components/ui';
import { useT } from './i18n';
import { ChartsPage } from './pages/Charts';
import { EventsPage } from './pages/Events';
import { FunctionsPage } from './pages/Functions';
import { HomePage } from './pages/Home';
import { SchedulesPage } from './pages/Schedules';
import { SensorsPage } from './pages/Sensors';
import { SettingsPage } from './pages/Settings';
import { SetupWizard } from './pages/Setup';

const NAV = [
  { to: '/', key: 'nav.home', icon: Gauge },
  { to: '/functions', key: 'nav.functions', icon: SlidersHorizontal },
  { to: '/schedules', key: 'nav.schedules', icon: CalendarClock },
  { to: '/charts', key: 'nav.charts', icon: ChartLine },
  { to: '/events', key: 'nav.events', icon: ScrollText },
  { to: '/sensors', key: 'nav.sensors', icon: Radio },
  { to: '/settings', key: 'nav.settings', icon: Settings },
];

function useDarkMode() {
  useEffect(() => {
    const m = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', m.matches);
    apply();
    m.addEventListener('change', apply);
    return () => m.removeEventListener('change', apply);
  }, []);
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
    <div className="flex min-h-full items-center justify-center p-6">
      <form onSubmit={submit} className="surface w-full max-w-sm p-6">
        <h1 className="mb-4 text-[20px] font-semibold">OpenClima</h1>
        <label className="t-2 mb-1 block text-[13px]" htmlFor="pw">
          {t('login.password')}
        </label>
        <input id="pw" type="password" autoFocus className="field mb-3 w-full" value={pw} onChange={(e) => setPw(e.target.value)} />
        {err && <p className="mb-3 text-[13.5px] text-[var(--color-alert)]">{err}</p>}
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
  if (conn === 'closed') return <div className="bg-[var(--color-alert)] px-4 py-2 text-[14px] text-white">{t('conn.closed')}</div>;
  if (!s) return null;
  const mode = s.config.control.mode;
  return (
    <>
      {!s.hp.online && <div className="bg-[var(--color-alert)] px-4 py-2 text-[14px] text-white">{t('hp.offline')}</div>}
      {mode !== 'active' && (
        <div className="flex flex-wrap items-center justify-between gap-3 bg-[var(--color-cold)] px-4 py-2 text-[14px] text-white">
          <span>{t(mode === 'shadow' ? 'mode.shadow' : 'mode.readonly')}</span>
          <button type="button" className="rounded-md bg-white/20 px-2.5 py-1 font-medium hover:bg-white/30" onClick={() => patchConfig({ control: { mode: 'active' } })}>
            {t('mode.switchActive')}
          </button>
        </div>
      )}
    </>
  );
}

function Shell() {
  const t = useT();
  const s = useStore((x) => x.snap);
  const [skipSetup, setSkipSetup] = useState(false);
  if (!s) return <div className="t-3 flex min-h-full items-center justify-center">{t('conn.connecting')}</div>;
  if (!s.config.ui.setupComplete && !skipSetup) return <SetupWizard onSkip={() => setSkipSetup(true)} />;
  return (
    <div className="flex min-h-full">
      <nav aria-label="Main" className="sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r b-line px-3 py-5 md:flex">
        <div className="mb-6 flex items-center gap-2.5 px-3">
          <img src="./favicon.svg" alt="" className="h-7 w-7" />
          <span className="text-[18px] font-semibold tracking-tight">OpenClima</span>
        </div>
        {NAV.map(({ to, key, icon: I }) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => cx('mb-0.5 flex items-center gap-3 rounded-lg px-3 py-2 text-[14.5px]', isActive ? 'bg-panel font-semibold shadow-sm' : 't-2 hover:t-ink')}>
            <I size={18} aria-hidden />
            {t(key)}
          </NavLink>
        ))}
        <div className="t-3 mt-auto px-3 text-[12px]">v{s.version}</div>
      </nav>
      <div className="min-w-0 flex-1">
        <Banners />
        <main className="mx-auto max-w-[1180px] px-4 pb-28 pt-5 md:px-8 md:pb-12 md:pt-7">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/functions" element={<FunctionsPage />} />
            <Route path="/schedules" element={<SchedulesPage />} />
            <Route path="/charts" element={<ChartsPage />} />
            <Route path="/events" element={<EventsPage />} />
            <Route path="/sensors" element={<SensorsPage />} />
            <Route path="/settings" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
      </div>
      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t b-line bg-panel pb-[env(safe-area-inset-bottom)] md:hidden">
        {NAV.filter((n) => ['/', '/functions', '/schedules', '/charts', '/settings'].includes(n.to)).map(({ to, key, icon: I }) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => cx('flex flex-col items-center gap-0.5 py-2 text-[11.5px]', isActive ? 'text-[var(--color-water)]' : 't-3')}>
            <I size={20} aria-hidden />
            {t(key)}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export function App() {
  useDarkMode();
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
