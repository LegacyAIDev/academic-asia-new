import { describe, expect, it } from 'vitest'
import { anyColumnContains, searchWords } from '../search-words'

describe('searchWords', () => {
  it('splits on spaces and on any punctuation that could break a filter', () => {
    expect(searchWords('Brighton, East (Sussex)')).toEqual(['Brighton', 'East', 'Sussex'])
    expect(searchWords('[Lily] "Chan"; x/y')).toEqual(['Lily', 'Chan', 'x', 'y'])
  })
  it('keeps emails, codes and Chinese; a hyphen separates words', () => {
    expect(searchWords('lily.chan@example.com S000123 Saint-Jean 聖約翰')).toEqual(['lily.chan@example.com', 'S000123', 'Saint', 'Jean', '聖約翰'])
  })
  it('gives nothing for empty or punctuation-only input', () => {
    expect(searchWords('')).toEqual([])
    expect(searchWords(' ,() ')).toEqual([])
    expect(searchWords(null)).toEqual([])
  })
})

describe('anyColumnContains', () => {
  it('matches the word anywhere in any column', () => {
    expect(anyColumnContains('Eton', ['name', 'city'])).toBe('name.ilike.%Eton%,city.ilike.%Eton%')
  })
})
