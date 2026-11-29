import { Minus, Plus, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(' ');
}

export function Section({ title, aside, children, className }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('mb-8', className)}>
      {(title || aside) && (
        <div className="mb-3 flex items-baseline justify-between gap-4">
          {title && <h2 className="text-[17px] font-semibold">{title}</h2>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-40',
        checked ? 'bg-[var(--color-water)]' : 'bg-[var(--line)]',
      )}
    >
      <span className={cx('inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform', checked ? 'translate-x-[22px]' : 'translate-x-[2px]')} />
    </button>
  );
}

export function Button({
  children,
  onClick,
  kind = 'default',
  disabled,
  type = 'button',
  className,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  kind?: 'default' | 'primary' | 'danger' | 'ghost';
  disabled?: boolean;
  type?: 'button' | 'submit';
  className?: string;
  title?: string;
}) {
  return (
    <button
      type={type}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'inline-flex min-h-9 items-center justify-center gap-2 rounded-lg px-3.5 text-[14px] font-medium transition-colors disabled:opacity-40',
        kind === 'primary' && 'bg-[var(--color-water)] text-white hover:brightness-110',
        kind === 'danger' && 'bg-[var(--color-alert)] text-white hover:brightness-110',
        kind === 'default' && 'border b-line bg-panel hover:border-[var(--ink-3)]',
        kind === 'ghost' && 't-2 hover:t-ink hover:bg-[var(--line)]/40',
        className,
      )}
    >
      {children}
    </button>
  );
}

export function NumberInput({
  value,
  onChange,
  step = 1,
  min,
  max,
  unit,
  className,
  ariaLabel,
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  className?: string;
  ariaLabel?: string;
}) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText(String(value)), [value]);
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const commit = (s: string) => {
    const v = Number(s.replace(',', '.'));
    if (Number.isFinite(v)) onChange(clamp(v));
    else setText(String(value));
  };
  return (
    <span className={cx('inline-flex items-center gap-1.5', className)}>
      <input
        aria-label={ariaLabel}
        inputMode="decimal"
        className="field num w-20 text-right"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onChange(clamp(Math.round((value + step) * 100) / 100));
          }
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(clamp(Math.round((value - step) * 100) / 100));
          }
        }}
      />
      {unit && <span className="t-3 text-[13px]">{unit}</span>}
    </span>
  );
}

/** Big stepper for setpoints. */
export function Stepper({ value, onChange, step = 0.5, min, max, unit = '°C', size = 'lg', label }: { value: number | undefined; onChange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string; size?: 'lg' | 'md'; label: string }) {
  const v = value ?? 0;
  const set = (n: number) => onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, Math.round(n * 10) / 10)));
  const btn = 'flex h-9 w-9 items-center justify-center rounded-full border b-line hover:border-[var(--ink-3)] disabled:opacity-30';
  return (
    <div className="flex items-center gap-3" role="group" aria-label={label}>
      <button type="button" className={btn} aria-label={`${label} −${step}`} onClick={() => set(v - step)} disabled={min !== undefined && v <= min}>
        <Minus size={16} />
      </button>
      <span className={cx('num min-w-[4ch] text-center font-semibold', size === 'lg' ? 'text-[30px] leading-none' : 'text-[22px] leading-none')}>
        {value === undefined ? '–' : v.toFixed(step < 1 ? 1 : 0)}
        <span className="t-3 ml-0.5 text-[14px] font-medium">{unit}</span>
      </span>
      <button type="button" className={btn} aria-label={`${label} +${step}`} onClick={() => set(v + step)} disabled={max !== undefined && v >= max}>
        <Plus size={16} />
      </button>
    </div>
  );
}

export function Select<T extends string>({ value, onChange, options, ariaLabel, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; ariaLabel?: string; className?: string }) {
  return (
    <select aria-label={ariaLabel} className={cx('field pr-8', className)} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

export function TextInput({ value, onChange, placeholder, type = 'text', className, ariaLabel, list }: { value: string; onChange: (v: string) => void; placeholder?: string; type?: string; className?: string; ariaLabel?: string; list?: string }) {
  return <input aria-label={ariaLabel} list={list} type={type} className={cx('field', className)} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

/** A labelled settings row. */
export function Row({ label, hint, children }: { label: ReactNode; hint?: ReactNode; children: ReactNode }) {
  const id = useId();
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 border-b b-line py-3 last:border-b-0">
      <div id={id} className="min-w-[12rem] flex-1">
        <div className="text-[14.5px]">{label}</div>
        {hint && <div className="t-3 text-[13px] leading-snug">{hint}</div>}
      </div>
      <div aria-labelledby={id} className="flex flex-wrap items-center gap-2">
        {children}
      </div>
    </div>
  );
}

export function Pill({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'active' | 'warn' | 'cold' | 'warm' }) {
  const tones = {
    neutral: 'bg-[var(--line)]/50 t-2',
    active: 'bg-[var(--color-water)]/15 text-[var(--color-water)]',
    warn: 'bg-[var(--color-alert)]/15 text-[var(--color-alert)]',
    cold: 'bg-[var(--color-cold)]/15 text-[var(--color-cold)]',
    warm: 'bg-[var(--color-warm)]/20 text-[#a8701c] dark:text-[var(--color-warm)]',
  };
  return <span className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12.5px] font-medium', tones[tone])}>{children}</span>;
}

export function Modal({ open, onClose, title, children, footer }: { open: boolean; onClose: () => void; title: string; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto w-[min(640px,calc(100vw-24px))] rounded-2xl border b-line bg-panel p-0 t-ink shadow-2xl backdrop:bg-black/40"
    >
      <div className="flex items-center justify-between border-b b-line px-5 py-3.5">
        <h2 className="text-[17px] font-semibold">{title}</h2>
        <button type="button" aria-label="Close" className="t-3 hover:t-ink" onClick={onClose}>
          <X size={18} />
        </button>
      </div>
      <div className="max-h-[70vh] overflow-y-auto px-5 py-4">{children}</div>
      {footer && <div className="flex justify-end gap-2 border-t b-line px-5 py-3">{footer}</div>}
    </dialog>
  );
}

/* --------------------------------------------------------------- toasts */

let toastSeq = 0;
type Toast = { id: number; text: string; tone: 'ok' | 'warn' };
const toastListeners = new Set<(t: Toast[]) => void>();
let toasts: Toast[] = [];
export function toast(text: string, tone: Toast['tone'] = 'ok'): void {
  const t = { id: ++toastSeq, text, tone };
  toasts = [...toasts, t];
  toastListeners.forEach((l) => l(toasts));
  setTimeout(() => {
    toasts = toasts.filter((x) => x.id !== t.id);
    toastListeners.forEach((l) => l(toasts));
  }, tone === 'warn' ? 6000 : 3000);
}
export function Toasts() {
  const [list, setList] = useState<Toast[]>([]);
  useEffect(() => {
    toastListeners.add(setList);
    return () => {
      toastListeners.delete(setList);
    };
  }, []);
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2 md:bottom-6" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={cx('pointer-events-auto rounded-lg px-4 py-2.5 text-[14px] shadow-lg', t.tone === 'warn' ? 'bg-[var(--color-alert)] text-white' : 'bg-[var(--ink)] text-[var(--bg)]')}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function fmt(v: number | undefined | null, digits = 1, unit = ''): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '–';
  return `${v.toFixed(digits)}${unit}`;
}

export function timeAgo(ts: number, now = Date.now(), lang: 'nl' | 'en' = 'en'): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  const nl = lang === 'nl';
  if (s < 60) return nl ? `${s} s geleden` : `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return nl ? `${m} min geleden` : `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return nl ? `${h} uur geleden` : `${h} h ago`;
  return new Date(ts).toLocaleDateString(nl ? 'nl-NL' : 'en-GB');
}
