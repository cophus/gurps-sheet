// Entry summaries: used in the picker preview and the side drawer.

import { html } from '../../vendor/preact-htm.module.js';
import { describe, SOURCE_NAMES } from '../library.js';
import { resolveName, traitCost, splitDifficulty } from '../rules.js';
import { signed } from './common.js';

const DIFF = { e: 'E', a: 'A', h: 'H', vh: 'VH', w: 'W' };

export function diffLabel(d) {
  const { attr, diff } = splitDifficulty(d);
  return attr ? `${attr === 'will' ? 'Will' : attr === 'per' ? 'Per' : attr.toUpperCase()}/${DIFF[diff] || diff}` : `${DIFF[diff] || diff} technique`;
}

export function traitCostLabel(e) {
  const base = Number(e.base_points) || 0;
  const ppl = Number(e.points_per_level) || 0;
  let s = ppl ? `${base ? `${base} + ` : ''}${ppl}/level` : String(base);
  if (e.cr) s += ' (self-control)';
  return s;
}

export function entryMeta(kind, e) {
  switch (kind) {
    case 'traits': return traitCostLabel(e);
    case 'skills': {
      const d = e.default || (!splitDifficulty(e.difficulty).attr && (e.defaults || [])[0]);
      const base = d?.name?.qualifier;
      if (e.wildcard_covers) return `${diffLabel(e.difficulty)} · wildcard`;
      return base ? `${diffLabel(e.difficulty)} · ${base.startsWith('@') ? 'any ' + base.replace(/@/g, '').toLowerCase() : base}` : diffLabel(e.difficulty);
    }
    case 'spells': return `${(e.college || []).join(', ')} · ${diffLabel(e.difficulty)}`;
    case 'modifiers': return e.cost_adj || '';
    default: return [e.base_value != null && `$${e.base_value}`, e.base_weight].filter(Boolean).join(' · ');
  }
}

export function refLabel(e) {
  return [SOURCE_NAMES[e.src], e.reference].filter(Boolean).join(' · ');
}

function defaultsLabel(e) {
  const defs = e.defaults || (e.default ? [e.default] : []);
  return defs.map((d) => {
    const m = Number(d.modifier) || 0;
    const who = d.type === 'skill'
      ? `${resolveName(d.name?.qualifier || '', e.replacements)}${d.specialization?.qualifier ? ` (${d.specialization.qualifier})` : ''}`
      : d.type === '10' ? '10' : d.type.toUpperCase();
    return `${who}${m ? signed(m) : ''}`;
  }).join(', ');
}

function weaponLines(e) {
  return (e.weapons || []).map((w) => {
    const d = w.damage || {};
    const dmg = `${d.st || ''}${d.base ? (d.st && !String(d.base).startsWith('-') ? '+' : '') + d.base : ''} ${d.type || ''}`.trim();
    const bits = [w.usage, dmg, w.reach && `reach ${w.reach}`, w.parry && `parry ${w.parry}`, w.accuracy && `acc ${w.accuracy}`, w.range && `range ${w.range}`, w.strength && `ST ${w.strength}`];
    return bits.filter(Boolean).join(' · ');
  });
}

export function EntrySummary({ kind, entry: e, descs, cost }) {
  const name = e.name || e.description || '';
  const short = describe(descs, kind, name);
  const title = resolveName(name, e.replacements).replace(/@/g, '');
  const facts = [];
  if (kind === 'traits') facts.push(['Cost', cost != null ? String(cost) : traitCostLabel(e)]);
  if (kind === 'skills') {
    facts.push(['Type', diffLabel(e.difficulty)]);
    if (e.wildcard_covers?.length) facts.push(['Covers', e.wildcard_covers.join(', ')]);
    if (e.wildcard_spells) facts.push(['Covers', 'every spell, at minus its prerequisite count']);
    if (e.wildcard_situational?.length) facts.push(['Sometimes', e.wildcard_situational.map((g) => `${g.when}: ${g.skills.join(', ')}`).join('. ')]);
    if (e.wildcard_note) facts.push(['Note', e.wildcard_note]);
    const d = defaultsLabel(e);
    if (d) facts.push([splitDifficulty(e.difficulty).attr ? 'Defaults' : 'Default', d]);
    if (e.limit != null && !splitDifficulty(e.difficulty).attr) facts.push(['Max', `default ${signed(Number(e.limit))}`]);
  }
  if (kind === 'spells') {
    facts.push(['College', (e.college || []).join(', ')], ['Class', e.spell_class], ['Type', diffLabel(e.difficulty)],
      ['Cost', `${e.casting_cost}${e.maintenance_cost && e.maintenance_cost !== '-' ? ` (maintain ${e.maintenance_cost})` : ''}`],
      ['Time', e.casting_time], ['Duration', e.duration]);
    if (e.resist) facts.push(['Resisted by', e.resist]);
  }
  if (kind === 'equipment' || kind === 'other_equipment') {
    facts.push(['Cost', e.base_value != null ? `$${e.base_value}` : ''], ['Weight', e.base_weight], ['TL', e.tech_level], ['LC', e.legality_class]);
    const dr = (e.features || []).filter((f) => f.type === 'dr_bonus');
    if (dr.length) facts.push(['DR', dr.map((f) => `${f.amount} (${(f.locations || [f.location]).join(', ')})`).join('; ')]);
  }
  const weapons = weaponLines(e);
  const mods = kind === 'traits' ? (e.modifiers || []).flatMap((m) => (m.children ? m.children : [m])) : [];
  return html`<div class="entry-summary">
    <h3>${title}</h3>
    <div class="es-ref">${refLabel(e)}</div>
    ${short ? html`<p class="es-desc">${short}</p>` : html`<p class="es-desc muted">No short description yet. See ${e.reference || 'the source book'}.</p>`}
    ${e.local_notes && !/^@[^@]+@$/.test(e.local_notes) && html`<p class="es-notes">${resolveName(e.local_notes, e.replacements)}</p>`}
    <dl class="es-facts">${facts.filter((f) => f[1]).map(([k, v]) => html`<dt>${k}</dt><dd>${v}</dd>`)}</dl>
    ${weapons.length > 0 && html`<ul class="es-list">${weapons.map((w) => html`<li>${w}</li>`)}</ul>`}
    ${mods.length > 0 && html`<div class="es-mods"><span class="muted">Modifiers:</span> ${mods.slice(0, 14).map((m) => `${m.name}${m.local_notes && m.local_notes.length < 30 ? ` (${m.local_notes})` : ''}${m.cost_adj ? ` ${m.cost_adj}` : ''}`).join(', ')}${mods.length > 14 ? ', …' : ''}</div>`}
  </div>`;
}

export function Drawer({ item, descs, onClose }) {
  if (!item) return null;
  return html`<aside class="drawer" role="dialog" aria-label="Details">
    <button type="button" class="icon-btn drawer-close" title="Close" onClick=${onClose}>×</button>
    <${EntrySummary} kind=${item.kind} entry=${item.entry} descs=${descs} cost=${item.kind === 'traits' ? traitCost(item.entry) : null} />
  </aside>`;
}
