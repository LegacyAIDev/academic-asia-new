/**
 * Splits what someone typed in a search box into words that are safe to put
 * in a PostgREST or() filter. Anything but letters, digits and the characters
 * of an email address separates words, so a comma or bracket can neither break
 * the filter's grammar nor match literally ("Brighton, East" finds Brighton).
 */
export function searchWords(text: string | null | undefined, max = 6): string[] {
  return (text ?? '')
    .replace(/[^\p{L}\p{N}@._+]+/gu, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, max)
    .map(word => word.slice(0, 60))
}

/** The or() filter for one word: it may appear anywhere in any of the columns. */
export function anyColumnContains(word: string, columns: string[]): string {
  return columns.map(column => `${column}.ilike.%${word}%`).join(',')
}
