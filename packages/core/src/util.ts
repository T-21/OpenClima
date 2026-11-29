export function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

export function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

export function isNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/**
 * Piecewise linear interpolation over curve points.
 * Points may be given in any order; outside the range the end values hold.
 */
export function interpolateCurve(points: { outside: number; water: number }[], outside: number): number | undefined {
  if (points.length === 0) return undefined;
  const pts = [...points].sort((a, b) => a.outside - b.outside);
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  if (outside <= first.outside) return first.water;
  if (outside >= last.outside) return last.water;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    if (outside >= a.outside && outside <= b.outside) {
      if (b.outside === a.outside) return a.water;
      const f = (outside - a.outside) / (b.outside - a.outside);
      return a.water + f * (b.water - a.water);
    }
  }
  return last.water;
}

/** Checks that water temperature does not rise with outside temperature. */
export function curveIsValid(points: { outside: number; water: number }[]): boolean {
  const pts = [...points].sort((a, b) => a.outside - b.outside);
  for (let i = 0; i < pts.length - 1; i++) {
    if (pts[i]!.outside === pts[i + 1]!.outside) return false;
    if (pts[i + 1]!.water > pts[i]!.water) return false;
  }
  return pts.length >= 2;
}

/** Dew point (°C) with the Magnus formula. */
export function dewPoint(tempC: number, rhPercent: number): number {
  const a = 17.62;
  const b = 243.12;
  const rh = clamp(rhPercent, 1, 100) / 100;
  const g = Math.log(rh) + (a * tempC) / (b + tempC);
  return (b * g) / (a - g);
}

/**
 * Ceil with hysteresis: keeps the previous result while the value stays
 * within `h` of the previous step boundaries. Prevents a value hovering
 * around a whole degree from flipping the result every few seconds.
 */
export function stickyCeil(value: number, prev: number | undefined, h = 0.3): number {
  const c = Math.ceil(value);
  if (prev === undefined) return c;
  if (value > prev - 1 - h && value <= prev + h) return prev;
  return c;
}

export function minutes(n: number): number {
  return n * 60_000;
}
export function seconds(n: number): number {
  return n * 1000;
}

/** Local calendar parts for a timestamp in an IANA zone. */
export function localParts(ts: number, timeZone: string): { date: string; hhmm: string; weekday: number; hour: number; minute: number } {
  let tz = timeZone;
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: tz });
  } catch {
    tz = 'UTC';
  }
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    weekday: 'short',
    hourCycle: 'h23',
  }).formatToParts(new Date(ts));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  const wd = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'));
  const hour = Number(get('hour'));
  const minute = Number(get('minute'));
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    hhmm: `${get('hour')}:${get('minute')}`,
    weekday: wd,
    hour,
    minute,
  };
}
