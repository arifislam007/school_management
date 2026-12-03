import { z } from 'zod';

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().default(4000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace']).default('info'),
  DATABASE_URL: z.string().url(),
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_REFRESH_SECRET: z.string().min(32, 'JWT_REFRESH_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().default('15m'),
  JWT_REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  CORS_ORIGINS: z.string().default('http://localhost:3000'),
  STORAGE_DIR: z.string().default('./storage'),
  /** Public address of the site. Optional: pages and redirects work on any host without it. Needed
   *  only where another system must reach the site (SSLCommerz callbacks) and for full reset links. */
  WEB_URL: z.union([z.string().url(), z.literal('')]).default(''),
  /** Key for encrypting stored secrets (SMS gateway credentials). Defaults to one derived from JWT_ACCESS_SECRET. */
  DATA_ENCRYPTION_KEY: z.string().min(32).optional(),
  /** Requests per minute per client IP, across the whole API. */
  RATE_LIMIT_PER_MINUTE: z.coerce.number().int().min(10).default(300),
  /** Set to true only when the site is served over HTTPS; otherwise browsers drop the cookie. */
  COOKIE_SECURE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
});

export type Env = z.infer<typeof envSchema>;

export function validateEnv(raw: Record<string, unknown>): Env {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  return parsed.data;
}
