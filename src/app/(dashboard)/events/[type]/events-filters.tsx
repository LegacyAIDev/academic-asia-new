'use client'

import { useSearchParams, usePathname } from 'next/navigation'
import { useCallback, useEffect, useState, useTransition } from 'react'
import { Input } from '@/components/ui/input'
import { DateField } from '@/components/ui/date-field'
import { Button } from '@/components/ui/button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Search, X } from 'lucide-react'
import { useRouterWithProgress } from "@/components/layout/navigation-progress"

type Staff = { id: string; first_name: string | null; surname: string | null }

const staffName = (s: Staff) => [s.first_name, s.surname].filter(Boolean).join(' ') || 'Unnamed'

/** Search, From / To dates and staff in charge for one category of events; each change is written to the address. */
export function EventsFilters({ staff }: { staff: Staff[] }) {
  const router = useRouterWithProgress()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()

  const [search, setSearch] = useState(searchParams.get('search') ?? '')
  const [dateFrom, setDateFrom] = useState(searchParams.get('date_from') ?? '')
  const [dateTo, setDateTo] = useState(searchParams.get('date_to') ?? '')

  // Create URL with updated params
  const createQueryString = useCallback(
    (params: Record<string, string | null>) => {
      const newParams = new URLSearchParams(searchParams.toString())

      Object.entries(params).forEach(([key, value]) => {
        if (value === null || value === '') {
          newParams.delete(key)
        } else {
          newParams.set(key, value)
        }
      })

      // Reset to page 1 when filters change
      if (!params.page) {
        newParams.delete('page')
      }

      return newParams.toString()
    },
    [searchParams]
  )

  // Handle search with debounce
  useEffect(() => {
    const timer = setTimeout(() => {
      const currentSearch = searchParams.get('search') ?? ''
      if (search !== currentSearch) {
        startTransition(() => {
          router.push(`${pathname}?${createQueryString({ search: search || null })}`)
        })
      }
    }, 300)

    return () => clearTimeout(timer)
  }, [search, searchParams, pathname, router, createQueryString])

  // Handle date filter changes
  const handleDateFromChange = (value: string) => {
    setDateFrom(value)
    startTransition(() => {
      router.push(`${pathname}?${createQueryString({ date_from: value || null })}`)
    })
  }

  const handleDateToChange = (value: string) => {
    setDateTo(value)
    startTransition(() => {
      router.push(`${pathname}?${createQueryString({ date_to: value || null })}`)
    })
  }

  // Staff looking after the event (events.assigned_to)
  const handleStaffChange = (value: string) => {
    startTransition(() => {
      router.push(`${pathname}?${createQueryString({ assigned: value === 'all' ? null : value })}`)
    })
  }

  // Clear all filters
  const clearFilters = () => {
    setSearch('')
    setDateFrom('')
    setDateTo('')
    startTransition(() => {
      router.push(pathname)
    })
  }

  const assigned = searchParams.get('assigned')
  const hasFilters = search || dateFrom || dateTo || assigned

  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-1 flex-wrap items-center gap-3">
        {/* Search Input */}
        <div className="relative flex-1 min-w-[200px] max-w-sm">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search by name or place"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 bg-background"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Date range: labelled, with the calendar picker used across the app */}
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">From</span>
          <DateField name="date_from" value={dateFrom || null} onChange={value => handleDateFromChange(value ?? '')} placeholder="Any date" className="w-[170px]" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">To</span>
          <DateField name="date_to" value={dateTo || null} onChange={value => handleDateToChange(value ?? '')} placeholder="Any date" className="w-[170px]" />
        </label>

        <Select value={assigned ?? 'all'} onValueChange={handleStaffChange}>
          <SelectTrigger className="w-[170px] bg-background" aria-label="Staff in charge">
            <SelectValue placeholder="Staff" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All staff</SelectItem>
            {staff.map(s => <SelectItem key={s.id} value={s.id}>{staffName(s)}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>

      {/* Clear Filters */}
      {hasFilters && (
        <Button
          variant="ghost"
          size="sm"
          onClick={clearFilters}
          className="gap-2 text-muted-foreground"
        >
          <X className="h-4 w-4" />
          Clear filters
        </Button>
      )}

      {/* Loading indicator */}
      {isPending && (
        <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      )}
    </div>
  )
}
