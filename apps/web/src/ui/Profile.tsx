import { useMemo } from 'react'
import { ME, type Standing } from '../ride/race'
import { positionAt, type Route } from '../route/route'

const STEPS = 200
const [TOP, BASE] = [4, 40]

/** 1 周の起伏と、全員の場所。上りは橙、下りは青 */
export function Profile({ route, distanceM, rivals = [] }: { route: Route; distanceM: number | null; rivals?: Standing[] }) {
  const { up, down, flat, y } = useMemo(() => {
    const at = (i: number) => positionAt(route, Math.min((route.lengthM * i) / STEPS, route.lengthM - 0.01)).h
    const heights = Array.from({ length: STEPS + 1 }, (_, i) => at(i))
    const [low, high] = [Math.min(...heights), Math.max(...heights)]
    const y = (h: number) => 32 - ((32 - TOP) * (h - low)) / Math.max(1, high - low)
    const paths = { up: '', down: '', flat: '' }
    for (let i = 0; i < STEPS; i++) {
      const [a, b] = [heights[i]!, heights[i + 1]!]
      const grade = (b - a) / (route.lengthM / STEPS)
      const [x0, x1] = [(i * 1000) / STEPS, ((i + 1) * 1000) / STEPS + 0.6]
      paths[grade > 0.012 ? 'up' : grade < -0.012 ? 'down' : 'flat'] += `M${x0},${BASE}V${y(a).toFixed(1)}L${x1},${y(b).toFixed(1)}V${BASE}Z`
    }
    return { ...paths, y }
  }, [route])
  const place = (s: number) => ({
    left: `${((s % route.lengthM) / route.lengthM) * 100}%`,
    top: `${(y(positionAt(route, s).h) / BASE) * 100}%`,
  })
  return (
    <div className="profile" aria-hidden>
      <svg viewBox={`0 0 1000 ${BASE}`} preserveAspectRatio="none">
        <path className="flat" d={flat} />
        <path className="up" d={up} />
        <path className="down" d={down} />
      </svg>
      {distanceM !== null && <div className="past" style={{ width: place(distanceM).left }} />}
      <div className="flag" />
      {rivals.filter((r) => r.id !== ME.id).map((r) => (
        <i key={r.id} className="rival" style={{ ...place(r.distanceM), background: r.color }} />
      ))}
      {distanceM !== null && <i style={place(distanceM)} />}
    </div>
  )
}
