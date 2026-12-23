import { connectHost } from '@openchamber/sdk';
import { applyHostReady } from '@openchamber/sdk/ui';

import { elapsed, setLocale, t } from '../shared/i18n.ts';
import { isStep, type Snapshot } from '../shared/state.ts';
import { announcement, renderPanel, targetOf, type Logs, type PanelActions, type PanelState } from './render.ts';
import { createStore } from './store.ts';

const BAR_HEIGHT = 44;
/** OpenChamber caps it at half the panel. */
const MAX_HEIGHT = 420;
const REFRESH_MS = 1000;
const LOGS_EVERY = 4;
const COPIED_MS = 2000;

const host = connectHost();
const root = document.querySelector<HTMLElement>('#root')!;
const live = document.querySelector<HTMLElement>('#live')!;
let directory: string | null = null;

const store = createStore<PanelState>({
  snapshot: null, isDown: false, chosen: null, isOpen: false, isConfirmingProject: false, logs: null, copied: null, downloadError: null,
});

const request = async (method: 'GET' | 'POST', path: string, body?: object): Promise<{ status: number; data: unknown }> => {
  const [pathname = '', query = ''] = path.split('?');
  const answer = await host.serviceRequest({
    method, path: pathname,
    ...(query ? { query: Object.fromEntries(new URLSearchParams(query)) } : {}),
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  return { status: answer.status, data: JSON.parse(answer.body || '{}') };
};

const focusOn = (key: string) => root.querySelector<HTMLElement>(`[data-fk="${key}"]`)?.focus();

const isError = (snapshot: Snapshot | null) => snapshot?.state.phase === 'error';

/** One read at a time, and a late answer never replaces a newer one. */
let reading: Promise<void> | null = null;
const read = async () => {
  const query = new URLSearchParams({ ...(directory ? { directory } : {}), ...(store.get().chosen ? { app: store.get().chosen! } : {}) });
  try {
    const { status, data } = await request('GET', `/state?${query}`);
    if (status !== 200) throw new Error(`HTTP ${status}`);
    const snapshot = data as Snapshot;
    // The details open on their own when an error appears, and stay as the user leaves them afterwards.
    const hasFailed = isError(snapshot) && !isError(store.get().snapshot);
    store.set({ snapshot, isDown: false, ...(hasFailed ? { isOpen: true } : {}) });
  } catch {
    store.set({ isDown: true });
  }
};
const refresh = () => { reading ??= read().finally(() => { reading = null; }); return reading; };

const readLogs = async () => {
  const { snapshot, isOpen } = store.get();
  if (!isOpen || !snapshot || snapshot.state.phase === 'stopped' || isError(snapshot)) return;
  try { store.set({ logs: (await request('GET', '/logs')).data as Logs }); } catch { /* the next read says whether the service is down */ }
};

const post = async (path: string, body: object = {}) => {
  try {
    const { status, data } = await request('POST', path, body);
    const { code } = data as { code?: string };
    if (code === 'needsProject') { store.set({ isOpen: true, isConfirmingProject: true }); focusOn('project-no'); }
    else if (code === 'prerequisites') store.set({ isOpen: true });
    else if (status !== 200) throw new Error(`HTTP ${status}`);
  } catch {
    await host.toast({ kind: 'error', message: t('action.failed') });
  }
  await reading;
  await refresh();
};

const start = (createProject = false) => post('/start', { directory, app: targetOf(store.get())?.path, createProject });

/** The clipboard API may be closed to a sandboxed frame. */
const copy = async (text: string) => {
  try { await navigator.clipboard.writeText(text); return; } catch { /* the old way below */ }
  const focused = document.activeElement;
  const field = document.createElement('textarea');
  field.value = text;
  document.body.append(field);
  field.select();
  document.execCommand('copy');
  field.remove();
  if (focused instanceof HTMLElement) focused.focus();
};

const actions: PanelActions = {
  act: (action) => {
    if (action === 'start' || action === 'showHere') void start();
    else if (action === 'stop') void post('/stop');
    else if (action === 'rebuild') void post('/rebuild');
    else void post('/recover', { recovery: action });
  },
  choose: (path) => { store.set({ chosen: path }); void refresh(); },
  toggle: () => { store.set({ isOpen: !store.get().isOpen, isConfirmingProject: false }); void readLogs(); },
  confirmProject: () => { store.set({ isConfirmingProject: false, isOpen: false }); void start(true); },
  cancelProject: () => { store.set({ isConfirmingProject: false, isOpen: false }); focusOn('start'); },
  download: () => {
    store.set({ downloadError: null });
    void request('POST', '/download-library', {}).then(({ status, data }) => {
      if (status !== 200) store.set({ downloadError: String((data as { message?: string }).message ?? status) });
      return refresh();
    }).catch(() => host.toast({ kind: 'error', message: t('action.failed') }));
  },
  copy: (command) => {
    void copy(command).then(() => {
      store.set({ copied: command });
      setTimeout(() => store.set({ copied: null }), COPIED_MS);
    });
  },
};

const tick = () => {
  for (const timer of root.querySelectorAll<HTMLElement>('[data-since]')) timer.textContent = elapsed(Date.now() - Number(timer.dataset.since));
};

let height = 0;
const fit = () => {
  const region = root.querySelector('.details');
  const wanted = Math.min(MAX_HEIGHT, BAR_HEIGHT + (region?.scrollHeight ?? 0));
  if (wanted === height) return;
  height = wanted;
  void host.setHeight(wanted).catch(() => undefined);
};

/** The bar is redrawn when it changes, not at every read: a selection or an open list is kept. */
let drawn = '';
const draw = (state: PanelState) => {
  const signature = JSON.stringify(state);
  if (signature === drawn) return;
  drawn = signature;
  renderPanel(root, state, actions);
  tick();
  fit();
  const said = announcement(state);
  if (live.textContent !== said) live.textContent = said;
};
store.subscribe(draw);

let mounted = false;
host.onReady((context) => {
  applyHostReady(context, document.documentElement);
  document.documentElement.lang = setLocale(context.locale);
  if (context.directory !== directory) {
    directory = context.directory;
    store.setQuietly({ chosen: null, isConfirmingProject: false });
  }
  drawn = '';
  draw(store.get());
  void refresh();
  if (mounted) return;
  mounted = true;
  let turns = 0;
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    tick();
    void refresh();
    turns += 1;
    const { snapshot } = store.get();
    if (snapshot && (turns % LOGS_EVERY === 0) && (isStep(snapshot.state) || snapshot.state.phase === 'ready')) void readLogs();
  }, REFRESH_MS);
});
