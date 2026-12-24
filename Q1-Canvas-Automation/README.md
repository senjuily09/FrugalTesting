# Q1 – Dynamic HTML5 Canvas State Drifts & Asynchronous Race Interceptions

Real-time HTML5 Canvas streaming application and Playwright automation framework implementing:
- Gray loading state → active state detection purely via Canvas pixel sampling and `requestAnimationFrame`
- WebSocket stream interception with Fibonacci progressive delays (`1000 ms × Fib(n)`, capped at `8000 ms`)
- Bounded in-flight delay tracking (no unbounded queues)
- Out-of-order message detection
- Circuit-breaker macro executing `Hover → Drag 15px X-axis → Click` and measuring against the 30–100 ms action window
- Strict server-side & client-side validation rejecting `float`, `1e+7`, `NaN`, `Infinity`, `null`, and missing numeric properties
- Graceful recovery after corrupted frames

## Running Q1

```bash
# Start server manually on http://localhost:3101 (ws://localhost:3101/ws)
npm run start

# Run automated Playwright test suite
npm test
```

## Key Files

| File | Responsibility |
| :--- | :--- |
| `server/server.js` | Express HTTP server (`127.0.0.1:3101`) & control API |
| `server/websocket.js` | WebSocket server, Fibonacci delay calculator, validator & corruption injector |
| `public/index.html`, `style.css`, `canvas.js` | HTML5 Canvas app, status panel, exception boundary & live event log |
| `tests/pixel-detector.js` | Reusable `requestAnimationFrame` + `getImageData()` pixel detector |
| `tests/network-interceptor.js` | Playwright `routeWebSocket` interceptor with bounded Fibonacci delaying |
| `tests/canvas.spec.js` | End-to-end automated suite generating `reports/q1-report.json` |
