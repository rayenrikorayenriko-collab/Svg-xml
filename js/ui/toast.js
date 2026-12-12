/* ============================================================
   Toast notifications
   ============================================================ */
import { icon } from './icons.js';

const host = () => document.getElementById('toasts');

export function toast(message, { type = 'info', title = '', timeout = 4200 } = {}) {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  const ic = type === 'ok' ? 'check' : type === 'warn' ? 'warn' : type === 'err' ? 'x' : 'info';
  el.innerHTML = `<span class="ti">${icon(ic, 16)}</span><div class="tmsg">${title ? `<b>${escape(title)}</b>` : ''}${escape(message)}</div><button class="tclose" aria-label="Dismiss">×</button>`;
  el.querySelector('.tclose').onclick = () => dismiss(el);
  host().appendChild(el);
  if (timeout > 0) setTimeout(() => dismiss(el), timeout);
  return el;
}

function dismiss(el) {
  if (!el.parentNode) return;
  el.classList.add('out');
  setTimeout(() => el.remove(), 220);
}

function escape(s) { return String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])); }
