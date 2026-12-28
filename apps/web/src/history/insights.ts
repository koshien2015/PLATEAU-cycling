// 走行どうしの比較。指標そのものは services/gateway の analysis.py が求める

export interface CurvePoint {
  durationS: number
  watts: number
  /** その区間が始まる、再生の時計での時刻 */
  fromS: number
}
export interface Steady {
  /** check は、センサーの誤りが疑われるもの。値は見せるが、比較には使わない */
  state: 'ok' | 'check'
  powerW: number
  heartRateBpm: number
  wattsPerBeat: number | null
  seconds: number
  /** 心拍を測れていた割合 */
  coverage: number
  /** 前半と後半でパワーが違うときは null */
  drift: { firstBpm: number; secondBpm: number; firstW: number; secondW: number } | null
}
export interface Recovery {
  fromBpm: number
  toBpm: number
  dropBpm: number
  /** ゴールのあともこいでいた */
  pedaling: boolean
}
export interface Insight {
  id: string
  startedAtMs: number
  mode: 'mock' | 'ble'
  curve: CurvePoint[]
  steady: Steady | { state: 'short' | 'no-heart-rate' }
  recovery: Recovery | null
}

export interface BestPoint {
  durationS: number
  watts: number
  rideId: string
  startedAtMs: number
}

/** 長さごとの、いちばん高い平均パワー */
export function bestCurve(all: Insight[], mode: Insight['mode'], sinceMs = 0): BestPoint[] {
  const best = new Map<number, BestPoint>()
  for (const r of all) {
    if (r.mode !== mode || r.startedAtMs < sinceMs) continue
    for (const { durationS, watts } of r.curve) {
      if (watts > (best.get(durationS)?.watts ?? -1)) best.set(durationS, { durationS, watts, rideId: r.id, startedAtMs: r.startedAtMs })
    }
  }
  return [...best.values()].sort((a, b) => a.durationS - b.durationS)
}

/** この走行で更新した長さ。初めて出した長さは、比べる相手がないので含めない */
export function newBests(all: Insight[], id: string): CurvePoint[] {
  const ride = all.find((r) => r.id === id)
  if (!ride) return []
  const others = bestCurve(all.filter((r) => r.id !== id), ride.mode)
  return ride.curve.filter((c) => {
    const before = others.find((o) => o.durationS === c.durationS)
    return before !== undefined && c.watts > before.watts
  })
}

export type FitnessKey = 'heartRate' | 'wattsPerBeat' | 'drift' | 'recovery'

export interface Comparison {
  key: FitnessKey
  /** この走行の値 */
  value: number | null
  /** 条件が近い走行。古い順で、この走行も含む。比べられなければ空 */
  points: { id: string; startedAtMs: number; value: number }[]
  /** 前回の、条件が近い走行との差 */
  change: { by: number; better: boolean; sinceMs: number } | null
}

const POWER_NEAR = 0.1
const LENGTH_NEAR = 2
const GOAL_BPM_NEAR = 15

const measured = (r: Insight): Steady | null => ('powerW' in r.steady ? r.steady : null)
const trusted = (r: Insight): Steady | null => (r.steady.state === 'ok' ? measured(r) : null)

function similarEffort(a: Insight, b: Insight): boolean {
  const [p, q] = [trusted(a), trusted(b)]
  if (!p || !q || p.powerW <= 0) return false
  const length = q.seconds / p.seconds
  return Math.abs(q.powerW / p.powerW - 1) <= POWER_NEAR && length <= LENGTH_NEAR && length >= 1 / LENGTH_NEAR
}
function similarGoal(a: Insight, b: Insight): boolean {
  const [p, q] = [a.recovery, b.recovery]
  return p !== null && q !== null && !p.pedaling && !q.pedaling && Math.abs(p.fromBpm - q.fromBpm) <= GOAL_BPM_NEAR
}

const METRICS: { key: FitnessKey; higherIsBetter: boolean; of(r: Insight): number | null; similar(a: Insight, b: Insight): boolean }[] = [
  { key: 'heartRate', higherIsBetter: false, of: (r) => measured(r)?.heartRateBpm ?? null, similar: similarEffort },
  { key: 'wattsPerBeat', higherIsBetter: true, of: (r) => measured(r)?.wattsPerBeat ?? null, similar: similarEffort },
  {
    key: 'drift', higherIsBetter: false, similar: similarEffort,
    of: (r) => {
      const drift = measured(r)?.drift
      return drift ? drift.secondBpm - drift.firstBpm : null
    },
  },
  { key: 'recovery', higherIsBetter: true, of: (r) => r.recovery?.dropBpm ?? null, similar: similarGoal },
]

export function comparisonsOf(all: Insight[], id: string): Comparison[] {
  const ride = all.find((r) => r.id === id)
  return METRICS.map(({ key, higherIsBetter, of, similar }) => {
    const value = ride ? of(ride) : null
    if (!ride || value === null) return { key, value, points: [], change: null }
    const points = all
      .filter((r) => r.mode === ride.mode && similar(ride, r))
      .flatMap((r) => {
        const v = of(r)
        return v === null ? [] : [{ id: r.id, startedAtMs: r.startedAtMs, value: v }]
      })
      .sort((a, b) => a.startedAtMs - b.startedAtMs)
    const before = points[points.findIndex((p) => p.id === id) - 1]
    const by = before ? value - before.value : 0
    return { key, value, points, change: before ? { by, better: higherIsBetter ? by > 0 : by < 0, sinceMs: before.startedAtMs } : null }
  })
}
