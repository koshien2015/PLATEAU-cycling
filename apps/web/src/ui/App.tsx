import { useEffect, useMemo, useRef, useState } from 'react'
import { MAX_GHOSTS, isGhost } from '../ride/ghost'
import { ME } from '../ride/race'
import { availableRoutes } from '../route/catalog'
import { createRideScene, type Quality, type RideScene, type SceneStatus, type Viewpoint } from '../scene/scene'
import { createTelemetryClient, openSession, type TelemetryClient, type TelemetryView } from '../telemetry/client'
import { getRide, type SavedRideDetail } from '../history/api'
import { bestOf } from '../history/ghosts'
import { newBests } from '../history/insights'
import { newRecords } from '../history/sections'
import { SPEED_MODEL_VERSION } from '../ride/ride'
import type { LaneKey } from '../history/series'
import { ConnectCode } from './ConnectCode'
import type { SaveState } from '../history/recorder'
import { climbsOf, createAnnouncer, stretchAt, type Announcement } from './events'
import {
  QualitySelect, RIVAL, WEIGHT, loadQuality, loadRival, loadViewpoint, loadWeight, parseRival, parseWeight,
  saveQuality, saveRival, saveViewpoint, saveWeight,
} from './Controls'
import { formatKm, formatLength, formatTime } from './format'
import { GhostPicker } from './GhostPicker'
import { History, canReplay } from './History'
import { Hud } from './Hud'
import { MockPanel } from './MockPanel'
import { Banner, Confetti, Countdown, RaceBoard, RaceResults, type BannerProps } from './Race'
import { ReplayView, type ReplayDisplay } from './Replay'
import { Review } from './Review'
import { StartScreen, type RaceStyle } from './StartScreen'
import { sectionLabel } from './Sections'
import { StretchCard } from './Stretch'
import { useGhosts } from './useGhosts'
import { useInsights } from './useInsights'
import { useRecovery } from './useRecovery'
import { useReplay } from './useReplay'
import { useRideLoop, type PauseReason } from './useRideLoop'
import { useLiveSections, useSectionRides } from './useSections'
import { useWakeLock } from './useWakeLock'

const PAUSE_TEXT: Record<PauseReason, string> = {
  user: '一時停止中',
  hidden: '画面を離れたため一時停止しました',
  graphics: '描画が中断したため一時停止しました',
  auth: 'PC との接続が必要です',
}

const SAVING_TEXT: Record<SaveState, string> = {
  saving: '走行記録を保存しています…',
  saved: '走行記録を PC に保存しました',
  failing: '走行記録をまだ保存できていません。このページを開いたままにすると、PC につながりしだい保存します。',
  skipped: '10 秒より短いため、記録は残しません',
}

/** 開始を押してから走り出すまで。こぎ始める時間をとる */
const COUNTDOWN_S = 5
const BANNER_MS = 2600
/** 画質が低のときに描く、過去の自分の人数。近い順に選ぶ */
const GHOSTS_AT_LOW = 3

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

  const sky = route?.kind === 'sky'
  const [wish, setWish] = useState<RaceStyle>('cpu')
  // CPU とのレースは空中回廊だけ
  const style: RaceStyle = wish === 'cpu' && !sky ? 'solo' : wish
  const [picked, setPicked] = useState<string[] | null>(null)
  const [picking, setPicking] = useState(false)
  const [fill, setFill] = useState(true)
  const [showGhosts, setShowGhosts] = useState(true)
  const [showRanks, setShowRanks] = useState(true)
  const [rival, setRival] = useState(() => String(loadRival()))
  const rivalW = parseRival(rival)
  const [viewpoint, setViewpoint] = useState<Viewpoint>(loadViewpoint)
  const [countdown, setCountdown] = useState<number | null>(null)
  const [history, setHistory] = useState(false)
  const [replaying, setReplaying] = useState<{ saved: SavedRideDetail; fromS: number } | null>(null)
  const replay = replaying?.saved ?? null
  const [review, setReview] = useState<SavedRideDetail | null>(null)
  const [lanes, setLanes] = useState<LaneKey[]>(['heartRate', 'power'])
  const [replayView, setReplayView] = useState<Viewpoint>('chase')
  const [display, setDisplay] = useState<ReplayDisplay>('chart')

  const [mode, setMode] = useState<'mock' | 'ble'>()
  const [stamp, setStamp] = useState('false false')
  const past = useGhosts({ route, laps: sky ? laps : 1, mode, picked, riderKg: riderKg ?? WEIGHT.initial, wanted: style === 'ghost', stamp })
  const cpus = !sky || style === 'solo' ? 0 : style === 'cpu' ? MAX_GHOSTS : fill ? MAX_GHOSTS - past.line.length : 0

  const { ride, view, pauseReason, averageW, race, saving, rideId, act } = useRideLoop(replay ? null : scene, client, route
    ? {
        route,
        laps: sky ? laps : 1,
        riderKg: riderKg ?? WEIGHT.initial,
        rivalW: cpus > 0 ? (rivalW ?? RIVAL.initial) : null,
        ghosts: past.ghosts,
        ghostsShown: !showGhosts ? 0 : quality === 'low' ? GHOSTS_AT_LOW : MAX_GHOSTS,
        viewpoint: sky ? viewpoint : 'eye',
      }
    : null)
  const player = useReplay(scene, route ?? null, replay, replaying?.fromS ?? 0, replayView, mapStatus.kind === 'ready')
  const recovery = useRecovery(client, ride.phase, rideId)
  const insights = useInsights(review !== null || saving === 'saved', `${review?.id} ${rideId} ${saving} ${recovery?.phase === 'saved'}`)
  const watch = (saved: SavedRideDetail, fromS = 0) => {
    setHistory(false)
    setReview(null)
    setRouteId(saved.routeId)
    setReplaying({ saved, fromS })
  }
  const lookBack = (saved: SavedRideDetail) => {
    setHistory(false)
    setReplaying(null)
    setReview(saved)
  }
  const latestMode = view.latest?.mode
  useEffect(() => {
    if (latestMode) setMode(latestMode)
  }, [latestMode])
  // 走行が増えたり減ったりしたら、候補を読み直す
  useEffect(() => setStamp(`${saving === 'saved'} ${history}`), [saving, history])
  const recorded = review && routes.find((r) => r.id === review.routeId)
  const reviewed = review && recorded && canReplay(review, recorded) ? recorded : null
  const sectionRides = useSectionRides(
    review ? { route: reviewed ?? undefined, mode: review.mode, speedModel: review.speedModel } : { route, mode, speedModel: SPEED_MODEL_VERSION }, stamp,
  )
  const { live: sections, step: stepSection } = useLiveSections(route, sky ? laps : 1, sectionRides.rides)
  // 今回の走行を保存したあとでも、走り出す前の自己ベストと比べる
  const best = useRef<number | null>(null)
  best.current = bestOf(past.candidates ?? [])?.timeS ?? null
  const [bestBefore, setBestBefore] = useState<number | null>(null)
  const start = () => {
    setBestBefore(best.current)
    act('start')
  }
  useWakeLock(ride.phase === 'riding' || recovery?.phase === 'measuring' || player?.playing === true)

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

  const [banner, setBanner] = useState<{ key: number; what: BannerProps } | null>(null)
  const show = (what: BannerProps) => setBanner((b) => ({ key: (b?.key ?? 0) + 1, what }))
  useEffect(() => {
    if (!banner) return
    const timer = setTimeout(() => setBanner(null), BANNER_MS)
    return () => clearTimeout(timer)
  }, [banner])

  const climbs = useMemo(() => (route ? climbsOf(route) : []), [route])
  const announcer = useRef<ReturnType<typeof createAnnouncer> | null>(null)
  useEffect(() => {
    if (ride.phase === 'idle') announcer.current = null
    const record = stepSection(ride, view.powerW === null)
    const news = record && { kind: 'section' as const, title: '区間ベスト', detail: `${sectionLabel(record.section)}　${record.byS.toFixed(1)} 秒更新` }
    if (news && ride.phase === 'riding') show(news)
    if (ride.phase !== 'riding' || (route?.kind !== 'sky' && !race) || !route) return
    announcer.current ??= createAnnouncer({ lapM: route.lengthM, laps })
    const list = race?.standings ?? []
    const i = list.findIndex((r) => r.id === ME.id)
    const event: Announcement | null = announcer.current({
      timeS: ride.rideTimeS, distanceM: ride.distanceM, rank: i < 0 ? null : i + 1, riders: list.length, passed: list[i + 1]?.name ?? null,
    })
    if (event) show(news ? { ...event, detail: `${news.title}　${news.detail}` } : event)
  }, [ride]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (countdown === null) return
    const timer = setTimeout(() => {
      if (countdown > 1) return setCountdown(countdown - 1)
      setCountdown(null)
      start()
      show({ kind: 'go', title: 'GO' })
    }, 1000)
    // 画面を離れたら取り消す。戻ったときに走り出していると困る
    const cancel = () => document.visibilityState === 'hidden' && setCountdown(null)
    document.addEventListener('visibilitychange', cancel)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', cancel)
    }
  }, [countdown, act])

  // 次の相手の強さは、今回の自分の平均に合わせる。結果の表示中に相手を並べ直さないよう、入力欄へは戻るときに反映する
  const finishedRace = ride.phase === 'finished' && race?.results != null
  useEffect(() => {
    const next = parseRival(String(Math.round(averageW)))
    if (finishedRace && next !== null) saveRival(next)
  }, [finishedRace]) // eslint-disable-line react-hooks/exhaustive-deps
  const toStart = () => {
    act('reset')
    setBanner(null)
    if (finishedRace) setRival(String(loadRival()))
  }
  const begin = () => (style === 'solo' ? start() : setCountdown(COUNTDOWN_S))

  const qualitySelect = (
    <QualitySelect
      value={quality}
      onChange={(q: Quality) => {
        setQuality(q)
        saveQuality(q)
        scene?.setQuality(q)
      }}
    />
  )

  if (!route) return <p className="panel dialog">コースのデータがありません。</p>

  const problem = connectionProblem(view)
  const canRide = mapStatus.kind === 'ready' && view.link === 'open' && !graphicsLost
  const mock = !replay && view.latest?.mode === 'mock'
  const riding = ride.phase === 'riding' || ride.phase === 'paused'
  const stretch = riding && sky ? stretchAt({ lapM: route.lengthM, laps, climbs }, ride.distanceM) : null
  const done = ride.phase === 'finished' || ride.phase === 'ended'
  const bests = done && rideId && insights.all ? newBests(insights.all, rideId) : []
  const dropBpm = insights.all?.find((r) => r.id === rideId)?.recovery?.dropBpm
  const records = done && rideId ? newRecords(sectionRides.rides ?? [], rideId, sections.sections.length) : []

  return (
    <>
      <div ref={container} className="scene" />

      <div className="top">
        {mock && <strong className="mock-label" data-testid="mock-label">MOCK（実機ではありません）</strong>}
        {problem && !replay && <span className="status" role="status" data-testid="link-status">{problem}</span>}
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
        {mock && <MockPanel />}
        {ride.phase === 'idle' && countdown === null && !replay && view.link === 'open' && (
          <button type="button" data-testid="open-history" onClick={() => setHistory(true)}>走行記録</button>
        )}
        {!riding && (!replay || display !== 'none') && qualitySelect}
        {sky && !replay && (
          <button
            type="button"
            data-testid="viewpoint"
            onClick={() => {
              const next = viewpoint === 'chase' ? 'eye' : 'chase'
              setViewpoint(next)
              saveViewpoint(next)
            }}
          >
            視点：{viewpoint === 'chase' ? '後ろから' : '自分の目'}
          </button>
        )}
        {ride.phase === 'riding' && (
          <button type="button" className="pause" aria-label="一時停止" data-testid="pause" onClick={() => act('pause')}><i /><i /></button>
        )}
      </div>

      {view.link === 'unauthorized' && <ConnectCode onConnected={() => client?.reconnect()} />}

      {graphicsLost && (
        <div className="panel dialog" role="alert">
          <h2>描画が中断しました</h2>
          <p>ここまでの距離は {formatKm(ride.distanceM)} km です。再読み込みすると最初からになります。画質を下げると起きにくくなります。</p>
          <button type="button" className="primary" onClick={() => location.reload()}>再読み込み</button>
        </div>
      )}

      {countdown !== null && <Countdown left={countdown} total={COUNTDOWN_S} onCancel={() => setCountdown(null)} />}
      {riding && banner && <Banner key={banner.key} {...banner.what} />}

      {ride.phase === 'idle' && countdown === null && !replay && view.link !== 'unauthorized' && !graphicsLost && (
        <StartScreen
          routes={routes}
          route={route}
          onRoute={setRouteId}
          style={style}
          onStyle={setWish}
          line={past.line}
          ghostState={past.state}
          onRetryGhosts={past.retry}
          onPickGhosts={() => setPicking(true)}
          fill={fill}
          onFill={setFill}
          cpus={cpus}
          laps={laps}
          onLaps={setLaps}
          weight={weight}
          onWeight={(text) => {
            setWeight(text)
            const kg = parseWeight(text)
            if (kg !== null) saveWeight(kg)
          }}
          rival={rival}
          onRival={(text) => {
            setRival(text)
            const watts = parseRival(text)
            if (watts !== null) saveRival(watts)
          }}
          canRide={canRide}
          onStart={begin}
        />
      )}

      {history && ride.phase === 'idle' && view.link !== 'unauthorized' && (
        <div className="pause-screen">
          <History
            routes={routes}
            onReplay={watch}
            onReview={lookBack}
            onClose={() => setHistory(false)}
          />
        </div>
      )}
      {picking && ride.phase === 'idle' && view.link !== 'unauthorized' && past.candidates && (
        <div className="pause-screen">
          <GhostPicker
            candidates={past.candidates} initial={past.line.map((g) => g.ride.id)}
            onDone={(ids) => { setPicked(ids); setPicking(false) }} onClose={() => setPicking(false)}
          />
        </div>
      )}
      {replay && player && (
        <ReplayView
          saved={replay} route={route} climbs={climbs} control={player}
          viewpoint={replayView} onViewpoint={setReplayView} display={display} onDisplay={setDisplay}
          lanes={lanes} onLanes={setLanes}
          onReview={() => lookBack(replay)} onClose={() => { setReplaying(null); setHistory(true) }}
        />
      )}
      {review && ride.phase === 'idle' && view.link !== 'unauthorized' && (
        <Review
          saved={review} route={reviewed} insights={insights} sections={sectionRides}
          lanes={lanes} onLanes={setLanes} onReplay={(fromS) => watch(review, fromS)}
          onClose={() => { setReview(null); setHistory(true) }}
        />
      )}

      {done && race?.results && race.results.find((r) => r.id === ME.id)!.rank <= 3 && <Confetti />}
      {done && (
        <div className="panel dialog result" data-testid="result">
          <h1>{ride.phase === 'finished' ? 'ゴール！' : '走行を終了しました'}</h1>
          {race?.results && <RaceResults list={race.results} />}
          <ul className="stats">
            <li><b>{formatKm(ride.distanceM)}</b> km</li>
            <li><b>{formatTime(ride.rideTimeS)}</b></li>
            <li>平均 <b>{Math.round(averageW)}</b> W</li>
          </ul>
          {ride.phase === 'finished' && bestBefore !== null && ride.rideTimeS < bestBefore && (
            <p className="new-best" data-testid="new-best">自己ベストを {(bestBefore - ride.rideTimeS).toFixed(1)} 秒更新</p>
          )}
          {bests.length > 0 && (
            <p className="new-best" data-testid="power-best">
              パワー自己ベスト：{bests.map((c) => `${formatLength(c.durationS)} ${Math.round(c.watts)} W`).join('・')}
            </p>
          )}
          {records.length > 0 && (
            <p className="new-best" data-testid="section-best">
              区間ベスト：{records.map((r) => `${sectionLabel(sections.sections[r.index]!)} −${r.byS.toFixed(1)} 秒`).join('・')}
            </p>
          )}
          {recovery?.phase === 'measuring' && (
            <p className="cooldown" role="status" data-testid="recovery">
              バイクに座ったまま足を止めてください。1 分で心拍がどれだけ下がるかを測っています（残り {recovery.leftS} 秒）。ほかの画面に移っても続けます。
            </p>
          )}
          {recovery?.phase === 'saved' && dropBpm !== undefined && (
            <p className="cooldown" role="status" data-testid="recovery">ゴール後 1 分の心拍：<b>{dropBpm > 0 ? `−${dropBpm}` : dropBpm < 0 ? `＋${-dropBpm}` : '±0'}</b> bpm</p>
          )}
          {saving && <p className={saving === 'failing' ? 'error' : 'note'} role="status" data-testid="saving">{SAVING_TEXT[saving]}</p>}
          <div className="choices">
            <button type="button" onClick={toStart}>最初に戻る</button>
            <button
              type="button" data-testid="look-back" disabled={saving !== 'saved' || !rideId}
              onClick={() => {
                toStart()
                getRide(rideId!).then(lookBack, () => setHistory(true))
              }}
            >
              振り返る
            </button>
            <button type="button" className="primary" disabled={!canRide || (style === 'ghost' && past.state !== 'ready')} onClick={() => { toStart(); begin() }}>もう一度走る</button>
          </div>
        </div>
      )}

      {recovery?.phase === 'measuring' && ride.phase === 'idle' && (
        <p className="cooldown floating" role="status" data-testid="recovery">足を止めて、ゴール後の心拍を測っています（残り {recovery.leftS} 秒）</p>
      )}

      {ride.phase === 'paused' && pauseReason && view.link !== 'unauthorized' && !graphicsLost && (
        <div className="pause-screen">
          <div className="pause-menu" role="group" aria-label="一時停止">
            <h2>{pauseReason === 'auth' && view.link === 'open' ? '接続しました。再開できます' : PAUSE_TEXT[pauseReason]}</h2>
            <button type="button" className="primary" data-testid="resume" disabled={!canRide} onClick={() => act('resume')}>再開</button>
            {qualitySelect}
            {race && (
              <div className="choices">
                <button type="button" aria-pressed={showRanks} data-testid="show-ranks" onClick={() => setShowRanks(!showRanks)}>順位表</button>
                {race.standings.some((r) => isGhost(r.id)) && (
                  <button type="button" aria-pressed={showGhosts} data-testid="show-ghosts" onClick={() => setShowGhosts(!showGhosts)}>過去の自分</button>
                )}
              </div>
            )}
            <button type="button" data-testid="end" onClick={() => act('end')}>走行を終了</button>
          </div>
        </div>
      )}

      {stretch && <StretchCard key={`${stretch.kind}${stretch.from}`} route={route} stretch={stretch} />}
      {riding && race && showRanks && <RaceBoard list={race.standings} draft={race.draft} />}

      <div className="bottom" data-riding={riding || (player !== null && display === 'gauges')}>
        {riding && <Hud ride={ride} view={view} mock={mock} route={route} laps={sky ? laps : 1} rivals={race?.standings ?? []} rivalW={race && cpus > 0 ? rivalW : null} sections={sections} />}
        {replay && player && display === 'gauges' && (
          <Hud
            ride={player.moment.ride} view={player.moment} mock={replay.mode === 'mock'} route={route} laps={replay.laps}
            rivals={player.moment.standings} rivalW={replay.rivalW}
          />
        )}
        <div ref={credit} className="credit" />
      </div>
    </>
  )
}
