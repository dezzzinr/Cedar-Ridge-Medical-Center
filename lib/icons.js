'use strict';

/**
 * Inline SVG icon set. Keeping the paths here means views stay readable and the
 * whole app ships with zero icon fonts or external requests.
 */
const PATHS = {
  heart:
    '<path d="M12 20s-7-4.4-7-9.4A4.6 4.6 0 0 1 12 7.4 4.6 4.6 0 0 1 19 10.6c0 5-7 9.4-7 9.4Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>',
  child:
    '<circle cx="12" cy="8" r="4" stroke="currentColor" stroke-width="1.9"/><path d="M5 21c0-3.6 3.1-6 7-6s7 2.4 7 6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  mother:
    '<circle cx="11" cy="7.5" r="3.5" stroke="currentColor" stroke-width="1.9"/><path d="M4.5 21c0-3.8 2.9-6.5 6.5-6.5s6.5 2.7 6.5 6.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="18.5" cy="14.5" r="2.2" stroke="currentColor" stroke-width="1.7"/>',
  scalpel:
    '<path d="M14 4l6 6-9.5 9.5a2.5 2.5 0 0 1-3.5 0l-2.5-2.5a2.5 2.5 0 0 1 0-3.5L14 4Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M8 16l2 2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  bone:
    '<path d="M8.5 6.5a2.7 2.7 0 1 1 3.6 3.6l4.8 4.8a2.7 2.7 0 1 1 0 3.6 2.7 2.7 0 1 1-3.6-3.6l-4.8-4.8A2.7 2.7 0 1 1 8.5 6.5Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>',
  flask:
    '<path d="M9 3h6M10 3v5.5L5.4 17A2.8 2.8 0 0 0 7.9 21h8.2a2.8 2.8 0 0 0 2.5-4L14 8.5V3" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M7.5 14h9" stroke="currentColor" stroke-width="1.9"/>',
  shield:
    '<path d="M12 3l7 3v5.2c0 4.4-2.9 8.1-7 9.8-4.1-1.7-7-5.4-7-9.8V6l7-3Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M9 12l2 2 4-4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  clock:
    '<circle cx="12" cy="12" r="8.5" stroke="currentColor" stroke-width="1.9"/><path d="M12 7.5V12l3 2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  calendar:
    '<rect x="3.5" y="5" width="17" height="15.5" rx="3" stroke="currentColor" stroke-width="1.9"/><path d="M8 3v4M16 3v4M3.5 10h17" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  phone:
    '<path d="M6.6 3h2.2l1.7 4.2-2 1.5a12 12 0 0 0 5.8 5.8l1.5-2L20 14.2v2.2A3.6 3.6 0 0 1 16.4 20 14.4 14.4 0 0 1 4 7.6 3.6 3.6 0 0 1 6.6 3Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/>',
  arrow:
    '<path d="M5 12h14M13 6l6 6-6 6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>',
  check:
    '<path d="M4 12.5l5 5L20 6.5" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>',
  alert:
    '<path d="M12 3.5 21 20H3L12 3.5Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M12 9.5v4.5M12 17h.01" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>',
  clipboard:
    '<path d="M6 3h9l4 4v14H6z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9 12h6M9 16h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  userPlus:
    '<circle cx="10.5" cy="8" r="3.6" stroke="currentColor" stroke-width="1.9"/><path d="M3.5 20c0-3.6 3.1-5.6 7-5.6 1.3 0 2.5.3 3.5.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M17.5 13.5v6M14.5 16.5h6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  building:
    '<path d="M4 20V9.5L12 4l8 5.5V20a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1Z" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M12 10v5M9.5 12.5h5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  pulse:
    '<path d="M3 13h4l2.5-7 4 14L16 13h5" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/>',
  stethoscope:
    '<path d="M6 4v5a4 4 0 0 0 8 0V4M4 4h4M12 4h4M10 13v1a5 5 0 0 0 10 0v-1" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="20" cy="11" r="2" stroke="currentColor" stroke-width="1.8"/>',
  search:
    '<circle cx="10.8" cy="10.8" r="6.8" stroke="currentColor" stroke-width="1.8"/><path d="m16 16 4.5 4.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  mail:
    '<rect x="3" y="5" width="18" height="14" rx="2.5" stroke="currentColor" stroke-width="1.8"/><path d="m4 7 8 6 8-6" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>',
  hospital:
    '<path d="M5 21V5.5A1.5 1.5 0 0 1 6.5 4h11A1.5 1.5 0 0 1 19 5.5V21M3 21h18M9 21v-4h6v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/><path d="M12 7v5M9.5 9.5h5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  fileText:
    '<path d="M7 3.5h7l5 5V20a1 1 0 0 1-1 1H7a2 2 0 0 1-2-2V5.5a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M14 4v5h5M8.5 13h7M8.5 16.5h7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  sparkle:
    '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3ZM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16Z" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>',
  arrowUpRight:
    '<path d="M7 17 17 7M8 7h9v9" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/>',
  globe:
    '<circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><path d="M3 12h18M12 3c2.3 2.5 3.4 5.5 3.4 9S14.3 18.5 12 21c-2.3-2.5-3.4-5.5-3.4-9S9.7 5.5 12 3Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  pin:
    '<path d="M12 21s-7-4.6-7-9.6A4.4 4.4 0 0 1 12 8a4.4 4.4 0 0 1 7 3.4c0 5-7 9.6-7 9.6Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
  car:
    '<path d="M4 17h16M6 17V9l3-4h6l3 4v8" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="8" cy="17" r="1.6" fill="currentColor"/><circle cx="16" cy="17" r="1.6" fill="currentColor"/>',
  menu: '<path d="M5 8h14M5 16h14" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>',
  cross: '<path d="M12 4v16M4 12h16" stroke="currentColor" stroke-width="3.4" stroke-linecap="round"/>',
  crossWhite: '<path d="M12 4v16M4 12h16" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/>'
};

/** Returns a ready-to-embed <svg> string. */
function icon(name, size = 24, extraClass = '') {
  const path = PATHS[name];
  if (!path) throw new Error(`Unknown icon: ${name}`);
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" aria-hidden="true"${extraClass ? ` class="${extraClass}"` : ''}>${path}</svg>`;
}

module.exports = { icon, PATHS };
