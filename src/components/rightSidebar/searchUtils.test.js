import { buildSearchIndex, filterIndex, groupByLetter, highlightSegments, letterOf } from './searchUtils';

const villages = [
  { name: 'Ratanpur', id: '101' },
  { name: 'Bhurkunda', id: '102' },
  { name: 'Amdih', id: '103' },
  { name: 'Chandwa', id: '104' },
  { name: 'bahera', id: '105' },
  { name: 'Sugapahari', id: '901' },
];
const index = buildSearchIndex(villages, (v) => v.name, (v) => [v.id]);

describe('buildSearchIndex', () => {
  it('sorts A to Z case-insensitively', () => {
    expect(index.map((e) => e.label)).toEqual(['Amdih', 'bahera', 'Bhurkunda', 'Chandwa', 'Ratanpur', 'Sugapahari']);
  });
});

describe('filterIndex', () => {
  it('returns everything for an empty or whitespace query', () => {
    expect(filterIndex(index, '')).toHaveLength(6);
    expect(filterIndex(index, '   ')).toHaveLength(6);
  });
  it('matches case-insensitively as a substring', () => {
    expect(filterIndex(index, 'AND').map((e) => e.label)).toEqual(['Chandwa']);
  });
  it('matches typos via fuzzy search and indexes optional secondary IDs', () => {
    expect(filterIndex(index, 'Sugapahri').map((e) => e.label)).toEqual(['Sugapahari']);
    expect(filterIndex(index, '901').map((e) => e.label)).toEqual(['Sugapahari']);
  });
  it('returns an empty array when nothing matches', () => {
    expect(filterIndex(index, 'zzz')).toEqual([]);
  });
});

describe('groupByLetter', () => {
  it('groups consecutive entries under their first letter', () => {
    const groups = groupByLetter(index);
    expect(groups.map((g) => g.letter)).toEqual(['A', 'B', 'C', 'R', 'S']);
    expect(groups[1].entries.map((e) => e.label)).toEqual(['bahera', 'Bhurkunda']);
  });
  it('returns no groups for an empty index', () => {
    expect(groupByLetter([])).toEqual([]);
  });
});

describe('letterOf', () => {
  it('maps non-letters to #', () => {
    expect(letterOf('1 Village')).toBe('#');
    expect(letterOf('')).toBe('#');
  });
});

describe('highlightSegments', () => {
  it('splits around the match and keeps the original casing', () => {
    expect(highlightSegments('Bhurkunda', 'kun')).toEqual([
      { text: 'Bhur', match: false },
      { text: 'kun', match: true },
      { text: 'da', match: false },
    ]);
  });
  it('returns the whole label unmatched when the query is empty', () => {
    expect(highlightSegments('Amdih', '')).toEqual([{ text: 'Amdih', match: false }]);
  });
});
