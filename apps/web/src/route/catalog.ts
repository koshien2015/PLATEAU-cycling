import { gradeAt, loadRoute, type Route } from './route'

const files = import.meta.glob<string>(
  ['../../../../data/routes/sample*.geojson', '../../../../data/routes/local/*.geojson'],
  { query: '?raw', import: 'default', eager: true },
)

const steepest = (route: Route) => Math.max(...route.points.map((p) => gradeAt(route, p.s)))

/** 空中回廊を先に、坂のゆるい順に並べる。先頭が最初に開くコースになる */
export const inOrder = (routes: Route[]): Route[] =>
  [...routes].sort((a, b) => Number(b.kind === 'sky') - Number(a.kind === 'sky') || steepest(a) - steepest(b))

/** 実コースがあればそれだけを、なければ架空のサンプルを返す。?route=<id> で明示的に選べる。 */
export function availableRoutes(search = location.search): Route[] {
  const all = inOrder(Object.values(files).map((text) => loadRoute(JSON.parse(text))))
  const wanted = new URLSearchParams(search).get('route')
  if (wanted) return all.filter((r) => r.id === wanted)
  const real = all.filter((r) => !r.id.startsWith('sample'))
  return real.length ? real : all
}
