import type { HeatPumpState } from './model.js';
import { CHANNELS, type Channel, type ChannelValue, type Claim, type Desired, type TickContext } from './types.js';

export function actualChannelValue(hp: HeatPumpState, ch: Channel): ChannelValue | undefined {
  switch (ch) {
    case 'power':
      return hp.power;
    case 'operatingMode':
      return hp.operatingMode;
    case 'dhwTarget':
      return hp.dhwTarget;
    case 'quietLevel':
      return hp.quietLevel;
    case 'forceDhw':
      return hp.forceDhw;
    case 'sterilization':
      return hp.sterilization;
    case 'pumpMaxDutyPercent':
      return hp.pumpMaxDutyPercent;
  }
}

function sameValue(ch: Channel, a: ChannelValue | undefined, b: ChannelValue | undefined): boolean {
  if (ch === 'pumpMaxDutyPercent' && typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) < 1;
  return a === b;
}

/**
 * Resolves this tick's claims into desired channel values.
 * - The highest priority claim wins (on a tie, the oldest).
 * - When the first restoring claim appears, the current value is remembered.
 * - When the last restoring claim is gone, that value is sent back until the
 *   unit reports it (or 3 minutes passed).
 */
export function resolveClaims(ctx: TickContext, desired: Desired): void {
  const { mem, hp, now, ev } = ctx;
  const byChannel = new Map<Channel, Claim[]>();
  for (const c of ctx.claims) {
    const list = byChannel.get(c.channel) ?? [];
    list.push(c);
    byChannel.set(c.channel, list);
  }

  for (const ch of CHANNELS) {
    const claims = byChannel.get(ch) ?? [];
    const lease = mem.leases[ch] ?? { owners: {} };
    const actual = actualChannelValue(hp, ch);

    const owners: typeof lease.owners = {};
    for (const c of claims) owners[c.owner] = { value: c.value, since: lease.owners[c.owner]?.since ?? now };

    const restoring = claims.filter((c) => c.restore);
    if (restoring.length > 0 && !lease.hasRestore) {
      lease.hasRestore = true;
      lease.restoreValue = actual;
      lease.restoring = undefined;
    }

    let winner: Claim | undefined;
    for (const c of claims) {
      if (!winner || c.priority > winner.priority || (c.priority === winner.priority && owners[c.owner]!.since < owners[winner.owner]!.since)) winner = c;
    }
    const prevWinner = Object.entries(lease.owners).length ? lease.owners : undefined;
    lease.owners = owners;

    if (winner) {
      desired.channels[ch] = winner.value;
      ctx.status.claims.push(winner);
      if (!prevWinner || !(winner.owner in prevWinner)) {
        ev.debug('arbiter', 'claim.start', `${winner.owner} takes ${ch} → ${String(winner.value)}`, { channel: ch, owner: winner.owner, value: String(winner.value) });
      }
    }

    if (lease.hasRestore && restoring.length === 0) {
      if (claims.length === 0 && lease.restoreValue !== undefined) {
        lease.restoring = { value: lease.restoreValue, since: now };
        ev.info('arbiter', 'claim.restore', `Restoring ${ch} to ${String(lease.restoreValue)}`, { channel: ch, value: String(lease.restoreValue) });
      }
      lease.hasRestore = false;
      lease.restoreValue = undefined;
    }

    if (lease.restoring) {
      if (claims.length > 0) lease.restoring = undefined;
      else if (sameValue(ch, actual, lease.restoring.value) || now - lease.restoring.since > 180_000) lease.restoring = undefined;
      else desired.channels[ch] = lease.restoring.value;
    }

    if (Object.keys(lease.owners).length === 0 && !lease.hasRestore && !lease.restoring) delete mem.leases[ch];
    else mem.leases[ch] = lease;
  }
}

/** True when a function currently holds the channel. */
export function channelIsClaimed(mem: TickContext['mem'], ch: Channel): boolean {
  const l = mem.leases[ch];
  return !!l && Object.keys(l.owners).length > 0;
}

/**
 * A user set a channel. While a restoring claim holds it, the value is
 * stored and applied when the claim ends. Returns true when absorbed.
 */
export function absorbUserSet(ctx: TickContext, ch: Channel, value: ChannelValue): boolean {
  const l = ctx.mem.leases[ch];
  if (l && l.hasRestore && Object.keys(l.owners).length > 0) {
    l.restoreValue = value;
    const owners = Object.keys(l.owners).join(', ');
    ctx.ev.info('arbiter', 'claim.user_deferred', `${ch} → ${String(value)} will be applied when ${owners} is done`, { channel: ch, value: String(value), owners });
    return true;
  }
  if (l?.restoring) l.restoring = undefined;
  return false;
}
