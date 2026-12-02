import { html, render, useState, useEffect, useRef, useCallback } from '../vendor/preact-htm.module.js';
import { blankCharacter, normalize, toGCS, parseCharacterFile, fileNameFor, newId, refreshWildcards } from './model.js';
import { loadDescriptions, loadKind } from './library.js';
import { compute } from './rules.js';
import { AppCtx, Menu, downloadBlob, pickFile, cls } from './ui/common.js';
import { Sheet } from './ui/sheet.js';
import { Drawer } from './ui/detail.js';

// ---------------------------------------------------------------------------
// Browser storage: one key per character plus an index of open tabs.

const INDEX_KEY = 'gurps-sheets:index';
const CHAR_PREFIX = 'gurps-sheets:char:';
const THEME_KEY = 'gurps-sheets:theme';

function loadIndex() {
  try { return JSON.parse(localStorage.getItem(INDEX_KEY)) || { open: [], active: null }; } catch { return { open: [], active: null }; }
}
function saveIndex(idx) { localStorage.setItem(INDEX_KEY, JSON.stringify(idx)); }
function loadChar(id) {
  try { const s = localStorage.getItem(CHAR_PREFIX + id); return s ? normalize(JSON.parse(s)) : null; } catch { return null; }
}
function storeChar(ch) {
  ch.modified_date = new Date().toISOString();
  localStorage.setItem(CHAR_PREFIX + ch.id, JSON.stringify(ch));
}
function deleteChar(id) { localStorage.removeItem(CHAR_PREFIX + id); }
function listSaved() {
  const out = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k.startsWith(CHAR_PREFIX)) continue;
    try {
      const c = JSON.parse(localStorage.getItem(k));
      out.push({ id: c.id, name: c.profile?.name || 'Unnamed', points: c.total_points, modified: c.modified_date });
    } catch { /* skip corrupt entries */ }
  }
  return out.sort((a, b) => String(b.modified).localeCompare(String(a.modified)));
}

// ---------------------------------------------------------------------------

function App() {
  const [idx, setIdx] = useState(loadIndex);
  const chars = useRef({});
  const [, setTick] = useState(0);
  const [descs, setDescs] = useState({});
  const [drawer, setDrawer] = useState(null);
  const [toast, setToast] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem(THEME_KEY) || 'auto');
  const saveTimer = useRef({});

  useEffect(() => { loadDescriptions().then(setDescs); }, []);
  useEffect(() => { saveIndex(idx); }, [idx]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem(THEME_KEY, theme);
  }, [theme]);

  const notify = (msg, bad) => {
    setToast({ msg, bad });
    setTimeout(() => setToast(null), bad ? 6000 : 2500);
  };

  const get = (id) => {
    if (!chars.current[id]) chars.current[id] = loadChar(id);
    return chars.current[id];
  };

  // Drop tabs whose character data is gone (e.g. storage cleared elsewhere).
  const open = idx.open.filter((id) => get(id));
  const active = open.includes(idx.active) ? idx.active : open[0] || null;

  const persist = (ch) => {
    clearTimeout(saveTimer.current[ch.id]);
    saveTimer.current[ch.id] = setTimeout(() => {
      try { storeChar(ch); } catch (e) { notify(`Could not save to browser storage (${e.name}). Download a .gcs copy to be safe.`, true); }
    }, 250);
  };

  const update = useCallback((fn) => {
    const ch = chars.current[active];
    if (!ch) return;
    fn(ch);
    persist(ch);
    setTick((t) => t + 1);
  }, [active]);

  const openChar = (ch, { save = true } = {}) => {
    chars.current[ch.id] = ch;
    if (save) storeChar(ch);
    setIdx((s) => ({ open: s.open.includes(ch.id) ? s.open : [...s.open, ch.id], active: ch.id }));
  };

  const closeTab = (id) => {
    const ch = chars.current[id];
    if (ch) { clearTimeout(saveTimer.current[id]); storeChar(ch); }
    setIdx((s) => {
      const i = s.open.indexOf(id);
      const next = s.open.filter((x) => x !== id);
      return { open: next, active: s.active === id ? next[Math.max(0, i - 1)] || null : s.active };
    });
  };

  const newChar = () => openChar(blankCharacter(150));

  const openFiles = async () => {
    const files = await pickFile('.gcs,.json,application/json');
    for (const f of files) {
      try {
        const ch = parseCharacterFile(await f.text());
        // Re-importing a file that is already open replaces nothing: give it a new id.
        if (chars.current[ch.id] || localStorage.getItem(CHAR_PREFIX + ch.id)) {
          const existing = get(ch.id);
          if (existing && JSON.stringify(existing) !== JSON.stringify(ch)) ch.id = newId('c');
        }
        openChar(ch);
        notify(`Opened ${f.name}`);
      } catch (e) {
        notify(`${f.name}: ${e.message}`, true);
      }
    }
  };

  const cur = active ? get(active) : null;

  // Bring wildcard skills saved with the old, too-broad cover lists up to date.
  useEffect(() => {
    const ch = cur;
    if (!ch?.skills?.some((sk) => sk.wildcard_covers && !('wildcard_situational' in sk))) return;
    loadKind('skills').then((rows) => {
      const n = refreshWildcards(ch, rows);
      if (!n) return;
      persist(ch);
      setTick((t) => t + 1);
      notify(`Updated ${n} wildcard skill${n > 1 ? 's' : ''} to the corrected cover lists`);
    }).catch(() => {});
  }, [active]);

  const saveFile = () => {
    if (!cur) return;
    const blob = new Blob([JSON.stringify(toGCS(cur), null, '\t')], { type: 'application/json' });
    downloadBlob(blob, fileNameFor(cur, 'gcs'));
  };

  const exportPdf = async () => {
    if (!cur) return;
    notify('Building PDF…');
    try {
      const { buildPdf } = await import('./pdf.js');
      const bytes = await buildPdf(cur, compute(cur));
      downloadBlob(new Blob([bytes], { type: 'application/pdf' }), fileNameFor(cur, 'pdf'));
    } catch (e) {
      console.error(e);
      notify(`PDF export failed: ${e.message}`, true);
    }
  };

  const duplicate = () => {
    if (!cur) return;
    const copy = structuredClone(cur);
    copy.id = newId('c');
    copy.profile.name = `${copy.profile.name} (copy)`;
    openChar(copy);
  };

  const inspect = (kind, entry) => setDrawer({ kind, entry });
  const saved = listSaved();
  const closed = saved.filter((s) => !open.includes(s.id));

  return html`<${AppCtx.Provider} value=${{ descs, inspect }}>
    <header class="topbar">
      <a class="brand" href="./">GURPS Sheets</a>
      <nav class="actions">
        <button type="button" class="btn" onClick=${newChar}>New</button>
        <button type="button" class="btn" onClick=${openFiles} title="Open .gcs files (GURPS Character Sheet format)">Open…</button>
        <${Menu} label=${`Saved (${saved.length})`}>
          ${saved.length === 0 && html`<div class="menu-item muted">Nothing saved in this browser yet.</div>`}
          ${saved.map((s) => html`<div class="menu-item saved-item">
            <button type="button" class="link" data-close onClick=${() => openChar(get(s.id), { save: false })}>
              ${s.name} <span class="muted">${s.points} pts</span></button>
            <button type="button" class="icon-btn remove" title="Delete from this browser"
              onClick=${() => { if (confirm(`Delete “${s.name}” from this browser? This cannot be undone (download a .gcs copy first if you want one).`)) { closeTab(s.id); delete chars.current[s.id]; deleteChar(s.id); setTick((t) => t + 1); } }}>×</button>
          </div>`)}
        </${Menu}>
        <span class="sep"></span>
        <button type="button" class="btn" disabled=${!cur} onClick=${saveFile} title="Download as a .gcs file (opens in GCS and Foundry VTT)">Save .gcs</button>
        <button type="button" class="btn" disabled=${!cur} onClick=${exportPdf} title="Fill the official-style fillable character sheet">PDF</button>
        <button type="button" class="btn" disabled=${!cur} onClick=${() => window.print()} title="Print this sheet, or save it as a PDF from the print dialog">Print</button>
        <button type="button" class="btn" disabled=${!cur} onClick=${duplicate}>Duplicate</button>
        <button type="button" class="btn theme" title="Light / dark / follow system"
          onClick=${() => setTheme(theme === 'auto' ? 'light' : theme === 'light' ? 'dark' : 'auto')}>${theme === 'auto' ? '◐' : theme === 'light' ? '☀' : '☾'}</button>
      </nav>
    </header>
    <div class="tabs" role="tablist">
      ${open.map((id) => {
        const ch = get(id);
        const c = compute(ch);
        return html`<div class=${cls('tab', id === active && 'active')} role="tab" aria-selected=${id === active}
            onClick=${() => setIdx((s) => ({ ...s, active: id }))} onAuxClick=${(e) => e.button === 1 && closeTab(id)}>
          <span class="tab-name">${ch.profile.name || 'Unnamed'}</span>
          <span class=${cls('tab-pts', c.points.unspent < 0 && 'neg')}>${c.points.spent}/${ch.total_points}</span>
          <button type="button" class="tab-close" title="Close tab (stays saved in this browser)" onClick=${(e) => { e.stopPropagation(); closeTab(id); }}>×</button>
        </div>`;
      })}
      <button type="button" class="tab add" title="New character" onClick=${newChar}>+</button>
    </div>
    <main>
      ${cur ? html`<${Sheet} key=${cur.id} ch=${cur} update=${update} />` : html`<${Welcome} onNew=${newChar} onOpen=${openFiles} closed=${closed} onReopen=${(id) => openChar(get(id), { save: false })} />`}
    </main>
    <${Drawer} item=${drawer} descs=${descs} onClose=${() => setDrawer(null)} />
    ${toast && html`<div class=${cls('toast', toast.bad && 'bad')} role="status">${toast.msg}</div>`}
    <footer class="foot">
      Character data saves automatically in this browser. Download a <code>.gcs</code> file to back it up or move it to another device.
      Trait, skill, spell, and equipment data come from the <a href="https://github.com/richardwilkes/gcs_master_library">GCS master library</a> (MPL-2.0).
      GURPS is a trademark of Steve Jackson Games, and its rules and art are copyrighted by Steve Jackson Games. All rights are reserved by Steve Jackson Games.
      This game aid is the original creation of its authors and is released for free distribution, and not for resale, under the permissions granted in the${' '}
      <a href="https://www.sjgames.com/general/online_policy.html">Steve Jackson Games Online Policy</a>.
    </footer>
  </${AppCtx.Provider}>`;
}

function Welcome({ onNew, onOpen, closed, onReopen }) {
  return html`<div class="welcome">
    <h1>GURPS 4e character sheets</h1>
    <p>Build characters with every Basic Set trait and skill, the Magic spell list, and Dungeon Fantasy gear one search away. Point costs, skill levels, damage, encumbrance, and defenses are calculated as you go.</p>
    <div class="btn-row">
      <button type="button" class="btn primary" onClick=${onNew}>New character</button>
      <button type="button" class="btn" onClick=${onOpen}>Open a .gcs file…</button>
    </div>
    ${closed.length > 0 && html`<h2>Saved in this browser</h2>
      <ul class="saved-list">${closed.map((s) => html`<li><button type="button" class="link" onClick=${() => onReopen(s.id)}>${s.name}</button> <span class="muted">${s.points} pts</span></li>`)}</ul>`}
  </div>`;
}

render(html`<${App} />`, document.getElementById('app'));
