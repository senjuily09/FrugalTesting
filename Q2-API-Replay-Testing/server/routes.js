import crypto from 'node:crypto';
import express from 'express';
import {
  generateChallengeToken,
  parseMicroTimestampToMs,
  verifyHmacSha512,
  computeChainHash
} from './auth.js';
import { ReplayProtectionStore } from './replay-protection.js';
import { createLogger } from '../../shared/logger.js';

const logger = createLogger('Q2-API');

/**
 * Chosen Replay Rejection HTTP Status Code:
 * - HTTP 409 Conflict for duplicate signatures, reused nonces/salts, and concurrent replay attempts.
 * - HTTP 401 Unauthorized for missing auth headers, invalid HMAC signatures, expired timestamps,
 *   or mismatched challenge tokens.
 * - HTTP 400 Bad Request for malformed JSON or invalid payload fields.
 */
export function createTransactionRouter({ sharedSecret }) {
  const router = express.Router();
  const transactions = new Map();
  const replayStore = new ReplayProtectionStore();

  router.get('/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'q2-api-replay-testing',
      transactionsCount: transactions.size,
      replayStats: replayStore.getStats()
    });
  });

  // POST /api/transactions - create transaction, header ID, challenge token & timestamp
  router.post('/transactions', (req, res) => {
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Malformed request body; expected JSON object' });
    }
    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Invalid transaction amount; must be a positive finite number' });
    }

    const transactionId = crypto.randomUUID();
    const challengeToken = generateChallengeToken();
    const serverTimestamp = new Date().toISOString();
    const genesisHash = crypto
      .createHash('sha256')
      .update(`GENESIS|${transactionId}|${amount}|${challengeToken}`, 'utf8')
      .digest('hex');

    const record = {
      id: transactionId,
      amount,
      currency: typeof body.currency === 'string' ? body.currency.toUpperCase() : 'USD',
      description: typeof body.description === 'string' ? body.description.slice(0, 120) : 'Local Sandbox Transaction',
      status: 'INITIATED',
      challengeToken,
      createdAt: serverTimestamp,
      updatedAt: serverTimestamp,
      currentHash: genesisHash,
      history: [{ step: 0, action: 'CREATE', hash: genesisHash, timestamp: serverTimestamp }]
    };

    transactions.set(transactionId, record);

    logger.info('Transaction created', {
      transactionId,
      amount: record.amount,
      currency: record.currency,
      challengeIssued: true
    });

    res.setHeader('X-Transaction-Id', transactionId);
    res.setHeader('X-Challenge-Token', challengeToken);
    return res.status(201).json({
      id: transactionId,
      status: record.status,
      amount: record.amount,
      currency: record.currency,
      challengeToken,
      serverTimestamp,
      genesisHash
    });
  });

  // PUT /api/transactions/:id - authenticated update with HMAC-SHA512 & atomic replay protection
  router.put('/transactions/:id', (req, res) => {
    const { id } = req.params;
    const tx = transactions.get(id);
    if (!tx) {
      return res.status(404).json({ error: 'Transaction not found', transactionId: id });
    }

    // Validate required cryptographic headers
    const providedMac = req.header('X-Frugal-Mac');
    const microTimestamp = req.header('X-Frugal-Timestamp');
    const salt = req.header('X-Frugal-Salt');
    const challengeToken = req.header('X-Challenge-Token');

    const missing = [];
    if (!providedMac) missing.push('X-Frugal-Mac');
    if (!microTimestamp) missing.push('X-Frugal-Timestamp');
    if (!salt) missing.push('X-Frugal-Salt');
    if (!challengeToken) missing.push('X-Challenge-Token');
    if (missing.length > 0) {
      logger.warn('Rejected PUT with missing auth headers', { transactionId: id, missing });
      return res.status(401).json({ error: 'Missing required authentication headers', missing });
    }

    // Validate payload body structure
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return res.status(400).json({ error: 'Malformed request body; expected JSON object' });
    }
    if (body.amount !== undefined && (!Number.isFinite(Number(body.amount)) || Number(body.amount) <= 0)) {
      return res.status(400).json({ error: 'Invalid amount in update payload' });
    }

    // Validate challenge token matches server-issued challenge
    const challengeBufA = Buffer.from(challengeToken, 'utf8');
    const challengeBufB = Buffer.from(tx.challengeToken, 'utf8');
    if (challengeBufA.length !== challengeBufB.length || !crypto.timingSafeEqual(challengeBufA, challengeBufB)) {
      logger.warn('Rejected PUT with invalid challenge token', { transactionId: id });
      return res.status(401).json({ error: 'Invalid challenge token' });
    }

    // Validate timestamp freshness
    const tsMs = parseMicroTimestampToMs(microTimestamp);
    if (!replayStore.isTimestampFresh(tsMs)) {
      logger.warn('Rejected PUT with expired or malformed timestamp', { transactionId: id, microTimestamp });
      return res.status(401).json({ error: 'Expired or invalid microsecond timestamp' });
    }

    // Atomic replay & nonce reservation (prevents concurrent duplicate races)
    const reservation = replayStore.acquire(id, providedMac, salt);
    if (!reservation.ok) {
      logger.warn('Replay attack detected and rejected (HTTP 409)', {
        transactionId: id,
        reason: reservation.reason
      });
      return res.status(409).json({
        error: 'Replay attack detected',
        code: reservation.reason,
        transactionId: id
      });
    }

    // Verify canonical HMAC-SHA512 using raw request body bytes
    const rawBody = typeof req.rawBody === 'string' ? req.rawBody : JSON.stringify(body);
    const macValid = verifyHmacSha512({
      secret: sharedSecret,
      rawBody,
      microTimestamp,
      salt,
      challengeToken,
      providedMac
    });

    if (!macValid) {
      replayStore.rollback(reservation);
      logger.warn('Rejected PUT with invalid HMAC-SHA512 signature', { transactionId: id });
      return res.status(401).json({ error: 'Invalid HMAC-SHA512 signature' });
    }

    // Commit atomic replay reservation & update transaction hash chain
    replayStore.commit(id, providedMac, salt, reservation);

    const previousHash = tx.currentHash;
    const newHash = computeChainHash(previousHash, rawBody, providedMac);
    const updatedAt = new Date().toISOString();

    if (body.amount !== undefined) tx.amount = Number(body.amount);
    if (typeof body.status === 'string') tx.status = body.status.toUpperCase();
    else tx.status = 'UPDATED';
    if (typeof body.description === 'string') tx.description = body.description.slice(0, 120);
    tx.updatedAt = updatedAt;
    tx.currentHash = newHash;
    tx.history.push({
      step: tx.history.length,
      action: 'UPDATE',
      previousHash,
      hash: newHash,
      timestamp: updatedAt
    });

    logger.pass('Accepted authenticated PUT and extended hash chain', {
      transactionId: id,
      status: tx.status,
      chainStep: tx.history.length - 1
    });

    return res.status(200).json({
      id: tx.id,
      status: tx.status,
      amount: tx.amount,
      currency: tx.currency,
      previousHash,
      currentHash: newHash,
      chainLength: tx.history.length,
      updatedAt
    });
  });

  // GET /api/transactions/:id - read transaction state & hash-chain history
  router.get('/transactions/:id', (req, res) => {
    const tx = transactions.get(req.params.id);
    if (!tx) {
      return res.status(404).json({ error: 'Transaction not found' });
    }
    return res.json({
      id: tx.id,
      amount: tx.amount,
      currency: tx.currency,
      description: tx.description,
      status: tx.status,
      createdAt: tx.createdAt,
      updatedAt: tx.updatedAt,
      currentHash: tx.currentHash,
      history: tx.history
    });
  });

  return { router, replayStore };
}
