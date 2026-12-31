import { expect, test } from 'vitest'
import { formatDiff, formatGap, formatKm, formatLap, formatTime } from './format'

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
test('タイム差は 1 分未満なら 0.1 秒まで、1 分以上なら分と秒で示す', () => {
  expect(formatGap(0.04)).toBe('0.0')
  expect(formatGap(-3.26)).toBe('3.3')
  expect(formatGap(59.97)).toBe('1:00')
  expect(formatGap(65.4)).toBe('1:05')
})
test('区間タイムは 0.1 秒まで。繰り上がりで 60 秒にならない', () => {
  expect(formatLap(5.04)).toBe('0:05.0')
  expect(formatLap(112.34)).toBe('1:52.3')
  expect(formatLap(59.97)).toBe('1:00.0')
})
test('ベストとの差は、速ければ −、遅ければ +', () => {
  expect(formatDiff(-2.31)).toBe('−2.3')
  expect(formatDiff(0.96)).toBe('+1.0')
  expect(formatDiff(-0.04)).toBe('±0.0')
  expect(formatDiff(75.5)).toBe('+1:15.5')
})
