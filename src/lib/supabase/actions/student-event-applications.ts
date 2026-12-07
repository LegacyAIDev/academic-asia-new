'use server'

import type { ActionResult } from '@/lib/action-result'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { assertAccess } from '@/lib/permissions/guard'
import { ACCESS, MODULES } from '@/lib/permissions/modules'
import { missingRequired, type RequiredRule } from '@/lib/forms/required-fields'


export type CreateEventAppInput = {
  student_id: string
  event_id?: string | null
  status_id?: number | null
  email_sent?: boolean | null
  representative_id?: string | null
  preferred_time?: string | null
  seats_requested?: number | null
  seats_assigned?: number | null
  pieces?: { piece: string; composer: string }[] | null
  remarks?: string | null
}

/** What an entry needs before it is worth saving. */
const REQUIRED: RequiredRule<CreateEventAppInput>[] = [
  { anyOf: ['event_id'], message: 'Choose the event' },
]

/**
 * Create a new event application for a student
 */
export async function createStudentEventApplication(
  input: CreateEventAppInput
): Promise<ActionResult<{ id: string }>> {
  const denied = await assertAccess(MODULES.STUDENTS, ACCESS.WRITE)
  if (denied) return denied
  const missing = missingRequired(input, REQUIRED)
  if (missing) return { success: false, error: missing }

  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)

    // One application per student per event.
    const { count: existing, error: existingError } = await supabase
      .from('student_event_applications')
      .select('id', { count: 'exact', head: true })
      .eq('student_id', input.student_id)
      .eq('event_id', input.event_id!)
    if (existingError) {
      console.error('Error checking for an existing event application:', existingError)
      return { success: false, error: existingError.message }
    }
    if (existing) return { success: false, error: 'This student is already down for this event' }

    const { data, error } = await supabase
      .from('student_event_applications')
      .insert(input)
      .select('id')
      .single()

    if (error) {
      console.error('Error creating event application:', error)
      return { success: false, error: error.message }
    }

    revalidatePath(`/students/${input.student_id}`)
    revalidatePath('/events/[type]/[id]', 'page')
    return { success: true, data: { id: (data as { id: string }).id } }
  } catch (err) {
    console.error('Error in createStudentEventApplication:', err)
    return { success: false, error: 'Failed to create event application' }
  }
}

/**
 * Update an existing event application
 */
export async function updateStudentEventApplication(
  applicationId: string,
  studentId: string,
  input: Partial<Omit<CreateEventAppInput, 'student_id'>>
): Promise<ActionResult> {
  const denied = await assertAccess(MODULES.STUDENTS, ACCESS.WRITE)
  if (denied) return denied

  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)

    if (input.event_id) {
      const { count: other } = await supabase
        .from('student_event_applications')
        .select('id', { count: 'exact', head: true })
        .eq('student_id', studentId)
        .eq('event_id', input.event_id)
        .neq('id', applicationId)
      if (other) return { success: false, error: 'This student is already down for this event' }
    }

    const { error } = await supabase
      .from('student_event_applications')
      .update(input)
      .eq('id', applicationId)

    if (error) {
      console.error('Error updating event application:', error)
      return { success: false, error: error.message }
    }

    revalidatePath(`/students/${studentId}`)
    revalidatePath('/events/[type]/[id]', 'page')
    return { success: true }
  } catch (err) {
    console.error('Error in updateStudentEventApplication:', err)
    return { success: false, error: 'Failed to update event application' }
  }
}

/**
 * Delete an event application
 */
export async function deleteStudentEventApplication(
  applicationId: string,
  studentId: string
): Promise<ActionResult> {
  const denied = await assertAccess(MODULES.STUDENTS, ACCESS.WRITE)
  if (denied) return denied

  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)

    const { error } = await supabase
      .from('student_event_applications')
      .delete()
      .eq('id', applicationId)

    if (error) {
      console.error('Error deleting event application:', error)
      return { success: false, error: error.message }
    }

    revalidatePath(`/students/${studentId}`)
    revalidatePath('/events/[type]/[id]', 'page')
    return { success: true }
  } catch (err) {
    console.error('Error in deleteStudentEventApplication:', err)
    return { success: false, error: 'Failed to delete event application' }
  }
}
