import { describe, it, expect } from 'vitest'
import { diffRows, diffSchools } from '../sub-item-diff'
import { deleteEventBlocker } from '../delete-blocker'

describe('diffRows', () => {
  it('adds new rows, updates kept rows and deletes removed ones', () => {
    const rows = [{ id: 'a', name: 'Ann' }, { name: 'New' }]
    const { toInsert, toUpdate, toDelete } = diffRows(['a', 'b'], rows)
    expect(toInsert).toEqual([{ name: 'New' }])
    expect(toUpdate).toEqual([{ id: 'a', name: 'Ann' }])
    expect(toDelete).toEqual(['b'])
  })

  it('deletes everything when the form is emptied', () => {
    expect(diffRows(['a'], [])).toEqual({ toInsert: [], toUpdate: [], toDelete: ['a'] })
  })
})

describe('diffSchools', () => {
  it('adds only new schools and removes deselected ones', () => {
    expect(diffSchools(['s1', 's2'], ['s1', 's3'])).toEqual({ toAdd: ['s3'], toRemove: ['s2'] })
  })

  it('does nothing when nothing changed', () => {
    expect(diffSchools(['s1', 's2'], ['s2', 's1'])).toEqual({ toAdd: [], toRemove: [] })
  })
})

describe('deleteEventBlocker', () => {
  it('names how many students applied', () => {
    expect(deleteEventBlocker({ eventApplications: 3, schoolApplications: 0, leadSources: 0 }))
      .toBe('This event has 3 student applications; remove them first.')
    expect(deleteEventBlocker({ eventApplications: 1, schoolApplications: 0, leadSources: 0 }))
      .toBe('This event has 1 student application; remove it first.')
  })

  it('also refuses while school applications or lead sources point at it', () => {
    expect(deleteEventBlocker({ eventApplications: 0, schoolApplications: 2, leadSources: 0 })).toMatch(/2 school applications/)
    expect(deleteEventBlocker({ eventApplications: 0, schoolApplications: 0, leadSources: 1 })).toMatch(/1 student found us/)
  })

  it('allows a delete when nothing points at it', () => {
    expect(deleteEventBlocker({ eventApplications: 0, schoolApplications: 0, leadSources: 0 })).toBeNull()
  })
})
