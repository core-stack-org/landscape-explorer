import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import TableView from './tableView';

const HEADERS = [
  { key: 'village', label: 'Village', search: true },
  { key: 'block', label: 'Block', search: true },
];

const ROWS = [
  { id: 1, village: 'Sugapahari', block: 'Karsiyang' },
  { id: 2, village: 'Goasol', block: 'Jamui' },
  { id: 3, village: 'Phase 1', block: 'Jamui' },
];

describe('TableView fuzzy filtering', () => {
  it('filters column search and global search with Indic/typo tolerance and ordinal guard', () => {
    render(<TableView headers={HEADERS} rows={ROWS} onRowClick={() => {}} />);

    const colSearch = screen.getByPlaceholderText('Search Village');
    fireEvent.change(colSearch, { target: { value: 'Sugapahri' } });
    expect(screen.getByText('Sugapahari')).toBeTruthy();
    expect(screen.queryByText('Goasol')).toBeNull();

    // Ordinal guard prevents "Phase 2" from fuzzy-matching "Phase 1"
    fireEvent.change(colSearch, { target: { value: 'Phase 2' } });
    expect(screen.queryByText('Phase 1')).toBeNull();

    fireEvent.change(colSearch, { target: { value: '' } });
    const globalSearch = screen.getByPlaceholderText(/Filter table rows/i);
    fireEvent.change(globalSearch, { target: { value: 'Kurseong' } });
    expect(screen.getByText('Sugapahari')).toBeTruthy();
    expect(screen.queryByText('Goasol')).toBeNull();
  });
});
