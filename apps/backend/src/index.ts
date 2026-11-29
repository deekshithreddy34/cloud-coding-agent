import prisma from '@repo/db';
import { app } from './app.js';
import { config } from './config.js';

const server = app.listen(config.PORT, '0.0.0.0', () => {
  console.log('Backend listening on port ' + config.PORT);
});

let stopping = false;

function shutdown() {
  if (stopping) return;
  stopping = true;
  const deadline = setTimeout(() => process.exit(1), 10_000).unref();
  server.close(async () => {
    try {
      await prisma.$disconnect();
    } catch {
      console.error('Database disconnect failed');
      process.exitCode = 1;
    } finally {
      clearTimeout(deadline);
    }
  });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
