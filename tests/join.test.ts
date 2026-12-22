import { expect, it } from 'vitest'
import { codeIn } from '../src/online/join'

it('finds the sign-up code in either kind of link', () => {
  expect(codeIn('?join=dragon-club', '')).toBe('dragon-club')
  expect(codeIn('?utm=x&join=dragon-club&y=1', '')).toBe('dragon-club')
  expect(codeIn('', '#join=dragon-club')).toBe('dragon-club')
  expect(codeIn('?join=two%20words', '')).toBe('two words')
  expect(codeIn('?join=100%', '')).toBe('100%')
  expect(codeIn('', '')).toBe('')
})
