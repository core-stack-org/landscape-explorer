import { uiScaleFor, applyUiScale, FULL_WIDTH, MIN_WIDTH, MIN_SCALE } from './uiScale';

it('leaves the chrome alone when there is width to spare', () => {
  expect(uiScaleFor(1920)).toBe(1);
  expect(uiScaleFor(FULL_WIDTH)).toBe(1);
});

it('floors the scale once the viewport is genuinely narrow', () => {
  expect(uiScaleFor(MIN_WIDTH)).toBe(MIN_SCALE);
  expect(uiScaleFor(800)).toBe(MIN_SCALE);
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

it('writes the scale onto the document root', () => {
  const root = { style: { setProperty: jest.fn() } };
  const win = { innerWidth: 1280, document: { documentElement: root } };

  expect(applyUiScale(win)).toBe(uiScaleFor(1280));
  expect(root.style.setProperty).toHaveBeenCalledWith('--ui-scale', String(uiScaleFor(1280)));
});
