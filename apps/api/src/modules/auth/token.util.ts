import { createHash, randomBytes } from 'node:crypto';

/** Opaque random token (sent to the client) + its SHA-256 hash (stored in the DB). */
export function generateOpaqueToken(bytes = 48): { raw: string; hash: string } {
  const raw = randomBytes(bytes).toString('base64url');
  return { raw, hash: hashToken(raw) };
}

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

/** Parses durations like "15m", "1h", "30s", "7d" into seconds. */
export function durationToSeconds(value: string): number {
  const match = /^(\d+)\s*([smhd])$/.exec(value.trim());
  if (!match) {
    const n = Number(value);
    if (Number.isFinite(n) && n > 0) return n;
    throw new Error(`Invalid duration: ${value}`);
  }
  const amount = Number(match[1]);
  const unit = { s: 1, m: 60, h: 3600, d: 86400 }[match[2] as 's' | 'm' | 'h' | 'd'];
  return amount * unit;
}
