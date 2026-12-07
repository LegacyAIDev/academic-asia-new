-- A group examination showed once per candidate in the calendars (UAT, Dec 2026):
-- every candidate has an exam record, the booking points at only one of them,
-- and the view listed the others as separate exams. Exam records already on a
-- booking, directly or through its attendees, are left out. Same columns as
-- before. Safe to run more than once.

create or replace view public.scheduler_calendar_items with (security_invoker = true) as
select
  'booking'::text as source, b.id as source_id, b.id as booking_id, b.title, b.booking_type, b.status,
  b.start_at, b.end_at, b.local_date, b.location_type, b.room_id, r.display_name as room_name, r.floor, r.room_number,
  l.name as location_name, b.seats_required, b.is_exclusive, b.organiser_id, b.student_id, b.application_id, b.exam_id,
  b.school_id, b.online_link, b.notes, b.created_by
from public.scheduler_bookings b
left join public.scheduler_rooms r on r.id = b.room_id
left join public.scheduler_locations l on l.id = r.location_id
where b.status <> 'cancelled'
union all
select
  'exam', e.id, null, coalesce(e.title, t.label, 'Exam'), 'examination',
  'confirmed',
  (e.confirmed_date + e.confirmed_start_time) at time zone 'Asia/Hong_Kong',
  (e.confirmed_date + e.confirmed_end_time)   at time zone 'Asia/Hong_Kong',
  e.confirmed_date,
  case when r.id is null then 'online' else 'room' end,
  r.id, r.display_name, r.floor, r.room_number, l.name, 1, false, null,
  e.student_id, e.application_id, e.id, e.school_id, e.online_link, e.remarks, null
from public.student_individual_exams e
left join public.individual_exam_types t on t.id = e.exam_type_id
left join public.scheduler_rooms r on r.id = coalesce(e.room_id, (select r2.id from public.scheduler_rooms r2 where lower(trim(e.room)) = lower(r2.display_name) limit 1))
left join public.scheduler_locations l on l.id = r.location_id
where e.status_id in (2, 3)
  and e.confirmed_date is not null and e.confirmed_start_time is not null and e.confirmed_end_time is not null
  and not exists (select 1 from public.scheduler_bookings b where b.exam_id = e.id and b.status <> 'cancelled')
  -- A group examination's other candidates: their exam records point at the booking through its attendees.
  and not exists (select 1 from public.scheduler_booking_attendees a join public.scheduler_bookings b on b.id = a.booking_id
                  where a.exam_id = e.id and b.status <> 'cancelled')
union all
select
  'event_schedule', s.id, null,
  coalesce(ev.name, 'Event') || case when s.is_blocker then ' (blocked)' else '' end,
  'other', 'confirmed',
  (s.schedule_date + s.start_time) at time zone 'Asia/Hong_Kong',
  (s.schedule_date + s.end_time)   at time zone 'Asia/Hong_Kong',
  s.schedule_date,
  case when r.id is null then 'online' else 'room' end,
  r.id, r.display_name, r.floor, r.room_number, l.name, 1, false, null,
  s.student_id, null, null, ev.school_id, ev.online_link, s.remarks, null
from public.event_schedules s
join public.events ev on ev.id = s.event_id
left join public.event_representatives rep on rep.id = s.representative_id
left join public.scheduler_rooms r on lower(trim(rep.venue_room)) = lower(r.display_name)
left join public.scheduler_locations l on l.id = r.location_id
where s.schedule_date is not null and s.start_time is not null and s.end_time is not null;
