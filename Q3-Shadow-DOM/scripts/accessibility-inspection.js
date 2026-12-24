import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createQ3Server } from '../server.js';
import { createLogger } from '../../shared/logger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const logger = createLogger('Q3-INSPECT');

const REPORT_DIR = path.join(__dirname, '..', 'reports');
const REPORT_FILE = path.join(REPORT_DIR, 'q3-report.json');

async function inspectGeneratedClasses(page) {
  return page.evaluate(() => {
    const portal = document.querySelector('enterprise-portal');
    const portalClass = portal?.shadowRoot?.querySelector('article')?.className ?? null;
    const term = portal?.shadowRoot?.querySelector('payment-terminal');
    const termClass = term?.shadowRoot?.querySelector('section')?.className ?? null;
    const closedShell = term?.shadowRoot?.querySelector('closed-security-shell');
    const closedShadowRootAccessible = Boolean(closedShell?.shadowRoot);
    const sandbox = term?.shadowRoot?.querySelector('security-sandbox');
    const authPanel = sandbox?.shadowRoot?.querySelector('authorization-panel');
    const authBtnClass = authPanel?.shadowRoot?.querySelector('button')?.className ?? null;

    return {
      portalClass,
      termClass,
      closedShellFoundInOpenParent: Boolean(closedShell),
      closedShadowRootAccessible,
      authBtnClass
    };
  });
}

async function runInspection() {
  logger.divider('Q3: Shadow DOM Boundary & Accessibility Tree Inspection');
  const server = createQ3Server({ port: 0 });
  const { url } = await server.start();
  let browser;
  const checks = [];

  function record(name, passed, details = {}) {
    checks.push({ name, passed, details });
    if (passed) logger.pass(`PASS: ${name}`, details);
    else logger.error(`FAIL: ${name}`, details);
  }

  try {
    browser = await chromium.launch({ headless: true });
    const page = await browser.newPage();

    // Load #1
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    const load1 = await inspectGeneratedClasses(page);

    // Load #2 (verify randomized CSS class names)
    await page.reload({ waitUntil: 'domcontentloaded' });
    const load2 = await inspectGeneratedClasses(page);

    const classesChanged =
      load1.portalClass !== load2.portalClass &&
      load1.termClass !== load2.termClass &&
      load1.authBtnClass !== load2.authBtnClass;
    record('CSS class names randomize cryptographically on every page reload', classesChanged, { load1, load2 });

    // Confirm closed Shadow DOM is NOT inspectable via standard page JS
    record(
      'Standard DOM traversal cannot pierce closed Shadow DOM (shadowRoot === null)',
      load2.closedShellFoundInOpenParent && !load2.closedShadowRootAccessible,
      {
        closedShellFoundInOpenParent: load2.closedShellFoundInOpenParent,
        closedShadowRootAccessible: load2.closedShadowRootAccessible,
        explanation: 'Expected behavior: attachShadow({ mode: "closed" }) seals element.shadowRoot from page JS.'
      }
    );

    // Accessibility-based semantic role & state inspection via Playwright
    const authButton = page.getByRole('button', { name: 'Authorize Mock Payment' });
    const disabledButton = page.getByRole('button', { name: 'Emergency Wire Override' });
    const alertRegion = page.getByRole('alert');
    const ariaSnapshot = await page.locator('enterprise-portal').ariaSnapshot();

    const authEnabled = await authButton.isEnabled();
    const overrideDisabled = await disabledButton.isDisabled();
    const alertText = (await alertRegion.textContent())?.trim() ?? '';

    record('Accessible role locator finds Authorize Mock Payment button & checks enabled state', authEnabled, {
      role: 'button',
      accessibleName: 'Authorize Mock Payment',
      enabled: authEnabled
    });

    record('Accessible role locator confirms Emergency Wire Override is disabled', overrideDisabled, {
      role: 'button',
      accessibleName: 'Emergency Wire Override',
      disabled: overrideDisabled
    });

    record('ARIA alert live region is exposed and readable', alertText.includes('Security Advisory'), {
      role: 'alert',
      alertText
    });

    // Demonstrate safe interaction (NOTE: mock payment only — never executes real transactions)
    await authButton.click();
    const statusRegion = page.getByRole('status').filter({ hasText: 'Mock authorization recorded' });
    const statusText = (await statusRegion.textContent())?.trim() ?? '';
    record('Semantic button interaction updates aria-live status region', statusText.includes('1 simulated approvals'), {
      statusText
    });

    // Document OS Accessibility Tree limitation honestly
    logger.info('OS Accessibility Tree note: Playwright exposes ARIA snapshots and semantic locators via CDP, NOT raw OS-native nsIAccessible / UIA / NSAccessibility handles.');

    const report = {
      suite: 'Q3-Shadow-DOM',
      timestamp: new Date().toISOString(),
      totalChecks: checks.length,
      passed: checks.filter((c) => c.passed).length,
      failed: checks.filter((c) => !c.passed).length,
      checks,
      ariaSnapshot,
      limitations: [
        'Standard page JavaScript cannot inspect closed Shadow DOM roots (el.shadowRoot === null).',
        'Playwright exposes web-layer ARIA roles/names/states via CDP rather than raw OS-native nsIAccessible/UIA object pointers.',
        'Do not fabricate internal accessibility metadata that the browser engine does not expose.'
      ]
    };

    fs.mkdirSync(REPORT_DIR, { recursive: true });
    fs.writeFileSync(REPORT_FILE, JSON.stringify(report, null, 2));

    logger.divider('Q3 Summary Report');
    logger.info(`Passed: ${report.passed}/${report.totalChecks} | Failed: ${report.failed}`);
    logger.info(`JSON report written to ${REPORT_FILE}`);

    if (report.failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    if (browser) await browser.close();
    await server.stop();
  }
}

runInspection().catch((err) => {
  logger.error('Q3 inspection script failed', { error: err.message });
  process.exit(1);
});
