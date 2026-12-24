/**
 * Mock Enterprise Payment Portal built with nested Open & Closed Shadow DOM
 * Web Components and CSS classes randomized on every page reload.
 *
 * NOTE: The <closed-security-shell> component uses attachShadow({ mode: 'closed' }).
 * Standard page JavaScript CANNOT retrieve its shadowRoot (el.shadowRoot === null).
 * No fake bypasses are used here; this accurately demonstrates browser encapsulation.
 */

function randomClass(prefix = 'cls') {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${prefix}_${hex}`;
}

// 1. Authorization Panel (Open Shadow DOM)
class AuthorizationPanel extends HTMLElement {
  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });
    this.authorizedCount = 0;
  }

  connectedCallback() {
    const panelCls = randomClass('auth');
    const primaryBtnCls = randomClass('btn');
    const disabledBtnCls = randomClass('dis');
    const statusCls = randomClass('stat');

    this.root.innerHTML = `
      <style>
        .${panelCls} {
          border: 1px solid #10b981;
          background: rgba(16, 185, 129, 0.08);
          border-radius: 8px;
          padding: 14px;
          margin-top: 12px;
        }
        h4 { color: #6ee7b7; margin: 0 0 8px 0; font-size: 0.95rem; }
        p { color: #cbd5e1; font-size: 0.82rem; margin: 0 0 10px 0; }
        .${primaryBtnCls} {
          background: #10b981; color: #052e16; border: none; border-radius: 6px;
          padding: 8px 14px; font-weight: 700; cursor: pointer; margin-right: 8px;
        }
        .${disabledBtnCls} {
          background: #475569; color: #94a3b8; border: none; border-radius: 6px;
          padding: 8px 14px; font-weight: 600; cursor: not-allowed;
        }
        .${statusCls} {
          margin-top: 10px; font-size: 0.82rem; color: #a7f3d0; font-family: monospace;
        }
      </style>
      <section class="${panelCls}" role="region" aria-label="Final Authorization Controls">
        <h4>Authorization Panel (Open Shadow DOM)</h4>
        <p id="auth-desc">Simulated mock authorization control. No real financial transaction is executed.</p>
        <button
          type="button"
          class="${primaryBtnCls}"
          aria-label="Authorize Mock Payment"
          aria-describedby="auth-desc"
          data-generated-class="${primaryBtnCls}"
        >Authorize Mock Payment</button>
        <button
          type="button"
          class="${disabledBtnCls}"
          aria-label="Emergency Wire Override"
          aria-disabled="true"
          disabled
        >Emergency Wire Override (Disabled)</button>
        <div class="${statusCls}" role="status" aria-live="polite">Status: Awaiting review (0 mock approvals)</div>
      </section>
    `;

    const btn = this.root.querySelector(`.${primaryBtnCls}`);
    const status = this.root.querySelector(`.${statusCls}`);
    btn.addEventListener('click', () => {
      this.authorizedCount += 1;
      status.textContent = `Status: Mock authorization recorded (${this.authorizedCount} simulated approvals)`;
    });
  }
}

// 2. Security Sandbox (Nested Open Shadow DOM with alert live region)
class SecuritySandbox extends HTMLElement {
  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });
  }

  connectedCallback() {
    const boxCls = randomClass('sbx');
    const alertCls = randomClass('alrt');

    this.root.innerHTML = `
      <style>
        .${boxCls} {
          border: 1px dashed #38bdf8;
          background: rgba(56, 189, 248, 0.06);
          border-radius: 8px;
          padding: 14px;
          margin-top: 12px;
        }
        h3 { color: #7dd3fc; margin: 0 0 8px 0; font-size: 0.98rem; }
        .${alertCls} {
          background: rgba(245, 158, 11, 0.14);
          border: 1px solid #f59e0b;
          color: #fde68a;
          border-radius: 6px;
          padding: 8px 10px;
          font-size: 0.82rem;
          margin-bottom: 10px;
        }
      </style>
      <div class="${boxCls}" role="group" aria-label="Security Sandbox Layer">
        <h3>Security Sandbox (Nested Open Shadow DOM)</h3>
        <div class="${alertCls}" role="alert" aria-live="assertive">
          Security Advisory: Verify target identity semantically before invoking authorization controls.
        </div>
        <authorization-panel></authorization-panel>
      </div>
    `;
  }
}

// 3. Closed Security Shell (Sealed CLOSED Shadow DOM!)
class ClosedSecurityShell extends HTMLElement {
  constructor() {
    super();
    // Sealed closed shadow root: external page JS receives null from element.shadowRoot
    const closedRoot = this.attachShadow({ mode: 'closed' });
    const shellCls = randomClass('sealed');
    const badgeCls = randomClass('lock');
    const secretBtnCls = randomClass('cbtn');

    closedRoot.innerHTML = `
      <style>
        .${shellCls} {
          border: 2px solid #ef4444;
          background: rgba(239, 68, 68, 0.08);
          border-radius: 8px;
          padding: 14px;
          margin-top: 12px;
        }
        .${badgeCls} {
          display: inline-block;
          font-size: 0.72rem;
          font-weight: 700;
          color: #fca5a5;
          background: rgba(239, 68, 68, 0.2);
          border: 1px solid #ef4444;
          padding: 2px 8px;
          border-radius: 4px;
          margin-bottom: 8px;
        }
        p { color: #fecaca; font-size: 0.82rem; margin: 0 0 10px 0; }
        .${secretBtnCls} {
          background: #b91c1c; color: #fff; border: none; border-radius: 6px;
          padding: 8px 12px; font-weight: 600; cursor: pointer;
        }
      </style>
      <section class="${shellCls}" role="region" aria-label="Sealed Closed Security Boundary">
        <span class="${badgeCls}">MODE: CLOSED SHADOW DOM</span>
        <p>Standard DOM traversal (<code>element.shadowRoot</code>) returns <strong>null</strong> for this component.</p>
        <button
          type="button"
          class="${secretBtnCls}"
          aria-label="Inspect Sealed Security Notice"
        >Inspect Sealed Security Notice</button>
        <p role="status" aria-live="polite" style="margin-top:8px; color:#fda4af;" class="notice-out">Sealed boundary active.</p>
      </section>
    `;

    const btn = closedRoot.querySelector(`.${secretBtnCls}`);
    const out = closedRoot.querySelector('.notice-out');
    btn.addEventListener('click', () => {
      out.textContent = 'Closed Shadow DOM button activated via accessible interaction.';
    });
  }
}

// 4. Payment Terminal (Open Shadow DOM)
class PaymentTerminal extends HTMLElement {
  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });
  }

  connectedCallback() {
    const termCls = randomClass('term');
    const rowCls = randomClass('row');

    this.root.innerHTML = `
      <style>
        .${termCls} {
          border: 1px solid #475569;
          background: #0f172a;
          border-radius: 10px;
          padding: 16px;
          margin-top: 12px;
        }
        h2 { color: #f8fafc; font-size: 1.05rem; margin: 0 0 10px 0; }
        .${rowCls} {
          display: flex; gap: 16px; font-size: 0.85rem; color: #cbd5e1; margin-bottom: 10px;
        }
      </style>
      <section class="${termCls}" role="region" aria-label="Payment Terminal Component">
        <h2>Payment Terminal (Open Shadow DOM)</h2>
        <div class="${rowCls}">
          <span>Merchant: <strong>Frugal Demo Corp</strong></span>
          <span>Amount: <strong>$100.00 (Mock)</strong></span>
          <span>CSS Hash: <code>${termCls}</code></span>
        </div>
        <closed-security-shell></closed-security-shell>
        <security-sandbox></security-sandbox>
      </section>
    `;
  }
}

// 5. Enterprise Portal (Top-level Open Shadow DOM)
class EnterprisePortal extends HTMLElement {
  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });
  }

  connectedCallback() {
    const wrapCls = randomClass('portal');

    this.root.innerHTML = `
      <style>
        .${wrapCls} {
          background: #1e293b;
          border: 1px solid #334155;
          border-radius: 12px;
          padding: 20px;
        }
        h2 { font-size: 1.15rem; margin: 0 0 6px 0; color: #e2e8f0; }
        p { color: #94a3b8; font-size: 0.84rem; margin: 0; }
      </style>
      <article class="${wrapCls}" role="region" aria-label="Enterprise Portal Shell">
        <h2>Enterprise Portal (Root Open Shadow DOM)</h2>
        <p>All inner component CSS class names regenerate cryptographically on every page reload (<code>${wrapCls}</code>).</p>
        <payment-terminal></payment-terminal>
      </article>
    `;
  }
}

customElements.define('authorization-panel', AuthorizationPanel);
customElements.define('security-sandbox', SecuritySandbox);
customElements.define('closed-security-shell', ClosedSecurityShell);
customElements.define('payment-terminal', PaymentTerminal);
customElements.define('enterprise-portal', EnterprisePortal);
