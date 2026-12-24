# Frugal Testing – AI-Native Software Engineer Intern Assignment (Section A)

Complete, production-quality, locally runnable implementation of **Section A (Q1, Q2, and Q3)** built with Node.js (ES Modules), Express.js, WebSockets (`ws`), Playwright, Axios, Node.js Crypto, HTML5 Canvas, and CSS3.

---

## 1. Project Overview

| Module | Topic | Default Port | Points |
| :--- | :--- | :--- | :--- |
| **Q1** (`Q1-Canvas-Automation`) | Dynamic HTML5 Canvas State Drifts, Fibonacci WebSocket Latency & Asynchronous Race Interceptions | `http://localhost:3101` (`ws://localhost:3101/ws`) | 15 |
| **Q2** (`Q2-API-Replay-Testing`) | Cryptographic Replay Testing (HMAC-SHA512), Stateful Nonces & Hash-Chain API Chaining | `http://localhost:3102` | 4 |
| **Q3** (`Q3-Shadow-DOM`) | Sealed Closed-Boundary Shadow DOM Pathfinding, Accessibility Tree Inspection & Expert CoT Agent Prompt | `http://localhost:3103` | 1 |

All local servers bind strictly to `127.0.0.1` (`localhost`). No external targets or real payment gateways are contacted.

---

## 2. Technology Stack

- **Runtime:** Node.js (ES Modules, v20+; tested on v22)
- **Web/API Server:** Express.js
- **Real-Time Streaming:** `ws` (WebSocket server)
- **Browser Automation & Interception:** Playwright (Chromium)
- **HTTP Client:** Axios
- **Cryptography:** Node.js built-in `crypto` (HMAC-SHA512, `timingSafeEqual`, CSPRNG)
- **Frontend:** HTML5 Canvas, Web Components (Open & Closed Shadow DOM), CSS3
- **Package Manager:** npm workspaces

---

## 3. Project Structure

```text
FrugalTesting/
├── Q1-Canvas-Automation/
│   ├── server/
│   │   ├── server.js
│   │   └── websocket.js
│   ├── public/
│   │   ├── index.html
│   │   ├── style.css
│   │   └── canvas.js
│   ├── tests/
│   │   ├── canvas.spec.js
│   │   ├── pixel-detector.js
│   │   └── network-interceptor.js
│   ├── package.json
│   └── README.md
│
├── Q2-API-Replay-Testing/
│   ├── server/
│   │   ├── server.js
│   │   ├── routes.js
│   │   ├── auth.js
│   │   └── replay-protection.js
│   ├── tests/
│   │   └── replay.spec.js
│   ├── .env.example
│   ├── package.json
│   └── README.md
│
├── Q3-Shadow-DOM/
│   ├── public/
│   │   ├── index.html
│   │   ├── components.js
│   │   └── style.css
│   ├── scripts/
│   │   └── accessibility-inspection.js
│   ├── prompts/
│   │   └── shadow-dom-agent-prompt.md
│   ├── documentation/
│   │   └── architecture.md
│   ├── server.js
│   ├── package.json
│   └── README.md
│
├── shared/
│   └── logger.js
├── package.json
├── .gitignore
└── README.md
```

---

## 4. Prerequisites

- Node.js `>= 20.0.0`
- npm `>= 10.0.0`
- Chromium browser installed via Playwright (`npx playwright install chromium`)

---

## 5. Installation Instructions

From the project root directory:

```bash
npm install
npx playwright install chromium
```

---

## 6. Environment Configuration

Copy `.env.example` in `Q2-API-Replay-Testing` if you wish to customize the HMAC shared secret or server port:

```bash
cp Q2-API-Replay-Testing/.env.example Q2-API-Replay-Testing/.env
```

Never commit real secrets to source control. `.env` is ignored via `.gitignore`.

---

## 7. Starting Each Server Independently

```bash
# Q1: HTML5 Canvas + WebSocket server (http://localhost:3101)
npm run start:q1

# Q2: Cryptographic API Replay server (http://localhost:3102)
npm run start:q2

# Q3: Shadow DOM Payment Portal demo server (http://localhost:3103)
npm run start:q3
```

---

## 8. Running Automated Test Suites

Each module's test script automatically spins up its own ephemeral local server (if needed) on its dedicated localhost port and cleans up after execution.

```bash
# Run Q1 Playwright Canvas + WebSocket + Race + Corruption suite
npm run test:q1

# Run Q2 HMAC-SHA512 + Replay Attack (<=150 ms) + Negative suite
npm run test:q2

# Run Q3 Accessibility Tree inspection + Shadow DOM boundary verification
npm run test:q3
```

---

## 9. Expected Outputs

- **Q1:** Terminal report showing WebSocket connection, Fibonacci latency progression (`1000, 1000, 2000, 3000, 5000, 8000, 8000... ms`), pixel-state transition (`LOADING` gray → `ACTIVE` emerald/cyan), `Hover → Drag 15px X → Click` timings within the 30–100 ms window (honestly reported), corrupted payload rejection tests (`1e+7`, float, `NaN`, `Infinity`, `null`, missing fields), and JSON report saved to `Q1-Canvas-Automation/reports/q1-report.json`.
- **Q2:** Terminal report showing `POST /api/transactions` creation, transaction ID header extraction, challenge token generation, canonical HMAC-SHA512 signing (secret redacted), first `PUT` HTTP 200, immediate replay `PUT` within 150 ms returning HTTP 409 Conflict, and all negative tests (expired timestamp, bad signature, wrong challenge, missing headers, reused nonce, concurrent replay race, malformed body). JSON report saved to `Q2-API-Replay-Testing/reports/q2-report.json`.
- **Q3:** Terminal report showing randomized CSS classes on reload, standard DOM inability to pierce the `closed` Shadow DOM host, accessibility tree extraction using Playwright semantic roles/names/descriptions/states, disabled/alert region checks, and JSON report saved to `Q3-Shadow-DOM/reports/q3-report.json`.

---

## 10. Troubleshooting

- **Port already in use:** Override with `PORT=<port>` or stop any leftover Node server process listening on `3101`, `3102`, or `3103`.
- **Playwright Chromium missing:** Run `npx playwright install chromium` from the project root.
- **Timing threshold warning in Q1:** Heavy CPU load on shared runners can push chained mouse actions slightly above 100 ms. The test suite reports exact measured durations honestly and never fabricates passing timings.

See the individual README files inside `Q1-Canvas-Automation/`, `Q2-API-Replay-Testing/`, and `Q3-Shadow-DOM/` for deep-dive documentation.
