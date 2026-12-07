'use client'

import { useSearchParams, usePathname } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Button } from '@/components/ui/button'
import { Search, X } from 'lucide-react'
import { StudentsAdvancedFilters } from './students-advanced-filters'
import { useRouterWithProgress } from '@/components/layout/navigation-progress'

type ReferenceItem = {
  id: number
  code: string
  label: string
}

export type StudentFilterOptions = {
  statuses: ReferenceItem[]
  placements: ReferenceItem[]
  consultants: Consultant[]
}

type Consultant = {
  id: string
  first_name: string | null
  surname: string | null
}

/**
 * @param preserveParams URL params that "Clear filters" must not remove and that
 *   do not count as an active filter. The brief introduction export keeps its
 *   student selection in the URL, and clearing a filter there should narrow the
 *   list, not silently discard what the consultant has picked.
 * @param options Dropdown choices loaded with the page (cached on the server),
 *   so they are there on the first paint.
 * @param showStatus False where the page shows status as tabs instead.
 */
export function StudentsFilters({ preserveParams = [], options, showStatus = true }: {
  preserveParams?: string[]
  options: StudentFilterOptions
  showStatus?: boolean
}) {
  const router = useRouterWithProgress()
  const pathname = usePathname()
  const searchParams = useSearchParams()
  const [isPending, startTransition] = useTransition()

  const [search, setSearch] = useState(searchParams.get('search') ?? '')
  // Only typing in the box sends the search to the URL. Clearing all filters
  // sets the box too, and its delayed push would otherwise land after the
  // clear with the old filters still in hand (UAT QA, Dec).
  const typed = useRef(false)
  const typeSearch = (value: string) => {
    typed.current = true
    setSearch(value)
  }
  const { statuses, placements, consultants } = options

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
    if (!typed.current) return
    const timer = setTimeout(() => {
      typed.current = false
      const currentSearch = searchParams.get('search') ?? ''
      if (search !== currentSearch) {
        startTransition(() => {
          router.push(`${pathname}?${createQueryString({ search: search || null })}`)
        })
      }
    }, 300)

    return () => clearTimeout(timer)
  }, [search, searchParams, pathname, router, createQueryString])

  // Push one or more filter params into the URL (null clears a param)
  const pushParams = useCallback(
    (params: Record<string, string | null>) => {
      startTransition(() => {
        router.push(`${pathname}?${createQueryString(params)}`)
      })
    },
    [router, pathname, createQueryString]
  )

  const handleStatusChange = (value: string) =>
    pushParams({ status: value === 'all' ? null : value })

  const handlePlacementChange = (value: string) =>
    pushParams({ placement: value === 'all' ? null : value })

  const handleConsultantChange = (value: string) =>
    pushParams({ assigned: value === 'all' ? null : value })

  // Clear all filters, keeping anything the host screen owns
  const clearFilters = () => {
    typed.current = false
    setSearch('')
    const kept = new URLSearchParams()
    ;['per', 'sort', 'dir', ...preserveParams].forEach((key) => {
      const value = searchParams.get(key)
      if (value) kept.set(key, value)
    })
    const query = kept.toString()
    startTransition(() => {
      router.push(query ? `${pathname}?${query}` : pathname)
    })
  }

  const consultantName = (c: Consultant) =>
    [c.first_name, c.surname].filter(Boolean).join(' ') || 'Unnamed'

  // Any active filter (search or any URL param other than paging, sorting and
  // whatever the host screen owns)
  const notFilters = ['page', 'per', 'sort', 'dir', ...preserveParams]
  const hasFilters =
    Boolean(search) ||
    Array.from(searchParams.keys()).some((k) => !notFilters.includes(k))

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-1 flex-wrap items-center gap-2 sm:gap-3">
        {/* Search Input */}
        <div className="relative w-full sm:w-auto sm:min-w-[280px] sm:max-w-md sm:flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search name, code or email"
            aria-label="Search students"
            value={search}
            onChange={(e) => typeSearch(e.target.value)}
            className="pl-9 bg-background"
          />
          {search && (
            <button
              onClick={() => typeSearch('')}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Status Filter */}
        {showStatus && <Select
          value={searchParams.get('status') ?? 'all'}
          onValueChange={handleStatusChange}
        >
          <SelectTrigger className="w-[140px] bg-background">
            <SelectValue placeholder="Status" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Status</SelectItem>
            {statuses.map((status) => (
              <SelectItem key={status.id} value={status.id.toString()}>
                {status.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>}

        {/* Placement Filter */}
        <Select
          value={searchParams.get('placement') ?? 'all'}
          onValueChange={handlePlacementChange}
        >
          <SelectTrigger className="w-[140px] bg-background">
            <SelectValue placeholder="Lead" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Leads</SelectItem>
            {placements.map((placement) => (
              <SelectItem key={placement.id} value={placement.id.toString()}>
                {placement.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Consultant-in-Charge (CIC) Filter */}
        <Select
          value={searchParams.get('assigned') ?? 'all'}
          onValueChange={handleConsultantChange}
        >
          <SelectTrigger className="w-[170px] bg-background">
            <SelectValue placeholder="Consultant" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Consultants</SelectItem>
            {consultants.map((consultant) => (
              <SelectItem key={consultant.id} value={consultant.id}>
                {consultantName(consultant)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>

        {/* Advanced filters (sex, DOB, entry year, course, school applied, event, contact) */}
        <StudentsAdvancedFilters searchParams={searchParams} onApply={pushParams} />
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
