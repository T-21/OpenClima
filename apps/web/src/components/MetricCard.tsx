import { ArrowDown, ArrowUp, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Chart, type EOption } from './Chart';
import { cx } from './ui';

/**
 * Card with one big coloured value, a label, a grey side value, an icon
 * and an area chart below.
 */
export function MetricCard({
  value,
  unit,
  label,
  color,
  arrow,
  icon: Icon,
  aside,
  chart,
  chartHeight = 190,
  children,
  className,
}: {
  value: string;
  unit?: string;
  label: ReactNode;
  color: string;
  arrow?: 'up' | 'down';
  icon?: LucideIcon;
  aside?: ReactNode;
  chart?: EOption;
  chartHeight?: number;
  children?: ReactNode;
  className?: string;
}) {
  const A = arrow === 'up' ? ArrowUp : arrow === 'down' ? ArrowDown : null;
  return (
    <section className={cx('surface flex flex-col px-5 pb-4 pt-5', className)}>
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-1.5" style={{ color }}>
            {A && <A size={28} strokeWidth={2.6} className="self-center" aria-hidden />}
            <span className="metric text-[46px]">{value}</span>
            {unit && <span className="text-[22px] font-semibold">{unit}</span>}
          </div>
          <div className="mt-1.5 text-[17px] font-medium">{label}</div>
        </div>
        {aside !== undefined && <div className="t-3 num pt-2 text-right text-[16px] font-medium">{aside}</div>}
        {Icon && <Icon size={30} strokeWidth={1.6} className="t-ink mt-1.5 shrink-0" aria-hidden />}
      </div>
      {chart && (
        <div className="-mr-1 mt-3">
          <Chart option={chart} height={chartHeight} />
        </div>
      )}
      {children}
    </section>
  );
}
