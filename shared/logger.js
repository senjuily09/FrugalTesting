/**
 * Shared structured logger utility for Frugal Testing Section A (Q1, Q2, Q3).
 * Never logs raw secrets or sensitive authentication credentials.
 */

const COLORS = {
  reset: '\x1b[0m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m'
};

const LEVEL_COLORS = {
  DEBUG: COLORS.dim,
  INFO: COLORS.cyan,
  PASS: COLORS.green,
  WARN: COLORS.yellow,
  ERROR: COLORS.red,
  ALERT: COLORS.magenta
};

const REDACTED_KEYS = new Set([
  'secret',
  'sharedsecret',
  'hmacsecret',
  'x-frugal-mac',
  'authorization',
  'password',
  'apikey',
  'api_key',
  'hmac_secret'
]);

/**
 * Recursively redacts sensitive keys from metadata objects before printing.
 * @param {unknown} value
 * @returns {unknown}
 */
export function sanitizeMeta(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) return value.map(sanitizeMeta);
  if (typeof value === 'object') {
    const out = {};
    for (const [key, val] of Object.entries(value)) {
      if (REDACTED_KEYS.has(key.toLowerCase())) {
        out[key] = '[REDACTED]';
      } else {
        out[key] = sanitizeMeta(val);
      }
    }
    return out;
  }
  return value;
}

/**
 * Creates a scoped logger instance with ISO timestamps and optional secret redaction.
 * @param {string} scope - Module identifier (e.g., 'Q1-SERVER', 'Q2-REPLAY', 'Q3-INSPECT')
 */
export function createLogger(scope) {
  const useColor = process.stdout.isTTY !== false;

  function emit(level, message, meta) {
    const ts = new Date().toISOString();
    const color = LEVEL_COLORS[level] || COLORS.reset;
    const prefix = useColor
      ? `${COLORS.dim}${ts}${COLORS.reset} ${color}[${level.padEnd(5)}]${COLORS.reset} ${COLORS.blue}[${scope}]${COLORS.reset}`
      : `${ts} [${level.padEnd(5)}] [${scope}]`;

    const suffix = meta !== undefined ? ` ${JSON.stringify(sanitizeMeta(meta))}` : '';
    const line = `${prefix} ${message}${suffix}`;

    if (level === 'ERROR' || level === 'ALERT') {
      console.error(line);
    } else {
      console.log(line);
    }
  }

  return {
    debug: (msg, meta) => emit('DEBUG', msg, meta),
    info: (msg, meta) => emit('INFO', msg, meta),
    pass: (msg, meta) => emit('PASS', msg, meta),
    warn: (msg, meta) => emit('WARN', msg, meta),
    error: (msg, meta) => emit('ERROR', msg, meta),
    alert: (msg, meta) => emit('ALERT', msg, meta),
    divider: (title = '') => {
      const bar = '='.repeat(68);
      console.log(title ? `\n${bar}\n  ${title}\n${bar}` : bar);
    }
  };
}
