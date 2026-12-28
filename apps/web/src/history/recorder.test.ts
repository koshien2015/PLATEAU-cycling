import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { RETRY_MS, createRecorder, type RideMeta, type RidePart, type RideSample, type SendResult } from './recorder'

const meta: RideMeta = {
  startedAtMs: 1, routeId: 'sky', routeVersion: 1, lengthM: 5000, laps: 1, speedModel: 3, rivalW: 80,
  rivals: [{ id: 'cpu1', name: 'CPU クライマー', color: '#d8432b' }],
}
const END = { status: 'finished' as const, timeS: 700, distanceM: 5000, averageW: 88, results: null }

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

/** 受け取った側は、同じ番号の記録を 1 つだけ残す */
function setup() {
  const answers: SendResult[] = []
  const parts: RidePart[] = []
  const saved = new Map<number, RideSample>()
  const recorder = createRecorder(meta, async (_id, part) => {
    parts.push(structuredClone(part))
    const answer = answers.shift() ?? 'ok'
    if (answer === 'ok') part.samples.forEach((s, i) => saved.set(part.first + i, s))
    return answer
  })
  let distanceM = 0
  const now = (): Omit<RideSample, 'elapsedS'> => ({
    timeS: 0, distanceM, speedKph: 21.6, powerW: 80, heartRateBpm: null, cadenceRpm: 75, x: 0, others: [[distanceM + 5, 0.6]],
  })
  const ride = async (seconds: number) => {
    for (let i = 0; i < seconds * 20; i++) {
      distanceM += 0.3
      recorder.tick(1 / 20, now)
      await vi.advanceTimersByTimeAsync(50)
    }
  }
  return { recorder, answers, parts, saved, ride, now }
}

test('1 秒に 1 回ずつ記録し、数秒ごとにまとめて送る', async () => {
  const t = setup()
  await t.ride(30)
  expect(t.saved.size).toBeGreaterThanOrEqual(25)
  expect(t.parts.length).toBeLessThan(8)
  const times = [...t.saved.values()].map((s) => s.elapsedS)
  times.forEach((e, i) => expect(Math.abs(e - i)).toBeLessThan(0.11))
})
test('送る内容に体重を含めない', async () => {
  const t = setup()
  await t.ride(12)
  expect(Object.keys(t.parts[0]!).sort()).toEqual([...Object.keys(meta), 'end', 'first', 'samples'].sort())
})
test('すぐにやめた走行は送らない', async () => {
  const t = setup()
  await t.ride(6)
  t.recorder.finish({ ...END, status: 'ended' }, t.now)
  await vi.advanceTimersByTimeAsync(60_000)
  expect(t.parts).toEqual([])
  expect(t.recorder.state()).toBe('skipped')
})
test('終わりは最後の記録と一緒に送り、届いたら保存済みになる', async () => {
  const t = setup()
  await t.ride(20.5)
  t.recorder.finish(END, t.now)
  expect(t.recorder.state()).toBe('saving')
  await vi.advanceTimersByTimeAsync(10)
  expect(t.recorder.state()).toBe('saved')
  expect(t.parts.at(-1)!.end).toEqual(END)
  expect(t.parts.slice(0, -1).every((p) => p.end === null)).toBe(true)
  expect(t.saved.get(t.saved.size - 1)!.elapsedS).toBeCloseTo(20.5, 1)
})
test('通信が切れている間はためておき、戻ったら抜けなく送る', async () => {
  const t = setup()
  t.answers.push(...Array<SendResult>(5).fill('retry'))
  await t.ride(40)
  t.recorder.finish(END, t.now)
  await vi.advanceTimersByTimeAsync(RETRY_MS * 7)
  expect(t.recorder.state()).toBe('saved')
  expect([...t.saved.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: t.saved.size }, (_, i) => i))
  expect(t.saved.size).toBeGreaterThanOrEqual(40)
})
test('走り終えたあとも、つながるまで送り直す', async () => {
  const t = setup()
  await t.ride(12)
  t.answers.push(...Array<SendResult>(10).fill('retry'))
  t.recorder.finish(END, t.now)
  await vi.advanceTimersByTimeAsync(RETRY_MS * 3)
  expect(t.recorder.state()).toBe('failing')
  await vi.advanceTimersByTimeAsync(RETRY_MS * 10)
  expect(t.recorder.state()).toBe('saved')
})
test('長くためた分は分けて送り、終わりは最後にだけ付ける', async () => {
  const t = setup()
  t.answers.push(...Array<SendResult>(200).fill('retry'))
  await t.ride(700)
  t.answers.length = 0
  t.parts.length = 0
  t.recorder.finish(END, t.now)
  await vi.advanceTimersByTimeAsync(RETRY_MS * 2)
  expect(t.recorder.state()).toBe('saved')
  expect(t.parts.length).toBeGreaterThan(1)
  expect(t.parts.every((p) => p.samples.length <= 300)).toBe(true)
  expect(t.parts.map((p) => p.end !== null)).toEqual(t.parts.map((_, i) => i === t.parts.length - 1))
})
test('受け付けられない内容は、送り続けない', async () => {
  const t = setup()
  t.answers.push('rejected')
  await t.ride(40)
  expect(t.parts).toHaveLength(1)
  expect(t.recorder.state()).toBe('failing')
})
test('センサーの異常な値は、未測定として残す', async () => {
  const t = setup()
  const odd = () => ({ ...t.now(), powerW: 32767, heartRateBpm: 65535, cadenceRpm: -3 })
  for (let i = 0; i < 12 * 20; i++) t.recorder.tick(1 / 20, odd)
  t.recorder.finish(END, odd)
  await vi.advanceTimersByTimeAsync(100)
  expect(t.saved.get(3)).toMatchObject({ powerW: null, heartRateBpm: null, cadenceRpm: null })
})
