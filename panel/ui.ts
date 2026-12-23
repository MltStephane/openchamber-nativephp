/**
 * NativePHP bar components. Plain DOM builders styled by the tokens in `index.html`. Docs: DESIGN.md.
 * `data-fk` (focus key) lets `renderPanel()` put the keyboard focus back after a redraw.
 */

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

const STROKE = 'fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"';
const ICONS = {
  start: '<path d="M5 3.2v9.6L12.6 8z" fill="currentColor"/>',
  stop: '<rect x="3.5" y="3.5" width="9" height="9" rx="2" fill="currentColor"/>',
  rebuild: `<path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9M13.5 2.5v3h-3" ${STROKE}/>`,
  chevron: `<path d="M3.5 6 8 10.5 12.5 6" ${STROKE}/>`,
  swap: `<path d="M2.5 5.5h10M10 3l2.5 2.5L10 8M13.5 10.5h-10M6 8l-2.5 2.5L6 13" ${STROKE}/>`,
} as const;
export type IconName = keyof typeof ICONS;

const icon = (name: IconName) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name];
  return svg;
};

/**
 * Button. Role: one written action. `primary` fills it: at most one per bar.
 * With an icon, the text gives way to it in a narrow bar and stays the accessible name.
 */
export const button = (props: { text: string; onClick: () => void; fk: string; primary?: boolean; icon?: IconName; label?: string; disabled?: boolean }) => {
  const node = el('button', `button${props.primary ? ' is-primary' : ''}${props.icon ? ' has-icon' : ''}`);
  node.type = 'button';
  node.dataset.fk = props.fk;
  node.disabled = props.disabled ?? false;
  if (props.icon) { node.append(icon(props.icon)); node.title = props.text; }
  node.append(el('span', 'button-text', props.text));
  if (props.icon || props.label) node.setAttribute('aria-label', props.label ?? props.text);
  node.addEventListener('click', props.onClick);
  return node;
};

/** Disclosure. Role: opens and closes the details under the bar. */
export const disclosure = (props: { label: string; expanded: boolean; controls: string; onClick: () => void; fk: string }) => {
  const node = button({ text: props.label, icon: 'chevron', onClick: props.onClick, fk: props.fk });
  node.classList.add('disclosure');
  node.setAttribute('aria-expanded', String(props.expanded));
  node.setAttribute('aria-controls', props.controls);
  return node;
};

/** Status. Role: the state in words, with a coloured dot; `since` adds the elapsed time, kept by `main.ts`. */
export const status = (props: { text: string; tone: string; since: number | null }) => {
  const node = el('span', `status tone-${props.tone}`);
  node.title = props.text;
  node.append(el('span', 'dot'), el('span', 'status-text', props.text));
  if (props.since !== null) {
    const timer = el('span', 'timer');
    timer.dataset.since = String(props.since);
    node.append(timer);
  }
  return node;
};

/** Command. Role: a line to run by hand, with its copy button. */
export const commandLine = (props: { command: string; copyText: string; copyLabel: string; onCopy: () => void; fk: string }) => {
  const box = el('div', 'command');
  const code = el('code', undefined, props.command);
  code.tabIndex = 0;
  box.append(code, button({ text: props.copyText, label: props.copyLabel, onClick: props.onCopy, fk: props.fk }));
  return box;
};

/** Log. Role: raw lines from a tool, titled. */
export const log = (title: string, lines: string[], empty: string) => {
  const section = el('section', 'log');
  const body = el('pre', undefined, lines.join('\n') || empty);
  body.tabIndex = 0;
  body.setAttribute('role', 'group');
  body.setAttribute('aria-label', title);
  section.append(el('h2', undefined, title), body);
  return section;
};
