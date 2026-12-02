import { html, createContext, useState, useEffect, useRef } from '../../vendor/preact-htm.module.js';

export const AppCtx = createContext(null);

export const signed = (n) => (n == null ? '' : n > 0 ? `+${n}` : String(n));
export const num = (n, d = 2) => (n == null ? '' : String(Math.round(n * 10 ** d) / 10 ** d));

export function cls(...xs) {
  return xs.filter(Boolean).join(' ');
}

export function Card({ title, actions, children, className, id }) {
  return html`<section class=${cls('card', className)} id=${id}>
    ${title && html`<header class="card-head"><h2>${title}</h2>${actions && html`<div class="card-actions">${actions}</div>`}</header>`}
    <div class="card-body">${children}</div>
  </section>`;
}

// Text input that only commits on blur/Enter for fields where re-rendering on
// every keystroke would be expensive; most fields use plain onInput instead.
export function Field({ label, value, onInput, type = 'text', className, placeholder, title, ...rest }) {
  return html`<label class=${cls('field', className)} title=${title}>
    ${label && html`<span class="field-label">${label}</span>`}
    <input type=${type} value=${value ?? ''} placeholder=${placeholder}
      onInput=${(e) => onInput(type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} ...${rest} />
  </label>`;
}

export function Stepper({ value, onChange, min = -Infinity, max = Infinity, step = 1, up, down, className, title, width = 3 }) {
  const set = (v) => onChange(Math.max(min, Math.min(max, Math.round(Number(v) * 100) / 100)));
  value = Math.round((Number(value) || 0) * 100) / 100;
  return html`<span class=${cls('stepper', className)} title=${title}>
    <button type="button" class="step" tabindex="-1" aria-label="decrease" onClick=${() => set(down ? down(value) : value - step)}>−</button>
    <input type="number" value=${value} style=${`width:${width + 1.2}ch`}
      onInput=${(e) => e.target.value !== '' && !isNaN(Number(e.target.value)) && set(Number(e.target.value))} />
    <button type="button" class="step" tabindex="-1" aria-label="increase" onClick=${() => set(up ? up(value) : value + step)}>+</button>
  </span>`;
}

export function IconButton({ icon, title, onClick, className }) {
  return html`<button type="button" class=${cls('icon-btn', className)} title=${title} aria-label=${title} onClick=${onClick}>${icon}</button>`;
}

export function Menu({ label, children, className }) {
  const [open, setOpen] = useState(false);
  const ref = useRef();
  useEffect(() => {
    if (!open) return;
    const close = (e) => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [open]);
  return html`<div class=${cls('menu', className, open && 'open')} ref=${ref}>
    <button type="button" class="btn" onClick=${() => setOpen(!open)} aria-expanded=${open}>${label}</button>
    ${open && html`<div class="menu-pop" onClick=${(e) => e.target.closest('[data-close]') && setOpen(false)}>${children}</div>`}
  </div>`;
}

export function downloadBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

export function pickFile(accept) {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = accept;
    inp.multiple = true;
    inp.onchange = () => resolve([...inp.files]);
    inp.click();
  });
}
