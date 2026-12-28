import { expect, test } from 'vitest'
import { ghostAt, isGhost, type Ghost } from './ghost'
import { createRace, raceResults, standings, stepRace } from './race'
import { initialRide, reduceRide, stepRide, type RideState } from './ride'

const LENGTH = 1000
/** 一定の速さ (m/s) で走り切った記録 */
const ghost = (n: number, mps: number, over: Partial<Ghost> = {}): Ghost => {
  const timeS = LENGTH / mps
  const t = Array.from({ length: Math.ceil(timeS) }, (_, i) => i)
  return {
    id: `ghost${n}`, name: `自分${n}`, color: '#5fd4ff', timeS, averageW: 80,
    track: { t: [...t, timeS], s: [...t.map((v) => v * mps), LENGTH], rpm: [...t.map(() => 70), 70] }, ...over,
  }
}
const run = (ghosts: Ghost[], powerW: (t: number) => number | null, seconds = Infinity, baseW: number | null = null) => {
  const race = createRace(1, baseW, 65, ghosts)
  let me: RideState = reduceRide(initialRide, 'start')
  for (let t = 0; t < seconds && me.phase === 'riding'; t += 0.05) {
    const w = powerW(t)
    me = stepRide(me, { dtS: 0.05, powerW: w, riderKg: 65, routeLengthM: LENGTH, grade: 0, air: 1 - race.draft })
    stepRace(race, me, { dtS: 0.05, powerW: w, lengthM: LENGTH, grade: () => 0 })
  }
  return { race, me }
}

test('記録した時刻の位置にいて、間はなめらかにつなぐ', () => {
  const g = ghost(1, 6)
  expect(ghostAt(g, 0).distanceM).toBe(0)
  expect(ghostAt(g, 10.5).distanceM).toBeCloseTo(63)
  expect(ghostAt(g, 10.5).speedKph).toBeCloseTo(21.6)
  expect(ghostAt(g, 10.5).rpm).toBe(70)
})
test('ゴールのあとは、そのまま先へ抜けていく', () => {
  expect(ghostAt(ghost(1, 5), 210).distanceM).toBeCloseTo(1050)
})
test('途絶えて距離が進まなかった記録でも、位置が決まる', () => {
  const g = ghost(1, 5, { track: { t: [0, 1, 1, 1, 2], s: [0, 5, 5, 5, 10], rpm: [70, 70, null, null, 70] } })
  expect(ghostAt(g, 1).distanceM).toBe(5)
  expect(ghostAt(g, 1.5).distanceM).toBe(7.5)
})
test('ゴーストは強さの設定や調子に左右されず、記録どおりに走る', () => {
  const { race } = run([ghost(1, 6)], () => 80, 60)
  expect(race.rivals).toHaveLength(1)
  expect(race.rivals[0]!.ride.distanceM).toBeCloseTo(360, -1)
  expect(race.rivals[0]!.ride.distanceM).toBeCloseTo(6 * race.clockS, 3)
})
test('空いた枠だけを CPU で補う', () => {
  const ids = (n: number, baseW: number | null) =>
    createRace(1, baseW, 65, Array.from({ length: n }, (_, i) => ghost(i + 1, 6))).rivals.map((r) => r.id)
  expect(ids(2, 80)).toEqual(['cpu1', 'cpu2', 'cpu3', 'ghost1', 'ghost2'])
  expect(ids(5, 80)).toHaveLength(5)
  expect(ids(2, null)).toEqual(['ghost1', 'ghost2'])
  const lanes = createRace(1, 80, 65, [ghost(1, 6), ghost(2, 6)]).rivals.map((r) => r.x)
  expect(new Set(lanes).size).toBe(5)
})
test('センサーが途絶えたらゴーストも止まり、戻ったとき位置が飛ばない', () => {
  const before = run([ghost(1, 6)], (t) => (t < 30 ? 80 : null), 50).race
  expect(before.rivals[0]!.ride.distanceM).toBeCloseTo(180, 0)
  expect(before.rivals[0]!.ride.speedKph).toBe(0)
  const after = run([ghost(1, 6)], (t) => (t < 30 || t > 50 ? 80 : null), 51).race
  expect(after.rivals[0]!.ride.distanceM).toBeCloseTo(186, 0)
})
test('タイム差は、記録した通過時刻との差になる', () => {
  const { race, me } = run([ghost(1, 9)], () => 80, 60)
  const g = standings(race, me).find((s) => s.id === 'ghost1')!
  expect(g.rank).toBe(1)
  expect(g.gapS).toBeCloseTo(race.clockS - me.distanceM / 9, 1)
})
test('結果には、記録したタイムと平均パワーをそのまま使う', () => {
  const ghosts = [ghost(1, 9, { averageW: 131 }), ghost(2, 3, { averageW: 42 })]
  const { race, me } = run(ghosts, () => 80)
  const list = raceResults(race, me, { lengthM: LENGTH, grade: () => 0, averageW: 80 })
  expect(list.map((r) => r.id)).toEqual(['ghost1', 'me', 'ghost2'])
  expect(list[0]!.timeS).toBeCloseTo(LENGTH / 9)
  expect(list[0]!.averageW).toBeCloseTo(131)
  expect(list[2]!.timeS).toBeCloseTo(LENGTH / 3)
})
test('同じタイムは同じ順位', () => {
  const { race, me } = run([ghost(1, 9), ghost(2, 9)], () => 80)
  expect(raceResults(race, me, { lengthM: LENGTH, grade: () => 0, averageW: 80 }).map((r) => r.rank)).toEqual([1, 1, 3])
})
test('ゴーストかどうかを id で見分ける', () => {
  expect(['ghost1', 'cpu1', 'me'].map(isGhost)).toEqual([true, false, false])
})
