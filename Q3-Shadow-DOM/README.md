# Q3 – Sealed Closed-Boundary Shadow DOM Pathfinding & Accessibility Tree Refactoring

Mock enterprise payment portal demonstrating nested Open & Closed Shadow DOM encapsulation, cryptographically randomized CSS class names on every reload, Playwright accessibility-tree inspection, and an expert Chain-of-Thought (CoT) AI agent system prompt.

## Running Q3

```bash
# Start local demo portal on http://localhost:3103
npm run start

# Run Playwright Shadow DOM & Accessibility Tree inspection
npm run inspect
```

## Key Deliverables

| File | Description |
| :--- | :--- |
| `public/index.html`, `style.css`, `components.js` | Nested Web Components (`<enterprise-portal>`, `<payment-terminal>`, `<closed-security-shell>`, `<security-sandbox>`, `<authorization-panel>`) |
| `scripts/accessibility-inspection.js` | Verifies class randomization, closed-boundary `shadowRoot === null`, ARIA roles/names/states, and live alert region |
| `prompts/shadow-dom-agent-prompt.md` | Expert CoT system prompt enforcing accessibility-only reasoning and strict safety guardrails |
| `documentation/architecture.md` | Architectural guide explaining Shadow DOM encapsulation, CSS fragility, and Playwright/OS accessibility tree limits |
