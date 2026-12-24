/**
 * Atomic in-memory replay protection engine.
 *
 * Production Migration Note:
 * In a multi-node production cluster, replace the synchronous Map/Set checks below
 * with atomic Redis commands (`SET replay:mac:<mac> 1 NX EX <ttlSeconds>` and
 * `SET replay:nonce:<txId>:<salt> 1 NX EX <ttlSeconds>`) or a PostgreSQL table
 * with a UNIQUE constraint on `(transaction_id, salt)` and `mac_digest` inside
 * a serializable database transaction.
 */

export class ReplayProtectionStore {
  constructor(options = {}) {
    this.timestampToleranceMs = Number(options.timestampToleranceMs ?? process.env.TIMESTAMP_TOLERANCE_MS ?? 30000);
    this.acceptedMacs = new Map();       // mac -> { transactionId, acceptedAt }
    this.acceptedNonces = new Map();     // `${txId}:${salt}` -> { acceptedAt }
    this.inFlightKeys = new Set();       // synchronous reservation locks for concurrency safety
    this.rejectedReplays = 0;
  }

  /**
   * Validates timestamp freshness window (rejects stale/future timestamps).
   */
  isTimestampFresh(timestampMs, nowMs = Date.now()) {
    if (!Number.isFinite(timestampMs)) return false;
    return Math.abs(nowMs - timestampMs) <= this.timestampToleranceMs;
  }

  /**
   * Atomically checks and reserves both signature and (transactionId, salt) nonce.
   * Because Node.js executes synchronous blocks atomically on the event loop,
   * no two concurrent requests can both pass `acquire()`.
   */
  acquire(transactionId, mac, salt) {
    const nonceKey = `${transactionId}:${salt}`;
    const macKey = `mac:${mac}`;

    if (this.acceptedMacs.has(mac) || this.inFlightKeys.has(macKey)) {
      this.rejectedReplays += 1;
      return { ok: false, reason: 'DUPLICATE_SIGNATURE_REPLAY' };
    }
    if (this.acceptedNonces.has(nonceKey) || this.inFlightKeys.has(nonceKey)) {
      this.rejectedReplays += 1;
      return { ok: false, reason: 'REUSED_NONCE_REPLAY' };
    }

    this.inFlightKeys.add(macKey);
    this.inFlightKeys.add(nonceKey);
    return { ok: true, macKey, nonceKey };
  }

  commit(transactionId, mac, salt, reservation) {
    const now = Date.now();
    this.acceptedMacs.set(mac, { transactionId, acceptedAt: now });
    this.acceptedNonces.set(`${transactionId}:${salt}`, { acceptedAt: now });
    this.inFlightKeys.delete(reservation.macKey);
    this.inFlightKeys.delete(reservation.nonceKey);
  }

  rollback(reservation) {
    if (!reservation) return;
    this.inFlightKeys.delete(reservation.macKey);
    this.inFlightKeys.delete(reservation.nonceKey);
  }

  getStats() {
    return {
      acceptedMacCount: this.acceptedMacs.size,
      acceptedNonceCount: this.acceptedNonces.size,
      inFlightCount: this.inFlightKeys.size,
      rejectedReplays: this.rejectedReplays
    };
  }
}
