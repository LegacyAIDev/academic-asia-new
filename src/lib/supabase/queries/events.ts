import { createClient } from '@/lib/supabase/server'
import { anyColumnContains, searchWords } from '@/lib/search-words'
import { cachedList, LIST_TAGS } from './cached-lists'
import { cookies } from 'next/headers'

/**
 * Event type codes used for routing and filtering
 */
export const EVENT_TYPE_CODES = {
  expo_fair: 'expo_fair',
  seminar_webinar: 'seminar_webinar',
  briefing_meeting: 'briefing_meeting',
  reception_social: 'reception_social',
  interview: 'interview',
  audition_day: 'audition_day',
  group_entrance_exam: 'group_entrance_exam',
  school_assessment_scholarship: 'school_assessment_scholarship',
} as const

export type EventTypeCode = keyof typeof EVENT_TYPE_CODES

/**
 * Maps URL slugs to database event type codes
 */
export const URL_TO_TYPE_CODE: Record<string, EventTypeCode> = {
  'expo-fair': 'expo_fair',
  'seminar-webinar': 'seminar_webinar',
  'briefing-meeting': 'briefing_meeting',
  'reception-social': 'reception_social',
  'interview': 'interview',
  'audition-day': 'audition_day',
  'group-entrance-exam': 'group_entrance_exam',
  'school-assessment-scholarship': 'school_assessment_scholarship',
}

/**
 * Human-readable labels for each event type
 */
export const EVENT_TYPE_LABELS: Record<EventTypeCode, string> = {
  expo_fair: 'Expo / Fair',
  seminar_webinar: 'Seminar / Webinar',
  briefing_meeting: 'Briefing / Meeting',
  reception_social: 'Reception / Social',
  interview: 'Interview Day',
  audition_day: 'Audition Day',
  group_entrance_exam: 'Group Entrance Exam',
  school_assessment_scholarship: 'School Assessment / Scholarship',
}

/** Reverse of URL_TO_TYPE_CODE — build a detail URL from an event type code */
export const TYPE_CODE_TO_URL = Object.fromEntries(
  Object.entries(URL_TO_TYPE_CODE).map(([url, code]) => [code, url])
) as Record<EventTypeCode, string>

export type SchoolEventItem = {
  id: string
  name: string
  start_date: string | null
  end_date: string | null
  event_type: { code: string; label: string; color: string | null } | null
}

/** Events a school participates in (via event_schools), newest first. */
export async function getSchoolEvents(schoolId: string): Promise<SchoolEventItem[]> {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)

  const { data, error } = await supabase
    .from('event_schools')
    .select(`
      event:events!event_schools_event_id_fkey(
        id, name, start_date, end_date,
        event_type:event_types!events_event_type_id_fkey(code, label, color)
      )
    `)
    .eq('school_id', schoolId)

  if (error) {
    console.error('Error fetching school events:', error)
    return []
  }

  const rows = (data ?? []) as unknown as { event: SchoolEventItem | null }[]
  return rows
    .map((r) => r.event)
    .filter((e): e is SchoolEventItem => e !== null)
    .sort((a, b) => (b.start_date ?? '').localeCompare(a.start_date ?? ''))
}

/**
 * Descriptions for each event type
 */
export const EVENT_TYPE_DESCRIPTIONS: Record<EventTypeCode, string> = {
  expo_fair: 'Education expos, exhibitions, and fairs',
  seminar_webinar: 'Seminars, webinars, and workshops',
  briefing_meeting: 'Briefing sessions and meetings with schools',
  reception_social: 'Receptions, social events, and networking',
  interview: 'One-on-one school interviews',
  audition_day: 'Music and scholarship auditions',
  group_entrance_exam: 'Group sitting entrance examinations',
  school_assessment_scholarship: 'School assessments and scholarship evaluations',
}

export type EventsListParams = {
  page?: number
  pageSize?: number
  search?: string
  typeCode?: EventTypeCode
  dateFrom?: string
  dateTo?: string
  assignedTo?: string
  sortBy?: string
  sortOrder?: 'asc' | 'desc'
}

export type EventType = {
  id: number
  code: string
  label: string
  color: string | null
}

export type EventListItem = {
  id: string
  legacy_id: number | null
  name: string
  location: string | null
  start_date: string | null
  end_date: string | null
  start_time: string | null
  end_time: string | null
  duration_minutes: number | null
  remarks: string | null
  created_at: string | null
  updated_at: string | null
  event_type: EventType | null
  assigned_to_profile: { id: string; first_name: string | null; surname: string | null } | null
  school_count: number
  representative_count: number
  schedule_count: number
  application_count: number
}

export type EventsListResult = {
  events: EventListItem[]
  totalCount: number
  page: number
  pageSize: number
  totalPages: number
}

/** Event type ids by code; they change only with a migration. */
const eventTypeIds = cachedList('event-type-ids', [LIST_TAGS.lookups], async supabase =>
  ((await supabase.from('event_types').select('id, code')).data ?? []) as { id: number; code: string }[])

/**
 * Fetch paginated events list with filters
 */
export async function getEventsList(params: EventsListParams = {}): Promise<EventsListResult> {
  const {
    page = 1,
    pageSize = 50,
    search = '',
    typeCode,
    dateFrom,
    dateTo,
    assignedTo,
    sortBy = 'start_date',
    sortOrder = 'desc'
  } = params

  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)
  const offset = (page - 1) * pageSize

  const eventTypeId = typeCode ? (await eventTypeIds()).find(t => t.code === typeCode)?.id ?? null : null

  // Build main query
  let query = supabase
    .from('events')
    .select(`
      id,
      legacy_id,
      name,
      location,
      start_date,
      end_date,
      start_time,
      end_time,
      duration_minutes,
      remarks,
      created_at,
      updated_at,
      event_type:event_types!events_event_type_id_fkey(id, code, label, color),
      assigned_to_profile:profiles!events_assigned_to_fkey(id, first_name, surname),
      schools:event_schools(count),
      representatives:event_representatives(count),
      schedules:event_schedules(count),
      applications:student_event_applications(count)
    `, { count: 'exact' })

  // Filter by event type
  if (eventTypeId) {
    query = query.eq('event_type_id', eventTypeId)
  }

  // Apply search filter
  if (search) {
    for (const word of searchWords(search)) query = query.or(anyColumnContains(word, ['name', 'location']))
  }

  // Apply date filters
  if (dateFrom) {
    query = query.gte('start_date', dateFrom)
  }
  if (dateTo) {
    query = query.lte('start_date', dateTo)
  }

  // Filter by assigned staff
  if (assignedTo) {
    query = query.eq('assigned_to', assignedTo)
  }

  // Apply sorting
  const validSortColumns = ['start_date', 'end_date', 'name', 'created_at', 'updated_at']
  const sortColumn = validSortColumns.includes(sortBy) ? sortBy : 'start_date'
  query = query.order(sortColumn, { ascending: sortOrder === 'asc', nullsFirst: false })

  // Apply pagination
  query = query.range(offset, offset + pageSize - 1)

  const { data, error, count } = await query

  if (error) {
    console.error('Error fetching events:', error)
    throw new Error(`Failed to fetch events: ${error.message}`)
  }

  // Child rows are counted in the same query (PostgREST embedded counts).
  const countOf = (embedded: unknown) => (embedded as { count: number }[] | null)?.[0]?.count ?? 0
  const eventsWithCounts: EventListItem[] = (data ?? []).map(({ schools, representatives, schedules, applications, ...event }) => ({
    ...event,
    event_type: event.event_type as unknown as EventType | null,
    assigned_to_profile: event.assigned_to_profile as unknown as { id: string; first_name: string | null; surname: string | null } | null,
    school_count: countOf(schools),
    representative_count: countOf(representatives),
    schedule_count: countOf(schedules),
    application_count: countOf(applications),
  }))

  const totalCount = count ?? 0
  const totalPages = Math.ceil(totalCount / pageSize)

  return {
    events: eventsWithCounts,
    totalCount,
    page,
    pageSize,
    totalPages
  }
}

/**
 * Get single event with all relations
 */
export async function getEventById(id: string) {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)

  const { data, error } = await supabase
    .from('events')
    .select(`
      *,
      event_type:event_types!events_event_type_id_fkey(id, code, label, color),
      assigned_to_profile:profiles!events_assigned_to_fkey(id, first_name, surname, email_1),
      scheduling_mode:scheduling_modes!events_scheduling_mode_id_fkey(code, label),
      admission_school:schools!school_id(id, name, city, country:countries!schools_country_id_fkey(label))
    `)
    .eq('id', id)
    .single()

  if (error) {
    console.error('Error fetching event:', error)
    return null
  }

  return data
}

/**
 * Get schools participating in an event
 */
export async function getEventSchools(eventId: string) {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)

  const { data, error } = await supabase
    .from('event_schools')
    .select(`
      *,
      school:schools!event_schools_school_id_fkey(id, name, city, country:countries!schools_country_id_fkey(label))
    `)
    .eq('event_id', eventId)

  if (error) {
    console.error('Error fetching event schools:', error)
    return []
  }

  return data ?? []
}

/**
 * Get representatives for an event
 */
export async function getEventRepresentatives(eventId: string) {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)

  const { data, error } = await supabase
    .from('event_representatives')
    .select(`
      *,
      school:schools!school_id(id, name)
    `)
    .eq('event_id', eventId)

  if (error) {
    console.error('Error fetching event representatives:', error)
    return []
  }

  return data ?? []
}

/** Exam sessions of a group-sitting event, in the order they were entered */
export async function getEventExamBlocks(eventId: string) {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)

  const { data, error } = await supabase
    .from('event_exam_blocks')
    .select('*')
    .eq('event_id', eventId)
    .order('sort_order')

  if (error) {
    console.error('Error fetching event exam blocks:', error)
    return []
  }

  return data ?? []
}

export type EventApplicant = {
  id: string
  student: { id: string; first_name: string | null; surname: string | null; student_code: string | null } | null
  status: { label: string } | null
}

/** Students down for an event (student_event_applications), by surname */
export async function getEventApplicants(eventId: string): Promise<EventApplicant[]> {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)

  const { data, error } = await supabase
    .from('student_event_applications')
    .select(`
      id,
      student:students!student_event_applications_student_id_fkey(id, first_name, surname, student_code),
      status:event_application_statuses!student_event_applications_status_id_fkey(label)
    `)
    .eq('event_id', eventId)

  if (error) {
    console.error('Error fetching event applicants:', error)
    return []
  }

  return (data ?? []).sort((a, b) =>
    `${a.student?.surname ?? ''} ${a.student?.first_name ?? ''}`.localeCompare(`${b.student?.surname ?? ''} ${b.student?.first_name ?? ''}`))
}

/**
 * Get staff profiles for dropdown selections
 */
export async function getStaffProfiles() {
  const cookieStore = await cookies()
  const supabase = createClient(cookieStore)

  const { data, error } = await supabase
    .from('profiles')
    .select('id, first_name, surname')
    .order('surname')

  if (error) {
    console.error('Error fetching staff profiles:', error)
    return []
  }

  return data ?? []
}
