import { expect, test } from 'vitest'
import { loadRoute } from '../route/route'
import { WIND_KEEP_OUT_M, fovAt, rushAt, windStreaks } from './rush'

const degrees = (rad: number) => (rad * 180) / Math.PI

test('上りの速さでは普段の見え方のまま。速いほど視野が広がり、上限で止まる', () => {
  expect(rushAt(0)).toBe(0)
  expect(rushAt(18)).toBe(0)
  expect(degrees(fovAt('chase', rushAt(15)))).toBeCloseTo(60)
  const fovs = [20, 28, 36, 44, 50].map((kph) => fovAt('chase', rushAt(kph)))
  expect(fovs).toEqual([...fovs].sort((a, b) => a - b))
  expect(new Set(fovs).size).toBe(5)
  expect(rushAt(60)).toBe(1)
  expect(degrees(fovAt('eye', 1))).toBeLessThanOrEqual(80)
})
test('平地の時速 30km で、はっきり効く', () => {
  expect(degrees(fovAt('chase', rushAt(30)))).toBeGreaterThan(70)
})
test('離れて見る視点では視野を変えない', () => {
  for (const v of ['front', 'side', 'high'] as const) expect(degrees(fovAt(v, 1))).toBeCloseTo(60)
})

// 半径 200m の輪
const N = 250
const ring = Array.from({ length: N + 1 }, (_, i) => {
  const a = ((i % N) / N) * 2 * Math.PI
  return [140 + (200 * Math.sin(a)) / 90000, 36 + (200 * Math.cos(a)) / 111195, 70 + 10 * Math.sin(a)]
})
const route = loadRoute({
  properties: { id: 'sky', version: 1, name: '回廊', kind: 'sky', buildingTilesets: [], ground: ring.map(() => 20) },
  geometry: { type: 'LineString', coordinates: ring },
})
test('風の筋はコース全体にあり、走る所の正面をふさがない', () => {
  const streaks = windStreaks(route)
  for (let from = 0; from + 20 < route.lengthM; from += 20) {
    expect(streaks.filter((w) => w.s >= from && w.s < from + 20).length).toBeGreaterThan(5)
  }
  for (const w of streaks) {
    expect(Math.abs(w.x)).toBeGreaterThanOrEqual(WIND_KEEP_OUT_M)
    expect(w.up).toBeGreaterThan(0)
  }
  expect(streaks.some((w) => w.x < 0) && streaks.some((w) => w.x > 0)).toBe(true)
  expect(windStreaks(route)).toEqual(streaks)
})
