import { createHash, randomBytes } from 'node:crypto';
import { Router, type Request, type CookieOptions } from 'express';
import { EncryptJWT, jwtDecrypt } from 'jose';
import { z } from 'zod';
import prisma  from '@repo/db';
import { config, githubCallback } from './config.js';
import { exchangeCode, githubUser } from './github.js';
import { HttpError } from './http.js';

const key = Buffer.from(config.SESSION_KEY_HEX, 'hex');
const cookieOptions: CookieOptions = {
  httpOnly: true,
  secure: config.NODE_ENV === 'production',
  sameSite: 'lax',
  path: '/',
};
const sessionCookie = 'agent_session';
const oauthCookie = 'agent_oauth';
const sessionPayload = z.object({ sub: z.uuid(), githubToken: z.string().min(1) });
const oauthPayload = z.object({ state: z.string(), verifier: z.string() });
const callbackQuery = z.object({ code: z.string().min(1), state: z.string().min(1) });

function seal(payload: Record<string, string>, audience: string, seconds: number) {
  return new EncryptJWT(payload)
    .setProtectedHeader({ alg: 'dir', enc: 'A256GCM' })
    .setIssuer(config.BACKEND_ORIGIN)
    .setAudience(audience)
    .setExpirationTime(Math.floor(Date.now() / 1000) + seconds)
    .encrypt(key);
}

async function open(cookie: unknown, audience: string) {
  if (typeof cookie !== 'string') return null;
  try {
    const { payload } = await jwtDecrypt(cookie, key, {
      issuer: config.BACKEND_ORIGIN,
      audience,
      keyManagementAlgorithms: ['dir'],
      contentEncryptionAlgorithms: ['A256GCM'],
    });
    return payload;
  } catch {
    return null;
  }
}

export async function requireSession(req: Request) {
  const result = sessionPayload.safeParse(await open(req.cookies[sessionCookie], sessionCookie));
  if (!result.success) throw new HttpError(401, 'Sign in with GitHub');
  return { userId: result.data.sub, githubToken: result.data.githubToken };
}

export const auth = Router();

auth.get('/github', async (_req, res) => {
  const state = randomBytes(32).toString('base64url');
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  const url = new URL('https://github.com/login/oauth/authorize');
  url.search = new URLSearchParams({
    client_id: config.GITHUB_CLIENT_ID,
    redirect_uri: githubCallback,
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  }).toString();

  res.cookie(oauthCookie, await seal({ state, verifier }, oauthCookie, 600), {
    ...cookieOptions,
    maxAge: 600_000,
  });
  res.redirect(url.toString());
});

auth.get('/github/callback', async (req, res) => {
  const query = callbackQuery.safeParse(req.query);
  const attempt = oauthPayload.safeParse(await open(req.cookies[oauthCookie], oauthCookie));
  res.clearCookie(oauthCookie, cookieOptions);

  if (!query.success || !attempt.success || query.data.state !== attempt.data.state) {
    throw new HttpError(400, 'GitHub authorization was cancelled or the login request expired');
  }

  const token = await exchangeCode(query.data.code, attempt.data.verifier);
  const account = await githubUser(token.access_token);
  const user = await prisma.user.upsert({
    where: { githubUserId: account.id },
    create: { githubUserId: account.id, githubLogin: account.login },
    update: { githubLogin: account.login },
  });
  const seconds = Math.min(token.expires_in ?? 14_400, 14_400);
  const cookie = await seal({ sub: user.id, githubToken: token.access_token }, sessionCookie, seconds);
  res.cookie(sessionCookie, cookie, { ...cookieOptions, maxAge: seconds * 1000 });
  res.redirect(config.FRONTEND_ORIGIN + '/');
});

// GitHub can attach an installation ID here. Repository selection is verified separately.
auth.get('/github/setup', (_req, res) => res.redirect('/api/auth/github'));
auth.post('/logout', (_req, res) => {
  res.clearCookie(sessionCookie, cookieOptions);
  res.status(204).end();
});
