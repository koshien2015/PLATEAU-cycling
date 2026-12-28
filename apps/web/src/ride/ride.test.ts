import { expect, test } from 'vitest'
import { initialRide, reduceRide, stepRide, targetSpeedKph, type RideState } from './ride'

const routeLengthM = 1192
const riding = reduceRide(initialRide, 'start')
const step = (s: RideState, dtS: number, powerW: number | null) => stepRide(s, { dtS, powerW, routeLengthM })
function run(s: RideState, seconds: number, powerW: number | null) {
  for (let i = 0; i < Math.round(seconds * 60); i++) s = step(s, 1 / 60, powerW)
  return s
}

test.each([[0, 0], [-5, 0], [50, 18.53], [80, 24], [120, 30], [300, 40]])('%dW → %d km/h', (w, v) =>
  expect(targetSpeedKph(w)).toBeCloseTo(v, 1))
test('開始前は動かない', () => expect(run(initialRide, 5, 80)).toEqual(initialRide))
test('80W で前進し 24km/h に収束', () => {
  const s = run(riding, 20, 80)
  expect(s.speedKph).toBeCloseTo(24, 1)
  expect(s.distanceM).toBeGreaterThan(60)
})
test('0W で 12 秒以内に完全停止', () => expect(run(run(riding, 20, 80), 12, 0).speedKph).toBe(0))
test('途絶(null)で減速・停止し、復帰しても距離が飛ばない', () => {
  const stopped = run(run(riding, 20, 80), 12, null)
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
