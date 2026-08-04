export function normalizeReadingWord(value: string) {
  return value.toLowerCase().replace("’", "'").replace(/[^a-z'-]/g, "");
}

export function isHighlightedReadingWord(surface: string, highlightedWords: Set<string>) {
  return highlightedWords.has(normalizeReadingWord(surface));
}
