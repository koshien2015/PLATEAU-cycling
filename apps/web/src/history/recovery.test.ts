import { expect, test } from 'vitest'
import { createRecovery } from './recovery'

const now = (heartRateBpm: number | null = 150) => ({ heartRateBpm, powerW: 0 })

test('ゴールから 60 秒まで 1 秒ごとに測る', () => {
  const r = createRecovery()
  for (let s = 0; s < 60; s++) expect(r.add(s, now())).toBe('measuring')
  expect(r.add(60, now())).toBe('done')
  expect(r.samples).toHaveLength(61)
  expect(r.samples[3]).toEqual({ s: 3, heartRateBpm: 150, powerW: 0 })
})
test('心拍がなければ、待たせずにやめる', () => {
  const r = createRecovery()
  for (let s = 0; s < 5; s++) r.add(s, now(null))
  expect(r.add(5, now(null))).toBe('stopped')
})
test('画面を離れるなどして間が空いたら、やめる', () => {
  const r = createRecovery()
  r.add(0, now())
  expect(r.add(1, now())).toBe('measuring')
  expect(r.add(9, now())).toBe('stopped')
  expect(r.add(10, now())).toBe('stopped')
})
