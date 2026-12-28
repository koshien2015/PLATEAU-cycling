import { useMemo } from 'react'
import { positionAt, type Route } from '../route/route'
import { Digits } from './Digits'
import type { Stretch } from './events'

const [WIDTH, HEIGHT, STEPS] = [150, 46, 40]

/** 上りやゴール前の間だけ出し、残りを数え続ける */
export function StretchCard({ route, stretch }: { route: Route; stretch: Stretch }) {
  const { kind, from, to, leftM } = stretch
  const { line, y } = useMemo(() => {
    const at = (i: number) => positionAt(route, Math.min(from + ((to - from) * i) / STEPS, to - 0.01)).h
    const heights = Array.from({ length: STEPS + 1 }, (_, i) => at(i))
    const low = Math.min(...heights)
    // 平らに近い区間を、急な坂のように見せない
    const span = Math.max(12, Math.max(...heights) - low)
    const y = (t: number) => HEIGHT - 6 - ((HEIGHT - 12) * (heights[Math.round(t * STEPS)]! - low)) / span
    return { line: heights.map((_, i) => `${((i / STEPS) * WIDTH).toFixed(1)},${y(i / STEPS).toFixed(1)}`).join('L'), y }
  }, [route, from, to])
  const done = Math.min(1, Math.max(0, 1 - leftM / (to - from)))
  const x = done * WIDTH
  const area = `M0,${HEIGHT}L${line}L${WIDTH},${HEIGHT}Z`
  return (
    <div className="stretch" data-kind={kind} data-last={kind === 'final' && leftM <= 200} data-testid="stretch">
      <div className="stretch-text">
        <p>{kind === 'final' ? 'ゴールまで' : '頂上まで'}</p>
        <strong><Digits text={String(Math.ceil(leftM))} /><small> m</small></strong>
      </div>
      <div className="stretch-map">
        <p>{kind === 'final' ? 'ラスト' : <>上り {stretch.no}/{stretch.of}<b>平均 {(stretch.grade * 100).toFixed(1)}%</b></>}</p>
        <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} aria-hidden>
          <clipPath id="stretch-done"><rect width={x} height={HEIGHT} /></clipPath>
          <path d={area} className="rest" />
          <path d={area} className="done" clipPath="url(#stretch-done)" />
          <path d={`M${x},0V${HEIGHT}`} className="now" />
          <circle cx={x} cy={y(done)} r="4.5" />
        </svg>
      </div>
    </div>
  )
}
