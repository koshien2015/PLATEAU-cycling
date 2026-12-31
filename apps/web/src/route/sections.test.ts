import { expect, test } from 'vitest'
import type { Route } from './route'
import { sectionsOf } from './sections'

/** [距離, 高さ] を直線でつないだ道 */
const course = (kind: Route['kind'], ...shape: [number, number][]) => {
  const points = shape.slice(1).flatMap(([b, y], i) => {
    const [a, x] = shape[i]!
    return Array.from({ length: (b - a) / 10 }, (_, k) => ({ lon: 0, lat: 0, s: a + k * 10, h: x + ((y - x) * k * 10) / (b - a) }))
  })
  const [s, h] = shape.at(-1)!
  return { kind, lengthM: s, points: [...points, { lon: 0, lat: 0, s, h }] } as unknown as Route
}
const cut = (r: Route) => sectionsOf(r).map((s) => [s.from, s.to, s.slope])

test('上りと下りの変わり目で区切る', () => {
  expect(cut(course('sky', [0, 4], [700, 0], [1600, 8], [2300, 1], [3200, 5]))).toEqual([
    [0, 700, 'down'], [700, 1600, 'up'], [1600, 2300, 'down'], [2300, 3200, 'up'],
  ])
})
test('小さな凹凸では区切らず、短すぎる区間は作らない', () => {
  expect(cut(course('sky', [0, 0], [400, 8], [500, 7], [1000, 16], [1600, 0]))).toEqual([[0, 1000, 'up'], [1000, 1600, 'down']])
  expect(cut(course('sky', [0, 8], [160, 0], [1000, 20], [1840, 0], [2000, 8]))).toEqual([[0, 1000, 'up'], [1000, 2000, 'down']])
})
test('坂を計算に入れない道路と、平らな回廊は、ほぼ同じ長さに分ける', () => {
  expect(cut(course('street', [0, 0], [600, 30], [1200, 0]))).toEqual([[0, 600, null], [600, 1200, null]])
  expect(cut(course('sky', [0, 5], [3200, 5]))).toHaveLength(4)
  expect(cut(course('street', [0, 0], [300, 0]))).toEqual([[0, 300, null]])
})
test('区間は 1 周をすき間なく覆い、番号が付く', () => {
  const list = sectionsOf(course('sky', [0, 4], [700, 0], [1600, 8], [3200, 4]))
  expect(list.map((s) => s.name)).toEqual(['S1', 'S2', 'S3'])
  list.slice(1).forEach((s, i) => expect(s.from).toBe(list[i]!.to))
  expect(list.at(-1)!.to).toBe(3200)
})
