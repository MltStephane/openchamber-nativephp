import { t } from '../shared/i18n.ts';
import type { AppInfo, Snapshot } from '../shared/state.ts';
import { button, commandLine, disclosure, el, log, status, type IconName } from './ui.ts';
import { viewOf, type ActionId, type BarView } from './view.ts';

export type Logs = { laravel: string[]; crashes: string[]; build: string[] };
export type PanelState = {
  snapshot: Snapshot | null;
  /** The service did not answer the last read. */
  isDown: boolean;
  /** App chosen in the list when the project has several. */
  chosen: string | null;
  isOpen: boolean;
  /** Start was asked for an app without an Android project. */
  isConfirmingProject: boolean;
  logs: Logs | null;
  copied: string | null;
  downloadError: string | null;
};

export type PanelActions = {
  act: (action: ActionId) => void;
  choose: (path: string) => void;
  toggle: () => void;
  confirmProject: () => void;
  cancelProject: () => void;
  download: () => void;
  copy: (command: string) => void;
};

const ICONS: Record<ActionId, IconName> = { start: 'start', stop: 'stop', rebuild: 'rebuild', relaunch: 'rebuild', reload: 'rebuild', showHere: 'swap' };
const DETAILS_ID = 'details';

/** The app of the open project the bar acts on. */
export const targetOf = ({ snapshot, chosen }: PanelState): AppInfo | null =>
  snapshot?.candidates.find(({ path }) => path === chosen)
  ?? snapshot?.candidates.find(({ path }) => path === snapshot.active?.path)
  ?? snapshot?.candidates[0] ?? null;

const appName = (view: BarView, state: PanelState, actions: PanelActions): HTMLElement[] => {
  const { app } = view;
  if (!app) return [];
  const candidates = state.snapshot?.candidates ?? [];
  const parts: HTMLElement[] = [];
  if (candidates.length > 1 && !view.isElsewhere) {
    const select = el('select', 'app-select');
    select.dataset.fk = 'app';
    select.setAttribute('aria-label', t('app.choose'));
    for (const candidate of candidates) {
      const option = el('option', undefined, candidate.name);
      option.value = candidate.path;
      option.selected = candidate.path === app.path;
      select.append(option);
    }
    select.addEventListener('change', () => actions.choose(select.value));
    parts.push(select);
  } else {
    const name = el('strong', 'app-name', app.name);
    name.title = app.path;
    parts.push(name);
  }
  if (view.isElsewhere) parts.push(el('span', 'badge', t('app.elsewhere')));
  if (app.branch) {
    const branch = el('span', 'branch', app.branch);
    branch.title = app.branch;
    parts.push(branch);
  }
  return parts;
};

const missingList = (view: BarView, state: PanelState, actions: PanelActions) => {
  const section = el('section', 'needs');
  section.append(el('h2', undefined, t('need.title')));
  const list = el('ul');
  for (const need of view.missing) {
    const item = el('li');
    item.append(el('p', undefined, t(`need.${need.id}`, need.params)));
    if (need.fix.kind === 'command') {
      const { command } = need.fix;
      item.append(commandLine({
        command,
        copyText: t(state.copied === command ? 'copied' : 'copy'),
        copyLabel: t('copyLabel', { command }),
        onCopy: () => actions.copy(command),
        fk: `copy-${need.id}`,
      }));
    } else {
      const downloading = state.snapshot?.downloading ?? false;
      item.append(button({ text: t(downloading ? 'need.downloading' : 'need.download'), disabled: downloading, onClick: actions.download, fk: 'download' }));
      if (state.downloadError !== null) item.append(el('p', 'failure', t('need.downloadFailed', { message: state.downloadError })));
    }
    list.append(item);
  }
  section.append(list);
  return section;
};

const projectQuestion = (actions: PanelActions) => {
  const box = el('section', 'question');
  box.append(el('h2', undefined, t('project.title')), el('p', undefined, t('project.body')));
  const choices = el('div', 'choices');
  choices.append(
    button({ text: t('project.confirm'), primary: true, onClick: actions.confirmProject, fk: 'project-yes' }),
    button({ text: t('project.cancel'), onClick: actions.cancelProject, fk: 'project-no' }),
  );
  box.append(choices);
  box.addEventListener('keydown', (event) => { if (event.key === 'Escape') actions.cancelProject(); });
  return box;
};

const details = (view: BarView, state: PanelState, actions: PanelActions) => {
  const region = el('div', 'details');
  region.id = DETAILS_ID;
  if (state.isConfirmingProject) { region.append(projectQuestion(actions)); return region; }
  region.append(el('p', 'hint', view.hint));
  if (view.missing.length) region.append(missingList(view, state, actions));
  const session = state.snapshot?.state;
  if (session?.phase === 'error') {
    // The bar may be too narrow for the whole sentence.
    region.prepend(el('h2', 'full-status', view.status.text));
    if (session.message) region.append(el('p', 'failure', session.message));
    if (session.lines.length) region.append(log(t('log.lines'), session.lines, ''));
  }
  const { logs } = state;
  if (session?.phase === 'building' || session?.phase === 'installingProject') region.append(log(t('log.build'), logs?.build ?? [], t('log.empty')));
  else if (session?.phase === 'ready' || session?.phase === 'reloading') {
    region.append(log(t('log.app'), logs?.laravel ?? [], t('log.empty')));
    if (logs?.crashes.length) region.append(log(t('log.crashes'), logs.crashes, ''));
  }
  return region;
};

const connecting = (state: PanelState) => {
  const bar = el('div', 'bar');
  bar.append(status(state.isDown ? { text: t('service.down'), tone: 'error', since: null } : { text: t('loading'), tone: 'muted', since: null }));
  return bar;
};

/** Text for assistive technologies: the state without the running clock. */
export const announcement = (state: PanelState): string => {
  if (state.isDown) return t('service.down');
  if (!state.snapshot) return '';
  const { app, status: { text } } = viewOf(state.snapshot, targetOf(state));
  return app ? `${app.name}, ${text}` : text;
};

/** Redraws the bar and its details, then puts the focus and the scroll back. */
export const renderPanel = (root: HTMLElement, state: PanelState, actions: PanelActions) => {
  const focused = document.activeElement instanceof HTMLElement ? document.activeElement.dataset.fk : undefined;
  const scroll = root.querySelector('.details')?.scrollTop ?? 0;
  if (state.isDown || !state.snapshot) { root.replaceChildren(connecting(state)); return; }

  const view = viewOf(state.snapshot, targetOf(state));
  const bar = el('div', 'bar');
  const controls = el('div', 'controls');
  for (const { id, label, primary } of view.actions) controls.append(button({ text: label, primary, icon: ICONS[id], onClick: () => actions.act(id), fk: id }));
  controls.append(disclosure({ label: t('details'), expanded: state.isOpen, controls: DETAILS_ID, onClick: actions.toggle, fk: 'details' }));
  const identity = el('div', 'identity');
  identity.append(...appName(view, state, actions));
  bar.append(identity, status(view.status), controls);
  root.replaceChildren(bar, ...(state.isOpen ? [details(view, state, actions)] : []));

  const region = root.querySelector('.details');
  if (region) region.scrollTop = scroll;
  if (focused) root.querySelector<HTMLElement>(`[data-fk="${CSS.escape(focused)}"]`)?.focus({ preventScroll: true });
};
