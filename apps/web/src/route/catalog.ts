import { loadRoute, type Route } from './route'

const files = import.meta.glob<string>(
  ['../../../../data/routes/sample*.geojson', '../../../../data/routes/local/*.geojson'],
  { query: '?raw', import: 'default', eager: true },
)

/** 実コースがあればそれだけを、なければ架空のサンプルを返す。?route=<id> で明示的に選べる。 */
export function availableRoutes(search = location.search): Route[] {
  const all = Object.values(files).map((text) => loadRoute(JSON.parse(text)))
  const wanted = new URLSearchParams(search).get('route')
  if (wanted) return all.filter((r) => r.id === wanted)
  // 空中回廊を先に並べ、最初に開くコースにする
  all.sort((a, b) => Number(b.kind === 'sky') - Number(a.kind === 'sky'))
  const real = all.filter((r) => !r.id.startsWith('sample'))
  return real.length ? real : all
}
