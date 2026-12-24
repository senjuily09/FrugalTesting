/**
 * Client-side HTML5 Canvas real-time renderer with strict payload validation
 * and structured exception boundary recovery.
 */

const canvas = document.getElementById('telemetry-canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });

const ui = {
  badge: document.getElementById('state-badge'),
  banner: document.getElementById('exception-banner'),
  bannerMsg: document.getElementById('exception-message'),
  statState: document.getElementById('stat-state'),
  statWs: document.getElementById('stat-ws'),
  statSeq: document.getElementById('stat-seq'),
  statCoords: document.getElementById('stat-coords'),
  statBalance: document.getElementById('stat-balance'),
  statHovered: document.getElementById('stat-hovered'),
  statDrag: document.getElementById('stat-drag'),
  statClicks: document.getElementById('stat-clicks'),
  statValid: document.getElementById('stat-valid'),
  statRejected: document.getElementById('stat-rejected'),
  statOoo: document.getElementById('stat-ooo'),
  statDelay: document.getElementById('stat-delay'),
  eventLog: document.getElementById('event-log')
};

const appState = {
  phase: 'LOADING', // LOADING | ACTIVE | ERROR_BOUNDARY
  wsStatus: 'CONNECTING',
  seq: 0,
  lastSeq: 0,
  targetX: 400,
  targetY: 225,
  targetRadius: 28,
  dragOffsetX: 0,
  dragOffsetY: 0,
  balance: 0,
  isHovered: false,
  isDragging: false,
  dragStartPointerX: 0,
  dragStartOffsetX: 0,
  lastDragDeltaX: 0,
  clickCount: 0,
  clickRipple: 0,
  validPackets: 0,
  rejectedPackets: 0,
  outOfOrderPackets: 0,
  lastDelayMs: 0,
  lastError: null,
  lastValidTimestamp: 0,
  errorHistory: [],
  interactions: []
};

// Expose read-only telemetry snapshot for post-action test verification
// (NOT used for canvas readiness; readiness is strictly read from canvas pixels)
window.__CANVAS_TELEMETRY__ = () => ({
  phase: appState.phase,
  wsStatus: appState.wsStatus,
  seq: appState.seq,
  targetX: Math.round(appState.targetX + appState.dragOffsetX),
  targetY: Math.round(appState.targetY + appState.dragOffsetY),
  baseTargetX: appState.targetX,
  baseTargetY: appState.targetY,
  balance: appState.balance,
  isHovered: appState.isHovered,
  isDragging: appState.isDragging,
  lastDragDeltaX: appState.lastDragDeltaX,
  dragOffsetX: appState.dragOffsetX,
  clickCount: appState.clickCount,
  validPackets: appState.validPackets,
  rejectedPackets: appState.rejectedPackets,
  outOfOrderPackets: appState.outOfOrderPackets,
  lastError: appState.lastError,
  errorCount: appState.errorHistory.length
});

function appendLog(text, kind = 'info') {
  const li = document.createElement('li');
  const time = new Date().toISOString().slice(11, 23);
  li.textContent = `[${time}] ${text}`;
  if (kind === 'warn') li.className = 'log-warn';
  if (kind === 'err') li.className = 'log-err';
  if (kind === 'ok') li.className = 'log-ok';
  ui.eventLog.prepend(li);
  while (ui.eventLog.children.length > 40) {
    ui.eventLog.removeChild(ui.eventLog.lastChild);
  }
}

function updateUI() {
  ui.statState.textContent = appState.phase;
  ui.statWs.textContent = appState.wsStatus;
  ui.statSeq.textContent = String(appState.seq);
  const drawX = Math.round(appState.targetX + appState.dragOffsetX);
  const drawY = Math.round(appState.targetY + appState.dragOffsetY);
  ui.statCoords.textContent = appState.phase === 'LOADING' ? '-- , --' : `${drawX} , ${drawY}`;
  ui.statBalance.textContent = appState.phase === 'LOADING' ? '--' : `$${appState.balance.toLocaleString()}`;
  ui.statHovered.textContent = String(appState.isHovered);
  ui.statDrag.textContent = `${Math.round(appState.lastDragDeltaX)} px`;
  ui.statClicks.textContent = String(appState.clickCount);
  ui.statValid.textContent = String(appState.validPackets);
  ui.statRejected.textContent = String(appState.rejectedPackets);
  ui.statOoo.textContent = String(appState.outOfOrderPackets);
  ui.statDelay.textContent = `${appState.lastDelayMs} ms`;

  ui.badge.textContent = appState.phase;
  ui.badge.className = 'badge ' + (
    appState.phase === 'ACTIVE'
      ? 'badge-active'
      : appState.phase === 'ERROR_BOUNDARY'
        ? 'badge-error'
        : 'badge-loading'
  );

  if (appState.lastError) {
    ui.banner.classList.remove('hidden');
    ui.bannerMsg.textContent = appState.lastError;
  } else {
    ui.banner.classList.add('hidden');
  }
}

/**
 * Client-side strict validation boundary mirroring server constraints.
 */
function validateIncomingFrame(payload) {
  const errors = [];
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, errors: ['Frame must be a non-null JSON object'] };
  }

  const requiredInts = ['seq', 'timestamp', 'x', 'y', 'radius', 'balance'];
  for (const field of requiredInts) {
    if (!(field in payload) || payload[field] === undefined || payload[field] === null) {
      errors.push(`Missing or null numeric field '${field}'`);
      continue;
    }
    const v = payload[field];
    if (typeof v === 'string') {
      if (/e[+-]?\d+/i.test(v)) {
        errors.push(`Scientific notation rejected for '${field}': ${v}`);
      } else {
        errors.push(`Non-numeric string rejected for '${field}': ${v}`);
      }
      continue;
    }
    if (typeof v !== 'number' || !Number.isFinite(v)) {
      errors.push(`Non-finite value rejected for '${field}': ${String(v)}`);
      continue;
    }
    if (!Number.isInteger(v)) {
      errors.push(`Fractional value rejected where integer expected for '${field}': ${v}`);
    }
  }

  if (errors.length === 0) {
    if (payload.x < 40 || payload.x > canvas.width - 40) errors.push(`x out of bounds: ${payload.x}`);
    if (payload.y < 40 || payload.y > canvas.height - 40) errors.push(`y out of bounds: ${payload.y}`);
    if (payload.radius < 10 || payload.radius > 60) errors.push(`radius out of bounds: ${payload.radius}`);
  }

  return { valid: errors.length === 0, errors };
}

function triggerExceptionBoundary(reason) {
  appState.rejectedPackets += 1;
  appState.phase = 'ERROR_BOUNDARY';
  appState.lastError = reason;
  appState.errorHistory.push({ ts: Date.now(), reason });
  appendLog(`EXCEPTION BOUNDARY: ${reason}`, 'err');
  updateUI();
}

function handleServerMessage(rawData) {
  try {
    const payload = JSON.parse(rawData);

    if (payload.type === 'INIT' && payload.state === 'LOADING') {
      appState.phase = 'LOADING';
      appendLog('Server initialized stream in LOADING state');
      updateUI();
      return;
    }

    const validation = validateIncomingFrame(payload);
    if (!validation.valid) {
      triggerExceptionBoundary(validation.errors.join('; '));
      return;
    }

    // Track out-of-order frames
    if (payload.seq < appState.lastSeq) {
      appState.outOfOrderPackets += 1;
      appendLog(`Out-of-order frame detected: seq=${payload.seq} < lastSeq=${appState.lastSeq}`, 'warn');
    }

    const recovering = appState.phase === 'ERROR_BOUNDARY';
    appState.phase = 'ACTIVE';
    appState.lastError = null;
    appState.seq = payload.seq;
    appState.lastSeq = Math.max(appState.lastSeq, payload.seq);
    appState.targetX = payload.x;
    appState.targetY = payload.y;
    appState.targetRadius = payload.radius;
    appState.balance = payload.balance;
    appState.lastDelayMs = payload.fibDelayMs || Math.max(0, Date.now() - payload.timestamp);
    appState.validPackets += 1;
    appState.lastValidTimestamp = Date.now();

    if (recovering) {
      appendLog(`Recovered to ACTIVE on valid seq=${payload.seq}`, 'ok');
    }
    updateUI();
  } catch (err) {
    triggerExceptionBoundary(`JSON parse failure: ${err.message}`);
  }
}

// Rendering loop
function render() {
  const w = canvas.width;
  const h = canvas.height;

  if (appState.phase === 'LOADING') {
    // Explicit neutral gray loading state (R≈G≈B≈148..156) for pixel detection
    ctx.fillStyle = 'rgb(150, 152, 156)';
    ctx.fillRect(0, 0, w, h);

    ctx.fillStyle = 'rgb(120, 122, 126)';
    ctx.font = '600 22px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('LOADING STREAM TELEMETRY...', w / 2, h / 2);
  } else {
    // Active state: deep navy background with clear chromatic contrast vs loading gray
    ctx.fillStyle = appState.phase === 'ERROR_BOUNDARY' ? 'rgb(42, 18, 24)' : 'rgb(12, 24, 48)';
    ctx.fillRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.14)';
    ctx.lineWidth = 1;
    for (let gx = 0; gx < w; gx += 40) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, h);
      ctx.stroke();
    }
    for (let gy = 0; gy < h; gy += 40) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(w, gy);
      ctx.stroke();
    }

    // Active target position including user drag offset
    const cx = appState.targetX + appState.dragOffsetX;
    const cy = appState.targetY + appState.dragOffsetY;
    const r = appState.targetRadius;

    // Click ripple animation
    if (appState.clickRipple > 0) {
      ctx.beginPath();
      ctx.arc(cx, cy, r + (1 - appState.clickRipple) * 36, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(56, 189, 248, ${appState.clickRipple})`;
      ctx.lineWidth = 3;
      ctx.stroke();
      appState.clickRipple = Math.max(0, appState.clickRipple - 0.04);
    }

    // Target fill color reflects interaction state
    let fillColor = 'rgb(16, 185, 129)'; // emerald green active target
    let ringColor = 'rgb(110, 231, 183)';
    if (appState.isDragging) {
      fillColor = 'rgb(168, 85, 247)'; // purple while dragging
      ringColor = 'rgb(216, 180, 254)';
    } else if (appState.isHovered) {
      fillColor = 'rgb(245, 158, 11)'; // amber on hover
      ringColor = 'rgb(253, 230, 138)';
    }

    // Outer target body
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = fillColor;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = ringColor;
    ctx.stroke();

    // Inner crosshair dot
    ctx.beginPath();
    ctx.arc(cx, cy, 5, 0, Math.PI * 2);
    ctx.fillStyle = '#0f172a';
    ctx.fill();

    // Status text overlay
    ctx.fillStyle = '#e2e8f0';
    ctx.font = '600 13px monospace';
    ctx.textAlign = 'left';
    ctx.fillText(
      `STATE=${appState.phase}  SEQ=${appState.seq}  BAL=$${appState.balance}  POS=(${Math.round(cx)},${Math.round(cy)})  CLICKS=${appState.clickCount}`,
      14,
      24
    );
  }

  requestAnimationFrame(render);
}

// Pointer interaction helpers
function getCanvasPoint(evt) {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;
  return {
    x: (evt.clientX - rect.left) * scaleX,
    y: (evt.clientY - rect.top) * scaleY
  };
}

function isInsideTarget(px, py) {
  const cx = appState.targetX + appState.dragOffsetX;
  const cy = appState.targetY + appState.dragOffsetY;
  const dx = px - cx;
  const dy = py - cy;
  return Math.hypot(dx, dy) <= appState.targetRadius + 8;
}

canvas.addEventListener('pointermove', (evt) => {
  const pt = getCanvasPoint(evt);
  if (appState.isDragging) {
    const deltaX = pt.x - appState.dragStartPointerX;
    appState.dragOffsetX = appState.dragStartOffsetX + deltaX;
    appState.lastDragDeltaX = Math.round(deltaX);
    updateUI();
    return;
  }
  const hit = appState.phase !== 'LOADING' && isInsideTarget(pt.x, pt.y);
  if (hit !== appState.isHovered) {
    appState.isHovered = hit;
    if (hit) appendLog(`Target hovered at (${Math.round(pt.x)}, ${Math.round(pt.y)})`, 'ok');
    updateUI();
  }
});

canvas.addEventListener('pointerdown', (evt) => {
  const pt = getCanvasPoint(evt);
  if (appState.phase !== 'LOADING' && isInsideTarget(pt.x, pt.y)) {
    appState.isDragging = true;
    appState.dragStartPointerX = pt.x;
    appState.dragStartOffsetX = appState.dragOffsetX;
    appendLog(`Drag started at (${Math.round(pt.x)}, ${Math.round(pt.y)})`);
    updateUI();
  }
});

window.addEventListener('pointerup', (evt) => {
  if (!appState.isDragging) return;
  const pt = getCanvasPoint(evt);
  const deltaX = Math.round(pt.x - appState.dragStartPointerX);
  appState.isDragging = false;
  if (Math.abs(deltaX) >= 1) {
    appState.lastDragDeltaX = deltaX;
    appendLog(`Drag ended (deltaX=${deltaX}px)`, 'ok');
    sendWsControl({
      type: 'TARGET_INTERACTION',
      action: 'drag',
      seq: appState.seq,
      x: Math.round(appState.targetX + appState.dragOffsetX),
      y: Math.round(appState.targetY + appState.dragOffsetY),
      dragDeltaX: deltaX
    });
  }
  updateUI();
});

canvas.addEventListener('click', (evt) => {
  const pt = getCanvasPoint(evt);
  if (appState.phase !== 'LOADING' && isInsideTarget(pt.x, pt.y)) {
    appState.clickCount += 1;
    appState.clickRipple = 1.0;
    appendLog(`Target clicked (#${appState.clickCount}) at (${Math.round(pt.x)}, ${Math.round(pt.y)})`, 'ok');
    sendWsControl({
      type: 'TARGET_INTERACTION',
      action: 'click',
      seq: appState.seq,
      x: Math.round(pt.x),
      y: Math.round(pt.y)
    });
    updateUI();
  }
});

// WebSocket lifecycle
let socket = null;
function sendWsControl(msg) {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(msg));
  }
}

function connectWebSocket() {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${protocol}//${location.host}/ws`;
  socket = new WebSocket(wsUrl);

  socket.addEventListener('open', () => {
    appState.wsStatus = 'OPEN';
    appendLog(`WebSocket connected to ${wsUrl}`, 'ok');
    updateUI();
  });

  socket.addEventListener('message', (event) => {
    handleServerMessage(event.data);
  });

  socket.addEventListener('close', () => {
    appState.wsStatus = 'CLOSED';
    appendLog('WebSocket connection closed', 'warn');
    updateUI();
  });

  socket.addEventListener('error', () => {
    appState.wsStatus = 'ERROR';
    appendLog('WebSocket encountered an error', 'err');
    updateUI();
  });
}

// Control buttons
document.getElementById('btn-corrupt-sci').addEventListener('click', () => {
  sendWsControl({ type: 'INJECT_CORRUPTION', kind: 'scientific' });
});
document.getElementById('btn-corrupt-float').addEventListener('click', () => {
  sendWsControl({ type: 'INJECT_CORRUPTION', kind: 'float' });
});
document.getElementById('btn-corrupt-nan').addEventListener('click', () => {
  sendWsControl({ type: 'INJECT_CORRUPTION', kind: 'nan' });
});
document.getElementById('btn-corrupt-inf').addEventListener('click', () => {
  sendWsControl({ type: 'INJECT_CORRUPTION', kind: 'infinity' });
});

let oooToggle = false;
document.getElementById('btn-toggle-ooo').addEventListener('click', () => {
  oooToggle = !oooToggle;
  sendWsControl({ type: 'SET_OUT_OF_ORDER', enabled: oooToggle });
  appendLog(`Out-of-order mode set to ${oooToggle}`, 'warn');
});

document.getElementById('btn-reset').addEventListener('click', async () => {
  appState.dragOffsetX = 0;
  appState.dragOffsetY = 0;
  appState.lastDragDeltaX = 0;
  appState.clickCount = 0;
  appState.lastError = null;
  await fetch('/api/reset', { method: 'POST' });
  appendLog('Stream and local target offset reset');
  updateUI();
});

updateUI();
render();
connectWebSocket();
