/** Helpers for energy and comfort statistics. */

/** Heating degree days for one day from the average outside temperature. */
export function degreeDays(avgOutside: number, base = 18): number {
  return Math.max(0, base - avgOutside);
}

/**
 * Integrates a power signal (kW) into energy (kWh) with the trapezoid rule.
 * Gaps longer than maxGapMs are not integrated.
 */
export class EnergyIntegrator {
  private lastTs?: number;
  private lastKw?: number;
  constructor(private readonly maxGapMs = 10 * 60_000) {}

  /** Returns the energy (kWh) since the previous sample. */
  add(ts: number, kw: number): number {
    let kwh = 0;
    if (this.lastTs !== undefined && this.lastKw !== undefined) {
      const dt = ts - this.lastTs;
      if (dt > 0 && dt <= this.maxGapMs) kwh = ((this.lastKw + kw) / 2) * (dt / 3_600_000);
    }
    this.lastTs = ts;
    this.lastKw = kw;
    return kwh;
  }
}

export function cop(producedW: number | undefined, consumedW: number | undefined): number | undefined {
  if (producedW === undefined || consumedW === undefined || consumedW <= 50) return undefined;
  return Math.round((producedW / consumedW) * 100) / 100;
}
