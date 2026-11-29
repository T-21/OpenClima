import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { cx, useMedia } from './ui';

/**
 * List on the left, details on the right. On small screens the list and the
 * details are separate pages.
 */
export function SplitView({ list, detail, showDetail }: { list: ReactNode; detail: ReactNode; showDetail: boolean }) {
  const wide = useMedia('(min-width: 1024px)');
  if (!wide) return <>{showDetail ? detail : list}</>;
  return (
    <div className="grid items-start gap-6 lg:grid-cols-[320px_minmax(0,1fr)] xl:grid-cols-[340px_minmax(0,1fr)]">
      <div className="sticky top-9">{list}</div>
      <div className="min-w-0">{detail}</div>
    </div>
  );
}

export function BackLink({ to, children }: { to: string; children: ReactNode }) {
  return (
    <Link to={to} className="t-3 mb-4 inline-flex items-center gap-1 text-[13.5px] font-bold hover:t-ink lg:hidden">
      <ChevronLeft size={17} strokeWidth={2.4} />
      {children}
    </Link>
  );
}

/** A row in a split-view list. */
export function ListItem({ to, active, title, sub, leading, trailing }: { to: string; active: boolean; title: ReactNode; sub?: ReactNode; leading?: ReactNode; trailing?: ReactNode }) {
  return (
    <Link
      to={to}
      aria-current={active ? 'page' : undefined}
      className={cx('group relative flex min-h-[56px] items-center gap-3 rounded-[13px] px-3 py-2.5 transition-colors', active ? 'bg-[var(--panel-2)]' : 'hover:bg-[var(--panel-2)]')}
    >
      {active && <span className="absolute -left-[13px] top-3 bottom-3 hidden w-[3px] rounded-full bg-[var(--color-accent)] lg:block" style={{ boxShadow: '0 0 calc(10px * var(--glow)) var(--color-accent)' }} />}
      {leading}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[14px] font-bold">{title}</span>
        {sub && <span className="t-3 block truncate text-[12.5px] font-semibold">{sub}</span>}
      </span>
      {trailing}
      <ChevronRight size={16} className="t-3 shrink-0 lg:hidden" />
    </Link>
  );
}
