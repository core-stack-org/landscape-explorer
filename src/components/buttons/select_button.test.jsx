import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import SelectButton from './select_button';

const OPTIONS = [
  { label: 'Odisha', value: '21', state_id: '21' },
  { label: 'Karsiyang', value: '2910', block_id: '2910' },
  { label: 'Jamui', value: '654', block_id: '654' },
];

describe('SelectButton fuzzy dropdown filtering', () => {
  it('matches aliases, Indic phonetic typos, and numeric admin IDs', () => {
    const handleItemSelect = jest.fn();
    render(
      <SelectButton
        stateData={OPTIONS}
        handleItemSelect={handleItemSelect}
        setState={jest.fn()}
        currVal={null}
      />
    );

    const input = screen.getByRole('combobox');
    fireEvent.change(input, { target: { value: 'Orissa' } });
    expect(screen.getByText('Odisha')).toBeTruthy();

    fireEvent.change(input, { target: { value: 'Kurseong' } });
    expect(screen.getByText('Karsiyang')).toBeTruthy();

    fireEvent.change(input, { target: { value: '2910' } });
    expect(screen.getByText('Karsiyang')).toBeTruthy();
  });
});
