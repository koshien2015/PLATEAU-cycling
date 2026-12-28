import { expect, test } from 'vitest'
import { offsetM, positionAt, type Route } from '../route/route'
import { approach, approachAngle, blocksView, shotFrom, type Viewpoint } from './camera'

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

const RAD = 111195
// 北へまっすぐ 1km、2% の上り
const north = {
  kind: 'street', lengthM: 1000,
  points: Array.from({ length: 101 }, (_, i) => ({ lon: 140, lat: 36 + (i * 10) / RAD, h: 50 + i * 0.2, s: i * 10 })),
} as unknown as Route
const place = (v: Exclude<Viewpoint, 'eye'>, s = 500, x = 0) => {
  const { at, look } = shotFrom(north, v, s, x)
  const [east, ahead] = offsetM(positionAt(north, s), at)
  return { east, ahead, up: at.h - positionAt(north, s).h, look: offsetM(at, look) }
}
test('後ろ・前・横・上空の、それぞれの場所から選手を見る', () => {
  const chase = place('chase'), front = place('front'), side = place('side'), high = place('high')
  expect(chase.ahead).toBeLessThan(-5)
  expect(chase.look[1]).toBeGreaterThan(0)
  expect(front.ahead).toBeGreaterThan(5)
  expect(front.look[1]).toBeLessThan(0)
  expect(side.east).toBeGreaterThan(5)
  expect(side.look[0]).toBeLessThan(0)
  expect(high.up).toBeGreaterThan(12)
})
test('横位置が変わったら、横からの視点も一緒に動く', () => {
  expect(place('side', 500, 2).east - place('side', 500, 0).east).toBeCloseTo(2, 1)
})
test('道の終わりでも、前からの視点の向きが決まる', () => {
  const { look } = place('front', 1000)
  expect(Math.hypot(...look)).toBeGreaterThan(1)
})
test('カメラのすぐ前をふさぐ選手だけを隠す', () => {
  expect(blocksView('chase', 100, 0, { s: 92, x: 0 })).toBe(true)
  expect(blocksView('chase', 100, 0, { s: 103, x: 0 })).toBe(false)
  expect(blocksView('front', 100, 0, { s: 107, x: 0.2 })).toBe(true)
  expect(blocksView('front', 100, 0, { s: 98, x: 0 })).toBe(false)
  expect(blocksView('side', 100, 0, { s: 100, x: 2 })).toBe(false)
})
