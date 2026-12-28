/** 速度式や定数を変えたら上げる。走行履歴とゴーストの比較条件に使う。 */
export const SPEED_MODEL_VERSION = 3

const POWER_TAU_S = 1
const MIN_POWER_W = 1

// 平地の W と速度の公開されている表（体重 50〜80kg、20〜35km/h）に合わせた値
const BIKE_KG = 9
const GRAVITY = 9.81
/** ペダルから車輪に伝わる割合 */
const EFFICIENCY = 0.976
const ROLLING = 0.0044
/** 空気抵抗。速度 (m/s) の 2 乗に掛ける */
const AIR = 0.205
/** 坂の効き方。1 が実際どおり。低い出力でも上れるように弱める */
const SLOPE_FEEL = 0.5
const MAX_MPS = 60 / 3.6
/** 走り出しで力が無限大にならないようにする速度 */
const LAUNCH_MPS = 2
/** 足を止めたときと、センサーが途絶えたときに加えるブレーキ (m/s²) */
const COAST_BRAKE = 0.36
const LOST_BRAKE = 1
const STOP_BELOW_MPS = 0.15
/** これを超える間隔は、スリープやタブ切替からの復帰とみなして進めない */
export const MAX_GAP_S = 1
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

/** 進むのを妨げる力 (N)。下りでは負になる */
const resistance = (mps: number, massKg: number, grade: number, air = 1) =>
  massKg * GRAVITY * (ROLLING + grade * SLOPE_FEEL) + AIR * air * mps * mps

/** 同じパワーと坂が続いたときに落ち着く速さ */
export function steadySpeedKph(powerW: number, riderKg: number, grade: number): number {
  const mass = riderKg + BIKE_KG
  let [low, high] = [0, MAX_MPS]
  for (let i = 0; i < 40; i++) {
    const v = (low + high) / 2
    if (resistance(v, mass, grade) * v < powerW * EFFICIENCY) low = v
    else high = v
  }
  return low < 1e-6 ? 0 : low * 3.6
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
  /** 坂の傾き。0.03 は 3% の上り */
  grade: number
  riderKg: number
  /** 空気抵抗の割合。人の後ろにつくと 1 より小さくなる */
  air?: number
}

export function stepRide(s: RideState, { dtS, powerW, routeLengthM, grade, riderKg, air = 1 }: RideInput): RideState {
  if (s.phase !== 'riding' || !(dtS > 0) || dtS > MAX_GAP_S) return s
  const dt = Math.min(dtS, MAX_STEP_S)

  const filteredPowerW = s.filteredPowerW + ((powerW ?? 0) - s.filteredPowerW) * (1 - Math.exp(-dt / POWER_TAU_S))
  const mass = riderKg + BIKE_KG
  const pedaling = filteredPowerW >= MIN_POWER_W
  const before = s.speedKph / 3.6
  const drive = pedaling ? (filteredPowerW * EFFICIENCY) / Math.max(before, LAUNCH_MPS) : 0
  // 1% より急な下りでは、こがなくても転がる
  const coast = pedaling ? 0 : COAST_BRAKE * Math.min(1, Math.max(0, 1 + grade / 0.01))
  const brake = powerW === null ? LOST_BRAKE : coast
  let mps = before + ((drive - resistance(before, mass, grade, air)) / mass - brake) * dt
  mps = Math.min(MAX_MPS, Math.max(0, mps))
  if (!pedaling && mps < STOP_BELOW_MPS && (powerW === null || grade > -0.01)) mps = 0
  const speedKph = mps * 3.6

  const distanceM = s.distanceM + mps * dt
  const rideTimeS = s.rideTimeS + (powerW === null ? 0 : dt)
  if (distanceM >= routeLengthM) {
    return { ...s, ...stopped, phase: 'finished', distanceM: routeLengthM, rideTimeS }
  }
  return { ...s, distanceM, speedKph, filteredPowerW, rideTimeS }
}
