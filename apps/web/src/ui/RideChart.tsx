import { useMemo, useRef, useState, type MouseEvent } from 'react'
import type { SavedRideDetail } from '../history/api'
import { LANES, elevationOf, lanesOf, linePath, timeTicks, type Lane, type LaneKey } from '../history/series'
import { lastAt } from '../ride/ghost'
import type { Route } from '../route/route'
import { formatTime } from './format'

const HEIGHT = 100

export function LanePicker({ saved, lanes, onLanes }: { saved: SavedRideDetail; lanes: LaneKey[]; onLanes: (lanes: LaneKey[]) => void }) {
  const known = useMemo(() => lanesOf(saved, null).map((l) => l.key), [saved])
  return (
    <div className="lane-picker" role="group" aria-label="グラフに出す値">
      {LANES.filter((l) => known.includes(l.key)).map(({ key, label }) => (
        <button
          key={key} type="button" aria-pressed={lanes.includes(key)} data-testid={`lane-${key}`}
          onClick={() => onLanes(lanes.includes(key) ? lanes.filter((k) => k !== key) : [...lanes, key])}
        >
          {label}
        </button>
      ))}
    </div>
  )
}

const text = (lane: Lane, v: number | null | undefined) => (v === null || v === undefined ? '—' : v.toFixed(lane.digits))

interface Props {
  saved: SavedRideDetail
  route: Route | null
  lanes: LaneKey[]
  /** 再生位置。null なら、指した場所の値を見せる */
  elapsedS: number | null
  onSeek: (elapsedS: number) => void
}

/** 値ごとに段を分けて、同じ時間軸で重ねずに並べる。押した場所の時刻を返す */
export function RideChart({ saved, route, lanes, elapsedS, onSeek }: Props) {
  const clock = useMemo(() => saved.samples.map((s) => s.elapsedS), [saved])
  const endS = clock.at(-1) ?? 0
  const shown = useMemo(() => lanesOf(saved, lanes).map((lane) => ({
    ...lane, path: linePath(clock, lane.values, { endS, low: lane.low, high: lane.high, height: HEIGHT, flip: lane.key === 'rank' }),
  })), [saved, lanes, clock, endS])
  const hill = useMemo(() => {
    const heights = elevationOf(saved, route)
    if (!heights) return null
    const [low, high] = [heights.reduce((a, b) => Math.min(a, b)), heights.reduce((a, b) => Math.max(a, b))]
    return `${linePath(clock, heights, { endS, low: low - (high - low) * 0.15, high, height: HEIGHT })}V${HEIGHT}H0Z`
  }, [saved, route, clock, endS])

  const plot = useRef<HTMLDivElement>(null)
  const [pointedS, setPointedS] = useState<number | null>(null)
  const timeOf = (e: MouseEvent) => {
    const box = plot.current!.getBoundingClientRect()
    return Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * endS
  }
  const cursorS = elapsedS ?? pointedS
  const i = cursorS === null ? null : lastAt(clock, cursorS)

  return (
    <div className="ride-chart" data-testid="ride-chart">
      <div className="lane-names">
        {shown.map((lane) => (
          <div key={lane.key} className="lane-name" data-testid={`value-${lane.key}`}>
            <span>{lane.label}</span>
            {i === null
              ? lane.key === 'rank'
                ? <b>{text(lane, lane.values.at(-1))}<small> {lane.unit}</small></b>
                : <b>{text(lane, lane.average)}<small> {lane.unit}（最高 {text(lane, lane.highest)}）</small></b>
              : <b>{text(lane, lane.values[i])}<small> {lane.unit}</small></b>}
          </div>
        ))}
        {hill && <div className="lane-name hill"><span>コースの標高</span></div>}
        <div className="lane-time">{cursorS === null ? '平均' : formatTime(cursorS)}</div>
      </div>
      <div
        ref={plot}
        className="plot"
        data-testid="plot"
        data-scrub={elapsedS !== null}
        // 再生中はなぞって動かせる。それ以外は画面のスクロールを優先し、押して離したときだけ反応する
        onClick={(e) => elapsedS === null && onSeek(timeOf(e))}
        onPointerDown={(e) => {
          if (elapsedS === null) return
          e.currentTarget.setPointerCapture(e.pointerId)
          onSeek(timeOf(e))
        }}
        onPointerMove={(e) => {
          setPointedS(timeOf(e))
          if (elapsedS !== null && e.buttons) onSeek(timeOf(e))
        }}
        onPointerLeave={() => setPointedS(null)}
      >
        {shown.map((lane) => (
          <div key={lane.key} className="lane">
            <svg viewBox={`0 0 1000 ${HEIGHT}`} preserveAspectRatio="none" aria-hidden><path d={lane.path} /></svg>
            <span>{text(lane, lane.key === 'rank' ? lane.low : lane.high)}</span>
            <span>{text(lane, lane.key === 'rank' ? lane.high : lane.low)}</span>
          </div>
        ))}
        {hill && <div className="lane hill"><svg viewBox={`0 0 1000 ${HEIGHT}`} preserveAspectRatio="none" aria-hidden><path d={hill} /></svg></div>}
        <div className="axis">
          {timeTicks(endS).map((s) => <span key={s} style={{ left: `${(s / (endS || 1)) * 100}%` }}>{formatTime(s)}</span>)}
        </div>
        {cursorS !== null && <i className="cursor" style={{ left: `${(cursorS / (endS || 1)) * 100}%` }} />}
      </div>
    </div>
  )
}
