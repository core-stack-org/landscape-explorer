import { atom } from 'recoil';

// One atom for everything a click produced. Each key is null when no hit of
// that type sits under the click.
export const mapHitsAtom = atom({
  key: 'rightSidebar/mapHits',
  default: {
    clickId: 0,
    mws: null,
    village: null,
    farm: null,
    waterbody: null,
    plan: null,
    steward: null,
  },
});

export const activeTabAtom = atom({
  key: 'rightSidebar/activeTab',
  default: null,
});

// Ask CoRE Stack analyse runs, keyed by micro-watershed id. In memory for the
// session only: a run survives switching tabs or micro-watersheds, not a reload
// (the server's sessions do not survive a restart either, API.md §1).
export const analyzeSessionsAtom = atom({
  key: 'rightSidebar/analyzeSessions',
  default: {},
});

// Which pill each tab shows, as `{ [tab]: { id, view } }`, and whether the chat
// is open beside the sidebar. Both carry the entity they belong to so a
// different one starts on Overview with the chat closed, without an effect to
// reset them.
export const panelViewAtom = atom({
  key: 'rightSidebar/panelView',
  default: {},
});

export const askChatAtom = atom({
  key: 'rightSidebar/askChat',
  // `key` is the entity's sessionKey, e.g. "village:404344".
  default: { key: null, open: false },
});

export const farmTimeseriesAtom = atom({
  key: 'rightSidebar/farmTimeseries',
  default: { clickId: 0, annual: null, monthly: null, loading: false, error: null },
});
