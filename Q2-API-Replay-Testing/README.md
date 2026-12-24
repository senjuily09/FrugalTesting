# Q2 – Cryptographic Replay Testing, Stateful Nonces & Hash-Chain API Chaining

Local Express.js API security sandbox implementing HMAC-SHA512 request signing, atomic stateful replay protection, and automated negative/race-condition testing.

## Canonical Signing Format

```text
canonical = `${rawBody}|${microTimestamp}|${salt}|${challengeToken}`
X-Frugal-Mac = HMAC-SHA512(HMAC_SECRET, canonical).hex()
```

### Required Headers for `PUT /api/transactions/:id`

- `X-Frugal-Mac`: 128-char hex HMAC-SHA512 signature
- `X-Frugal-Timestamp`: 16-digit localized microsecond timestamp
- `X-Frugal-Salt`: unique single-use nonce/salt
- `X-Challenge-Token`: server-issued challenge from `POST /api/transactions`

### Replay Rejection Status Codes

- **HTTP 409 Conflict**: duplicate signature replay, reused nonce/salt, or concurrent replay race
- **HTTP 401 Unauthorized**: missing headers, invalid signature, wrong challenge token, or expired timestamp
- **HTTP 400 Bad Request**: malformed JSON or invalid payload fields

## Running Q2

```bash
# Start server on http://localhost:3102
npm run start

# Run automated replay & negative security suite
npm test
```

## Production Note

The in-memory `ReplayProtectionStore` relies on Node.js's synchronous event-loop execution for single-node atomicity. In multi-node production deployments, replace it with atomic Redis `SET ... NX EX` keys or a PostgreSQL unique constraint on `(transaction_id, salt)` and `mac_digest`.
