export type EventLevel = 'debug' | 'info' | 'warn' | 'error';

/**
 * Something worth telling the user. `code` is stable and used for
 * translations in the dashboard; `message` is an English fallback.
 */
export interface EngineEvent {
  ts: number;
  level: EventLevel;
  source: string;
  code: string;
  message: string;
  params?: Record<string, string | number | boolean | null>;
}

export class EventSink {
  readonly events: EngineEvent[] = [];
  constructor(private readonly now: number) {}

  push(level: EventLevel, source: string, code: string, message: string, params?: EngineEvent['params']): void {
    this.events.push({ ts: this.now, level, source, code, message, ...(params ? { params } : {}) });
  }
  info(source: string, code: string, message: string, params?: EngineEvent['params']): void {
    this.push('info', source, code, message, params);
  }
  warn(source: string, code: string, message: string, params?: EngineEvent['params']): void {
    this.push('warn', source, code, message, params);
  }
  debug(source: string, code: string, message: string, params?: EngineEvent['params']): void {
    this.push('debug', source, code, message, params);
  }
}
