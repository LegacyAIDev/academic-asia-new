import { hkToday } from '@/lib/hk-day'

type EventWhen = {
  start_date?: string | null
  end_date?: string | null
  start_time?: string | null
  end_time?: string | null
}

const hhmm = (time: string) => time.slice(0, 5)

/**
 * Why an event's dates and times cannot be saved, or null when they can: the
 * end date may not be before the start date, and on a one-day event the end
 * time must be after the start time.
 */
export function eventWhenProblem(e: EventWhen): string | null {
  if (e.start_date && e.end_date && e.end_date < e.start_date) {
    return 'The end date is before the start date'
  }
  const oneDay = !e.end_date || !e.start_date || e.end_date === e.start_date
  if (oneDay && e.start_time && e.end_time && hhmm(e.end_time) <= hhmm(e.start_time)) {
    return 'The end time must be after the start time'
  }
  return null
}

/**
 * An "HH:mm" time on the event's day as a timestamp for the timestamptz
 * columns (representatives' availability, exam blocks). The wall-clock time
 * is stored as written, as UTC, and read back with timeOfDay; the scheduler
 * reads these the same way.
 */
export function toTimestamp(time: string | null, date: string | null): string | null {
  if (!time) return null
  const d = date || hkToday()
  return `${d}T${hhmm(time)}:00+00:00`
}

/** The "HH:mm" of a stored timestamp (or of a plain time), for a time input. */
export function timeOfDay(value: string | null | undefined): string {
  if (!value) return ''
  const time = value.includes('T') ? value.split('T')[1] : value.includes(' ') ? value.split(' ')[1] : value
  return hhmm(time)
}
