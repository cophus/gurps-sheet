// Compare our numbers with the values GCS cached in its own sample
// characters. Needs the library checkout from tools/fetch_library.sh; skips
// otherwise.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { parseCharacterFile } from '../js/model.js';
import { compute } from '../js/rules.js';

const dir = new URL('../.cache/gcs_master_library/Library/Basic Set/Characters/', import.meta.url);

test('GCS sample characters match GCS-computed values', { skip: !existsSync(dir) && 'library not fetched' }, async () => {
  const files = (await readdir(dir)).filter((f) => f.endsWith('.gcs'));
  assert.ok(files.length > 0);
  for (const f of files) {
    const raw = JSON.parse(await readFile(new URL(f, dir), 'utf8'));
    const c = compute(parseCharacterFile(JSON.stringify(raw)));
    assert.equal(c.points.spent, raw.total_points, `${f} points spent`);
    for (const a of raw.attributes) {
      if (a.calc?.value != null && a.attr_id in c.values) assert.equal(c.values[a.attr_id], a.calc.value, `${f} ${a.attr_id}`);
    }
    for (const s of raw.skills || []) {
      if (s.calc?.level != null && c.skills[s.id]) assert.equal(c.skills[s.id].level, s.calc.level, `${f} ${s.name}`);
    }
  }
});
