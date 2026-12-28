/** 速度式や定数を変えたら上げる。走行履歴とゴーストの比較条件に使う。 */
export const SPEED_MODEL_VERSION = 2

const POWER_TAU_S = 1
const SPEED_TAU_S = 1.5
const MAX_SPEED_KPH = 40
const MIN_POWER_W = 1
const STOP_BELOW_KPH = 0.5
/** これを超える間隔は、スリープやタブ切替からの復帰とみなして進めない */
const MAX_GAP_S = 1
const MAX_STEP_S = 0.25

export type RidePhase = 'idle' | 'riding' | 'paused' | 'finished' | 'ended'

export interface RideState {
  phase: RidePhase
  distanceM: number
  speedKph: number
  filteredPowerW: number
  /** 一時停止とセンサー途絶を除いた走行時間 */
  rideTimeS: number
}

export const initialRide: RideState = {
  phase: 'idle',
  distanceM: 0,
  speedKph: 0,
  filteredPowerW: 0,
  rideTimeS: 0,
}

export function targetSpeedKph(filteredPowerW: number): number {
  return Math.min(MAX_SPEED_KPH, 24 * Math.pow(Math.max(0, filteredPowerW) / 80, 0.55))
}

export type RideAction = 'start' | 'pause' | 'resume' | 'end' | 'reset'

const stopped = { speedKph: 0, filteredPowerW: 0 }

export function reduceRide(s: RideState, action: RideAction): RideState {
  switch (action) {
    case 'start':
      return s.phase === 'idle' ? { ...initialRide, phase: 'riding' } : s
    case 'pause':
      return s.phase === 'riding' ? { ...s, ...stopped, phase: 'paused' } : s
    case 'resume':
      return s.phase === 'paused' ? { ...s, ...stopped, phase: 'riding' } : s
    case 'end':
      return s.phase === 'riding' || s.phase === 'paused' ? { ...s, ...stopped, phase: 'ended' } : s
    case 'reset':
      return initialRide
  }
}

export interface RideInput {
  dtS: number
  /** null はセンサー途絶 */
  powerW: number | null
  routeLengthM: number
}

export function stepRide(s: RideState, { dtS, powerW, routeLengthM }: RideInput): RideState {
  if (s.phase !== 'riding' || !(dtS > 0) || dtS > MAX_GAP_S) return s
  const dt = Math.min(dtS, MAX_STEP_S)

  const filteredPowerW = s.filteredPowerW + ((powerW ?? 0) - s.filteredPowerW) * (1 - Math.exp(-dt / POWER_TAU_S))
  const target = filteredPowerW < MIN_POWER_W ? 0 : targetSpeedKph(filteredPowerW)
  let speedKph = s.speedKph + (target - s.speedKph) * (1 - Math.exp(-dt / SPEED_TAU_S))
  if (target === 0 && speedKph < STOP_BELOW_KPH) speedKph = 0

  const distanceM = s.distanceM + (speedKph / 3.6) * dt
  const rideTimeS = s.rideTimeS + (powerW === null ? 0 : dt)
  if (distanceM >= routeLengthM) {
    return { ...s, ...stopped, phase: 'finished', distanceM: routeLengthM, rideTimeS }
  }
  return { ...s, distanceM, speedKph, filteredPowerW, rideTimeS }
}
