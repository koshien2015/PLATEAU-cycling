import { expect, test } from 'vitest'
import { inOrder } from './catalog'
import { loadRoute } from './route'

/** peakM まで上って戻る、長さ約 1.1km の周回 */
const sky = (id: string, peakM: number) =>
  loadRoute({
    properties: { id, version: 1, name: id, kind: 'sky', buildingTilesets: [], ground: Array(5).fill(0) },
    geometry: { type: 'LineString', coordinates: [[140, 36, 40], [140, 36.0025, 40 + peakM / 2], [140, 36.005, 40 + peakM], [140, 36.0025, 40 + peakM / 2], [140, 36, 40]] },
  })
const street = loadRoute({
  properties: { id: 'street', version: 1, name: 'street', buildingTilesets: [] },
  geometry: { type: 'LineString', coordinates: [[140, 36, 0], [140, 36.01, 0]] },
})

test('空中回廊を先に、その中では坂のゆるいコースを先に並べる', () => {
  expect(inOrder([street, sky('hard', 30), sky('gentle', 8)]).map((r) => r.id)).toEqual(['gentle', 'hard', 'street'])
})
