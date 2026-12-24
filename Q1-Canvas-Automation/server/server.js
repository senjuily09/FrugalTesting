import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { createLogger } from '../../shared/logger.js';
import { createCanvasWebSocketServer } from './websocket.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const logger = createLogger('Q1-SERVER');

export function createQ1Server(options = {}) {
  const port = Number(options.port ?? process.env.PORT ?? 3101);
  const host = '127.0.0.1';
  const app = express();

  app.use(express.json({ limit: '64kb' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  const httpServer = http.createServer(app);
  const wsController = createCanvasWebSocketServer(httpServer, {
    initialLoadingMs: options.initialLoadingMs,
    tickIntervalMs: options.tickIntervalMs,
    useFibonacciDelay: options.useFibonacciDelay
  });

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'q1-canvas-automation', stats: wsController.getStats() });
  });

  app.get('/api/status', (_req, res) => {
    res.json(wsController.getStats());
  });

  app.post('/api/inject-corrupt', (req, res) => {
    const allowed = ['float', 'scientific', 'nan', 'infinity', 'null', 'missing'];
    const kind = String(req.body?.kind ?? 'scientific').toLowerCase();
    if (!allowed.includes(kind)) {
      return res.status(400).json({ error: `Unsupported corruption kind. Allowed: ${allowed.join(', ')}` });
    }
    const queueLength = wsController.queueCorruption(kind);
    logger.info('Corruption queued via REST endpoint', { kind, queueLength });
    res.json({ queued: true, kind, queueLength });
  });

  app.post('/api/latency', (req, res) => {
    const enabled = Boolean(req.body?.enabled);
    const outOfOrder = req.body?.outOfOrder !== undefined ? Boolean(req.body.outOfOrder) : undefined;
    wsController.setLatencyMode(enabled);
    if (outOfOrder !== undefined) wsController.setOutOfOrderMode(outOfOrder);
    res.json(wsController.getStats());
  });

  app.post('/api/reset', (_req, res) => {
    wsController.reset();
    res.json({ reset: true, stats: wsController.getStats() });
  });

  return {
    app,
    httpServer,
    wsController,
    start: () =>
      new Promise((resolve, reject) => {
        httpServer.once('error', reject);
        httpServer.listen(port, host, () => {
          const addr = httpServer.address();
          const url = `http://${host}:${addr.port}`;
          logger.info(`Q1 Canvas Server listening at ${url} (WebSocket: ws://${host}:${addr.port}/ws)`);
          resolve({ url, wsUrl: `ws://${host}:${addr.port}/ws`, port: addr.port });
        });
      }),
    stop: async () => {
      await wsController.close();
      await new Promise((resolve) => httpServer.close(() => resolve()));
      logger.info('Q1 Canvas Server stopped cleanly');
    }
  };
}

// Run directly when executed via `node server/server.js`
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const srv = createQ1Server();
  srv.start().catch((err) => {
    logger.error('Failed to start Q1 server', { error: err.message });
    process.exit(1);
  });

  const shutdown = async () => {
    await srv.stop();
    process.exit(0);
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
