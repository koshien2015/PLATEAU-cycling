import type { RideState } from '../ride/ride'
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

export function Hud(p: { ride: RideState; view: TelemetryView; routeLengthM: number }) {
  const { ride, view } = p
  const progress = (ride.distanceM / p.routeLengthM) * 100
  return (
    <section className="hud" aria-label="走行情報">
      <div className="metrics">
        <Metric id="power" label={view.latest?.mode === 'mock' ? '模擬パワー' : '実測パワー'} value={whole(view.powerW)} unit="W" />
        <Metric id="speed" label="バーチャル速度" value={ride.speedKph.toFixed(1)} unit="km/h" />
        <Metric id="heart-rate" label="心拍" value={whole(view.heartRateBpm)} unit="bpm" />
        <Metric id="cadence" label="ケイデンス" value={whole(view.cadenceRpm)} unit="rpm" />
        <Metric id="distance" label="走行距離" value={formatKm(ride.distanceM)} unit="km" />
        <Metric id="time" label="経過時間" value={formatTime(ride.rideTimeS)} />
      </div>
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
