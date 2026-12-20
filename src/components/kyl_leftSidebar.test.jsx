import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import KYLLeftSidebar from './kyl_leftSidebar';

jest.mock('../actions/askCoreStack', () => ({
  checkHealth: jest.fn(() => Promise.resolve({ status: 'ok' })),
  createBlockPatternsSession: jest.fn(() => Promise.resolve({ status: 'ready', block_patterns: {} })),
  getPatterns: jest.fn(() => Promise.resolve({})),
  getSession: jest.fn(() => Promise.resolve({ status: 'ready', block_patterns: {} })),
}));

jest.mock('../components/utils/filtersIndex.js', () => {
  const filters = [
    {
      name: 'cropping_intensity',
      label: 'Cropping Intensity',
      category: 'agriculture',
      namespace: 'MWS',
      description: 'Seasonal cropping intensity across kharif and rabi',
      values: [],
    },
    {
      name: 'village_literacy',
      label: 'Literacy Level',
      category: 'demographics',
      namespace: 'Village',
      description: 'Village literacy percentage',
      values: [],
    },
  ];
  return {
    CATEGORIES_BY_SECTION: [
      ['Micro watershed', ['agriculture']],
      ['Village', ['demographics']],
    ],
    FILTER_BY_NAME: new Map(filters.map((f) => [f.name, f])),
    getFiltersByCategory: (cat) => filters.filter((f) => f.category === cat),
  };
});

describe('KYLLeftSidebar fuzzy search', () => {
  it('filters indicator filters with typo tolerance and auto-expands matching categories', () => {
    render(
      <KYLLeftSidebar
        indicatorType={null}
        setIndicatorType={jest.fn()}
        filterSelections={{
          selectedMWSValues: {},
          selectedVillageValues: {},
          selectedWaterbodyValues: {},
        }}
        handleFilterSelection={jest.fn()}
        toggleStates={{}}
        handleLayerSelection={jest.fn()}
        filtersEnabled={true}
        getFormattedSelectedFilters={() => []}
        getAllPatternTypes={() => []}
        handlePatternRemoval={jest.fn()}
        getSubcategoriesForCategory={() => []}
        getPathwaysForSubcategory={() => []}
        patternSelections={{ selectedMWSPatterns: {}, selectedVillagePatterns: {} }}
        handlePatternSelection={jest.fn()}
        isPatternSelected={() => false}
        selectedLocation={{ state: 'Bihar', district: 'Jamui', block: 'Jamui' }}
      />
    );

    const searchInput = screen.getByPlaceholderText(/Search indicators/i);
    fireEvent.change(searchInput, { target: { value: 'croping intensity' } });

    expect(screen.getByText('Cropping Intensity')).toBeTruthy();

    fireEvent.change(searchInput, { target: { value: 'nonexistentxyz' } });
    expect(screen.getByText(/No Micro-watershed indicators match/i)).toBeTruthy();
  });
});
