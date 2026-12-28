import { expect, test } from 'vitest'
import { parseWeight } from './Controls'

test('体重は範囲内の数字だけを受け付ける', () => {
  expect([parseWeight('62.5'), parseWeight('30'), parseWeight('150')]).toEqual([62.5, 30, 150])
  expect(['', ' ', 'abc', '29', '151', '-60', null].map(parseWeight)).toEqual(Array(7).fill(null))
})
