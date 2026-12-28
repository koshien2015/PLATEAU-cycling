import { expect, test } from 'vitest'
import { approach, approachAngle, cameraHeight } from './camera'

test('カメラは路面から1.6m、地形が高いときは地形から1.4m以上', () => {
  expect(cameraHeight(50, 50)).toBeCloseTo(51.6)
  expect(cameraHeight(50, 52)).toBeCloseTo(53.4)
  expect(cameraHeight(50, undefined)).toBeCloseTo(51.6)
  expect(cameraHeight(50, 45)).toBeCloseTo(51.6) // 橋の下の地形には落ちない
})
test('方位は北をまたぐとき近い方へ回る', () => {
  const from = (350 * Math.PI) / 180
  const next = approachAngle(from, (10 * Math.PI) / 180, 0.1, 0.5)
  expect(Math.cos(next - from)).toBeGreaterThan(Math.cos(0.1))
  expect(Math.sin(next - from)).toBeGreaterThan(0)
})
test('追従は時定数で 63%、dt 0 で不変', () => {
  expect(approach(0, 1, 0.5, 0.5)).toBeCloseTo(0.632, 3)
  expect(approach(0.3, 1, 0, 0.5)).toBe(0.3)
})
