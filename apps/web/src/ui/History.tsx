import { useCallback, useEffect, useState } from 'react'
import { deleteRide, getRide, listRides, type SavedRide, type SavedRideDetail } from '../history/api'
import { ME } from '../ride/race'
import type { Route } from '../route/route'
import { formatKm, formatTime } from './format'

const STATUS = { finished: '完走', ended: '途中で終了', interrupted: '中断', riding: '走行中' }

/** 記録したときと同じ道が残っていれば再生できる */
export const canReplay = (ride: SavedRide, route: Route | undefined) => route !== undefined && route.version === ride.routeVersion

export function outcome(ride: SavedRide): string {
  const i = ride.results?.findIndex((r) => r.id === ME.id) ?? -1
  return i >= 0 ? `${i + 1} 位 / ${ride.results!.length} 人` : STATUS[ride.status]
}

export const when = (ms: number) =>
  new Date(ms).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', weekday: 'short', hour: 'numeric', minute: '2-digit' })
const whole = (v: number | null, unit: string) => (v === null ? '—' : `${Math.round(v)} ${unit}`)

/** PC に保存した走行の一覧 */
export function History({ routes, onReplay, onReview, onClose }: {
  routes: Route[]
  onReplay: (ride: SavedRideDetail) => void
  onReview: (ride: SavedRideDetail) => void
  onClose: () => void
}) {
  const [rides, setRides] = useState<SavedRide[] | 'loading' | 'failed'>('loading')
  const [asking, setAsking] = useState<string | null>(null)
  const [message, setMessage] = useState('')

  const load = useCallback(() => {
    setRides('loading')
    listRides().then(setRides, () => setRides('failed'))
  }, [])
  useEffect(load, [load])

  const remove = async (id: string) => {
    setAsking(null)
    const done = await deleteRide(id)
    setMessage(done ? '' : '消せませんでした。もう一度試してください。')
    if (done) setRides((list) => (Array.isArray(list) ? list.filter((r) => r.id !== id) : list))
  }

  const [opening, setOpening] = useState(false)
  const open = (id: string, then: (ride: SavedRideDetail) => void) => {
    setOpening(true)
    setMessage('')
    getRide(id).then(then, () => {
      setOpening(false)
      setMessage('走行を読み込めませんでした。もう一度試してください。')
    })
  }
  const routeOf = (r: SavedRide) => routes.find((x) => x.id === r.routeId)

  return (
    <div className="panel dialog history" data-testid="history">
      <header>
        <h2>走行記録</h2>
        <button type="button" onClick={onClose}>閉じる</button>
      </header>
      {message && <p className="error" role="alert">{message}</p>}
      {rides === 'loading' && <p>読み込んでいます…</p>}
      {rides === 'failed' && (
        <>
          <p className="error">走行記録を読み込めませんでした。PC のプログラムが古いときは、起動し直してください。</p>
          <button type="button" onClick={load}>もう一度読み込む</button>
        </>
      )}
      {Array.isArray(rides) && rides.length === 0 && <p>まだ記録がありません。10 秒以上走ると、自動で保存します。</p>}
      {Array.isArray(rides) && rides.length > 0 && (
        <ul>
          {rides.map((r) => (
            <li key={r.id} data-testid="history-ride">
              <div>
                <b>{when(r.startedAtMs)}</b>
                <span>{routeOf(r)?.name ?? r.routeId}{r.laps > 1 && ` ${r.laps} 周`}{r.mode === 'mock' && <em>模擬</em>}</span>
              </div>
              <strong>{outcome(r)}</strong>
              <dl>
                <div><dt>距離</dt><dd>{formatKm(r.distanceM)} km</dd></div>
                <div><dt>時間</dt><dd>{formatTime(r.timeS)}</dd></div>
                <div><dt>平均</dt><dd>{whole(r.averageW, 'W')}</dd></div>
                <div><dt>心拍</dt><dd>{whole(r.averageHeartRateBpm, 'bpm')}</dd></div>
              </dl>
              {canReplay(r, routeOf(r)) ? (
                <button type="button" className="primary" disabled={opening} onClick={() => open(r.id, onReplay)}>見る</button>
              ) : (
                <span>コースが変わり<br />再生できません</span>
              )}
              <button type="button" disabled={opening} onClick={() => open(r.id, onReview)}>分析</button>
              {asking === r.id ? (
                <button type="button" className="danger" onClick={() => void remove(r.id)}>本当に消す</button>
              ) : (
                <button type="button" onClick={() => setAsking(r.id)}>消す</button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
