import { useEffect, useState } from 'react';
import { api, useStore, type StoredEvent } from '../api';
import { EventList } from '../components/events';
import { Button, cx } from '../components/ui';
import { useLang, useT } from '../i18n';

const FILTERS = ['all', 'commands', 'functions', 'warnings'] as const;
type Filter = (typeof FILTERS)[number];

function matches(e: StoredEvent, f: Filter): boolean {
  if (f === 'all') return true;
  if (f === 'warnings') return e.level === 'warn' || e.level === 'error';
  if (f === 'commands') return e.source === 'command' || e.source === 'shadow';
  return !['command', 'system', 'shadow'].includes(e.source);
}

export function EventsPage() {
  const t = useT();
  const lang = useLang();
  const live = useStore((s) => s.events);
  const now = useStore((s) => s.snap?.now ?? Date.now());
  const [older, setOlder] = useState<StoredEvent[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [debug, setDebug] = useState(false);
  const [dbg, setDbg] = useState<StoredEvent[]>([]);

  useEffect(() => {
    if (debug) void api<StoredEvent[]>('events?limit=500&level=debug').then(setDbg);
  }, [debug]);

  const merged = debug ? dbg : [...live, ...older];
  const seen = new Set<string>();
  const list = merged.filter((e) => {
    const k = e.id !== undefined ? `id${e.id}` : `${e.ts}${e.code}${e.message}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return e.level !== 'debug' || debug;
  });
  const shown = list.filter((e) => matches(e, filter));
  const oldest = list.reduce<number | undefined>((m, e) => (e.id !== undefined && (m === undefined || e.id < m) ? e.id : m), undefined);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="metric text-[38px] md:text-[44px]">{t('events.title')}</h1>
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-lg border b-line p-0.5" role="tablist" aria-label={t('events.filter')}>
            {FILTERS.map((f) => (
              <button key={f} type="button" role="tab" aria-selected={f === filter} onClick={() => setFilter(f)} className={cx('rounded-md px-3 py-1 text-[13.5px]', f === filter ? 'bg-[var(--line)] font-semibold' : 't-2')}>
                {t(`events.${f}`)}
              </button>
            ))}
          </div>
          <label className="t-2 flex items-center gap-2 text-[13.5px]">
            <input type="checkbox" checked={debug} onChange={(e) => setDebug(e.target.checked)} /> Debug
          </label>
        </div>
      </div>
      <div className="surface px-5 py-2">
        <EventList events={shown} lang={lang} now={now} />
      </div>
      {!debug && oldest !== undefined && (
        <div className="mt-4 text-center">
          <Button onClick={async () => setOlder([...older, ...(await api<StoredEvent[]>(`events?limit=200&before=${oldest}`))])}>{t('events.more')}</Button>
        </div>
      )}
    </div>
  );
}
