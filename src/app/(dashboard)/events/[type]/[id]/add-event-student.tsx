"use client"

import { useTransition } from "react"
import { toast } from "sonner"
import { BookingStudentSearch } from "@/components/scheduler/booking-student-search"
import { createStudentEventApplication } from "@/lib/supabase/actions/student-event-applications"
import { useRouterWithProgress } from "@/components/layout/navigation-progress"

/**
 * "Add student" on an event page: find a student and put them down for the
 * event, as "Add event application" does from the student's page.
 */
export function AddEventStudent({ eventId }: { eventId: string }) {
  const router = useRouterWithProgress()
  const [isPending, startTransition] = useTransition()

  return (
    <div className={`w-[220px] ${isPending ? "pointer-events-none opacity-60" : ""}`}>
      <BookingStudentSearch
        placeholder="Add student"
        onSelect={student => startTransition(async () => {
          // Status 1 is the first status, as the student page's form starts with.
          const result = await createStudentEventApplication({ student_id: student.id, event_id: eventId, status_id: 1 })
          if (!result.success) {
            toast.error(result.error ?? "Could not add the student")
            return
          }
          toast.success(`${student.first_name} ${student.surname} added to the event`)
          router.refresh()
        })}
      />
    </div>
  )
}
