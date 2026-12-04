#!/usr/bin/env node
// One-off: rewrite openRow / first-step row clicks that pick a record by
// invoice number or reference into `filter:` + `openFirstRow: true`.
//   node tools/author/to-filter.mjs work/outbound-shipment/authored-*.yaml
import fs from 'node:fs';
import YAML from 'yaml';

const PATTERNS = [
  [/^\[data-testid="cell-invoiceNumber"\]:text-is\("(\d+)"\)$/, (m) => ({ invoiceNumber: { equalTo: Number(m[1]) } })],
  [/^\[data-testid="table-row"\]:has\(\[data-testid="cell-invoiceNumber"\]:text-is\("(\d+)"\)\)$/, (m) => ({ invoiceNumber: { equalTo: Number(m[1]) } })],
  [/^\[data-testid="cell-theirReference"\]:text-is\("(docs-[\w-]+)"\)$/, (m) => ({ theirReference: { equalTo: m[1] } })],
];
const toFilter = (sel) => {
  for (const [re, f] of PATTERNS) { const m = typeof sel === 'string' && sel.match(re); if (m) return f(m); }
  return null;
};

let changed = 0, kept = 0;
for (const file of process.argv.slice(2)) {
  const doc = YAML.parseDocument(fs.readFileSync(file, 'utf8'));
  for (const shot of doc.get('shots')?.items ?? []) {
    if (shot.get('filter')) continue;
    let filter = toFilter(shot.get('openRow'));
    if (filter) shot.delete('openRow');
    const steps = shot.get('steps');
    const first = steps?.items?.[0];
    if (!filter && first && YAML.isMap(first)) {
      const sel = first.get('openRow') ?? first.get('click');
      filter = toFilter(sel);
      if (filter) {
        steps.items.shift();
        // the next step usually just waited for the detail view; harmless to keep
        if (!steps.items.length) shot.delete('steps');
      }
    }
    if (filter) {
      // Place right after `route:`, where a reader looks for "which screen".
      const at = shot.items.findIndex((p) => p.key?.value === 'route') + 1 || shot.items.length;
      shot.delete('openFirstRow');
      shot.items.splice(at, 0, doc.createPair('filter', doc.createNode(filter, { flow: true })), doc.createPair('openFirstRow', true));
      changed++;
    } else if (shot.get('openRow') || JSON.stringify(steps?.toJSON?.() ?? '').includes('table-row')) kept++;
  }
  fs.writeFileSync(file, doc.toString({ lineWidth: 0, flowCollectionPadding: false }));
}
console.log(`${changed} shots converted to filter:, ${kept} left as they were (row clicks that are not a record pick, or not the first step)`);
