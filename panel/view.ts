import { isStep, type AppInfo, type Prerequisite, type Recovery, type SessionState, type Snapshot } from '../shared/state.ts';
import { clockTime, t } from '../shared/i18n.ts';

export type Tone = 'muted' | 'busy' | 'success' | 'warning' | 'error';
export type ActionId = 'start' | 'stop' | 'rebuild' | 'relaunch' | 'reload' | 'showHere';
export type BarAction = { id: ActionId; label: string; primary: boolean };
type Missing = Extract<Prerequisite, { ok: false }>;

export type BarView = {
  app: AppInfo | null;
  /** The app on the phone belongs to another project than the open one. */
  isElsewhere: boolean;
  status: { text: string; tone: Tone; since: number | null };
  actions: BarAction[];
  hint: string;
  missing: Missing[];
};

const RECOVERY_LABELS = { start: 'action.retry', rebuild: 'action.rebuild', relaunch: 'action.relaunch', reload: 'action.reload' } as const satisfies Record<Recovery, string>;

const describe = (state: SessionState, needsRebuild: boolean, missing: Missing[]): Pick<BarView, 'status' | 'hint'> => {
  if (isStep(state)) return { status: { text: t(`state.${state.phase}`), tone: 'busy', since: state.phase === 'reloading' ? null : state.since }, hint: t(`hint.${state.phase}`) };
  if (state.phase === 'error') return { status: { text: t(`error.${state.code}`), tone: 'error', since: null }, hint: t(`errorHint.${state.code}`) };
  if (state.phase === 'ready') {
    return needsRebuild
      ? { status: { text: t('state.needsRebuild'), tone: 'warning', since: null }, hint: t('hint.needsRebuild') }
      : { status: { text: t('state.ready', { time: clockTime(state.updatedAt) }), tone: 'success', since: null }, hint: t('hint.ready') };
  }
  if (missing.length) return { status: { text: t('state.missing', { count: missing.length }), tone: 'warning', since: null }, hint: t('errorHint.prerequisites') };
  return { status: { text: t(state.reason === 'idle' ? 'state.stoppedIdle' : 'state.stopped'), tone: 'muted', since: null }, hint: t(state.reason === 'idle' ? 'hint.stoppedIdle' : 'need.allGood') };
};

const actionsOf = (state: SessionState, needsRebuild: boolean): BarAction[] => {
  const stop: BarAction = { id: 'stop', label: t('action.stop'), primary: false };
  if (state.phase === 'stopped') return [{ id: 'start', label: t('action.start'), primary: true }];
  if (state.phase === 'error') return [{ id: state.recovery, label: t(RECOVERY_LABELS[state.recovery]), primary: true }, stop];
  if (state.phase === 'ready') return [{ id: 'rebuild', label: t('action.rebuild'), primary: needsRebuild }, stop];
  return [stop];
};

/** What the bar says and offers for one snapshot. `target` is the app of the open project. */
export const viewOf = ({ state, active, needsRebuild, prerequisites }: Snapshot, target: AppInfo | null): BarView => {
  const missing = prerequisites.filter((entry): entry is Missing => !entry.ok);
  const isElsewhere = active !== null && target !== null && active.path !== target.path;
  const app = active ?? target;
  if (!app) return { app, isElsewhere, status: { text: t('app.none'), tone: 'muted', since: null }, actions: [], hint: t('app.noneHint'), missing: [] };
  const actions = actionsOf(state, needsRebuild);
  return {
    app,
    isElsewhere,
    ...describe(state, needsRebuild, missing),
    ...(isElsewhere ? { hint: t('hint.elsewhere', { shown: app.name, name: target.name }) } : {}),
    // Rebuilding the other project's app from here would surprise: the choice is to replace it or stop it.
    actions: isElsewhere ? [{ id: 'showHere', label: t('app.showHere', { name: target.name }), primary: true }, ...actions.filter(({ id }) => id === 'stop')] : actions,
    missing,
  };
};
