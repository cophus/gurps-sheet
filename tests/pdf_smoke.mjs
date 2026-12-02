// Build a sample character from the library data and fill the PDF sheet.
// Usage: node tests/pdf_smoke.mjs OUT.pdf
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// pdf.js fetches the blank sheet by relative URL; serve it from disk.
globalThis.fetch = async (url) => {
  const buf = await readFile(path.join(root, String(url)));
  return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), json: async () => JSON.parse(buf) };
};

const { blankCharacter, fromLibrary } = await import('../js/model.js');
const { compute } = await import('../js/rules.js');
const { buildPdf } = await import('../js/pdf.js');

const lib = {};
for (const k of ['traits', 'skills', 'spells', 'equipment']) lib[k] = JSON.parse(await readFile(path.join(root, 'data', `${k}.json`), 'utf8'));
const find = (k, name, pred = () => true) => {
  const e = lib[k].find((x) => (x.name || x.description) === name && pred(x));
  if (!e) throw new Error(`not in library: ${k} ${name}`);
  return e;
};

const ch = blankCharacter(250);
Object.assign(ch.profile, { name: 'Brenna Ashford', player_name: 'Colin', age: '27', height: "5'8\"", weight: '140 lb', gender: 'Female', hair: 'Red', eyes: 'Green' });
const adj = { st: 2, dx: 3, iq: 2, ht: 1, hp: 2, per: 1 };
for (const a of ch.attributes) if (adj[a.attr_id]) a.adj = adj[a.attr_id];
const add = (k, name, tweak) => { const e = fromLibrary(k, find(k, name), ch); tweak?.(e); ch[k].push(e); return e; };

add('traits', 'Combat Reflexes');
add('traits', 'Magery', (t) => { t.levels = 2; });
add('traits', 'Appearance', (t) => { for (const m of t.modifiers) m.disabled = m.name !== 'Attractive'; });
add('traits', 'Language: @Language@', (t) => { t.replacements = { Language: 'Common' }; for (const m of t.modifiers) m.disabled = !(m.name === 'Native' || m.local_notes === 'Native'); });
add('traits', 'Language: @Language@', (t) => { t.replacements = { Language: 'Elvish' }; });
add('traits', 'Bad Temper', (t) => { t.cr = 9; });
add('traits', 'Struggling');
add('traits', 'Sense of Duty');
for (const n of ['Broadsword', 'Shortsword', 'Bow', 'Stealth', 'Climbing', 'Swimming', 'Riding', 'Survival', 'Tracking', 'Naturalist',
  'Herb Lore', 'First Aid', 'Thaumatology', 'Hidden Lore', 'Navigation', 'Fast-Draw', 'Observation', 'Scrounging', 'Streetwise', 'Carousing',
  'Savoir-Faire', 'Leadership', 'Tactics', 'Gesture', 'Jumping', 'Running', 'Hiking', 'Fishing']) {
  add('skills', n, (s) => { s.points = 2; if (s.specialization?.startsWith('@')) s.replacements = { [s.specialization.slice(1, -1)]: 'Woodlands' }; });
}
add('skills', 'Shield', (s) => { s.points = 4; });
add('spells', 'Fireball', (s) => { s.points = 2; });
add('spells', 'Create Fire');
add('spells', 'Shape Fire');
for (const n of ['Broadsword', 'Leather Jacket', 'Composite Bow', 'Medium Shield', 'Backpack, Frame', 'Personal Basics']) add('equipment', n);
ch.equipment.find((e) => e.description === 'Personal Basics').quantity = 1;
ch.notes.push({ id: 'n1', markdown: 'Raised by foresters on the edge of the Greywood, Brenna left home after a wildfire she accidentally started burned half the valley. She is looking for a teacher who can help her control her magic, and she owes a debt to the ranger who pulled her out of the fire.' });

const c = compute(ch);
console.log('points', c.points, 'enc', c.encLevel, 'melee', c.melee.length, 'ranged', c.ranged.length);
const bytes = await buildPdf(ch, c);
await writeFile(process.argv[2] || 'out.pdf', bytes);
await writeFile((process.argv[2] || 'out.pdf').replace(/\.pdf$/, '.json'), JSON.stringify(ch, null, 1));
console.log('wrote', process.argv[2]);
