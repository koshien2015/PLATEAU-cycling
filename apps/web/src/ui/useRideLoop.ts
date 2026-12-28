import { useCallback, useEffect, useRef, useState } from 'react'
import { initialRide, reduceRide, stepRide, type RideAction, type RideState } from '../ride/ride'
import { gradeAt, type Route } from '../route/route'
import type { RideScene } from '../scene/scene'
import type { TelemetryClient, TelemetryView } from '../telemetry/client'

const PUBLISH_MS = 250

export type PauseReason = 'user' | 'hidden' | 'graphics' | 'auth'

export interface RideSnapshot {
  ride: RideState
  view: TelemetryView
  pauseReason: PauseReason | null
}

const noView: TelemetryView = { link: 'connecting', latest: null, powerW: null, heartRateBpm: null, cadenceRpm: null }

export interface Course {
  route: Route
  laps: number
  riderKg: number
}

/** 毎フレームの計算は ref で行い、React には 1 秒に 4 回だけ渡す。 */
export function useRideLoop(scene: RideScene | null, client: TelemetryClient | null, course: Course | null) {
  const ride = useRef(initialRide)
  const pauseReason = useRef<PauseReason | null>(null)
  const { route = null, laps = 1, riderKg = 0 } = course ?? {}
  const [snapshot, setSnapshot] = useState<RideSnapshot>({ ride: initialRide, view: noView, pauseReason: null })

  const publish = useCallback(() => {
    setSnapshot({ ride: ride.current, view: client?.view() ?? noView, pauseReason: pauseReason.current })
  }, [client])

  const act = useCallback(
    (action: RideAction, reason: PauseReason = 'user') => {
      const next = reduceRide(ride.current, action)
      if (next === ride.current) return
      ride.current = next
      pauseReason.current = next.phase === 'paused' ? reason : null
      publish()
    },
    [publish],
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
        ride.current = stepRide(ride.current, {
          dtS, powerW: view.powerW, riderKg,
          routeLengthM: route.lengthM * laps,
          grade: gradeAt(route, ride.current.distanceM),
        })
      }
      scene?.setProgress(ride.current.distanceM, Math.min(Math.max(dtS, 0), 0.25))
      if (now - published >= PUBLISH_MS || before !== ride.current.phase) {
        published = now
        publish()
      }
      handle = requestAnimationFrame(frame)
    })
    return () => cancelAnimationFrame(handle)
  }, [scene, client, route, laps, riderKg, act, publish])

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
