export const EYE_ABOVE_ROAD_M = 1.6
export const MIN_ABOVE_GROUND_M = 1.4

/** 目線の楕円体高。地形が路面より高く描かれている間は、地中に潜らない高さまで上げる。 */
export function cameraHeight(roadM: number, groundM: number | undefined): number {
  const eye = roadM + EYE_ABOVE_ROAD_M
  return groundM === undefined ? eye : Math.max(eye, groundM + MIN_ABOVE_GROUND_M)
}

export function approach(current: number, target: number, dtS: number, tauS: number): number {
  return current + (target - current) * (1 - Math.exp(-dtS / tauS))
}

export function approachAngle(current: number, target: number, dtS: number, tauS: number): number {
  const diff = Math.atan2(Math.sin(target - current), Math.cos(target - current))
  return approach(current, current + diff, dtS, tauS)
}
