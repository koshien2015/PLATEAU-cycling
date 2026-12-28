export const EYE_ABOVE_ROAD_M = 1.6

export function approach(current: number, target: number, dtS: number, tauS: number): number {
  return current + (target - current) * (1 - Math.exp(-dtS / tauS))
}

export function approachAngle(current: number, target: number, dtS: number, tauS: number): number {
  const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current))
  return approach(current, current + diff, dtS, tauS)
}
