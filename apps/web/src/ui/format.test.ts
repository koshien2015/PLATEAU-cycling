import { expect, test } from 'vitest'
import { formatKm, formatTime } from './format'

test('時間', () => {
  expect(formatTime(0)).toBe('0:00')
  expect(formatTime(65.9)).toBe('1:05')
  expect(formatTime(3725)).toBe('1:02:05')
})
test('距離は切り捨てて、まだ走っていない分を表示しない', () => {
  expect(formatKm(0)).toBe('0.00')
  expect(formatKm(999)).toBe('0.99')
  expect(formatKm(1192)).toBe('1.19')
})
