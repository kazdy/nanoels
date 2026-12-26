// Line icons (24x24 viewBox), drawn for this app.
const P = {
  stopat: '<path d="M3 12h11M10 8l4 4-4 4"/><path d="M19 4v16"/>', sound: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 9a4 4 0 010 6M19 6.5a8 8 0 010 11"/>', names: '<circle cx="7" cy="16" r="3"/><path d="M7 11v10M2 16h10"/><path d="M13 10V3h3a2 2 0 010 4h-3"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>', measure: '<path d="M4 18L18 4"/><path d="M4 18h14"/><path d="M11 18a7 7 0 00-2-5"/><circle cx="4" cy="18" r="1.4"/><circle cx="18" cy="4" r="1.4"/>', bar: '<rect x="3" y="7" width="15" height="10"/><path d="M18 12h3M3 12h2M8 12h2M13 12h2"/>',
  rows: '<path d="M9 7h12M9 12h12M9 17h12M4 5v14M2 7l2-2 2 2M2 17l2 2 2-2"/>', list: '<circle cx="5" cy="6" r="1.5"/><circle cx="5" cy="12" r="1.5"/><circle cx="5" cy="18" r="1.5"/><path d="M10 6h10M10 12h10M10 18h10"/>', more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>', plus: '<path d="M12 4v16M4 12h16"/>',
  zeros: '<circle cx="15" cy="8" r="5"/><path d="M15 3v10M10 8h10"/><path d="M4 3v18M8 15v6M4 21h16"/><path d="M4 6l3 3M4 11l3 3M4 16l3 3"/>',
  lathe: '<path d="M2 6h5v12H2z"/><path d="M7 9h9v3h4"/><path d="M7 15h13"/><path d="M13 21v-4l3-2 3 2v4"/>',
  part: '<path d="M3 18v-5h5V9h6V5h7"/><path d="M3 18h18"/><path d="M6 21v-1M12 21v-1M18 21v-1"/>',
  library: '<path d="M4 4h5v16H4zM9 4h4v16H9z"/><path d="M14.5 5.2l4-1 3.2 15-4 1z"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2.2"/><circle cx="9" cy="17" r="2.2"/>',
  panel: '<rect x="4" y="3" width="16" height="18" rx="2"/><circle cx="9" cy="8" r="1.6"/><circle cx="15" cy="8" r="1.6"/><path d="M8 14h8M8 17h8"/>',
  check: '<path d="M4 12.5l5.5 5.5L20 7"/>', erase: '<path d="M9 20h11"/><path d="M4 15l9-10 7 6-8 9H8z"/><path d="M9 10l7 6"/>', trash: '<path d="M5 7h14M10 7V4h4v3"/><path d="M7 7l1 13h8l1-13"/><path d="M10 11v5M14 11v5"/>', undo: '<path d="M4 9h10a6 6 0 010 12H9"/><path d="M8 4L3.5 9 8 14"/>',
  dro: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M7 9v2M7 13v2M11 9h3v6h-3zM17.5 15v.01"/>',
  run: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  create: '<path d="M3 17h4v-5h5V8h5v9h4"/><path d="M3 20h18"/>',
  programs: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  import: '<path d="M12 3v12M7 10l5 5 5-5"/><path d="M5 21h14"/>',
  tools: '<path d="M4 20l7-7"/><path d="M14 4l6 6-4 1-3-3z"/><path d="M11 13l2-2"/>',
  machine: '<rect x="3" y="9" width="18" height="8" rx="1"/><circle cx="7" cy="13" r="2"/><path d="M11 13h8M5 17v3M19 17v3"/>',
  assist: '<path d="M12 3l2.2 5.3L20 9l-4.5 3.8L17 19l-5-3-5 3 1.5-6.2L4 9l5.8-.7z"/>',
  face: '<path d="M14 4v16"/><path d="M6 6h8v12H6z"/><path d="M18 8l-4 4 4 4"/>',
  contour: '<path d="M3 17h5v-4h5v-3h8"/><path d="M3 20h18"/>',
  groove: '<path d="M3 9h7v5h4V9h7"/><path d="M3 17h18"/>',
  cutoff: '<path d="M3 9h18M3 17h18"/><path d="M12 4v10"/><path d="M10 4h4"/>',
  thread: '<path d="M3 15l2-4 2 4 2-4 2 4 2-4 2 4 2-4 2 4"/><path d="M3 19h18"/>',
  drillFace: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="6.5" r="1.4"/><circle cx="17.5" cy="12" r="1.4"/><circle cx="12" cy="17.5" r="1.4"/><circle cx="6.5" cy="12" r="1.4"/>',
  drillRadial: '<rect x="3" y="8" width="18" height="8" rx="1"/><path d="M12 2v10"/><path d="M10 4h4"/>',
  keyway: '<rect x="3" y="8" width="18" height="8" rx="1"/><rect x="8" y="8" width="8" height="3" rx="1.5"/>',
  flats: '<path d="M12 3l7.8 4.5v9L12 21l-7.8-4.5v-9z"/>',
  slotFace: '<circle cx="12" cy="12" r="8"/><path d="M4 11h16v2H4z"/>',
  turn: '<path d="M4 18l6-10 4 2-6 10z"/><path d="M10 8l2-4h4l-2 6"/>',
  mill: '<rect x="9" y="3" width="6" height="11"/><path d="M9 14l3 7 3-7"/><path d="M9 6l6 2M9 10l6 2"/>',
  drill: '<path d="M10 3h4v10l-2 8-2-8z"/><path d="M10 7l4 2M10 11l4 2"/>',
  usb: '<rect x="8" y="2" width="8" height="10" rx="1"/><path d="M6 12h12v6a4 4 0 01-4 4h-4a4 4 0 01-4-4z"/>',
  file: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  dryrun: '<path d="M3 18h18"/><rect x="4" y="8" width="6" height="8" rx="1"/><path d="M10 12h7"/><path d="M15 6l4 6-4 6"/>',
  play: '<path d="M7 5l12 7-12 7z"/>', pause: '<path d="M7 5h3v14H7zM14 5h3v14h-3z"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0014 0M12 18v3"/>',
  chip: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
  send: '<path d="M4 12l16-8-6 16-2-6z"/>',
};
export function icon(name, size) {
  const s = size ? ` width="${size}" height="${size}"` : '';
  const span = document.createElement('span');
  span.style.display = 'inline-flex';
  span.innerHTML = `<svg viewBox="0 0 24 24"${s}>${P[name] || P.file}</svg>`;
  return span.firstChild;
}
