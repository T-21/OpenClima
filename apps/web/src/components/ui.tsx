import { Minus, Plus, X, type LucideIcon } from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useLang } from '../i18n';

export function cx(...c: (string | false | null | undefined)[]): string {
  return c.filter(Boolean).join(' ');
}

/* ------------------------------------------------------------- layout */

export function PageHeader({ title, sub, actions, children }: { title: ReactNode; sub?: ReactNode; actions?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6 md:mb-8">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="text-[30px] font-extrabold leading-tight tracking-[-0.03em] md:text-[36px]">{title}</h1>
          {sub && <div className="t-3 mt-1 text-[14.5px]">{sub}</div>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
      </div>
      {children}
    </header>
  );
}

export function Card({ title, aside, icon: I, children, className, bodyClass, style }: { title?: ReactNode; aside?: ReactNode; icon?: LucideIcon; children: ReactNode; className?: string; bodyClass?: string; style?: CSSProperties }) {
  return (
    <section className={cx('card flex flex-col', className)} style={style}>
      {(title || aside) && (
        <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-x-3 gap-y-1 px-5 pt-4">
          {title && (
            <h2 className="flex shrink-0 items-center gap-2 whitespace-nowrap text-[15px] font-bold tracking-[-0.01em]">
              {I && <I size={17} strokeWidth={2.2} className="t-3" aria-hidden />}
              {title}
            </h2>
          )}
          {aside && <div className="t-3 flex min-w-0 items-center justify-end gap-2 overflow-hidden text-[13px] [&>*]:truncate">{aside}</div>}
        </div>
      )}
      <div className={cx('flex-1 px-5 pb-5', title || aside ? 'pt-3' : 'pt-5', bodyClass)}>{children}</div>
    </section>
  );
}

/** Heading for a group of cards or rows. */
export function GroupTitle({ children, aside }: { children: ReactNode; aside?: ReactNode }) {
  return (
    <div className="mb-3 mt-1 flex items-baseline justify-between gap-3 px-1">
      <h2 className="text-[17px] font-bold tracking-[-0.015em]">{children}</h2>
      {aside}
    </div>
  );
}

/* ------------------------------------------------------------ values */

/** A big neon value with its unit, label below. */
export function Stat({ value, unit, label, color, size = 'lg', sub, arrow }: { value: ReactNode; unit?: string; label?: ReactNode; color?: string; size?: 'xl' | 'lg' | 'md' | 'sm'; sub?: ReactNode; arrow?: 'up' | 'down' }) {
  const sizes = { xl: 'text-[52px]', lg: 'text-[40px]', md: 'text-[28px]', sm: 'text-[21px]' };
  const unitSizes = { xl: 'text-[20px]', lg: 'text-[17px]', md: 'text-[14px]', sm: 'text-[12.5px]' };
  return (
    <div className="min-w-0">
      <div className={cx('metric flex items-baseline gap-1 whitespace-nowrap', sizes[size], color && 'glow')} style={color ? { color } : undefined}>
        {arrow && <span className={cx('font-bold', size === 'xl' || size === 'lg' ? 'mr-0.5 text-[0.6em]' : 'text-[0.7em]')}>{arrow === 'up' ? '↑' : '↓'}</span>}
        <span>{value}</span>
        {unit && <span className={cx('font-bold tracking-normal', unitSizes[size])}>{unit}</span>}
      </div>
      {label && <div className={cx('mt-1.5 font-semibold', size === 'sm' ? 't-3 text-[12.5px]' : 't-2 text-[13.5px]')}>{label}</div>}
      {sub && <div className="t-3 mt-0.5 text-[12.5px]">{sub}</div>}
    </div>
  );
}

export function Dot({ color, pulse }: { color: string; pulse?: boolean }) {
  return <span aria-hidden className={cx('inline-block h-2 w-2 shrink-0 rounded-full', pulse && 'pulse')} style={{ background: color, boxShadow: `0 0 calc(8px * var(--glow)) ${color}` }} />;
}

export function Pill({ children, tone = 'neutral', className }: { children: ReactNode; tone?: 'neutral' | 'active' | 'warn' | 'alert' | 'muted'; className?: string }) {
  const tones = {
    neutral: 'bg-[var(--panel-3)] t-2',
    muted: 'bg-[var(--panel-2)] t-3',
    active: 'bg-[color-mix(in_srgb,var(--color-accent)_14%,transparent)] text-[var(--color-accent)]',
    warn: 'bg-[color-mix(in_srgb,var(--color-warn)_16%,transparent)] text-[var(--color-warn)]',
    alert: 'bg-[color-mix(in_srgb,var(--color-alert)_16%,transparent)] text-[var(--color-alert)]',
  };
  return <span className={cx('inline-flex h-6 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 text-[12px] font-semibold', tones[tone], className)}>{children}</span>;
}

/* ------------------------------------------------------------- inputs */

export function Toggle({ checked, onChange, label, disabled, size = 'md' }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean; size?: 'md' | 'sm' }) {
  const sm = size === 'sm';
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        onChange(!checked);
      }}
      className={cx('relative inline-flex shrink-0 items-center rounded-full transition-colors disabled:opacity-40', sm ? 'h-[22px] w-[38px]' : 'h-[26px] w-[46px]', checked ? 'bg-[var(--color-accent)]' : 'bg-[var(--panel-3)]')}
      style={checked ? { boxShadow: '0 0 calc(14px * var(--glow)) color-mix(in srgb, var(--color-accent) 45%, transparent)' } : undefined}
    >
      <span
        className={cx('inline-block rounded-full shadow-sm transition-transform', sm ? 'h-[18px] w-[18px]' : 'h-[22px] w-[22px]', checked ? 'bg-[var(--on-accent)]' : 'bg-[var(--ink-2)]')}
        style={{ transform: `translateX(${checked ? (sm ? 18 : 22) : 2}px)` }}
      />
    </button>
  );
}

type ButtonKind = 'default' | 'primary' | 'danger' | 'ghost';
export function Button({
  children,
  onClick,
  kind = 'default',
  size = 'md',
  disabled,
  type = 'button',
  className,
  title,
  icon: I,
}: {
  children?: ReactNode;
  onClick?: () => void;
  kind?: ButtonKind;
  size?: 'md' | 'sm';
  disabled?: boolean;
  type?: 'button' | 'submit';
  className?: string;
  title?: string;
  icon?: LucideIcon;
}) {
  return (
    <button
      type={type}
      title={title}
      aria-label={!children ? title : undefined}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-[11px] font-bold transition-[background,filter,color] disabled:pointer-events-none disabled:opacity-40',
        size === 'md' ? 'h-[38px] text-[14px]' : 'h-8 text-[13px]',
        children ? (size === 'md' ? 'px-4' : 'px-3') : size === 'md' ? 'w-[38px]' : 'w-8',
        kind === 'primary' && 'bg-[var(--color-accent)] text-[var(--on-accent)] hover:brightness-110',
        kind === 'danger' && 'bg-[color-mix(in_srgb,var(--color-alert)_16%,transparent)] text-[var(--color-alert)] hover:bg-[color-mix(in_srgb,var(--color-alert)_24%,transparent)]',
        kind === 'default' && 'bg-[var(--panel-3)] t-ink hover:bg-[var(--line-2)]',
        kind === 'ghost' && 't-2 hover:bg-[var(--panel-2)] hover:t-ink',
        className,
      )}
    >
      {I && <I size={size === 'md' ? 16 : 15} strokeWidth={2.2} aria-hidden />}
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
  width = 'w-[112px]',
}: {
  value: number;
  onChange: (v: number) => void;
  step?: number;
  min?: number;
  max?: number;
  unit?: string;
  className?: string;
  ariaLabel?: string;
  width?: string;
}) {
  const lang = useLang();
  const show = (v: number) => v.toLocaleString(lang === 'nl' ? 'nl-NL' : 'en-GB', { maximumFractionDigits: 3, useGrouping: false });
  const [text, setText] = useState(show(value));
  useEffect(() => {
    setText(show(value));
  }, [value, lang]);
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const commit = (s: string) => {
    const v = Number(s.replace(',', '.'));
    if (s.trim() !== '' && Number.isFinite(v)) onChange(clamp(v));
    else setText(show(value));
  };
  return (
    <label className={cx('field inline-flex items-center gap-1.5', width, className)}>
      <input
        aria-label={ariaLabel}
        inputMode="decimal"
        className="num w-full text-right font-semibold"
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit((e.target as HTMLInputElement).value);
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            onChange(clamp(Math.round((value + (e.key === 'ArrowUp' ? step : -step)) * 100) / 100));
          }
        }}
      />
      {unit && <span className="t-3 shrink-0 text-[12.5px] font-semibold">{unit}</span>}
    </label>
  );
}

/** Setpoint stepper: minus, the value, plus. */
export function Stepper({ value, onChange, step = 0.5, min, max, unit = '°', label, color, size = 'lg' }: { value: number | undefined; onChange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string; label: string; color?: string; size?: 'lg' | 'md' }) {
  const lang = useLang();
  const v = value ?? 0;
  const set = (n: number) => onChange(Math.min(max ?? Infinity, Math.max(min ?? -Infinity, Math.round(n * 10) / 10)));
  const btn = cx('flex shrink-0 items-center justify-center rounded-full bg-[var(--panel-3)] t-ink transition-colors hover:bg-[var(--line-2)] disabled:opacity-30', size === 'lg' ? 'h-11 w-11' : 'h-9 w-9');
  return (
    <div className="flex items-center gap-3" role="group" aria-label={label}>
      <button type="button" className={btn} aria-label={`${label} -${step}`} onClick={() => set(v - step)} disabled={min !== undefined && v <= min}>
        <Minus size={18} strokeWidth={2.4} />
      </button>
      <span className={cx('metric min-w-[3.6ch] text-center', size === 'lg' ? 'text-[34px]' : 'text-[26px]', color && 'glow')} style={color ? { color } : undefined}>
        {value === undefined ? '–' : fmtL(v, step < 1 ? 1 : 0, lang)}
        <span className="ml-0.5 text-[0.5em] font-bold">{unit}</span>
      </span>
      <button type="button" className={btn} aria-label={`${label} +${step}`} onClick={() => set(v + step)} disabled={max !== undefined && v >= max}>
        <Plus size={18} strokeWidth={2.4} />
      </button>
    </div>
  );
}

export function Select<T extends string>({ value, onChange, options, ariaLabel, className }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; ariaLabel?: string; className?: string }) {
  return (
    <select aria-label={ariaLabel} className={cx('field font-semibold', className)} value={value} onChange={(e) => onChange(e.target.value as T)}>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Segmented control for a few mutually exclusive options. */
export function Segmented<T extends string>({ value, onChange, options, ariaLabel, size = 'md', className, stretch }: { value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode }[]; ariaLabel?: string; size?: 'md' | 'sm'; className?: string; stretch?: boolean }) {
  return (
    <div role="radiogroup" aria-label={ariaLabel} className={cx('inline-flex rounded-[12px] bg-[var(--panel-2)] p-[3px]', stretch && 'flex w-full', className)}>
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onChange(o.value)}
            className={cx(
              'whitespace-nowrap rounded-[9px] font-bold transition-colors',
              size === 'md' ? 'h-8 px-3.5 text-[13.5px]' : 'h-7 px-2.5 text-[12.5px]',
              stretch && 'flex-1',
              on ? 'bg-[var(--panel-3)] t-ink shadow-[0_1px_0_rgba(255,255,255,0.04)_inset]' : 't-3 hover:t-ink',
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

export function TextInput({ value, onChange, placeholder, type = 'text', className, ariaLabel, list, id }: { value: string; onChange: (v: string) => void; placeholder?: string; type?: string; className?: string; ariaLabel?: string; list?: string; id?: string }) {
  return <input id={id} aria-label={ariaLabel} list={list} type={type} className={cx('field', className)} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

/** A labelled settings row: text on the left, control on the right. */
export function Row({ label, hint, children, stack }: { label: ReactNode; hint?: ReactNode; children: ReactNode; stack?: boolean }) {
  const id = useId();
  return (
    <div className={cx('flex gap-x-6 gap-y-2.5 border-b b-line py-3.5 last:border-b-0', stack ? 'flex-col' : 'flex-col sm:flex-row sm:items-center sm:justify-between')}>
      <div id={id} className="min-w-0 sm:flex-1">
        <div className="text-[14px] font-semibold">{label}</div>
        {hint && <div className="t-3 mt-0.5 text-[12.5px] leading-snug">{hint}</div>}
      </div>
      <div aria-labelledby={id} className="flex shrink-0 flex-wrap items-center gap-2">
        {children}
      </div>
    </div>
  );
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
    <dialog ref={ref} onClose={onClose} className="m-auto w-[min(600px,calc(100vw-20px))] rounded-[22px] border b-line bg-[var(--panel)] p-0 t-ink shadow-2xl backdrop:bg-black/75 backdrop:backdrop-blur-sm">
      <div className="flex items-center justify-between px-6 pb-2 pt-5">
        <h2 className="text-[19px] font-extrabold tracking-[-0.02em]">{title}</h2>
        <Button kind="ghost" size="sm" icon={X} title="Close" onClick={onClose} />
      </div>
      <div className="max-h-[70vh] overflow-y-auto px-6 py-3">{children}</div>
      {footer && <div className="flex justify-end gap-2 px-6 pb-5 pt-3">{footer}</div>}
    </dialog>
  );
}

export function Empty({ icon: I, title, children, action }: { icon: LucideIcon; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="card flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--panel-2)]">
        <I size={22} className="t-2" />
      </div>
      <div className="text-[16px] font-bold">{title}</div>
      {children && <p className="t-3 mt-1 max-w-[46ch] text-[14px]">{children}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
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
  setTimeout(
    () => {
      toasts = toasts.filter((x) => x.id !== t.id);
      toastListeners.forEach((l) => l(toasts));
    },
    tone === 'warn' ? 6000 : 2600,
  );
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
    <div className="pointer-events-none fixed inset-x-0 bottom-[92px] z-[60] flex flex-col items-center gap-2 md:bottom-6" aria-live="polite">
      {list.map((t) => (
        <div key={t.id} className={cx('pointer-events-auto flex items-center gap-2.5 rounded-full border px-4 py-2.5 text-[13.5px] font-semibold shadow-2xl', t.tone === 'warn' ? 'border-transparent bg-[var(--color-alert)] text-black' : 'b-line bg-[var(--panel-3)] t-ink')}>
          {t.tone === 'ok' && <Dot color="var(--color-gain)" />}
          {t.text}
        </div>
      ))}
    </div>
  );
}

/* ----------------------------------------------------------- formatting */

export function fmt(v: number | undefined | null, digits = 1, unit = ''): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '–';
  return `${v.toFixed(digits)}${unit}`;
}

/** Number in the user's language (decimal comma in Dutch). */
export function fmtL(v: number | undefined | null, digits: number, lang: 'nl' | 'en'): string {
  if (v === undefined || v === null || !Number.isFinite(v)) return '–';
  return v.toLocaleString(lang === 'nl' ? 'nl-NL' : 'en-GB', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function timeAgo(ts: number, now = Date.now(), lang: 'nl' | 'en' = 'en'): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  const nl = lang === 'nl';
  if (s < 60) return nl ? 'zojuist' : 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return nl ? `${m} min` : `${m} min`;
  const h = Math.round(m / 60);
  if (h < 48) return nl ? `${h} uur` : `${h} h`;
  return new Date(ts).toLocaleDateString(nl ? 'nl-NL' : 'en-GB', { day: 'numeric', month: 'short' });
}

export function useMedia(q: string): boolean {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mm = window.matchMedia(q);
    const f = () => setM(mm.matches);
    mm.addEventListener('change', f);
    return () => mm.removeEventListener('change', f);
  }, [q]);
  return m;
}
