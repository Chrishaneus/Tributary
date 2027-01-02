/** Whether texts together contain every word of a search, in any order. An empty search matches everything. */
export function matches(
  query: string,
  ...texts: (string | undefined)[]
): boolean {
  const text = texts.join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .every((word) => text.includes(word));
}

/**
 * What a search shows of one section of the settings: all of it when its title matches, otherwise the entries that do,
 * and all of it again when only its keywords match. `found` is whether the section is shown at all.
 */
export function searchSection<Entry>({
  query,
  title,
  keywords,
  entries,
  textOf,
}: {
  query: string;
  title: string;
  /** What else people may call it, or look for in it. */
  keywords: string;
  entries: Entry[];
  textOf: (entry: Entry) => string;
}): {
  found: boolean;
  entries: Entry[];
} {
  if (matches(query, title)) {
    return { found: true, entries };
  }

  const matching = entries.filter((entry) => matches(query, textOf(entry)));
  if (matching.length) {
    return { found: true, entries: matching };
  }

  return matches(query, title, keywords) ? { found: true, entries } : { found: false, entries: [] };
}
