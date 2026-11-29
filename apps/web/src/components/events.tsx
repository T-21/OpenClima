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

function icon(e: StoredEvent) {
  if (e.level === 'warn' || e.level === 'error') return AlertTriangle;
  if (e.source === 'command') return Send;
  if (e.source.startsWith('scheduler')) return CalendarClock;
  if (e.source.startsWith('heat') || e.source.startsWith('ccc')) return Thermometer;
  if (e.source.startsWith('rtc')) return Home;
  if (e.source === 'softStart') return Zap;
  if (e.source.startsWith('solar')) return Sun;
  if (e.source.startsWith('dhw') || e.source === 'autoDhw') return Droplets;
  if (e.code.startsWith('defrost')) return Snowflake;
  if (e.source === 'dashboard' || e.source === 'homeassistant') return User;
  if (e.source === 'system') return Cpu;
  return Bot;
}

export function EventList({ events, lang, now, compact }: { events: StoredEvent[]; lang: Lang; now: number; compact?: boolean }) {
  return (
    <ol className="divide-y divide-[var(--line)]">
      {events.map((e, i) => {
        const I = icon(e);
        const warn = e.level === 'warn' || e.level === 'error';
        return (
          <li key={e.id ?? `${e.ts}-${i}`} className={cx('flex gap-3', compact ? 'py-2' : 'py-2.5')}>
            <I size={16} className={cx('mt-0.5 shrink-0', warn ? 'text-[var(--color-alert)]' : 't-3')} aria-hidden />
            <div className="min-w-0 flex-1">
              <div className={cx('text-[14px] leading-snug', warn && 'text-[var(--color-alert)]')}>{eventText(e, lang)}</div>
            </div>
            <time className="t-3 num shrink-0 text-[13px]" dateTime={new Date(e.ts).toISOString()} title={new Date(e.ts).toLocaleString()}>
              {compact ? timeAgo(e.ts, now, lang) : new Date(e.ts).toLocaleString(lang === 'nl' ? 'nl-NL' : 'en-GB', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </time>
          </li>
        );
      })}
    </ol>
  );
}
