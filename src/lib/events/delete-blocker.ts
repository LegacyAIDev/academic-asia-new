const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
const them = (n: number) => (n === 1 ? 'it' : 'them')

/**
 * Why an event cannot be deleted, or null when it can: students' records
 * that point at it are theirs, so they must be removed or changed first.
 */
export function deleteEventBlocker(c: { eventApplications: number; schoolApplications: number; leadSources: number }): string | null {
  if (c.eventApplications) return `This event has ${plural(c.eventApplications, 'student application')}; remove ${them(c.eventApplications)} first.`
  if (c.schoolApplications) return `This event is named on ${plural(c.schoolApplications, 'school application')}; change ${them(c.schoolApplications)} first.`
  if (c.leadSources) return `${plural(c.leadSources, 'student')} found us through this event (lead source); change that first.`
  return null
}
