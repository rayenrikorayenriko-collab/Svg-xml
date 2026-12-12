/* ============================================================
   Modal dialog helper
   ============================================================ */
import { icon } from './icons.js';

export function openModal({ title, bodyHTML, footerHTML = '', onMount, width }) {
  const root = document.getElementById('modal-root');
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal" role="dialog" aria-modal="true" ${width ? `style="width:${width}"` : ''}>
      <div class="modal-head">
        <span style="color:var(--red)">${icon('export', 18)}</span>
        <h3>${title}</h3>
        <button class="btn icon sm ghost" data-close aria-label="Close">${icon('x', 15)}</button>
      </div>
      <div class="modal-body">${bodyHTML}</div>
      ${footerHTML ? `<div class="modal-foot">${footerHTML}</div>` : ''}
    </div>`;
  const close = () => { backdrop.remove(); document.removeEventListener('keydown', onKey); };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  backdrop.querySelector('[data-close]').onclick = close;
  document.addEventListener('keydown', onKey);
  root.appendChild(backdrop);
  if (onMount) onMount(backdrop.querySelector('.modal'), close);
  return { el: backdrop.querySelector('.modal'), close };
}
