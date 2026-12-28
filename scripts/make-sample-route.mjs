// テスト用の架空ルート data/routes/sample.geojson と、その建物を作る。実在の道路とは関係ない。
import { mkdirSync, writeFileSync } from 'node:fs'
import { resample } from './route-lib.mjs'
import { buildingsB3dm, buildingsTileset, layoutBuildings } from './sample-buildings.mjs'

const M_LAT = 1 / 111195
const M_LON = M_LAT / Math.cos((36 * Math.PI) / 180)
// 周囲の地形は約 49m の平地。それより低くすると、道が切り通しの底になる
const corners = [[0, 0, 49.5], [0, 300, 49.5], [300, 300, 52], [300, 600, 52], [593, 600, 49.5]]
// 横切る道、斜めの細い道、曲がり角の先へ続く道
const crossings = [[[0, 120], [45, 120], 3.5], [[0, 120], [-45, 120], 3.5], [[0, 210], [36, 237], 2], [[0, 300], [0, 345], 3]]
const coordinates = resample(corners.map(([x, y, h]) => [140 + x * M_LON, 36 + y * M_LAT, h])).map(
  ([lon, lat, h]) => [+lon.toFixed(7), +lat.toFixed(7), +h.toFixed(2)],
)
writeFileSync(
  new URL('../data/routes/sample.geojson', import.meta.url),
  JSON.stringify({
    type: 'Feature',
    properties: {
      id: 'sample', version: 1, name: 'サンプルコース（架空）', heightDatum: 'ellipsoidal',
      crossRoads: crossings.map(([a, b, halfM]) => ({
        halfM, points: [a, b].map(([x, y]) => [+(140 + x * M_LON).toFixed(7), +(36 + y * M_LAT).toFixed(7)]),
      })),
      bridges: [], buildingTilesets: ['/sample-buildings/tileset.json'], source: 'scripts/make-sample-route.mjs', attribution: '',
    },
    geometry: { type: 'LineString', coordinates },
  }) + '\n',
)

const out = new URL('../apps/web/public/sample-buildings/', import.meta.url)
mkdirSync(out, { recursive: true })
writeFileSync(new URL('buildings.b3dm', out), buildingsB3dm(layoutBuildings(corners, crossings)))
writeFileSync(new URL('tileset.json', out), JSON.stringify(buildingsTileset(140, 36, 'buildings.b3dm')) + '\n')
