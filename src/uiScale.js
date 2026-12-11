// The app chrome -- the navbar and both sidebars -- is a fixed number of CSS
// pixels wide. OS display scaling at 150% or 175% does not change those
// numbers; it shrinks the CSS viewport instead. A 1920px screen reports 1280
// CSS px at 150% and 1097 at 175%, so 320 + 360 of sidebar plus gaps leaves the
// map a sliver.
//
// So scale the chrome down in proportion to how little width there is. Measuring
// the viewport in CSS pixels covers display scaling, browser zoom and small
// laptops in one number, unlike devicePixelRatio, which also reads 2 on a
// retina screen at 100% where nothing needs scaling.
export const FULL_WIDTH = 1500;
export const MIN_WIDTH = 1000;
export const MIN_SCALE = 0.75;

// 1 at FULL_WIDTH and wider, MIN_SCALE at MIN_WIDTH and narrower, linear
// between. Rounded to whole percents so a drag-resize does not reflow on every
// pixel.
export function uiScaleFor(width) {
  if (!Number.isFinite(width) || width <= 0) return 1;
  if (width >= FULL_WIDTH) return 1;
  if (width <= MIN_WIDTH) return MIN_SCALE;
  const progress = (width - MIN_WIDTH) / (FULL_WIDTH - MIN_WIDTH);
  return Math.round((MIN_SCALE + progress * (1 - MIN_SCALE)) * 100) / 100;
}

export function applyUiScale(win = window) {
  const scale = uiScaleFor(win.innerWidth);
  win.document.documentElement.style.setProperty('--ui-scale', String(scale));
  return scale;
}

// Call once at startup. Returns a teardown for tests.
export default function installUiScale(win = window) {
  applyUiScale(win);
  const onResize = () => applyUiScale(win);
  win.addEventListener('resize', onResize);
  return () => win.removeEventListener('resize', onResize);
}
