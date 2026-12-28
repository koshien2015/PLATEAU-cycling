import { ghostAt, type Ghost } from './ghost'
import { MAX_GAP_S, initialRide, reduceRide, stepRide, type RideState } from './ride'

/** 人の真後ろにいるときに減る空気抵抗の割合 */
export const DRAFT_MAX = 0.35
const DRAFT_FULL_M = 3
const DRAFT_END_M = 10
/** これより近いと、後ろではなく横に並んでいる */
const BESIDE_M = 1.2

const LANE_MAX_M = 3.2
const LANE_SPEED_MPS = 1.1
const BIKE_LENGTH_M = 2.6
const BIKE_WIDTH_M = 0.95

interface Style {
  name: string
  /** 開始前の画面に出す、走り方の一言 */
  trait: string
  color: string
  /** 自分の体重に対する割合。誰が走っても公平な競り合いになるようにする */
  weight: number
  /** 相手の強さに対する、その場面での出力の割合 */
  power(o: { grade: number; doneM: number; leftM: number; lengthM: number }): number
}

// 体重の軽い選手は上りに、重い選手は平地と下りに強い
const STYLES: Style[] = [
  { name: 'CPU クライマー', trait: '上りで速い', color: '#d8432b', weight: 0.86, power: ({ grade }) => (grade > 0.012 ? 1.01 : 0.9) },
  { name: 'CPU スプリンター', trait: '残り400mで加速', color: '#7b3fb5', weight: 1.14, power: ({ leftM }) => (leftM < 400 ? 1.75 : 1.02) },
  { name: 'CPU ペースメーカー', trait: 'ずっと一定', color: '#1f6fd1', weight: 1, power: () => 0.99 },
  { name: 'CPU 逃げ屋', trait: '序盤に飛び出す', color: '#e08a12', weight: 0.95, power: ({ doneM, leftM }) => (doneM < 900 ? 1.3 : leftM < 300 ? 1.2 : 0.96) },
  { name: 'CPU スロースターター', trait: '後半に上げる', color: '#2f8f4e', weight: 1.05, power: ({ doneM, lengthM }) => (doneM < lengthM / 2 ? 0.93 : 1.07) },
]
export const RIVALS = STYLES.map(({ name, trait, color }) => ({ name, trait, color }))

/** TRAIL_M ごとの地点を通った時刻。タイム差は、同じ地点を通った時刻の差で求める */
type Trail = number[]
const TRAIL_M = 5

function leaveTrail(trail: Trail, { distanceM, speedKph }: RideState, clockS: number) {
  while (trail.length * TRAIL_M <= distanceM) {
    const past = (distanceM - trail.length * TRAIL_M) / Math.max(1, speedKph / 3.6)
    trail.push(Math.max(trail.at(-1) ?? 0, clockS - past))
  }
}

/** その地点を通った時刻。最後の印より先は、今いる場所までの間をとる */
function passedAt(trail: Trail, headM: number, clockS: number, s: number): number {
  const i = Math.floor(s / TRAIL_M)
  const from = trail[i] ?? clockS
  const [to, stepM] = i + 1 < trail.length ? [trail[i + 1]!, TRAIL_M] : [clockS, headM - i * TRAIL_M]
  return from + ((to - from) * (s - i * TRAIL_M)) / Math.max(stepM, 0.01)
}

/** 一緒に走る相手。CPU か、過去の自分（ゴースト） */
export interface Rival {
  id: string
  name: string
  color: string
  kg: number
  ride: RideState
  /** 道の中央からの位置。左が負 (m) */
  x: number
  finishS: number | null
  /** その日の調子 */
  form: number
  /** 出力の揺らぎの周期をずらす */
  wave: number
  joules: number
  trail: Trail
  power: Style['power']
  /** ゴーストなら、その記録。出力の計算はせず、記録どおりに動く */
  ghost: Ghost | null
  /** ゴーストの、記録したケイデンス */
  rpm: number | null
}

export interface Race {
  rivals: Rival[]
  baseW: number
  clockS: number
  /** 自分の横位置と、自分に効いている空気抵抗の減り */
  x: number
  draft: number
  trail: Trail
}

export interface RaceInput {
  dtS: number
  /** 自分のパワー。null（途絶）なら全員が止まる */
  powerW: number | null
  lengthM: number
  grade: (s: number) => number
}

function random(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** baseW は CPU の強さで、同じくらいの平均パワーでこぐと競り合いになる。null なら CPU は走らない。ゴーストの残りの枠を CPU で補う */
export function createRace(seed: number, baseW: number | null, riderKg: number, ghosts: Ghost[] = []): Race {
  const next = random(seed)
  // 全員が横一列で始める。自分は中央寄り
  const lanes = [-3, -1.8, 0.6, 1.8, 3].map((x) => ({ x, order: next() })).sort((a, b) => a.order - b.order)
  const cpus = baseW === null ? [] : STYLES.slice(0, STYLES.length - ghosts.length)
  const start = (i: number) => ({ ride: reduceRide(initialRide, 'start'), x: lanes[i]!.x, trail: [], rpm: null })
  return {
    baseW: baseW ?? 0, clockS: 0, x: -0.6, draft: 0, trail: [],
    rivals: [
      ...cpus.map(({ name, color, weight, power }, i): Rival => ({
        ...start(i), id: `cpu${i + 1}`, name, color, kg: riderKg * weight, power, ghost: null,
        finishS: null, form: 0.955 + 0.09 * next(), wave: next() * 100, joules: 0,
      })),
      ...ghosts.map((ghost, i): Rival => ({
        ...start(cpus.length + i), id: ghost.id, name: ghost.name, color: ghost.color, kg: riderKg, power: () => 0, ghost,
        finishS: ghost.timeS, form: 1, wave: 0, joules: ghost.averageW * ghost.timeS,
      })),
    ],
  }
}

/** gaps は、ほかの選手が自分より何 m 前にいるか */
export function draftBehind(gaps: number[]): number {
  const near = Math.min(...gaps.filter((g) => g >= BESIDE_M))
  if (near >= DRAFT_END_M) return 0
  return DRAFT_MAX * Math.min(1, (DRAFT_END_M - near) / (DRAFT_END_M - DRAFT_FULL_M))
}

interface Spot {
  s: number
  x: number
}

const SPOTS = Array.from({ length: 33 }, (_, i) => -LANE_MAX_M + (i * LANE_MAX_M) / 16)

/** 前の人の真後ろへ寄り、並んだら後ろ側の人が横によける。進む距離には影響しない */
function nextLane(all: Spot[], i: number, dt: number): number {
  const me = all[i]!
  const others = all.filter((_, j) => j !== i)
  const beside = others.filter((o) => Math.abs(o.s - me.s) < BIKE_LENGTH_M + 0.4)
  const free = (x: number) => Math.min(Infinity, ...beside.map((o) => Math.abs(o.x - x)))
  let target = me.x
  // 同じ位置なら、並び順で後の人がよける
  const yields = all.some((o, j) => j !== i && beside.includes(o) && Math.abs(o.x - me.x) < BIKE_WIDTH_M && (o.s > me.s || (o.s === me.s && j < i)))
  if (yields) {
    // いちばん近い空きへ。どこも狭いときは、いちばん広い所
    const open = SPOTS.filter((x) => free(x) >= BIKE_WIDTH_M).sort((a, b) => Math.abs(a - me.x) - Math.abs(b - me.x))
    target = open[0] ?? [...SPOTS].sort((a, b) => free(b) - free(a))[0]!
  } else {
    const ahead = others.filter((o) => o.s - me.s > 0 && o.s - me.s < 14 && !beside.includes(o)).sort((a, b) => a.s - b.s)[0]
    if (ahead) target = ahead.x
    else if (Math.abs(me.x) > 1.5) target = Math.sign(me.x) * 1.5 // 前が空いたら中央寄りへ戻る
  }
  const x = me.x + Math.max(-LANE_SPEED_MPS * dt, Math.min(LANE_SPEED_MPS * dt, target - me.x))
  // 横の人に近づきすぎる動きはしない
  if (!yields && free(x) < BIKE_WIDTH_M && free(x) < free(me.x)) return me.x
  return Math.max(-LANE_MAX_M, Math.min(LANE_MAX_M, x))
}

/** 自分を進めたあとに呼び、相手全員と横位置を進める */
export function stepRace(race: Race, me: RideState, { dtS, powerW, lengthM, grade }: RaceInput): void {
  if (!(dtS > 0) || dtS > MAX_GAP_S) return
  const dt = Math.min(dtS, 0.25)
  if (powerW !== null) race.clockS += dt
  const spots: Spot[] = [{ s: me.distanceM, x: race.x }, ...race.rivals.map((c) => ({ s: c.ride.distanceM, x: c.x }))]

  race.rivals.forEach((c, i) => {
    if (c.ghost) {
      // 時計が止まっている間は、記録の同じ所で待つ
      const { distanceM, speedKph, rpm } = ghostAt(c.ghost, race.clockS)
      const moving = powerW !== null && speedKph > 0
      c.ride = { ...c.ride, distanceM, speedKph: moving ? speedKph : 0, filteredPowerW: moving ? c.ghost.averageW : 0 }
      c.rpm = rpm
      leaveTrail(c.trail, c.ride, race.clockS)
      return
    }
    const at = spots[i + 1]!
    const gaps = spots.filter((o) => o !== at).map((o) => o.s - at.s)
    const draft = draftBehind(gaps)
    const s = c.ride.distanceM
    const here = grade(s)
    let share = c.power({ grade: here, doneM: s, leftM: lengthM - s, lengthM }) * c.form
    share *= 1 + 0.04 * Math.sin(race.clockS / 17 + c.wave)
    const ahead = Math.min(...gaps.filter((g) => g > 0))
    if (lengthM - s > 600) {
      if (draft > 0.2) share *= 0.93 // 後ろで足をためる
      else if (ahead > 8 && ahead < 60) share *= 1.05 // 前を追う
    }
    const cpuW = powerW === null ? null : share * race.baseW
    c.ride = stepRide(c.ride, { dtS, powerW: cpuW, routeLengthM: Infinity, grade: here, riderKg: c.kg, air: 1 - draft })
    leaveTrail(c.trail, c.ride, race.clockS)
    if (c.finishS === null) {
      c.joules += (cpuW ?? 0) * dt
      if (c.ride.distanceM >= lengthM) c.finishS = race.clockS
    }
  })
  leaveTrail(race.trail, me, race.clockS)
  race.draft = draftBehind(spots.slice(1).map((o) => o.s - me.distanceM))
  const lanes = spots.map((_, i) => nextLane(spots, i, dt))
  race.x = lanes[0]!
  race.rivals.forEach((c, i) => (c.x = lanes[i + 1]!))
}

/** 一時停止。再開したとき、自分と同じように止まった状態から走り出す */
export function holdRace(race: Race): void {
  for (const c of race.rivals) c.ride = { ...c.ride, speedKph: 0, filteredPowerW: 0 }
}

export interface Standing {
  rank: number
  id: string
  name: string
  color: string
  distanceM: number
  /** 自分との差。前にいれば正 */
  gapM: number
  /** 自分とのタイム差。前にいれば正 */
  gapS: number
}

export const ME = { id: 'me', name: 'あなた', color: '#f4d03f' }

export function standings(race: Race, me: RideState): Standing[] {
  const { clockS } = race
  const gapS = (c: Rival) => {
    const at = c.ride.distanceM
    return at >= me.distanceM
      ? clockS - passedAt(c.trail, at, clockS, me.distanceM)
      : passedAt(race.trail, me.distanceM, clockS, at) - clockS
  }
  return [
    { ...ME, distanceM: me.distanceM, gapS: 0 },
    ...race.rivals.map((c) => ({ id: c.id, name: c.name, color: c.color, distanceM: c.ride.distanceM, gapS: gapS(c) })),
  ]
    .sort((a, b) => b.distanceM - a.distanceM)
    .map((r, i) => ({ ...r, rank: i + 1, gapM: r.distanceM - me.distanceM }))
}

export interface RaceResult {
  rank: number
  id: string
  name: string
  color: string
  timeS: number
  averageW: number
}

/** ゴールしたときの結果。まだ走っている CPU は、この先も同じように走らせて求める */
export function raceResults(
  race: Race, me: RideState, o: { lengthM: number; grade: (s: number) => number; averageW: number },
): RaceResult[] {
  const rest: Race = { ...race, trail: [...race.trail], rivals: race.rivals.map((c) => ({ ...c, trail: [...c.trail] })) }
  let mine = me
  for (let i = 0; i < 200_000 && rest.rivals.some((c) => c.finishS === null); i++) {
    mine = { ...mine, distanceM: mine.distanceM + 1.5 } // 自分はゴールの先へ抜けていく
    stepRace(rest, mine, { dtS: 0.2, powerW: 0, lengthM: o.lengthM, grade: o.grade })
  }
  return [
    { ...ME, timeS: me.rideTimeS, averageW: o.averageW },
    ...rest.rivals.map((c) => ({ id: c.id, name: c.name, color: c.color, timeS: c.finishS ?? Infinity, averageW: c.finishS ? c.joules / c.finishS : 0 })),
  ]
    .sort((a, b) => a.timeS - b.timeS)
    .map((r, _, all) => ({ ...r, rank: all.findIndex((o) => o.timeS === r.timeS) + 1 }))
}
