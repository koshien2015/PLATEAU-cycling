import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SavedRideDetail } from '../history/api'
import { createReplay, type ReplayMoment } from '../history/replay'
import { ME } from '../ride/race'
import type { Route } from '../route/route'
import { blocksView, type Viewpoint } from '../scene/camera'
import type { RideScene } from '../scene/scene'

const PUBLISH_MS = 250
/** 相手のケイデンスは記録にないので、足の動きは一定にする */
const RIVAL_RPM = 75
/** 位置を飛ばしたとき、カメラをすぐに追いつかせる */
const SETTLE_S = 10

export interface ReplayControl {
  moment: ReplayMoment
  elapsedS: number
  durationS: number
  playing: boolean
  speed: number
  /** 位置を飛ばした回数。知らせをやり直すきっかけにする */
  jumps: number
  play(on: boolean): void
  setSpeed(speed: number): void
  seek(elapsedS: number): void
}

/** 記録を fromS から再生して 3D の街に描く。地図の準備ができるまでは進めない */
export function useReplay(
  scene: RideScene | null, route: Route | null, saved: SavedRideDetail | null, fromS: number, viewpoint: Viewpoint, ready: boolean,
): ReplayControl | null {
  const replay = useMemo(() => saved && createReplay(saved), [saved])
  const clock = useRef(0)
  const settle = useRef(false)
  const cranks = useRef(new Map<string, number>())
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [jumps, setJumps] = useState(0)
  const [elapsedS, setElapsedS] = useState(0)

  useEffect(() => {
    clock.current = fromS
    settle.current = true
    setElapsedS(fromS)
    setPlaying(true)
    setSpeed(1)
  }, [replay, fromS])

  useEffect(() => {
    if (!replay || !scene || !route) return
    let last = performance.now()
    let published = 0
    let handle = requestAnimationFrame(function frame(now) {
      const real = Math.min(Math.max((now - last) / 1000, 0), 0.25)
      last = now
      const dt = playing && ready ? Math.min(real * speed, replay.durationS - clock.current) : 0
      clock.current += dt
      const m = replay.at(clock.current)
      scene.setProgress(m.ride.distanceM, settle.current ? SETTLE_S : dt, m.x, viewpoint, m.ride.speedKph)
      settle.current = false
      scene.setRiders(m.riders.map((r) => {
        const me = r.id === ME.id
        const rpm = me ? (m.powerW ? (m.cadenceRpm ?? RIVAL_RPM) : 0) : RIVAL_RPM
        const crank = ((cranks.current.get(r.id) ?? cranks.current.size) + (rpm / 60) * 2 * Math.PI * dt) % (2 * Math.PI)
        cranks.current.set(r.id, crank)
        return {
          ...r, name: me ? '' : r.name, crank,
          visible: me ? viewpoint !== 'eye' : !blocksView(viewpoint, m.ride.distanceM, m.x, r),
        }
      }))
      if (now - published >= PUBLISH_MS) {
        published = now
        setElapsedS(clock.current)
        if (playing && clock.current >= replay.durationS) setPlaying(false)
      }
      handle = requestAnimationFrame(frame)
    })
    return () => cancelAnimationFrame(handle)
  }, [replay, scene, route, viewpoint, ready, playing, speed])

  const seek = useCallback((to: number) => {
    if (!replay) return
    clock.current = Math.min(replay.durationS, Math.max(0, to))
    settle.current = true
    setElapsedS(clock.current)
    setJumps((n) => n + 1)
  }, [replay])
  const play = useCallback((on: boolean) => {
    // 終わりまで見たあとの再生は、最初から
    if (on && replay && clock.current >= replay.durationS) seek(0)
    setPlaying(on)
  }, [replay, seek])

  const moment = useMemo(() => replay?.at(elapsedS) ?? null, [replay, elapsedS])
  return replay && moment ? { moment, elapsedS, durationS: replay.durationS, playing, speed, jumps, play, setSpeed, seek } : null
}
