import type { Config, EngineEvent, EngineStatus, HeatPumpState, Inputs, LeaseMem, SoftStartMem, DhwRunMem } from '@openclima/core';
import { create } from 'zustand';

export interface DaySummary {
  date: string;
  consumptionKwh: number;
  productionKwh: number;
  heatConsumptionKwh: number;
  heatProductionKwh: number;
  dhwConsumptionKwh: number;
  dhwProductionKwh: number;
  cop: number | null;
  copHeat: number | null;
  copDhw: number | null;
  gridImportKwh: number;
  gridExportKwh: number;
  outsideAvg: number | null;
  degreeDays: number | null;
  kwhPerDegreeDay: number | null;
  compressorStarts: number;
  compressorHours: number;
  avgRunMinutes: number | null;
  defrosts: number;
  rtcAvgZ1: number | null;
  rtcAvgZ2: number | null;
}

export interface Snapshot {
  version: string;
  addon: boolean;
  now: number;
  hp: HeatPumpState;
  inputs: Inputs;
  rawSensors: Record<string, number>;
  status?: EngineStatus;
  leases: Record<string, LeaseMem>;
  softStart: SoftStartMem;
  dhwRun: DhwRunMem | null;
  config: Config;
  capabilities: string[];
  pending: { key: string; label: string; source: string; attempts: number; sentAt?: number; queuedAt: number }[];
  mqtt: { state: string; error?: string; url?: string; managed: boolean };
  ha: { state: string; error?: string; version?: string; managed: boolean };
  today: DaySummary;
}

export type StoredEvent = EngineEvent & { id?: number };

interface Store {
  snap?: Snapshot;
  events: StoredEvent[];
  conn: 'connecting' | 'open' | 'closed' | 'auth';
  setSnap: (s: Snapshot) => void;
  addEvent: (e: StoredEvent) => void;
  setEvents: (e: StoredEvent[]) => void;
  setConn: (c: Store['conn']) => void;
}

export const useStore = create<Store>((set) => ({
  events: [],
  conn: 'connecting',
  setSnap: (snap) => set({ snap }),
  addEvent: (e) => set((s) => ({ events: [e, ...s.events].slice(0, 300) })),
  setEvents: (events) => set({ events }),
  setConn: (conn) => set({ conn }),
}));

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const r = await fetch(`api/${path}`, {
    method: opts.method ?? (opts.body !== undefined ? 'POST' : 'GET'),
    headers: opts.body !== undefined ? { 'content-type': 'application/json' } : undefined,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    credentials: 'same-origin',
  });
  const text = await r.text();
  const data = text ? JSON.parse(text) : {};
  if (r.status === 401) useStore.getState().setConn('auth');
  if (!r.ok) throw new ApiError((data as { message?: string }).message ?? r.statusText, r.status);
  return data as T;
}

export interface ActionResult {
  ok: boolean;
  message?: string;
  deferred?: boolean;
}

export const action = (name: string, body: Record<string, unknown> = {}) => api<ActionResult>(`actions/${name}`, { body });
export const patchConfig = (patch: unknown) => api<ActionResult & { config: Config }>('config', { method: 'PATCH', body: patch });

let ws: WebSocket | undefined;
let retry: number | undefined;

export function connect(): void {
  clearTimeout(retry);
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const base = location.pathname.replace(/[^/]*$/, '');
  const url = `${proto}://${location.host}${base}api/ws`;
  const st = useStore.getState();
  st.setConn('connecting');
  ws = new WebSocket(url);
  ws.onopen = () => useStore.getState().setConn('open');
  ws.onmessage = (m) => {
    const msg = JSON.parse(m.data as string) as { type: string; data: unknown };
    if (msg.type === 'snapshot' || msg.type === 'state') useStore.getState().setSnap(msg.data as Snapshot);
    if (msg.type === 'event') useStore.getState().addEvent(msg.data as StoredEvent);
  };
  ws.onclose = (e) => {
    if (e.code === 4401) {
      useStore.getState().setConn('auth');
      return;
    }
    useStore.getState().setConn('closed');
    retry = window.setTimeout(connect, 3000);
  };
}

export async function loadEvents(): Promise<void> {
  try {
    useStore.getState().setEvents(await api<StoredEvent[]>('events?limit=200'));
  } catch {
    /* handled by auth state */
  }
}
