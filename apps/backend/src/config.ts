import { z } from 'zod';

const origin = z.string().url().refine((value) => {
  const url = new URL(value);
  return ['http:', 'https:'].includes(url.protocol) && url.origin === value;
}, 'Use an HTTP(S) origin without a trailing slash');

const parsed = z.object({
  DATABASE_URL: z.url().regex(/^postgres(?:ql)?:\/\//),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  BACKEND_ORIGIN: origin,
  FRONTEND_ORIGIN: origin,
  GITHUB_APP_SLUG: z.string().regex(/^[a-z0-9-]+$/),
  GITHUB_CLIENT_ID: z.string().min(1),
  GITHUB_CLIENT_SECRET: z.string().min(1),
  SESSION_KEY_HEX: z.string().regex(/^[a-fA-F0-9]{64}$/),
  WORKER_API_KEY: z.string().min(32),
}).safeParse(process.env);

if (!parsed.success) {
  const fields = parsed.error.issues.map((issue) => issue.path.join('.'));
  throw new Error('Invalid backend configuration: ' + fields.join(', '));
}

export const config = parsed.data;

export const githubCallback = config.BACKEND_ORIGIN + '/api/auth/github/callback';
