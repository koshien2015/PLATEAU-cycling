import assert from 'node:assert/strict'
import { test } from 'node:test'
import { crossRoads } from './cross-roads.mjs'
import { distanceM } from './route-lib.mjs'

const M_LAT = 1 / 111195
const M_LON = M_LAT / Math.cos((36 * Math.PI) / 180)
const at = ([x, y]) => [140 + x * M_LON, 36 + y * M_LAT]
const back = ([lon, lat]) => [Math.round((lon - 140) / M_LON), Math.round((lat - 36) / M_LAT)]
const way = (points, tags = {}) => ({ tags: { highway: 'residential', ...tags }, geometry: points.map(at).map(([lon, lat]) => ({ lon, lat })) })
const course = [[0, 0], [0, 100], [100, 100]].map(at)
const find = (ways, bridges = []) => crossRoads(course, ways, bridges)
const ends = (roads) => roads.map((r) => back(r.points.at(-1))).sort((a, b) => a[0] - b[0] || a[1] - b[1])

test('横切る道は、交差点から両側へ 45m ずつの 2 本になる', () => {
  const roads = find([way([[-200, 50], [200, 50]])])
  assert.deepEqual(ends(roads), [[-45, 50], [45, 50]])
  for (const r of roads) assert.deepEqual(back(r.points[0]), [0, 50])
})
test('コース自身の道は含めず、曲がり角の先へ続く部分だけを残す', () => {
  assert.deepEqual(ends(find([way([[0, 0], [0, 100], [0, 200]]), way([[0, 100], [100, 100]])])), [[0, 145]])
})
test('way が途中で分かれていても、まっすぐ続く道をたどる', () => {
  const roads = find([way([[0, 50], [-20, 50]]), way([[-20, 50], [-20, 90]]), way([[-100, 52], [-20, 50]])])
  const [end] = ends(roads)
  assert.equal(roads.length, 1)
  assert.ok(end[0] < -43 && end[1] <= 52)
})
test('立体交差、橋の下、歩道、駐車場の通路は除く', () => {
  const line = [[-60, 50], [60, 50]]
  for (const tags of [{ bridge: 'yes' }, { tunnel: 'yes' }, { layer: '1' }, { highway: 'footway' }, { highway: 'service', service: 'parking_aisle' }]) {
    assert.deepEqual(find([way(line, tags)]), [], JSON.stringify(tags))
  }
  assert.deepEqual(find([way(line)], [[40, 60]]), [])
})
test('ほぼ平行に近づく道と、短すぎる道は除く', () => {
  assert.deepEqual(find([way([[0, 10], [6, 60], [6, 90]]), way([[0, 50], [8, 50]])]), [])
})
test('道幅は width、車線数、道の種類の順に決める', () => {
  const half = (tags) => find([way([[0, 50], [60, 50]], tags)])[0].halfM
  assert.equal(half({ width: '8' }), 4)
  assert.equal(half({ lanes: '2' }), 3)
  assert.equal(half({}), 2.5)
  assert.equal(half({ width: '40' }), 7)
})
test('同じ向きに重なる道は 1 本にまとめる', () => {
  const roads = find([way([[0, 50], [60, 50]]), way([[0, 52], [60, 52]], { width: '8' })])
  assert.deepEqual(roads.map((r) => r.halfM), [4])
  assert.ok(distanceM(roads[0].points[0], at([0, 52])) < 0.1)
})
test('コースの終点から先へまっすぐ続く道も含める', () => {
  assert.deepEqual(ends(find([way([[0, 100], [100, 100], [200, 100]])])), [[145, 100]])
  assert.deepEqual(ends(find([way([[0, 100], [250, 100]])])), [[145, 100]])
  const [bridge] = find([way([[100, 100], [130, 100]], { bridge: 'yes', layer: '1' }), way([[130, 100], [200, 100]])])
  assert.deepEqual(back(bridge.points.at(-1)), [145, 100])
  assert.equal(bridge.level, true)
})
