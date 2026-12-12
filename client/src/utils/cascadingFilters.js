/**
 * Computes cascading Book -> Unit -> Chapter -> Topic filter options
 * from server-provided (book, unit, chapter, unit_topic, count) combinations.
 * Any level with zero options under the current parent selection returns []
 * so the UI hides that dropdown cleanly.
 */
export function computeCascadingOptions(combinations, meta, { book = 'ALL', unit = 'ALL', chapter = 'ALL' } = {}) {
  const combos = Array.isArray(combinations) ? combinations : [];
  if (combos.length === 0) {
    return {
      books: (meta?.books || []).filter((x) => x.count > 0),
      units: (meta?.units || []).filter((x) => x.count > 0),
      chapters: (meta?.chapters || []).filter((x) => x.count > 0),
      topics: (meta?.topics || []).filter((x) => x.count > 0),
    };
  }

  const aggregate = (rows, key) => {
    const map = new Map();
    for (const r of rows) {
      const val = String(r[key] || '').trim();
      if (!val) continue;
      map.set(val, (map.get(val) || 0) + Number(r.count || 0));
    }
    return [...map.entries()]
      .filter(([, c]) => c > 0)
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  };

  const byBook = book === 'ALL' ? combos : combos.filter((r) => r.book === book);
  const byUnit = unit === 'ALL' ? byBook : byBook.filter((r) => r.unit === unit);
  const byChapter = chapter === 'ALL' ? byUnit : byUnit.filter((r) => r.chapter === chapter);

  return {
    books: aggregate(combos, 'book'),
    units: aggregate(byBook, 'unit'),
    chapters: aggregate(byUnit, 'chapter'),
    topics: aggregate(byChapter, 'unit_topic'),
  };
}
