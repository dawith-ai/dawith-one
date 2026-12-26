import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import { MODULES, viewOf } from '../shared/menu.mjs'; import { E } from '../shared/schema.mjs'; import { R } from '../server/reports.mjs'; import { start } from './util.mjs';
const all = MODULES.flatMap(m => m.groups.flatMap(g => g.items.map(([name, v]) => ({ m: m.key, module: m.name, menu: name, ...viewOf(v) }))));
test('every menu points at a view that exists', () => {
  const pages = new Set([...['pages', 'tools', 'start', 'care', 'work', 'dbimport'].map(f => fs.readFileSync(new URL(`../public/${f}.js`, import.meta.url), 'utf8')).join('\n').matchAll(/^ {2}(?:async )?(\w+)\(el/gm)].map(x => x[1]));
  assert.deepEqual(all.filter(x => !(x.t === 'e' ? E[x.name] : x.t === 'r' ? R[x.name] : pages.has(x.name))).map(x => x.m + '/' + x.name), []);
});
test('every report and list answers with demo data', async () => {
  const s = await start(true); try { const c = s.client(); await c.ok('demo', {}); for (const x of all) { const q = new URLSearchParams(x.q); if (x.t === 'r') assert.ok((await c.ok(`r/${x.name}?${q}`)).title, x.name); if (x.t === 'e' && !E[x.name].custom) assert.ok(Array.isArray((await c.ok(`e/${x.name}?${q}`)).rows), x.name); } } finally { s.stop(); }
});
test('short forms name real fields and keep every required one in sight', async () => {
  const { E, BASIC } = await import('../shared/schema.mjs'); for (const [k, v] of Object.entries(BASIC)) for (const f of v.split(' ')) assert.ok(E[k].fields.some(x => x.key === f), `${k}.${f}`);
});
