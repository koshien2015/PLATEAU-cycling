import type { RideEnd, RideMeta, RidePart, RideSample, SendResult } from './recorder'

export interface SavedRide extends RideMeta {
  id: string
  mode: 'mock' | 'ble'
  /** interrupted は、終わりが届かないまま途切れた走行 */
  status: RideEnd['status'] | 'riding' | 'interrupted'
  timeS: number
  distanceM: number
  averageW: number | null
  maxW: number | null
  averageHeartRateBpm: number | null
  maxHeartRateBpm: number | null
  results: RideEnd['results']
}
export interface SavedRideDetail extends SavedRide {
  samples: RideSample[]
}

const TIMEOUT_MS = 10_000

/** 再起動後のコード待ち (401) や古い gateway (404・405) では、あとで受け付けられるので送り直す */
export async function sendPart(id: string, part: RidePart): Promise<SendResult> {
  try {
    const res = await fetch(`/api/rides/${id}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(part),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.ok) return 'ok'
    return res.status === 422 ? 'rejected' : 'retry'
  } catch {
    return 'retry'
  }
}

export async function listRides(): Promise<SavedRide[]> {
  const res = await fetch('/api/rides', { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`走行記録を取得できません (${res.status})`)
  return res.json()
}

export async function deleteRide(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/rides/${id}`, { method: 'DELETE', signal: AbortSignal.timeout(TIMEOUT_MS) })
    return res.ok || res.status === 404
  } catch {
    return false
  }
}

export async function getRide(id: string): Promise<SavedRideDetail> {
  const res = await fetch(`/api/rides/${id}`, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`走行記録を取得できません (${res.status})`)
  return res.json()
}
