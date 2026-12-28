import { expect, test } from 'vitest'
import { DRAFT_MAX, createRace, draftBehind, holdRace, raceResults, standings, stepRace } from './race'
import { initialRide, reduceRide, stepRide, type RideState } from './ride'

const LENGTH = 5000
// 長い上り、下り、小さなこぶ
const grade = (s: number) => {
  const at = s % LENGTH
  return at > 500 && at < 1500 ? 0.03 : at > 1700 && at < 2700 ? -0.03 : at > 4000 && at < 4250 ? 0.04 : at > 4250 && at < 4500 ? -0.04 : 0
}
const DT = 1 / 20

function runRace(seed: number, powerW: (t: number) => number | null, seconds = Infinity, baseW = 80, laps = 1, kg = 65) {
  const race = createRace(seed, baseW, kg)
  let me: RideState = reduceRide(initialRide, 'start')
  const lengthM = LENGTH * laps
  let t = 0
  for (; t < seconds && me.phase === 'riding'; t += DT) {
    const w = powerW(t)
    me = stepRide(me, { dtS: DT, powerW: w, riderKg: kg, routeLengthM: lengthM, grade: grade(me.distanceM), air: 1 - race.draft })
    stepRace(race, me, { dtS: DT, powerW: w, lengthM, grade })
  }
  return { race, me, lengthM }
}
const rankOf = (r: ReturnType<typeof runRace>, avgW = 80) =>
  raceResults(r.race, r.me, { lengthM: r.lengthM, grade, averageW: avgW }).find((x) => x.id === 'me')!.rank

test('CPU は 5 人で、全員 CPU だと分かる名前', () => {
  const race = createRace(1, 80, 65)
  expect(race.rivals).toHaveLength(5)
  expect(race.rivals.every((c) => c.name.startsWith('CPU '))).toBe(true)
  expect(new Set(race.rivals.map((c) => c.color)).size).toBe(5)
})
test('後ろにつくほど楽になり、離れると効かない', () => {
  expect(draftBehind([2])).toBe(DRAFT_MAX)
  expect(draftBehind([6])).toBeGreaterThan(0)
  expect(draftBehind([6])).toBeLessThan(DRAFT_MAX)
  expect(draftBehind([])).toBe(0)
  expect(draftBehind([15, -3])).toBe(0)
  expect(draftBehind([0.5])).toBe(0) // 横に並んでいる
})
test('相手の強さと同じくらいでこぐと競り合いになり、順位は毎回同じではない', () => {
  const ranks = Array.from({ length: 12 }, (_, i) => rankOf(runRace(i + 1, () => 80)))
  expect(new Set(ranks).size).toBeGreaterThan(1)
  const mean = ranks.reduce((a, b) => a + b) / ranks.length
  expect(mean).toBeGreaterThan(1.8)
  expect(mean).toBeLessThan(5)
})
test('体重が違っても、同じくらいの競り合いになる', () => {
  const mean = (kg: number) =>
    Array.from({ length: 8 }, (_, i) => rankOf(runRace(i + 1, () => 80, Infinity, 80, 1, kg))).reduce((a, b) => a + b) / 8
  expect(Math.abs(mean(50) - mean(85))).toBeLessThan(1.2)
})
test('ずっと強ければ勝ち、ずっと弱ければ最後', () => {
  for (const seed of [1, 2, 3]) {
    expect(rankOf(runRace(seed, () => 110))).toBe(1)
    expect(rankOf(runRace(seed, () => 58))).toBe(6)
  }
})
test('ゴールの差は開きすぎない', () => {
  const r = runRace(4, () => 80)
  const times = raceResults(r.race, r.me, { lengthM: LENGTH, grade, averageW: 80 }).map((x) => x.timeS)
  expect(times.every(Number.isFinite)).toBe(true)
  expect(Math.max(...times) / Math.min(...times)).toBeLessThan(1.12)
  expect([...times].sort((a, b) => a - b)).toEqual(times)
})
test('誰が勝つかも毎回同じではない', () => {
  const winners = Array.from({ length: 12 }, (_, i) => {
    const r = runRace(i + 20, () => 80)
    return raceResults(r.race, r.me, { lengthM: LENGTH, grade, averageW: 80 })[0]!.id
  })
  expect(new Set(winners).size).toBeGreaterThan(2)
})
test('センサーが途絶えたら、CPU も止まって時計も進まない', () => {
  const { race } = runRace(1, (t) => (t < 60 ? 80 : null), 80)
  expect(race.rivals.every((c) => c.ride.speedKph === 0)).toBe(true)
  expect(race.clockS).toBeCloseTo(60, 0)
})
test('一時停止から戻ったとき、CPU も止まった状態から走り出す', () => {
  const { race } = runRace(1, () => 80, 60)
  const at = race.rivals.map((c) => c.ride.distanceM)
  holdRace(race)
  expect(race.rivals.every((c) => c.ride.speedKph === 0)).toBe(true)
  expect(race.rivals.map((c) => c.ride.distanceM)).toEqual(at)
})
test('スリープ復帰の大きな間隔では、誰も進まない', () => {
  const { race, me } = runRace(1, () => 80, 30)
  const at = race.rivals.map((c) => c.ride.distanceM)
  stepRace(race, me, { dtS: 600, powerW: 80, lengthM: LENGTH, grade })
  expect(race.rivals.map((c) => c.ride.distanceM)).toEqual(at)
})
test('道からはみ出さず、ほとんど重ならない', () => {
  const race = createRace(3, 80, 65)
  let me = reduceRide(initialRide, 'start')
  let [close, total] = [0, 0]
  for (let i = 0; i < 300 / DT; i++) {
    me = stepRide(me, { dtS: DT, powerW: 80, riderKg: 65, routeLengthM: LENGTH, grade: grade(me.distanceM), air: 1 - race.draft })
    stepRace(race, me, { dtS: DT, powerW: 80, lengthM: LENGTH, grade })
    const all = [{ s: me.distanceM, x: race.x }, ...race.rivals.map((c) => ({ s: c.ride.distanceM, x: c.x }))]
    all.forEach((a, j) => {
      expect(Math.abs(a.x)).toBeLessThanOrEqual(3.3)
      for (const b of all.slice(j + 1)) {
        total++
        if (Math.abs(a.s - b.s) < 1.5 && Math.abs(a.x - b.x) < 0.45) close++
      }
    })
  }
  expect(close / total).toBeLessThan(0.01)
})
test('順位表は前から順に並び、自分との差を示す', () => {
  const { race, me } = runRace(5, () => 80, 120)
  const list = standings(race, me)
  expect(list).toHaveLength(6)
  expect(list.map((r) => r.distanceM)).toEqual([...list.map((r) => r.distanceM)].sort((a, b) => b - a))
  expect(list.find((r) => r.id === 'me')!.gapM).toBe(0)
  expect(list.every((r) => Number.isFinite(r.gapS))).toBe(true)
})
test('差は、同じ地点を通った時刻の差で示す', () => {
  const race = createRace(5, 80, 65)
  let me = reduceRide(initialRide, 'start')
  const past: { t: number; at: Record<string, number> }[] = []
  for (let i = 0; i < 150 / DT; i++) {
    me = stepRide(me, { dtS: DT, powerW: 80, riderKg: 65, routeLengthM: LENGTH, grade: grade(me.distanceM), air: 1 - race.draft })
    stepRace(race, me, { dtS: DT, powerW: 80, lengthM: LENGTH, grade })
    past.push({ t: race.clockS, at: { me: me.distanceM, ...Object.fromEntries(race.rivals.map((c) => [c.id, c.ride.distanceM])) } })
  }
  const passed = (id: string, s: number) => past.find((p) => p.at[id]! >= s)!.t
  for (const r of standings(race, me)) {
    if (r.id === 'me') expect(r.gapS).toBe(0)
    else if (r.gapM > 0) expect(r.gapS).toBeCloseTo(race.clockS - passed(r.id, me.distanceM), 0)
    else expect(r.gapS).toBeCloseTo(passed('me', r.distanceM) - race.clockS, 0)
  }
})
test('止まっている間は、前の人とのタイム差だけが開いていく', () => {
  const { race, me } = runRace(5, (t) => (t < 60 ? 60 : 0), 60)
  const first = standings(race, me)[0]!
  for (let i = 0; i < 10 / DT; i++) stepRace(race, me, { dtS: DT, powerW: 0, lengthM: LENGTH, grade })
  const later = standings(race, me).find((r) => r.id === first.id)!
  expect(later.gapS - first.gapS).toBeCloseTo(10, 0)
})
test('結果を求めても、走っているレースの記録は変わらない', () => {
  const r = runRace(4, () => 110)
  const before = JSON.stringify(r.race)
  raceResults(r.race, r.me, { lengthM: LENGTH, grade, averageW: 110 })
  expect(JSON.stringify(r.race)).toBe(before)
})
