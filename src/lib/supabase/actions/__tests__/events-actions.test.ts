import { describe, it, expect, vi, beforeEach } from 'vitest'
import { makeSupabaseStub, used, callsOf, type Recorded } from '../../queries/__tests__/supabase-stub'

const state = vi.hoisted(() => ({ client: null as unknown, respond: null as unknown }))

vi.mock('next/headers', () => ({ cookies: vi.fn(async () => ({})) }))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn(), updateTag: vi.fn() }))
vi.mock('@/lib/supabase/queries/cached-lists', () => ({ LIST_TAGS: { events: 'lists:events' } }))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn(() => state.client) }))
vi.mock('@/lib/supabase/admin', () => ({ createAdminClient: vi.fn(() => state.client) }))
vi.mock('@/lib/permissions/guard', () => ({ assertAccess: vi.fn(async () => null) }))

import { createEvent, updateEvent, deleteEvent, removeEventSchools } from '../events'
import { createStudentEventApplication } from '../student-event-applications'
import { removeRepresentative } from '../event-representatives'

type Result = { data: unknown; error: unknown; count?: number | null }
let queries: Recorded[]
const stub = (respond: (rec: Recorded) => Result) => {
  const s = makeSupabaseStub(respond)
  state.client = s.supabase
  queries = s.queries
}
beforeEach(() => stub(() => ({ data: { id: 'e1' }, error: null, count: 0 })))

describe('event dates and times', () => {
  it('createEvent refuses an end date before the start date, before writing', async () => {
    const result = await createEvent({ event_type_id: 1, name: 'Fair', start_date: '2026-12-12', end_date: '2026-12-11' })
    expect(result).toEqual({ success: false, error: 'The end date is before the start date' })
    expect(queries).toHaveLength(0)
  })

  it('createEvent refuses an end time before the start time on one day', async () => {
    const result = await createEvent({ event_type_id: 1, name: 'Fair', start_date: '2026-12-12', start_time: '14:00', end_time: '13:00' })
    expect(result).toEqual({ success: false, error: 'The end time must be after the start time' })
  })

  it('updateEvent checks a partial change against the saved dates', async () => {
    stub(rec => rec.calls.some(c => c.method === 'update')
      ? { data: null, error: null }
      : { data: { start_date: '2026-12-12', end_date: '2026-12-12', start_time: '10:00', end_time: '11:00' }, error: null })
    const result = await updateEvent('e1', { end_time: '09:00' })
    expect(result).toEqual({ success: false, error: 'The end time must be after the start time' })
    expect(queries.some(q => used(q, 'update'))).toBe(false)
  })

  it('updateEvent saves valid times', async () => {
    const result = await updateEvent('e1', { start_date: '2026-12-12', end_date: '2026-12-12', start_time: '10:00', end_time: '11:00' })
    expect(result).toEqual({ success: true })
  })
})

describe('deleteEvent', () => {
  it('refuses while students have applied, naming how many, and deletes nothing', async () => {
    stub(rec => ({ data: null, error: null, count: rec.table === 'student_event_applications' ? 2 : 0 }))
    const result = await deleteEvent('e1')
    expect(result).toEqual({ success: false, error: 'This event has 2 student applications; remove them first.' })
    expect(queries.some(q => used(q, 'delete'))).toBe(false)
  })

  it('removes the event rows, sessions first, then the event', async () => {
    const result = await deleteEvent('e1')
    expect(result).toEqual({ success: true })
    const deleted = queries.filter(q => used(q, 'delete')).map(q => q.table)
    expect(deleted[0]).toBe('event_schedules')
    expect(deleted).toContain('event_exam_blocks')
    expect(deleted.at(-1)).toBe('events')
  })

  it('reports a failed child delete instead of carrying on', async () => {
    stub(rec => rec.table === 'event_schools' && used(rec, 'delete') ? { data: null, error: { message: 'nope' } } : { data: null, error: null, count: 0 })
    expect(await deleteEvent('e1')).toEqual({ success: false, error: 'nope' })
    expect(queries.some(q => q.table === 'events')).toBe(false)
  })
})

describe('removeEventSchools', () => {
  it('deletes only the given schools of the event', async () => {
    expect(await removeEventSchools('e1', ['s2'])).toEqual({ success: true })
    const [rec] = queries
    expect(rec.table).toBe('event_schools')
    expect(callsOf(rec, 'eq')).toEqual([['event_id', 'e1']])
    expect(callsOf(rec, 'in')).toEqual([['school_id', ['s2']]])
  })
})

describe('createStudentEventApplication', () => {
  it('refuses a second application for the same student and event', async () => {
    stub(() => ({ data: null, error: null, count: 1 }))
    const result = await createStudentEventApplication({ student_id: 's1', event_id: 'e1' })
    expect(result).toEqual({ success: false, error: 'This student is already down for this event' })
    expect(queries.some(q => used(q, 'insert'))).toBe(false)
  })

  it('creates the first one', async () => {
    const result = await createStudentEventApplication({ student_id: 's1', event_id: 'e1' })
    expect(result).toEqual({ success: true, data: { id: 'e1' } })
  })
})

describe('removeRepresentative', () => {
  it('refuses while students are booked with them', async () => {
    stub(rec => ({ data: null, error: null, count: rec.table === 'event_schedules' ? 2 : 0 }))
    const result = await removeRepresentative('r1')
    expect(result.success).toBe(false)
    expect(result.error).toMatch(/2 booked sessions/)
    expect(queries.some(q => used(q, 'delete'))).toBe(false)
  })

  it('removes their blocked times and then them', async () => {
    expect(await removeRepresentative('r1')).toEqual({ success: true })
    expect(queries.filter(q => used(q, 'delete')).map(q => q.table)).toEqual(['event_schedules', 'event_representatives'])
  })
})
