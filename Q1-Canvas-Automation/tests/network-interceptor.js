import { computeFibonacciDelay, MAX_DELAY_MS } from '../server/websocket.js';
import { createLogger } from '../../shared/logger.js';

const logger = createLogger('Q1-INTERCEPTOR');

/**
 * Installs a Playwright WebSocket interceptor using page.routeWebSocket().
 *
 * Features:
 *  - Observes every incoming message with arrival timestamps and sequence IDs.
 *  - Applies configurable Fibonacci progressive latency (1000ms * fib(n), capped at 8000ms).
 *  - Bounded in-flight timer cap to prevent unbounded queues / memory leaks.
 *  - Detects delayed and out-of-order frames.
 *  - Allows safe controlled injection of corrupted mathematical payloads.
 */
export async function attachWebSocketInterceptor(page, options = {}) {
  const enableFibDelay = options.enableFibDelay ?? false;
  const maxInFlight = options.maxInFlight ?? 12;
  const maxFibStepsToDelay = options.maxFibStepsToDelay ?? 8;
  const urlPattern = options.urlPattern ?? /\/ws$/;

  const records = [];
  const activeTimers = new Set();
  let stepCounter = 0;
  let highestSeqSeen = -1;
  let closed = false;
  let connected = false;
  let droppedDueToBound = 0;
  let lastError = null;
  let activeRoute = null;

  await page.routeWebSocket(urlPattern, (wsRoute) => {
    connected = true;
    activeRoute = wsRoute;
    const server = wsRoute.connectToServer();

    server.onMessage((message) => {
      if (closed) return;
      const arrivalMs = Date.now();
      const rawText = typeof message === 'string' ? message : message.toString();

      let parsed = null;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        records.push({ arrivalMs, rawLength: rawText.length, parseError: true });
        try { wsRoute.send(rawText); } catch { /* socket closed */ }
        return;
      }

      const seq = Number.isInteger(parsed.seq) ? parsed.seq : null;
      const isOutOfOrder = seq !== null && seq < highestSeqSeen;
      if (seq !== null && seq > highestSeqSeen) {
        highestSeqSeen = seq;
      }

      let delayMs = 0;
      if (enableFibDelay && parsed.type === 'STATE_UPDATE' && stepCounter < maxFibStepsToDelay) {
        stepCounter += 1;
        delayMs = Math.min(computeFibonacciDelay(stepCounter), MAX_DELAY_MS);
      }

      const record = {
        seq,
        type: parsed.type,
        serverTimestamp: parsed.timestamp,
        arrivalMs,
        scheduledDelayMs: delayMs,
        isDelayed: delayMs > 0,
        isOutOfOrder,
        injectedCorruption: parsed.injectedCorruption ?? null
      };
      records.push(record);

      if (delayMs > 0) {
        if (activeTimers.size >= maxInFlight) {
          droppedDueToBound += 1;
          logger.warn('Bounded interceptor queue full; forwarding immediately', { seq, maxInFlight });
          try { wsRoute.send(rawText); } catch { /* socket closed */ }
          return;
        }
        const handle = setTimeout(() => {
          activeTimers.delete(handle);
          if (!closed) {
            try { wsRoute.send(rawText); } catch { /* socket closed */ }
          }
        }, delayMs);
        activeTimers.add(handle);
      } else {
        try { wsRoute.send(rawText); } catch { /* socket closed */ }
      }
    });

    wsRoute.onMessage((clientMsg) => {
      if (!closed) {
        try { server.send(clientMsg); } catch (err) { lastError = err.message; }
      }
    });

    wsRoute.onClose(() => {
      closed = true;
      for (const h of activeTimers) clearTimeout(h);
      activeTimers.clear();
    });

    server.onClose(() => {
      closed = true;
      for (const h of activeTimers) clearTimeout(h);
      activeTimers.clear();
    });
  });

  return {
    isConnected: () => connected,
    getRecords: () => [...records],
    getStats: () => ({
      connected,
      totalMessages: records.length,
      delayedMessages: records.filter((r) => r.isDelayed).length,
      outOfOrderMessages: records.filter((r) => r.isOutOfOrder).length,
      corruptedMessages: records.filter((r) => Boolean(r.injectedCorruption)).length,
      droppedDueToBound,
      lastError
    }),
    injectFrame: (payloadObj) => {
      if (!activeRoute || closed) {
        throw new Error('Cannot inject frame: WebSocket route is not active');
      }
      activeRoute.send(JSON.stringify(payloadObj));
    },
    dispose: () => {
      closed = true;
      for (const h of activeTimers) clearTimeout(h);
      activeTimers.clear();
    }
  };
}
