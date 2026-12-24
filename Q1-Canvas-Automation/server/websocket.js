import { WebSocketServer } from 'ws';
import { createLogger } from '../../shared/logger.js';

const logger = createLogger('Q1-WS');

export const MAX_DELAY_MS = 8000;
export const BASE_STEP_MS = 1000;

/**
 * Generates Fibonacci delay in milliseconds:
 * step 1 -> 1000, step 2 -> 1000, step 3 -> 2000, step 4 -> 3000,
 * step 5 -> 5000, step 6 -> 8000, step 7+ -> capped at 8000 ms.
 * @param {number} step - 1-indexed sequence step
 * @returns {number}
 */
export function computeFibonacciDelay(step) {
  if (!Number.isInteger(step) || step <= 0) return BASE_STEP_MS;
  let a = 1;
  let b = 1;
  for (let i = 3; i <= step; i++) {
    const next = a + b;
    a = b;
    b = next;
    if (b * BASE_STEP_MS >= MAX_DELAY_MS) {
      return MAX_DELAY_MS;
    }
  }
  const rawDelay = step <= 2 ? BASE_STEP_MS : b * BASE_STEP_MS;
  return Math.min(rawDelay, MAX_DELAY_MS);
}

/**
 * Strict server-side validator for Canvas update payloads.
 * Rejects fractional values where integers are expected, scientific notation strings,
 * NaN, Infinity, null, and missing numeric properties.
 * @param {object} payload
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateCanvasPayload(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, errors: ['Payload must be a non-null plain object'] };
  }

  const requiredIntFields = ['seq', 'timestamp', 'x', 'y', 'radius', 'balance'];
  for (const field of requiredIntFields) {
    if (!(field in payload) || payload[field] === undefined || payload[field] === null) {
      errors.push(`Missing or null required integer property: ${field}`);
      continue;
    }
    const val = payload[field];
    if (typeof val === 'string') {
      if (/e[+-]?\d+/i.test(val)) {
        errors.push(`Scientific notation string rejected for ${field}: ${val}`);
      } else {
        errors.push(`String value rejected where integer expected for ${field}: ${val}`);
      }
      continue;
    }
    if (typeof val !== 'number' || !Number.isFinite(val)) {
      errors.push(`Non-finite numeric value rejected for ${field}: ${String(val)}`);
      continue;
    }
    if (!Number.isInteger(val)) {
      errors.push(`Fractional value rejected where integer expected for ${field}: ${val}`);
    }
  }

  if (errors.length === 0) {
    if (payload.seq < 1) errors.push(`seq must be >= 1, received ${payload.seq}`);
    if (payload.x < 40 || payload.x > 760) errors.push(`x out of canvas bounds: ${payload.x}`);
    if (payload.y < 40 || payload.y > 410) errors.push(`y out of canvas bounds: ${payload.y}`);
    if (payload.radius < 10 || payload.radius > 60) errors.push(`radius out of bounds: ${payload.radius}`);
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Builds controlled malformed payload samples for corruption testing.
 * @param {string} kind
 * @param {number} seq
 * @returns {object}
 */
export function buildCorruptedPayload(kind, seq) {
  const base = {
    type: 'STATE_UPDATE',
    seq,
    timestamp: Date.now(),
    state: 'ACTIVE',
    x: 400,
    y: 225,
    radius: 26,
    balance: 12500,
    injectedCorruption: kind
  };

  switch (kind) {
    case 'float':
      return { ...base, balance: 12500.75, x: 400.42 };
    case 'scientific':
      return { ...base, balance: '1e+7' };
    case 'nan':
      // JSON serializes NaN as null; we send explicit string token as well as numeric field check
      return { ...base, balance: 'NaN', x: 'NaN' };
    case 'infinity':
      return { ...base, balance: 'Infinity', y: '-Infinity' };
    case 'null':
      return { ...base, balance: null, x: null };
    case 'missing': {
      const copy = { ...base };
      delete copy.x;
      delete copy.balance;
      return copy;
    }
    default:
      return { ...base, balance: '1e+7' };
  }
}

/**
 * Attaches the WebSocket streaming server to the given HTTP server.
 * Bounds queued deferred timers to avoid unbounded buffering.
 */
export function createCanvasWebSocketServer(httpServer, options = {}) {
  const wss = new WebSocketServer({ server: httpServer, path: '/ws' });
  const initialLoadingMs = options.initialLoadingMs ?? 450;
  const tickIntervalMs = options.tickIntervalMs ?? 250;
  const maxDeferredTimers = 16;

  let seq = 0;
  let angle = 0;
  let useFibonacciDelay = options.useFibonacciDelay ?? false;
  let activeDeferredTimers = 0;
  let outOfOrderEnabled = false;
  const pendingCorruptions = [];
  const serverStats = {
    connections: 0,
    messagesSent: 0,
    corruptedInjected: 0,
    outOfOrderSent: 0,
    serverValidationRejections: 0
  };

  function generateValidState() {
    seq += 1;
    angle += 0.08;
    // Smooth deterministic circular-lissajous orbit inside the 800x450 canvas
    const x = Math.round(400 + Math.cos(angle) * 140);
    const y = Math.round(225 + Math.sin(angle * 1.3) * 85);
    const balance = 10000 + (seq * 25);
    return {
      type: 'STATE_UPDATE',
      seq,
      timestamp: Date.now(),
      state: 'ACTIVE',
      x,
      y,
      radius: 28,
      balance,
      fibDelayMs: useFibonacciDelay ? computeFibonacciDelay(seq) : 0
    };
  }

  function safeSend(ws, data) {
    if (ws.readyState === ws.OPEN) {
      const serialized = JSON.stringify(data);
      ws.send(serialized);
      serverStats.messagesSent += 1;
      return true;
    }
    return false;
  }

  wss.on('connection', (ws, req) => {
    serverStats.connections += 1;
    let clientStep = 0;
    let streamTimer = null;
    let loadingTimer = null;
    let closed = false;
    const deferredHandles = new Set();

    logger.info('Client connected to Canvas WebSocket stream', {
      remoteAddress: req.socket.remoteAddress,
      totalConnections: serverStats.connections
    });

    // Immediately notify client that initial state is LOADING
    safeSend(ws, {
      type: 'INIT',
      seq: 0,
      timestamp: Date.now(),
      state: 'LOADING',
      message: 'Awaiting synchronized server stream frame'
    });

    function dispatchFrame() {
      if (closed || ws.readyState !== ws.OPEN) return;

      // Controlled corruption injection takes priority
      if (pendingCorruptions.length > 0) {
        const kind = pendingCorruptions.shift();
        seq += 1;
        const badPayload = buildCorruptedPayload(kind, seq);
        const validation = validateCanvasPayload(badPayload);
        if (!validation.valid) {
          serverStats.serverValidationRejections += 1;
          logger.warn('Controlled corrupted payload generated for boundary test', {
            kind,
            seq: badPayload.seq,
            serverValidationErrors: validation.errors
          });
        }
        serverStats.corruptedInjected += 1;
        safeSend(ws, badPayload);
        return;
      }

      clientStep += 1;
      const frame = generateValidState();
      const validation = validateCanvasPayload(frame);
      if (!validation.valid) {
        serverStats.serverValidationRejections += 1;
        logger.error('Blocked invalid outbound server frame', { errors: validation.errors });
        return;
      }

      // Optional out-of-order simulation (send seq+1 before seq)
      if (outOfOrderEnabled && clientStep % 3 === 0 && activeDeferredTimers < maxDeferredTimers) {
        const secondFrame = generateValidState();
        safeSend(ws, secondFrame);
        serverStats.outOfOrderSent += 1;
        logger.warn('Simulating out-of-order delivery', {
          sentFirstSeq: secondFrame.seq,
          delayedSeq: frame.seq
        });
        activeDeferredTimers += 1;
        const handle = setTimeout(() => {
          deferredHandles.delete(handle);
          activeDeferredTimers = Math.max(0, activeDeferredTimers - 1);
          safeSend(ws, frame);
        }, 350);
        deferredHandles.add(handle);
        return;
      }

      // Optional server-side Fibonacci latency
      if (useFibonacciDelay && activeDeferredTimers < maxDeferredTimers) {
        const delayMs = computeFibonacciDelay(clientStep);
        frame.fibDelayMs = delayMs;
        logger.info('Applying server-side Fibonacci delay', { seq: frame.seq, delayMs });
        activeDeferredTimers += 1;
        const handle = setTimeout(() => {
          deferredHandles.delete(handle);
          activeDeferredTimers = Math.max(0, activeDeferredTimers - 1);
          safeSend(ws, frame);
        }, delayMs);
        deferredHandles.add(handle);
      } else {
        safeSend(ws, frame);
      }
    }

    loadingTimer = setTimeout(() => {
      if (closed) return;
      dispatchFrame();
      streamTimer = setInterval(dispatchFrame, tickIntervalMs);
    }, initialLoadingMs);

    ws.on('message', (raw) => {
      try {
        const msg = JSON.parse(raw.toString());
        if (msg.type === 'INJECT_CORRUPTION' && msg.kind) {
          pendingCorruptions.push(String(msg.kind));
          logger.info('Queued corruption injection via WS command', { kind: msg.kind });
        } else if (msg.type === 'SET_OUT_OF_ORDER') {
          outOfOrderEnabled = Boolean(msg.enabled);
          logger.info('Updated out-of-order mode', { outOfOrderEnabled });
        } else if (msg.type === 'SET_FIBONACCI_DELAY') {
          useFibonacciDelay = Boolean(msg.enabled);
          logger.info('Updated server Fibonacci delay mode', { useFibonacciDelay });
        } else if (msg.type === 'TARGET_INTERACTION') {
          logger.info('Recorded target interaction event', {
            action: msg.action,
            seq: msg.seq,
            x: msg.x,
            y: msg.y,
            dragDeltaX: msg.dragDeltaX
          });
        }
      } catch (err) {
        logger.warn('Ignoring malformed inbound WS control message', { error: err.message });
      }
    });

    ws.on('close', () => {
      closed = true;
      if (loadingTimer) clearTimeout(loadingTimer);
      if (streamTimer) clearInterval(streamTimer);
      for (const h of deferredHandles) {
        clearTimeout(h);
        activeDeferredTimers = Math.max(0, activeDeferredTimers - 1);
      }
      deferredHandles.clear();
      logger.info('Client disconnected from Canvas WebSocket stream');
    });

    ws.on('error', (err) => {
      logger.error('WebSocket client error', { error: err.message });
    });
  });

  return {
    wss,
    getStats: () => ({ ...serverStats, useFibonacciDelay, outOfOrderEnabled, pendingCorruptions: pendingCorruptions.length }),
    queueCorruption: (kind) => {
      pendingCorruptions.push(kind);
      return pendingCorruptions.length;
    },
    setLatencyMode: (enabled) => {
      useFibonacciDelay = Boolean(enabled);
      return useFibonacciDelay;
    },
    setOutOfOrderMode: (enabled) => {
      outOfOrderEnabled = Boolean(enabled);
      return outOfOrderEnabled;
    },
    reset: () => {
      seq = 0;
      angle = 0;
      pendingCorruptions.length = 0;
      outOfOrderEnabled = false;
      useFibonacciDelay = false;
    },
    close: () =>
      new Promise((resolve) => {
        for (const client of wss.clients) {
          client.terminate();
        }
        wss.close(() => resolve());
      })
  };
}
