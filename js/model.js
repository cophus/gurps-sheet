// Character documents in the GCS v5 JSON format (.gcs), plus helpers for
// creating them, copying library entries in, and import/export.

import { compute, ATTR_ORDER, resolveName, traitCost, splitDifficulty, techniqueDefault } from './rules.js';

const ID_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';

// GCS ids are a one-letter kind prefix plus 16 random characters.
export function newId(prefix = 'x') {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let s = prefix;
  for (const b of bytes) s += ID_CHARS[b & 63];
  return s;
}

const PREFIX = { traits: 't', skills: 's', spells: 'p', equipment: 'e', other_equipment: 'e', notes: 'n' };

export function blankCharacter(points = 150) {
  const now = new Date().toISOString();
  return {
    file_type: 'character',
    version: 5,
    id: newId('c'),
    total_points: points,
    points_record: [{ when: now, points, reason: 'Initial points' }],
    profile: {
      name: 'New Character', player_name: '', age: '', height: '', weight: '', SM: 0,
      tech_level: '3', gender: '', hair: '', eyes: '', skin: '', handedness: '', religion: '', title: '', organization: '',
    },
    attributes: ATTR_ORDER.map((attr_id) => ({ attr_id, adj: 0 })),
    traits: [],
    skills: [],
    spells: [],
    equipment: [],
    other_equipment: [],
    notes: [],
    created_date: now,
    modified_date: now,
  };
}

// Deep-copy a library entry into a character list with fresh ids.
export function fromLibrary(kind, entry, ch) {
  const copy = structuredClone(entry);
  delete copy.src;
  delete copy.group;
  const reid = (o, p) => {
    o.id = newId(p);
    for (const c of o.children || []) reid(c, p);
  };
  reid(copy, PREFIX[kind] || 'x');
  for (const m of copy.modifiers || []) if (!m.id) m.id = newId('m');
  for (const w of copy.weapons || []) if (!w.id) w.id = newId('w');
  if (copy.tech_level === '' && ch?.profile?.tech_level) copy.tech_level = String(ch.profile.tech_level);
  if (kind === 'skills' || kind === 'spells') copy.points = copy.points || 1;
  if (kind === 'equipment' || kind === 'other_equipment') {
    copy.quantity = copy.quantity || 1;
    if (kind === 'equipment' && copy.equipped == null) copy.equipped = true;
  }
  if (kind === 'traits' && (copy.can_level || copy.points_per_level) && !copy.levels) copy.levels = 1;
  return copy;
}

export function customEntry(kind, name) {
  switch (kind) {
    case 'traits': return { id: newId('t'), name, base_points: 0, tags: [] };
    case 'skills': return { id: newId('s'), name, difficulty: 'iq/a', points: 1, defaults: [] };
    case 'spells': return { id: newId('p'), name, difficulty: 'iq/h', points: 1, college: [] };
    default: return { id: newId('e'), description: name, quantity: 1, base_value: '0', base_weight: '0 lb', equipped: true };
  }
}

// GCS files often group rows into plain folders ("Advantages & Perks",
// "Languages", ...). The sheet lists rows by category instead, so plain
// folders are flattened. A folder's enabled modifiers are copied onto each
// child so costs don't change. Races, meta-traits, and alternative-ability
// groups stay intact because their cost depends on the grouping.
const KEEP_CONTAINERS = new Set(['meta_trait', 'race', 'alternative_abilities']);

function flattenTraits(rows, inherited = []) {
  const out = [];
  for (const r of rows || []) {
    const isGroup = Array.isArray(r.children) && !KEEP_CONTAINERS.has(r.container_type);
    if (!isGroup) {
      out.push(inherited.length ? { ...r, modifiers: [...(r.modifiers || []), ...inherited.map((m) => ({ ...m, id: newId('m') }))] } : r);
      continue;
    }
    if (r.disabled) continue;
    const mods = (r.modifiers || []).filter((m) => !m.disabled && !m.children).map((m) => ({ ...m, name: `${r.name}: ${m.name}` }));
    out.push(...flattenTraits(r.children, [...inherited, ...mods]));
  }
  return out;
}

function flattenRows(rows) {
  const out = [];
  for (const r of rows || []) {
    if (Array.isArray(r.children) && !('difficulty' in r)) out.push(...flattenRows(r.children));
    else out.push(r);
  }
  return out;
}

// Fill in anything an imported or older file may be missing.
export function normalize(ch) {
  const base = blankCharacter(Number(ch.total_points) || 150);
  const out = { ...base, ...ch, profile: { ...base.profile, ...(ch.profile || {}) } };
  const have = new Set((out.attributes || []).map((a) => a.attr_id));
  out.attributes = [...(out.attributes || [])];
  for (const id of ATTR_ORDER) if (!have.has(id)) out.attributes.push({ attr_id: id, adj: 0 });
  for (const k of ['traits', 'skills', 'spells', 'equipment', 'other_equipment', 'notes']) out[k] = out[k] || [];
  out.traits = flattenTraits(out.traits);
  out.skills = flattenRows(out.skills);
  out.spells = flattenRows(out.spells);
  out.notes = flattenRows(out.notes);
  return out;
}

// Write GCS-style cached values so other tools (GCS, Foundry) show sensible
// numbers before they recompute.
export function toGCS(ch) {
  const c = compute(ch);
  const out = structuredClone(ch);
  out.modified_date = new Date().toISOString();
  for (const a of out.attributes) {
    const v = c.values[a.attr_id];
    if (v != null) a.calc = { value: v, points: c.attrPoints[a.attr_id] ?? 0 };
  }
  for (const t of out.traits) t.calc = { points: traitCost(t) };
  for (const s of out.skills) {
    const k = c.skills[s.id];
    if (k && k.level != null) s.calc = { level: k.level, rsl: k.technique ? `${k.rel >= 0 ? '+' : ''}${k.rel}` : `${(k.attr || '').toUpperCase()}${k.rel >= 0 ? '+' : ''}${k.rel}` };
  }
  out.calc = {
    swing: c.swing, thrust: c.thrust, basic_lift: `${c.basicLift} lb`,
    move: c.enc.map((e) => e.move), dodge: c.enc.map((e) => e.dodge),
  };
  return out;
}

export function parseCharacterFile(text) {
  const data = JSON.parse(text);
  if (data.file_type && data.file_type !== 'character') throw new Error(`This is a GCS "${data.file_type}" file, not a character.`);
  if (!data.attributes && !data.profile) throw new Error('No character data found in this file.');
  return normalize(data);
}

export function fileNameFor(ch, ext) {
  const n = (ch.profile?.name || 'character').trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '_');
  return `${n || 'character'}.${ext}`;
}

// Wildcards added before their cover lists were curated (Power-Ups 7) have
// wildcard_covers but no wildcard_situational. Refresh those from the library
// rows; wildcards saved since then, including any edits, are left alone.
export function refreshWildcards(ch, rows) {
  let n = 0;
  for (const sk of ch.skills || []) {
    if (!sk.wildcard_covers || 'wildcard_situational' in sk || !String(sk.reference || '').startsWith('PU7:')) continue;
    const lib = rows.find((r) => r.src === 'PU7' && r.name === sk.name);
    if (!lib) continue;
    sk.wildcard_covers = [...lib.wildcard_covers];
    sk.wildcard_situational = structuredClone(lib.wildcard_situational || []);
    if (lib.wildcard_note) sk.wildcard_note = lib.wildcard_note;
    n++;
  }
  return n;
}

export function displayName(entry) {
  const name = resolveName(entry.name ?? entry.description, entry.replacements);
  const spec = entry.specialization ? resolveName(entry.specialization, entry.replacements) : '';
  const tl = 'tech_level' in entry && entry.tech_level != null && entry.tech_level !== '' && entry.difficulty ? `/TL${entry.tech_level}` : '';
  let out = spec ? `${name}${tl} (${spec})` : `${name}${tl}`;
  if (entry.difficulty && !splitDifficulty(entry.difficulty).attr) {
    const base = techniqueDefault(entry)?.name?.qualifier;
    if (base) out += ` (${base})`;
  }
  return out;
}
