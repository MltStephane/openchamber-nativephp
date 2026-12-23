/** Minimal observable state: `set` merges a patch and notifies, `setQuietly` merges without notifying. */
export const createStore = <State extends object>(initial: State) => {
  let state = initial;
  const listeners = new Set<(state: State) => void>();
  const setQuietly = (patch: Partial<State>) => { state = { ...state, ...patch }; };
  return {
    get: () => state,
    setQuietly,
    set: (patch: Partial<State>) => {
      setQuietly(patch);
      for (const listener of listeners) listener(state);
    },
    subscribe: (listener: (state: State) => void) => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
};
