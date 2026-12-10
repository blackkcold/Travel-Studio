// A browser preference, not tracking. Stable across updates and separate from projects.
export const GUIDE_KEY = 'travel-studio.guide';
export type GuideDecision = 'skipped' | 'completed';
type PreferenceStore = Pick<Storage, 'getItem' | 'setItem'>;
export function guideDecision(store: PreferenceStore): GuideDecision | undefined {
  try {
    const value = store.getItem(GUIDE_KEY);
    return value === 'skipped' || value === 'completed' ? value : undefined;
  } catch { return undefined; }
}
export function recordGuideDecision(store: PreferenceStore, value: GuideDecision): void {
  try { store.setItem(GUIDE_KEY, value); } catch { /* App still dismisses the guide for this session. */ }
}
export function browserGuideStore(): PreferenceStore {
  // Accessing window.localStorage itself may throw in restricted browsing contexts.
  return {getItem: key => window.localStorage.getItem(key), setItem: (key,value) => window.localStorage.setItem(key,value)};
}
