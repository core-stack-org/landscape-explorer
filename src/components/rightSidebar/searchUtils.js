import { scoreFuzzyMatch } from '../../utils/fuzzySearch';

export const SEARCH_THRESHOLD = 4;
export const LETTER_HEADER_THRESHOLD = 30;

// Built once per items array, not per keystroke.
export function buildSearchIndex(items, getLabel, getSearchText = null) {
  return items
    .map((item) => {
      const label = String(getLabel(item) ?? '');
      const extraRaw = getSearchText ? getSearchText(item) : null;
      const extras = Array.isArray(extraRaw)
        ? extraRaw.filter((x) => x !== undefined && x !== null && x !== '').map(String)
        : extraRaw !== undefined && extraRaw !== null && extraRaw !== ''
        ? [String(extraRaw)]
        : [];
      const searchTexts = extras.length ? [label, ...extras] : [label];
      return {
        item,
        label,
        lower: label.toLowerCase(),
        searchTexts,
        lowerTexts: searchTexts.map((t) => t.toLowerCase()),
      };
    })
    .sort((a, b) => a.label.localeCompare(b.label));
}

export function filterIndex(index, query) {
  const q = String(query || '').trim();
  const qLower = q.toLowerCase();
  if (!qLower) return index;

  const directMatches = [];
  const fuzzyMatches = [];

  for (const entry of index) {
    const lowerTexts = entry.lowerTexts || [entry.lower];
    const hasSubstring = lowerTexts.some((txt) => txt.includes(qLower));
    if (hasSubstring) {
      directMatches.push(entry);
      continue;
    }

    const candidates = entry.searchTexts || [entry.label];
    const fuzzyScore = scoreFuzzyMatch(q, candidates);
    if (fuzzyScore >= 0.55) {
      fuzzyMatches.push({ entry, fuzzyScore });
    }
  }

  fuzzyMatches.sort(
    (a, b) => b.fuzzyScore - a.fuzzyScore || a.entry.label.localeCompare(b.entry.label)
  );

  return [...directMatches, ...fuzzyMatches.map((m) => m.entry)];
}

export function letterOf(label) {
  const first = label.trim().charAt(0).toUpperCase();
  return /[A-Z]/.test(first) ? first : '#';
}

export function groupByLetter(index) {
  const groups = [];
  index.forEach((entry) => {
    const letter = letterOf(entry.label);
    const last = groups[groups.length - 1];
    if (last && last.letter === letter) last.entries.push(entry);
    else groups.push({ letter, entries: [entry] });
  });
  return groups;
}

// Substring match is highlighted in place; returns segments for rendering.
export function highlightSegments(label, query) {
  const q = query.trim();
  if (!q) return [{ text: label, match: false }];
  const idx = label.toLowerCase().indexOf(q.toLowerCase());
  if (idx === -1) return [{ text: label, match: false }];
  return [
    { text: label.slice(0, idx), match: false },
    { text: label.slice(idx, idx + q.length), match: true },
    { text: label.slice(idx + q.length), match: false },
  ].filter((s) => s.text.length > 0);
}
