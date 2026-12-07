import { addEventSchool, removeEventSchools } from "@/lib/supabase/actions/events"
import { addRepresentative, updateRepresentative, removeRepresentative } from "@/lib/supabase/actions/event-representatives"
import { addExamBlock, updateExamBlock, removeExamBlock } from "@/lib/supabase/actions/event-exam-blocks"
import type { ActionResult } from "@/lib/action-result"
import { toTimestamp } from "@/lib/events/event-times"
import { diffRows, diffSchools } from "@/lib/events/sub-item-diff"
import type { RepresentativeRow } from "./event-form-representatives"
import type { ExamBlockRow } from "./event-form-exam-blocks"

type SaveSubItemsParams = {
  eventId: string
  eventDate: string | null
  isEngagement: boolean
  showRepresentatives: boolean
  showExamBlocks: boolean
  selectedSchoolIds: string[]
  representatives: RepresentativeRow[]
  examBlocks: ExamBlockRow[]
  /** What the event had when the form opened, so removed rows can be deleted. */
  existing: { schoolIds: string[]; representativeIds: string[]; examBlockIds: string[] }
}

const int = (v: string) => (v ? parseInt(v, 10) : null)

function repFields(r: RepresentativeRow, eventDate: string | null) {
  return {
    name: r.name, role: r.role || null,
    school_contact_id: r.school_contact_id || null,
    school_id: r.school_id || null,
    venue_room: r.venue_room || null,
    available_from: toTimestamp(r.available_from || null, eventDate),
    available_to: toTimestamp(r.available_to || null, eventDate),
    slot_length_minutes: int(r.slot_length_minutes),
    remarks: r.remarks || null,
  }
}

function blockFields(b: ExamBlockRow, eventDate: string | null, idx: number) {
  return {
    subject: b.subject || null, name: b.name || null,
    apply_year: b.apply_year || null,
    duration_minutes: int(b.duration_minutes),
    start_time: toTimestamp(b.start_time || null, eventDate),
    end_time: toTimestamp(b.end_time || null, eventDate),
    venue_room: b.venue_room || null, invigilator_names: b.invigilator_names || null,
    capacity: int(b.capacity),
    allowed_items: b.allowed_items || null, special_instructions: b.special_instructions || null,
    sort_order: idx,
  }
}

/**
 * Save the event's schools, representatives and exam blocks after the event
 * itself: add new rows, update kept ones, delete those taken out of the form.
 * Returns the first problem, in words, or null when everything saved.
 */
export async function saveEventSubItems(p: SaveSubItemsParams): Promise<string | null> {
  const results: Promise<ActionResult<unknown>>[] = []

  if (p.isEngagement) {
    const { toAdd, toRemove } = diffSchools(p.existing.schoolIds, p.selectedSchoolIds)
    results.push(...toAdd.map(schoolId => addEventSchool({ event_id: p.eventId, school_id: schoolId })))
    if (toRemove.length) results.push(removeEventSchools(p.eventId, toRemove))
  }

  if (p.showRepresentatives) {
    const { toInsert, toUpdate, toDelete } = diffRows(p.existing.representativeIds, p.representatives.filter(r => r.name || r.id))
    results.push(...toInsert.map(r => addRepresentative({ event_id: p.eventId, ...repFields(r, p.eventDate) })))
    results.push(...toUpdate.map(r => updateRepresentative(r.id, repFields(r, p.eventDate))))
    results.push(...toDelete.map(id => removeRepresentative(id)))
  }

  if (p.showExamBlocks) {
    const blocks = p.examBlocks.filter(b => b.subject || b.name || b.id)
    const { toInsert, toUpdate, toDelete } = diffRows(p.existing.examBlockIds, blocks)
    results.push(...toInsert.map(b => addExamBlock({ event_id: p.eventId, ...blockFields(b, p.eventDate, blocks.indexOf(b)) })))
    results.push(...toUpdate.map(b => updateExamBlock(b.id, blockFields(b, p.eventDate, blocks.indexOf(b)))))
    results.push(...toDelete.map(id => removeExamBlock(id)))
  }

  const failed = (await Promise.all(results)).filter(r => !r.success)
  if (failed.length === 0) return null
  failed.forEach(r => console.error("Failed to save part of the event:", r.error))
  return `The event was saved, but ${failed.length === 1 ? "one part" : `${failed.length} parts`} of it could not be: ${failed[0].error ?? "unknown error"}`
}
