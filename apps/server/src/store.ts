import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { EngineEvent } from '@openclima/core';

export interface DailyStats {
  date: string;
  heatConsumptionKwh: number;
  heatProductionKwh: number;
  dhwConsumptionKwh: number;
  dhwProductionKwh: number;
  coolConsumptionKwh: number;
  coolProductionKwh: number;
  gridImportKwh: number;
  gridExportKwh: number;
  outsideAvg: number | null;
  degreeDays: number | null;
  compressorStarts: number;
  compressorHours: number;
  defrosts: number;
  rtcAvgZ1: number | null;
  rtcAvgZ2: number | null;
  /** Internal accumulators. */
  outsideSum: number;
  outsideN: number;
  rtcSumZ1: number;
  rtcNZ1: number;
  rtcSumZ2: number;
  rtcNZ2: number;
  counterStart: number | null;
}

export function emptyDay(date: string): DailyStats {
  return {
    date,
    heatConsumptionKwh: 0,
    heatProductionKwh: 0,
    dhwConsumptionKwh: 0,
    dhwProductionKwh: 0,
    coolConsumptionKwh: 0,
    coolProductionKwh: 0,
    gridImportKwh: 0,
    gridExportKwh: 0,
    outsideAvg: null,
    degreeDays: null,
    compressorStarts: 0,
    compressorHours: 0,
    defrosts: 0,
    rtcAvgZ1: null,
    rtcAvgZ2: null,
    outsideSum: 0,
    outsideN: 0,
    rtcSumZ1: 0,
    rtcNZ1: 0,
    rtcSumZ2: 0,
    rtcNZ2: 0,
    counterStart: null,
  };
}

/**
 * SQLite storage: settings, engine memory, events, samples for charts and
 * daily statistics. Writes go straight to disk (WAL), so nothing is lost on
 * a restart.
 */
export class Store {
  readonly db: DatabaseSync;

  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;');
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    const row = this.db.prepare(`SELECT value FROM meta WHERE key = 'schema'`).get() as { value: string } | undefined;
    const version = row ? Number(row.value) : 0;
    const migrations: string[] = [
      `CREATE TABLE kv (key TEXT PRIMARY KEY, value TEXT NOT NULL, updated INTEGER NOT NULL);
       CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, level TEXT NOT NULL, source TEXT NOT NULL, code TEXT NOT NULL, message TEXT NOT NULL, params TEXT);
       CREATE INDEX events_ts ON events(ts);
       CREATE TABLE samples (ts INTEGER NOT NULL, key TEXT NOT NULL, value REAL NOT NULL);
       CREATE INDEX samples_key_ts ON samples(key, ts);
       CREATE TABLE daily (date TEXT PRIMARY KEY, data TEXT NOT NULL);`,
    ];
    for (let v = version; v < migrations.length; v++) {
      this.db.exec('BEGIN');
      this.db.exec(migrations[v]!);
      this.db.prepare(`INSERT OR REPLACE INTO meta (key, value) VALUES ('schema', ?)`).run(String(v + 1));
      this.db.exec('COMMIT');
    }
  }

  getJson<T>(key: string): T | undefined {
    const row = this.db.prepare('SELECT value FROM kv WHERE key = ?').get(key) as { value: string } | undefined;
    return row ? (JSON.parse(row.value) as T) : undefined;
  }

  setJson(key: string, value: unknown): void {
    this.db.prepare('INSERT OR REPLACE INTO kv (key, value, updated) VALUES (?, ?, ?)').run(key, JSON.stringify(value), Date.now());
  }

  addEvent(e: EngineEvent): number {
    const r = this.db
      .prepare('INSERT INTO events (ts, level, source, code, message, params) VALUES (?, ?, ?, ?, ?, ?)')
      .run(e.ts, e.level, e.source, e.code, e.message, e.params ? JSON.stringify(e.params) : null);
    return Number(r.lastInsertRowid);
  }

  events(opts: { limit?: number; before?: number; minLevel?: string; source?: string } = {}): (EngineEvent & { id: number })[] {
    const levels = ['debug', 'info', 'warn', 'error'];
    const min = Math.max(0, levels.indexOf(opts.minLevel ?? 'info'));
    const allowed = levels.slice(min);
    const where: string[] = [`level IN (${allowed.map(() => '?').join(',')})`];
    const args: (string | number)[] = [...allowed];
    if (opts.before) {
      where.push('id < ?');
      args.push(opts.before);
    }
    if (opts.source) {
      where.push('source LIKE ?');
      args.push(`${opts.source}%`);
    }
    args.push(Math.min(opts.limit ?? 200, 1000));
    const rows = this.db.prepare(`SELECT * FROM events WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ?`).all(...args) as Record<string, unknown>[];
    return rows.map((r) => ({
      id: Number(r.id),
      ts: Number(r.ts),
      level: r.level as EngineEvent['level'],
      source: String(r.source),
      code: String(r.code),
      message: String(r.message),
      ...(r.params ? { params: JSON.parse(String(r.params)) } : {}),
    }));
  }

  addSamples(ts: number, values: Record<string, number | undefined>): void {
    const stmt = this.db.prepare('INSERT INTO samples (ts, key, value) VALUES (?, ?, ?)');
    this.db.exec('BEGIN');
    try {
      for (const [k, v] of Object.entries(values)) if (typeof v === 'number' && Number.isFinite(v)) stmt.run(ts, k, v);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  /** Samples per key, optionally averaged into buckets. */
  samples(keys: string[], from: number, to: number, bucketMs = 0): Record<string, [number, number][]> {
    const out: Record<string, [number, number][]> = {};
    for (const k of keys) {
      const rows = bucketMs > 0
        ? (this.db
            .prepare('SELECT (ts / ?) * ? AS t, AVG(value) AS v FROM samples WHERE key = ? AND ts BETWEEN ? AND ? GROUP BY ts / ? ORDER BY t')
            .all(bucketMs, bucketMs, k, from, to, bucketMs) as { t: number; v: number }[])
        : (this.db.prepare('SELECT ts AS t, value AS v FROM samples WHERE key = ? AND ts BETWEEN ? AND ? ORDER BY ts').all(k, from, to) as { t: number; v: number }[]);
      out[k] = rows.map((r) => [Number(r.t), Math.round(Number(r.v) * 100) / 100]);
    }
    return out;
  }

  getDay(date: string): DailyStats | undefined {
    const row = this.db.prepare('SELECT data FROM daily WHERE date = ?').get(date) as { data: string } | undefined;
    return row ? { ...emptyDay(date), ...(JSON.parse(row.data) as DailyStats) } : undefined;
  }

  setDay(d: DailyStats): void {
    this.db.prepare('INSERT OR REPLACE INTO daily (date, data) VALUES (?, ?)').run(d.date, JSON.stringify(d));
  }

  days(limit: number): DailyStats[] {
    const rows = this.db.prepare('SELECT data FROM daily ORDER BY date DESC LIMIT ?').all(limit) as { data: string }[];
    return rows.map((r) => JSON.parse(r.data) as DailyStats).reverse();
  }

  /** Keep the database small. */
  prune(now: number): void {
    this.db.prepare('DELETE FROM samples WHERE ts < ?').run(now - 30 * 86_400_000);
    this.db.prepare('DELETE FROM events WHERE ts < ?').run(now - 90 * 86_400_000);
  }

  close(): void {
    this.db.close();
  }
}
