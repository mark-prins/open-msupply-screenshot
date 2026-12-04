#!/usr/bin/env node
/**
 * Merge an authoring batch into one shot file under shots/.
 *
 *   node tools/author/promote.mjs work/prescription shots/dispensary-prescription.yaml \
 *     --header tools/author/batches/prescription.header.txt
 *
 * Takes every work/<batch>/authored-*.yaml (a later file wins for the same
 * id, so retry files override first attempts), orders the shots as the
 * bundle index does (docs order), and writes them with each shot's review
 * status and note from results/<id>.json as a comment above it. Comments the
 * agents wrote inside a recipe are kept. `--header` is a text file whose lines
 * become the file's leading comment.
 */
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';

const [dir, outFile] = process.argv.slice(2).filter((a, i, all) => !a.startsWith('--') && all[i - 1] !== '--header');
if (!dir || !outFile) throw new Error('usage: promote.mjs <batch dir> <shots/out.yaml> [--header file]');
const headerFile = process.argv[process.argv.indexOf('--header') + 1];
const header = process.argv.includes('--header') ? fs.readFileSync(headerFile, 'utf8').trimEnd().split('\n') : [];

const nodes = new Map();
for (const f of fs.readdirSync(dir).filter((f) => /^authored-.*\.yaml$/.test(f)).sort()) {
  const doc = YAML.parseDocument(fs.readFileSync(path.join(dir, f), 'utf8'));
  const defaults = doc.get('defaults');
  for (const item of doc.get('shots')?.items ?? []) {
    if (defaults) for (const p of defaults.items) if (!item.has(p.key.value)) item.add(p);
    nodes.set(item.get('id'), item);
  }
}

const wrap = (text, width = 100) => {
  const lines = [];
  let cur = '';
  for (const w of text.split(' ')) {
    if (cur && (cur + ' ' + w).length > width) {
      lines.push(cur);
      cur = w;
    } else cur = cur ? `${cur} ${w}` : w;
  }
  if (cur) lines.push(cur);
  return lines;
};

const order = JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).map((s) => s.id);
for (const id of nodes.keys()) if (!order.includes(id)) order.push(id); // recipes with no bundle go last
const out = new YAML.Document({ shots: [] });
const seq = out.get('shots');
for (const id of order) {
  const item = nodes.get(id);
  if (!item) continue;
  let r = {};
  try {
    r = JSON.parse(fs.readFileSync(path.join(dir, 'results', `${id}.json`), 'utf8'));
  } catch {}
  const note = (r.notes ?? '').replace(/\s+/g, ' ').trim();
  const lines = wrap(`${r.status ?? 'unreviewed'}${note ? ': ' + note : ''}`).map((l) => ` ${l}`);
  item.commentBefore = [...(seq.items.length ? [''] : []), ...lines].join('\n');
  seq.items.push(item);
}
out.commentBefore = header.map((l) => (l ? ` ${l}` : '')).join('\n');
const text = out.toString({ lineWidth: 0, flowCollectionPadding: false }).replace(/^[ \t]+$/gm, '');
fs.writeFileSync(outFile, text);
console.log(`${seq.items.length} shots -> ${outFile}`);
