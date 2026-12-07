'use server'

import type { ActionResult } from '@/lib/action-result'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { assertAccess } from '@/lib/permissions/guard'
import { ACCESS, MODULES } from '@/lib/permissions/modules'


export type CreateRepresentativeInput = {
  event_id: string
  school_id?: string | null
  school_contact_id?: string | null
  name: string
  role?: string | null
  venue_room?: string | null
  available_from?: string | null
  available_to?: string | null
  slot_length_minutes?: number | null
  remarks?: string | null
}

/** Add a representative to an event */
export async function addRepresentative(
  input: CreateRepresentativeInput
): Promise<ActionResult<{ id: string }>> {
  const denied = await assertAccess(MODULES.EVENTS, ACCESS.WRITE)
  if (denied) return denied

  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)
    const { data, error } = await supabase
      .from('event_representatives')
      .insert(input)
      .select('id')
      .single()
    if (error) {
      console.error('Error adding representative:', error)
      return { success: false, error: error.message }
    }
    revalidatePath('/events')
    return { success: true, data: { id: data.id } }
  } catch (err) {
    console.error('Error in addRepresentative:', err)
    return { success: false, error: 'Failed to add representative' }
  }
}

/** Change a representative's details from the event's edit drawer */
export async function updateRepresentative(
  id: string,
  input: Partial<Omit<CreateRepresentativeInput, 'event_id'>>
): Promise<ActionResult> {
  const denied = await assertAccess(MODULES.EVENTS, ACCESS.WRITE)
  if (denied) return denied

  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)
    const { error } = await supabase
      .from('event_representatives')
      .update({ ...input, updated_at: new Date().toISOString() })
      .eq('id', id)
    if (error) {
      console.error('Error updating representative:', error)
      return { success: false, error: error.message }
    }
    revalidatePath('/events')
    return { success: true }
  } catch (err) {
    console.error('Error in updateRepresentative:', err)
    return { success: false, error: 'Failed to update representative' }
  }
}

/** Take a representative off an event, unless students are booked with them or asked for them */
export async function removeRepresentative(id: string): Promise<ActionResult> {
  const denied = await assertAccess(MODULES.EVENTS, ACCESS.WRITE)
  if (denied) return denied

  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)
    const [sessions, applications] = await Promise.all([
      supabase.from('event_schedules').select('id', { count: 'exact', head: true }).eq('representative_id', id).eq('is_blocker', false),
      supabase.from('student_event_applications').select('id', { count: 'exact', head: true }).eq('representative_id', id),
    ])
    if (sessions.count) {
      return { success: false, error: `A representative you removed has ${sessions.count} booked session${sessions.count === 1 ? '' : 's'}; move or remove them in the scheduler first.` }
    }
    if (applications.count) {
      return { success: false, error: `${applications.count} student application${applications.count === 1 ? ' names' : 's name'} a representative you removed; change ${applications.count === 1 ? 'it' : 'them'} first.` }
    }

    // Blocked times belong to the representative, so they go with them.
    const admin = createAdminClient() // no DELETE policy on these tables; access checked above
    const blocked = await admin.from('event_schedules').delete().eq('representative_id', id)
    if (blocked.error) {
      console.error('Error removing blocked times:', blocked.error)
      return { success: false, error: blocked.error.message }
    }
    const { error } = await admin.from('event_representatives').delete().eq('id', id)
    if (error) {
      console.error('Error removing representative:', error)
      return { success: false, error: error.message }
    }
    revalidatePath('/events')
    return { success: true }
  } catch (err) {
    console.error('Error in removeRepresentative:', err)
    return { success: false, error: 'Failed to remove representative' }
  }
}
