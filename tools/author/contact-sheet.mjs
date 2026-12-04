#!/usr/bin/env node
/**
 * Old-vs-new review sheet for one authoring batch.
 *
 *   node tools/author/contact-sheet.mjs work/outbound-shipment
 *
 * Reads <dir>/index.json (from bundle.mjs), <dir>/results/<id>.json (written by
 * the authoring agent: {status, attempts, notes}) and <dir>/out/en/<id>.png
 * (from `yarn shoot --out-dir <dir>/out`). Writes <dir>/sheet.html with image
 * paths relative to the repo root, so serve the repo root's parent:
 *   python3 -m http.server -d ~/GitHub 8765  ->  /open-msupply-screenshot/work/.../sheet.html
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'config.json'), 'utf8'));
const dir = path.resolve(process.argv[2] ?? 'work/outbound-shipment');
const index = JSON.parse(await fs.readFile(path.join(dir, 'index.json'), 'utf8'));
// Every authored*.yaml in the batch dir (one per authoring agent).
const shots = new Map();
for (const f of (await fs.readdir(dir)).filter((f) => /^authored.*\.yaml$/.test(f))) {
  const doc = YAML.parse(await fs.readFile(path.join(dir, f), 'utf8'));
  for (const s of doc?.shots ?? []) shots.set(s.id, { ...doc.defaults, ...s });
}

// Paths in the sheet are relative to the parent of the repo root (~/GitHub).
const WEB_ROOT = path.dirname(ROOT);
const web = (abs) => '/' + path.relative(WEB_ROOT, abs).split(path.sep).map(encodeURIComponent).join('/');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const exists = (p) => fs.access(p).then(() => true, () => false);

const rows = [];
const counts = { ok: 0, partial: 0, failed: 0, pending: 0 };
for (const { id } of index) {
  const result = await fs.readFile(path.join(dir, 'results', `${id}.json`), 'utf8').then(JSON.parse, () => ({ status: 'pending' }));
  counts[result.status] = (counts[result.status] ?? 0) + 1;
  const shot = shots.get(id);
  const oldImg = shot?.file ? path.resolve(ROOT, cfg.docsRoot, shot.file) : null;
  const newImg = path.join(dir, 'out', 'en', `${id}.png`);
  rows.push(`
  <section class="row ${esc(result.status)}">
    <header><code>${esc(id)}</code> <span class="badge">${esc(result.status)}</span>
      <span class="meta">${esc(shot?.region ?? '')} · attempts ${esc(result.attempts ?? '-')}</span></header>
    <div class="pair">
      <figure><figcaption>Old (MUI)</figcaption>${oldImg && (await exists(oldImg)) ? `<img loading="lazy" src="${web(oldImg)}">` : '<p class="none">missing</p>'}</figure>
      <figure><figcaption>New (Solid)</figcaption>${(await exists(newImg)) ? `<img loading="lazy" src="${web(newImg)}">` : '<p class="none">not captured</p>'}</figure>
    </div>
    ${result.notes ? `<p class="notes">${esc(result.notes)}</p>` : ''}
    ${shot ? `<details><summary>Recipe</summary><pre>${esc(YAML.stringify(shot))}</pre></details>` : ''}
  </section>`);
}

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Screenshot review</title><style>
:root{--bg:#fafafa;--fg:#1d1d1f;--muted:#6b6b70;--card:#fff;--line:#e3e3e6;--ok:#1f8a4c;--partial:#b7791f;--failed:#c53030;--pending:#888}
@media (prefers-color-scheme:dark){:root{--bg:#161618;--fg:#ececee;--muted:#9a9aa0;--card:#202023;--line:#333338}}
body{margin:0;padding:16px;background:var(--bg);color:var(--fg);font:14px/1.45 system-ui,sans-serif}
h1{font-size:20px;margin:0 0 4px}.summary{color:var(--muted);margin:0 0 16px}
.filters{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px}.filters label{cursor:pointer}
.row{background:var(--card);border:1px solid var(--line);border-left:4px solid var(--pending);border-radius:8px;padding:12px;margin-bottom:16px}
.row.ok{border-left-color:var(--ok)}.row.partial{border-left-color:var(--partial)}.row.failed{border-left-color:var(--failed)}
header{display:flex;gap:10px;align-items:baseline;flex-wrap:wrap}.badge{font-size:12px;text-transform:uppercase;font-weight:600}
.ok .badge{color:var(--ok)}.partial .badge{color:var(--partial)}.failed .badge{color:var(--failed)}.meta{color:var(--muted);font-size:12px}
.pair{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:8px}@media (max-width:800px){.pair{grid-template-columns:1fr}}
figure{margin:0;min-width:0}figcaption{font-size:12px;color:var(--muted);margin-bottom:4px}
img{max-width:100%;border:1px solid var(--line);border-radius:4px;background:#fff}.none{color:var(--muted);font-style:italic}
.notes{margin:8px 0 0;white-space:pre-wrap}pre{overflow:auto;font-size:12px}
</style></head><body>
<h1>${esc(path.basename(dir))}</h1>
<p class="summary">${index.length} shots · ${counts.ok} ok · ${counts.partial} partial · ${counts.failed} failed · ${counts.pending} pending</p>
<div class="filters">${['ok', 'partial', 'failed', 'pending'].map((s) => `<label><input type="checkbox" data-s="${s}" checked> ${s}</label>`).join('')}</div>
${rows.join('\n')}
<script>document.querySelectorAll('.filters input').forEach(i=>i.addEventListener('change',()=>document.querySelectorAll('.row.'+i.dataset.s).forEach(r=>r.hidden=!i.checked)))</script>
</body></html>`;
await fs.writeFile(path.join(dir, 'sheet.html'), html);
console.log(`sheet -> ${path.relative(ROOT, path.join(dir, 'sheet.html'))}`, counts);
