import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createLogger } from '../shared/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const logger = createLogger('Q3-SERVER');

export function createQ3Server(options = {}) {
  const port = Number(options.port ?? process.env.PORT ?? 3103);
  const host = '127.0.0.1';
  const app = express();

  app.use(express.static(path.join(__dirname, 'public')));
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'q3-shadow-dom' });
  });

  let httpServer = null;
  return {
    app,
    start: () =>
      new Promise((resolve, reject) => {
        httpServer = app.listen(port, host, () => {
          const addr = httpServer.address();
          const url = `http://${host}:${addr.port}`;
          logger.info(`Q3 Shadow DOM Demo Server listening at ${url}`);
          resolve({ url, port: addr.port });
        });
        httpServer.once('error', reject);
      }),
    stop: () =>
      new Promise((resolve) => {
        if (!httpServer) return resolve();
        httpServer.close(() => {
          logger.info('Q3 Shadow DOM Demo Server stopped cleanly');
          resolve();
        });
      })
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const srv = createQ3Server();
  srv.start().catch((err) => {
    logger.error('Failed to start Q3 server', { error: err.message });
    process.exit(1);
  });
  const shutdown = async () => {
    await srv.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
