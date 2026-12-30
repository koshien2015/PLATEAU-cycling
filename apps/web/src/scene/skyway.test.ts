import { expect, test } from 'vitest'
import { headingAt, loadRoute, offsetM, positionAt } from '../route/route'
import { DECK_HALF_M, skywayMesh } from './skyway'

// 半径 200m の輪。高さは 60〜80m
const N = 250
const ring = Array.from({ length: N + 1 }, (_, i) => {
  const a = ((i % N) / N) * 2 * Math.PI
  return [140 + (200 * Math.sin(a)) / 90000, 36 + (200 * Math.cos(a)) / 111195, 70 + 10 * Math.sin(a)]
})
const geojson = (over = {}) => ({
  properties: { id: 'sky', version: 1, name: '回廊', kind: 'sky', buildingTilesets: [], ground: ring.map(() => 20), ...over },
  geometry: { type: 'LineString', coordinates: ring },
})
const route = loadRoute(geojson())

test('周回コースでは、終わりの先が始まりにつながる', () => {
  expect(route.kind).toBe('sky')
  const [a, b] = [positionAt(route, 30), positionAt(route, route.lengthM * 2 + 30)]
  expect(Math.hypot(...offsetM(a, b))).toBeLessThan(0.01)
  const turn = headingAt(route, route.lengthM + 2) - headingAt(route, route.lengthM - 2)
  expect(Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)))).toBeLessThan(0.05)
})
test('閉じていない回廊や、地面の高さが足りないデータは受け付けない', () => {
  const open = { ...geojson({ ground: ring.slice(5).map(() => 20) }), geometry: { type: 'LineString', coordinates: ring.slice(0, -5) } }
  expect(() => loadRoute(open)).toThrow('閉じて')
  expect(() => loadRoute(geojson({ ground: [1, 2] }))).toThrow('地面')
})
test('路面は 8m 幅で一周つながり、柱は地面に届く', () => {
  const mesh = skywayMesh(route)
  expect(mesh.vertices.length).toBeGreaterThan(1000)
  expect(Math.max(...mesh.indices)).toBeLessThan(mesh.vertices.length)
  const deck = mesh.vertices.filter((v) => v.deck)
  expect(Math.max(...deck.map((v) => Math.abs(v.x)))).toBeCloseTo(DECK_HALF_M)
  expect(Math.max(...deck.map((v) => v.s))).toBeCloseTo(route.lengthM)
  expect(Math.min(...mesh.vertices.map((v) => v.h))).toBeLessThan(20.1)
  expect(mesh.vertices.every((v) => [v.lon, v.lat, v.h, ...v.color].every(Number.isFinite))).toBe(true)
})
test('両脇に、目の高さを越える柱が 10m おきに立つ', () => {
  const { vertices } = skywayMesh(route)
  for (const side of [-1, 1]) {
    const tall = vertices.filter((v) => v.x * side > DECK_HALF_M && v.h - positionAt(route, v.s).h > 2 && v.s > 5)
    for (let s = 10; s + 11 < route.lengthM; s += 10) expect(tall.some((v) => v.s >= s && v.s < s + 11)).toBe(true)
  }
})
