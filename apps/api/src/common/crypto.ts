import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

/**
 * AES-256-GCM encryption for secrets stored in the database (e.g. SMS gateway credentials).
 * Key: DATA_ENCRYPTION_KEY, or derived from JWT_ACCESS_SECRET when that is not set.
 * Changing the key makes previously saved secrets unreadable (they must be entered again).
 */
function key(): Buffer {
  const source = process.env.DATA_ENCRYPTION_KEY || process.env.JWT_ACCESS_SECRET;
  if (!source) throw new Error('DATA_ENCRYPTION_KEY or JWT_ACCESS_SECRET must be set');
  return createHash('sha256').update(`data-encryption:${source}`).digest();
}

/** Returns `v1.<iv>.<tag>.<ciphertext>` (base64url parts). */
export function encryptJson(value: unknown): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decryptJson<T>(payload: string): T {
  const [version, iv, tag, data] = payload.split('.');
  if (version !== 'v1' || !iv || !tag || !data) throw new Error('Unsupported encrypted value');
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  const text = Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
  return JSON.parse(text) as T;
}

/** Shows only the last 4 characters, for displaying saved secrets. */
export const maskSecret = (s: string | undefined) => (s ? `••••${s.slice(-4)}` : '');
