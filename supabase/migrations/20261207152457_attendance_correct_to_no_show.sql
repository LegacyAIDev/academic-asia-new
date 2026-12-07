-- A candidate marked as showed up by mistake can be corrected to a no-show
-- (QA, Dec 2026). Their exam, completed by the show-up, goes back to Confirmed.
-- Only the function changes; grants are unchanged. Safe to run more than once.

create or replace function public.scheduler_record_candidate_attendance(p_id uuid, p_student uuid, p_attendance text)
returns void
language plpgsql
set search_path to ''
as $$
declare
  v_exam      uuid;
  v_remaining int;
  v_booking   text;
begin
  if p_attendance not in ('show_up', 'no_show') then
    raise exception 'Attendance must be show_up or no_show' using errcode = '22P02';
  end if;
  if not exists (select 1 from public.scheduler_bookings where id = p_id and status = 'confirmed') then
    raise exception 'Only confirmed bookings can record attendance' using errcode = 'P0002';
  end if;

  update public.scheduler_booking_attendees set attendance = p_attendance
   where booking_id = p_id and student_id = p_student and role = 'candidate'
  returning exam_id into v_exam;
  if not found then
    raise exception 'That student is not a candidate of this exam' using errcode = 'P0002';
  end if;
  if p_attendance = 'show_up' and v_exam is not null then
    update public.student_individual_exams set status_id = 3 where id = v_exam and status_id = 2;
  end if;
  -- Correcting a showed-up candidate to a no-show reopens their completed exam.
  if p_attendance = 'no_show' and v_exam is not null then
    update public.student_individual_exams set status_id = 2 where id = v_exam and status_id = 3;
  end if;

  select count(*) into v_remaining from public.scheduler_booking_attendees
   where booking_id = p_id and role = 'candidate' and attendance is null;
  if v_remaining = 0 then
    v_booking := case when exists (select 1 from public.scheduler_booking_attendees a
                                    where a.booking_id = p_id and a.role = 'candidate' and a.attendance = 'show_up')
                      then 'show_up' else 'no_show' end;
    update public.scheduler_bookings set attendance = v_booking
     where id = p_id and attendance is distinct from v_booking;
  end if;
end $$;
