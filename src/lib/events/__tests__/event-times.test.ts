import { describe, it, expect } from 'vitest'
import { eventWhenProblem, timeOfDay, toTimestamp } from '../event-times'

describe('eventWhenProblem', () => {
  it('accepts a one-day event with the end after the start', () => {
    expect(eventWhenProblem({ start_date: '2026-12-10', end_date: '2026-12-10', start_time: '10:00', end_time: '11:30' })).toBeNull()
  })

  it('accepts missing dates and times', () => {
    expect(eventWhenProblem({})).toBeNull()
    expect(eventWhenProblem({ start_time: '10:00', end_time: null })).toBeNull()
  })

  it('refuses an end date before the start date', () => {
    expect(eventWhenProblem({ start_date: '2026-12-12', end_date: '2026-12-11' })).toBe('The end date is before the start date')
  })

  it('refuses an end time at or before the start time on the same day', () => {
    expect(eventWhenProblem({ start_date: '2026-12-12', end_date: '2026-12-12', start_time: '14:00', end_time: '13:00' })).toBe('The end time must be after the start time')
    expect(eventWhenProblem({ start_date: '2026-12-12', start_time: '14:00:00', end_time: '14:00' })).toBe('The end time must be after the start time')
  })

  it('allows an earlier end time when the event ends on a later day', () => {
    expect(eventWhenProblem({ start_date: '2026-12-12', end_date: '2026-12-13', start_time: '18:00', end_time: '09:00' })).toBeNull()
  })
})

describe('toTimestamp and timeOfDay', () => {
  it('stores the wall-clock time on the event day and reads it back', () => {
    const stamp = toTimestamp('09:30', '2026-12-10')
    expect(stamp).toBe('2026-12-10T09:30:00+00:00')
    expect(timeOfDay(stamp)).toBe('09:30')
    expect(timeOfDay('2026-12-10 09:30:00+00')).toBe('09:30')
  })

  it('leaves an empty time empty', () => {
    expect(toTimestamp(null, '2026-12-10')).toBeNull()
    expect(timeOfDay(null)).toBe('')
  })

  it('uses today in Hong Kong when the event has no date', () => {
    expect(toTimestamp('09:00', null)).toMatch(/^\d{4}-\d{2}-\d{2}T09:00:00\+00:00$/)
  })
})
