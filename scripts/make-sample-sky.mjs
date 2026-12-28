// テスト用の架空の空中回廊 data/routes/sample-sky.geojson を作る。1 周 600m。場所は sample と同じで、実在の道とは関係ない。
import { writeFileSync } from 'node:fs'
import { loopPoints, toLonLat, wavyLoop } from './sky-course.mjs'

const GROUND_M = 49
const local = loopPoints(wavyLoop(0), 600)
const coordinates = local.map((p, i) => {
  const [lon, lat] = toLonLat([140, 36], p)
  // 最大の勾配は約 4.7%
  const h = GROUND_M + 40 - 4.5 * Math.cos((i / (local.length - 1)) * 2 * Math.PI)
  return [+lon.toFixed(7), +lat.toFixed(7), +h.toFixed(2)]
})
coordinates[coordinates.length - 1] = [...coordinates[0]]
writeFileSync(
  new URL('../data/routes/sample-sky.geojson', import.meta.url),
  JSON.stringify({
    type: 'Feature',
    properties: {
      id: 'sample-sky', version: 1, name: 'サンプル回廊（架空）', kind: 'sky', heightDatum: 'ellipsoidal',
      ground: coordinates.map(() => GROUND_M), buildingTilesets: ['/sample-buildings/tileset.json'],
      source: 'scripts/make-sample-sky.mjs', attribution: '',
    },
    geometry: { type: 'LineString', coordinates },
  }) + '\n',
)
