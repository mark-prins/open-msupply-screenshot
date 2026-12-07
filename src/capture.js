/**
 * Turning a resolved region into a PNG.
 *
 * Clipping is done with Playwright's element screenshot where a selector is
 * available, and a viewport screenshot otherwise. `pad` widens the clip by a
 * few pixels so a ring annotation drawn just outside a control is not sliced
 * off at the edge.
 */

import path from 'node:path';
import fs from 'node:fs/promises';
import { REGIONS } from './regions.js';
import { STORE_ID } from './storeId.js';

/**
 * Text that changes between runs and would otherwise make every capture
 * differ - the footer's "Synced · just now" / "last synced 34 min ago".
 *
 * These are FROZEN to a fixed string, not masked. Playwright's `mask` paints
 * the element a solid colour (default magenta), which is fine for visual
 * regression tests and wrong for documentation. Freezing keeps the footer
 * looking real while making the PNG byte-stable across re-shoots.
 */
export const DEFAULT_FREEZE = [
  { selector: '[data-testid="footer-sync-details"]', text: 'just now' },
  // "17,980 records queued": the stack's sync queue, different on every run.
  // Only the number is replaced, so the words stay in the shot's language.
  { selector: '[data-testid="footer-sync-now"]', pattern: '\\d[\\d,.\\u00a0\\u202f ]*\\d|\\d', text: '12' },
];

/** Solid-colour masking is still available per shot via `masks:`; nothing is masked by default. */
export const DEFAULT_MASKS = [];

/**
 * Runs in the page. Replaces volatile text under `selector` with `text`.
 * If the element holds a single run of text, replace it outright; otherwise
 * only replace the runs that look like relative times, so an icon or a
 * static label sitting alongside is left alone.
 */
function freezeInPage(rules) {
  const VOLATILE = /\b(just now|ago|\d{1,2}:\d{2}|\d+\s?(s|m|h|d|min|mins|minute|minutes|hour|hours|day|days))\b/i;
  for (const { selector, text, pattern } of rules) {
    for (const el of document.querySelectorAll(selector)) {
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const runs = [];
      let n;
      while ((n = walker.nextNode())) if (n.textContent.trim()) runs.push(n);
      // With a pattern, replace only what matches, in every run (language-neutral).
      if (pattern) for (const run of runs) run.textContent = run.textContent.replace(new RegExp(pattern, 'g'), text);
      else if (runs.length === 1) runs[0].textContent = text;
      else for (const run of runs) if (VOLATILE.test(run.textContent)) run.textContent = text;
    }
  }
}

export async function capture(
  page,
  { outFile, clipSelector, region, pad = 0, masks = [], freeze = [], fullPage = false, scale = 1, maxWidth = 1500 }
) {
  await fs.mkdir(path.dirname(outFile), { recursive: true });
  const dpr = await page.evaluate(() => window.devicePixelRatio).catch(() => 1);
  // Playwright's screenshot `scale` is 'css' (one pixel per CSS pixel) or
  // 'device' (devicePixelRatio pixels per CSS pixel); see outputScale().
  const shoot = (cssWidth) => outputScale({ cssWidth, scale, maxWidth, dpr });

  if (freeze.length) await page.evaluate(freezeInPage, freeze).catch(() => {});
  const maskLocators = masks.map((m) => page.locator(m));

  if (!clipSelector) {
    const out = shoot(page.viewportSize().width);
    await page.screenshot({ path: outFile, fullPage, mask: maskLocators, animations: 'disabled', scale: out.mode });
    return { outFile, ...out };
  }

  // `clip` may be a list: the crop is the union of every element's box, for
  // "the field and its open dropdown" or "the menu and the button under it".
  const selectors = Array.isArray(clipSelector) ? clipSelector : [clipSelector];
  const sides = normalisePad(pad);

  // Restrict to VISIBLE matches before taking the first. Loose prefix
  // selectors can match an element inside a closed <dialog> or a
  // screen-reader-only node that appears earlier in the DOM; without this
  // filter `.first()` would lock onto it and wait out the timeout.
  const locators = selectors.map((sel) => page.locator(sel).filter({ visible: true }).first());
  for (const [i, locator] of locators.entries()) {
    try {
      await locator.waitFor({ state: 'visible', timeout: 10000 });
    } catch {
      throw new Error(describeMissingRegion(page, region, selectors[i]));
    }
  }

  if (locators.length === 1 && !sides.top && !sides.right && !sides.bottom && !sides.left) {
    const box = await locators[0].boundingBox();
    const out = shoot(box?.width ?? 0);
    await locators[0].screenshot({ path: outFile, mask: maskLocators, animations: 'disabled', scale: out.mode });
    return { outFile, ...out };
  }

  // Padded or multi-element clip: element screenshots cannot bleed outside the
  // element, so take a viewport screenshot with an explicit clip rectangle.
  const boxes = [];
  for (const [i, locator] of locators.entries()) {
    const b = await locator.boundingBox();
    if (!b) throw new Error(`Could not measure "${selectors[i]}"`);
    boxes.push(b);
  }
  const vp = page.viewportSize();
  const x0 = Math.max(0, Math.min(...boxes.map((b) => b.x)) - sides.left);
  const y0 = Math.max(0, Math.min(...boxes.map((b) => b.y)) - sides.top);
  const x1 = Math.min(vp.width, Math.max(...boxes.map((b) => b.x + b.width)) + sides.right);
  const y1 = Math.min(vp.height, Math.max(...boxes.map((b) => b.y + b.height)) + sides.bottom);
  const clip = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  const out = shoot(clip.width);
  await page.screenshot({ path: outFile, clip, mask: maskLocators, animations: 'disabled', scale: out.mode });
  return { outFile, ...out };
}

/**
 * How big the PNG is, which on the docs site is how big it LOOKS.
 *
 * The docs give images `max-width: 100%` and nothing else, so an image is
 * displayed at its pixel width until it hits the content column (754px at a
 * 1440px window). A 2x capture of a small dialog therefore shows at twice the
 * size it has in the app, and a status-crumb strip is stretched to the full
 * column. So:
 *
 *   scale: 1 (default)  one pixel per CSS pixel - the size it is in the app.
 *                       Full-window shots are 1440px wide, which the column
 *                       shows at ~0.5x, so they stay sharp on retina screens.
 *   scale: 2            twice that - a deliberately zoomed-in shot of a small
 *                       control, as several of the old images were.
 *
 * The browser always renders at deviceScaleFactor 2; a scale-1 shot is
 * downsampled from that by Chromium, which keeps small text crisper than
 * rendering at 1x. Anything wider than `maxWidth` at scale 2 falls back to 1.
 */
export function outputScale({ cssWidth, scale = 1, maxWidth = 1500, dpr = 2 }) {
  if (scale !== 1 && scale !== 2) throw new Error(`scale must be 1 or 2, got ${JSON.stringify(scale)}`);
  if (scale === 1) return { mode: 'css', scale: 1, width: Math.round(cssWidth) };
  if (dpr < 2) return { mode: 'css', scale: 1, width: Math.round(cssWidth), note: `scale 2 needs deviceScaleFactor 2 (have ${dpr})` };
  const width = Math.round(cssWidth * 2);
  if (width > maxWidth) {
    return { mode: 'css', scale: 1, width: Math.round(cssWidth), note: `scale 2 would be ${width}px wide (max ${maxWidth}); captured at scale 1` };
  }
  return { mode: 'device', scale: 2, width };
}

/**
 * `pad: 24` or `pad: {top: 8, right: 280, bottom: 60, left: 8}`. Sides left
 * out of the object are 0, so `pad: {right: 280}` widens one side only - for a
 * caption that sits beside a narrow dialog.
 */
export function normalisePad(pad = 0) {
  if (typeof pad === 'number') return { top: pad, right: pad, bottom: pad, left: pad };
  if (pad && typeof pad === 'object') {
    const bad = Object.keys(pad).filter((k) => !['top', 'right', 'bottom', 'left'].includes(k));
    if (bad.length) throw new Error(`pad: unknown side(s) ${bad.join(', ')} - use top, right, bottom, left`);
    return { top: pad.top ?? 0, right: pad.right ?? 0, bottom: pad.bottom ?? 0, left: pad.left ?? 0 };
  }
  throw new Error(`pad must be a number or {top, right, bottom, left}, got ${JSON.stringify(pad)}`);
}

/**
 * A region that never appeared is nearly always a region that does not exist
 * on this kind of page - a detail-only element asked for on a list route, or
 * a panel that has to be opened first. Say that, rather than dumping the
 * selector and a timeout.
 */
function describeMissingRegion(page, region, clipSelector) {
  const def = region ? REGIONS[region] : null;
  const where = page.url().replace(new RegExp(`^https?://[^/]+/${STORE_ID}/`, 'i'), '');
  const lines = [
    `Region "${region ?? 'clip'}" was not visible on ${where}.`,
    `  selector: ${clipSelector}`,
  ];
  if (def?.hint) lines.push(`  hint: ${def.hint}`);
  if (def?.unverified) lines.push('  note: this region\'s selector is not yet confirmed against the app.');
  return lines.join('\n');
}

/**
 * Where a capture is written.
 *
 *   images/<lang>/<id>.png                      (default)
 *   <docs repo>/<manifest file path>            (--in-place, English only)
 *
 * The filename is identical in every language and only the folder changes, so
 * the same image can be diffed across locales and a whole language can be
 * copied or cleared in one go.
 *
 * The name is the shot id, not the original docs filename, because docs
 * basenames are only unique within their page bundle: `export.png` occurs 8
 * times across the catalogue and 18 basenames collide in total, which would
 * silently overwrite 32 captures in a flat per-language folder. Shot ids are
 * unique by construction.
 *
 * In-place writing is what makes this useful for the docs: the manifest already
 * records the exact path each image lives at, so a run can update the repo
 * directly rather than dumping into a folder someone then has to sort out.
 */
export function outputPath({ outDir, shot, language, inPlace, docsRoot }) {
  if (inPlace) {
    if (!shot.file) {
      throw new Error(`Shot "${shot.id}" has no "file" recorded, so it cannot be written in place`);
    }
    if (language !== 'en') {
      // Translated pages reuse the English image files, so writing a non-English
      // capture over them would corrupt the English docs. Only `images-en/`
      // bundles are language-specific, and those are English by definition.
      throw new Error(
        `Refusing to write ${language} in place over ${shot.file}: the translated ` +
          `pages share this file with English. Capture non-English runs to --out-dir.`
      );
    }
    return path.join(docsRoot, shot.file);
  }
  return path.join(outDir, language, `${shot.id}.png`);
}
