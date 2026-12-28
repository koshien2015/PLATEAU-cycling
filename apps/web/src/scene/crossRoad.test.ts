import { expect, test } from 'vitest'
import { loadRoute, type CrossRoad } from '../route/route'
import { MARKINGS_END_M, crossWalls, decodeX, layoutCross, levelCross } from './crossRoad'
import { CARRIAGEWAY_HALF_M, KERB_M, ROAD_HALF_M, roadRows } from './road'

const M_LAT = 1 / 111195
const M_LON = M_LAT / Math.cos((36 * Math.PI) / 180)
const at = ([x, y]: [number, number]) => ({ lon: 140 + x * M_LON, lat: 36 + y * M_LAT })
const xy = (v: { lon: number; lat: number }): [number, number] => [(v.lon - 140) / M_LON, (v.lat - 36) / M_LAT]
/** 北へ 100m、勾配 5% の道 */
const course = loadRoute({
  type: 'Feature',
  properties: { id: 't', version: 1, name: 't', buildingTilesets: [] },
  geometry: { type: 'LineString', coordinates: Array.from({ length: 21 }, (_, i) => [140, 36 + i * 5 * M_LAT, 40 + i * 0.25]) },
})
const road = (halfM: number, ...points: [number, number][]): CrossRoad => ({ halfM, points: points.map(at) })
const east = road(3, [0, 50], [45, 50])
const skew = road(3, [0, 50], [35, 80])

test.each([['直角', east], ['斜め', skew]])('%sに交わる道は、車道の端のすぐ内側から始まる', (_, r) => {
  const rows = layoutCross(course, r)!
  for (const v of rows[0]!) {
    expect(xy(v)[0]).toBeGreaterThan(CARRIAGEWAY_HALF_M - 0.8)
    expect(xy(v)[0]).toBeLessThan(CARRIAGEWAY_HALF_M)
    expect(v.s).toBeLessThan(0.4)
  }
  expect(Math.hypot(...xy(rows.at(-1)![1]!).map((c, i) => c - [0, 50][i]!) as [number, number])).toBeGreaterThan(43)
  expect(decodeX(rows[0]![0]!.x)).toEqual({ halfM: 3, x: -3 })
  expect(decodeX(rows[0]!.at(-1)!.x)).toEqual({ halfM: 3, x: 3 })
})
test('コースの終点から先へ続く道は、少し重ねてつなぎ、横断歩道は描かない', () => {
  const rows = layoutCross(course, road(6, [0, 100], [0, 145]))!
  for (const v of rows[0]!) expect(xy(v)[1]).toBeLessThan(99.8)
  for (const v of rows.flat()) expect(v.s).toBeGreaterThan(MARKINGS_END_M)
})
test('コースに沿うだけの道は作らない', () => {
  expect(layoutCross(course, road(3, [0, 20], [1, 60]))).toBeNull()
})
test('コースの近くではコースの路面に沿い、離れると地形に近づくが、急な坂にはしない', () => {
  const rows = layoutCross(course, east)!
  const level = (ground: number) => levelCross(rows, rows.map(() => ground))
  for (const v of level(60)[0]!) {
    const surface = 40 + xy(v)[1] * 0.05
    expect(v.h - surface).toBeGreaterThan(0.01)
    expect(v.h - surface).toBeLessThan(0.06)
  }
  const center = (r: ReturnType<typeof level>) => r.map((row) => row[1]!.h)
  expect(center(level(43)).at(-1)).toBeCloseTo(43, 1)
  const steep = center(level(60))
  for (let i = 1; i < steep.length; i++) expect(steep[i]! - steep[i - 1]!).toBeLessThan(0.25)
  expect(center(levelCross(rows, rows.map(() => undefined))).every(Number.isFinite)).toBe(true)
})
test('交差点では、その側の歩道だけを車道の高さまで下げる', () => {
  const kerb = (y: number, side: 0 | 6) => {
    const row = roadRows(course, [east]).find((r) => Math.abs(xy(r[3]!)[1] - y) < 1.01)!
    return row[side]!.h - row[3]!.h
  }
  expect(kerb(50, 6)).toBeCloseTo(0)
  expect(kerb(53, 6)).toBeCloseTo(0)
  expect(kerb(50, 0)).toBeCloseTo(KERB_M)
  expect(kerb(70, 6)).toBeCloseTo(KERB_M)
})
test('壁はコースの歩道の外側から立ち、ほかの道の中には立たない', () => {
  const rows = levelCross(layoutCross(course, east)!, [])
  const high = rows.map(() => 60)
  const [left, right] = crossWalls(east, [east, road(3, [20, 50], [20, 90])], rows, { left: high, right: high })
  left!.forEach(([, top], i) => {
    const [x] = xy(rows[i]![0]!)
    if (x < ROAD_HALF_M || Math.abs(x - 20) < 3) expect(top!.h).toBeLessThan(rows[i]![0]!.h)
    else expect(top!.h).toBe(60)
  })
  expect(right!.filter(([, top]) => top!.h === 60).length).toBeGreaterThan(15)
})
