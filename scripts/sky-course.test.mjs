import assert from 'node:assert/strict'
import { test } from 'node:test'
import { deckHeights, loopPoints, wavyLoop } from './sky-course.mjs'

const grades = (h, stepM = 5) => h.map((x, i) => (h[(i + 1) % h.length] - x) / stepM)

test('ちょうど 5km で閉じ、点の間隔がそろい、急に曲がらない', () => {
  const p = loopPoints(wavyLoop(30), 5000)
  assert.deepEqual(p[0], p.at(-1))
  const steps = p.slice(1).map((q, i) => Math.hypot(q[0] - p[i][0], q[1] - p[i][1]))
  assert.ok(Math.abs(steps.reduce((a, b) => a + b) - 5000) < 5)
  assert.ok(Math.min(...steps) > 4.9 && Math.max(...steps) < 5.1)
  const heading = p.slice(1).map((q, i) => Math.atan2(q[0] - p[i][0], q[1] - p[i][1]))
  const turn = heading.map((a, i) => { const d = heading[(i + 1) % heading.length] - a; return Math.abs(Math.atan2(Math.sin(d), Math.cos(d))) })
  assert.ok(5 / Math.max(...turn) > 60, `最小半径 ${5 / Math.max(...turn)}m`)
})

test('起伏があり、継ぎ目でつながり、きつすぎない', () => {
  const h = deckHeights(Array(1000).fill(0), 40)
  assert.ok(Math.max(...h) - Math.min(...h) > 25)
  assert.ok(Math.max(...grades(h).map(Math.abs)) < 0.07)
})

test('高い建物は手前から上って越える', () => {
  const tops = Array(1000).fill(20)
  tops.fill(75, 995).fill(75, 0, 3)
  const h = deckHeights(tops, 40)
  tops.forEach((top, i) => assert.ok(h[i] >= top + 4.9, `${i}: ${h[i]}`))
  assert.ok(Math.max(...grades(h).map(Math.abs)) < 0.07)
})
