'use server'

import type { ActionResult } from '@/lib/action-result'
import { revalidatePath } from 'next/cache'
import { cookies } from 'next/headers'
import { createClient } from '@/lib/supabase/server'
import { assertAccess } from '@/lib/permissions/guard'
import { ACCESS, MODULES } from '@/lib/permissions/modules'
import { deleteAttachmentsForRecord } from '@/lib/supabase/actions/record-attachments'


export type CreateDepositInput = {
  application_id: string
  deposit_date?: string | null
  amount?: number | null
  discount?: number | null
  has_commission?: boolean
  remarks?: string | null
}

/** Create a new deposit for a student application */
export async function createApplicationDeposit(
  input: CreateDepositInput,
  studentId: string
): Promise<ActionResult<{ id: string }>> {
  const denied = await assertAccess(MODULES.STUDENTS, ACCESS.WRITE)
  if (denied) return denied
  for (const [label, value] of [['Amount', input.amount], ['Discount', input.discount]] as const) {
    if (value != null && (!Number.isFinite(value) || value < 0)) return { success: false, error: `${label} cannot be negative` }
  }

  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)

    // Returns the new id so the dialog can attach staged files to the deposit.
    const { data, error } = await supabase
      .from('student_application_deposits')
      .insert(input)
      .select('id')
      .single()

    if (error) {
      console.error('Error creating deposit:', error)
      return { success: false, error: error.message }
    }

    revalidatePath(`/students/${studentId}`)
    return { success: true, data: { id: (data as { id: string }).id } }
  } catch (err) {
    console.error('Error in createApplicationDeposit:', err)
    return { success: false, error: 'Failed to create deposit' }
  }
}

/** Delete a deposit */
export async function deleteApplicationDeposit(
  depositId: string,
  studentId: string
): Promise<ActionResult> {
  const denied = await assertAccess(MODULES.STUDENTS, ACCESS.WRITE)
  if (denied) return denied

  try {
    const cookieStore = await cookies()
    const supabase = createClient(cookieStore)

    // Attachments are polymorphic, so no foreign key cascades them. Remove them
    // first: an orphaned storage object is invisible and never cleaned up.
    await deleteAttachmentsForRecord('student_deposit', depositId, studentId)

    const { error } = await supabase
      .from('student_application_deposits')
      .delete()
      .eq('id', depositId)

    if (error) {
      console.error('Error deleting deposit:', error)
      return { success: false, error: error.message }
    }

    revalidatePath(`/students/${studentId}`)
    return { success: true }
  } catch (err) {
    console.error('Error in deleteApplicationDeposit:', err)
    return { success: false, error: 'Failed to delete deposit' }
  }
}
