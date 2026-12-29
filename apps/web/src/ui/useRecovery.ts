import { useEffect, useState } from 'react'
import { sendRecovery } from '../history/api'
import { RETRY_MS } from '../history/recorder'
import { RECOVERY_S, createRecovery } from '../history/recovery'
import type { RidePhase } from '../ride/ride'
import type { TelemetryClient } from '../telemetry/client'

const MAX_TRIES = 12

export type RecoveryState = { phase: 'measuring'; leftS: number } | { phase: 'saved' } | null

/** ゴールしたら 1 分だけ心拍を測り、走行に加える。ゴールの画面を閉じても、次に走り出すまでは続ける。心拍計がなければ何も出さない */
export function useRecovery(client: TelemetryClient | null, phase: RidePhase, rideId: string | null): RecoveryState {
  const [state, setState] = useState<RecoveryState>(null)
  const [finishedRideId, setFinishedRideId] = useState<string | null>(null)
  useEffect(() => {
    if (phase === 'finished') setFinishedRideId(rideId)
    else if (phase === 'riding') setFinishedRideId(null)
  }, [phase, rideId])
  useEffect(() => {
    setState(null)
    if (!client || !finishedRideId) return
    const id = finishedRideId
    const recovery = createRecovery()
    const start = performance.now()
    let retry: ReturnType<typeof setTimeout> | undefined
    let closed = false

    const send = async (tries: number) => {
      const result = await sendRecovery(id, recovery.samples)
      if (closed) return
      if (result === 'ok') setState({ phase: 'saved' })
      // 走行の保存より先に届くと断られるので、間をおいて送り直す
      else if (result === 'retry' && tries < MAX_TRIES) retry = setTimeout(() => void send(tries + 1), RETRY_MS)
      else setState(null)
    }
    const measure = () => {
      const s = Math.round((performance.now() - start) / 1000)
      const { heartRateBpm, powerW } = client.view()
      const progress = recovery.add(s, { heartRateBpm, powerW })
      if (progress !== 'measuring') clearInterval(timer)
      if (progress === 'stopped') setState(null)
      else if (heartRateBpm !== null || s > 5) setState({ phase: 'measuring', leftS: Math.max(0, RECOVERY_S - s) })
      if (progress === 'done') void send(1)
    }
    const timer = setInterval(measure, 1000)
    measure()
    return () => {
      closed = true
      clearInterval(timer)
      clearTimeout(retry)
    }
  }, [client, finishedRideId])
  return state
}
