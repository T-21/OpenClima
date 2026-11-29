import type { CapabilitySet } from './capabilities.js';
import type { CurvePoints, HeatPumpState, ZoneId } from './model.js';
import type { Channel, ChannelValue, HeatTarget } from './types.js';

export interface PendingCommandInfo {
  key: string;
  label: string;
  source: string;
  attempts: number;
  sentAt?: number;
  queuedAt: number;
}

export type AdapterAction = 'forceDefrost' | 'resetError' | 'powerfulMode' | 'holidayMode' | 'activeZones';

export interface AdapterEvent {
  level: 'debug' | 'info' | 'warn' | 'error';
  code: string;
  message: string;
  params?: Record<string, string | number | boolean | null>;
}

/**
 * Contract between the server and a heat pump integration.
 * The adapter owns its transport details (MQTT topics, payload encoding,
 * confirmation of commands); the server only speaks the generic model.
 */
export interface HeatPumpAdapter {
  readonly id: string;
  readonly name: string;
  readonly capabilities: CapabilitySet;
  readonly state: HeatPumpState;
  /** MQTT topic filters to subscribe to. */
  subscriptions(): string[];
  /** Returns true when the model changed. */
  handleMessage(topic: string, payload: string, now: number): boolean;
  /** Housekeeping: command queue, online detection. Call every second. */
  process(now: number): void;
  setChannel(ch: Channel, value: ChannelValue, source: string, now: number): void;
  setHeat(zone: ZoneId, target: HeatTarget, source: string, now: number): void;
  setCool(zone: ZoneId, value: number, source: string, now: number): void;
  setCurve(zone: ZoneId, kind: 'heat' | 'cool', curve: CurvePoints, source: string, now: number): void;
  action(action: AdapterAction, value: number, source: string, now: number): void;
  /** Whether the heat pump already reports this heat target. */
  heatTargetReached(zone: ZoneId, target: HeatTarget): boolean;
  pendingCommands(): PendingCommandInfo[];
  onEvent(listener: (e: AdapterEvent) => void): void;
}
