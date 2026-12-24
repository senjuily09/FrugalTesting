import crypto from 'node:crypto';

/**
 * Canonical HMAC-SHA512 Signing Format:
 *
 *   canonical = `${rawBody}|${microTimestamp}|${salt}|${challengeToken}`
 *   X-Frugal-Mac = HMAC-SHA512(sharedSecret, canonical).hex()
 *
 * Using raw request body bytes ensures whitespace/key-ordering mutations
 * invalidate the signature immediately.
 */

export function generateChallengeToken() {
  return crypto.randomBytes(24).toString('hex');
}

export function generateSalt() {
  return crypto.randomBytes(16).toString('hex');
}

/**
 * Returns a localized microsecond-precision timestamp string (epoch milliseconds + hrtime sub-ms digits).
 */
export function getMicroTimestamp() {
  const ms = Date.now();
  const subMs = String(process.hrtime.bigint() % 1_000_000n).slice(0, 3).padStart(3, '0');
  return `${ms}${subMs}`;
}

export function parseMicroTimestampToMs(microTs) {
  if (typeof microTs !== 'string' || !/^\d{16}$/.test(microTs)) {
    return NaN;
  }
  return Number(microTs.slice(0, 13));
}

export function buildCanonicalPayload({ rawBody, microTimestamp, salt, challengeToken }) {
  return `${rawBody}|${microTimestamp}|${salt}|${challengeToken}`;
}

export function computeHmacSha512({ secret, rawBody, microTimestamp, salt, challengeToken }) {
  const canonical = buildCanonicalPayload({ rawBody, microTimestamp, salt, challengeToken });
  return crypto.createHmac('sha512', secret).update(canonical, 'utf8').digest('hex');
}

/**
 * Constant-time signature verification preventing timing side-channel leaks.
 */
export function verifyHmacSha512({ secret, rawBody, microTimestamp, salt, challengeToken, providedMac }) {
  if (typeof providedMac !== 'string' || !/^[0-9a-f]{128}$/i.test(providedMac)) {
    return false;
  }
  const expectedMac = computeHmacSha512({ secret, rawBody, microTimestamp, salt, challengeToken });
  const a = Buffer.from(expectedMac, 'hex');
  const b = Buffer.from(providedMac, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/**
 * Computes SHA-256 hash chain digest linking previous transaction state to the new update.
 */
export function computeChainHash(previousHash, payloadRaw, signature) {
  return crypto
    .createHash('sha256')
    .update(`${previousHash}|${payloadRaw}|${signature}`, 'utf8')
    .digest('hex');
}
