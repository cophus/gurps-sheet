// GURPS 4e point-cost and derived-value calculations.
//
// Characters are stored in the GCS v5 JSON shape (see model.js). Everything
// here is a pure function of that JSON, so it runs the same in the browser
// and under `node --test`.

// ---------------------------------------------------------------------------
// Attributes

export const ATTRS = {
  st: { name: 'ST', cost: 10, sizeDiscount: true },
  dx: { name: 'DX', cost: 20 },
  iq: { name: 'IQ', cost: 20 },
  ht: { name: 'HT', cost: 10 },
  hp: { name: 'HP', cost: 2, sizeDiscount: true },
  will: { name: 'Will', cost: 5 },
  per: { name: 'Per', cost: 5 },
  fp: { name: 'FP', cost: 3 },
  basic_speed: { name: 'Basic Speed', cost: 20 }, // adj is in speed units, so +0.25 costs 5
  basic_move: { name: 'Basic Move', cost: 5 },
};

export const ATTR_ORDER = Object.keys(ATTRS);

export function getAdj(ch, id) {
  const a = (ch.attributes || []).find((x) => x.attr_id === id);
  return a ? Number(a.adj) || 0 : 0;
}

export function getDamage(ch, id) {
  const a = (ch.attributes || []).find((x) => x.attr_id === id);
  return a ? Number(a.damage) || 0 : 0;
}

// Cost of an attribute adjustment, including the Size discount on ST and HP
// (-10% per point of SM, max -80%) and any cost_reduction features.
export function attrCost(id, adj, sm = 0, reductionPct = 0) {
  const def = ATTRS[id];
  let pct = reductionPct;
  if (def.sizeDiscount && sm > 0) pct += Math.min(80, 10 * sm);
  pct = Math.min(80, pct);
  const raw = adj * def.cost;
  return pct ? Math.ceil(raw * (1 - pct / 100)) : raw;
}

// ---------------------------------------------------------------------------
// Damage table (B16)

const DMG_TABLE = [
  // [ST, thrust, swing]
  [1, '1d-6', '1d-5'], [2, '1d-6', '1d-5'], [3, '1d-5', '1d-4'], [4, '1d-5', '1d-4'],
  [5, '1d-4', '1d-3'], [6, '1d-4', '1d-3'], [7, '1d-3', '1d-2'], [8, '1d-3', '1d-2'],
  [9, '1d-2', '1d-1'], [10, '1d-2', '1d'], [11, '1d-1', '1d+1'], [12, '1d-1', '1d+2'],
  [13, '1d', '2d-1'], [14, '1d', '2d'], [15, '1d+1', '2d+1'], [16, '1d+1', '2d+2'],
  [17, '1d+2', '3d-1'], [18, '1d+2', '3d'], [19, '2d-1', '3d+1'], [20, '2d-1', '3d+2'],
  [21, '2d', '4d-1'], [22, '2d', '4d'], [23, '2d+1', '4d+1'], [24, '2d+1', '4d+2'],
  [25, '2d+2', '5d-1'], [26, '2d+2', '5d'], [27, '3d-1', '5d+1'], [28, '3d-1', '5d+1'],
  [29, '3d', '5d+2'], [30, '3d', '5d+2'], [31, '3d+1', '6d-1'], [32, '3d+1', '6d-1'],
  [33, '3d+2', '6d'], [34, '3d+2', '6d'], [35, '4d-1', '6d+1'], [36, '4d-1', '6d+1'],
  [37, '4d', '6d+2'], [38, '4d', '6d+2'], [39, '4d+1', '7d-1'], [40, '4d+1', '7d-1'],
  [45, '5d', '7d+1'], [50, '5d+2', '8d-1'], [55, '6d', '8d+1'], [60, '7d-1', '9d'],
  [65, '7d+1', '9d+2'], [70, '8d', '10d'], [75, '8d+2', '10d+2'], [80, '9d', '11d'],
  [85, '9d+2', '11d+2'], [90, '10d', '12d'], [95, '10d+2', '12d+2'], [100, '11d', '13d'],
];

export function damageFor(st) {
  st = Math.floor(st);
  if (st < 1) return { thr: '0', sw: '0' };
  if (st > 100) {
    const extra = Math.floor((st - 100) / 10);
    return { thr: addDice('11d', extra, 0), sw: addDice('13d', extra, 0) };
  }
  let row = DMG_TABLE[0];
  for (const r of DMG_TABLE) if (r[0] <= st) row = r;
  return { thr: row[1], sw: row[2] };
}

export function parseDice(s) {
  const m = String(s || '').trim().match(/^(\d*)d(\d*)\s*([+-]\s*\d+)?$/i);
  if (m) return { n: m[1] === '' ? 1 : Number(m[1]), add: m[3] ? Number(m[3].replace(/\s/g, '')) : 0 };
  const k = String(s || '').trim().match(/^([+-]?\d+)$/);
  if (k) return { n: 0, add: Number(k[1]) };
  return null;
}

export function formatDice({ n, add }) {
  if (!n) return add ? String(add) : '0';
  return `${n}d${add > 0 ? '+' + add : add < 0 ? add : ''}`;
}

function addDice(s, n, add) {
  const d = parseDice(s);
  return formatDice({ n: d.n + n, add: d.add + add });
}

// ---------------------------------------------------------------------------
// Basic Lift, speed, move, encumbrance (B15-17)

export function basicLift(st) {
  const bl = (st * st) / 5;
  return bl >= 10 ? Math.round(bl) : Math.round(bl * 10) / 10;
}

export const ENC_LEVELS = [
  { name: 'None', mult: 1 },
  { name: 'Light', mult: 2 },
  { name: 'Medium', mult: 3 },
  { name: 'Heavy', mult: 6 },
  { name: 'X-Heavy', mult: 10 },
];

export function encumbranceTable(bl, basicMove, dodge) {
  return ENC_LEVELS.map((e, i) => ({
    level: i,
    name: e.name,
    max: Math.round(bl * e.mult * 10) / 10,
    move: basicMove > 0 ? Math.max(1, Math.floor((basicMove * (5 - i)) / 5)) : 0,
    dodge: dodge - i,
  }));
}

export function encumbranceLevel(weight, bl) {
  for (let i = 0; i < ENC_LEVELS.length; i++) if (weight <= bl * ENC_LEVELS[i].mult + 1e-9) return i;
  return 5; // overloaded
}

// ---------------------------------------------------------------------------
// Skills (B170)

const DIFF_OFFSET = { e: 0, a: -1, h: -2, vh: -3, w: -3 };

export function splitDifficulty(diff) {
  const s = String(diff || 'iq/a').toLowerCase();
  if (!s.includes('/')) return { attr: null, diff: s }; // techniques
  const [attr, d] = s.split('/');
  return { attr, diff: d };
}

// Relative level bought with `points` (before attribute); null if no points.
export function skillRelLevel(diff, points) {
  let p = Number(points) || 0;
  if (diff === 'w') p = p / 3;
  if (p <= 0) return null;
  const off = DIFF_OFFSET[diff] ?? -1;
  if (p < 1) return null;
  if (p < 2) return off;
  if (p < 4) return off + 1;
  return off + 1 + Math.floor(p / 4);
}

// Points needed to reach relative level `rel` (inverse of skillRelLevel).
export function skillPointsFor(diff, rel) {
  const off = DIFF_OFFSET[diff] ?? -1;
  const steps = rel - off;
  let p;
  if (steps < 0) p = 0;
  else if (steps === 0) p = 1;
  else if (steps === 1) p = 2;
  else p = 4 * (steps - 1);
  return diff === 'w' ? p * 3 : p;
}

// Technique improvement above its default (B229): Average costs 1/level,
// Hard costs 2 for the first level then 1/level.
export function techniqueRel(diff, points) {
  const p = Number(points) || 0;
  if (diff === 'h') return p >= 2 ? p - 1 : 0;
  return p;
}

// A technique's base skill, with any @Placeholder@ (e.g. "@Melee Weapon
// Skill@") replaced by the skill the player chose.
export function techniqueDefault(sk) {
  const d = sk.default || (sk.defaults || [])[0];
  if (!d) return null;
  if (!d.name) return d;
  return { ...d, name: { ...d.name, qualifier: resolveName(d.name.qualifier, sk.replacements) } };
}

// ---------------------------------------------------------------------------
// String matching used by GCS features and defaults

export function matches(crit, value) {
  if (!crit) return true;
  const c = crit.compare || 'is';
  const q = String(crit.qualifier ?? '').toLowerCase();
  const v = String(value ?? '').toLowerCase();
  switch (c) {
    case 'any': return true;
    case 'is': return v === q;
    case 'is_not': return v !== q;
    case 'contains': return v.includes(q);
    case 'does_not_contain': return !v.includes(q);
    case 'starts_with': return v.startsWith(q);
    case 'does_not_start_with': return !v.startsWith(q);
    case 'ends_with': return v.endsWith(q);
    case 'does_not_end_with': return !v.endsWith(q);
    default: return v === q;
  }
}

// Replace @Placeholder@ text with the character's chosen values.
export function resolveName(s, replacements) {
  if (!s) return '';
  return String(s).replace(/@([^@]+)@/g, (_, k) => (replacements && replacements[k]) || k);
}

export function placeholders(...strings) {
  const out = [];
  for (const s of strings) for (const m of String(s || '').matchAll(/@([^@]+)@/g)) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

// Wildcard coverage (Power-Ups 7). Entries are "Skill" or
// "Skill (Specialization)"; with no specialization they cover every one.
export function parseCover(cover) {
  const m = String(cover).match(/^(.*?)\s*\(([^()]*)\)\s*$/);
  return m ? { name: m[1].trim(), spec: m[2].trim() } : { name: String(cover).trim(), spec: '' };
}

// Loose specialization match: case, "&" vs "and", plurals, a trailing
// "Lore", and a trailing extra word ("Contract" matches "Contract Law").
const normSpec = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ').trim()
  .replace(/ lore$/, '').replace(/s$/, '');
export function specMatches(want, have) {
  const a = normSpec(want), b = normSpec(have);
  return a === b || b.startsWith(`${a} `) || a.startsWith(`${b} `);
}

// Does a wildcard coverage entry apply to a skill with this name and
// (resolved) specialization? A skill with no specialization matches by name.
export function coverMatches(cover, name, spec) {
  const c = parseCover(cover);
  if (c.name.toLowerCase() !== String(name || '').trim().toLowerCase()) return false;
  return !c.spec || !spec || specMatches(c.spec, spec);
}

// ---------------------------------------------------------------------------
// Trait costs (B101-117)

const CR_MULT = { 6: 2, 9: 1.5, 12: 1, 15: 0.5 };

export function parseCostAdj(s) {
  const t = String(s ?? '').trim().replace('×', 'x');
  if (!t) return { type: 'points', value: 0 };
  if (t.endsWith('%')) return { type: 'percentage', value: Number(t.slice(0, -1)) || 0 };
  if (/^x/i.test(t)) {
    const body = t.slice(1);
    const [a, b] = body.split('/');
    return { type: 'multiplier', value: b ? Number(a) / Number(b) : Number(a) || 1 };
  }
  return { type: 'points', value: Number(t) || 0 };
}

export function enabledModifiers(mods) {
  const out = [];
  for (const m of mods || []) {
    if (m.children) out.push(...enabledModifiers(m.children));
    else if (!m.disabled) out.push(m);
  }
  return out;
}

export function traitLevels(t) {
  return t.can_level || t.points_per_level ? Number(t.levels) || 0 : 0;
}

export function isContainer(t) {
  return Array.isArray(t.children) || Boolean(t.container_type);
}

// `inherited` holds enabled modifiers from enclosing containers (GCS lets a
// container such as a power or meta-trait carry modifiers for everything in it).
export function traitCost(t, inherited = []) {
  if (t.disabled) return 0;
  if (isContainer(t)) {
    const mods = [...inherited, ...enabledModifiers(t.modifiers)];
    const costs = (t.children || []).filter((c) => !c.disabled).map((c) => traitCost(c, mods));
    if (t.container_type === 'alternative_abilities' && costs.length) {
      // Alternative abilities (B61): the priciest at full cost, the rest at 1/5.
      const sorted = [...costs].sort((a, b) => b - a);
      return sorted[0] + sorted.slice(1).reduce((s, c) => s + Math.ceil(c / 5), 0);
    }
    return costs.reduce((s, c) => s + c, 0);
  }
  const canLevel = Boolean(t.can_level || t.points_per_level);
  const levels = canLevel ? Number(t.levels) || 0 : 0;
  let base = Number(t.base_points) || 0;
  let perLevel = Number(t.points_per_level) || 0;
  let baseEnh = 0, baseLim = 0, levEnh = 0, levLim = 0, mult = 1;
  for (const m of [...inherited, ...enabledModifiers(t.modifiers)]) {
    const c = parseCostAdj(m.cost_adj);
    const mLevels = m.use_level_from_trait ? levels : Number(m.levels) || 0;
    let v = c.value;
    if (mLevels > 0 && c.type !== 'multiplier' && !m.cost_ignores_level) v *= mLevels;
    const affects = m.affects || 'total';
    if (c.type === 'percentage') {
      if (affects !== 'levels_only') v > 0 ? (baseEnh += v) : (baseLim += v);
      if (affects !== 'base_only') v > 0 ? (levEnh += v) : (levLim += v);
    } else if (c.type === 'points') {
      if (affects === 'levels_only') { if (canLevel) perLevel += v; } else base += v;
    } else {
      mult *= v;
    }
  }
  const leveled = perLevel * levels;
  const baseMod = Math.max(-80, baseEnh + baseLim);
  const levMod = Math.max(-80, levEnh + levLim);
  let cost = base * (1 + baseMod / 100) + leveled * (1 + levMod / 100);
  cost *= mult;
  const cr = Number(t.cr) || 0;
  if (cr && CR_MULT[cr]) cost *= CR_MULT[cr];
  cost = Math.round(cost * 1e6) / 1e6;
  return t.round_down ? Math.floor(cost) : Math.ceil(cost);
}

export function traitCategory(t, cost) {
  const tags = t.tags || [];
  if (tags.includes('Quirk') || (cost === -1 && !tags.includes('Disadvantage'))) return 'quirks';
  if (tags.includes('Perk') || (cost === 1 && !tags.includes('Advantage'))) return 'perks';
  if (cost < 0) return 'disadvantages';
  if (cost > 0) return 'advantages';
  return tags.includes('Disadvantage') ? 'disadvantages' : 'advantages';
}

// ---------------------------------------------------------------------------
// Feature collection

function* allTraits(list) {
  for (const t of list || []) {
    if (t.disabled) continue;
    yield t;
    if (t.children) yield* allTraits(t.children);
  }
}

function* allEquipment(list, carried = true) {
  for (const e of list || []) {
    yield { e, carried };
    if (e.children) yield* allEquipment(e.children, carried);
  }
}

// Every active feature on the character, each tagged with its source name and
// with per_level amounts already multiplied out.
export function collectFeatures(ch) {
  const out = [];
  const push = (f, levels, source) => {
    const amt = Number(f.amount) || 0;
    const lv = f.per_level ? levels : 1;
    out.push({ ...f, amount: amt * lv, source });
  };
  for (const t of allTraits(ch.traits)) {
    const lv = traitLevels(t) || 1;
    const nm = resolveName(t.name, t.replacements);
    for (const f of t.features || []) push(f, lv, nm);
    for (const m of enabledModifiers(t.modifiers)) {
      const mlv = m.use_level_from_trait ? lv : Number(m.levels) || 1;
      for (const f of m.features || []) push(f, mlv, nm);
    }
  }
  for (const { e } of allEquipment(ch.equipment)) {
    if (e.equipped === false) continue;
    const nm = resolveName(e.description, e.replacements);
    for (const f of e.features || []) push(f, 1, nm);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Equipment weight / value

export function parseWeight(s) {
  if (s == null) return 0;
  const m = String(s).replace(/,/g, '').match(/([\d.]+)\s*(lb|lbs|oz|kg|g|tn|t)?/i);
  if (!m) return 0;
  const v = Number(m[1]);
  switch ((m[2] || 'lb').toLowerCase()) {
    case 'oz': return v / 16;
    case 'kg': return v * 2;
    case 'g': return v / 500;
    case 'tn': case 't': return v * 2000;
    default: return v;
  }
}

export function equipmentTotals(list) {
  let weight = 0, value = 0;
  for (const e of list || []) {
    const q = Number(e.quantity ?? 1);
    let w = parseWeight(e.base_weight);
    let v = Number(String(e.base_value ?? 0).replace(/[$,]/g, '')) || 0;
    if (e.children) {
      const sub = equipmentTotals(e.children);
      w += sub.weight;
      v += sub.value;
    }
    weight += w * q;
    value += v * q;
  }
  return { weight: Math.round(weight * 1000) / 1000, value: Math.round(value * 100) / 100 };
}

// ---------------------------------------------------------------------------
// Hit locations for DR

export const DR_LOCATIONS = ['skull', 'eye', 'face', 'neck', 'torso', 'vitals', 'groin', 'arm', 'hand', 'leg', 'foot'];

// ---------------------------------------------------------------------------
// Full character computation

export function compute(ch) {
  const sm = Number(ch.profile?.SM) || 0;
  const feats = collectFeatures(ch);
  const bonus = {};
  const liftBonus = { st: 0 }, strikeBonus = { st: 0 };
  const costRed = {};
  for (const f of feats) {
    if (f.type === 'attribute_bonus') {
      if (f.attribute === 'st' && f.limitation === 'lifting_only') liftBonus.st += f.amount;
      else if (f.attribute === 'st' && f.limitation === 'striking_only') strikeBonus.st += f.amount;
      else bonus[f.attribute] = (bonus[f.attribute] || 0) + f.amount;
    } else if (f.type === 'cost_reduction') {
      costRed[f.attribute] = (costRed[f.attribute] || 0) + (Number(f.percentage) || 0);
    }
  }
  const b = (k) => bonus[k] || 0;
  const adj = Object.fromEntries(ATTR_ORDER.map((k) => [k, getAdj(ch, k)]));

  const st = 10 + adj.st + b('st');
  const dx = 10 + adj.dx + b('dx');
  const iq = 10 + adj.iq + b('iq');
  const ht = 10 + adj.ht + b('ht');
  const hp = st + adj.hp + b('hp');
  const will = iq + adj.will + b('will');
  const per = iq + adj.per + b('per');
  const fp = ht + adj.fp + b('fp');
  const basicSpeed = (dx + ht) / 4 + adj.basic_speed + b('basic_speed');
  const basicMove = Math.floor(basicSpeed) + adj.basic_move + b('basic_move');
  const values = { st, dx, iq, ht, hp, will, per, fp, basic_speed: basicSpeed, basic_move: basicMove };

  const attrPoints = {};
  for (const k of ATTR_ORDER) attrPoints[k] = attrCost(k, adj[k], sm, costRed[k] || 0);
  const attributesTotal = Object.values(attrPoints).reduce((s, v) => s + v, 0);

  const liftST = st + liftBonus.st;
  const strikeST = st + strikeBonus.st;
  const bl = basicLift(liftST);
  const dmg = damageFor(strikeST);
  const dodge = Math.floor(basicSpeed) + 3 + b('dodge');

  const carried = equipmentTotals(ch.equipment);
  const other = equipmentTotals(ch.other_equipment);
  const encLevel = encumbranceLevel(carried.weight, bl);
  const enc = encumbranceTable(bl, basicMove, dodge);

  // Traits
  const traitPoints = {};
  const pts = { attributes: attributesTotal, advantages: 0, perks: 0, disadvantages: 0, quirks: 0, skills: 0, spells: 0 };
  for (const t of ch.traits || []) {
    if (t.disabled) continue;
    const c = traitCost(t);
    traitPoints[t.id] = c;
    pts[traitCategory(t, c)] += c;
  }

  // Skills: two passes so skill-to-skill defaults see bought levels.
  const attrVal = { st, dx, iq, ht, will, per, hp, fp, '10': 10 };
  const skillBonus = (sk) => {
    let s = 0;
    for (const f of feats) {
      if (f.type !== 'skill_bonus') continue;
      if ((f.selection_type || 'skills_with_name') !== 'skills_with_name') continue;
      if (!matches(f.name, sk.name)) continue;
      if (f.specialization && !matches(f.specialization, resolveName(sk.specialization, sk.replacements))) continue;
      s += f.amount;
    }
    return s;
  };
  const skills = ch.skills || [];
  const skillCalc = {};
  const encPenalty = (sk) => (Number(sk.encumbrance_penalty_multiplier) || 0) * Math.min(encLevel, 4);
  // Skill-to-skill defaults use the other skill's level without its own
  // bonuses, so a Talent covering both skills is not counted twice.
  // Techniques build on the parent's full level.
  const lookup = (crit, specCrit, exceptId, full) => {
    let best = null;
    for (const s of skills) {
      if (s.id === exceptId) continue;
      const c = skillCalc[s.id];
      if (!c || c.level == null || !c.bought) continue;
      if (!matches(crit, s.name)) continue;
      if (specCrit && specCrit.qualifier && !matches(specCrit, resolveName(s.specialization, s.replacements))) continue;
      const lv = full ? c.level : c.level - (c.bonus || 0);
      if (best == null || lv > best) best = lv;
    }
    // A wildcard skill (Power-Ups 7) can be rolled in place of any skill it covers.
    for (const w of skills) {
      const c = skillCalc[w.id];
      if (!w.wildcard_covers || !c || c.level == null || w.id === exceptId) continue;
      const hit = w.wildcard_covers.some((cn) => {
        const cv = parseCover(cn);
        if (!matches(crit, cv.name)) return false;
        if (!cv.spec || !specCrit?.qualifier) return true;
        return (specCrit.compare || 'is') === 'is' ? specMatches(cv.spec, specCrit.qualifier) : matches(specCrit, cv.spec);
      });
      if (!hit) continue;
      const lv = full ? c.level : c.level - (c.bonus || 0);
      if (best == null || lv > best) best = lv;
    }
    return best;
  };
  const defaultLevel = (defs, exceptId, full = false) => {
    let best = null, from = null;
    for (const d of defs || []) {
      let lv = null;
      if (d.type === 'skill') lv = lookup(d.name, d.specialization, exceptId, full);
      else if (attrVal[d.type] != null) lv = attrVal[d.type];
      if (lv == null) continue;
      lv += Number(d.modifier) || 0;
      if (best == null || lv > best) { best = lv; from = d; }
    }
    return { level: best, from };
  };
  for (let pass = 0; pass < 2; pass++) {
    for (const sk of skills) {
      const { attr, diff } = splitDifficulty(sk.difficulty);
      const bon = skillBonus(sk) - encPenalty(sk);
      if (!attr) {
        // Technique: based on the parent skill's level plus its default modifier.
        const d = techniqueDefault(sk);
        const parent = d ? defaultLevel([{ ...d, modifier: 0 }], sk.id, true).level : null;
        if (parent == null) { skillCalc[sk.id] = { level: null, rel: null, bought: false }; continue; }
        const mod = Number(d.modifier) || 0;
        let lv = parent + mod + techniqueRel(diff, sk.points);
        if (sk.limit != null && sk.limit !== '') lv = Math.min(lv, parent + Number(sk.limit));
        lv += bon;
        skillCalc[sk.id] = { level: lv, rel: lv - parent, relTo: d.name?.qualifier || '', bought: true, technique: true };
        continue;
      }
      const base = attrVal[attr] ?? 10;
      const defs = sk.defaults || (sk.default ? [sk.default] : []);
      let rel = skillRelLevel(diff, sk.points);
      // Buying up from a skill default (B173): the points that the default
      // level would have cost count as already paid. Attribute defaults don't
      // qualify.
      const skillDef = defaultLevel(defs.filter((d) => d.type === 'skill'), sk.id);
      if (rel != null && skillDef.level != null) {
        const credit = skillPointsFor(diff, skillDef.level - base);
        if (credit > 0) rel = Math.max(rel, skillRelLevel(diff, (Number(sk.points) || 0) + credit));
      }
      const bought = rel != null ? base + rel : null;
      const def = defaultLevel(defs, sk.id);
      let level = bought, fromDefault = false;
      if (def.level != null && (level == null || def.level > level)) { level = def.level; fromDefault = true; }
      if (level != null) level += bon;
      skillCalc[sk.id] = { level, rel: level != null ? level - base : null, attr, bought: bought != null, fromDefault, bonus: bon };
    }
  }
  // Skills covered by a wildcard use the wildcard's relative level against
  // their own attribute, when that beats what the skill has on its own.
  // Situational coverage is only listed (c.situational), never applied.
  const wildcards = skills.filter((w) => w.wildcard_covers && skillCalc[w.id]?.level != null);
  for (const sk of skills) {
    if (sk.wildcard_covers) continue;
    const c = skillCalc[sk.id];
    const { attr } = splitDifficulty(sk.difficulty);
    if (!c || !attr) continue;
    const spec = resolveName(sk.specialization, sk.replacements);
    const covers = (list) => (list || []).some((cn) => coverMatches(cn, sk.name, spec));
    const wildLevel = (w) => (attrVal[attr] ?? 10) + skillCalc[w.id].rel;
    for (const w of wildcards) {
      if (!covers(w.wildcard_covers)) continue;
      const lv = wildLevel(w);
      if (c.level == null || lv > c.level) {
        Object.assign(c, { level: lv, rel: lv - (attrVal[attr] ?? 10), attr, fromDefault: false, viaWildcard: w.name });
      }
    }
    for (const w of wildcards) {
      if (covers(w.wildcard_covers)) continue;
      const lv = wildLevel(w);
      if (c.level != null && lv <= c.level) continue;
      for (const g of w.wildcard_situational || []) {
        if (!covers(g.skills)) continue;
        (c.situational ||= []).push({ wildcard: w.name, level: lv, when: g.when });
      }
    }
  }
  for (const sk of skills) pts.skills += Number(sk.points) || 0;
  const magicWild = skills.filter((w) => w.wildcard_spells && skillCalc[w.id]?.level != null)
    .reduce((best, w) => Math.max(best, skillCalc[w.id].level), -Infinity);

  // Spells
  const spellCalc = {};
  for (const sp of ch.spells || []) {
    const { attr, diff } = splitDifficulty(sp.difficulty || 'iq/h');
    const base = attrVal[attr] ?? iq;
    const rel = skillRelLevel(diff, sp.points);
    let bon = 0;
    for (const f of feats) {
      if (f.type !== 'spell_bonus') continue;
      const m = f.match || 'all_colleges';
      const colleges = [].concat(sp.college || []);
      if (m === 'all_colleges') bon += f.amount;
      else if (m === 'college_name' && colleges.some((c) => matches(f.name, c))) bon += f.amount;
      else if (m === 'spell_name' && matches(f.name, sp.name)) bon += f.amount;
      else if (m === 'power_source_name' && matches(f.name, sp.power_source)) bon += f.amount;
    }
    let level = rel != null ? base + rel + bon : null;
    let viaWildcard;
    // Magic! (Power-Ups 7): any spell at wildcard level minus its prerequisite count.
    if (magicWild > -Infinity) {
      const lv = magicWild - (Number(sp.prereq_count) || 0);
      if (level == null || lv > level) { level = lv; viaWildcard = 'Magic!'; }
    }
    spellCalc[sp.id] = { level, rel: level != null ? level - base : null, viaWildcard };
    pts.spells += Number(sp.points) || 0;
  }

  // Reactions and conditional modifiers
  const reactions = feats.filter((f) => f.type === 'reaction_bonus' && f.amount);
  const conditionals = feats.filter((f) => f.type === 'conditional_modifier' && f.amount);

  // DR by location
  const dr = Object.fromEntries(DR_LOCATIONS.map((l) => [l, 0]));
  for (const f of feats) {
    if (f.type !== 'dr_bonus') continue;
    const locs = f.locations || (f.location ? [f.location] : ['torso']);
    for (const l of locs) {
      // GCS traits like Damage Resistance pair "all" with a negative "eye"
      // entry, so "all" really does include the eyes here.
      if (l === 'all') { for (const k of DR_LOCATIONS) dr[k] += f.amount; }
      else if (l in dr) dr[l] += f.amount;
    }
  }
  dr.eye = Math.max(0, dr.eye);

  const parryBonus = b('parry');
  const blockBonus = b('block');

  const weaponLevel = (w) => defaultLevel(w.defaults || []).level;
  const weaponDamage = (w, ratedST) => {
    const d = w.damage || {};
    const useST = ratedST ? Math.min(strikeST, ratedST) : strikeST;
    const table = damageFor(useST);
    let dice = { n: 0, add: 0 };
    const st = String(d.st || '');
    if (st.startsWith('thr')) dice = parseDice(table.thr);
    else if (st.startsWith('sw')) dice = parseDice(table.sw);
    const bd = parseDice(d.base);
    if (bd) dice = { n: dice.n + bd.n, add: dice.add + bd.add };
    let s = formatDice(dice);
    if (d.armor_divisor && Number(d.armor_divisor) !== 1) s += `(${d.armor_divisor})`;
    if (d.type) s += ' ' + d.type;
    if (d.fragmentation) s += ` [${d.fragmentation}]`;
    return s;
  };
  const melee = [], ranged = [];
  const addWeapons = (owner, list, ratedST, extra) => {
    for (const w of list || []) {
      const level = weaponLevel(w);
      const row = { owner, usage: w.usage || '', level, damage: weaponDamage(w, ratedST), strength: w.strength || '', notes: w.usage_notes || '', ...extra };
      if (w.reach != null || w.parry != null || w.block != null) {
        const pm = String(w.parry ?? '').match(/^([+-]?\d+)(.*)$/);
        row.reach = w.reach || '';
        row.parry = pm && level != null ? `${Math.floor(level / 2) + 3 + Number(pm[1]) + parryBonus}${pm[2] || ''}` : (w.parry || '');
        const bm = String(w.block ?? '').match(/^([+-]?\d+)(.*)$/);
        row.block = bm && level != null ? `${Math.floor(level / 2) + 3 + Number(bm[1]) + blockBonus}${bm[2] || ''}` : (w.block || '');
        melee.push(row);
      } else {
        const rng = String(w.range || '').replace(/x([\d.]+)/g, (_, k) => String(Math.round(Number(k) * (ratedST ? Math.min(strikeST, ratedST) : strikeST))));
        Object.assign(row, { acc: w.accuracy || '', range: rng, rof: w.rate_of_fire || '', shots: w.shots || '', bulk: w.bulk || '', recoil: w.recoil || '' });
        ranged.push(row);
      }
    }
  };
  for (const t of allTraits(ch.traits)) addWeapons(resolveName(t.name, t.replacements), t.weapons, 0, { kind: 'trait' });
  for (const { e } of allEquipment(ch.equipment)) addWeapons(resolveName(e.description, e.replacements), e.weapons, Number(e.rated_strength) || 0, { kind: 'equipment', cost: e.base_value, weight: e.base_weight, lc: e.legality_class });
  for (const sp of ch.spells || []) addWeapons(sp.name, sp.weapons, 0, { kind: 'spell' });

  const spent = pts.attributes + pts.advantages + pts.perks + pts.disadvantages + pts.quirks + pts.skills + pts.spells;
  const total = Number(ch.total_points) || 0;

  return {
    values, adj, attrPoints, bonus,
    hpCurrent: hp - getDamage(ch, 'hp'),
    fpCurrent: fp - getDamage(ch, 'fp'),
    frightCheck: will + b('fright_check'),
    senses: { vision: per + b('vision'), hearing: per + b('hearing'), taste_smell: per + b('taste_smell'), touch: per + b('touch') },
    liftST, strikeST, basicLift: bl, thrust: dmg.thr, swing: dmg.sw,
    dodge, parryBonus, blockBonus,
    carried, other, encLevel, enc,
    traitPoints, skills: skillCalc, spells: spellCalc,
    points: { ...pts, spent, total, unspent: total - spent },
    reactions, conditionals, dr, melee, ranged,
  };
}
