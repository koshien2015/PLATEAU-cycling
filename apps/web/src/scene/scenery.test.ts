import { expect, test } from 'vitest'
import { loadRoute, offsetM, positionAt, type Route } from '../route/route'
import { CARRIAGEWAY_HALF_M, KERB_M, ROAD_HALF_M } from './road'
import { lampMesh, placeScenery, treeMesh } from './scenery'

const M_LAT = 1 / 111195
const M_LON = M_LAT / Math.cos((36 * Math.PI) / 180)
const at = ([x, y]: number[]) => [140 + x! * M_LON, 36 + y! * M_LAT]
const xy = (v: { lon: number; lat: number }) => [(v.lon - 140) / M_LON, (v.lat - 36) / M_LAT] as const
function routeOf(corners: number[][], props: object = {}): Route {
  const coordinates: number[][] = []
  corners.forEach((b, i) => {
    const a = corners[i - 1] ?? b
    const n = Math.max(1, Math.round(Math.hypot(b[0]! - a[0]!, b[1]! - a[1]!) / 5))
    for (let k = i ? 1 : n; k <= n; k++) coordinates.push([...at([0, 1].map((j) => a[j]! + ((b[j]! - a[j]!) * k) / n)), 40])
  })
  return loadRoute({
    type: 'Feature',
    properties: { id: 't', version: 1, name: 't', buildingTilesets: [], ...props },
    geometry: { type: 'LineString', coordinates },
  })
}
const line = [[0, 0], [0, 300]]

test('木と街灯が、両側の歩道の上に立つ', () => {
  const items = placeScenery(routeOf(line))
  for (const side of [-1, 1]) {
    const own = items.filter((i) => Math.sign(xy(i)[0]) === side)
    expect(own.filter((i) => i.kind === 'tree').length).toBeGreaterThan(15)
    expect(own.filter((i) => i.kind === 'lamp').length).toBeGreaterThan(3)
  }
  for (const i of items) {
    expect(Math.abs(xy(i)[0])).toBeGreaterThan(CARRIAGEWAY_HALF_M + 0.3)
    expect(Math.abs(xy(i)[0])).toBeLessThan(ROAD_HALF_M - 0.3)
    expect(i.h).toBeCloseTo(40 + KERB_M)
  }
})
test('互いに近すぎず、読み込み直しても同じ場所に立つ', () => {
  const items = placeScenery(routeOf(line))
  items.forEach((a, i) => items.slice(i + 1).forEach((b) => expect(Math.hypot(...offsetM(a, b))).toBeGreaterThan(3)))
  expect(placeScenery(routeOf(line))).toEqual(items)
})
test('建物のある所、交差点、橋の上の木を避ける', () => {
  const items = placeScenery(routeOf(line, {
    blocked: { left: [[100, 140]], right: [] },
    crossRoads: [{ halfM: 3, points: [[0, 200], [45, 200]].map(at) }],
    bridges: [[240, 280]],
  }))
  const near = (side: number, from: number, to: number) =>
    items.filter((i) => Math.sign(xy(i)[0]) === side && xy(i)[1] > from && xy(i)[1] < to)
  expect(near(-1, 100, 140)).toEqual([])
  expect(near(1, 100, 140).length).toBeGreaterThan(2)
  expect(near(1, 194, 206)).toEqual([])
  expect(near(-1, 190, 210).length).toBeGreaterThan(0)
  expect([...near(-1, 240, 280), ...near(1, 240, 280)].filter((i) => i.kind === 'tree')).toEqual([])
})
test('曲がり角の内側でも、車道の中には立たない', () => {
  const route = routeOf([[0, 0], [0, 61.3], [60, 71]])
  for (const i of placeScenery(route)) {
    let nearest = Infinity
    for (let s = 0; s <= route.lengthM; s += 0.25) nearest = Math.min(nearest, Math.hypot(...offsetM(positionAt(route, s), i)))
    expect(nearest).toBeGreaterThan(CARRIAGEWAY_HALF_M + 0.2)
  }
})
test('木の葉は人の頭より高く、形は軽い', () => {
  for (const seed of [0.1, 0.5, 0.9]) {
    const tree = treeMesh(seed), lamp = lampMesh()
    for (const m of [tree, lamp]) {
      expect(m.positions.length).toBe(m.colors.length)
      expect(m.positions.length % 3).toBe(0)
      expect(m.positions.flat().every(Number.isFinite)).toBe(true)
      expect(Math.min(...m.positions.map((p) => p[2]))).toBeLessThanOrEqual(0)
    }
    const spread = tree.positions.filter((p) => Math.hypot(p[0], p[1]) > 0.4)
    expect(Math.min(...spread.map((p) => p[2]))).toBeGreaterThan(2)
    expect(tree.positions.length / 3).toBeLessThan(200)
    expect(lamp.positions.length / 3).toBeLessThan(60)
  }
})
