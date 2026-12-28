export type SensorState = 'disconnected' | 'connecting' | 'connected' | 'stale'

/** packages/contracts/telemetry.v1.schema.json と対応 */
export interface Telemetry {
  type: 'telemetry'
  version: 1
  seq: number
  timestampMs: number
  mode: 'mock' | 'ble'
  powerW: number | null
  cadenceRpm: number | null
  heartRateBpm: number | null
  sensorSpeedKph: number | null
  powerAgeMs: number | null
  cadenceAgeMs: number | null
  heartRateAgeMs: number | null
  bikeState: SensorState
  heartRateState: SensorState
}

export type LinkState = 'connecting' | 'open' | 'lost' | 'unauthorized' | 'busy'

export interface TelemetryView {
  link: LinkState
  latest: Telemetry | null
  /** 新しい値だけ。古い・不明なら null */
  powerW: number | null
  heartRateBpm: number | null
  cadenceRpm: number | null
}

export interface TelemetryClient {
  view(): TelemetryView
  /** 待たずに今すぐつなぎ直す */
  reconnect(): void
  close(): void
}

const BIKE_STALE_MS = 3000
const HEART_RATE_STALE_MS = 5000
const RETRY_MS = [1000, 2000, 4000, 5000]
/** gateway は 1 秒に 4 回送る。これだけ無音なら、切断の通知がなくても切れている */
const SILENCE_MS = 5000
const CONNECT_TIMEOUT_MS = 10_000
const CLOSE_UNAUTHORIZED = 4401
const CLOSE_BUSY = 4429

const NUMBERS = [
  'powerW', 'cadenceRpm', 'heartRateBpm', 'sensorSpeedKph',
  'powerAgeMs', 'cadenceAgeMs', 'heartRateAgeMs',
] as const

export function parseTelemetry(data: unknown): Telemetry | null {
  if (typeof data !== 'string') return null
  try {
    const t = JSON.parse(data)
    if (t?.type !== 'telemetry' || t.version !== 1 || !Number.isInteger(t.seq)) return null
    return NUMBERS.every((k) => t[k] === null || Number.isFinite(t[k])) ? (t as Telemetry) : null
  } catch {
    return null
  }
}

export function createTelemetryClient(o: {
  url: string
  /** 単調増加する時計 (ms) */
  now: () => number
  WebSocketImpl?: typeof WebSocket
}): TelemetryClient {
  const Socket = o.WebSocketImpl ?? WebSocket
  let socket: WebSocket | null = null
  let link: LinkState = 'connecting'
  let latest: Telemetry | null = null
  let receivedAt = 0
  let failures = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  let watchdog: ReturnType<typeof setTimeout> | undefined

  function retryLater() {
    link = 'lost'
    timer = setTimeout(connect, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)])
  }

  function giveUpAfter(ms: number) {
    clearTimeout(watchdog)
    watchdog = setTimeout(() => {
      drop()
      retryLater()
    }, ms)
  }

  function connect() {
    clearTimeout(timer)
    giveUpAfter(CONNECT_TIMEOUT_MS)
    const ws = new Socket(o.url)
    socket = ws
    let lastSeq = 0
    ws.onopen = () => {
      if (ws !== socket) return
      link = 'open'
      giveUpAfter(SILENCE_MS)
    }
    ws.onmessage = (e) => {
      if (ws !== socket) return
      giveUpAfter(SILENCE_MS)
      const t = parseTelemetry(e.data)
      if (!t || t.seq <= lastSeq) return
      failures = 0
      lastSeq = t.seq
      latest = t
      receivedAt = o.now()
    }
    ws.onclose = (e) => {
      if (ws !== socket) return
      clearTimeout(watchdog)
      if (e.code === CLOSE_UNAUTHORIZED) link = 'unauthorized'
      else if (e.code === CLOSE_BUSY) link = 'busy'
      else retryLater()
    }
  }

  function drop() {
    clearTimeout(timer)
    clearTimeout(watchdog)
    const old = socket
    socket = null
    old?.close()
  }

  connect()

  return {
    view() {
      const elapsed = o.now() - receivedAt
      const fresh = (value: number | null, ageMs: number | null, limitMs: number) =>
        ageMs !== null && ageMs + elapsed <= limitMs ? value : null
      return {
        link,
        latest,
        powerW: latest && fresh(latest.powerW, latest.powerAgeMs, BIKE_STALE_MS),
        cadenceRpm: latest && fresh(latest.cadenceRpm, latest.cadenceAgeMs, BIKE_STALE_MS),
        heartRateBpm: latest && fresh(latest.heartRateBpm, latest.heartRateAgeMs, HEART_RATE_STALE_MS),
      }
    },
    reconnect() {
      drop()
      failures = 0
      link = 'connecting'
      connect()
    },
    close: drop,
  }
}

export async function openSession(code: string): Promise<'ok' | 'wrong' | 'limited' | 'unreachable'> {
  try {
    const res = await fetch('/api/session', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ code }),
    })
    if (res.ok) return 'ok'
    if (res.status === 429) return 'limited'
    return res.status === 401 || res.status === 422 ? 'wrong' : 'unreachable'
  } catch {
    return 'unreachable'
  }
}
