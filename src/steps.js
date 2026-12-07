/**
 * Per-shot interaction steps.
 *
 * Most catalogued screenshots are not of a bare route - they show a dialog, an
 * open dropdown, selected rows or a filled-in field. A shot therefore carries a
 * short list of steps to run after navigating and before capturing.
 *
 * Steps are deliberately declarative so the whole shot definition stays data,
 * and so the same definition can be replayed in four languages: selectors are
 * test ids, never visible text, unless the shot opts into `textClick`.
 */

const DEFAULT_TIMEOUT = 10000;

/**
 * @typedef {object} Step
 * @property {string} [click]        selector to click
 * @property {string} [textClick]    click by accessible name (avoid: breaks per language)
 * @property {string} [hover]        selector to hover
 * @property {object} [fill]         {selector, text}
 * @property {object} [select]       {selector, option} - click trigger then a [role=menuitem]
 * @property {string} [check]        selector of a checkbox to tick
 * @property {string} [press]        key to press, e.g. "Escape"
 * @property {string} [keyDown]      hold a key down, e.g. "Alt" (released after the capture)
 * @property {string} [keyUp]        release a key held with keyDown
 * @property {string} [waitFor]      selector to wait for
 * @property {string} [waitForHidden] selector to wait to disappear
 * @property {number} [wait]         milliseconds
 * @property {string} [scrollTo]     selector to scroll into view
 * @property {boolean} [openDetailPanel] open the right-hand panel
 * @property {number|object} [selectRows] tick the first N table rows, or
 *                                   {count, where: '<row selector>'} to tick only matching rows
 * @property {string} [openRow]      open the first row matching a selector (see openRow below)
 * @property {boolean} [blur]        move focus off the active element (no focus ring in the capture)
 * @property {string|string[]} [hide] hide elements (and their sole-child wrappers) for this capture
 */

/** Keys held with `keyDown`, so the runner can let go of them after the capture. */
const held = new Set();

/** Release every key a `keyDown` step left held. Safe to call when none are. */
export async function releaseKeys(page) {
  for (const key of held) await page.keyboard.up(key).catch(() => {});
  held.clear();
}

export async function runSteps(page, steps = []) {
  for (const step of steps) {
    await runStep(page, step);
  }
}

async function runStep(page, step) {
  if (step.wait != null) {
    await page.waitForTimeout(step.wait);
    return;
  }
  if (step.networkIdle) {
    // "I clicked something and data is loading." Waits until no requests
    // have been in flight for 500ms, then a short settle for React to paint.
    // Prefer this over `wait: 2000`: it is as fast as the network allows and
    // does not go stale when the server is slow.
    //
    // A container selector (`waitFor: 'div[data-datatable]'`) is NOT enough
    // here - the table renders empty first and fills in when the query
    // returns, so the container is visible long before the rows are.
    await page.waitForLoadState('networkidle', { timeout: DEFAULT_TIMEOUT }).catch(() => {});
    await page.waitForTimeout(250);
    return;
  }
  if (step.waitFor) {
    await page.locator(step.waitFor).first().waitFor({ state: 'visible', timeout: DEFAULT_TIMEOUT });
    return;
  }
  if (step.waitForHidden) {
    await page.locator(step.waitForHidden).first().waitFor({ state: 'hidden', timeout: DEFAULT_TIMEOUT });
    return;
  }
  if (step.openDetailPanel) {
    await page.locator('[data-testid="open-detail-panel-button"]').click({ timeout: DEFAULT_TIMEOUT });
    await page.locator('[data-testid="detail-panel"]').waitFor({ state: 'visible', timeout: DEFAULT_TIMEOUT });
    await page.waitForTimeout(250);
    return;
  }
  if (step.selectRows != null) {
    const { count, where } =
      typeof step.selectRows === 'number' ? { count: step.selectRows } : step.selectRows;
    if (typeof count !== 'number') {
      throw new Error(`selectRows needs a number or {count, where}, got ${JSON.stringify(step.selectRows)}`);
    }
    const rows = page.locator(where ?? '[data-testid="table-row"]');
    await rows.first().waitFor({ state: 'visible', timeout: DEFAULT_TIMEOUT });
    const n = Math.min(count, await rows.count());
    for (let i = 0; i < n; i++) await rows.nth(i).locator('[data-testid="select-row-checkbox"]').click();
    await page.waitForTimeout(200);
    return;
  }
  if (step.openRow) {
    await openRow(page, step.openRow);
    return;
  }
  if (step.blur) {
    await page.evaluate(() => document.activeElement?.blur?.());
    await page.waitForTimeout(100);
    return;
  }
  if (step.hide) {
    await hideElements(page, step.hide);
    return;
  }
  if (step.click) {
    await page.locator(step.click).first().click({ timeout: DEFAULT_TIMEOUT });
    await page.waitForTimeout(200);
    return;
  }
  if (step.textClick) {
    await page.getByRole('button', { name: step.textClick }).first().click({ timeout: DEFAULT_TIMEOUT });
    await page.waitForTimeout(200);
    return;
  }
  if (step.hover) {
    await page.locator(step.hover).first().hover({ timeout: DEFAULT_TIMEOUT });
    await page.waitForTimeout(250);
    return;
  }
  if (step.check) {
    await page.locator(step.check).first().check({ timeout: DEFAULT_TIMEOUT });
    return;
  }
  if (step.fill) {
    // Validate the shape before Playwright does, so a YAML slip reads as
    // "you wrote it wrong" rather than "value: expected string, got undefined".
    // The classic mistake is `fill: { '<selector>', '<text>' }` - a flow
    // mapping with no colons, which YAML parses as two keys with null values.
    const { selector, text } = step.fill ?? {};
    if (typeof selector !== 'string' || typeof text !== 'string') {
      throw new Error(
        `fill needs both keys named: fill: {selector: '[data-testid="..."]', text: '...'}\n` +
          `  got: ${JSON.stringify(step.fill)}`
      );
    }
    await page.locator(selector).first().fill(text, { timeout: DEFAULT_TIMEOUT });
    await page.waitForTimeout(250);
    return;
  }
  if (step.select) {
    const { selector, option } = step.select ?? {};
    if (typeof selector !== 'string' || typeof option !== 'string') {
      throw new Error(
        `select needs both keys named: select: {selector: '...', option: '[data-testid="..."]'}\n` +
          `  got: ${JSON.stringify(step.select)}`
      );
    }
    await page.locator(step.select.selector).first().click({ timeout: DEFAULT_TIMEOUT });
    await page.locator('[role="menu"]').waitFor({ state: 'visible', timeout: DEFAULT_TIMEOUT });
    await page.locator(step.select.option).first().click({ timeout: DEFAULT_TIMEOUT });
    await page.waitForTimeout(250);
    return;
  }
  if (step.keyDown) {
    // For UI that only shows while a key is down (shortcut badges): `press`
    // lets go at once, so the capture would miss it.
    await page.keyboard.down(step.keyDown);
    held.add(step.keyDown);
    await page.waitForTimeout(300);
    return;
  }
  if (step.keyUp) {
    await page.keyboard.up(step.keyUp);
    held.delete(step.keyUp);
    return;
  }
  if (step.press) {
    await page.keyboard.press(step.press);
    await page.waitForTimeout(200);
    return;
  }
  if (step.scrollTo) {
    await page.locator(step.scrollTo).first().scrollIntoViewIfNeeded({ timeout: DEFAULT_TIMEOUT });
    await page.waitForTimeout(200);
    return;
  }
  throw new Error(`Unrecognised step: ${JSON.stringify(step)}`);
}

/**
 * Open the first row of a list and return once the detail route has loaded.
 * Detail-view shots use this rather than hard-coding a record id, which would
 * not survive a database refresh.
 */
export async function openFirstRow(page) {
  await openRow(page, '[data-testid="table-row"]');
}

/**
 * Open the first list row matching `selector` - for when the first row is the
 * wrong kind of record (a Shipped shipment when the shot needs an editable
 * one). Anchor on data or on status test ids, never on translated labels:
 *
 *   openRow: '[data-testid="table-row"]:has([data-testid="cell-invoiceNumber"]:text-is("51"))'
 *
 * A selector that does not itself match a row is narrowed to rows that
 * contain it, so `openRow: '[data-testid="cell-invoiceNumber"]:text-is("51")'`
 * works too. Clicks the row's number/code cell where it has one, because the
 * centre of the row can land on an interactive control (the name cell's
 * colour picker).
 */
export async function openRow(page, selector) {
  const ROW = '[data-testid="table-row"]';
  const row = selector.includes(ROW)
    ? page.locator(selector).first()
    : page.locator(ROW).filter({ has: page.locator(selector) }).first();
  await row.waitFor({ state: 'visible', timeout: DEFAULT_TIMEOUT });
  const safeCell = row.locator('[data-testid="cell-invoiceNumber"], [data-testid="cell-code"]').first();
  if (await safeCell.count()) await safeCell.click();
  else await row.click();
  await page.waitForURL(/\/[0-9a-f-]{8,}$/i, { timeout: DEFAULT_TIMEOUT }).catch(() => {});
  await page.waitForLoadState('networkidle').catch(() => {});
  await page.waitForTimeout(400);
}

/**
 * Hide elements for the rest of this shot: page banners the documentation is
 * not about (the cold-chain breach band the e2e data raises on every screen).
 * Walks up through wrappers whose only child is the hidden element, so the
 * band's padding and background go too rather than leaving an empty strip.
 */
export async function hideElements(page, selectors) {
  const list = Array.isArray(selectors) ? selectors : [selectors];
  for (const sel of list) {
    const handles = await page.locator(sel).elementHandles().catch(() => []);
    for (const h of handles) {
      await h.evaluate((el) => {
        let target = el;
        while (target.parentElement && target.parentElement.children.length === 1 &&
               target.parentElement !== document.body && !target.parentElement.matches('main, [class^="_main_"], [class^="_page_"]'))
          target = target.parentElement;
        target.setAttribute('data-oms-hidden', '');
        target.style.setProperty('display', 'none', 'important');
      }).catch(() => {});
    }
  }
  await page.waitForTimeout(100);
}
