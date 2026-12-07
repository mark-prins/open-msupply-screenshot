#!/usr/bin/env node
/**
 * Build per-shot context bundles for agent authoring.
 *
 *   node tools/author/bundle.mjs --route distribution/outbound-shipment [--out work/outbound]
 *   node tools/author/bundle.mjs --docs content/docs/programs/,content/docs/getting-started/ --out work/programs
 *
 * For every stub in shots/generated/ whose route starts with --route (or, with
 * --docs, whose docs file starts with one of the comma-separated prefixes), writes
 * <out>/<id>.md holding everything an author needs to write the recipe:
 * the stub, the catalogue entry, the docs text around each place the image is
 * used, and the absolute path of the existing (old UI) image to look at.
 * Shots already hand-written in shots/*.yaml are skipped, unless
 * --include-done is given: then their bundle also carries the existing recipe,
 * for porting it (e.g. from the demo server to the local e2e stack).
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import YAML from 'yaml';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const cfg = JSON.parse(await fs.readFile(path.join(ROOT, 'config.json'), 'utf8'));
const DOCS = path.resolve(ROOT, cfg.docsRoot);

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith('--') ? [...acc, [a.slice(2), all[i + 1]]] : acc), [])
);
if (!args.route && !args.docs) throw new Error('--route or --docs is required');
if (!args.route && !args.out) throw new Error('--out is required with --docs');
const docsPrefixes = args.docs?.split(',').filter(Boolean);
const matches = (shot) =>
  docsPrefixes ? docsPrefixes.some((p) => shot.file?.startsWith(p)) : shot.route?.startsWith(args.route);
const out = path.resolve(ROOT, args.out ?? `work/${args.route.split('/').pop()}`);
await fs.mkdir(out, { recursive: true });

const manifest = YAML.parse(await fs.readFile(path.join(DOCS, 'screenshots/manifest.yaml'), 'utf8'));
const byFile = new Map((manifest.images ?? manifest.entries ?? Object.values(manifest).find(Array.isArray) ?? []).map((e) => [e.file, e]));

const includeDone = process.argv.includes('--include-done');
const done = new Map(); // id -> {file, recipe}
for (const f of await fs.readdir(path.join(ROOT, 'shots'))) {
  if (!f.endsWith('.yaml') || f.startsWith('_') || f.includes('todo')) continue;
  const doc = YAML.parse(await fs.readFile(path.join(ROOT, 'shots', f), 'utf8'));
  for (const s of doc?.shots ?? []) done.set(s.id, { file: `shots/${f}`, recipe: { ...doc.defaults, ...s } });
}

const pageCache = new Map();
async function context(page, line, radius = 12) {
  if (!pageCache.has(page)) {
    // The manifest can lag a page move; say so rather than failing the batch.
    const text = await fs.readFile(path.join(DOCS, page), 'utf8').catch(() => null);
    pageCache.set(page, text?.split('\n') ?? null);
  }
  const lines = pageCache.get(page);
  if (!lines) return `(page not found: ${page} – it may have moved; grep the docs for the image name)`;
  const from = Math.max(0, line - 1 - radius);
  return lines
    .slice(from, line + radius)
    .map((l, i) => `${from + i + 1 === line ? '>>' : '  '} ${l}`)
    .join('\n');
}

const index = [];
for (const f of await fs.readdir(path.join(ROOT, 'shots/generated'))) {
  const doc = YAML.parse(await fs.readFile(path.join(ROOT, 'shots/generated', f), 'utf8'));
  for (const shot of doc?.shots ?? []) {
    if (!matches(shot) || (done.has(shot.id) && !includeDone)) continue;
    const existing = done.get(shot.id);
    const entry = byFile.get(shot.file) ?? {};
    const uses = await Promise.all(
      (entry.used_by ?? []).map(
        async (u) => `### ${u.page}:${u.line} (heading: ${u.heading ?? '-'}, alt: ${u.alt ?? '-'})\n\n\`\`\`markdown\n${await context(u.page, u.line)}\n\`\`\``
      )
    );
    const md = [
      `# Shot ${shot.id}`,
      '',
      `Old image (MUI UI, look at it): ${path.join(DOCS, shot.file)}`,
      `Size: ${entry.width ?? '?'}x${entry.height ?? '?'}  annotated: ${entry.annotated ?? '?'}`,
      '',
      '## Importer stub',
      '',
      '```yaml',
      YAML.stringify([{ ...doc.defaults, ...shot }]).trim(),
      '```',
      '',
      ...(existing
        ? [
            `## Existing recipe (from ${existing.file} – port it, keep what still works)`,
            '',
            '```yaml',
            YAML.stringify([existing.recipe]).trim(),
            '```',
            '',
          ]
        : []),
      '## Catalogue entry',
      '',
      '```yaml',
      YAML.stringify(Object.fromEntries(Object.entries(entry).filter(([k]) => k !== 'used_by'))).trim(),
      '```',
      '',
      '## Where the docs use it',
      '',
      ...uses,
    ].join('\n');
    await fs.writeFile(path.join(out, `${shot.id}.md`), md);
    index.push({ id: shot.id, region: shot.region, todo: JSON.stringify(shot).includes('TODO'), ...(existing ? { port: existing.file } : {}) });
  }
}
await fs.writeFile(path.join(out, 'index.json'), JSON.stringify(index, null, 2));
console.log(`${index.length} bundles -> ${path.relative(ROOT, out)} (${index.filter((s) => s.todo).length} with TODOs)`);
