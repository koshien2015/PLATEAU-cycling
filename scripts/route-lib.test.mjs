import assert from 'node:assert/strict'
import { test } from 'node:test'
import { rangesWhere, resample, smoothHeights } from './route-lib.mjs'

const s = Array.from({ length: 121 }, (_, i) => i * 5)
const grades = (h) => h.slice(1).map((x, i) => Math.abs(x - h[i]) / 5)

test('一定の坂はそのまま保つ', () => {
  const h = s.map((x) => 50 + x * 0.05)
  smoothHeights(s, h, []).forEach((x, i) => assert.ok(Math.abs(x - h[i]) < 0.01))
})
test('坂の途中のこぶだけを除く', () => {
  const clean = s.map((x) => 50 + x * 0.03)
  const bumpy = clean.map((x, i) => (s[i] >= 280 && s[i] <= 330 ? x + 8 : x))
  const out = smoothHeights(s, bumpy, [])
  assert.ok(Math.max(...grades(out)) < 0.08)
  out.forEach((x, i) => assert.ok(Math.abs(x - clean[i]) < 1.5, `s=${s[i]}: ${x - clean[i]}`))
})
test('橋の下に落ちた高さは両端から補間する', () => {
  const h = s.map((x) => (x > 200 && x < 220 ? 30 : 50))
  smoothHeights(s, h, [[200, 220]]).forEach((x) => assert.ok(Math.abs(x - 50) < 0.01))
})
test('補間は 5m 以下で元の頂点を残す', () => {
  const out = resample([[140, 36], [140, 36.0001], [140, 36.0002]])
  assert.ok(out.some((p) => p[1] === 36.0001))
  assert.equal(out.length, 7)
})
test('条件に当てはまる地点を、前後の余白をつけた区間にまとめる', () => {
  const at = [0, 3, 6, 9, 12, 15, 18, 21, 24]
  const hit = at.map((x) => x === 0 || x === 3 || x === 15 || x === 18)
  assert.deepEqual(rangesWhere(at, hit, 1.5), [[0, 4.5], [13.5, 19.5]])
  assert.deepEqual(rangesWhere(at, hit, 6), [[0, 24]])
  assert.deepEqual(rangesWhere(at, at.map(() => false), 1.5), [])
})
