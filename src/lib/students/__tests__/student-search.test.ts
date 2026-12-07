import { describe, expect, it } from 'vitest'
import { studentSearchWords } from '../student-search'

describe('studentSearchWords', () => {
  it('splits on spaces, case and extra spaces aside', () => {
    expect(studentSearchWords('  Tai   Man CHAN ')).toEqual(['Tai', 'Man', 'CHAN'])
  })

  it('treats punctuation next to a word as a separator (UAT QA, Dec)', () => {
    expect(studentSearchWords('[Lily] {Chan}; "Ho"!')).toEqual(['Lily', 'Chan', 'Ho'])
    expect(studentSearchWords('Wong: A/B')).toEqual(['Wong', 'A', 'B'])
  })

  it('keeps Chinese names and student codes whole', () => {
    expect(studentSearchWords('陳大文 S000123')).toEqual(['陳大文', 'S000123'])
  })

  it('returns nothing for punctuation only', () => {
    expect(studentSearchWords('()[];:')).toEqual([])
  })
})
