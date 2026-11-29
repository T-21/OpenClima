import { CalendarClock, ChartLine, Gauge, Menu, Radio, ScrollText, Settings, SlidersHorizontal, X } from 'lucide-react';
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

/** Dark by default; light or following the system when chosen in the settings. */
function useTheme() {
  const theme = useStore((s) => s.snap?.config.ui.theme) ?? 'dark';
  useEffect(() => {
    const m = window.matchMedia('(prefers-color-scheme: light)');
    const apply = () => {
      const light = theme === 'light' || (theme === 'system' && m.matches);
      document.documentElement.classList.toggle('light', light);
      document.documentElement.classList.toggle('dark', !light);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#f2f2f5' : '#000000');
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
  const [menu, setMenu] = useState(false);
  if (!s) return <div className="t-3 flex min-h-full items-center justify-center">{t('conn.connecting')}</div>;
  if (!s.config.ui.setupComplete && !skipSetup) return <SetupWizard onSkip={() => setSkipSetup(true)} />;
  return (
    <div className="flex min-h-full">
      <nav aria-label="Main" className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r b-line px-3 py-6 md:flex">
        <div className="mb-8 flex items-center gap-2.5 px-3">
          <img src="./favicon.svg" alt="" className="h-8 w-8" />
          <span className="text-[20px] font-extrabold tracking-tight">OpenClima</span>
        </div>
        {NAV.map(({ to, key, icon: I }) => (
          <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => cx('mb-1 flex items-center gap-3 rounded-2xl px-3.5 py-2.5 text-[15.5px] font-medium', isActive ? 'bg-[var(--panel-2)] t-ink font-semibold' : 't-2 hover:t-ink')}>
            <I size={20} aria-hidden />
            {t(key)}
          </NavLink>
        ))}
        <div className="t-3 mt-auto px-3 text-[12px]">v{s.version}</div>
      </nav>
      <div className="min-w-0 flex-1">
        <div className="sticky top-0 z-30 flex items-center justify-between bg-[var(--bg)]/90 px-4 py-2.5 backdrop-blur md:hidden">
          <span className="flex items-center gap-2">
            <img src="./favicon.svg" alt="" className="h-7 w-7" />
            <span className="text-[17px] font-extrabold tracking-tight">OpenClima</span>
          </span>
          <button type="button" aria-label="Menu" onClick={() => setMenu(true)} className="rounded-full p-2 hover:bg-[var(--panel-2)]">
            <Menu size={26} />
          </button>
        </div>
        <Banners />
        <main className="mx-auto max-w-[1320px] px-4 pb-16 pt-3 md:px-8 md:pt-8">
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
      {menu && (
        <div className="fixed inset-0 z-50 flex flex-col bg-[var(--bg)] px-4 py-3 md:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="mb-4 flex items-center justify-between">
            <span className="text-[17px] font-extrabold">OpenClima</span>
            <button type="button" aria-label={t('close')} onClick={() => setMenu(false)} className="rounded-full p-2 hover:bg-[var(--panel-2)]">
              <X size={26} />
            </button>
          </div>
          {NAV.map(({ to, key, icon: I }) => (
            <NavLink key={to} to={to} end={to === '/'} onClick={() => setMenu(false)} className={({ isActive }) => cx('flex items-center gap-4 rounded-2xl px-4 py-3.5 text-[20px] font-semibold', isActive ? 'bg-[var(--panel-2)]' : 't-2')}>
              <I size={24} aria-hidden />
              {t(key)}
            </NavLink>
          ))}
        </div>
      )}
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
