import { useMemo } from 'react'
import type { RideState } from '../ride/ride'
import { gradeAt, positionAt, type Route } from '../route/route'
import type { TelemetryView } from '../telemetry/client'
import { formatKm, formatTime } from './format'

function Metric(p: { id: string; label: string; value: string; unit?: string }) {
  return (
    <div className="metric">
      <span className="metric-label">{p.label}</span>
      <span className="metric-value" data-testid={p.id}>
        {p.value}
        {p.unit && <small> {p.unit}</small>}
      </span>
    </div>
  )
}

const whole = (v: number | null) => (v === null ? '—' : String(Math.round(v)))

const PROFILE_POINTS = 200

/** 1 周の起伏と、いまいる場所 */
function Profile({ route, distanceM }: { route: Route; distanceM: number }) {
  const { shape, y } = useMemo(() => {
    const heights = Array.from({ length: PROFILE_POINTS + 1 }, (_, i) =>
      positionAt(route, Math.min((route.lengthM * i) / PROFILE_POINTS, route.lengthM - 0.01)).h)
    const [low, high] = [Math.min(...heights), Math.max(...heights)]
    const y = (h: number) => 34 - (30 * (h - low)) / Math.max(1, high - low)
    return { y, shape: `M0,40 ${heights.map((h, i) => `L${(i * 1000) / PROFILE_POINTS},${y(h).toFixed(1)}`).join(' ')} L1000,40 Z` }
  }, [route])
  const at = ((distanceM % route.lengthM) / route.lengthM) * 100
  return (
    <div className="profile" aria-hidden>
      <svg viewBox="0 0 1000 40" preserveAspectRatio="none"><path d={shape} /></svg>
      <i style={{ left: `${at}%`, top: `${(y(positionAt(route, distanceM).h) / 40) * 100}%` }} />
    </div>
  )
}

export function Hud(p: { ride: RideState; view: TelemetryView; route: Route; laps: number }) {
  const { ride, view, route, laps } = p
  const progress = (ride.distanceM / (route.lengthM * laps)) * 100
  const sky = route.kind === 'sky'
  const lap = Math.min(laps, Math.floor(ride.distanceM / route.lengthM) + 1)
  return (
    <section className="hud" aria-label="走行情報">
      <div className="metrics">
        <Metric id="power" label={view.latest?.mode === 'mock' ? '模擬パワー' : '実測パワー'} value={whole(view.powerW)} unit="W" />
        <Metric id="speed" label="バーチャル速度" value={ride.speedKph.toFixed(1)} unit="km/h" />
        {sky && <Metric id="grade" label="勾配" value={(gradeAt(route, ride.distanceM) * 100).toFixed(1).replace(/^-(0\.0)$/, '$1')} unit="%" />}
        <Metric id="heart-rate" label="心拍" value={whole(view.heartRateBpm)} unit="bpm" />
        <Metric id="cadence" label="ケイデンス" value={whole(view.cadenceRpm)} unit="rpm" />
        <Metric id="distance" label={laps > 1 ? `走行距離（${lap} / ${laps} 周）` : '走行距離'} value={formatKm(ride.distanceM)} unit="km" />
        <Metric id="time" label="経過時間" value={formatTime(ride.rideTimeS)} />
      </div>
      {sky && <Profile route={route} distanceM={ride.distanceM} />}
      <div
        className="progress"
        role="progressbar"
        aria-label="コースの進み具合"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
        data-testid="progress"
      >
        <div style={{ width: `${progress}%` }} />
      </div>
    </section>
  )
}
