'use server'

import type { ActionResult } from '@/lib/action-result'
import { revalidatePath, updateTag } from 'next/cache'
import { LIST_TAGS } from '@/lib/supabase/queries/cached-lists'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { assertAccess } from '@/lib/permissions/guard'
import { ACCESS, MODULES } from '@/lib/permissions/modules'
import { eventWhenProblem } from '@/lib/events/event-times'
import { deleteEventBlocker } from '@/lib/events/delete-blocker'

export type CreateEventInput = {
  event_type_id: number
  name: string
  category_id?: number | null
  parent_event_id?: string | null
  delivery_mode_id?: number | null
  visibility_id?: number | null
  scheduling_mode_id?: number | null
  school_id?: string | null
  location?: string | null
  online_link?: string | null
  capacity?: number | null
  start_date?: string | null
  end_date?: string | null
  start_time?: string | null
  end_time?: string | null
  duration_minutes?: number | null
  remarks?: string | null
  assigned_to?: string | null
}


/**
 * Create a new event
 */
export async function createEvent(input: CreateEventInput): Promise<ActionResult<{ id: string }>> {
  const denied = await assertAccess(MODULES.EVENTS, ACCESS.WRITE)
  if (denied) return denied
  if (!input.event_type_id) return { success: false, error: 'Choose the event type' }
  if (!input.name?.trim()) return { success: false, error: 'Enter the event name' }
  const whenProblem = eventWhenProblem(input)
  if (whenProblem) return { success: false, error: whenProblem }

  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)

    const { data, error } = await supabase
      .from('events')
      .insert({
        event_type_id: input.event_type_id,
        name: input.name,
        category_id: input.category_id,
        parent_event_id: input.parent_event_id,
        delivery_mode_id: input.delivery_mode_id,
        visibility_id: input.visibility_id,
        scheduling_mode_id: input.scheduling_mode_id,
        school_id: input.school_id,
        location: input.location,
        online_link: input.online_link,
        capacity: input.capacity,
        start_date: input.start_date,
        end_date: input.end_date,
        start_time: input.start_time,
        end_time: input.end_time,
        duration_minutes: input.duration_minutes,
        remarks: input.remarks,
        assigned_to: input.assigned_to,
      })
      .select('id')
      .single()

    if (error) {
      console.error('Error creating event:', error)
      return { success: false, error: error.message }
    }

    revalidatePath('/events')

    updateTag(LIST_TAGS.events)
    return { success: true, data: { id: data.id } }
  } catch (err) {
    console.error('Error in createEvent:', err)
    return { success: false, error: 'Failed to create event' }
  }
}

/**
 * Update an existing event by ID
 */
export async function updateEvent(id: string, input: Partial<CreateEventInput>): Promise<ActionResult> {
  const denied = await assertAccess(MODULES.EVENTS, ACCESS.WRITE)
  if (denied) return denied
  if ('event_type_id' in input && !input.event_type_id) return { success: false, error: 'Choose the event type' }
  if ('name' in input && !input.name?.trim()) return { success: false, error: 'Enter the event name' }

  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)

    // Dates and times are checked together, so fill in any the change leaves out.
    const whenKeys = ['start_date', 'end_date', 'start_time', 'end_time'] as const
    if (whenKeys.some(k => k in input)) {
      let when: Partial<CreateEventInput> = input
      if (!whenKeys.every(k => k in input)) {
        const { data: current } = await supabase.from('events').select('start_date, end_date, start_time, end_time').eq('id', id).single()
        when = { ...current, ...input }
      }
      const whenProblem = eventWhenProblem(when)
      if (whenProblem) return { success: false, error: whenProblem }
    }

    const { error } = await supabase
      .from('events')
      .update({
        ...input,
        updated_at: new Date().toISOString(),
      })
      .eq('id', id)

    if (error) {
      console.error('Error updating event:', error)
      return { success: false, error: error.message }
    }

    revalidatePath('/events')

    updateTag(LIST_TAGS.events)
    revalidatePath(`/events/[type]/${id}`)
    return { success: true }
  } catch (err) {
    console.error('Error in updateEvent:', err)
    return { success: false, error: 'Failed to update event' }
  }
}

/**
 * Delete an event by ID
 */
export async function deleteEvent(id: string): Promise<ActionResult> {
  const denied = await assertAccess(MODULES.EVENTS, ACCESS.WRITE)
  if (denied) return denied

  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)

    // Students' records point at the event: refuse rather than delete or
    // unlink them, before anything of the event's own is removed.
    const countOf = (table: 'student_event_applications' | 'student_applications' | 'students', column: string) =>
      supabase.from(table).select('id', { count: 'exact', head: true }).eq(column, id)
    const [eventApps, schoolApps, leads] = await Promise.all([
      countOf('student_event_applications', 'event_id'),
      countOf('student_applications', 'event_id'),
      countOf('students', 'lead_source_event_id'),
    ])
    const countError = eventApps.error ?? schoolApps.error ?? leads.error
    if (countError) {
      console.error('Error checking what refers to the event:', countError)
      return { success: false, error: countError.message }
    }
    const blocker = deleteEventBlocker({ eventApplications: eventApps.count ?? 0, schoolApplications: schoolApps.count ?? 0, leadSources: leads.count ?? 0 })
    if (blocker) return { success: false, error: blocker }

    // Then the event's own rows (cascading isn't always set up); sessions
    // first, as they point at the representatives.
    const admin = createAdminClient() // no DELETE policy on these tables; access checked above
    const sessions = await admin.from('event_schedules').delete().eq('event_id', id)
    const results = [sessions, ...await Promise.all([
      admin.from('event_schools').delete().eq('event_id', id),
      admin.from('event_representatives').delete().eq('event_id', id),
      supabase.from('event_exam_blocks').delete().eq('event_id', id),
      admin.from('event_exams').delete().eq('event_id', id),
      admin.from('event_results').delete().eq('event_id', id),
    ])]
    const failed = results.find(r => r.error)?.error
    if (failed) {
      console.error('Error deleting event rows:', failed)
      return { success: false, error: failed.message }
    }

    const { error } = await supabase
      .from('events')
      .delete()
      .eq('id', id)

    if (error) {
      console.error('Error deleting event:', error)
      if (error.code === '23503') return { success: false, error: 'Other records still refer to this event; change those first.' }
      return { success: false, error: error.message }
    }

    revalidatePath('/events')

    updateTag(LIST_TAGS.events)
    return { success: true }
  } catch (err) {
    console.error('Error in deleteEvent:', err)
    return { success: false, error: 'Failed to delete event' }
  }
}

// Event Schools CRUD

export type CreateEventSchoolInput = {
  event_id: string
  school_id: string
  remarks?: string | null
  event_remarks?: string | null
  registration_fee?: string | null
  payable_to?: string | null
  is_confirmed?: boolean
  is_school_confirmed?: boolean
  application_deadline?: string | null
  application_deadline_remarks?: string | null
}

export async function addEventSchool(input: CreateEventSchoolInput): Promise<ActionResult<{ id: string }>> {
  const denied = await assertAccess(MODULES.EVENTS, ACCESS.WRITE)
  if (denied) return denied

  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)

    const { data, error } = await supabase
      .from('event_schools')
      .insert(input)
      .select('id')
      .single()

    if (error) {
      console.error('Error adding event school:', error)
      return { success: false, error: error.message }
    }

    revalidatePath(`/events`)
    return { success: true, data: { id: data.id } }
  } catch (err) {
    console.error('Error in addEventSchool:', err)
    return { success: false, error: 'Failed to add school to event' }
  }
}

/** Take schools off an event (the edit drawer's school picker) */
export async function removeEventSchools(eventId: string, schoolIds: string[]): Promise<ActionResult> {
  const denied = await assertAccess(MODULES.EVENTS, ACCESS.WRITE)
  if (denied) return denied
  if (schoolIds.length === 0) return { success: true }

  try {
    // event_* link tables ship no DELETE policy, so a delete through the user's client removes nothing, silently; the access check above gates this.
    const { error } = await createAdminClient()
      .from('event_schools')
      .delete()
      .eq('event_id', eventId)
      .in('school_id', schoolIds)
    if (error) {
      console.error('Error removing event schools:', error)
      return { success: false, error: error.message }
    }
    revalidatePath('/events')
    return { success: true }
  } catch (err) {
    console.error('Error in removeEventSchools:', err)
    return { success: false, error: 'Failed to remove schools from event' }
  }
}

// Event Representatives CRUD

export type CreateEventRepresentativeInput = {
  event_id: string
  school_id: string
  name: string
  remarks?: string | null
}

// Event Schedules CRUD

export type CreateEventScheduleInput = {
  event_id: string
  student_id: string
  schedule_date?: string | null
  timeslot?: number | null
  representative_name?: string | null
  remarks?: string | null
}
