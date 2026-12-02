import { html, useState, useContext } from '../../vendor/preact-htm.module.js';
import {
  compute, getAdj, resolveName, placeholders, traitCategory, splitDifficulty, ENC_LEVELS, DR_LOCATIONS,
} from '../rules.js';
import { fromLibrary, customEntry, displayName } from '../model.js';
import { loadKind } from '../library.js';
import { AppCtx, Card, Field, Stepper, IconButton, signed, num, cls } from './common.js';
import { Picker } from './picker.js';
import { diffLabel } from './detail.js';

// ---------------------------------------------------------------------------
// Small helpers

const setAdj = (ch, id, v) => {
  const a = ch.attributes.find((x) => x.attr_id === id);
  if (a) a.adj = v; else ch.attributes.push({ attr_id: id, adj: v });
};
const setDamage = (ch, id, v) => {
  const a = ch.attributes.find((x) => x.attr_id === id);
  if (a) a.damage = v;
};

// Skill point breakpoints: 1, 2, 4, 8, 12, ...
const upPts = (p) => (p < 1 ? 1 : p < 2 ? 2 : p < 4 ? 4 : p + 4 - (p % 4));
const downPts = (p) => (p <= 1 ? 0 : p <= 2 ? 1 : p <= 4 ? 2 : p % 4 ? p - (p % 4) : p - 4);
const scaled = (f, k) => (p) => k * f(p / k);

const isLangOrCulture = (t) => /^(Sign )?Language\b/.test(t.name || '') || /^Cultural Familiarity/.test(t.name || '');

function NameWithSlots({ entry, field = 'name', update }) {
  const text = entry[field] || '';
  const parts = text.split(/(@[^@]+@)/g).filter(Boolean);
  return html`<span class="slot-name">${parts.map((p) => {
    const m = p.match(/^@([^@]+)@$/);
    if (!m) return html`<span>${p}</span>`;
    const key = m[1];
    const val = entry.replacements?.[key] ?? '';
    return html`<input class="slot" placeholder=${key} value=${val} size=${Math.max(key.length, val.length, 4)}
      onInput=${(e) => update(() => { entry.replacements = { ...(entry.replacements || {}), [key]: e.target.value }; })} />`;
  })}</span>`;
}

function InfoBtn({ kind, entry }) {
  const { inspect } = useContext(AppCtx);
  return html`<${IconButton} icon="ⓘ" title="Show description" className="info" onClick=${() => inspect(kind, entry)} />`;
}

function RemoveBtn({ onClick }) {
  return html`<${IconButton} icon="×" title="Remove" className="remove" onClick=${onClick} />`;
}

const removeFrom = (list, item) => {
  const i = list.indexOf(item);
  if (i >= 0) list.splice(i, 1);
};

// ---------------------------------------------------------------------------
// Identity & portrait

function portraitSrc(b64) {
  if (!b64) return null;
  if (b64.startsWith('data:')) return b64;
  const type = b64.startsWith('iVBOR') ? 'png' : b64.startsWith('/9j/') ? 'jpeg' : 'webp';
  return `data:image/${type};base64,${b64}`;
}

async function readPortrait(file) {
  const img = await createImageBitmap(file);
  const s = Math.min(1, 400 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * s);
  c.height = Math.round(img.height * s);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  let url = c.toDataURL('image/webp', 0.85);
  if (!url.startsWith('data:image/webp')) url = c.toDataURL('image/jpeg', 0.85);
  return url.split(',')[1];
}

function Identity({ ch, calc, update }) {
  const p = ch.profile;
  const set = (k) => (v) => update(() => { p[k] = v; });
  const onPortrait = async (e) => {
    const f = e.target.files?.[0];
    if (f) { const b = await readPortrait(f); update(() => { p.portrait = b; }); }
  };
  const src = portraitSrc(p.portrait);
  return html`<${Card} className="identity" id="identity">
    <div class="identity-grid">
      <label class="portrait" title="Click to set a portrait">
        ${src ? html`<img src=${src} alt="" />` : html`<span class="muted">Portrait</span>`}
        <input type="file" accept="image/*" onChange=${onPortrait} hidden />
      </label>
      <div class="identity-fields">
        <input class="char-name" value=${p.name} placeholder="Character name" onInput=${(e) => set('name')(e.target.value)} aria-label="Character name" />
        <div class="field-row">
          <${Field} label="Player" value=${p.player_name} onInput=${set('player_name')} />
          <${Field} label="Point total" type="number" value=${ch.total_points} className="narrow" onInput=${(v) => update(() => { ch.total_points = v === '' ? 0 : v; })} />
          <label class="field narrow"><span class="field-label">Unspent</span><output class=${cls(calc.points.unspent < 0 && 'neg')}>${calc.points.unspent}</output></label>
        </div>
        <div class="field-row">
          <${Field} label="TL" value=${p.tech_level} className="narrow" onInput=${set('tech_level')} />
          <${Field} label="SM" type="number" value=${p.SM ?? 0} className="narrow" onInput=${(v) => set('SM')(v === '' ? 0 : v)} />
          <${Field} label="Age" value=${p.age} className="narrow" onInput=${set('age')} />
          <${Field} label="Height" value=${p.height} className="narrow" onInput=${set('height')} />
          <${Field} label="Weight" value=${p.weight} className="narrow" onInput=${set('weight')} />
        </div>
        <div class="field-row">
          <${Field} label="Gender" value=${p.gender} onInput=${set('gender')} />
          <${Field} label="Hair" value=${p.hair} onInput=${set('hair')} />
          <${Field} label="Eyes" value=${p.eyes} onInput=${set('eyes')} />
          <${Field} label="Skin" value=${p.skin} onInput=${set('skin')} />
        </div>
      </div>
    </div>
  </${Card}>`;
}

function Points({ calc, ch }) {
  const p = calc.points;
  const rows = [
    ['Attributes', p.attributes], ['Advantages', p.advantages], ['Perks', p.perks],
    ['Disadvantages', p.disadvantages], ['Quirks', p.quirks], ['Skills', p.skills], ['Spells', p.spells],
  ];
  const quirkCount = (ch.traits || []).filter((t) => traitCategory(t, calc.traitPoints[t.id]) === 'quirks').length;
  return html`<${Card} title="Points" className="points" id="points">
    <table class="pts">
      ${rows.map(([k, v]) => html`<tr><th>${k}</th><td>${v}</td></tr>`)}
      <tr class="sum"><th>Spent</th><td>${p.spent}</td></tr>
      <tr class=${cls('sum', p.unspent < 0 && 'neg')}><th>Unspent</th><td>${p.unspent}</td></tr>
    </table>
    ${quirkCount > 5 && html`<p class="warn">You have ${quirkCount} quirks; the usual limit is 5.</p>`}
  </${Card}>`;
}

// ---------------------------------------------------------------------------
// Attributes and derived values

function AttrRow({ ch, calc, update, id, label, step = 1, hint }) {
  const value = calc.values[id];
  const adj = getAdj(ch, id);
  const base = value - adj;
  return html`<tr>
    <th title=${hint}>${label}</th>
    <td><${Stepper} value=${value} step=${step} width=${id === 'basic_speed' ? 4 : 2}
      onChange=${(v) => update(() => setAdj(ch, id, id === 'basic_speed' ? Math.round((v - base) * 4) / 4 : v - base))} /></td>
    <td class="cost">[${calc.attrPoints[id]}]</td>
  </tr>`;
}

function Attributes({ ch, calc, update }) {
  const pool = (id, label) => html`<tr>
    <th>${label}</th>
    <td><${Stepper} value=${calc[`${id}Current`]} onChange=${(v) => update(() => setDamage(ch, id, calc.values[id] - v))} width=${2} /></td>
    <td class="muted small">of ${calc.values[id]}</td>
  </tr>`;
  return html`<${Card} title="Attributes" className="attributes" id="attributes">
    <div class="attr-cols">
      <table class="attr">
        <${AttrRow} ...${{ ch, calc, update }} id="st" label="ST" hint="Strength: 10 points per level" />
        <${AttrRow} ...${{ ch, calc, update }} id="dx" label="DX" hint="Dexterity: 20 points per level" />
        <${AttrRow} ...${{ ch, calc, update }} id="iq" label="IQ" hint="Intelligence: 20 points per level" />
        <${AttrRow} ...${{ ch, calc, update }} id="ht" label="HT" hint="Health: 10 points per level" />
      </table>
      <table class="attr">
        <${AttrRow} ...${{ ch, calc, update }} id="hp" label="HP" hint="Hit Points: 2 points per HP" />
        <${AttrRow} ...${{ ch, calc, update }} id="will" label="Will" hint="5 points per level" />
        <${AttrRow} ...${{ ch, calc, update }} id="per" label="Per" hint="Perception: 5 points per level" />
        <${AttrRow} ...${{ ch, calc, update }} id="fp" label="FP" hint="Fatigue Points: 3 points per FP" />
      </table>
      <table class="attr">
        <${AttrRow} ...${{ ch, calc, update }} id="basic_speed" label="Speed" step=${0.25} hint="Basic Speed: 5 points per ±0.25" />
        <${AttrRow} ...${{ ch, calc, update }} id="basic_move" label="Move" hint="Basic Move: 5 points per yard/second" />
        ${pool('hp', 'Current HP')}
        ${pool('fp', 'Current FP')}
      </table>
    </div>
  </${Card}>`;
}

function Derived({ calc }) {
  return html`<${Card} title="Lift, damage & encumbrance" className="derived" id="derived">
    <div class="derived-top">
      <div><span class="k">Basic Lift</span><span class="v">${calc.basicLift} lb</span></div>
      <div><span class="k">Thrust</span><span class="v">${calc.thrust}</span></div>
      <div><span class="k">Swing</span><span class="v">${calc.swing}</span></div>
      <div><span class="k">Fright Check</span><span class="v">${calc.frightCheck}</span></div>
    </div>
    <table class="enc">
      <thead><tr><th>Encumbrance</th><th>Max load</th><th>Move</th><th>Dodge</th></tr></thead>
      <tbody>${calc.enc.map((e) => html`<tr class=${cls(e.level === calc.encLevel && 'cur')}>
        <td>${e.name} (${e.level})</td><td>${e.max} lb</td><td>${e.move}</td><td>${e.dodge}</td></tr>`)}</tbody>
    </table>
    <p class="small muted">Carrying ${num(calc.carried.weight)} lb${calc.encLevel > 4 ? html` <span class="neg">(over X-Heavy)</span>` : ''}.</p>
  </${Card}>`;
}

function Reactions({ calc }) {
  const items = [...calc.reactions.map((r) => ({ ...r, kind: 'Reaction' })), ...calc.conditionals.map((r) => ({ ...r, kind: 'Conditional' }))];
  return html`<${Card} title="Reaction & conditional modifiers" className="reactions" id="reactions">
    ${items.length ? html`<table class="list compact">
      ${items.map((r) => html`<tr><td class="num">${signed(r.amount)}</td><td>${r.situation}<div class="muted small">${r.kind} · ${r.source}</div></td></tr>`)}
    </table>` : html`<p class="muted small">Traits like Appearance, Charisma, Reputation, and Social Stigma list their reaction modifiers here automatically.</p>`}
  </${Card}>`;
}

// ---------------------------------------------------------------------------
// Traits

function ModifierEditor({ t, update }) {
  const groups = [];
  const walk = (mods, group) => {
    const leaves = mods.filter((m) => !m.children);
    if (leaves.length) groups.push({ group, mods: leaves });
    for (const m of mods) if (m.children) walk(m.children, m.name);
  };
  walk(t.modifiers || [], null);
  // Traits like Appearance are a list of mutually exclusive point-cost
  // options with no base cost: show those as one radio group.
  const leaves = groups.flatMap((g) => g.mods);
  const exclusive = !Number(t.base_points) && !t.points_per_level && leaves.length > 1
    && new Set(leaves.map((m) => m.name)).size === leaves.length
    && leaves.every((m) => !m.cost_adj || /^[+-]?\d+$/.test(String(m.cost_adj).trim()));
  if (exclusive) {
    return html`<div class="mods"><div class="mod-radio">
      ${leaves.map((m) => html`<label class="mod"><input type="radio" name=${`${t.id}-x`} checked=${!m.disabled}
        onChange=${() => update(() => { for (const o of leaves) o.disabled = o !== m; })} />
        ${m.name} <span class="muted">${m.cost_adj || '0'}</span></label>`)}
    </div></div>`;
  }
  const label = (m) => html`${m.name}${m.local_notes ? html` <span class="muted">(${resolveName(m.local_notes, t.replacements)})</span>` : ''}`;
  return html`<div class="mods">${groups.map(({ group, mods }) => {
    const byName = {};
    for (const m of mods) (byName[m.name] ||= []).push(m);
    return html`<div class="mod-group">
      ${group && html`<div class="mod-group-name">${group}</div>`}
      ${Object.entries(byName).map(([name, ms]) => ms.length > 1
        ? html`<div class="mod-radio"><span class="mod-radio-name">${name}:</span>
            ${ms.map((m) => html`<label class="mod"><input type="radio" name=${`${t.id}-${name}`} checked=${!m.disabled}
              onChange=${() => update(() => { for (const o of ms) o.disabled = o !== m; })} />
              ${m.local_notes ? resolveName(m.local_notes, t.replacements) : m.name} <span class="muted">${m.cost_adj || '0'}</span></label>`)}
            <label class="mod"><input type="radio" name=${`${t.id}-${name}`} checked=${ms.every((m) => m.disabled)}
              onChange=${() => update(() => { for (const o of ms) o.disabled = true; })} /> <span class="muted">none</span></label>
          </div>`
        : ms.map((m) => html`<label class="mod"><input type="checkbox" checked=${!m.disabled}
            onChange=${(e) => update(() => { m.disabled = !e.target.checked; })} /> ${label(m)}
            <span class="muted">${m.cost_adj || ''}</span>
            ${m.levels != null && html`<${Stepper} value=${m.levels} min=${1} width=${2} onChange=${(v) => update(() => { m.levels = v; })} />`}
          </label>`))}
    </div>`;
  })}</div>`;
}

const CR_LABELS = { 6: '6 (×2)', 9: '9 (×1.5)', 12: '12 (×1)', 15: '15 (×½)' };

// Ids of custom entries just added, so their rows open ready for editing.
const fresh = new Set();
const addFresh = (list, entry) => { fresh.add(entry.id); list.push(entry); };
const byName = (a, b) => displayName(a).localeCompare(displayName(b), undefined, { sensitivity: 'base' });
const isWildcard = (s) => splitDifficulty(s.difficulty).diff === 'w' || Boolean(s.wildcard_covers);
// Regular skills A-Z, then wildcard skills A-Z.
const skillOrder = (a, b) => isWildcard(a) - isWildcard(b) || byName(a, b);

function CustomBtn({ label = '+ Custom', title, onClick }) {
  return html`<button type="button" class="btn small" title=${title} onClick=${onClick}>${label}</button>`;
}

const TRAIT_TYPES = ['Advantage', 'Perk', 'Disadvantage', 'Quirk'];

function TraitEditor({ t, update }) {
  const tags = t.tags || [];
  const type = TRAIT_TYPES.slice().reverse().find((x) => tags.includes(x)) || 'Advantage';
  const num = (v) => (v === '' ? 0 : Number(v) || 0);
  return html`<div class="edit-grid">
    <label class="field wide"><span class="field-label">Name</span>
      <input value=${t.name} onInput=${(e) => update(() => { t.name = e.target.value; })} /></label>
    <label class="field narrow"><span class="field-label">Type</span>
      <select value=${type} onChange=${(e) => update(() => { t.tags = [...tags.filter((x) => !TRAIT_TYPES.includes(x)), e.target.value]; })}>
        ${TRAIT_TYPES.map((x) => html`<option value=${x}>${x}</option>`)}</select></label>
    <label class="field narrow"><span class="field-label">Base cost</span>
      <input type="number" value=${t.base_points ?? 0} onInput=${(e) => update(() => { t.base_points = num(e.target.value); })} /></label>
    <label class="field narrow"><span class="field-label">Per level</span>
      <input type="number" value=${t.points_per_level ?? 0} onInput=${(e) => update(() => {
        t.points_per_level = num(e.target.value);
        t.can_level = t.points_per_level !== 0;
        if (t.can_level && !t.levels) t.levels = 1;
      })} /></label>
    <label class="field narrow"><span class="field-label">Self-control</span>
      <select value=${t.cr || 0} onChange=${(e) => update(() => { t.cr = Number(e.target.value) || undefined; })}>
        <option value="0">none</option>${[6, 9, 12, 15].map((c) => html`<option value=${c}>${CR_LABELS[c]}</option>`)}</select></label>
    <label class="field narrow"><span class="field-label">Page</span>
      <input value=${t.reference || ''} placeholder="B123" onInput=${(e) => update(() => { t.reference = e.target.value; })} /></label>
  </div>`;
}

function TraitRow({ t, cost, update, list }) {
  const [open, setOpen] = useState(() => fresh.delete(t.id));
  const custom = !t.reference || t.custom;
  const canLevel = Boolean(t.can_level || t.points_per_level);
  const mods = (t.modifiers || []).flatMap((m) => m.children || [m]);
  const nMods = mods.length;
  const nOn = mods.filter((m) => !m.disabled).length;
  return html`<li class=${cls('trait', open && 'open')}>
    <div class="row">
      <span class="name">${custom
        ? html`<input class="plain name-in" value=${t.name} placeholder="Name" onInput=${(e) => update(() => { t.name = e.target.value; t.custom = true; })} />`
        : html`<${NameWithSlots} entry=${t} update=${update} />`}
        ${nOn > 0 && !open && html`<span class="mod-summary">${mods.filter((m) => !m.disabled).map((m) => (m.local_notes && m.local_notes.length < 24 ? m.local_notes : m.name)).join(', ')}</span>`}
      </span>
      ${canLevel && html`<${Stepper} value=${t.levels ?? 0} min=${0} width=${2} title="Level" onChange=${(v) => update(() => { t.levels = v; })} />`}
      ${t.cr ? html`<select class="cr" title="Self-control roll" value=${t.cr} onChange=${(e) => update(() => { t.cr = Number(e.target.value); })}>
        ${[6, 9, 12, 15].map((c) => html`<option value=${c}>CR ${CR_LABELS[c]}</option>`)}</select>` : ''}
      <button type="button" class=${cls('more', (nMods || open) && 'has')} title="Edit, modifiers, and notes" onClick=${() => setOpen(!open)}>${nMods ? `${nOn}/${nMods} mods` : 'edit'}</button>
      <span class="cost">${cost}</span>
      <${InfoBtn} kind="traits" entry=${t} />
      <${RemoveBtn} onClick=${() => update(() => removeFrom(list, t))} />
    </div>
    ${open && html`<div class="row-detail">
      ${custom ? html`<${TraitEditor} t=${t} update=${update} />`
        : html`<details class="customize"><summary>Edit name, cost, or self-control</summary><${TraitEditor} t=${t} update=${update} /></details>`}
      ${nMods > 0 && html`<${ModifierEditor} t=${t} update=${update} />`}
      <textarea class="notes" placeholder="Notes" value=${t.userdesc || ''} onInput=${(e) => update(() => { t.userdesc = e.target.value; })}></textarea>
    </div>`}
  </li>`;
}

const TRAIT_FILTERS = {
  advantages: [
    { key: 'adv', label: 'Advantages', test: (e) => (e.tags || []).includes('Advantage') && !isLangOrCulture(e) },
    { key: 'perk', label: 'Perks', test: (e) => (e.tags || []).includes('Perk') },
    { key: 'all', label: 'All traits', test: null },
  ],
  disadvantages: [
    { key: 'dis', label: 'Disadvantages', test: (e) => (e.tags || []).includes('Disadvantage') },
    { key: 'quirk', label: 'Quirks', test: (e) => (e.tags || []).includes('Quirk') },
    { key: 'all', label: 'All traits', test: null },
  ],
};

function Traits({ ch, calc, update, which }) {
  const cats = which === 'advantages' ? ['advantages', 'perks'] : ['disadvantages', 'quirks'];
  const rows = ch.traits.filter((t) => !isLangOrCulture(t) && cats.includes(traitCategory(t, calc.traitPoints[t.id]))).sort(byName);
  const total = rows.reduce((s, t) => s + calc.traitPoints[t.id], 0);
  const title = which === 'advantages' ? 'Advantages & perks' : 'Disadvantages & quirks';
  const adv = which === 'advantages';
  const addCustom = () => update(() => addFresh(ch.traits, {
    ...customEntry('traits', adv ? 'New advantage' : 'New disadvantage'), base_points: adv ? 5 : -5, tags: [adv ? 'Advantage' : 'Disadvantage'], custom: true,
  }));
  return html`<${Card} title=${title} className=${`traits ${which}`} id=${which}
      actions=${html`<${CustomBtn} title=${adv ? 'Add your own advantage or perk' : 'Add your own disadvantage or quirk'} onClick=${addCustom} /><span class="total">${total}</span>`}>
    <ul class="rows">${rows.map((t) => html`<${TraitRow} key=${t.id} t=${t} cost=${calc.traitPoints[t.id]} update=${update} list=${ch.traits} />`)}</ul>
    <${Picker} kind="traits" placeholder=${which === 'advantages' ? 'Add an advantage or perk…' : 'Add a disadvantage or quirk…'}
      filters=${TRAIT_FILTERS[which]}
      onPick=${(e) => update(() => ch.traits.push(fromLibrary('traits', e, ch)))}
      onCustom=${(name) => update(() => addFresh(ch.traits, { ...customEntry('traits', name), base_points: adv ? 5 : -5, tags: [adv ? 'Advantage' : 'Disadvantage'], custom: true }))} />
  </${Card}>`;
}

// ---------------------------------------------------------------------------
// Languages and cultural familiarities

const LEVELS = ['None', 'Broken', 'Accented', 'Native'];

function langLevel(t, kind) {
  const on = (t.modifiers || []).find((m) => m.name === kind && !m.disabled);
  return on ? on.local_notes : 'None';
}
function setLangLevel(t, kind, level) {
  for (const m of t.modifiers || []) if (m.name === kind) m.disabled = m.local_notes !== level;
}
const nativeMod = (t) => (t.modifiers || []).find((m) => m.name === 'Native');

function Languages({ ch, calc, update }) {
  const rows = ch.traits.filter(isLangOrCulture);
  const addFrom = async (name) => {
    const all = await loadKind('traits');
    const e = all.find((x) => x.name === name);
    if (e) update(() => ch.traits.push(fromLibrary('traits', e, ch)));
  };
  return html`<${Card} title="Languages & cultures" className="languages" id="languages"
      actions=${html`<span class="total">${rows.reduce((s, t) => s + calc.traitPoints[t.id], 0)}</span>`}>
    <table class="list">
      ${rows.map((t) => {
        const isLang = !t.name.startsWith('Cultural');
        const nat = nativeMod(t);
        return html`<tr key=${t.id}>
          <td class="name"><${NameWithSlots} entry=${t} update=${update} /></td>
          ${isLang ? html`
            <td><label class="small muted">Spoken <select value=${langLevel(t, 'Spoken')} onChange=${(e) => update(() => setLangLevel(t, 'Spoken', e.target.value))}>
              ${LEVELS.map((l) => html`<option value=${l}>${l}</option>`)}</select></label></td>
            <td><label class="small muted">Written <select value=${langLevel(t, 'Written')} onChange=${(e) => update(() => setLangLevel(t, 'Written', e.target.value))}>
              ${LEVELS.map((l) => html`<option value=${l}>${l}</option>`)}</select></label></td>` : html`<td colspan="2"></td>`}
          <td>${nat && html`<label class="small" title="Your native language or culture is free"><input type="checkbox" checked=${!nat.disabled}
            onChange=${(e) => update(() => { nat.disabled = !e.target.checked; })} /> native</label>`}</td>
          <td class="cost">${calc.traitPoints[t.id]}</td>
          <td class="btns"><${InfoBtn} kind="traits" entry=${t} /><${RemoveBtn} onClick=${() => update(() => removeFrom(ch.traits, t))} /></td>
        </tr>`;
      })}
    </table>
    <div class="btn-row">
      <button type="button" class="btn small" onClick=${() => addFrom('Language: @Language@')}>+ Language</button>
      <button type="button" class="btn small" onClick=${() => addFrom('Cultural Familiarity (@Culture@)')}>+ Cultural familiarity</button>
    </div>
  </${Card}>`;
}

// ---------------------------------------------------------------------------
// Skills and spells

function DiffEditor({ entry, update, kinds = ['e', 'a', 'h', 'vh', 'w'] }) {
  const { attr, diff } = splitDifficulty(entry.difficulty);
  if (!attr) return html`<span>${diffLabel(entry.difficulty)}</span>`;
  return html`<span class="diff-edit">
    <select value=${attr} onChange=${(e) => update(() => { entry.difficulty = `${e.target.value}/${diff}`; })}>
      ${['st', 'dx', 'iq', 'ht', 'will', 'per'].map((a) => html`<option value=${a}>${a === 'will' ? 'Will' : a === 'per' ? 'Per' : a.toUpperCase()}</option>`)}
    </select>/<select value=${diff} onChange=${(e) => update(() => { entry.difficulty = `${attr}/${e.target.value}`; })}>
      ${kinds.map((d) => html`<option value=${d}>${d.toUpperCase()}</option>`)}
    </select></span>`;
}

function relLabel(c, entry) {
  if (!c || c.level == null) return '';
  if (c.technique) return `${c.relTo}${signed(c.rel) || '+0'}`;
  const a = c.attr || splitDifficulty(entry.difficulty).attr || 'iq';
  const name = a === 'will' ? 'Will' : a === 'per' ? 'Per' : a.toUpperCase();
  return `${name}${c.rel === 0 ? '' : signed(c.rel)}`;
}

// A technique's base skill. When the library leaves it open (for example
// "@Melee Weapon Skill@"), offer the character's skills to choose from.
function TechniqueBase({ s, skills, update }) {
  const d = s.default || (s.defaults || [])[0];
  const q = d?.name?.qualifier || '';
  const m = q.match(/^@([^@]+)@$/);
  if (!m) return q ? html`<span class="muted">(${q})</span>` : '';
  const key = m[1];
  const val = s.replacements?.[key] ?? '';
  const names = [...new Set(skills.filter((k) => splitDifficulty(k.difficulty).attr).map((k) => k.name))];
  return html`<span class="muted">(<select class="tech-base" value=${val} title=${key}
      onChange=${(e) => update(() => { s.replacements = { ...(s.replacements || {}), [key]: e.target.value }; })}>
      <option value="">${key}…</option>
      ${names.map((n) => html`<option value=${n}>${n}</option>`)}
    </select>)</span>`;
}

function CoversEditor({ s, update, onDone }) {
  return html`<label class="covers-edit small muted">Covers
    <input class="plain" placeholder="Skills this wildcard always replaces, separated by commas; add (Specialty) to limit one" value=${(s.wildcard_covers || []).join(', ')}
      onInput=${(e) => update(() => { s.wildcard_covers = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); })} />
    ${onDone && html`<button class="link" onClick=${onDone}>done</button>`}</label>`;
}

// Under a wildcard skill: what it always covers (editable, for GM rulings),
// and a collapsed list of what it covers only in some situations.
function WildcardInfo({ s, update, custom }) {
  const [editing, setEditing] = useState(false);
  const groups = s.wildcard_situational || [];
  const extra = groups.reduce((n, g) => n + g.skills.length, 0);
  const list = (s.wildcard_covers || []).join(', ');
  return html`<div class="wild-info small muted">
    ${s.wildcard_spells ? html`<div class="covers">Covers every spell, at minus its prerequisite count</div>`
      : custom || editing ? html`<${CoversEditor} s=${s} update=${update} onDone=${editing ? () => setEditing(false) : null} />`
      : html`<div class="covers-line"><span class="covers" title=${list}>Covers ${list || 'nothing yet'}</span>
          <button class="link" title="Change what this wildcard always covers, for your GM's rulings" onClick=${() => setEditing(true)}>edit</button></div>`}
    ${(extra > 0 || s.wildcard_note) && html`<details class="situational">
      <summary>${extra ? `Sometimes covers ${extra} more` : 'Note'}</summary>
      ${s.wildcard_note && html`<p>${s.wildcard_note}</p>`}
      ${extra > 0 && html`<ul>${groups.map((g) => html`<li><strong>${g.when}:</strong> ${g.skills.join(', ')}</li>`)}</ul>`}
    </details>`}
  </div>`;
}

function Skills({ ch, calc, update }) {
  const [sort, setSort] = useState(true);
  const rows = sort ? [...ch.skills].sort(skillOrder) : ch.skills;
  return html`<${Card} title="Skills" className="skills" id="skills" actions=${html`
      <label class="small muted" title="Sort alphabetically (off: order added)"><input type="checkbox" checked=${sort} onChange=${(e) => setSort(e.target.checked)} /> A–Z</label>
      <${CustomBtn} title="Add your own skill or wildcard skill" onClick=${() => update(() => addFresh(ch.skills, customEntry('skills', '')))} />
      <span class="total">${calc.points.skills}</span>`}>
    <table class="list skills-table">
      <thead><tr><th>Skill</th><th>Type</th><th>Points</th><th>Level</th><th>Relative</th><th></th></tr></thead>
      <tbody>${rows.map((s) => {
        const c = calc.skills[s.id];
        const { attr, diff } = splitDifficulty(s.difficulty);
        const k = diff === 'w' ? 3 : 1;
        const custom = !s.reference;
        const isNew = fresh.delete(s.id);
        return html`<tr key=${s.id} class=${cls(c?.fromDefault && 'defaulted', diff === 'w' && 'wildcard')}>
          <td class="name">
            ${custom
              ? html`<input class="plain name-in" value=${s.name} placeholder="Skill name (end with ! for a wildcard)" autofocus=${isNew}
                  onInput=${(e) => update(() => { s.name = e.target.value; if (s.name.trim().endsWith('!') && !s.wildcard_covers) { s.wildcard_covers = []; s.difficulty = `${attr || 'dx'}/w`; s.points = Math.max(3, s.points || 0); } })} />`
              : html`<${NameWithSlots} entry=${s} update=${update} />${s.specialization ? html` (<${NameWithSlots} entry=${s} field="specialization" update=${update} />)` : ''}`}
            ${s.tech_level != null && 'tech_level' in s ? html`<span class="tl">/TL<input class="slot tl-in" value=${s.tech_level} size="2" onInput=${(e) => update(() => { s.tech_level = e.target.value; })} /></span>` : ''}
            ${!attr ? html` <${TechniqueBase} s=${s} skills=${ch.skills} update=${update} />` : ''}
            ${c?.bonus ? html`<span class="bonus" title="Bonus from traits or equipment">${signed(c.bonus)}</span>` : ''}
            ${diff === 'w' && html`<${WildcardInfo} s=${s} update=${update} custom=${custom} />`}
            ${c?.situational?.map((x) => html`<div class="sit-hint muted small" title="Situational wildcard coverage">${x.wildcard} ${x.level}: ${x.when}</div>`)}</td>
          <td>${custom ? html`<${DiffEditor} entry=${s} update=${update} />` : diffLabel(s.difficulty)}</td>
          <td><${Stepper} value=${s.points ?? 0} min=${0} width=${2}
            up=${attr ? scaled(upPts, k) : (p) => p + 1} down=${attr ? scaled(downPts, k) : (p) => Math.max(0, p - 1)}
            onChange=${(v) => update(() => { s.points = v; })} /></td>
          <td class="lvl">${c?.level ?? ''}</td>
          <td class="rel">${relLabel(c, s)}${c?.viaWildcard ? html` <span class="muted small">via ${c.viaWildcard}</span>` : c?.fromDefault ? html` <span class="muted small">default</span>` : ''}</td>
          <td class="btns"><${InfoBtn} kind="skills" entry=${s} /><${RemoveBtn} onClick=${() => update(() => removeFrom(ch.skills, s))} /></td>
        </tr>`;
      })}</tbody>
    </table>
    <${Picker} kind="skills" placeholder="Add a skill, technique, or wildcard skill (Sword!, Gun!, Science!…)"
      onPick=${(e) => update(() => ch.skills.push(fromLibrary('skills', e, ch)))}
      onCustom=${(name) => update(() => {
        const e = customEntry('skills', name);
        if (name.endsWith('!')) Object.assign(e, { difficulty: 'dx/w', points: 3, wildcard_covers: [] });
        addFresh(ch.skills, e);
      })} />
    <p class="small muted">The Power-Ups 7 wildcard skills are in the list. For your own (Sports!, Weapons!, and so on), add a custom skill whose name ends in “!” and list the skills it covers. Covered skills then use the wildcard's level. Skills a wildcard covers only in some situations keep their own level and show the wildcard's level underneath.</p>
  </${Card}>`;
}

function SpellText({ s, field, update, placeholder, size = 8 }) {
  return html`<input class="plain" size=${size} value=${s[field] ?? ''} placeholder=${placeholder} onInput=${(e) => update(() => { s[field] = e.target.value; })} />`;
}

function Spells({ ch, calc, update }) {
  const rows = [...ch.spells].sort(byName);
  return html`<${Card} title="Spells" className="spells" id="spells" actions=${html`
      <${CustomBtn} title="Add your own spell" onClick=${() => update(() => addFresh(ch.spells, customEntry('spells', '')))} />
      <span class="total">${calc.points.spells}</span>`}>
    ${ch.spells.length > 0 && html`<table class="list spells-table">
      <thead><tr><th>Spell</th><th>Class</th><th>Cost</th><th>Time</th><th>Duration</th><th>Points</th><th>Level</th><th></th></tr></thead>
      <tbody>${rows.map((s) => {
        const c = calc.spells[s.id];
        const custom = !s.reference;
        return html`<tr key=${s.id}>
          ${custom ? html`
            <td class="name"><input class="plain name-in" value=${s.name} placeholder="Spell name" autofocus=${fresh.delete(s.id)} onInput=${(e) => update(() => { s.name = e.target.value; })} />
              <div class="muted small"><input class="plain" size="10" placeholder="College" value=${(s.college || []).join(', ')}
                onInput=${(e) => update(() => { s.college = e.target.value.split(',').map((x) => x.trim()).filter(Boolean); })} /> <${DiffEditor} entry=${s} update=${update} kinds=${['h', 'vh']} /></div></td>
            <td><${SpellText} s=${s} field="spell_class" placeholder="Regular" update=${update} /></td>
            <td><${SpellText} s=${s} field="casting_cost" placeholder="2" size=${5} update=${update} /></td>
            <td><${SpellText} s=${s} field="casting_time" placeholder="1 sec" size=${6} update=${update} /></td>
            <td><${SpellText} s=${s} field="duration" placeholder="1 min" size=${7} update=${update} /></td>`
          : html`
            <td class="name"><${NameWithSlots} entry=${s} update=${update} /><div class="muted small">${(s.college || []).join(', ')} · ${diffLabel(s.difficulty)}</div></td>
            <td>${s.spell_class}</td><td>${s.casting_cost}${s.maintenance_cost && s.maintenance_cost !== '-' ? html`<span class="muted"> / ${s.maintenance_cost}</span>` : ''}</td>
            <td>${s.casting_time}</td><td>${s.duration}</td>`}
          <td><${Stepper} value=${s.points ?? 0} min=${0} width=${2} up=${upPts} down=${downPts} onChange=${(v) => update(() => { s.points = v; })} /></td>
          <td class="lvl">${c?.level ?? ''}${c?.viaWildcard ? html`<div class="muted small">via ${c.viaWildcard}</div>` : ''}</td>
          <td class="btns"><${InfoBtn} kind="spells" entry=${s} /><${RemoveBtn} onClick=${() => update(() => removeFrom(ch.spells, s))} /></td>
        </tr>`;
      })}</tbody>
    </table>`}
    <${Picker} kind="spells" placeholder="Add a spell (search by name or college)…"
      onPick=${(e) => update(() => ch.spells.push(fromLibrary('spells', e, ch)))}
      onCustom=${(name) => update(() => addFresh(ch.spells, customEntry('spells', name)))} />
  </${Card}>`;
}

// ---------------------------------------------------------------------------
// Weapons, equipment, armor

function Weapons({ calc }) {
  if (!calc.melee.length && !calc.ranged.length) {
    return html`<${Card} title="Weapons" className="weapons" id="weapons"><p class="muted small">Weapons from your equipment, traits (like Claws or Innate Attack), and spells show up here with damage, skill, and parry worked out.</p></${Card}>`;
  }
  return html`<${Card} title="Weapons" className="weapons" id="weapons">
    ${calc.melee.length > 0 && html`<table class="list weapons-table">
      <thead><tr><th>Melee</th><th>Usage</th><th>Level</th><th>Damage</th><th>Reach</th><th>Parry</th><th>Block</th><th>ST</th></tr></thead>
      <tbody>${calc.melee.map((w) => html`<tr><td class="name">${w.owner}</td><td>${w.usage}</td><td class="lvl">${w.level ?? ''}</td><td>${w.damage}</td><td>${w.reach}</td><td>${w.parry}</td><td>${w.block}</td><td>${w.strength}</td></tr>`)}</tbody>
    </table>`}
    ${calc.ranged.length > 0 && html`<table class="list weapons-table">
      <thead><tr><th>Ranged</th><th>Usage</th><th>Level</th><th>Damage</th><th>Acc</th><th>Range</th><th>RoF</th><th>Shots</th><th>Bulk</th><th>ST</th></tr></thead>
      <tbody>${calc.ranged.map((w) => html`<tr><td class="name">${w.owner}</td><td>${w.usage}</td><td class="lvl">${w.level ?? ''}</td><td>${w.damage}</td><td>${w.acc}</td><td>${w.range}</td><td>${w.rof}</td><td>${w.shots}</td><td>${w.bulk}</td><td>${w.strength}</td></tr>`)}</tbody>
    </table>`}
  </${Card}>`;
}

function EquipmentList({ ch, list, other, update, title, id, totals }) {
  const items = ch[list];
  return html`<${Card} title=${title} className=${cls('equipment', other && 'other')} id=${id}
      actions=${html`<${CustomBtn} title="Add your own item" onClick=${() => update(() => items.push(customEntry('equipment', 'New item')))} />
        <span class="small muted">${num(totals.weight)} lb · $${num(totals.value)}</span>`}>
    ${items.length > 0 && html`<table class="list equip-table">
      <thead><tr>${!other && html`<th title="Equipped (counts for DR and weapons)">Use</th>`}<th>Qty</th><th>Item</th><th>Location</th><th>Cost</th><th>Weight</th><th></th></tr></thead>
      <tbody>${items.map((e) => html`<tr key=${e.id}>
        ${!other && html`<td><input type="checkbox" checked=${e.equipped !== false} onChange=${(ev) => update(() => { e.equipped = ev.target.checked; })} /></td>`}
        <td><input class="qty" type="number" min="0" value=${e.quantity ?? 1} onInput=${(ev) => update(() => { e.quantity = Number(ev.target.value) || 0; })} /></td>
        <td class="name"><input class="plain" value=${resolveName(e.description, e.replacements)} onInput=${(ev) => update(() => { e.description = ev.target.value; e.replacements = undefined; })} />
          ${e.children?.length ? html`<div class="muted small">${e.children.map((c) => c.description).join(', ')}</div>` : ''}</td>
        <td><input class="plain loc" value=${e.location || ''} placeholder="—" onInput=${(ev) => update(() => { e.location = ev.target.value; })} /></td>
        <td><input class="plain money" value=${e.base_value ?? ''} onInput=${(ev) => update(() => { e.base_value = ev.target.value; })} /></td>
        <td><input class="plain wt" value=${e.base_weight ?? ''} onInput=${(ev) => update(() => { e.base_weight = ev.target.value; })} /></td>
        <td class="btns">
          <${IconButton} icon=${other ? '↑' : '↓'} title=${other ? 'Move to carried equipment' : 'Move to other (not carried)'} onClick=${() => update(() => { removeFrom(items, e); ch[other ? 'equipment' : 'other_equipment'].push(e); })} />
          <${InfoBtn} kind="equipment" entry=${e} /><${RemoveBtn} onClick=${() => update(() => removeFrom(items, e))} /></td>
      </tr>`)}</tbody>
    </table>`}
    <${Picker} kind=${list} placeholder="Add equipment (weapons, armor, gear)…"
      onPick=${(e) => update(() => items.push(fromLibrary(list, e, ch)))}
      onCustom=${(name) => update(() => items.push(customEntry('equipment', name)))} />
  </${Card}>`;
}

const DR_LABELS = { skull: 'Skull', eye: 'Eyes', face: 'Face', neck: 'Neck', torso: 'Torso', vitals: 'Vitals', groin: 'Groin', arm: 'Arms', hand: 'Hands', leg: 'Legs', foot: 'Feet' };

function Armor({ calc }) {
  return html`<${Card} title="DR by location" className="armor" id="armor">
    <table class="dr">${DR_LOCATIONS.map((l) => html`<tr class=${cls(!calc.dr[l] && 'muted')}><th>${DR_LABELS[l]}</th><td>${calc.dr[l]}</td></tr>`)}</table>
    <p class="small muted">From equipped armor and traits such as Damage Resistance.</p>
  </${Card}>`;
}

function Notes({ ch, update }) {
  const note = ch.notes[0];
  return html`<${Card} title="Notes" className="notes-card" id="notes">
    <textarea class="big-notes" placeholder="Background, goals, campaign notes…" value=${note?.markdown ?? note?.text ?? ''}
      onInput=${(e) => update(() => {
        if (!ch.notes[0]) ch.notes.push({ id: `n${Date.now().toString(36)}`, markdown: '' });
        ch.notes[0].markdown = e.target.value;
        delete ch.notes[0].text;
      })}></textarea>
  </${Card}>`;
}

// ---------------------------------------------------------------------------

export function Sheet({ ch, update }) {
  const calc = compute(ch);
  const props = { ch, calc, update };
  return html`<div class="sheet">
    <${Identity} ...${props} />
    <${Points} ...${props} />
    <${Attributes} ...${props} />
    <${Derived} ...${props} />
    <${Traits} ...${props} which="advantages" />
    <${Traits} ...${props} which="disadvantages" />
    <${Languages} ...${props} />
    <${Reactions} ...${props} />
    <${Skills} ...${props} />
    <${Spells} ...${props} />
    <${Weapons} ...${props} />
    <${EquipmentList} ...${props} list="equipment" title="Equipment (carried)" id="equipment" totals=${calc.carried} />
    <${Armor} ...${props} />
    <${EquipmentList} ...${props} list="other_equipment" other title="Other possessions" id="other-equipment" totals=${calc.other} />
    <${Notes} ...${props} />
  </div>`;
}

