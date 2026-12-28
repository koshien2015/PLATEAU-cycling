import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layoutBuildings } from './sample-buildings.mjs'

const corners = [[0, 0, 40], [0, 300, 40], [300, 300, 52]]

test('架空の建物は道の両側に並び、道から 9m 以上離れる', () => {
  const list = layoutBuildings(corners)
  assert.ok(list.length > 25)
  assert.ok(list.some((b) => b.x < 0 && b.y < 250) && list.some((b) => b.x > 0 && b.y < 250))
  for (const b of list) {
    for (let i = 1; i < corners.length; i++) {
      for (let t = 0; t <= 1; t += 0.01) {
        const [x, y] = [0, 1].map((k) => corners[i - 1][k] + (corners[i][k] - corners[i - 1][k]) * t)
        const gap = Math.hypot(Math.max(0, Math.abs(x - b.x) - b.w / 2), Math.max(0, Math.abs(y - b.y) - b.d / 2))
        assert.ok(gap >= 9, `(${b.x}, ${b.y}) が道に近すぎる: ${gap}`)
      }
    }
  }
})
test('同じコースからは、いつも同じ建物ができる', () => {
  assert.deepEqual(layoutBuildings(corners), layoutBuildings(corners))
})
