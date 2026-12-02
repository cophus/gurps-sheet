// Run with: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  attrCost, basicLift, damageFor, skillRelLevel, skillPointsFor, traitCost,
  parseCostAdj, compute, encumbranceLevel, parseWeight, resolveName, coverMatches, specMatches,
} from '../js/rules.js';
import { refreshWildcards } from '../js/model.js';

const ch = (over = {}) => ({
  version: 5, total_points: 100, profile: {}, attributes: [], traits: [], skills: [], spells: [], equipment: [], other_equipment: [],
  ...over,
});
const attrs = (o) => Object.entries(o).map(([attr_id, adj]) => ({ attr_id, adj }));

test('attribute costs', () => {
  assert.equal(attrCost('st', -1), -10);
  assert.equal(attrCost('iq', 2), 40);
  assert.equal(attrCost('ht', 2), 20);
  assert.equal(attrCost('hp', 3), 6);
  assert.equal(attrCost('basic_speed', 0.5), 10); // +0.5 speed (GCS stores speed adj in speed units)
  assert.equal(attrCost('st', 10, 2), 80); // SM+2 gives -20%
  assert.equal(attrCost('st', 10, 10), 20); // capped at -80%
});

test('basic lift rounding (B15)', () => {
  assert.equal(basicLift(9), 16); // 16.2 rounds to 16 once BL >= 10
  assert.equal(basicLift(10), 20);
  assert.equal(basicLift(5), 5);
  assert.equal(basicLift(3), 1.8);
});

test('damage table', () => {
  assert.deepEqual(damageFor(9), { thr: '1d-2', sw: '1d-1' });
  assert.deepEqual(damageFor(10), { thr: '1d-2', sw: '1d' });
  assert.deepEqual(damageFor(20), { thr: '2d-1', sw: '3d+2' });
  assert.deepEqual(damageFor(47), { thr: '5d', sw: '7d+1' });
  assert.deepEqual(damageFor(120), { thr: '13d', sw: '15d' });
});

test('skill levels from points (B170)', () => {
  const e = [1, 2, 4, 8, 12].map((p) => skillRelLevel('e', p));
  assert.deepEqual(e, [0, 1, 2, 3, 4]);
  assert.deepEqual([1, 2, 4, 8].map((p) => skillRelLevel('a', p)), [-1, 0, 1, 2]);
  assert.deepEqual([1, 2, 4, 8, 12].map((p) => skillRelLevel('h', p)), [-2, -1, 0, 1, 2]);
  assert.deepEqual([1, 2, 4].map((p) => skillRelLevel('vh', p)), [-3, -2, -1]);
  assert.deepEqual([3, 6, 12, 24].map((p) => skillRelLevel('w', p)), [-3, -2, -1, 0]);
  assert.equal(skillRelLevel('a', 0), null);
  for (const d of ['e', 'a', 'h', 'vh'])
    for (let r = -3; r < 6; r++) {
      const p = skillPointsFor(d, r);
      if (p > 0) assert.equal(skillRelLevel(d, p), r, `${d} ${r}`);
    }
});

test('cost_adj parsing', () => {
  assert.deepEqual(parseCostAdj('-40%'), { type: 'percentage', value: -40 });
  assert.deepEqual(parseCostAdj('x2'), { type: 'multiplier', value: 2 });
  assert.deepEqual(parseCostAdj('x1/2'), { type: 'multiplier', value: 0.5 });
  assert.deepEqual(parseCostAdj('4'), { type: 'points', value: 4 });
});

test('trait costs: self-control, levels, modifiers', () => {
  const bad = (cr) => traitCost({ base_points: -10, cr });
  assert.deepEqual([6, 9, 12, 15].map(bad), [-20, -15, -10, -5]);
  const magery = { base_points: 5, points_per_level: 10, can_level: true, levels: 3 };
  assert.equal(traitCost(magery), 35);
  magery.modifiers = [{ name: 'One College', cost_adj: '-40%', affects: 'levels_only' }];
  assert.equal(traitCost(magery), 23);
  // Limitations cap at -80%.
  assert.equal(traitCost({ base_points: 10, modifiers: [{ cost_adj: '-50%' }, { cost_adj: '-50%' }] }), 2);
  // Leveled percentage modifier (Size -10% x 2) on Increased ST.
  assert.equal(traitCost({ points_per_level: 10, can_level: true, levels: 5, modifiers: [{ cost_adj: '-10%', levels: 2 }] }), 40);
  // Point-type modifiers: Language with Accented spoken only, and Native/Native.
  const lang = (on) => traitCost({ base_points: 0, modifiers: [
    { name: 'Native', cost_adj: '-6', disabled: !on.includes('native') },
    { name: 'Spoken', local_notes: 'Accented', cost_adj: '2', disabled: !on.includes('sa') },
    { name: 'Spoken', local_notes: 'Native', cost_adj: '3', disabled: !on.includes('sn') },
    { name: 'Written', local_notes: 'Native', cost_adj: '3', disabled: !on.includes('wn') },
  ] });
  assert.equal(lang(['sa']), 2);
  assert.equal(lang(['native', 'sn', 'wn']), 0);
  // Negative costs round toward zero (rounding "up").
  assert.equal(traitCost({ base_points: -5, cr: 9 }), -7);
});

test('Jorin Dusteater derived values (fixes the PDF form math)', () => {
  const c = compute(ch({ attributes: attrs({ st: -1, iq: 2, ht: 2 }) }));
  assert.equal(c.values.st, 9);
  assert.equal(c.basicLift, 16);
  assert.equal(c.values.basic_speed, 5.5);
  assert.equal(c.values.basic_move, 5);
  assert.equal(c.dodge, 8);
  assert.deepEqual(c.enc.map((e) => e.move), [5, 4, 3, 2, 1]);
  assert.deepEqual(c.enc.map((e) => e.dodge), [8, 7, 6, 5, 4]);
  assert.deepEqual(c.enc.map((e) => e.max), [16, 32, 48, 96, 160]);
  assert.equal(c.points.attributes, 50);
  assert.equal(c.thrust, '1d-2');
});

test('skills: defaults, talents, techniques, spells with Magery', () => {
  const c = compute(ch({
    attributes: attrs({ dx: 2, iq: 2 }),
    traits: [
      { id: 't1', name: 'Green Thumb', points_per_level: 5, can_level: true, levels: 2, tags: ['Advantage', 'Talent'],
        features: [{ type: 'skill_bonus', selection_type: 'skills_with_name', name: { compare: 'is', qualifier: 'gardening' }, amount: 1, per_level: true }] },
      { id: 't2', name: 'Magery', base_points: 5, points_per_level: 10, can_level: true, levels: 2,
        features: [{ type: 'spell_bonus', match: 'all_colleges', amount: 1, per_level: true }] },
      { id: 't3', name: 'Combat Reflexes', base_points: 15, features: [{ type: 'attribute_bonus', attribute: 'dodge', amount: 1 }] },
    ],
    skills: [
      { id: 's1', name: 'Gardening', difficulty: 'iq/e', points: 1, defaults: [{ type: 'iq', modifier: -4 }] },
      { id: 's2', name: 'Broadsword', difficulty: 'dx/a', points: 4, defaults: [{ type: 'dx', modifier: -5 }] },
      { id: 's3', name: 'Shortsword', difficulty: 'dx/a', points: 0, defaults: [{ type: 'dx', modifier: -5 }, { type: 'skill', name: { compare: 'is', qualifier: 'Broadsword' }, modifier: -2 }] },
      { id: 's4', name: 'Feint', difficulty: 'h', points: 2, default: { type: 'skill', name: { compare: 'is', qualifier: 'Broadsword' } }, limit: 4 },
    ],
    spells: [{ id: 'p1', name: 'Fireball', difficulty: 'iq/h', points: 1, college: ['Fire'] }],
  }));
  assert.equal(c.skills.s1.level, 12 + 0 + 2); // IQ 12, Easy 1pt, Talent +2
  assert.equal(c.skills.s2.level, 13); // DX 12 + 1
  assert.equal(c.skills.s3.level, 11); // default from Broadsword-2
  assert.ok(c.skills.s3.fromDefault);
  assert.equal(c.skills.s4.level, 14); // Broadsword 13 + 1 (Hard technique, 2 pts)
  assert.equal(c.spells.p1.level, 12 - 2 + 2); // IQ 12, Hard 1pt, Magery 2
  assert.equal(c.dodge, 9);
  assert.equal(c.points.advantages, 10 + 25 + 15);
  assert.equal(c.points.skills, 7);
});

test('weapons: damage from ST, parry, ranged multipliers', () => {
  const c = compute(ch({
    attributes: attrs({ st: 2, dx: 2 }),
    skills: [{ id: 's', name: 'Broadsword', difficulty: 'dx/a', points: 2, defaults: [] },
      { id: 'b', name: 'Bow', difficulty: 'dx/a', points: 1, defaults: [] }],
    equipment: [
      { id: 'e1', description: 'Broadsword', base_weight: '3 lb', base_value: '500', quantity: 1, weapons: [
        { damage: { type: 'cut', st: 'sw', base: '1' }, reach: '1', parry: '0', usage: 'Swung', defaults: [{ type: 'skill', name: { compare: 'is', qualifier: 'Broadsword' } }] },
      ] },
      { id: 'e2', description: 'Composite Bow', base_weight: '4 lb', quantity: 1, rated_strength: 10, weapons: [
        { damage: { type: 'imp', st: 'thr', base: '3' }, accuracy: '3', range: 'x20/x25', defaults: [{ type: 'skill', name: { compare: 'is', qualifier: 'Bow' } }] },
      ] },
    ],
  }));
  const m = c.melee[0];
  assert.equal(m.damage, '1d+3 cut'); // ST 12 swing 1d+2, +1
  assert.equal(m.level, 12);
  assert.equal(m.parry, '9');
  const r = c.ranged[0];
  assert.equal(r.damage, '1d+1 imp'); // bow rated ST 10: thr 1d-2 +3
  assert.equal(r.range, '200/250');
  assert.equal(c.carried.weight, 7);
});

test('misc helpers', () => {
  assert.equal(encumbranceLevel(20, 20), 0);
  assert.equal(encumbranceLevel(21, 20), 1);
  assert.equal(encumbranceLevel(201, 20), 5);
  assert.equal(parseWeight('2,420 lb'), 2420);
  assert.equal(parseWeight('8 oz'), 0.5);
  assert.equal(resolveName('Language: @Language@', { Language: 'Elvish' }), 'Language: Elvish');
  assert.equal(resolveName('Artist (@Art@)', {}), 'Artist (Art)');
});

test('wildcard skills (Power-Ups 7)', () => {
  const c = compute(ch({
    attributes: attrs({ dx: 2, iq: 2 }),
    traits: [{ id: 'm', name: 'Magery', base_points: 5, points_per_level: 10, can_level: true, levels: 1,
      features: [{ type: 'spell_bonus', match: 'all_colleges', amount: 1, per_level: true }] }],
    skills: [
      { id: 'w', name: 'Sword!', difficulty: 'dx/w', points: 12, wildcard_covers: ['Broadsword', 'Rapier', 'Fast-Draw'] },
      { id: 'b', name: 'Broadsword', difficulty: 'dx/a', points: 1, defaults: [{ type: 'dx', modifier: -5 }] },
      { id: 'f', name: 'Fast-Draw', specialization: 'Sword', difficulty: 'dx/e', points: 0, defaults: [] },
      { id: 'g', name: 'Magic!', difficulty: 'iq/w', points: 24, wildcard_spells: true },
    ],
    spells: [{ id: 'p', name: 'Fireball', difficulty: 'iq/h', points: 0, prereq_count: 3, college: ['Fire'] }],
    equipment: [{ id: 'e', description: 'Rapier', quantity: 1, weapons: [
      { damage: { type: 'imp', st: 'thr', base: '1' }, reach: '1,2', parry: '0F', defaults: [{ type: 'skill', name: { compare: 'is', qualifier: 'Rapier' } }] }] }],
  }));
  assert.equal(c.skills.w.level, 11); // DX 12, 12 points = VH 4 points = DX-1
  assert.equal(c.skills.b.level, 11); // own level DX-1 = 11; wildcard also 11
  assert.equal(c.skills.f.level, 11); // covered, otherwise unknown
  assert.equal(c.skills.f.viaWildcard, 'Sword!');
  assert.equal(c.melee[0].level, 11); // Rapier weapon uses Sword!
  assert.equal(c.melee[0].parry, '8F');
  assert.equal(c.skills.g.level, 12); // IQ 12, 24 points = IQ+0
  assert.equal(c.spells.p.level, 9); // Magic! 12 - 3 prerequisites
  assert.equal(c.points.skills, 37);
});

test('wildcard coverage respects specializations and situations', () => {
  assert.ok(specMatches('Lead & Tin', 'lead and tin'));
  assert.ok(specMatches('Demon Lore', 'Demons'));
  assert.ok(specMatches('Contract', 'Contract Law'));
  assert.ok(!specMatches('Civil', 'Electrical'));
  assert.ok(coverMatches('Engineer (Civil)', 'Engineer', 'Civil'));
  assert.ok(!coverMatches('Engineer (Civil)', 'Engineer', 'Electrical'));
  assert.ok(coverMatches('Engineer', 'Engineer', 'Electrical'));
  assert.ok(coverMatches('Esoteric Medicine (Holy)', 'Esoteric Medicine', ''));

  const c = compute(ch({
    attributes: attrs({ dx: 1 }),
    skills: [
      { id: 'b', name: 'Blade!', difficulty: 'dx/w', points: 36, wildcard_covers: ['Broadsword', 'Fast-Draw (Sword)'],
        wildcard_situational: [{ when: 'Buying or fixing blades', skills: ['Merchant', 'Armoury'] }] },
      { id: 'a', name: 'Art!', difficulty: 'iq/w', points: 24, wildcard_covers: ['Engineer (Civil)'] },
      { id: 'm', name: 'Merchant', difficulty: 'iq/a', points: 1 },
      { id: 'f', name: 'Fast-Draw', specialization: 'Sword', difficulty: 'dx/e', points: 0 },
      { id: 'k', name: 'Fast-Draw', specialization: 'Knife', difficulty: 'dx/e', points: 0 },
      { id: 'ec', name: 'Engineer', specialization: '@Field@', replacements: { Field: 'Civil' }, difficulty: 'iq/h', points: 1 },
      { id: 'ee', name: 'Engineer', specialization: 'Electrical', difficulty: 'iq/h', points: 1 },
    ],
  }));
  assert.equal(c.skills.b.level, 12); // DX 11, 36 points = DX+1
  assert.equal(c.skills.f.level, 12); // Fast-Draw (Sword) is covered
  assert.equal(c.skills.k.level, null); // Fast-Draw (Knife) is not
  assert.equal(c.skills.m.level, 9); // Merchant keeps IQ-1: Blade! covers it only situationally
  assert.deepEqual(c.skills.m.situational, [{ wildcard: 'Blade!', level: 11, when: 'Buying or fixing blades' }]);
  assert.equal(c.skills.ec.level, 10); // Engineer (Civil) via Art! at IQ+0
  assert.equal(c.skills.ec.viaWildcard, 'Art!');
  assert.equal(c.skills.ee.level, 8); // Engineer (Electrical) keeps IQ-2
});

test('curated wildcard data names real skills', () => {
  const wild = JSON.parse(readFileSync(new URL('../data/wildcards.json', import.meta.url)));
  const skills = JSON.parse(readFileSync(new URL('../data/skills.json', import.meta.url)));
  const known = new Set(skills.filter((s) => s.src !== 'PU7').map((s) => s.name));
  const base = (c) => c.replace(/\s*\([^()]*\)\s*$/, '');
  assert.equal(wild.length, 65);
  for (const w of wild) {
    for (const cv of [...w.covers, ...w.situational.flatMap((g) => g.skills)]) assert.ok(known.has(base(cv)), `${w.name}: ${cv}`);
  }
  const get = (n) => wild.find((w) => w.name === n);
  for (const n of ['Main-Gauche', 'Two-Handed Sword']) assert.ok(get('Sword!').covers.includes(n));
  assert.ok(get('Talker!').covers.includes('Fast-Talk'));
  assert.ok(!get('Encyclopedist!').covers.some((c) => c.startsWith('Hidden Lore')));
  assert.ok(!get('Boat!').covers.includes('Submarine'));
  assert.ok(!get('Blade!').covers.includes('Merchant'));

  // Wildcards saved with the old flat lists pick up the curated ones.
  const rows = skills.filter((s) => s.src === 'PU7');
  const old = { skills: [
    { id: 'x', name: 'Blade!', reference: 'PU7:28', difficulty: 'dx/w', points: 12, wildcard_covers: ['Merchant', 'Broadsword'] },
    { id: 'y', name: 'Sports!', difficulty: 'dx/w', points: 12, wildcard_covers: ['Skiing'] },
  ] };
  assert.equal(refreshWildcards(old, rows), 1);
  assert.ok(!old.skills[0].wildcard_covers.includes('Merchant'));
  assert.ok(old.skills[0].wildcard_situational.length > 0);
  assert.deepEqual(old.skills[1].wildcard_covers, ['Skiing']);
  assert.equal(refreshWildcards(old, rows), 0);
});
