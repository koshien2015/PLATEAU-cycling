import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { headingAt, loadRoute, positionAt } from './route'

const dir = join(import.meta.dirname, '../../../../data/routes')
const read = (file: string) => loadRoute(JSON.parse(readFileSync(join(dir, file), 'utf8')))
const local = existsSync(join(dir, 'local'))
  ? readdirSync(join(dir, 'local')).filter((f) => f.endsWith('.geojson')).map((f) => `local/${f}`)
  : []

test('交差する道は省略でき、あれば座標の列として読む', () => {
  const coords = [[140, 36], [140, 36.001]]
  expect(line(coords).crossRoads).toEqual([])
  const points = [[140, 36.0005], [140.0004, 36.0005]]
  expect(line(coords, { crossRoads: [{ halfM: 3, points }] }).crossRoads).toEqual([
    { halfM: 3, level: false, points: points.map(([lon, lat]) => ({ lon, lat })) },
  ])
  expect(() => line(coords, { crossRoads: [{ halfM: 3, points: [[140, 36]] }] })).toThrow('交差する道')
})

const line = (coords: number[][], props: object = {}) =>
  loadRoute({
    type: 'Feature',
    properties: { id: 't', version: 1, name: 't', buildingTilesets: [], ...props },
    geometry: { type: 'LineString', coordinates: coords.map(([lon, lat, h = 0]) => [lon, lat, h]) },
  })

describe.each(['sample.geojson', 'sample-sky.geojson', ...local])('%s', (file) => {
  const route = read(file)

  test('間隔・高さ・勾配が妥当', () => {
    expect(route.lengthM).toBeGreaterThan(500)
    for (let i = 1; i < route.points.length; i++) {
      const a = route.points[i - 1]!, b = route.points[i]!, ds = b.s - a.s
      expect(ds).toBeGreaterThan(0)
      expect(ds).toBeLessThanOrEqual(5.02)
      expect(Number.isFinite(b.h)).toBe(true)
      if (ds > 1) expect(Math.abs(b.h - a.h) / ds).toBeLessThan(0.15)
    }
  })
  test.runIf(route.kind === 'street')('範囲外は端に clamp', () => {
    expect(positionAt(route, -10)).toEqual(positionAt(route, 0))
    expect(positionAt(route, 1e9)).toEqual(positionAt(route, route.lengthM))
  })
  test('方位は連続し、終点でも有限', () => {
    let prev = headingAt(route, 0)
    for (let s = 0.5; s <= route.lengthM; s += 0.5) {
      const h = headingAt(route, s)
      expect(Math.abs(Math.atan2(Math.sin(h - prev), Math.cos(h - prev)))).toBeLessThan(0.35)
      prev = h
    }
    expect(Number.isFinite(headingAt(route, route.lengthM))).toBe(true)
  })
})

test('sample は約1.19km', () => {
  const { lengthM } = read('sample.geojson')
  expect(lengthM).toBeGreaterThan(1150)
  expect(lengthM).toBeLessThan(1240)
})
test('緯度0.01度は約1112m、途中の位置と高さは補間', () => {
  const r = line([[140, 36, 10], [140, 36.01, 20]])
  expect(r.lengthM).toBeCloseTo(1112, 0)
  const mid = positionAt(r, r.lengthM / 2)
  expect(mid.lat).toBeCloseTo(36.005, 6)
  expect(mid.h).toBeCloseTo(15, 6)
})
test('真北と真東', () => {
  expect(headingAt(line([[140, 36], [140, 36.01]]), 0)).toBeCloseTo(0, 3)
  expect(headingAt(line([[140, 36], [140.01, 36]]), 0)).toBeCloseTo(Math.PI / 2, 2)
})
test('重複した点は取り除く', () => {
  expect(line([[140, 36], [140, 36], [140, 36.01]]).points).toHaveLength(2)
})
test('座標2点未満、version 欠落、数値でない座標は拒否', () => {
  expect(() => loadRoute({ type: 'Feature' })).toThrow()
  expect(() => line([[140, 36]])).toThrow()
  expect(() => line([[140, 36], [140, 36.01]], { version: undefined })).toThrow()
  expect(() => line([[140, 36], [140, Number.NaN]])).toThrow()
})
