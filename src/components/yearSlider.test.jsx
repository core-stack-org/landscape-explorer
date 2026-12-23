import { fireEvent, render, screen } from '@testing-library/react';
import { RecoilRoot, useRecoilValue } from 'recoil';
import YearSlider from './yearSlider';
import { yearAtom } from '../store/locationStore.jsx';

function Year() {
  return <output>{useRecoilValue(yearAtom)}</output>;
}

const renderSlider = (currentLayer) => render(
  <RecoilRoot><YearSlider currentLayer={currentLayer} /><Year /></RecoilRoot>,
);

it('starts on 2025-26 for the KYL land use layers', () => {
  renderSlider([{ name: 'lulc_crop_percent' }]);
  expect(screen.getByRole('slider').value).toBe('8');
  expect(screen.getByText('2025-26')).toBeTruthy();
  fireEvent.change(screen.getByRole('slider'), { target: { value: '7' } });
  expect(screen.getByRole('status').textContent).toBe('24_25');
});

it('jumps to a year when its label is clicked', () => {
  renderSlider([{ name: 'avg_double_cropped' }]);
  fireEvent.click(screen.getByText('17-18'));
  expect(screen.getByRole('status').textContent).toBe('17_18');
});

it('stays hidden without a land use layer', () => {
  renderSlider([{ name: 'terrain' }]);
  expect(screen.queryByRole('slider')).toBeNull();
});
