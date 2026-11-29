import { degreeDays, EnergyIntegrator, localParts, type Config, type EngineStatus, type HeatPumpState, type Inputs } from '@openclima/core';
import { emptyDay, type DailyStats, type Store } from './store.js';

const W2KW = (w?: number) => (typeof w === 'number' && Number.isFinite(w) ? Math.max(0, w) / 1000 : 0);

/**
 * Builds daily statistics from the live data: energy per circuit, grid
 * import/export, compressor starts and hours, degree days and the average
 * RTC correction. Persisted every minute.
 */
export class StatsRecorder {
  private day: DailyStats;
  private integ = {
    heatC: new EnergyIntegrator(),
    heatP: new EnergyIntegrator(),
    dhwC: new EnergyIntegrator(),
    dhwP: new EnergyIntegrator(),
    coolC: new EnergyIntegrator(),
    coolP: new EnergyIntegrator(),
    imp: new EnergyIntegrator(),
    exp: new EnergyIntegrator(),
  };
  private lastTs?: number;
  private lastCompressorOn?: boolean;
  private lastDefrost?: boolean;

  constructor(
    private readonly store: Store,
    private tz: () => string,
    private base: () => number,
  ) {
    const today = localParts(Date.now(), tz()).date;
    this.day = store.getDay(today) ?? emptyDay(today);
  }

  get today(): DailyStats {
    return this.day;
  }

  gridToday(): Inputs['gridToday'] {
    return { importKwh: this.day.gridImportKwh, exportKwh: this.day.gridExportKwh };
  }

  /** Call on every engine tick. */
  update(now: number, hp: HeatPumpState, inputs: Inputs, status: EngineStatus): void {
    const date = localParts(now, this.tz()).date;
    if (date !== this.day.date) {
      this.finalize();
      this.store.setDay(this.day);
      this.day = this.store.getDay(date) ?? emptyDay(date);
    }
    const d = this.day;
    if (hp.online) {
      const p = hp.power_;
      d.heatConsumptionKwh += this.integ.heatC.add(now, W2KW(p.heatConsumption));
      d.heatProductionKwh += this.integ.heatP.add(now, W2KW(p.heatProduction));
      d.dhwConsumptionKwh += this.integ.dhwC.add(now, W2KW(p.dhwConsumption));
      d.dhwProductionKwh += this.integ.dhwP.add(now, W2KW(p.dhwProduction));
      d.coolConsumptionKwh += this.integ.coolC.add(now, W2KW(p.coolConsumption));
      d.coolProductionKwh += this.integ.coolP.add(now, W2KW(p.coolProduction));
      const on = (hp.compressorHz ?? 0) > 0;
      if (this.lastTs !== undefined && this.lastCompressorOn && now - this.lastTs < 10 * 60_000) d.compressorHours += (now - this.lastTs) / 3_600_000;
      if (this.lastCompressorOn === false && on) d.compressorStarts += 1;
      this.lastCompressorOn = on;
      if (this.lastDefrost === false && hp.defrosting) d.defrosts += 1;
      this.lastDefrost = hp.defrosting;
    }
    const g = inputs.gridPowerKw;
    if (!g.stale && typeof g.value === 'number') {
      d.gridImportKwh += this.integ.imp.add(now, Math.max(0, g.value));
      d.gridExportKwh += this.integ.exp.add(now, Math.max(0, -g.value));
    }
    // Averages are sampled once a minute.
    if (this.lastTs === undefined || Math.floor(now / 60_000) !== Math.floor(this.lastTs / 60_000)) {
      if (typeof inputs.outsideTemp.value === 'number') {
        d.outsideSum += inputs.outsideTemp.value;
        d.outsideN += 1;
      }
      const z1 = status.functions['rtc.z1'];
      if (z1?.enabled) {
        d.rtcSumZ1 += status.zones.z1.rtc;
        d.rtcNZ1 += 1;
      }
      const z2 = status.functions['rtc.z2'];
      if (z2?.enabled) {
        d.rtcSumZ2 += status.zones.z2.rtc;
        d.rtcNZ2 += 1;
      }
    }
    this.lastTs = now;
    this.finalize();
  }

  private finalize(): void {
    const d = this.day;
    d.outsideAvg = d.outsideN ? Math.round((d.outsideSum / d.outsideN) * 10) / 10 : null;
    d.degreeDays = d.outsideAvg !== null ? Math.round(degreeDays(d.outsideAvg, this.base()) * 10) / 10 : null;
    d.rtcAvgZ1 = d.rtcNZ1 ? Math.round((d.rtcSumZ1 / d.rtcNZ1) * 10) / 10 : null;
    d.rtcAvgZ2 = d.rtcNZ2 ? Math.round((d.rtcSumZ2 / d.rtcNZ2) * 10) / 10 : null;
  }

  persist(): void {
    this.store.setDay(this.day);
  }

  setTimezone(tz: () => string, base: () => number): void {
    this.tz = tz;
    this.base = base;
  }
}

export function copOf(produced: number, consumed: number): number | null {
  return consumed > 0.05 ? Math.round((produced / consumed) * 100) / 100 : null;
}

export function summarizeDay(d: DailyStats, _cfg?: Config) {
  const consumed = d.heatConsumptionKwh + d.dhwConsumptionKwh + d.coolConsumptionKwh;
  const produced = d.heatProductionKwh + d.dhwProductionKwh + d.coolProductionKwh;
  const r = (n: number) => Math.round(n * 100) / 100;
  return {
    date: d.date,
    consumptionKwh: r(consumed),
    productionKwh: r(produced),
    heatConsumptionKwh: r(d.heatConsumptionKwh),
    heatProductionKwh: r(d.heatProductionKwh),
    dhwConsumptionKwh: r(d.dhwConsumptionKwh),
    dhwProductionKwh: r(d.dhwProductionKwh),
    coolConsumptionKwh: r(d.coolConsumptionKwh),
    coolProductionKwh: r(d.coolProductionKwh),
    cop: copOf(produced, consumed),
    copHeat: copOf(d.heatProductionKwh, d.heatConsumptionKwh),
    copDhw: copOf(d.dhwProductionKwh, d.dhwConsumptionKwh),
    gridImportKwh: r(d.gridImportKwh),
    gridExportKwh: r(d.gridExportKwh),
    outsideAvg: d.outsideAvg,
    degreeDays: d.degreeDays,
    kwhPerDegreeDay: d.degreeDays && d.degreeDays > 0.5 ? r(d.heatConsumptionKwh / d.degreeDays) : null,
    compressorStarts: d.compressorStarts,
    compressorHours: r(d.compressorHours),
    avgRunMinutes: d.compressorStarts > 0 ? Math.round((d.compressorHours * 60) / d.compressorStarts) : null,
    defrosts: d.defrosts,
    rtcAvgZ1: d.rtcAvgZ1,
    rtcAvgZ2: d.rtcAvgZ2,
  };
}
export type DaySummary = ReturnType<typeof summarizeDay>;
