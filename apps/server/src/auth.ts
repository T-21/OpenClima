import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

export function hashPassword(pw: string): string {
  const salt = randomBytes(16).toString('hex');
  const hash = scryptSync(pw, salt, 32).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(pw: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const a = Buffer.from(hash, 'hex');
  const b = scryptSync(pw, salt, 32);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** In-memory sessions; a restart means logging in again. */
export class Sessions {
  private tokens = new Map<string, number>();
  private readonly ttl = 30 * 86_400_000;

  create(): string {
    const t = randomBytes(24).toString('base64url');
    this.tokens.set(t, Date.now() + this.ttl);
    return t;
  }

  valid(t: string | undefined): boolean {
    if (!t) return false;
    const exp = this.tokens.get(t);
    if (!exp) return false;
    if (exp < Date.now()) {
      this.tokens.delete(t);
      return false;
    }
    return true;
  }

  revoke(t: string | undefined): void {
    if (t) this.tokens.delete(t);
  }

  clear(): void {
    this.tokens.clear();
  }
}
