import { useCallback, useEffect, useRef, useState } from 'react'
import { ME, createRace, holdRace, raceResults, standings, stepRace, type Race, type RaceResult, type Standing } from '../ride/race'
import { sendPart } from '../history/api'
import { createRecorder, type Recorder, type RideSample, type SaveState } from '../history/recorder'
import { MAX_GAP_S, SPEED_MODEL_VERSION, initialRide, reduceRide, stepRide, type RideAction, type RideState } from '../ride/ride'
import { gradeAt, type Route } from '../route/route'
import { CHASE, type RideScene, type Viewpoint } from '../scene/scene'
import type { RiderView } from '../scene/riderPrimitive'
import type { TelemetryClient, TelemetryView } from '../telemetry/client'

const PUBLISH_MS = 250

export type PauseReason = 'user' | 'hidden' | 'graphics' | 'auth'

export interface RideSnapshot {
  ride: RideState
  view: TelemetryView
  pauseReason: PauseReason | null
  /** 走り出してからの平均。途絶中は含めない */
  averageW: number
  race: RaceSnapshot | null
  /** 走行記録の保存。まだ走っていなければ null */
  saving: SaveState | null
}

export interface RaceSnapshot {
  standings: Standing[]
  /** 後ろについて減っている空気抵抗の割合 */
  draft: number
  results: RaceResult[] | null
}

const noView: TelemetryView = { link: 'connecting', latest: null, powerW: null, heartRateBpm: null, cadenceRpm: null }

export interface Course {
  route: Route
  laps: number
  riderKg: number
  /** CPU の強さ。null なら 1 人で走る */
  rivalW: number | null
  viewpoint: Viewpoint
}

const averageOf = (ride: RideState, joules: number) => (ride.rideTimeS > 0 ? joules / ride.rideTimeS : 0)

function ridersIn(
  race: Race | null, me: RideState, view: TelemetryView, viewpoint: Viewpoint, x: number,
  turn: (id: string, rpm: number) => number,
): RiderView[] {
  const chase = viewpoint === 'chase'
  const moving = me.phase === 'riding'
  const rpm = moving && (view.powerW ?? 0) > 0 ? (view.cadenceRpm ?? 75) : 0
  const mine: RiderView = { ...ME, name: '', s: me.distanceM, x, crank: turn(ME.id, rpm), visible: chase }
  const cameraS = me.distanceM - (chase ? CHASE.back : 0)
  return [
    mine,
    ...(race?.cpus ?? []).map((c) => {
      const near = c.ride.distanceM - cameraS
      const running = (moving || me.phase === 'finished') && c.ride.filteredPowerW > 5
      return {
        id: c.id, name: c.name, color: c.color, s: c.ride.distanceM, x: c.x,
        crank: turn(c.id, running ? 68 + (14 * c.ride.filteredPowerW) / race!.baseW : 0),
        // 目の前をふさぐ選手は描かない
        visible: near > -1 && !(near < (chase ? 3 : 1.6) && Math.abs(c.x - x * (chase ? 0.7 : 1)) < 0.9),
      }
    }),
  ]
}

/** 毎フレームの計算は ref で行い、React には 1 秒に 4 回だけ渡す。 */
export function useRideLoop(scene: RideScene | null, client: TelemetryClient | null, course: Course | null) {
  const ride = useRef(initialRide)
  const pauseReason = useRef<PauseReason | null>(null)
  const { route = null, laps = 1, riderKg = 0, rivalW = null, viewpoint = 'eye' } = course ?? {}
  const race = useRef<Race | null>(null)
  const results = useRef<RaceResult[] | null>(null)
  const joules = useRef(0)
  const recorder = useRef<Recorder | null>(null)
  const cranks = useRef(new Map<string, number>())
  const [snapshot, setSnapshot] = useState<RideSnapshot>({ ride: initialRide, view: noView, pauseReason: null, averageW: 0, race: null, saving: null })

  const publish = useCallback(() => {
    setSnapshot({
      ride: ride.current,
      view: client?.view() ?? noView,
      pauseReason: pauseReason.current,
      averageW: averageOf(ride.current, joules.current),
      race: race.current && { standings: standings(race.current, ride.current), draft: race.current.draft, results: results.current },
      saving: recorder.current?.state() ?? null,
    })
  }, [client])

  const sampleNow = useCallback((): Omit<RideSample, 'elapsedS'> => {
    const { rideTimeS, distanceM, speedKph } = ride.current
    const { powerW = null, heartRateBpm = null, cadenceRpm = null } = client?.view() ?? {}
    return {
      timeS: rideTimeS, distanceM, speedKph, powerW, heartRateBpm, cadenceRpm,
      x: race.current?.x ?? 0,
      others: (race.current?.cpus ?? []).map((c) => [c.ride.distanceM, c.x]),
    }
  }, [client])
  const finishRecord = useCallback((status: 'finished' | 'ended') => {
    const { rideTimeS, distanceM } = ride.current
    const list = results.current?.map(({ id, timeS, averageW }) => ({ id, timeS, averageW })) ?? null
    recorder.current?.finish({
      status, timeS: rideTimeS, distanceM, averageW: averageOf(ride.current, joules.current),
      results: list?.every((r) => Number.isFinite(r.timeS)) ? list : null,
    }, sampleNow)
  }, [sampleNow])

  /** 走り始める前の状態に戻し、相手を並べ直す */
  const line = useCallback(() => {
    race.current = rivalW === null ? null : createRace(Date.now(), rivalW, riderKg)
    results.current = null
    joules.current = 0
  }, [rivalW, riderKg])
  useEffect(() => {
    if (ride.current.phase === 'idle') line()
  }, [line, route, laps])

  const act = useCallback(
    (action: RideAction, reason: PauseReason = 'user') => {
      const next = reduceRide(ride.current, action)
      if (next === ride.current) return
      if (action === 'start' && route) {
        recorder.current = createRecorder({
          startedAtMs: Date.now(), routeId: route.id, routeVersion: route.version, lengthM: route.lengthM * laps, laps,
          speedModel: SPEED_MODEL_VERSION, rivalW: race.current && rivalW,
          rivals: (race.current?.cpus ?? []).map(({ id, name, color }) => ({ id, name, color })),
        }, sendPart)
      }
      ride.current = next
      pauseReason.current = next.phase === 'paused' ? reason : null
      if (next.phase === 'paused' && race.current) holdRace(race.current)
      if (next.phase === 'paused') recorder.current?.flush()
      if (next.phase === 'ended') finishRecord('ended')
      if (next.phase === 'idle') {
        recorder.current = null
        line()
      }
      publish()
    },
    [publish, line, finishRecord, route, laps, rivalW],
  )

  useEffect(() => {
    let last = performance.now()
    let published = 0
    let handle = requestAnimationFrame(function frame(now) {
      const dtS = (now - last) / 1000
      last = now
      const view = client?.view() ?? noView
      if (view.link === 'unauthorized' || view.link === 'busy') act('pause', 'auth')
      const before = ride.current.phase
      if (route) {
        const lengthM = route.lengthM * laps
        const grade = (s: number) => gradeAt(route, s)
        const { rideTimeS } = ride.current
        ride.current = stepRide(ride.current, {
          dtS, powerW: view.powerW, riderKg,
          routeLengthM: lengthM,
          grade: grade(ride.current.distanceM),
          air: 1 - (race.current?.draft ?? 0),
        })
        joules.current += (view.powerW ?? 0) * Math.max(0, ride.current.rideTimeS - rideTimeS)
        const finished = ride.current.phase === 'finished'
        // 自分がゴールしたあとも、残りの選手は走り続ける
        if (race.current && (before === 'riding' || finished)) {
          stepRace(race.current, ride.current, { dtS, powerW: finished ? 0 : view.powerW, lengthM, grade })
          if (finished && !results.current) {
            results.current = raceResults(race.current, ride.current, { lengthM, grade, averageW: averageOf(ride.current, joules.current) })
          }
        }
      }
      const dt = Math.min(Math.max(dtS, 0), 0.25)
      if (before === 'riding' && dtS <= MAX_GAP_S) recorder.current?.tick(dt, sampleNow)
      if (before === 'riding' && ride.current.phase === 'finished') finishRecord('finished')
      if (scene && route) {
        const x = race.current?.x ?? 0
        scene.setProgress(ride.current.distanceM, dt, x, viewpoint)
        scene.setRiders(ridersIn(race.current, ride.current, view, viewpoint, x, (id, rpm) => {
          const angle = ((cranks.current.get(id) ?? cranks.current.size) + (rpm / 60) * 2 * Math.PI * dt) % (2 * Math.PI)
          cranks.current.set(id, angle)
          return angle
        }))
      }
      if (now - published >= PUBLISH_MS || before !== ride.current.phase) {
        published = now
        publish()
      }
      handle = requestAnimationFrame(frame)
    })
    return () => cancelAnimationFrame(handle)
  }, [scene, client, route, laps, riderKg, viewpoint, act, publish, sampleNow, finishRecord])

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') act('pause', 'hidden')
      // スリープ中に通信が無言で切れることがあるので、戻ったらつなぎ直す。
      // コードの入力待ちなら、入力欄を消さないようそのままにする
      else if (client && client.view().link !== 'unauthorized') client.reconnect()
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [act, client])

  return { ...snapshot, act }
}
