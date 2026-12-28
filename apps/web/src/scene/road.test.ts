import { expect, test } from 'vitest'
import { loadRoute } from '../route/route'
import { CARRIAGEWAY_HALF_M, KERB_M, ROAD_HALF_M, clipOutlines, roadBase, roadRows, roadWalls, type RoadVertex } from './road'

const M_LAT = 1 / 111195
const M_LON = M_LAT / Math.cos((36 * Math.PI) / 180)
/** 角を [東 m, 北 m, 高さ m] で指定し、5m ごとに点を置く */
function routeOf(...corners: [number, number, number][]) {
  const coordinates: number[][] = []
  corners.forEach((b, i) => {
    const a = corners[i - 1]
    if (!a) return coordinates.push([140 + b[0] * M_LON, 36 + b[1] * M_LAT, b[2]])
    const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 5)
    for (let k = 1; k <= n; k++) {
      const [x, y, h] = [0, 1, 2].map((j) => a[j]! + ((b[j]! - a[j]!) * k) / n) as [number, number, number]
      coordinates.push([140 + x * M_LON, 36 + y * M_LAT, h])
    }
    return undefined
  })
  return loadRoute({
    type: 'Feature',
    properties: { id: 't', version: 1, name: 't', buildingTilesets: [] },
    geometry: { type: 'LineString', coordinates },
  })
}
const xy = (v: { lon: number; lat: number }): [number, number] => [(v.lon - 140) / M_LON, (v.lat - 36) / M_LAT]
const straight = routeOf([0, 0, 40], [0, 100, 50])

test('直線では車道と歩道が左右対称に並び、歩道は縁石の分だけ高い', () => {
  const rows = roadRows(straight)
  const row = rows[Math.floor(rows.length / 2)]!
  expect(xy(row[0]!)[0]).toBeCloseTo(-ROAD_HALF_M, 1)
  expect(xy(row.at(-1)!)[0]).toBeCloseTo(ROAD_HALF_M, 1)
  const road = 40 + row[0]!.s / 10
  for (const v of row) {
    if (Math.abs(v.x) < CARRIAGEWAY_HALF_M) expect(v.h).toBeCloseTo(road, 1)
    if (Math.abs(v.x) > CARRIAGEWAY_HALF_M + 0.01) expect(v.h).toBeCloseTo(road + KERB_M, 1)
  }
})
test('始点から終点まで途切れない', () => {
  const rows = roadRows(straight)
  expect(rows[0]![0]!.s).toBe(0)
  expect(rows.at(-1)![0]!.s).toBeCloseTo(straight.lengthM)
  for (let i = 1; i < rows.length; i++) expect(rows[i]![0]!.s - rows[i - 1]![0]!.s).toBeLessThanOrEqual(2.01)
})
test.each([['直角', [60, 60, 40]], ['鋭角', [-40, 20, 40]]] as [string, [number, number, number]][])(
  '%sの曲がり角でも、面が折り重ならない',
  (_, end) => {
    const rows = roadRows(routeOf([0, 0, 40], [0, 60, 40], end))
    const area = (a: RoadVertex, b: RoadVertex, c: RoadVertex) => {
      const [p, q, r] = [xy(a), xy(b), xy(c)]
      return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
    }
    for (let i = 1; i < rows.length; i++) {
      for (let j = 1; j < rows[i]!.length; j++) {
        const [a, b, c, d] = [rows[i - 1]![j - 1]!, rows[i - 1]![j]!, rows[i]![j]!, rows[i]![j - 1]!]
        expect(area(a, b, c), `s=${a.s} x=${a.x}`).toBeGreaterThan(-0.3)
        expect(area(a, c, d), `s=${a.s} x=${a.x}`).toBeGreaterThan(-0.3)
      }
    }
  },
)
test('縁の壁は、地形が高ければ地形まで、低ければ地形の下まで届く', () => {
  const rows = roadRows(straight)
  const flat = (h: number | undefined) => rows.map(() => h)
  const [left, right] = roadWalls(rows, { left: flat(60), right: flat(30) })
  for (const [bottom, top] of left) {
    expect(top!.h).toBeGreaterThanOrEqual(60)
    expect(bottom!.h).toBeLessThan(rows[0]![0]!.h + 10.2)
  }
  right.forEach(([bottom, top], i) => {
    expect(top!.h).toBeCloseTo(rows[i]!.at(-1)!.h)
    expect(bottom!.h).toBeLessThan(30)
  })
  const [unknown] = roadWalls(rows, { left: flat(undefined), right: flat(undefined) })
  unknown.forEach(([bottom, top]) => expect(top!.h - bottom!.h).toBeGreaterThan(1))
})
test('地形を切り抜く範囲は、必ず路面の内側に収まる', () => {
  const outlines = clipOutlines(roadRows(straight))
  expect(outlines.length).toBeGreaterThan(1)
  const points = outlines.flat().map(xy)
  for (const [x, y] of points) {
    expect(Math.abs(x)).toBeLessThan(ROAD_HALF_M)
    expect(y).toBeGreaterThan(-0.01)
    expect(y).toBeLessThan(100.01)
  }
  expect(Math.max(...points.map((p) => p[0]))).toBeGreaterThan(ROAD_HALF_M - 0.3)
})
test('曲がり角の内側の継ぎ目には壁を立てず、地形も残さない', () => {
  const rows = roadRows(routeOf([0, 0, 40], [0, 60, 40], [60, 60, 40]))
  const high = rows.map(() => 60)
  const [, right] = roadWalls(rows, { left: high, right: high })
  const seams = rows.flatMap((row, i) => (row.at(-1)!.x < ROAD_HALF_M - 0.01 ? [i] : []))
  expect(seams.length).toBeGreaterThan(2)
  for (const i of seams) expect(right[i]![1]!.h).toBeLessThan(40)
  // 右へ曲がる角の内側 (59, 1m 手前) は、どちらの腕からも切り抜かれている
  const outline = clipOutlines(rows).flat().map(xy)
  const nearest = Math.min(...outline.map(([x, y]) => Math.hypot(x - 2, y - 58)))
  expect(nearest).toBeLessThan(0.8)
})
test('曲がり角でも、路面と下敷きを合わせるとすき間がない', () => {
  const route = routeOf([0, 0, 40], [0, 60, 40], [60, 60, 40])
  const strips = [roadRows(route), roadBase(route)]
  const inside = (p: [number, number], t: RoadVertex[]) => {
    const [a, b, c] = t.map(xy) as [[number, number], [number, number], [number, number]]
    const side = (u: [number, number], v: [number, number]) => (v[0] - u[0]) * (p[1] - u[1]) - (v[1] - u[1]) * (p[0] - u[0])
    const d = [side(a, b), side(b, c), side(c, a)]
    return d.every((v) => v >= -1e-6) || d.every((v) => v <= 1e-6)
  }
  const triangles = strips.flatMap((rows) =>
    rows.slice(1).flatMap((row, i) =>
      row.slice(1).flatMap((d, j) => [
        [rows[i]![j]!, rows[i]![j + 1]!, d],
        [rows[i]![j]!, d, row[j]!],
      ]),
    ),
  )
  for (let x = 0.03; x < 5.5; x += 0.17) {
    for (let y = 54.5; y < 60; y += 0.17) {
      expect(triangles.some((t) => inside([x, y], t)), `(${x.toFixed(2)}, ${y.toFixed(2)})`).toBe(true)
    }
  }
  const top = roadRows(route), base = roadBase(route)
  base.forEach((row, i) => row.forEach((v) => expect(v.h).toBeLessThan(top[i]![3]!.h)))
})
test.each([60, 60.7, 61.3, 62])('角が横断面の間（%s m）にあっても、曲がり角の外側の幅は変わらない', (corner) => {
  for (const [end, outer] of [[[60, corner + 10, 40], 0], [[-60, corner - 10, 40], 6]] as [[number, number, number], number][]) {
    for (const row of roadRows(routeOf([0, 0, 40], [0, corner, 40], end))) {
      expect(Math.abs(row[outer]!.x), `s=${row[0]!.s}`).toBeCloseTo(ROAD_HALF_M)
    }
  }
})
