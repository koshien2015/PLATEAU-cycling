// テストと CI 用の架空ルート data/routes/sample.geojson を作る。実在の道路とは関係ない。
import { writeFileSync } from 'node:fs'
import { resample } from './route-lib.mjs'

const M_LAT = 1 / 111195
const M_LON = M_LAT / Math.cos((36 * Math.PI) / 180)
const corners = [[0, 0, 40], [0, 300, 40], [300, 300, 52], [300, 600, 52], [590, 600, 45]]
const coordinates = resample(corners.map(([x, y, h]) => [140 + x * M_LON, 36 + y * M_LAT, h])).map(
  ([lon, lat, h]) => [+lon.toFixed(7), +lat.toFixed(7), +h.toFixed(2)],
)
writeFileSync(
  new URL('../data/routes/sample.geojson', import.meta.url),
  JSON.stringify({
    type: 'Feature',
    properties: {
      id: 'sample', version: 1, name: 'サンプルコース（架空）', heightDatum: 'ellipsoidal',
      bridges: [], buildingTilesets: [], source: 'scripts/make-sample-route.mjs', attribution: '',
    },
    geometry: { type: 'LineString', coordinates },
  }) + '\n',
)
