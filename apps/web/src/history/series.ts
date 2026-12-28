import { positionAt, type Route } from '../route/route'
import type { SavedRideDetail } from './api'

export type LaneKey = 'heartRate' | 'power' | 'cadence' | 'speed' | 'rank'

export interface Lane {
  key: LaneKey
  label: string
  unit: string
  digits: number
  /** samples と同じ並び。測れなかったところは null */
  values: (number | null)[]
  low: number
  high: number
  average: number
  highest: number
}

export const LANES: { key: LaneKey; label: string; unit: string; digits: number; /** 線の揺れを大げさに見せないための、最小の幅 */ span: number; fromZero: boolean }[] = [
  { key: 'heartRate', label: '心拍', unit: 'bpm', digits: 0, span: 40, fromZero: false },
  { key: 'power', label: 'パワー', unit: 'W', digits: 0, span: 50, fromZero: true },
  { key: 'cadence', label: 'ケイデンス', unit: 'rpm', digits: 0, span: 50, fromZero: true },
  { key: 'speed', label: '速度', unit: 'km/h', digits: 1, span: 10, fromZero: true },
  { key: 'rank', label: '順位', unit: '位', digits: 0, span: 1, fromZero: false },
]

/** 記録を、グラフの段ごとの値にする。一度も測れなかったものは含めない */
export function lanesOf(saved: SavedRideDetail, only: LaneKey[] | null): Lane[] {
  const { samples, rivals } = saved
  return LANES.flatMap(({ key, label, unit, digits, span, fromZero }): Lane[] => {
    if ((only && !only.includes(key)) || (key === 'rank' && !rivals.length)) return []
    const values = samples.map((s) => {
      switch (key) {
        case 'heartRate': return s.heartRateBpm
        case 'power': return s.powerW
        case 'cadence': return s.cadenceRpm
        case 'speed': return s.speedKph
        case 'rank': return 1 + s.others.filter(([ahead]) => ahead > s.distanceM).length
      }
    })
    const known = values.filter((v) => v !== null)
    if (!known.length) return []
    const [least, highest] = [known.reduce((a, b) => Math.min(a, b)), known.reduce((a, b) => Math.max(a, b))]
    const average = known.reduce((a, b) => a + b, 0) / known.length
    if (key === 'rank') return [{ key, label, unit, digits, values, low: 1, high: rivals.length + 1, average, highest }]
    const low = fromZero ? 0 : Math.max(0, Math.min(least, highest - span))
    return [{ key, label, unit, digits, values, low, high: Math.max(highest, low + span), average, highest }]
  })
}

/** 記録した各時刻の標高。道の高さが分からないコースでは null */
export function elevationOf(saved: SavedRideDetail, route: Route | null): number[] | null {
  if (route?.kind !== 'sky') return null
  return saved.samples.map((s) => positionAt(route, s.distanceM).h)
}

interface Frame { endS: number; low: number; high: number; height: number; /** 順位のように、小さい値を上に描く */ flip?: boolean }

const short = (v: number) => String(Math.round(v * 10) / 10)

/** 横 1000 の図に描く線。測れなかったところで切る */
export function linePath(clock: number[], values: (number | null)[], { endS, low, high, height, flip = false }: Frame): string {
  let path = ''
  let drawing = false
  values.forEach((v, i) => {
    if (v === null) {
      drawing = false
      return
    }
    const up = (v - low) / (high - low || 1)
    path += `${drawing ? 'L' : 'M'}${short((clock[i]! / (endS || 1)) * 1000)},${short(height * (flip ? up : 1 - up))}`
    drawing = true
  })
  return path
}

const STEPS_S = [10, 30, 60, 120, 300, 600, 900, 1800, 3600]
const MAX_TICKS = 8

export function timeTicks(endS: number): number[] {
  const step = STEPS_S.find((s) => endS / s <= MAX_TICKS) ?? STEPS_S.at(-1)!
  return Array.from({ length: Math.floor(endS / step) + 1 }, (_, i) => i * step)
}
