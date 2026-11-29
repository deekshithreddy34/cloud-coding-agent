import express from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import prisma from '@repo/db';
import { api } from './api.js';
import { auth } from './auth.js';
import { config } from './config.js';
import { handleError, HttpError } from './http.js';
import { worker } from './worker.js';

export const app = express();
app.disable('x-powered-by');
app.use((_req, res, next) => {
  res.set('Cache-Control', 'no-store');
  next();
});

app.get('/health', (_req, res) => res.json({ ok: true }));
app.get('/ready', async (_req, res) => {
  try {
    await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL statement_timeout = 1000`;
      await tx.$queryRaw`SELECT 1`;
    }, { maxWait: 500, timeout: 2000 });
    res.json({ ok: true });
  } catch {
    res.status(503).json({ ok: false });
  }
});
app.use('/internal', express.json({ limit: '5mb' }), worker);
app.use('/api', cors({ origin: config.FRONTEND_ORIGIN, credentials: true }));
app.use('/api', (req, _res, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    const origin = req.get('origin');
    if (origin !== config.FRONTEND_ORIGIN && origin !== config.BACKEND_ORIGIN) {
      throw new HttpError(403, 'Request origin is not allowed');
    }
  }
  next();
});
app.use('/api', express.json({ limit: '128kb' }), cookieParser());
app.use('/api/auth', auth);
app.use('/api', api);

app.use((_req, _res, next) => next(new HttpError(404, 'Route not found')));
app.use(handleError);
