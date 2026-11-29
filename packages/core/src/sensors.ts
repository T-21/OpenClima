/**
 * Smoothing for noisy sensors (room temperatures in particular).
 * A one dimensional Kalman filter with a re-seed on large jumps.
 */
export class SensorFilter {
  private estimate?: number;
  private errorCov = 1;
  private lastTs?: number;

  constructor(
    private readonly strength: 'light' | 'strong',
    private readonly jumpReset = 0.7,
  ) {}

  update(ts: number, value: number): number {
    if (this.estimate === undefined || Math.abs(value - this.estimate) > this.jumpReset) {
      this.estimate = value;
      this.errorCov = 1;
      this.lastTs = ts;
      return value;
    }
    const dtMin = this.lastTs === undefined ? 1 : Math.max(0, (ts - this.lastTs) / 60_000);
    this.lastTs = ts;
    const r = this.strength === 'strong' ? 0.1 : 0.03;
    const q = (this.strength === 'strong' ? 0.002 : 0.01) * Math.min(Math.max(dtMin, 0.1), 5);
    const p = this.errorCov + q;
    const k = Math.min(p / (p + r), this.strength === 'strong' ? 0.2 : 0.45);
    this.estimate = this.estimate + k * (value - this.estimate);
    this.errorCov = (1 - k) * p;
    return Math.round(this.estimate * 100) / 100;
  }
}
