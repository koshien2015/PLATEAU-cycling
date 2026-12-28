import { useMemo, useState } from 'react'
import { bestCurve, type Insight } from '../history/insights'
import { formatLength } from './format'

const RECENT_DAYS = 60
const [WIDTH, HEIGHT, LEFT, BOTTOM, TOP, RIGHT] = [560, 260, 52, 28, 14, 18]

const day = (ms: number) => new Date(ms).toLocaleDateString('ja-JP', { month: 'numeric', day: 'numeric' })

/** 長さごとの最高の平均パワー。今回と、これまでの最高を重ねる */
export function PowerCurve({ all, ride, onWatch }: { all: Insight[]; ride: Insight; onWatch: ((fromS: number) => void) | null }) {
  const [pointed, setPointed] = useState<number | null>(null)
  const { best, recent, alone } = useMemo(() => ({
    best: bestCurve(all, ride.mode),
    recent: bestCurve(all, ride.mode, Date.now() - RECENT_DAYS * 86_400_000),
    alone: !all.some((r) => r.id !== ride.id && r.mode === ride.mode && r.curve.length),
  }), [all, ride])

  if (!ride.curve.length) return <p className="note">パワーの記録が足りないため、求められません。</p>

  const lengths = (alone ? ride.curve : best).map((c) => c.durationS)
  const watts = [...ride.curve, ...(alone ? [] : [...best, ...recent])].map((c) => c.watts)
  const step = Math.max(...watts) > 200 ? 50 : 20
  const [low, high] = [Math.max(0, Math.floor(Math.min(...watts) / step - 0.2) * step), Math.ceil(Math.max(...watts) / step) * step]
  const [first, last] = [lengths[0]!, lengths.at(-1)!]
  const x = (s: number) => LEFT + ((WIDTH - LEFT - RIGHT) * Math.log(s / first)) / Math.log(last / first || 1)
  const y = (w: number) => TOP + ((HEIGHT - TOP - BOTTOM) * (high - w)) / (high - low || 1)
  const line = (points: { durationS: number; watts: number }[]) => points.map((c, i) => `${i ? 'L' : 'M'}${x(c.durationS)},${y(c.watts)}`).join('')
  const grid = Array.from({ length: Math.round((high - low) / step) + 1 }, (_, i) => low + i * step)
  const same = (a: { watts: number }[], b: { watts: number }[]) => a.length === b.length && a.every((c, i) => c.watts === b[i]!.watts)
  // ほかの線とぴったり重なる線は描かない。値は表で見られる
  const series = [
    ...(alone || same(recent, best) || same(recent, ride.curve) ? [] : [{ key: 'recent', label: `最近 ${RECENT_DAYS} 日`, points: recent }]),
    ...(alone || same(best, ride.curve) ? [] : [{ key: 'best', label: '過去最高', points: best }]),
    { key: 'now', label: 'この走行', points: ride.curve },
  ]
  const at = (points: { durationS: number; watts: number }[], s: number) => points.find((c) => c.durationS === s)

  return (
    <div className="power-curve" data-testid="power-curve">
      <figure>
        <figcaption className="keys">
          {[...series].reverse().map((s) => <span key={s.key}><i data-series={s.key} />{s.label}</span>)}
        </figcaption>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-label="長さごとの最高の平均パワー。値は表にあります" onPointerLeave={() => setPointed(null)}>
          {grid.map((w) => (
            <g key={w}><line className="grid" x1={LEFT} x2={WIDTH - RIGHT} y1={y(w)} y2={y(w)} /><text x={LEFT - 8} y={y(w) + 4} textAnchor="end">{w}{w === high && ' W'}</text></g>
          ))}
          {pointed !== null && <line className="pointed" x1={x(pointed)} x2={x(pointed)} y1={TOP} y2={HEIGHT - BOTTOM} />}
          {series.map((s) => (
            <g key={s.key} data-series={s.key}>
              <path d={line(s.points)} />
              {s.points.map((c) => <circle key={c.durationS} cx={x(c.durationS)} cy={y(c.watts)} r={s.key === 'now' ? 5 : 4} />)}
            </g>
          ))}
          {lengths.map((s) => (
            <g key={s}>
              <text x={x(s)} y={HEIGHT - 8} textAnchor="middle">{formatLength(s)}</text>
              <rect x={x(s) - 26} y={0} width={52} height={HEIGHT} fill="transparent" onPointerEnter={() => setPointed(s)} onPointerDown={() => setPointed(s)} />
            </g>
          ))}
        </svg>
      </figure>
      <table>
        <thead><tr><th>長さ</th><th>この走行</th>{!alone && <><th>過去最高</th><th>最近 {RECENT_DAYS} 日</th></>}<th /></tr></thead>
        <tbody>
          {lengths.map((s) => {
            const [now, top, late] = [ride.curve.find((c) => c.durationS === s), best.find((c) => c.durationS === s), at(recent, s)]
            return (
              <tr key={s} data-pointed={pointed === s} data-testid={`curve-${s}`}>
                <th>{formatLength(s)}</th>
                <td><b>{now ? Math.round(now.watts) : '—'}</b>{now && ' W'}</td>
                {!alone && <td>{top!.rideId === ride.id ? <em>この走行</em> : <><b>{Math.round(top!.watts)}</b> W<small> {day(top!.startedAtMs)}</small></>}</td>}
                {!alone && <td><b>{late ? Math.round(late.watts) : '—'}</b>{late && ' W'}</td>}
                <td>{now && onWatch && <button type="button" onClick={() => onWatch(now.fromS)}>場面を見る</button>}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
