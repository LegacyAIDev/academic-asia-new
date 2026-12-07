"use client"

import { useState, useTransition } from "react"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import { Trash2, Loader2 } from "lucide-react"
import { deleteEvent } from "@/lib/supabase/actions/events"
import { useRouterWithProgress } from "@/components/layout/navigation-progress"

type DeleteEventDialogProps = {
  eventId: string
  eventName: string
  eventType: string
  /** Controlled from a menu item; without these the dialog shows its own button. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

export function DeleteEventDialog({ eventId, eventName, eventType, open: controlledOpen, onOpenChange }: DeleteEventDialogProps) {
  const router = useRouterWithProgress()
  const [ownOpen, setOwnOpen] = useState(false)
  const controlled = controlledOpen !== undefined
  const open = controlled ? controlledOpen : ownOpen
  const [isPending, startTransition] = useTransition()
  const [error, setError] = useState<string | null>(null)
  const setOpen = (next: boolean) => {
    if (!next) setError(null)
    if (controlled) onOpenChange?.(next)
    else setOwnOpen(next)
  }

  const handleDelete = () => {
    setError(null)
    startTransition(async () => {
      const result = await deleteEvent(eventId)
      if (result.success) {
        setOpen(false)
        router.push(`/events/${eventType}`)
      } else {
        setError(result.error ?? "Failed to delete event")
      }
    })
  }

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      {!controlled && <AlertDialogTrigger asChild>
        <Button variant="outline" className="gap-2 text-destructive hover:text-destructive hover:bg-destructive/10">
          <Trash2 className="h-4 w-4" />
          Delete
        </Button>
      </AlertDialogTrigger>}
      <AlertDialogContent className="sm:max-w-[420px]">
        <AlertDialogHeader>
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-destructive/10">
              <Trash2 className="h-5 w-5 text-destructive" />
            </div>
            <div className="space-y-1.5">
              <AlertDialogTitle className="text-lg">Delete Event</AlertDialogTitle>
              <AlertDialogDescription>
                Are you sure you want to delete <strong className="text-foreground">{eventName}</strong>?
                This will also remove its schools, representatives, exam sessions and booked sessions.
                An event students have applied to cannot be deleted until their applications are removed.
                This action cannot be undone.
              </AlertDialogDescription>
            </div>
          </div>
        </AlertDialogHeader>
        {error && (
          <div role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
            {error}
          </div>
        )}
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel disabled={isPending} className="rounded-lg">
            Cancel
          </AlertDialogCancel>
          {/* A plain button, so the dialog stays open to show why a delete was refused */}
          <Button
            onClick={e => { e.preventDefault(); handleDelete() }}
            disabled={isPending}
            className="rounded-lg bg-destructive text-destructive-foreground hover:bg-destructive/90 gap-2"
          >
            {isPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Deleting...
              </>
            ) : (
              <>
                <Trash2 className="h-4 w-4" />
                Delete Event
              </>
            )}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
