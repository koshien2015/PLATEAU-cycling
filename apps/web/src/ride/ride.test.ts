import { expect, test } from 'vitest'
import { initialRide, reduceRide, steadySpeedKph, stepRide, type RideState } from './ride'

const routeLengthM = 1192
const riding = reduceRide(initialRide, 'start')
const step = (s: RideState, dtS: number, powerW: number | null, grade = 0, riderKg = 65) =>
  stepRide(s, { dtS, powerW, routeLengthM, grade, riderKg })
function run(s: RideState, seconds: number, powerW: number | null, grade = 0, riderKg = 65) {
  for (let i = 0; i < Math.round(seconds * 60); i++) s = step(s, 1 / 60, powerW, grade, riderKg)
  return s
}

// 平地・無風・ブラケット姿勢・車体と荷物 9kg の公開されている表（README の「速度の決め方」）。50 / 60 / 70 / 80kg
test.each([
  [20, [51, 53, 56, 58]],
  [25, [89, 92, 95, 98]],
  [30, [143, 147, 151, 155]],
  [35, [218, 223, 227, 231]],
])('平地 %dkm/h に必要なパワーが表と合う', (kph, watts) =>
  watts.forEach((w, i) => expect(Math.abs(steadySpeedKph(w, 50 + i * 10, 0) - kph)).toBeLessThan(0.3)))
test('上りは遅く、重いほど遅い。下りは速い', () => {
  const at = (grade: number, kg = 65) => steadySpeedKph(80, kg, grade)
  expect(at(0.03)).toBeLessThan(at(0) - 4)
  expect(at(0.03, 80)).toBeLessThan(at(0.03, 50) - 1.5)
  expect(at(-0.03)).toBeGreaterThan(at(0) + 4)
  expect(steadySpeedKph(0, 65, 0)).toBe(0)
})
test('坂は実際どおりに効く', () => {
  // 74kg を 5% の坂で時速 10km：坂 100.8W + 転がり 8.9W + 空気 4.4W を、伝わる割合 0.976 で割る
  expect(steadySpeedKph(116.9, 65, 0.05)).toBeCloseTo(10, 1)
})
test('いちばん急な上りで止まっても、低いパワーで走り出せる', () => {
  expect(run(riding, 60, 50, 0.055, 80).speedKph).toBeCloseTo(steadySpeedKph(50, 80, 0.055), 1)
  expect(steadySpeedKph(50, 80, 0.055)).toBeGreaterThan(3)
})
test('開始前は動かない', () => expect(run(initialRide, 5, 80)).toEqual(initialRide))
test('こぎ続けると、その坂とパワーでの速さに落ち着く', () => {
  const long = (s: RideState, w: number, grade: number) => {
    for (let i = 0; i < 120 * 60; i++) s = { ...step(s, 1 / 60, w, grade), distanceM: 0 }
    return s.speedKph
  }
  expect(long(riding, 80, 0)).toBeCloseTo(steadySpeedKph(80, 65, 0), 1)
  expect(long(riding, 80, 0.04)).toBeCloseTo(steadySpeedKph(80, 65, 0.04), 1)
  expect(long(riding, 400, -0.055)).toBeCloseTo(60, 6)
})
test('走り出して 10 秒で 12km/h を超え、勢いは上りに入ってもすぐには消えない', () => {
  expect(run(riding, 10, 80).speedKph).toBeGreaterThan(12)
  const fast = run(riding, 60, 80)
  expect(run(fast, 3, 80, 0.05).speedKph).toBeGreaterThan(steadySpeedKph(80, 65, 0.05) + 3)
})
test('足を止めると、平地では 18 秒以内に止まり、下りでは転がり続ける', () => {
  const moving = run(riding, 60, 80)
  expect(run(moving, 3, 0).speedKph).toBeGreaterThan(10)
  expect(run(moving, 18, 0).speedKph).toBe(0)
  expect(run(moving, 18, 0, -0.04).speedKph).toBeGreaterThan(10)
})
test('上り坂で止まっても、後ろへは下がらない', () => {
  const s = run(run(riding, 20, 80), 30, 0, 0.05)
  expect(s.speedKph).toBe(0)
  expect(run(s, 5, 0, 0.05).distanceM).toBe(s.distanceM)
})
test('途絶(null)では下りでも止まり、復帰しても距離が飛ばない', () => {
  const stopped = run(run(riding, 60, 80), 15, null, -0.05)
  expect(stopped.speedKph).toBe(0)
  expect(step(stopped, 1 / 60, 80).distanceM - stopped.distanceM).toBeLessThan(0.1)
})
test('途絶中は rideTimeS が進まず、0W では進む', () => {
  expect(run(riding, 10, null).rideTimeS).toBe(0)
  expect(run(riding, 10, 0).rideTimeS).toBeCloseTo(10, 1)
})
test('pause 中は距離も時間も不変、resume は速度 0 から', () => {
  const p = reduceRide(run(riding, 20, 80), 'pause')
  const q = run(p, 30, 80)
  expect([q.distanceM, q.rideTimeS]).toEqual([p.distanceM, p.rideTimeS])
  const r = reduceRide(q, 'resume')
  expect([r.phase, r.speedKph, r.filteredPowerW]).toEqual(['riding', 0, 0])
})
test('スリープ復帰の大きな dt と逆行した dt は捨てる', () => {
  const s = run(riding, 20, 80)
  expect(step(s, 600, 80)).toEqual(s)
  expect(step(s, -1, 80)).toEqual(s)
})
test('1 秒以下の遅れは 0.25 秒分だけ進める', () => {
  const s = run(riding, 20, 80)
  expect(step(s, 0.9, 80).rideTimeS - s.rideTimeS).toBeCloseTo(0.25, 6)
})
test('ゴールで距離はルート長ちょうど、以後動かない', () => {
  const g = run(riding, 600, 120)
  expect(g.phase).toBe('finished')
  expect(g.distanceM).toBe(routeLengthM)
  expect(run(g, 5, 120)).toEqual(g)
})
test('終了とリセット', () => {
  const e = reduceRide(run(riding, 5, 80), 'end')
  expect(e.phase).toBe('ended')
  expect(e.distanceM).toBeGreaterThan(0)
  expect(reduceRide(e, 'reset')).toEqual(initialRide)
  expect(reduceRide(reduceRide(riding, 'pause'), 'end').phase).toBe('ended')
})
test('無効な操作は状態を変えない', () => {
  expect(reduceRide(initialRide, 'resume')).toBe(initialRide)
  expect(reduceRide(initialRide, 'end')).toBe(initialRide)
  expect(reduceRide(riding, 'start')).toBe(riding)
})
