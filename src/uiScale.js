// The app chrome -- the navbar and both sidebars -- is a fixed number of CSS
// pixels wide. OS display scaling at 150% or 175% does not change those
// numbers; it makes the window fewer CSS pixels wide instead. A 1920px screen
// reports 1280 at 150% and 1097 at 175%, so two 360px sidebars plus gaps leave
// the map a sliver. So the chrome is scaled down when there is little width.
//
// The right panel is nearly all text and has to stay readable, so it has its
// own, gentler floor. Together the two keep the map at about half the window.
export const FULL_WIDTH = 1750;
export const MIN_WIDTH = 1025;
export const MIN_SCALE = 0.55;
export const MIN_PANEL_SCALE = 0.8;

// 1 at FULL_WIDTH and wider, `floor` at MIN_WIDTH and narrower, linear between.
// Rounded to whole percents so a drag-resize does not reflow on every pixel.
export function uiScaleFor(width, floor = MIN_SCALE) {
  if (!Number.isFinite(width) || width <= 0) return 1;
  if (width >= FULL_WIDTH) return 1;
  if (width <= MIN_WIDTH) return floor;
  const progress = (width - MIN_WIDTH) / (FULL_WIDTH - MIN_WIDTH);
  return Math.round((floor + progress * (1 - floor)) * 100) / 100;
}

// The window's width, not the page's. Browser zoom shrinks innerWidth, so
// scaling by that undid the zoom: the more someone zoomed in to read a panel,
// the smaller it was drawn. In Chrome, Edge and Safari outerWidth follows
// display scaling and window size but not zoom. Firefox zooms it too, so there
// zooming is only partly effective.
function windowWidth(win) {
  return win.outerWidth > 0 ? win.outerWidth : win.innerWidth;
}

export function applyUiScale(win = window) {
  const width = windowWidth(win);
  const { style } = win.document.documentElement;
  style.setProperty('--ui-scale', String(uiScaleFor(width)));
  style.setProperty('--ui-panel-scale', String(uiScaleFor(width, MIN_PANEL_SCALE)));
}

// Call once at startup. Returns a teardown for tests.
export default function installUiScale(win = window) {
  applyUiScale(win);
  const onResize = () => applyUiScale(win);
  win.addEventListener('resize', onResize);
  return () => win.removeEventListener('resize', onResize);
}
