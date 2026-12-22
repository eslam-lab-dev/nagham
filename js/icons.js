// js/icons.js — inline SVG icon set (no external assets).

const stroke = (body, extra = '') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"${extra}>${body}</svg>`;

const solid = (body) =>
  `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false">${body}</svg>`;

export const icons = {
  home: stroke('<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>'),
  search: stroke('<circle cx="11" cy="11" r="7"/><path d="m20.5 20.5-4-4"/>'),
  library: stroke('<rect x="3" y="4" width="7" height="16" rx="2"/><rect x="14" y="4" width="7" height="16" rx="2"/>'),
  cloud: stroke('<path d="M7 18.5a4.5 4.5 0 0 1-.7-8.95A6.5 6.5 0 0 1 19 10.8a3.9 3.9 0 0 1-.6 7.7H7z"/><path d="M9 14.5v2.5M12 12.5v4.5M15 13.8v3.2"/>'),
  play: solid('<path d="M8 5.3v13.4a1.1 1.1 0 0 0 1.7.93l10.8-6.7a1.1 1.1 0 0 0 0-1.86L9.7 4.37A1.1 1.1 0 0 0 8 5.3z"/>'),
  pause: solid('<rect x="6" y="4.5" width="4" height="15" rx="1.4"/><rect x="14" y="4.5" width="4" height="15" rx="1.4"/>'),
  next: stroke('<path d="m15 6-9 6 9 6z" fill="currentColor" stroke="none"/><path d="M19 6v12"/>'),
  prev: stroke('<path d="m9 6 9 6-9 6z" fill="currentColor" stroke="none"/><path d="M5 6v12"/>'),
  shuffle: stroke('<path d="M3 7h3.2c2 0 3.3.9 4.3 2.5l2.9 4.9c1 1.6 2.3 2.6 4.3 2.6H21"/><path d="m18 14 3 3-3 3"/><path d="M3 17h3.2c1.3 0 2.3-.4 3.1-1.2"/><path d="M13.7 8.2C14.5 7.4 15.6 7 16.8 7H21"/><path d="m18 4 3 3-3 3"/>'),
  repeat: stroke('<path d="m17 2 4 4-4 4"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><path d="m7 22-4-4 4-4"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/>'),
  heart: stroke('<path d="M12 20.5S4 15.5 4 9.8A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8 3.1c0 5.7-8 10.7-8 10.7z"/>'),
  heartFill: solid('<path d="M12 20.5S4 15.5 4 9.8A4.6 4.6 0 0 1 12 6.7a4.6 4.6 0 0 1 8 3.1c0 5.7-8 10.7-8 10.7z"/>'),
  share: stroke('<path d="M12 3v12"/><path d="m7.5 7.5 4.5-4.5 4.5 4.5"/><path d="M5 13v6a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-6"/>'),
  plus: stroke('<path d="M12 5v14M5 12h14"/>'),
  close: stroke('<path d="m6 6 12 12M18 6 6 18"/>'),
  chevronDown: stroke('<path d="m6 9 6 6 6-6"/>'),
  back: stroke('<path d="M4 12h16"/><path d="m14 6 6 6-6 6"/>'),
  listPlus: stroke('<path d="M3 6h11M3 12h7M3 18h6"/><path d="M17 15v6M14 18h6"/>'),
  trash: stroke('<path d="M4 7h16"/><path d="M9 7V4.5h6V7"/><path d="m6.5 7 .9 12.5h9.2L17.5 7"/>'),
  note: stroke('<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>'),
  clock: stroke('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>'),
  user: stroke('<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>'),
  retry: stroke('<path d="M20 12a8 8 0 1 1-2.5-5.8"/><path d="M20 4v5h-5"/>'),
  link: stroke('<path d="M14 4h6v6"/><path d="M20 4 10.5 13.5"/><path d="M18 13.5V19a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5.5"/>'),
  youtube: solid('<path d="M21.6 7.2a2.5 2.5 0 0 0-1.76-1.77C18.25 5 12 5 12 5s-6.25 0-7.84.43A2.5 2.5 0 0 0 2.4 7.2 26 26 0 0 0 2 12a26 26 0 0 0 .4 4.8 2.5 2.5 0 0 0 1.76 1.77C5.75 19 12 19 12 19s6.25 0 7.84-.43a2.5 2.5 0 0 0 1.76-1.77A26 26 0 0 0 22 12a26 26 0 0 0-.4-4.8zM10 15.2V8.8l5.5 3.2z"/>'),
  spark: stroke('<path d="M12 3l1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z"/><path d="M19 16.5l.7 2.1 2.1.7-2.1.7-.7 2.1-.7-2.1-2.1-.7 2.1-.7z"/>'),
};

export function icon(name, cls = '') {
  const svg = icons[name] || '';
  if (!cls) return svg;
  return svg.replace('<svg ', `<svg class="${cls}" `);
}
