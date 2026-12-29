import { uiScaleFor, applyUiScale, FULL_WIDTH, MIN_WIDTH, MIN_SCALE, MIN_PANEL_SCALE } from './uiScale';

it('leaves the chrome alone when there is width to spare', () => {
  expect(uiScaleFor(1920)).toBe(1);
  expect(uiScaleFor(FULL_WIDTH)).toBe(1);
});

it('floors the scale once the viewport is genuinely narrow', () => {
  expect(uiScaleFor(MIN_WIDTH)).toBe(MIN_SCALE);
  expect(uiScaleFor(800)).toBe(MIN_SCALE);
});

it('scales the common mid widths that used to fall outside the ramp', () => {
  // 1920 at 125%, a 1440 laptop and 720p: none of these are wide enough for
  // the chrome to cost nothing, and 1536 previously scored a flat 1.
  expect(uiScaleFor(1536)).toBeLessThan(1);
  expect(uiScaleFor(1440)).toBeLessThan(1);
  expect(uiScaleFor(1280)).toBeLessThan(1);
});

it('leaves the map nearly half the window at every width it scales', () => {
  // Each sidebar is 360 CSS px before scaling, plus 64 of gaps and padding
  // that never scale.
  [1920, 1536, 1440, 1280, 1097, 1024].forEach((width) => {
    const mapWidth = width - 64 - 360 * uiScaleFor(width) - 360 * uiScaleFor(width, MIN_PANEL_SCALE);
    expect(mapWidth / width).toBeGreaterThan(0.46);
  });
});

it('shrinks the right panel less than the rest', () => {
  [1536, 1280, 1097].forEach((width) => {
    expect(uiScaleFor(width, MIN_PANEL_SCALE)).toBeGreaterThan(uiScaleFor(width));
  });
  expect(uiScaleFor(800, MIN_PANEL_SCALE)).toBe(MIN_PANEL_SCALE);
});

it('scales in between, so 150% and 175% display scaling land apart', () => {
  // A 1920px screen reports these CSS widths at 150% and 175% scaling.
  const at150 = uiScaleFor(1280);
  const at175 = uiScaleFor(1097);
  expect(at150).toBeGreaterThan(at175);
  expect(at150).toBeLessThan(1);
  expect(at175).toBeGreaterThanOrEqual(MIN_SCALE);
});

it('is monotonic and never leaves the bounds', () => {
  let previous = 0;
  for (let width = 600; width <= 2200; width += 37) {
    const scale = uiScaleFor(width);
    expect(scale).toBeGreaterThanOrEqual(MIN_SCALE);
    expect(scale).toBeLessThanOrEqual(1);
    expect(scale).toBeGreaterThanOrEqual(previous);
    previous = scale;
  }
});

it('ignores a width it cannot measure rather than shrinking everything', () => {
  expect(uiScaleFor(0)).toBe(1);
  expect(uiScaleFor(NaN)).toBe(1);
  expect(uiScaleFor(undefined)).toBe(1);
});

function applied(size) {
  const setProperty = jest.fn();
  applyUiScale({ ...size, document: { documentElement: { style: { setProperty } } } });
  return Object.fromEntries(setProperty.mock.calls);
}

it('writes both scales onto the document root', () => {
  expect(applied({ innerWidth: 1280 })).toEqual({
    '--ui-scale': String(uiScaleFor(1280)),
    '--ui-panel-scale': String(uiScaleFor(1280, MIN_PANEL_SCALE)),
  });
});

it('does not shrink the chrome when the user zooms in', () => {
  // The same window at 100% and at 150% browser zoom.
  expect(applied({ outerWidth: 1920, innerWidth: 1280 })).toEqual(applied({ outerWidth: 1920, innerWidth: 1920 }));
});
