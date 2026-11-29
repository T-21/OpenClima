import { AlertTriangle, Bot, CalendarClock, Cpu, Droplets, Home, Send, Snowflake, Sun, Thermometer, User, Zap } from 'lucide-react';
import type { StoredEvent } from '../api';
import type { Lang } from '../i18n';
import { cx, timeAgo } from './ui';

type P = Record<string, string | number | boolean | null>;

/** Dutch texts for the most common events; other events show the English message. */
const NL: Record<string, (p: P) => string> = {
  'rtc.correction': (p) => `RTC ${p.zone}: correctie ${p.from} → ${p.to} K (kamer ${p.room} °C, setpoint ${p.setpoint} °C)`,
  'heat.target': (p) => `Zone ${p.zone}: ${p.method === 'direct' ? 'setpoint' : 'shift'} ${p.from ?? '?'} → ${p.to}`,
  'softStart.phase.startup': () => 'SoftStart: startup-fase',
  'softStart.phase.evaluating': () => 'SoftStart: evalueren',
  'softStart.phase.stable': () => 'SoftStart: stabiele fase',
  'softStart.phase.ending': () => 'SoftStart: beperking wordt losgelaten',
  'softStart.phase.done': () => 'SoftStart: klaar voor deze run',
  'softStart.phase.defrost': () => 'SoftStart: onderbroken door defrost',
  'softStart.end': () => 'SoftStart: cycle beëindigd',
  'softStart.restart': (p) => `SoftStart: compressor nog op ${p.hz} Hz (> ${p.relaxed} Hz), startup herhaald (${p.restarts})`,
  'command.sent': (p) => `Commando: ${p.command} (${p.source})${Number(p.attempt) > 1 ? `, poging ${p.attempt}` : ''}`,
  'command.retry': (p) => `Niet bevestigd: ${p.command}, opnieuw versturen`,
  'command.failed': (p) => `Commando mislukt na ${p.attempt} pogingen: ${p.command}`,
  'defrost.start': () => 'Defrost gestart',
  'defrost.end': () => 'Defrost klaar',
  'gateway.online': () => 'Gateway warmtepomp online',
  'gateway.offline': () => 'Gateway warmtepomp offline',
  'rtcAutomation.off': (p) => `Kamer ${p.zone} is ${p.dt} K te warm: verwarming gepauzeerd`,
  'rtcAutomation.on': (p) => `Kamer ${p.zone} weer op ${p.dt} K: verwarming hervat`,
  'scheduler.fired': (p) => `Planning "${p.schedule}" uitgevoerd`,
  'scheduler.blocked': (p) => `Planning "${p.schedule}" overgeslagen: ${p.reason}`,
  'solar2dhw.start': (p) => `Solar²DHW: overschot gezien, boiler naar ${p.target} °C`,
  'dhwRun.start.force': (p) => `Warmwater-run gestart (${p.owner})`,
  'dhwRun.start.sterilization': (p) => `Legionella-run gestart (${p.owner})`,
  'dhwRun.ended': () => 'Warmwater-run klaar, bedrijfsmodus wordt teruggezet',
  'dhwRun.restored': () => 'Bedrijfsmodus teruggezet na warmwater-run',
  'dhwRun.stop': (p) => `Warmwater-run gestopt (${p.owner})`,
  'claim.restore': (p) => `${p.channel} teruggezet naar ${p.value}`,
  'claim.user_deferred': (p) => `${p.channel} → ${p.value} wordt toegepast zodra ${p.owners} klaar is`,
  'shadow.would_send': (p) => `Shadow mode: zou sturen ${p.key} → ${p.value}`,
  'user.set': (p) => `${p.channel} → ${p.value}`,
  'control.mode': (p) => `Regelmodus: ${p.mode}`,
  'system.start': () => 'OpenClima gestart',
  'config.changed': (p) => `Instellingen gewijzigd (${p.by}): ${p.sections}`,
  'mqtt.connected': () => 'MQTT verbonden',
  'mqtt.connecting': () => 'MQTT verbinden…',
};

export function eventText(e: StoredEvent, lang: Lang): string {
  if (lang === 'nl') {
    const f = NL[e.code];
    if (f) {
      try {
        return f(e.params ?? {});
      } catch {
        /* fall back */
      }
    }
  }
  return e.message;
}

function kind(e: StoredEvent): { icon: typeof Bot; color: string } {
  if (e.level === 'warn' || e.level === 'error') return { icon: AlertTriangle, color: 'var(--color-alert)' };
  if (e.source === 'command') return { icon: Send, color: 'var(--color-accent)' };
  if (e.source === 'shadow') return { icon: Send, color: 'var(--color-outside)' };
  if (e.source.startsWith('scheduler')) return { icon: CalendarClock, color: 'var(--color-soft)' };
  if (e.code.startsWith('defrost')) return { icon: Snowflake, color: 'var(--color-outside)' };
  if (e.source.startsWith('heat') || e.source.startsWith('ccc')) return { icon: Thermometer, color: 'var(--color-flow)' };
  if (e.source.startsWith('rtc')) return { icon: Home, color: 'var(--color-room)' };
  if (e.source.startsWith('softStart')) return { icon: Zap, color: 'var(--color-soft)' };
  if (e.source.startsWith('solar')) return { icon: Sun, color: 'var(--color-heat)' };
  if (e.source.startsWith('dhw') || e.source === 'autoDhw') return { icon: Droplets, color: 'var(--color-dhw)' };
  if (e.source === 'dashboard' || e.source === 'homeassistant') return { icon: User, color: 'var(--ink-2)' };
  if (e.source === 'system' || e.source === 'mqtt') return { icon: Cpu, color: 'var(--ink-3)' };
  return { icon: Bot, color: 'var(--ink-3)' };
}

function dayLabel(ts: number, now: number, lang: Lang): string {
  const d = new Date(ts);
  const t0 = new Date(now);
  t0.setHours(0, 0, 0, 0);
  const diff = Math.round((t0.getTime() - new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime()) / 86_400_000);
  if (diff === 0) return lang === 'nl' ? 'Vandaag' : 'Today';
  if (diff === 1) return lang === 'nl' ? 'Gisteren' : 'Yesterday';
  const s = d.toLocaleDateString(lang === 'nl' ? 'nl-NL' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function Item({ e, lang, now, compact, showSource }: { e: StoredEvent; lang: Lang; now: number; compact?: boolean; showSource?: boolean }) {
  const k = kind(e);
  const I = k.icon;
  const warn = e.level === 'warn' || e.level === 'error';
  return (
    <li className={cx('flex items-start gap-3', compact ? 'py-2' : 'py-2.5')}>
      <span className="mt-[1px] flex h-7 w-7 shrink-0 items-center justify-center rounded-[9px] bg-[var(--panel-2)]" style={{ color: k.color }}>
        <I size={15} strokeWidth={2.2} aria-hidden />
      </span>
      <div className={cx('min-w-0 flex-1 pt-[3px] text-[13.5px] leading-snug', warn ? 'font-semibold text-[var(--color-alert)]' : 't-ink')}>{eventText(e, lang)}</div>
      {showSource && <span className="t-3 hidden shrink-0 pt-[4px] text-[12px] font-semibold sm:block">{e.source}</span>}
      <time className="t-3 num shrink-0 pt-[3px] text-[12.5px] font-semibold" dateTime={new Date(e.ts).toISOString()} title={new Date(e.ts).toLocaleString()}>
        {compact ? timeAgo(e.ts, now, lang) : new Date(e.ts).toLocaleTimeString(lang === 'nl' ? 'nl-NL' : 'en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
      </time>
    </li>
  );
}

export function EventList({ events, lang, now, compact, grouped }: { events: StoredEvent[]; lang: Lang; now: number; compact?: boolean; grouped?: boolean }) {
  if (!grouped)
    return (
      <ol className="grid">
        {events.map((e, i) => (
          <Item key={e.id ?? `${e.ts}-${i}`} e={e} lang={lang} now={now} compact={compact} />
        ))}
      </ol>
    );
  const groups: { label: string; items: StoredEvent[] }[] = [];
  for (const e of events) {
    const label = dayLabel(e.ts, now, lang);
    const g = groups[groups.length - 1];
    if (g && g.label === label) g.items.push(e);
    else groups.push({ label, items: [e] });
  }
  return (
    <div className="grid gap-5">
      {groups.map((g) => (
        <section key={g.label}>
          <h3 className="label sticky top-14 z-[1] bg-[var(--panel)] py-2 md:top-0">{g.label}</h3>
          <ol className="grid divide-y divide-[var(--line)]">
            {g.items.map((e, i) => (
              <Item key={e.id ?? `${e.ts}-${i}`} e={e} lang={lang} now={now} showSource />
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
