export function Logo({ size = 30 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden>
      <rect width="64" height="64" rx="16" fill="var(--panel-2)" />
      <path d="M14 39c6-10 12-10 18 0s12 10 18 0" fill="none" stroke="var(--color-heat)" strokeWidth="5" strokeLinecap="round" />
      <path d="M14 25c6-10 12-10 18 0s12 10 18 0" fill="none" stroke="var(--color-room)" strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
