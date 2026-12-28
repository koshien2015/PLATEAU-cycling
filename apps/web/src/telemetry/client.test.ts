import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import Ajv from 'ajv'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createTelemetryClient, openSession, parseTelemetry } from './client'

const contracts = join(import.meta.dirname, '../../../../packages/contracts')
const json = (f: string) => JSON.parse(readFileSync(join(contracts, f), 'utf8'))
const base = json('fixtures/mock-80w.json')

class FakeSocket {
  static all: FakeSocket[] = []
  onopen: (() => void) | null = null
  onmessage: ((e: { data: unknown }) => void) | null = null
  onclose: ((e: { code: number }) => void) | null = null
  closed = false
  constructor(readonly url: string) {
    FakeSocket.all.push(this)
  }
  close() {
    this.closed = true
  }
  send(over: object = {}) {
    this.onmessage?.({ data: JSON.stringify({ ...base, powerAgeMs: 0, heartRateAgeMs: 0, cadenceAgeMs: 0, ...over }) })
  }
}
const sockets = () => FakeSocket.all
const latest = () => FakeSocket.all.at(-1)!

function setup() {
  const client = createTelemetryClient({
    url: 'ws://x/ws/telemetry',
    now: () => Date.now(),
    WebSocketImpl: FakeSocket as unknown as typeof WebSocket,
  })
  latest().onopen?.()
  return client
}

beforeEach(() => {
  FakeSocket.all = []
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

test('contracts の fixture はスキーマに適合し、そのまま読める', () => {
  const validate = new Ajv({ allowUnionTypes: true }).compile(json('telemetry.v1.schema.json'))
  for (const f of readdirSync(join(contracts, 'fixtures'))) {
    const data = json(`fixtures/${f}`)
    expect(validate(data), f).toBe(true)
    expect(parseTelemetry(JSON.stringify(data))).toEqual(data)
  }
})
test('接続が開いたまま無音でも、パワーは 3 秒、心拍は 5 秒で不明になる', () => {
  const c = setup()
  latest().send({ powerAgeMs: 100, heartRateAgeMs: 0 })
  vi.advanceTimersByTime(2800)
  expect(c.view().powerW).toBe(80)
  vi.advanceTimersByTime(200)
  expect(c.view()).toMatchObject({ link: 'open', powerW: null, cadenceRpm: 75, heartRateBpm: 112 })
  vi.advanceTimersByTime(2100)
  expect(c.view()).toMatchObject({ cadenceRpm: null, heartRateBpm: null })
})
test('PC と端末の時計がずれていても影響しない', () => {
  const c = setup()
  latest().send({ timestampMs: Date.now() - 3_600_000 })
  expect(c.view().powerW).toBe(80)
  latest().send({ seq: 43, timestampMs: Date.now() + 3_600_000 })
  expect(c.view().powerW).toBe(80)
})
test('古い seq は無視し、再接続後は小さい seq から受け付ける', () => {
  const c = setup()
  latest().send({ seq: 50, powerW: 100 })
  latest().send({ seq: 49, powerW: 10 })
  expect(c.view().powerW).toBe(100)
  latest().onclose?.({ code: 1006 })
  vi.advanceTimersByTime(1000)
  latest().onopen?.()
  latest().send({ seq: 1, powerW: 60 })
  expect(c.view().powerW).toBe(60)
})
test.each([['壊れた JSON', '{'], ['別の版', '{"type":"telemetry","version":2}'], ['null', 'null'], ['文字列のパワー', JSON.stringify({ ...base, powerW: '80' })]])(
  '%s は無視する',
  (_, data) => {
    const c = setup()
    expect(() => latest().onmessage?.({ data })).not.toThrow()
    expect(c.view().latest).toBeNull()
  },
)
test('切断後は 1, 2, 4, 5, 5 秒の間隔で再接続し、値を受信すると 1 秒に戻る', () => {
  const c = setup()
  for (const s of [1, 2, 4, 5, 5]) {
    const n = sockets().length
    latest().onclose?.({ code: 1006 })
    expect(c.view().link).toBe('lost')
    vi.advanceTimersByTime(s * 1000 - 1)
    expect(sockets()).toHaveLength(n)
    vi.advanceTimersByTime(1)
    expect(sockets()).toHaveLength(n + 1)
  }
  latest().onopen?.()
  expect(c.view().link).toBe('open')
  latest().send()
  latest().onclose?.({ code: 1006 })
  const n = sockets().length
  vi.advanceTimersByTime(1000)
  expect(sockets()).toHaveLength(n + 1)
})
test.each([[4401, 'unauthorized'], [4429, 'busy']])('close %d は %s になり自動再接続しない', (code, link) => {
  const c = setup()
  latest().onclose?.({ code })
  expect(c.view().link).toBe(link)
  vi.advanceTimersByTime(60_000)
  expect(sockets()).toHaveLength(1)
  c.reconnect()
  expect(sockets()).toHaveLength(2)
  latest().onopen?.()
  expect(c.view().link).toBe('open')
})
test('close() 後は再接続せず、古いソケットの通知も使わない', () => {
  const c = setup()
  const old = latest()
  c.close()
  expect(old.closed).toBe(true)
  old.onclose?.({ code: 1000 })
  vi.advanceTimersByTime(60_000)
  expect(sockets()).toHaveLength(1)
})
test('切断の通知がないまま 5 秒無音なら、切れたとみなしてつなぎ直す', () => {
  const c = setup()
  latest().send()
  const dead = latest()
  vi.advanceTimersByTime(4999)
  expect(c.view().link).toBe('open')
  vi.advanceTimersByTime(1)
  expect(c.view().link).toBe('lost')
  expect(dead.closed).toBe(true)
  vi.advanceTimersByTime(1000)
  expect(sockets()).toHaveLength(2)
  latest().onopen?.()
  latest().send({ seq: 1, powerW: 60 })
  dead.send({ seq: 999, powerW: 999 })
  expect(c.view()).toMatchObject({ link: 'open', powerW: 60 })
})
test('値が届き続ける間はつなぎ直さない', () => {
  setup()
  for (let i = 0; i < 100; i++) {
    latest().send({ seq: 100 + i })
    vi.advanceTimersByTime(250)
  }
  expect(sockets()).toHaveLength(1)
})
test('10 秒たっても接続が開かなければ、やり直す', () => {
  const c = createTelemetryClient({ url: 'ws://x', now: () => Date.now(), WebSocketImpl: FakeSocket as unknown as typeof WebSocket })
  vi.advanceTimersByTime(9999)
  expect(c.view().link).toBe('connecting')
  vi.advanceTimersByTime(1)
  expect(c.view().link).toBe('lost')
  vi.advanceTimersByTime(1000)
  expect(sockets()).toHaveLength(2)
})
test.each([[204, 'ok'], [401, 'wrong'], [429, 'limited'], [500, 'unreachable']])('接続コードの応答 %d → %s', async (status, want) => {
  vi.stubGlobal('fetch', async () => ({ ok: status === 204, status }))
  expect(await openSession('ABCD2345')).toBe(want)
})
test('gateway に届かないときは unreachable', async () => {
  vi.stubGlobal('fetch', async () => {
    throw new TypeError('network')
  })
  expect(await openSession('ABCD2345')).toBe('unreachable')
})
