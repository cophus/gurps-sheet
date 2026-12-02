// Loads the GCS-derived data files and the short descriptions, and searches them.

const KINDS = ['traits', 'skills', 'spells', 'equipment', 'modifiers'];
const cache = {};
let descriptions = null;

export const SOURCE_NAMES = {
  B: 'Basic Set', M: 'Magic', DF1: 'Dungeon Fantasy 1', PU: 'Power-Ups', PU4: 'Power-Ups 4', PU7: 'Power-Ups 7: Wildcard Skills', PU8: 'Power-Ups 8', Sorcery: 'Thaumatology: Sorcery',
};

function searchKey(e) {
  return [e.name || e.description, e.specialization, e.group, ...(e.tags || []), ...(e.college || []), ...(e.aka || [])]
    .filter(Boolean).join(' ').toLowerCase().replace(/@/g, '');
}

export async function loadKind(kind) {
  if (!KINDS.includes(kind)) throw new Error(`unknown kind ${kind}`);
  if (!cache[kind]) {
    cache[kind] = fetch(`data/${kind}.json`).then((r) => {
      if (!r.ok) throw new Error(`Could not load data/${kind}.json (${r.status})`);
      return r.json();
    }).then((rows) => {
      for (const e of rows) {
        Object.defineProperty(e, '_key', { value: searchKey(e), enumerable: false });
        Object.defineProperty(e, '_name', { value: (e.name || e.description || '').toLowerCase().replace(/@/g, ''), enumerable: false });
        Object.defineProperty(e, '_sort', { value: `${e._name} ${(e.specialization || '').toLowerCase()}`, enumerable: false });
      }
      return rows;
    });
  }
  return cache[kind];
}

export async function loadDescriptions() {
  if (!descriptions) {
    descriptions = fetch('data/descriptions.json').then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  }
  return descriptions;
}

const SINGULAR = { traits: 'trait', skills: 'skill', spells: 'spell', equipment: 'equipment', other_equipment: 'equipment', modifiers: 'modifier' };

export function describe(descs, kind, name) {
  return descs?.[SINGULAR[kind] || kind]?.[name] || null;
}

// With a query, rank by where it matches: the name starts with it, a word in
// the name starts with it, the name contains it, then any other field (tags,
// college, group). Within each rank, and when browsing with no query, the
// order is alphabetical.
export function search(rows, query, { filter, limit = 2000 } = {}) {
  const q = query.trim().toLowerCase();
  const terms = q.split(/\s+/).filter(Boolean);
  const out = [];
  for (const e of rows) {
    if (filter && !filter(e)) continue;
    if (!terms.every((t) => e._key.includes(t))) continue;
    let s = 0;
    if (q) {
      if (e._name === q) s = 0;
      else if (e._name.startsWith(q)) s = 1;
      else if (e._name.split(/[\s(:/-]+/).some((w) => w.startsWith(terms[0]))) s = 2;
      else if (e._name.includes(q)) s = 3;
      else s = 4;
    }
    out.push([s, e]);
  }
  // Wildcard skills (names ending in "!") go after the regular entries in each rank.
  const wild = (e) => (e.wildcard_covers || e.wildcard_spells ? 1 : 0);
  out.sort((a, b) => a[0] - b[0] || wild(a[1]) - wild(b[1]) || a[1]._sort.localeCompare(b[1]._sort));
  const list = out.slice(0, limit).map((x) => x[1]);
  list.total = out.length;
  return list;
}
