import { snapshotPapers, type SnapshotPaper } from '@/lib/scheduler/assessment-snapshot'
import { assessmentLabel } from '@/lib/scheduler/booking-text-formatters'
import { personName } from '@/lib/scheduler/person-name'
import type { ExamDeskBooking, ExamDeskStudent } from '@/lib/supabase/queries/exam-desk'
import type { ExamPaperStatus } from '@/lib/supabase/queries/exam-papers'
import { summarisePaperAvailability, type PaperAvailability } from './exam-paper-availability'
import { paperYearLevels } from './exam-paper-selection'

/**
 * Turns examination bookings into the rows the exam desk shows: one row per
 * candidate, so a group exam's students are counted and marked present one by
 * one (UAT DEV24-005). Pure, so the rules can be tested.
 */

export type ExamDeskCandidate = {
  studentId: string
  name: string
  /** "surname first name" in lower case, so lists sort the way a register does. */
  sortName: string
  code: string | null
  seatNo: number | null
  /** Recorded for this candidate; bookings from before per-candidate attendance fall back to the booking's. */
  attendance: Attendance
  examId: string | null
  /** The school of the application this candidate sits for; null falls back to the booking's school. */
  school: { id: string; name: string | null } | null
  entryYear: number | null
}

type Attendance = 'show_up' | 'no_show' | null

export type ExamDeskRow = {
  /** Unique per row: the booking, and the candidate when the booking has one. */
  rowKey: string
  bookingId: string
  /** The candidate this row is for; null when the booking lists nobody. */
  studentId: string | null
  /** The student's exam record behind the booking; null for bookings made without one. */
  examId: string | null
  bookingType: string
  startAt: string
  endAt: string
  localDate: string
  candidates: ExamDeskCandidate[]
  schoolId: string | null
  schoolName: string | null
  entryYear: number | null
  assessment: string | null
  /** Papers chosen when the exam was booked, their year levels, and how many can be printed today. */
  papers: SnapshotPaper[]
  yearLevels: string[]
  availability: PaperAvailability | null
  roomId: string | null
  room: { display_name: string; floor: string | null; room_number: string | null } | null
  isOnline: boolean
  seatLabel: string | null
  status: 'pending' | 'confirmed'
  attendance: Attendance
  /** Everything the search box looks through, lower-cased once. */
  searchText: string
}

export const EXAM_DESK_STATUS_LABELS = { pending: 'Awaiting confirmation', confirmed: 'Confirmed' } as const

/** Only what candidate listing needs, so a full booking detail can be passed as well. */
type CandidateSource = {
  student: ExamDeskStudent | null
  attendance?: string | null
  exam_id?: string | null
  attendees: {
    role: string; seat_no: number | null; attendance?: string | null; exam_id?: string | null
    application?: { entry_year: number | null; school: { id: string; name: string | null } | null } | null
    student: ExamDeskStudent | null
  }[]
}

const asAttendance = (value: string | null | undefined): Attendance => (value === 'show_up' || value === 'no_show' ? value : null)

type CandidateApplication = { entry_year: number | null; school: { id: string; name: string | null } | null } | null | undefined

function toCandidate(student: ExamDeskStudent, seatNo: number | null, attendance: Attendance, examId: string | null, application?: CandidateApplication): ExamDeskCandidate {
  return {
    studentId: student.id,
    name: personName(student) || 'Unnamed student',
    sortName: `${student.surname ?? ''} ${student.first_name ?? ''}`.trim().toLowerCase(),
    code: student.student_code,
    seatNo,
    attendance,
    examId,
    school: application?.school ?? null,
    entryYear: application?.entry_year ?? null,
  }
}

/** The students sitting the exam, by seat and then by name; falls back to the booking's own student. */
export function examCandidates(booking: CandidateSource): ExamDeskCandidate[] {
  const bookingAttendance = asAttendance(booking.attendance)
  const candidates = booking.attendees
    .filter(a => a.role === 'candidate' && a.student)
    .map(a => toCandidate(a.student as ExamDeskStudent, a.seat_no, asAttendance(a.attendance) ?? bookingAttendance, a.exam_id ?? null, a.application))
    .sort((a, b) => {
      if (a.seatNo !== b.seatNo) return (a.seatNo ?? Infinity) - (b.seatNo ?? Infinity)
      return a.sortName.localeCompare(b.sortName)
    })
  if (candidates.length > 0) return candidates
  return booking.student ? [toCandidate(booking.student, null, bookingAttendance, booking.exam_id ?? null)] : []
}

function seatLabel(candidates: ExamDeskCandidate[]): string | null {
  const seats = candidates.map(c => c.seatNo).filter((seat): seat is number => seat !== null)
  if (seats.length === 0) return null
  return seats.length === 1 ? `Seat ${seats[0]}` : `Seats ${seats.join(', ')}`
}

function toRow(booking: ExamDeskBooking, candidates: ExamDeskCandidate[], statusById: Map<string, ExamPaperStatus> | null): ExamDeskRow {
  const candidate = candidates.length === 1 ? candidates[0] : null
  // A candidate's own application decides their school (a group can apply to different
  // schools); otherwise the booking's school, and for older bookings its linked application.
  const school = candidate?.school ?? booking.school ?? booking.application?.school ?? null
  const assessment = assessmentLabel(booking.assessment_snapshot)
  const papers = snapshotPapers(booking.assessment_snapshot)
  const searchable = [
    ...candidates.flatMap(c => [c.name, c.code]), school?.name, assessment, ...papers.map(p => p.subject), booking.title,
  ]

  return {
    rowKey: candidate ? `${booking.id}:${candidate.studentId}` : booking.id,
    bookingId: booking.id,
    studentId: candidate?.studentId ?? null,
    examId: candidate?.examId ?? booking.exam_id,
    bookingType: booking.booking_type,
    startAt: booking.start_at,
    endAt: booking.end_at,
    localDate: booking.local_date,
    candidates,
    schoolId: school?.id ?? null,
    schoolName: school?.name ?? null,
    entryYear: candidate?.entryYear ?? booking.application?.entry_year ?? null,
    assessment,
    papers,
    yearLevels: paperYearLevels(papers),
    availability: summarisePaperAvailability(papers, statusById),
    roomId: booking.room?.id ?? null,
    room: booking.room,
    isOnline: booking.location_type === 'online',
    seatLabel: seatLabel(candidates),
    status: booking.status === 'pending' ? 'pending' : 'confirmed',
    attendance: candidate ? candidate.attendance : asAttendance(booking.attendance),
    searchText: searchable.filter(Boolean).join(' ').toLowerCase(),
  }
}

/** `statusById` is the live state of the chosen papers: null when it could not be read, empty when nothing is known yet. */
export function toExamDeskRows(bookings: ExamDeskBooking[], statusById: Map<string, ExamPaperStatus> | null = new Map()): ExamDeskRow[] {
  return bookings.flatMap(booking => {
    const candidates = examCandidates(booking)
    // A booking that lists nobody still shows, as one row.
    if (candidates.length === 0) return [toRow(booking, [], statusById)]
    return candidates.map(candidate => toRow(booking, [candidate], statusById))
  })
}

/**
 * The two lists of the desk. A no-show stays on the booked list (the student
 * may still turn up late) but no longer counts as someone being waited for.
 */
export function splitExamDeskRows(rows: ExamDeskRow[]): { booked: ExamDeskRow[]; showedUp: ExamDeskRow[]; waiting: number } {
  const showedUp = rows.filter(row => row.attendance === 'show_up')
  const booked = rows.filter(row => row.attendance !== 'show_up')
  return { booked, showedUp, waiting: booked.filter(row => row.attendance === null).length }
}

export type ExamDeskActions = { confirm: boolean; showUp: boolean; noShow: boolean; correctToNoShow: boolean }

/**
 * Which buttons a row offers. They mirror what the database accepts: only a
 * confirmed booking can take attendance, so a pending one offers Confirm first.
 * "Showed up" stays available after a no-show for a student who arrives late,
 * and a show-up marked by mistake can be corrected to a no-show from the menu.
 */
export function examDeskActions(row: Pick<ExamDeskRow, 'status' | 'attendance'>, canWrite: boolean): ExamDeskActions {
  const confirmed = canWrite && row.status === 'confirmed'
  return {
    confirm: canWrite && row.status === 'pending',
    showUp: confirmed && row.attendance !== 'show_up',
    noShow: confirmed && row.attendance === null,
    // Kept out of the row's buttons, in the ⋯ menu: correcting a mistaken show-up.
    correctToNoShow: confirmed && row.attendance === 'show_up',
  }
}
