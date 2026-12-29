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
test('途中で画面を離れて間が空いても、1 分の時点に戻っていれば測りきる', () => {
  const r = createRecovery()
  r.add(0, now())
  expect(r.add(1, now())).toBe('measuring')
  expect(r.add(40, now())).toBe('measuring')
  expect(r.add(60, now())).toBe('done')
})
test('1 分の時点で心拍が途切れていたら、65 秒まで待つ', () => {
  const r = createRecovery()
  r.add(0, now())
  expect(r.add(60, now(null))).toBe('measuring')
  expect(r.add(63, now(120))).toBe('done')
})
test('1 分の時点の心拍がなければ、やめる', () => {
  const r = createRecovery()
  r.add(0, now())
  expect(r.add(90, now())).toBe('stopped')
  expect(r.add(91, now())).toBe('stopped')
  expect(r.samples).toHaveLength(1)
})
test('1 分の時点で途切れても、直前の 5 秒に心拍があれば待たない', () => {
  const r = createRecovery()
  r.add(0, now())
  r.add(57, now())
  expect(r.add(60, now(null))).toBe('done')
})
