/**
 * Sends commands one at a time, at a limited rate, and checks that the heat
 * pump confirms each one. A command that is not confirmed in time is sent
 * again; after the last retry it is reported as failed.
 *
 * Commands are keyed: a new command for the same key replaces a queued one,
 * so a quickly changing setpoint never builds up a backlog.
 */
export interface CommandSpec {
  key: string;
  topic: string;
  payload: string;
  /** Returns true when the current state confirms the command. */
  confirmed: () => boolean;
  /** Who asked for it, for the log. */
  source: string;
  label: string;
}

export interface PendingCommand extends CommandSpec {
  attempts: number;
  queuedAt: number;
  sentAt?: number;
}

export type CommandEvent =
  | { type: 'sent'; cmd: PendingCommand }
  | { type: 'confirmed'; cmd: PendingCommand; ms: number }
  | { type: 'retry'; cmd: PendingCommand }
  | { type: 'failed'; cmd: PendingCommand }
  | { type: 'dropped'; cmd: PendingCommand; reason: string };

export interface CommandManagerOptions {
  intervalMs: number;
  timeoutMs: number;
  retries: number;
}

export class CommandManager {
  private queue: PendingCommand[] = [];
  private inflight = new Map<string, PendingCommand>();
  private lastSendAt = -Infinity;
  private failed = new Map<string, { payload: string; until: number }>();

  constructor(
    private opts: CommandManagerOptions,
    private readonly publish: (topic: string, payload: string) => void,
    private readonly onEvent: (e: CommandEvent) => void,
  ) {}

  setOptions(opts: CommandManagerOptions): void {
    this.opts = opts;
  }

  /** Same key and same payload already queued or in flight. */
  has(key: string, payload: string): boolean {
    const q = this.queue.find((c) => c.key === key);
    if (q) return q.payload === payload;
    const f = this.inflight.get(key);
    return !!f && f.payload === payload;
  }

  enqueue(spec: CommandSpec, now: number): void {
    if (this.has(spec.key, spec.payload)) return;
    // After a failure, do not hammer the heat pump with the same command.
    const f = this.failed.get(spec.key);
    if (f && f.payload === spec.payload && now < f.until) return;
    this.failed.delete(spec.key);
    const existing = this.queue.findIndex((c) => c.key === spec.key);
    const cmd: PendingCommand = { ...spec, attempts: 0, queuedAt: now };
    if (existing >= 0) {
      this.onEvent({ type: 'dropped', cmd: this.queue[existing]!, reason: 'replaced' });
      this.queue[existing] = cmd;
    } else this.queue.push(cmd);
    // A newer value for a command in flight replaces it.
    const fl = this.inflight.get(spec.key);
    if (fl && fl.payload !== spec.payload) this.inflight.delete(spec.key);
  }

  /** Call regularly (and after every state update). */
  process(now: number): void {
    for (const [key, cmd] of this.inflight) {
      if (cmd.confirmed()) {
        this.inflight.delete(key);
        this.onEvent({ type: 'confirmed', cmd, ms: now - (cmd.sentAt ?? now) });
      } else if (now - (cmd.sentAt ?? now) > this.opts.timeoutMs) {
        this.inflight.delete(key);
        if (cmd.attempts <= this.opts.retries) {
          this.onEvent({ type: 'retry', cmd });
          if (!this.queue.some((c) => c.key === key)) this.queue.unshift(cmd);
        } else {
          this.failed.set(key, { payload: cmd.payload, until: now + 5 * 60_000 });
          this.onEvent({ type: 'failed', cmd });
        }
      }
    }
    if (now - this.lastSendAt < this.opts.intervalMs) return;
    while (this.queue.length) {
      const cmd = this.queue.shift()!;
      if (cmd.attempts === 0 && cmd.confirmed()) {
        this.onEvent({ type: 'dropped', cmd, reason: 'already_set' });
        continue;
      }
      cmd.attempts += 1;
      cmd.sentAt = now;
      this.lastSendAt = now;
      this.inflight.set(cmd.key, cmd);
      this.publish(cmd.topic, cmd.payload);
      this.onEvent({ type: 'sent', cmd });
      break;
    }
  }

  pending(): PendingCommand[] {
    return [...this.inflight.values(), ...this.queue];
  }

  clear(): void {
    this.queue = [];
    this.inflight.clear();
  }
}
