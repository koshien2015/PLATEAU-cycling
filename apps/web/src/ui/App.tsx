import { useEffect, useRef, useState } from 'react'
import { availableRoutes } from '../route/catalog'
import { createRideScene, type Quality, type RideScene, type SceneStatus } from '../scene/scene'
import { createTelemetryClient, openSession, type TelemetryClient, type TelemetryView } from '../telemetry/client'
import { ConnectCode } from './ConnectCode'
import { QualitySelect, WEIGHT, loadQuality, loadWeight, parseWeight, saveQuality, saveWeight } from './Controls'
import { formatKm, formatTime } from './format'
import { Hud } from './Hud'
import { MockPanel } from './MockPanel'
import { useRideLoop, type PauseReason } from './useRideLoop'
import { useWakeLock, wakeLockSupported } from './useWakeLock'

const PAUSE_TEXT: Record<PauseReason, string> = {
  user: '一時停止中',
  hidden: '画面を離れたため一時停止しました',
  graphics: '描画が中断したため一時停止しました',
  auth: 'PC との接続が必要です',
}

/** 1 行で状態を伝える。問題がなければ null。 */
function connectionProblem(view: TelemetryView): string | null {
  switch (view.link) {
    case 'connecting':
      return 'PC に接続しています…'
    case 'lost':
      return 'PC との接続が切れました。つなぎ直しています…'
    case 'busy':
      return '接続している端末が多すぎます。ほかの端末の画面を閉じてください。'
    case 'unauthorized':
      return 'PC との接続が必要です'
    case 'open':
      if (!view.latest) return 'センサーの値を待っています…'
      if (view.latest.bikeState === 'connecting') return 'バイクに接続しています…'
      if (view.latest.bikeState === 'disconnected') return 'バイクが未接続です'
      return view.powerW === null ? 'センサー更新なし' : null
  }
}

/** URL の接続コードを使って接続する。コードは履歴に残さない。 */
async function connect(): Promise<TelemetryClient> {
  const url = new URL(location.href)
  const code = url.searchParams.get('code')
  if (code) {
    url.searchParams.delete('code')
    history.replaceState(null, '', url)
    await openSession(code)
  }
  return createTelemetryClient({ url: `ws://${location.host}/ws/telemetry`, now: () => performance.now() })
}

export function App() {
  const [routes] = useState(() => availableRoutes())
  const [routeId, setRouteId] = useState(routes[0]?.id)
  const route = routes.find((r) => r.id === routeId)

  const container = useRef<HTMLDivElement>(null)
  const credit = useRef<HTMLDivElement>(null)
  const [quality, setQuality] = useState(loadQuality)
  const [scene, setScene] = useState<RideScene | null>(null)
  const [mapStatus, setMapStatus] = useState<SceneStatus>({ kind: 'loading' })
  const [graphicsLost, setGraphicsLost] = useState(false)
  const [client, setClient] = useState<TelemetryClient | null>(null)

  const [laps, setLaps] = useState(1)
  const [weight, setWeight] = useState(() => String(loadWeight()))
  const riderKg = parseWeight(weight)

  const { ride, view, pauseReason, act } = useRideLoop(
    scene, client, route ? { route, laps: route.kind === 'sky' ? laps : 1, riderKg: riderKg ?? WEIGHT.initial } : null,
  )
  useWakeLock(ride.phase === 'riding')

  useEffect(() => {
    let closed = false
    let created: TelemetryClient | null = null
    void connect().then((c) => {
      if (closed) c.close()
      else setClient((created = c))
    })
    return () => {
      closed = true
      created?.close()
    }
  }, [])

  useEffect(() => {
    if (!route) return
    let s: RideScene
    try {
      s = createRideScene(container.current!, credit.current!, route, loadQuality())
    } catch (e) {
      console.error('3D 表示の初期化に失敗', e)
      setMapStatus({ kind: 'failed', message: '3D 表示を開始できませんでした。ページを再読み込みしてください' })
      return
    }
    setScene(s)
    s.onStatus(setMapStatus)
    return () => {
      setScene(null)
      s.destroy()
    }
  }, [route])

  useEffect(
    () =>
      scene?.onGraphicsLost(() => {
        setGraphicsLost(true)
        act('pause', 'graphics')
      }),
    [scene, act],
  )

  if (!route) return <p className="panel dialog">コースのデータがありません。</p>

  const problem = connectionProblem(view)
  const canRide = mapStatus.kind === 'ready' && view.link === 'open' && !graphicsLost
  const mock = view.latest?.mode === 'mock'
  const riding = ride.phase === 'riding' || ride.phase === 'paused'
  const done = ride.phase === 'finished' || ride.phase === 'ended'

  return (
    <>
      <div ref={container} className="scene" />

      <div className="top">
        {mock && <strong className="mock-label" data-testid="mock-label">MOCK（実機ではありません）</strong>}
        {problem && <span className="status" role="status" data-testid="link-status">{problem}</span>}
        {mapStatus.kind !== 'ready' && (
          <span className="status" role="status" data-testid="map-status">
            {mapStatus.kind === 'loading' ? '地図を読み込んでいます…' : mapStatus.message}
          </span>
        )}
        {mapStatus.kind === 'failed' && scene && (
          <button type="button" onClick={() => scene.retry()}>地図を再読み込み</button>
        )}
        {view.link === 'busy' && (
          <button type="button" onClick={() => client?.reconnect()}>もう一度接続</button>
        )}
      </div>

      <div className="side">
        <QualitySelect
          value={quality}
          onChange={(q: Quality) => {
            setQuality(q)
            saveQuality(q)
            scene?.setQuality(q)
          }}
        />
        {mock && <MockPanel />}
      </div>

      {view.link === 'unauthorized' && <ConnectCode onConnected={() => client?.reconnect()} />}

      {graphicsLost && (
        <div className="panel dialog" role="alert">
          <h2>描画が中断しました</h2>
          <p>ここまでの距離は {formatKm(ride.distanceM)} km です。再読み込みすると最初からになります。画質を下げると起きにくくなります。</p>
          <button type="button" className="primary" onClick={() => location.reload()}>再読み込み</button>
        </div>
      )}

      {ride.phase === 'idle' && view.link !== 'unauthorized' && !graphicsLost && (
        <div className="panel dialog">
          <h1>{route.name}</h1>
          <p>{(route.lengthM / 1000).toFixed(1)} km。バイクの負荷は本体で調整してください。</p>
          <p className="note">
            {route.kind === 'sky'
              ? '空中回廊は架空の道で、実際にはありません。建物の形は PLATEAU のデータで、窓と外壁の色は演出です。'
              : '建物の形は PLATEAU のデータです。窓と外壁の色、路面や白線、木と街灯は演出です。'}
          </p>
          {routes.length > 1 && (
            <label>
              コース
              <select value={route.id} onChange={(e) => setRouteId(e.target.value)}>
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </label>
          )}
          <div className="fields">
            {route.kind === 'sky' && (
              <label>
                周回
                <select value={laps} onChange={(e) => setLaps(Number(e.target.value))} data-testid="laps">
                  {[1, 2, 3].map((n) => (
                    <option key={n} value={n}>{n} 周（{((route.lengthM * n) / 1000).toFixed(1)} km）</option>
                  ))}
                </select>
              </label>
            )}
            <label>
              体重 (kg)
              <input
                type="number"
                inputMode="decimal"
                min={WEIGHT.min}
                max={WEIGHT.max}
                value={weight}
                data-testid="weight"
                onChange={(e) => {
                  setWeight(e.target.value)
                  const kg = parseWeight(e.target.value)
                  if (kg !== null) saveWeight(kg)
                }}
              />
            </label>
          </div>
          <p className={riderKg === null ? 'error' : 'note'}>
            {riderKg === null
              ? `体重は ${WEIGHT.min}〜${WEIGHT.max} の数字で入れてください。`
              : '体重は速度の計算だけに使い、この端末の外へは送りません。'}
          </p>
          {!wakeLockSupported() && (
            <p className="note">
              走行中に画面が消えないよう、iPad の「設定 → 画面表示と明るさ → 自動ロック」を長めにしてください。
            </p>
          )}
          <button type="button" className="primary" data-testid="start" disabled={!canRide || riderKg === null} onClick={() => act('start')}>
            開始
          </button>
        </div>
      )}

      {done && (
        <div className="panel dialog" data-testid="result">
          <h1>{ride.phase === 'finished' ? 'ゴール' : '走行を終了しました'}</h1>
          <p>{formatKm(ride.distanceM)} km ／ {formatTime(ride.rideTimeS)}</p>
          <button type="button" className="primary" onClick={() => act('reset')}>最初に戻る</button>
        </div>
      )}

      {ride.phase === 'paused' && pauseReason && (
        <div className="paused">
          {pauseReason === 'auth' && view.link === 'open' ? '接続しました。再開できます' : PAUSE_TEXT[pauseReason]}
        </div>
      )}

      <div className="bottom">
        {riding && (
          <>
            <Hud ride={ride} view={view} route={route} laps={route.kind === 'sky' ? laps : 1} />
            <div className="controls">
              {ride.phase === 'riding' ? (
                <button type="button" data-testid="pause" onClick={() => act('pause')}>一時停止</button>
              ) : (
                <button type="button" className="primary" data-testid="resume" disabled={!canRide} onClick={() => act('resume')}>
                  再開
                </button>
              )}
              <button type="button" data-testid="end" onClick={() => act('end')}>終了</button>
            </div>
          </>
        )}
        <div ref={credit} className="credit" />
      </div>
    </>
  )
}
