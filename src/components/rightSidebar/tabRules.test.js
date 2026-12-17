import { deriveTabs, shouldShowTabStrip, nextActiveTab, missingLayerTypes, hasAnyHit } from './tabRules';

describe('deriveTabs', () => {
  it('keeps the fixed order regardless of object key order', () => {
    // village rides along with mws: it is shown whenever one is selected.
    expect(deriveTabs({ waterbody: {}, mws: {}, farm: {} })).toEqual(['mws', 'village', 'farm', 'waterbody']);
  });
  it('ignores null hits', () => {
    expect(deriveTabs({ mws: null, farm: null })).toEqual([]);
  });
  it('places village between mws and farm', () => {
    expect(deriveTabs({ farm: {}, village: {}, mws: {} })).toEqual(['mws', 'village', 'farm']);
  });
  it('shows village whenever mws is selected, even with no village chosen yet', () => {
    expect(deriveTabs({ mws: {}, village: null, farm: null })).toEqual(['mws', 'village']);
  });
  it('hides village when no mws is selected, even if a village hit somehow exists', () => {
    expect(deriveTabs({ mws: null, village: {}, farm: null })).toEqual([]);
  });
});

describe('shouldShowTabStrip', () => {
  it('hides the strip at exactly one hit', () => {
    expect(shouldShowTabStrip(['mws'])).toBe(false);
    expect(shouldShowTabStrip(['mws', 'farm'])).toBe(true);
  });
});

describe('nextActiveTab', () => {
  it('keeps the previous tab when it is still present', () => {
    expect(nextActiveTab('farm', ['mws', 'farm'])).toBe('farm');
  });
  it('falls back to mws when the previous tab is gone', () => {
    expect(nextActiveTab('waterbody', ['mws', 'farm'])).toBe('mws');
  });
  it('falls back to the first tab when mws is absent', () => {
    expect(nextActiveTab('farm', ['farm', 'waterbody'])).toBe('farm');
  });
  it('returns null when there are no tabs', () => {
    expect(nextActiveTab('mws', [])).toBeNull();
  });
});

describe('missingLayerTypes', () => {
  it('lists only off layers that have no hit', () => {
    expect(missingLayerTypes(['mws'], { village: true, farm: false, waterbody: true })).toEqual(['farm']);
  });
});

describe('hasAnyHit', () => {
  it('is false on load, when clickId is 0 and every hit is null', () => {
    expect(hasAnyHit({ clickId: 0, mws: null, farm: null, waterbody: null, plan: null, steward: null })).toBe(false);
  });
  it('is true when any hit exists', () => {
    expect(hasAnyHit({ clickId: 3, mws: null, farm: { farmId: 'F1' } })).toBe(true);
  });
});
