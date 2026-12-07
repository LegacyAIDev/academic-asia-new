/**
 * What saving the edit drawer must do to an event's rows (representatives,
 * exam blocks): add the new rows, update the kept ones, delete the ones taken
 * out of the form. Rows loaded from the database carry their id.
 */
export function diffRows<T extends { id?: string }>(existingIds: string[], rows: T[]) {
  const kept = new Set(rows.map(r => r.id).filter((id): id is string => Boolean(id)))
  return {
    toInsert: rows.filter(r => !r.id),
    toUpdate: rows.filter((r): r is T & { id: string } => Boolean(r.id) && existingIds.includes(r.id!)),
    toDelete: existingIds.filter(id => !kept.has(id)),
  }
}

/** Schools to add to and take off an event, given those it has and those now chosen. */
export function diffSchools(existing: string[], selected: string[]) {
  const had = new Set(existing)
  const want = new Set(selected)
  return {
    toAdd: [...want].filter(id => !had.has(id)),
    toRemove: [...had].filter(id => !want.has(id)),
  }
}
