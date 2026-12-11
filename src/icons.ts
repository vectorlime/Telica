// Vector icons of the interface: line drawings 16×16 in the text colour (`currentColor`), so they follow
// the theme. Every icon in the DOM comes from here; emoji and Unicode symbols are not used as icons.

const svg = (body: string) =>
  `<svg class="ic" viewBox="0 0 16 16" width="1em" height="1em" fill="none" stroke="currentColor" stroke-width="1.5" ` +
  `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;

export const ICON = {
  /** Indented list of items with branches. */
  tree: svg(
    `<rect x="1.5" y="1.5" width="6" height="3" rx="0.8"/><path d="M4 4.5v7.5M4 8h4M4 12h4"/>` +
      `<rect x="8.5" y="6.5" width="5.5" height="3" rx="0.8"/><rect x="8.5" y="10.5" width="5.5" height="3" rx="0.8"/>`,
  ),
  /** Hierarchy diagram: one box on top, two below. */
  diagram: svg(
    `<rect x="5.5" y="1.5" width="5" height="3.5" rx="0.8"/><path d="M8 5v2.5M3.5 7.5h9M3.5 7.5V10M12.5 7.5V10"/>` +
      `<rect x="1.5" y="10" width="4" height="3.5" rx="0.8"/><rect x="10.5" y="10" width="4" height="3.5" rx="0.8"/>`,
  ),
  table: svg(`<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M1.75 6.25h12.5M1.75 9.75h12.5M6.25 2.75v10.5M10.25 2.75v10.5"/>`),
  plus: svg(`<path d="M8 3v10M3 8h10"/>`),
  close: svg(`<path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/>`),
  check: svg(`<path d="M3 8.5l3.2 3.2L13 4.8"/>`),
  /** Handle to drag by. */
  grip: svg(
    `<g fill="currentColor" stroke="none"><circle cx="6" cy="4" r="1.1"/><circle cx="10" cy="4" r="1.1"/>` +
      `<circle cx="6" cy="8" r="1.1"/><circle cx="10" cy="8" r="1.1"/><circle cx="6" cy="12" r="1.1"/><circle cx="10" cy="12" r="1.1"/></g>`,
  ),
  alignLeft: svg(`<path d="M2 3.5h12M2 6.5h8M2 9.5h12M2 12.5h8"/>`),
  alignCenter: svg(`<path d="M2 3.5h12M4 6.5h8M2 9.5h12M4 12.5h8"/>`),
  alignRight: svg(`<path d="M2 3.5h12M6 6.5h8M2 9.5h12M6 12.5h8"/>`),
  rowAdd: svg(`<rect x="1.75" y="1.75" width="12.5" height="6.5" rx="1"/><path d="M1.75 5h12.5M8 10.5v4M6 12.5h4"/>`),
  rowDel: svg(`<rect x="1.75" y="1.75" width="12.5" height="6.5" rx="1"/><path d="M1.75 5h12.5M6 12.5h4"/>`),
  colAdd: svg(`<rect x="1.75" y="1.75" width="6.5" height="12.5" rx="1"/><path d="M5 1.75v12.5M12.5 6v4M10.5 8h4"/>`),
  colDel: svg(`<rect x="1.75" y="1.75" width="6.5" height="12.5" rx="1"/><path d="M5 1.75v12.5M10.5 8h4"/>`),
  /** Nucleus (target circles). */
  nucleus: svg(`<circle cx="8" cy="8" r="6.25"/><circle cx="8" cy="8" r="2.5"/>`),
  /** Control panel on the map. */
  keyboard: svg(`<rect x="1.5" y="4" width="13" height="8" rx="1.5"/><path d="M5 9.5h6"/><g fill="currentColor" stroke="none"><circle cx="4.25" cy="6.75" r="0.8"/><circle cx="6.75" cy="6.75" r="0.8"/><circle cx="9.25" cy="6.75" r="0.8"/><circle cx="11.75" cy="6.75" r="0.8"/></g>`),
  /** Data store on the map: a cylinder of records. */
  database: svg(
    `<ellipse cx="8" cy="3.75" rx="5.25" ry="2"/><path d="M2.75 3.75v8.5c0 1.1 2.35 2 5.25 2s5.25-.9 5.25-2v-8.5M2.75 8c0 1.1 2.35 2 5.25 2s5.25-.9 5.25-2"/>`,
  ),
  /** End of the road. */
  finish: svg(`<rect x="4" y="4" width="8" height="8" rx="1" fill="currentColor"/>`),
  stop: svg(`<rect x="3.75" y="3.75" width="8.5" height="8.5" rx="1.5" fill="currentColor"/>`),
  /** Something is running right now. */
  busy: svg(`<circle cx="8" cy="8" r="4" fill="currentColor"/>`),
  play: svg(`<path d="M4.75 2.75v10.5l8.75-5.25z" fill="currentColor"/>`),
  pause: svg(`<g fill="currentColor" stroke="none"><rect x="4" y="3" width="2.75" height="10" rx="0.75"/><rect x="9.25" y="3" width="2.75" height="10" rx="0.75"/></g>`),
  hourglass: svg(`<path d="M4.5 1.75h7M4.5 14.25h7M5.5 1.75v1.5c0 2.25 5 2.75 5 4.75s-5 2.5-5 4.75v1.5M10.5 1.75v1.5c0 2.25-5 2.75-5 4.75s5 2.5 5 4.75v1.5"/>`),
  pin: svg(`<path d="M9.75 1.75l4.5 4.5-1.75.5-2.5 2.5-.5 3-1.25 1.25-6-6 1.25-1.25 3-.5 2.5-2.5zM5.25 10.75l-3.5 3.5"/>`),
  trash: svg(`<path d="M2.5 4h11M6 4V2.5h4V4M3.75 4l.75 9.5h7l.75-9.5M6.5 6.5v4.5M9.5 6.5v4.5"/>`),
  link: svg(
    `<path d="M6.75 9.25a3 3 0 0 0 4.25 0l2-2a3 3 0 0 0-4.25-4.25l-.75.75M9.25 6.75a3 3 0 0 0-4.25 0l-2 2a3 3 0 0 0 4.25 4.25l.75-.75"/>`,
  ),
  globe: svg(
    `<circle cx="8" cy="8" r="6.25"/><path d="M1.75 8h12.5M8 1.75c2 2 2.5 4.5 2.5 6.25S10 12.25 8 14.25M8 1.75C6 3.75 5.5 6.25 5.5 8s.5 4.25 2.5 6.25"/>`,
  ),
  clip: svg(`<path d="M13 7.5l-5.25 5.25a3.25 3.25 0 0 1-4.6-4.6l5.5-5.5a2.15 2.15 0 0 1 3.05 3.05l-5.4 5.4a1.1 1.1 0 0 1-1.55-1.55l4.9-4.9"/>`),
  file: svg(`<path d="M9.25 1.75H4.5a1 1 0 0 0-1 1v10.5a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V5zM9.25 1.75V5h3.25M5.75 8.5h4.5M5.75 11h4.5"/>`),
  image: svg(`<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><circle cx="10.5" cy="6" r="1.2"/><path d="M2 12.5l4.3-4.3a1 1 0 0 1 1.4 0l4.8 4.8"/>`),
  music: svg(`<path d="M6 12V3.5l7-1.5v8.5"/><circle cx="4.25" cy="12" r="1.75"/><circle cx="11.25" cy="10.5" r="1.75"/>`),
  film: svg(
    `<rect x="1.75" y="2.75" width="12.5" height="10.5" rx="1.5"/><path d="M4.5 2.75v10.5M11.5 2.75v10.5M1.75 6h2.75M1.75 10h2.75M11.5 6h2.75M11.5 10h2.75"/>`,
  ),
  box: svg(`<path d="M8 1.75l6 3v6.5l-6 3-6-3v-6.5zM2 4.75l6 3 6-3M8 7.75v6.5"/>`),
  /** A console / the terminal: a prompt and a cursor. */
  terminal: svg(`<path d="M2.75 4.25L6.25 8l-3.5 3.75M8.25 11.75h5"/>`),
  arrowLeft: svg(`<path d="M13.25 8H2.75M6.75 4L2.75 8l4 4"/>`),
  arrowRight: svg(`<path d="M2.75 8h10.5M9.25 4l4 4-4 4"/>`),
  arrowUp: svg(`<path d="M8 13.25V2.75M4 6.75l4-4 4 4"/>`),
  arrowDown: svg(`<path d="M8 2.75v10.5M4 9.25l4 4 4-4"/>`),
  chevronLeft: svg(`<path d="M10 3.5L5.5 8l4.5 4.5"/>`),
  /** Show the side panel. */
  menu: svg(`<path d="M2.75 4h10.5M2.75 8h10.5M2.75 12h10.5"/>`),
  /** Size of the map tiles. */
  grid: svg(`<rect x="2.25" y="2.25" width="4.5" height="4.5" rx="0.75"/><rect x="9.25" y="2.25" width="4.5" height="4.5" rx="0.75"/><rect x="2.25" y="9.25" width="4.5" height="4.5" rx="0.75"/><rect x="9.25" y="9.25" width="4.5" height="4.5" rx="0.75"/>`),
  /** Send a copy out (a map to a JSON file). */
  exportFile: svg(`<path d="M8 10.25v-8M4.75 5.5L8 2.25l3.25 3.25M2.25 10.25v2.5a1 1 0 0 0 1 1h9.5a1 1 0 0 0 1-1v-2.5"/>`),
  /** Bring a copy in (a map from a JSON file). */
  importFile: svg(`<path d="M8 2.25v8M4.75 7L8 10.25 11.25 7M2.25 10.25v2.5a1 1 0 0 0 1 1h9.5a1 1 0 0 0 1-1v-2.5"/>`),
  folder: svg(`<path d="M1.75 4.25a1 1 0 0 1 1-1h3.5l1.5 1.75h5.5a1 1 0 0 1 1 1v6.75a1 1 0 0 1-1 1H2.75a1 1 0 0 1-1-1z"/>`),
  /** Show the file in Finder. */
  reveal: svg(`<circle cx="7" cy="7" r="4.25"/><path d="M10.25 10.25l3.75 3.75"/>`),
  pencil: svg(`<path d="M11 2.25l2.75 2.75-8.25 8.25-3.5.75.75-3.5zM9.5 3.75l2.75 2.75"/>`),
  /** The Guide (AI). */
  sparkle: svg(`<path d="M8 1.5c.5 3.5 1.5 5 5 6.5-3.5 1.5-4.5 3-5 6.5-.5-3.5-1.5-5-5-6.5 3.5-1.5 4.5-3 5-6.5z"/>`),
  /** Bigger window / show everything. */
  expand: svg(`<path d="M9.5 2H14v4.5M14 2L9 7M6.5 14H2V9.5M2 14l5-5"/>`),
  fullscreen: svg(`<path d="M2 5.5V2h3.5M10.5 2H14v3.5M14 10.5V14h-3.5M5.5 14H2v-3.5"/>`),
  external: svg(`<path d="M9 2h5v5M14 2L7.5 8.5M12 9.5V13a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h3.5"/>`),
  volume: svg(`<path d="M2 6h2.5L8 3v10l-3.5-3H2zM10.5 5.5a3.5 3.5 0 0 1 0 5M12.5 3.5a6.5 6.5 0 0 1 0 9"/>`),
  mute: svg(`<path d="M2 6h2.5L8 3v10l-3.5-3H2zM10.5 6l4 4M14.5 6l-4 4"/>`),
  warn: svg(`<path d="M8 2l6.5 11.5h-13zM8 6.5v3.25M8 11.75h.01"/>`),
  /** Collapse a window to its head. */
  chevronUp: svg(`<path d="M4 10l4-4 4 4"/>`),
  /** Expand a collapsed window. */
  chevronDown: svg(`<path d="M4 6l4 4 4-4"/>`),
  /** Hover for an explanation. */
  help: svg(`<circle cx="8" cy="8" r="6.25"/><path d="M6.25 6.25a1.75 1.75 0 1 1 2.5 1.6c-.5.25-.75.6-.75 1.15v.5M8 11.5h.01"/>`),
  gear: svg(
    `<circle cx="8" cy="8" r="3.25"/><circle cx="8" cy="8" r="1.1"/>` +
      `<path d="M8 1.75v1.75M8 12.5v1.75M1.75 8h1.75M12.5 8h1.75M3.6 3.6l1.25 1.25M11.15 11.15l1.25 1.25M3.6 12.4l1.25-1.25M11.15 4.85l1.25-1.25"/>`,
  ),
};

/** A "?" icon that explains `text` on hover: details live here, not in the panel's text. */
export function helpTip(text: string): string {
  const t = text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
  return `<span class="help" title="${t}">${ICON.help}</span>`;
}
