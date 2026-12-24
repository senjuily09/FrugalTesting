import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import axios from 'axios';
import { createQ2Server } from '../server/server.js';
import { computeHmacSha512, generateSalt, getMicroTimestamp } from '../server/auth.js';
import { createLogger } from '../../shared/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const logger = createLogger('Q2-TEST');

const REPORT_DIR = path.join(__dirname, '..', 'reports');
const REPORT_FILE = path.join(REPORT_DIR, 'q2-report.json');

function buildSignedHeaders({ secret, rawBody, challengeToken, microTimestamp, salt }) {
  const mac = computeHmacSha512({ secret, rawBody, microTimestamp, salt, challengeToken });
  return {
    'Content-Type': 'application/json',
    'X-Frugal-Mac': mac,
    'X-Frugal-Timestamp': microTimestamp,
    'X-Frugal-Salt': salt,
    'X-Challenge-Token': challengeToken
  };
}

async function runSuite() {
  logger.divider('Q2: Cryptographic Replay Testing & Stateful Nonce Suite');
  const results = [];
  const startAll = Date.now();

  function recordTest(name, passed, details = {}) {
    results.push({ name, passed, details });
    if (passed) {
      logger.pass(`PASS: ${name}`, details);
    } else {
      logger.error(`FAIL: ${name}`, details);
    }
  }

  const server = createQ2Server({ port: 0 });
  const { url } = await server.start();
  const secret = server.sharedSecret; // kept strictly in memory, never logged

  const client = axios.create({
    baseURL: url,
    validateStatus: () => true, // handle all status codes explicitly
    timeout: 5000
  });

  try {
    // 1. POST /api/transactions -> dynamic sequence chaining
    const createRes = await client.post('/api/transactions', {
      amount: 2500,
      currency: 'USD',
      description: 'Replay Protection Sandbox Transfer'
    });
    const txId = createRes.headers['x-transaction-id'];
    const challengeToken = createRes.data?.challengeToken;
    const serverTimestamp = createRes.data?.serverTimestamp;

    recordTest(
      'POST creates transaction with ID header, challenge token & server timestamp',
      createRes.status === 201 && Boolean(txId) && Boolean(challengeToken) && Boolean(serverTimestamp),
      { status: createRes.status, transactionId: txId, serverTimestamp, challengeLength: challengeToken?.length }
    );

    // 2. Construct payload + HMAC-SHA512 & send first PUT
    const updatePayloadObj = { amount: 2750, status: 'AUTHORIZED', description: 'Chained update #1' };
    const rawBody = JSON.stringify(updatePayloadObj);
    const microTimestamp = getMicroTimestamp();
    const salt = generateSalt();
    const signedHeaders = buildSignedHeaders({ secret, rawBody, challengeToken, microTimestamp, salt });

    const firstPutRes = await client.put(`/api/transactions/${txId}`, rawBody, { headers: signedHeaders });
    const firstPutCompletedAt = performance.now();
    recordTest(
      'First signed PUT succeeds (HTTP 200) and computes hash chain',
      firstPutRes.status === 200 && Boolean(firstPutRes.data?.currentHash) && firstPutRes.data?.chainLength === 2,
      {
        status: firstPutRes.status,
        transactionId: txId,
        chainLength: firstPutRes.data?.chainLength,
        macPreview: `${signedHeaders['X-Frugal-Mac'].slice(0, 12)}...[REDACTED]`
      }
    );

    // 3. Immediate Replay Attack Vector (must fire within 150 ms of first PUT completing)
    const replaySentAt = performance.now();
    const replayRes = await client.put(`/api/transactions/${txId}`, rawBody, { headers: signedHeaders });
    const replayElapsedMs = Number((replaySentAt - firstPutCompletedAt).toFixed(2));
    const roundTripElapsedMs = Number((performance.now() - firstPutCompletedAt).toFixed(2));

    if (replayRes.status === 200 || replayRes.status === 201) {
      logger.alert('HIGH-RISK DATA-MUTATION VULNERABILITY: Replay request succeeded!', {
        status: replayRes.status,
        transactionId: txId,
        replayDispatchMs: replayElapsedMs
      });
    }

    const replayRejected = replayRes.status === 409 || replayRes.status === 422;
    recordTest(
      'Immediate replay PUT within 150ms rejected (HTTP 409)',
      replayRejected && replayElapsedMs <= 150,
      {
        status: replayRes.status,
        code: replayRes.data?.code,
        replayDispatchElapsedMs: replayElapsedMs,
        totalFromFirstPutMs: roundTripElapsedMs,
        within150msWindow: replayElapsedMs <= 150
      }
    );

    // 4. Verify GET returns intact transaction state & hash chain
    const getRes = await client.get(`/api/transactions/${txId}`);
    recordTest(
      'GET /api/transactions/:id returns consistent chained state',
      getRes.status === 200 && getRes.data?.history?.length === 2 && getRes.data?.amount === 2750,
      { status: getRes.status, amount: getRes.data?.amount, historyLength: getRes.data?.history?.length }
    );

    // 5. Negative Test: Expired timestamp
    const expiredTs = `${Date.now() - 120_000}000`;
    const expiredHeaders = buildSignedHeaders({
      secret,
      rawBody,
      challengeToken,
      microTimestamp: expiredTs,
      salt: generateSalt()
    });
    const expiredRes = await client.put(`/api/transactions/${txId}`, rawBody, { headers: expiredHeaders });
    recordTest('Negative: Expired timestamp rejected (HTTP 401)', expiredRes.status === 401, {
      status: expiredRes.status,
      error: expiredRes.data?.error
    });

    // 6. Negative Test: Invalid HMAC signature
    const badMacHeaders = {
      ...buildSignedHeaders({
        secret,
        rawBody,
        challengeToken,
        microTimestamp: getMicroTimestamp(),
        salt: generateSalt()
      }),
      'X-Frugal-Mac': 'f'.repeat(128)
    };
    const badMacRes = await client.put(`/api/transactions/${txId}`, rawBody, { headers: badMacHeaders });
    recordTest('Negative: Invalid HMAC-SHA512 signature rejected (HTTP 401)', badMacRes.status === 401, {
      status: badMacRes.status,
      error: badMacRes.data?.error
    });

    // 7. Negative Test: Incorrect challenge token
    const badChallengeHeaders = buildSignedHeaders({
      secret,
      rawBody,
      challengeToken: 'wrong-challenge-token-0000',
      microTimestamp: getMicroTimestamp(),
      salt: generateSalt()
    });
    const badChallengeRes = await client.put(`/api/transactions/${txId}`, rawBody, { headers: badChallengeHeaders });
    recordTest('Negative: Incorrect challenge token rejected (HTTP 401)', badChallengeRes.status === 401, {
      status: badChallengeRes.status,
      error: badChallengeRes.data?.error
    });

    // 8. Negative Test: Missing authentication headers
    const missingRes = await client.put(`/api/transactions/${txId}`, rawBody, {
      headers: { 'Content-Type': 'application/json' }
    });
    recordTest('Negative: Missing auth headers rejected (HTTP 401)', missingRes.status === 401, {
      status: missingRes.status,
      missing: missingRes.data?.missing
    });

    // 9. Negative Test: Reused nonce/salt with brand new valid signature
    const reusedNonceHeaders = buildSignedHeaders({
      secret,
      rawBody,
      challengeToken,
      microTimestamp: getMicroTimestamp(),
      salt // intentionally reusing salt from first PUT
    });
    const reusedNonceRes = await client.put(`/api/transactions/${txId}`, rawBody, { headers: reusedNonceHeaders });
    recordTest('Negative: Reused nonce/salt rejected (HTTP 409)', reusedNonceRes.status === 409, {
      status: reusedNonceRes.status,
      code: reusedNonceRes.data?.code
    });

    // 10. Negative Test: Concurrent replay race (5 identical PUTs simultaneously)
    const createRaceRes = await client.post('/api/transactions', { amount: 500, currency: 'USD' });
    const raceTxId = createRaceRes.headers['x-transaction-id'];
    const raceChallenge = createRaceRes.data.challengeToken;
    const raceBody = JSON.stringify({ amount: 550, status: 'SETTLED' });
    const raceHeaders = buildSignedHeaders({
      secret,
      rawBody: raceBody,
      challengeToken: raceChallenge,
      microTimestamp: getMicroTimestamp(),
      salt: generateSalt()
    });
    const concurrentResponses = await Promise.all(
      Array.from({ length: 5 }, () => client.put(`/api/transactions/${raceTxId}`, raceBody, { headers: raceHeaders }))
    );
    const statuses = concurrentResponses.map((r) => r.status);
    const okCount = statuses.filter((s) => s === 200).length;
    const conflictCount = statuses.filter((s) => s === 409).length;
    recordTest(
      'Negative: Concurrent replay race allows exactly 1 success and rejects 4 (HTTP 409)',
      okCount === 1 && conflictCount === 4,
      { statuses, okCount, conflictCount }
    );

    // 11. Negative Test: Malformed JSON request body
    const malformedRes = await client.put(`/api/transactions/${txId}`, '{"brokenJson":', {
      headers: { ...signedHeaders, 'Content-Type': 'application/json' }
    });
    recordTest('Negative: Malformed request body rejected (HTTP 400)', malformedRes.status === 400, {
      status: malformedRes.status,
      error: malformedRes.data?.error
    });
  } finally {
    await server.stop();
  }

  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;
  const report = {
    suite: 'Q2-API-Replay-Testing',
    timestamp: new Date().toISOString(),
    durationMs: Date.now() - startAll,
    totalTests: results.length,
    passed: passedCount,
    failed: failedCount,
    results
  };

  fs.mkdirSync(REPORT_DIR, { recursive: true });
  fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2));

  logger.divider('Q2 Summary Report');
  logger.info(`Passed: ${passedCount}/${results.length} | Failed: ${failedCount} | Duration: ${report.durationMs}ms`);
  logger.info(`JSON report written to ${REPORT_FILE}`);

  if (failedCount > 0) {
    process.exitCode = 1;
  }
}

runSuite().catch((err) => {
  logger.error('Q2 test suite crashed', { error: err.message });
  process.exit(1);
});
