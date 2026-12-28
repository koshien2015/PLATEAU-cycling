// 走行を 1 秒ごとに記録し、PC へ少しずつ送る。形は services/gateway の storage/rides.py と対応

export interface RideMeta {
  startedAtMs: number
  routeId: string
  routeVersion: number
  lengthM: number
  laps: number
  speedModel: number
  rivalW: number | null
  rivals: { id: string; name: string; color: string }[]
}

export interface RideSample {
  /** 一時停止を除いた時間。途絶中も進むので、再生の時計に使う */
  elapsedS: number
  /** 途絶も除いたレースの時間 */
  timeS: number
  distanceM: number
  speedKph: number
  /** 測れなかった値は 0 ではなく null */
  powerW: number | null
  heartRateBpm: number | null
  cadenceRpm: number | null
  x: number
  /** 相手の [距離, 横位置]。rivals と同じ並び */
  others: [distanceM: number, x: number][]
}

export interface RideEnd {
  status: 'finished' | 'ended'
  timeS: number
  distanceM: number
  averageW: number
  results: { id: string; timeS: number; averageW: number }[] | null
}

export interface RidePart extends RideMeta {
  /** samples の先頭が、走行全体の何番目か */
  first: number
  samples: RideSample[]
  end: RideEnd | null
}

/** rejected は、送り直しても受け付けられないもの */
export type SendResult = 'ok' | 'retry' | 'rejected'
/** failing は、直前の送信が届いていない */
export type SaveState = 'saving' | 'saved' | 'failing' | 'skipped'

export interface Recorder {
  /** 保存先での番号 */
  readonly id: string
  /** 走っている間、毎フレーム呼ぶ */
  tick(dtS: number, now: () => Omit<RideSample, 'elapsedS'>): void
  finish(end: RideEnd, now: () => Omit<RideSample, 'elapsedS'>): void
  /** 画面を離れるときなど、ためずに今すぐ送る */
  flush(): void
  state(): SaveState
}

/** これより短い走行は、押し間違いとみなして残さない */
const MIN_RIDE_S = 10
const BATCH = 5
const MAX_BATCH = 300
export const RETRY_MS = 5000

const round = (v: number, digits: number) => Math.round(v * 10 ** digits) / 10 ** digits
const measured = (v: number | null, max: number) => (v !== null && v >= 0 && v <= max ? round(v, 1) : null)

/** 接続コードなしの HTTP でも使えるよう、randomUUID は使わない */
function newId(): string {
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export function createRecorder(meta: RideMeta, send: (id: string, part: RidePart) => Promise<SendResult>): Recorder {
  const id = newId()
  let elapsedS = 0
  let count = 0
  let queue: RideSample[] = []
  let end: RideEnd | null = null
  let state: SaveState = 'saving'
  let busy = false
  let given = false
  let timer: ReturnType<typeof setTimeout> | undefined

  const add = (now: Omit<RideSample, 'elapsedS'>) => {
    count++
    queue.push({
      elapsedS: round(elapsedS, 2),
      timeS: round(now.timeS, 2),
      distanceM: round(now.distanceM, 2),
      speedKph: round(now.speedKph, 1),
      powerW: measured(now.powerW, 5000),
      heartRateBpm: measured(now.heartRateBpm, 300),
      cadenceRpm: measured(now.cadenceRpm, 300),
      x: round(now.x, 2),
      others: now.others.map(([s, x]) => [round(s, 2), round(x, 2)]),
    })
  }

  const pump = async () => {
    if (busy || given || state === 'saved' || elapsedS < MIN_RIDE_S || (!queue.length && !end)) return
    clearTimeout(timer)
    timer = undefined
    busy = true
    const samples = queue.slice(0, MAX_BATCH)
    const last = samples.length === queue.length ? end : null
    const result = await send(id, { ...meta, first: count - queue.length, samples, end: last })
    busy = false
    if (result === 'ok') {
      queue = queue.slice(samples.length)
      state = last ? 'saved' : 'saving'
      if (end || queue.length >= MAX_BATCH) void pump()
    } else {
      state = 'failing'
      if (result === 'retry') timer = setTimeout(() => void pump(), RETRY_MS)
      else given = true
    }
  }

  return {
    id,
    tick(dtS, now) {
      if (end) return
      if (count === 0) add(now())
      elapsedS += dtS
      if (elapsedS >= count) add(now())
      if (queue.length >= BATCH && timer === undefined) void pump()
    },
    finish(result, now) {
      if (end) return
      if (elapsedS < MIN_RIDE_S) {
        given = true
        state = 'skipped'
        return
      }
      add(now())
      end = result
      void pump()
    },
    flush: () => void pump(),
    state: () => state,
  }
}
