// Type-ahead search over a library list. The highlighted result's description
// shows beside the list, so you can browse entries before adding one.

import { html, useState, useEffect, useRef, useContext } from '../../vendor/preact-htm.module.js';
import { loadKind, search } from '../library.js';
import { AppCtx, cls } from './common.js';
import { EntrySummary, entryMeta } from './detail.js';

export function Picker({ kind, placeholder, filter, onPick, onCustom, filters }) {
  const { descs } = useContext(AppCtx);
  const [rows, setRows] = useState(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [chip, setChip] = useState(filters ? filters[0].key : null);
  const box = useRef();
  const list = useRef();

  const dataKind = kind === 'other_equipment' ? 'equipment' : kind;
  // Load as soon as the picker mounts, so the list is ready before anyone types.
  useEffect(() => { loadKind(dataKind).then(setRows); }, [dataKind]);
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);

  const chipFilter = filters?.find((f) => f.key === chip)?.test;
  const keep = (e) => (!filter || filter(e)) && (!chipFilter || chipFilter(e));
  const results = rows ? search(rows, q, { filter: keep }) : [];
  const cur = results[Math.min(hi, results.length - 1)];

  useEffect(() => { setHi(0); }, [q, chip]);
  useEffect(() => {
    list.current?.querySelector('.hi')?.scrollIntoView({ block: 'nearest' });
  }, [hi]);

  const pick = (e) => {
    onPick(e);
    setQ('');
    setOpen(false);
  };
  const onKey = (ev) => {
    if (ev.key === 'ArrowDown') { setOpen(true); setHi((h) => Math.min(h + 1, results.length - 1)); ev.preventDefault(); }
    else if (ev.key === 'ArrowUp') { setHi((h) => Math.max(h - 1, 0)); ev.preventDefault(); }
    else if (ev.key === 'Enter') {
      ev.preventDefault();
      // Read the live input value and (if needed) wait for the data, so a fast
      // type-then-Enter never falls through to a custom entry by mistake.
      const query = ev.target.value;
      (rows ? Promise.resolve(rows) : loadKind(dataKind)).then((data) => {
        const res = search(data, query, { filter: keep });
        const choice = query === q ? res[Math.min(hi, res.length - 1)] : res[0];
        if (choice) pick(choice);
        else if (query.trim() && onCustom) { onCustom(query.trim()); setQ(''); setOpen(false); }
      });
    } else if (ev.key === 'Escape') { setOpen(false); ev.target.blur(); }
  };
  const onFocus = () => {
    setOpen(true);
    // Bring the input near the top so the results panel has room below it.
    const r = box.current.getBoundingClientRect();
    if (r.bottom + 390 > window.innerHeight) window.scrollBy({ top: r.top - 130, behavior: 'smooth' });
  };

  return html`<div class=${cls('picker', open && 'open')} ref=${box}>
    <input class="picker-input" type="search" placeholder=${placeholder} value=${q}
      onFocus=${onFocus} onInput=${(e) => { setQ(e.target.value); setOpen(true); }} onKeyDown=${onKey}
      autocomplete="off" spellcheck="false" />
    ${open && html`<div class="picker-pop">
      ${filters && html`<div class="chips">${filters.map((f) => html`
        <button type="button" class=${cls('chip', chip === f.key && 'on')} onClick=${() => setChip(f.key)}>${f.label}</button>`)}</div>`}
      <div class="picker-cols">
        <ul class="picker-list" ref=${list} role="listbox">
          ${!rows && html`<li class="muted">Loading…</li>`}
          ${rows && !results.length && html`<li class="muted">No matches.${onCustom && q.trim() ? html` Press Enter to add “${q.trim()}” as a custom entry.` : ''}</li>`}
          ${results.map((e, i) => html`
            <li class=${cls('picker-item', i === hi && 'hi')} role="option" aria-selected=${i === hi}
              onMouseEnter=${() => setHi(i)} onMouseDown=${(ev) => { ev.preventDefault(); pick(e); }}>
              <span class="pi-name">${(e.name || e.description).replace(/@([^@]+)@/g, '‹$1›')}${e.specialization && !e.specialization.startsWith('@') ? html` <span class="muted">(${e.specialization})</span>` : ''}</span>
              <span class="pi-meta">${entryMeta(kind, e)}</span>
            </li>`)}
          ${results.total > results.length && html`<li class="muted small">Showing ${results.length} of ${results.total}. Keep typing to narrow the list.</li>`}
          ${onCustom && q.trim() && results.length > 0 && html`<li class="picker-item custom" onMouseDown=${(ev) => { ev.preventDefault(); onCustom(q.trim()); setQ(''); setOpen(false); }}>
            <span class="pi-name">Add “${q.trim()}” as a custom entry</span></li>`}
        </ul>
        <div class="picker-preview">${cur ? html`<${EntrySummary} kind=${kind} entry=${cur} descs=${descs} />` : html`<p class="muted">Type to search. Use ↑ ↓ to browse and Enter to add.</p>`}</div>
      </div>
    </div>`}
  </div>`;
}
