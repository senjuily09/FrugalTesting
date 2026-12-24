import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createTransactionRouter } from './routes.js';
import { createLogger } from '../../shared/logger.js';

const __filename = fileURLToPath(import.meta.url);
const logger = createLogger('Q2-SERVER');

export function createQ2Server(options = {}) {
  const port = Number(options.port ?? process.env.PORT ?? 3102);
  const host = '127.0.0.1';
  // Load secret strictly from environment / options; generate ephemeral random key if unset for local sandbox.
  // Never print the secret value.
  const sharedSecret = options.sharedSecret ?? process.env.HMAC_SECRET ?? crypto.randomBytes(32).toString('hex');

  const app = express();
  app.use(
    express.json({
      limit: '64kb',
      verify: (req, _res, buf) => {
        req.rawBody = buf.toString('utf8');
      }
    })
  );

  // Handle malformed JSON bodies gracefully with HTTP 400
  app.use((err, _req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
      return res.status(400).json({ error: 'Malformed JSON payload' });
    }
    return next(err);
  });

  const { router, replayStore } = createTransactionRouter({ sharedSecret });
  app.use('/api', router);

  let httpServer = null;

  return {
    app,
    replayStore,
    sharedSecret,
    start: () =>
      new Promise((resolve, reject) => {
        httpServer = app.listen(port, host, () => {
          const addr = httpServer.address();
          const url = `http://${host}:${addr.port}`;
          logger.info(`Q2 API Replay Server listening at ${url}`);
          resolve({ url, port: addr.port });
        });
        httpServer.once('error', reject);
      }),
    stop: () =>
      new Promise((resolve) => {
        if (!httpServer) return resolve();
        httpServer.close(() => {
          logger.info('Q2 API Replay Server stopped cleanly');
          resolve();
        });
      })
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const srv = createQ2Server();
  srv.start().catch((err) => {
    logger.error('Failed to start Q2 server', { error: err.message });
    process.exit(1);
  });
  const shutdown = async () => {
    await srv.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
