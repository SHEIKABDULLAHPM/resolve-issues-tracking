const { z } = require('zod');

const DEFAULT_DEV_ORIGINS = [
  'http://localhost:5173',
  'http://127.0.0.1:5173',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
];

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  MONGO_URI: z.string().min(1, 'MONGO_URI is required'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

  // Required in every environment. There is deliberately no fallback secret:
  // a missing or short value must fail fast at boot rather than silently
  // signing tokens with a guessable/default key. Generate a strong one with:
  //   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
  JWT_SECRET: z
    .string({ required_error: 'JWT_SECRET is required' })
    .min(32, 'JWT_SECRET must be at least 32 characters. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'),
  JWT_EXPIRES_IN: z
    .string()
    .regex(/^\d+(s|m|h|d)$/, 'JWT_EXPIRES_IN must look like 15m, 12h or 7d')
    .default('7d'),

  // Comma-separated list of trusted frontend origins (scheme + host + port,
  // no path). Empty in production means same-origin only; in development/test
  // it falls back to the loopback defaults below.
  CLIENT_ORIGIN: z.string().default(''),
  DEMO_USER_EMAIL: z.preprocess(
    (value) => typeof value === 'string' ? value.trim().toLowerCase() || undefined : value,
    z.string().email().optional(),
  ),

  // Cookie deployment knobs. Secure is derived from NODE_ENV (on in
  // production) so a misconfigured deploy cannot accidentally ship the auth
  // cookie over plain HTTP in production. SameSite defaults to 'lax'
  // (same-site); set COOKIE_SAMESITE=none only for a cross-site production
  // deployment served over HTTPS.
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).optional(),
  COOKIE_DOMAIN: z.string().trim().min(1).optional(),
  AUTH_COOKIE_NAME: z.string().trim().min(1).default('access_token'),
  CSRF_COOKIE_NAME: z.string().trim().min(1).default('csrf_token'),
  CSRF_HEADER_NAME: z.string().trim().min(1).default('x-csrf-token'),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  const issues = parsed.error.issues
    .map((i) => `  - ${i.path.join('.')}: ${i.message}`)
    .join('\n');
  console.error(`Invalid environment variables:\n${issues}`);
  process.exit(1);
}

const env = parsed.data;
const isProduction = env.NODE_ENV === 'production';

// --- Trusted frontend origins (CORS allowlist) -------------------------------
const rawOrigins = env.CLIENT_ORIGIN
  ? env.CLIENT_ORIGIN.split(',').map((o) => o.trim()).filter(Boolean)
  : isProduction
    ? []
    : DEFAULT_DEV_ORIGINS;

const clientOrigins = [];
const invalidOrigins = [];
for (const raw of rawOrigins) {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('protocol');
    const origin = url.origin;
    if (!clientOrigins.includes(origin)) clientOrigins.push(origin);
  } catch {
    invalidOrigins.push(raw);
  }
}

if (invalidOrigins.length > 0) {
  console.error(`Invalid CLIENT_ORIGIN value(s): ${invalidOrigins.join(', ')} (expected scheme://host[:port])`);
  process.exit(1);
}

// --- Cookie flags (derived, deployment-aware) --------------------------------
const cookieSameSite = env.COOKIE_SAMESITE || 'lax';
if (cookieSameSite === 'none' && !isProduction) {
  console.error('COOKIE_SAMESITE=none requires NODE_ENV=production (browsers require Secure with SameSite=None, which requires HTTPS).');
  process.exit(1);
}

env.CLIENT_ORIGINS = clientOrigins;
env.COOKIE_SECURE = isProduction;
env.COOKIE_SAMESITE_RESOLVED = cookieSameSite;
env.IS_PRODUCTION = isProduction;
env.IS_TEST = env.NODE_ENV === 'test';

module.exports = env;
