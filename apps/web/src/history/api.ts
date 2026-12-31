import type { Insight } from './insights'
import type { RecoverySample } from './recovery'
import type { SectionRide } from './sections'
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
export const sendPart = (id: string, part: RidePart): Promise<SendResult> => put(`/api/rides/${id}`, part)

/** ゴールのあと 1 分の心拍 */
export const sendRecovery = (id: string, samples: RecoverySample[]): Promise<SendResult> => put(`/api/rides/${id}/recovery`, { samples })

async function put(url: string, body: unknown): Promise<SendResult> {
  try {
    const res = await fetch(url, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
    if (res.ok) return 'ok'
    return res.status === 422 ? 'rejected' : 'retry'
  } catch {
    return 'retry'
  }
}

async function get<T>(url: string): Promise<T> {
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) })
  if (!res.ok) throw new Error(`走行記録を取得できません (${res.status})`)
  return res.json()
}
export const listRides = () => get<SavedRide[]>('/api/rides')
export const getRide = (id: string) => get<SavedRideDetail>(`/api/rides/${id}`)
export interface SectionQuery {
  routeId: string
  routeVersion: number
  speedModel: number
  mode: SavedRide['mode']
  /** 1 周の中の区切り。最後が 1 周の長さ */
  cuts: number[]
}
export const listSections = ({ routeId, routeVersion, speedModel, mode, cuts }: SectionQuery) => {
  const query = new URLSearchParams({ routeId, routeVersion: String(routeVersion), speedModel: String(speedModel), mode })
  for (const cut of cuts) query.append('cuts', String(cut))
  return get<SectionRide[]>(`/api/sections?${query}`)
}
export const listInsights = () => get<Insight[]>('/api/insights')

export async function deleteRide(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/rides/${id}`, { method: 'DELETE', signal: AbortSignal.timeout(TIMEOUT_MS) })
    return res.ok || res.status === 404
  } catch {
    return false
  }
}
