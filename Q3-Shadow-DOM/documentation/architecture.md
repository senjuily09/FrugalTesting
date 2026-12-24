# Q3 Architecture: Sealed Closed-Boundary Shadow DOM & Accessibility Tree Refactoring

## 1. Why Closed Shadow DOM Is Difficult to Automate

When a custom element calls `this.attachShadow({ mode: 'closed' })`, the browser enforces strict JavaScript encapsulation:
- Calling `element.shadowRoot` from external page scripts always returns `null`.
- Standard DOM traversal APIs (`document.querySelector`, `TreeWalker`, XPath evaluation) cannot enter the closed shadow tree.
- Attempting to monkey-patch `Element.prototype.attachShadow` prior to page load is brittle, may violate CSP/security boundaries, and does not represent genuine black-box automation.

## 2. Why CSS Class-Based Automation Is Fragile

Modern frontend toolchains (CSS Modules, Tailwind JIT, styled-components, Emotion) and security-hardened portals generate obfuscated or randomized class names on builds or reloads (demonstrated in `public/components.js` using `crypto.getRandomValues`). Any locator depending on `.portal_a8f91c2b` or `.btn_4e21d9a0` fails immediately after regeneration.

## 3. Why Accessibility-Based Automation Is Superior

Even when CSS classes rotate and Shadow DOM boundaries are closed, **accessibility semantics remain stable** because assistive technologies (screen readers, voice navigation) require consistent exposure of:
- **Roles** (`region`, `group`, `button`, `alert`, `status`)
- **Accessible Names** (`aria-label`, visible labeling association)
- **Accessible Descriptions** (`aria-describedby`)
- **States** (`disabled`, `aria-disabled`, `expanded`, `aria-live`)

## 4. Limitations of Playwright & Browser Accessibility Interfaces

It is essential to be technically honest about platform boundaries:
- **Playwright Web Layer vs. OS Native Tree:** Playwright's `getByRole()` and `ariaSnapshot()` query Chromium's accessibility information through Chrome DevTools Protocol (CDP). They do **not** directly return OS-native handles such as Firefox/Gecko's `nsIAccessible` pointers, Windows UI Automation (`IUIAutomationElement`), or macOS `NSAccessibility` objects.
- **Unlabeled Closed Components:** If a closed Shadow DOM author omits accessible roles and names, the accessibility tree will lack semantic anchors—automation cannot infer intent safely without reporting missing metadata.

## 5. Recommended Engineering Architecture

```text
Application Web Components (Open & Closed Shadow DOM)
        │
        ▼  (Exposes stable ARIA roles, names, descriptions & live states)
Browser Accessibility Engine (AXTree)
        │
        ├──▶ OS Assistive APIs (UIA / NSAccessibility / AT-SPI2 / nsIAccessible)
        └──▶ Automation Adapter (Playwright getByRole / ariaSnapshot)
                │
                ▼
        AI Agent Reasoning Layer (CoT Prompt: prompts/shadow-dom-agent-prompt.md)
                │
                ├── Validates target uniqueness & state
                ├── Checks alert regions & safety guardrails
                └── Refuses honestly when metadata is missing
```
