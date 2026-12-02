// Fill the interactive GURPS 4e character sheet (Warren "Mook" Wilson's
// fillable version of the SJG sheet) with pdf-lib, entirely in the browser.
// The form stays editable. Its built-in calculation scripts are removed,
// because they get several rules wrong (no rounding of Basic Lift, Basic Move
// or Dodge) and would overwrite our values whenever a field is edited.

import { PDFDocument, StandardFonts, PDFName, rgb } from '../vendor/pdf-lib.esm.min.js';
import { resolveName, enabledModifiers, traitCategory, traitLevels, splitDifficulty, equipmentTotals, parseWeight } from './rules.js';
import { displayName } from './model.js';

const SHEET_URL = 'assets/character-sheet-fillable.pdf';

// Rows available on the form for each repeating section.
const ROWS = { adv: 12, dis: 13, skill: 25, lang: 5, cult: 3, rep: 5, melee: 5, ranged: 10, item: 34, notes: 9 };

// Map characters Helvetica (WinAnsi) can't encode onto ones it can.
const SWAP = { '→': '->', '←': '<-', '≤': '<=', '≥': '>=', '−': '-', '‹': '<', '›': '>', '“': '"', '”': '"', '‘': "'", '’': "'", '½': '1/2', '¼': '1/4', '¾': '3/4' };
const WINANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ×÷°±²³µ¶·¹º»¼½¾¿'.split(''));
function clean(s) {
  return String(s ?? '').replace(/[^\x20-\x7e]/g, (c) => SWAP[c] ?? (c.charCodeAt(0) <= 255 || WINANSI_EXTRA.has(c) ? c : ''));
}

const signed = (n) => (n > 0 ? `+${n}` : String(n));

function traitLabel(t) {
  let s = resolveName(t.name, t.replacements);
  const lv = traitLevels(t);
  if (lv) s += ` ${lv}`;
  if (t.cr) s += ` (${t.cr})`;
  const mods = enabledModifiers(t.modifiers).map((m) => (m.local_notes && m.local_notes.length < 20 ? resolveName(m.local_notes, t.replacements) : m.name));
  if (mods.length) s += ` [${mods.join(', ')}]`;
  return s;
}

function relLabel(c, entry) {
  if (!c || c.level == null) return '';
  if (c.technique) return `${c.relTo}${c.rel === 0 ? '+0' : signed(c.rel)}`;
  const a = c.attr || splitDifficulty(entry.difficulty).attr || 'iq';
  const name = a === 'will' ? 'Will' : a === 'per' ? 'Per' : a.toUpperCase();
  return `${name}${c.rel === 0 ? '' : signed(c.rel)}`;
}

const isWild = (s) => (splitDifficulty(s.difficulty).diff === 'w' || s.wildcard_covers ? 1 : 0);
const isLang = (t) => /^(Sign )?Language\b/.test(t.name || '');
const isCulture = (t) => /^Cultural Familiarity/.test(t.name || '');

function langLevel(t, kind) {
  const on = (t.modifiers || []).find((m) => m.name === kind && !m.disabled);
  return on ? on.local_notes : 'None';
}

function wrapLines(text, font, size, width) {
  const out = [];
  for (const para of clean(text).split(/\n/)) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      const trial = line ? `${line} ${word}` : word;
      if (font.widthOfTextAtSize(trial, size) > width && line) { out.push(line); line = word; } else line = trial;
    }
    out.push(line);
  }
  return out;
}

export async function buildPdf(ch, calc) {
  const bytes = await fetch(SHEET_URL).then((r) => {
    if (!r.ok) throw new Error(`could not load the blank sheet (${r.status})`);
    return r.arrayBuffer();
  });
  const doc = await PDFDocument.load(bytes);
  const form = doc.getForm();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);

  // Remove calculation order and per-field scripts.
  const acro = doc.catalog.lookup(PDFName.of('AcroForm'));
  acro?.delete(PDFName.of('CO'));
  for (const f of form.getFields()) {
    f.acroField.dict.delete(PDFName.of('AA'));
    for (const w of f.acroField.getWidgets()) w.dict.delete(PDFName.of('AA'));
  }

  const missing = [];
  const set = (name, value, maxSize) => {
    let field;
    try { field = form.getTextField(name); } catch { missing.push(name); return; }
    const text = clean(value);
    const w = field.acroField.getWidgets()[0];
    const width = w.getRectangle().width - 4;
    const da = field.acroField.getDefaultAppearance() || '';
    let size = maxSize || Number((da.match(/([\d.]+)\s+Tf/) || [])[1]) || 10;
    if (!size) size = 10;
    while (size > 5 && font.widthOfTextAtSize(text, size) > width) size -= 0.5;
    field.setText(text);
    field.setFontSize(size);
  };
  // The blank sheet ships with sample values (10s, encumbrance numbers) in
  // some fields. Clear only those: touching an empty field regenerates its
  // appearance with an opaque background, which would hide printed labels
  // such as the DR body-location names.
  // The DR box's "Head: Torso: ..." labels are themselves the value of the
  // multiline "DR" field, so that one is kept.
  for (const f of form.getFields()) {
    if (f.getName() === 'DR') continue;
    try {
      const tf = form.getTextField(f.getName());
      if (tf.getText()) tf.setText('');
    } catch { /* not a text field */ }
  }

  const p = ch.profile || {};
  const v = calc.values;
  const pts = calc.points;
  const overflow = {};
  const fillRows = (key, items, fn) => {
    items.slice(0, ROWS[key]).forEach((it, i) => fn(it, i));
    if (items.length > ROWS[key]) overflow[key] = items.slice(ROWS[key]);
  };

  // Identity
  set('Name', p.name);
  set('Player', p.player_name);
  set('PointTotal', ch.total_points);
  set('UnspentPoints', pts.unspent);
  set('Height', p.height);
  set('Weight', p.weight);
  set('Size Modifier', p.SM ? signed(Number(p.SM)) : '0');
  set('Age', p.age);
  set('TechLevel', p.tech_level);
  const appearanceTrait = ch.traits.find((t) => t.name === 'Appearance');
  const appearanceLevel = appearanceTrait ? enabledModifiers(appearanceTrait.modifiers).map((m) => m.name).join(', ') : '';
  set('Appearance', [appearanceLevel, p.gender, p.hair && `${p.hair} hair`, p.eyes && `${p.eyes} eyes`, p.skin && `${p.skin} skin`].filter(Boolean).join(', '));

  // Attributes
  const attr = (field, id, costField) => { set(field, id === 'basic_speed' ? v[id].toFixed(2) : v[id]); set(costField, calc.attrPoints[id]); };
  attr('ST', 'st', 'STcost'); attr('DX', 'dx', 'DXcost'); attr('IQ', 'iq', 'IQcost'); attr('HT', 'ht', 'HTcost');
  attr('HP', 'hp', 'HPcost'); attr('Will', 'will', 'Willcost'); attr('Perception', 'per', 'Percost'); attr('FP', 'fp', 'FPcost');
  attr('BasicSpeed', 'basic_speed', 'BScost'); attr('BasicMove', 'basic_move', 'BMcost');
  if (calc.hpCurrent !== v.hp) set('HPcurrent', calc.hpCurrent);
  if (calc.fpCurrent !== v.fp) set('FPcurrent', calc.fpCurrent);
  set('BasicLift', calc.basicLift);
  set('Thrust', calc.thrust);
  set('Swing', calc.swing);
  const encNames = ['None', 'Light', 'Medium', 'Heavy', 'XHeavy'];
  calc.enc.forEach((e, i) => {
    set(`Enc${encNames[i]}`, e.max);
    set(`BM${encNames[i]}`, e.move);
    set(`Dodge${encNames[i]}`, e.dodge);
  });

  // Defenses: best parry and block among melee weapons.
  const best = (key) => calc.melee
    .map((w) => ({ w, n: parseInt(w[key], 10) }))
    .filter((x) => !isNaN(x.n))
    .sort((a, b) => b.n - a.n)[0];
  const parry = best('parry');
  if (parry) { set('Parry', parry.n); set('ParryNote', parry.w.owner); }
  const block = best('block');
  if (block) set('Block', block.n);
  set('DRHead', calc.dr.skull); set('DRTorso', calc.dr.torso); set('DRArm', calc.dr.arm);
  set('DRHand', calc.dr.hand); set('DRLeg', calc.dr.leg); set('DRFoot', calc.dr.foot);

  // Points summary
  set('SumAtts', pts.attributes);
  set('SumAds', pts.advantages + pts.perks);
  set('SumDisads', pts.disadvantages + pts.quirks);
  set('SumSkills', pts.skills);
  set('SumOther', pts.spells);

  // Traits
  const cost = (t) => calc.traitPoints[t.id];
  const langs = ch.traits.filter(isLang);
  const cults = ch.traits.filter(isCulture);
  const others = ch.traits.filter((t) => !isLang(t) && !isCulture(t) && !t.disabled);
  const adv = others.filter((t) => ['advantages', 'perks'].includes(traitCategory(t, cost(t))));
  const dis = others.filter((t) => ['disadvantages', 'quirks'].includes(traitCategory(t, cost(t))));
  fillRows('adv', adv, (t, i) => { set(`Advantages.${i}`, traitLabel(t)); set(`AdvCost.${i}`, cost(t)); });
  fillRows('dis', dis, (t, i) => { set(`Disadvantages.${i}`, traitLabel(t)); set(`DisadCost.${i}`, cost(t)); });
  fillRows('lang', langs, (t, i) => {
    set(`Language.${i}`, resolveName(t.name, t.replacements).replace(/^Language:\s*/, ''));
    set(`Spoken.${i}`, langLevel(t, 'Spoken'));
    set(`Written.${i}`, langLevel(t, 'Written'));
    set(`Langcost.${i}`, cost(t));
  });
  fillRows('cult', cults, (t, i) => {
    set(`CultFam.${i}`, resolveName(t.name, t.replacements).replace(/^Cultural Familiarity\s*/, '').replace(/^\((.*)\)$/, '$1'));
    set(`CFcost.${i}`, cost(t));
  });

  // Reactions: Appearance and Status get their own lines.
  const reacts = calc.reactions.map((r) => ({ ...r, text: `${signed(r.amount)} ${r.situation}` }));
  const appR = reacts.filter((r) => r.source === 'Appearance');
  if (appR.length) set('AppearanceReaction', appR.map((r) => r.text).join('; '));
  const statusTrait = ch.traits.find((t) => t.name === 'Status');
  if (statusTrait) set('Status', `${traitLevels(statusTrait) >= 0 ? '+' : ''}${traitLevels(statusTrait)}`);
  const rest = reacts.filter((r) => r.source !== 'Appearance' && r.source !== 'Status').map((r) => `${r.text} (${r.source})`);
  fillRows('rep', rest, (t, i) => set(`Reputation.${i}`, t));

  // Skills, then spells, share the skill rows.
  const skillRows = [
    ...[...ch.skills].sort((a, b) => isWild(a) - isWild(b) || displayName(a).localeCompare(displayName(b)))
      .map((s) => ({ name: displayName(s), c: calc.skills[s.id], e: s })),
    ...ch.spells.map((s) => ({ name: `${displayName(s)} (spell)`, c: { ...calc.spells[s.id], attr: splitDifficulty(s.difficulty).attr }, e: s })),
  ];
  fillRows('skill', skillRows, (r, i) => {
    set(`Skill.${i}`, r.name);
    set(`Level.${i}`, r.c?.level ?? '');
    set(`RelLevel.${i}`, relLabel(r.c, r.e));
    set(`SKcost.${i}`, r.e.points ?? 0);
  });

  // Page 2: weapons
  fillRows('melee', calc.melee, (w, i) => {
    set(`HWName.${i}`, `${w.owner}${w.usage ? ` (${w.usage})` : ''}${w.level != null ? ` [${w.level}]` : ''}`);
    set(`HWDamage.${i}`, w.damage);
    set(`HWReach.${i}`, w.reach);
    set(`HWParry.${i}`, w.parry);
    set(`HWNotes.${i}`, [w.strength && `ST ${w.strength}`, w.block && `Block ${w.block}`].filter(Boolean).join(', '));
    if (w.kind === 'equipment') { set(`HWCost.${i}`, w.cost ?? ''); set(`HWWeight.${i}`, w.weight ?? ''); }
  });
  fillRows('ranged', calc.ranged, (w, i) => {
    set(`RWName.${i}`, `${w.owner}${w.level != null ? ` [${w.level}]` : ''}`);
    set(`RWDamage.${i}`, w.damage);
    set(`RWAcc.${i}`, w.acc); set(`RWRange.${i}`, w.range); set(`RWRof.${i}`, w.rof); set(`RWShots.${i}`, w.shots);
    set(`RWST.${i}`, w.strength); set(`RWBulk.${i}`, w.bulk); set(`RWRcl.${i}`, w.recoil); set(`RWLC.${i}`, w.lc ?? '');
    set(`RWNotes.${i}`, w.usage);
    if (w.kind === 'equipment') { set(`RWCost.${i}`, w.cost ?? ''); set(`RWWeight.${i}`, w.weight ?? ''); }
  });

  // Possessions: carried first, then everything else.
  const items = [
    ...ch.equipment.map((e) => ({ e, loc: e.location || (e.equipped === false ? 'carried' : 'worn/ready') })),
    ...ch.other_equipment.map((e) => ({ e, loc: e.location || 'stored' })),
  ];
  fillRows('item', items, ({ e, loc }, i) => {
    const q = Number(e.quantity ?? 1);
    const tot = equipmentTotals([e]);
    set(`Item.${i}`, `${resolveName(e.description, e.replacements)}${q !== 1 ? ` (x${q})` : ''}`);
    set(`ItemLoc.${i}`, loc);
    set(`ItemCost.${i}`, tot.value);
    set(`ItemWeight.${i}`, tot.weight);
  });
  const carried = equipmentTotals(ch.equipment);
  set('TotalWeight', carried.weight);
  set('TotalCost', carried.value + equipmentTotals(ch.other_equipment).value);

  // Notes
  const noteText = ch.notes.map((n) => n.markdown ?? n.text ?? '').join('\n').trim();
  if (noteText) {
    const w = form.getTextField('CharacterNotes.0').acroField.getWidgets()[0].getRectangle().width - 4;
    const lines = wrapLines(noteText, font, 8, w);
    fillRows('notes', lines, (l, i) => set(`CharacterNotes.${i}`, l, 8));
  }

  form.updateFieldAppearances(font);

  // Continuation page for anything that didn't fit.
  if (Object.keys(overflow).length) {
    const titles = {
      adv: 'Advantages and perks (continued)', dis: 'Disadvantages and quirks (continued)', skill: 'Skills and spells (continued)',
      lang: 'Languages (continued)', cult: 'Cultural familiarities (continued)', rep: 'Reaction modifiers (continued)',
      melee: 'Melee weapons (continued)', ranged: 'Ranged weapons (continued)', item: 'Possessions (continued)', notes: 'Notes (continued)',
    };
    const fmt = {
      adv: (t) => [traitLabel(t), cost(t)], dis: (t) => [traitLabel(t), cost(t)],
      skill: (r) => [`${r.name}  ${relLabel(r.c, r.e)}`, `${r.c?.level ?? ''}  [${r.e.points ?? 0}]`],
      lang: (t) => [`${resolveName(t.name, t.replacements)} (spoken ${langLevel(t, 'Spoken')}, written ${langLevel(t, 'Written')})`, cost(t)],
      cult: (t) => [resolveName(t.name, t.replacements), cost(t)], rep: (s) => [s, ''],
      melee: (w) => [`${w.owner} ${w.usage || ''} [${w.level ?? ''}]  ${w.damage}  reach ${w.reach}  parry ${w.parry}`, ''],
      ranged: (w) => [`${w.owner} [${w.level ?? ''}]  ${w.damage}  acc ${w.acc}  range ${w.range}`, ''],
      item: ({ e, loc }) => [`${resolveName(e.description, e.replacements)}${Number(e.quantity ?? 1) !== 1 ? ` (x${e.quantity})` : ''}  (${loc})`, `${parseWeight(e.base_weight) * Number(e.quantity ?? 1)} lb`],
      notes: (l) => [l, ''],
    };
    let page = doc.addPage([612, 792]);
    let y = 750;
    page.drawText(clean(`${p.name || 'Character'}: continuation`), { x: 40, y, size: 14, font: bold, color: rgb(0.6, 0, 0) });
    y -= 28;
    for (const [key, list] of Object.entries(overflow)) {
      if (y < 80) { page = doc.addPage([612, 792]); y = 750; }
      page.drawText(titles[key], { x: 40, y, size: 10.5, font: bold });
      y -= 15;
      for (const it of list) {
        if (y < 40) { page = doc.addPage([612, 792]); y = 750; }
        const [a, b] = fmt[key](it).map(clean);
        let size = 9;
        while (size > 6 && font.widthOfTextAtSize(a, size) > 470) size -= 0.5;
        page.drawText(a, { x: 46, y, size, font });
        if (b !== '') page.drawText(String(b), { x: 540, y, size: 9, font });
        y -= 12.5;
      }
      y -= 10;
    }
  }

  if (missing.length) console.warn('PDF fields not found:', missing);
  return doc.save();
}
