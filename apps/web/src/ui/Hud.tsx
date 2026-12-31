import type { Standing } from '../ride/race'
import type { RideState } from '../ride/ride'
import { gradeAt, type Route } from '../route/route'
import type { TelemetryView } from '../telemetry/client'
import { Digits } from './Digits'
import { formatKm, formatTime } from './format'
import { Profile } from './Profile'
import { SectionStrip } from './Sections'
import type { LiveSections } from './useSections'

function Metric(p: { id: string; label: string; value: string; unit?: string; className?: string }) {
  return (
    <div className={`metric ${p.className ?? ''}`}>
      <span className="metric-label">{p.label}</span>
      <span className="metric-value" data-testid={p.id}>
        <Digits text={p.value} />
        {p.unit && <small> {p.unit}</small>}
      </span>
    </div>
  )
}

const whole = (v: number | null) => (v === null ? '—' : String(Math.round(v)))
/** 相手の強さと同じ W で、ちょうど半分まで点く */
const CELLS = 20

interface Props {
  ride: RideState
  view: Pick<TelemetryView, 'powerW' | 'heartRateBpm' | 'cadenceRpm'>
  mock: boolean
  route: Route
  laps: number
  rivals: Standing[]
  /** 相手の強さ。1 人で走るときは null */
  rivalW: number | null
  /** 走行中だけ出す */
  sections?: LiveSections
}

export function Hud({ ride, view, mock, route, laps, rivals, rivalW, sections }: Props) {
  const progress = (ride.distanceM / (route.lengthM * laps)) * 100
  const sky = route.kind === 'sky'
  const lap = Math.min(laps, Math.floor(ride.distanceM / route.lengthM) + 1)
  const grade = gradeAt(route, ride.distanceM) * 100
  const power = view.powerW ?? 0
  return (
    <section className="hud" aria-label="走行情報">
      <div className="metrics">
        <div className="power">
          <Metric id="power" className="big" label={mock ? '模擬パワー' : '実測パワー'} value={whole(view.powerW)} unit="W" />
          {rivalW !== null && (
            <div className="effort" data-strong={power >= rivalW} aria-hidden>
              {Array.from({ length: CELLS }, (_, i) => (
                <i key={i} data-on={power > 0 && i < Math.round((power / rivalW) * (CELLS / 2))} />
              ))}
              <span>相手 {rivalW}</span>
            </div>
          )}
        </div>
        <div className="cells">
          {sky && (
            <Metric
              id="grade"
              className={grade > 1.2 ? 'climb' : grade < -1.2 ? 'descent' : ''}
              label={grade > 1.2 ? '上り ▲' : grade < -1.2 ? '下り ▼' : '勾配'}
              value={grade.toFixed(1).replace(/^-(0\.0)$/, '$1')}
              unit="%"
            />
          )}
          <Metric id="cadence" label="ケイデンス" value={whole(view.cadenceRpm)} unit="rpm" />
          <Metric id="heart-rate" label="心拍" value={whole(view.heartRateBpm)} unit="bpm" />
          <Metric id="distance" label={laps > 1 ? `距離 ${lap}/${laps} 周` : '走行距離'} value={formatKm(ride.distanceM)} unit="km" />
          <Metric id="time" label="経過時間" value={formatTime(ride.rideTimeS)} />
        </div>
        <Metric id="speed" className="big speed" label="バーチャル速度" value={ride.speedKph.toFixed(1)} unit="km/h" />
      </div>
      <div
        role="progressbar"
        aria-label="コースの進み具合"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress)}
        data-testid="progress"
      >
        {sky ? <Profile route={route} distanceM={ride.distanceM} rivals={rivals} /> : <div className="progress"><div style={{ width: `${progress}%` }} /></div>}
      </div>
      {sections && <SectionStrip live={sections} timeS={ride.rideTimeS} />}
    </section>
  )
}
