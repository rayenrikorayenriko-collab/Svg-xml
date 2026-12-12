/* ============================================================
   Inline SVG icons (no emoji, no icon fonts).
   ============================================================ */
const P = (d, extra = '') => `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" ${extra}>${d}</svg>`;
const PF = (d) => `<svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">${d}</svg>`;

export const icons = {
  eye: P('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/>'),
  eyeOff: P('<path d="m3 3 18 18"/><path d="M10.6 5.2A9.7 9.7 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 3.9M6.2 6.2A17 17 0 0 0 2 12s3.6 7 10 7a9.6 9.6 0 0 0 4-.9"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>'),
  layers: P('<path d="m12 2 9 5-9 5-9-5 9-5Z"/><path d="m3 12 9 5 9-5"/><path d="m3 17 9 5 9-5"/>'),
  palette: P('<circle cx="13.5" cy="6.5" r="1.5"/><circle cx="17.5" cy="10.5" r="1.5"/><circle cx="8.5" cy="7.5" r="1.5"/><circle cx="6.5" cy="12.5" r="1.5"/><path d="M12 2a10 10 0 0 0 0 20c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.4-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.4A4.6 4.6 0 0 0 22 10.9C21.9 5.9 17.4 2 12 2Z"/>'),
  wrench: P('<path d="M14.7 6.3a4 4 0 0 0 5 5l-9 9a2.8 2.8 0 0 1-4-4l9-9a4 4 0 0 0 5 5"/>'),
  curve: P('<path d="M4 20C4 10 8 4 20 4"/><circle cx="4" cy="20" r="1.5"/><circle cx="20" cy="4" r="1.5"/><path d="M4 20h4M20 4v4" stroke-dasharray="2 2"/>'),
  export: P('<path d="M12 3v12m0 0 4-4m-4 4-4-4"/><path d="M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2"/>'),
  outline: P('<path d="M12 3 4 20h16L12 3Z" stroke-dasharray="3 2"/>'),
  sparkle: P('<path d="M12 3v4m0 10v4M3 12h4m10 0h4"/><path d="m6.3 6.3 2.4 2.4m6.6 6.6 2.4 2.4m0-11.4-2.4 2.4M8.7 15.3l-2.4 2.4"/>'),
  save: P('<path d="M19 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v11a2 2 0 0 1-2 2Z"/><path d="M17 21v-8H7v8M7 3v5h8"/>'),
  info: P('<circle cx="12" cy="12" r="9"/><path d="M12 16v-5M12 8h.01"/>'),
  check: P('<path d="M20 6 9 17l-5-5"/>'),
  warn: P('<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/>'),
  x: P('<path d="M18 6 6 18M6 6l12 12"/>'),
  trash: P('<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4h6v3"/>'),
  copy: P('<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>'),
  merge: P('<path d="M8 6h8M8 12h8M8 18h8"/>'),
  split: P('<path d="M12 3v18M4 7l4 5-4 5M20 7l-4 5 4 5"/>'),
  face: P('<circle cx="12" cy="12" r="9"/><circle cx="9" cy="10" r="1"/><circle cx="15" cy="10" r="1"/><path d="M8.5 15.5c1 .9 2.2 1.3 3.5 1.3s2.5-.4 3.5-1.3"/>'),
  memo: P('<path d="M12 4v6l4 2"/><circle cx="12" cy="12" r="9"/>'),
  text: P('<path d="M4 6V4h16v2"/><path d="M12 4v16"/><path d="M9 20h6"/>'),
};

export function icon(name, size = 16) {
  const s = icons[name] || icons.info;
  return s.replace('width="16" height="16"', `width="${size}" height="${size}"`);
}
