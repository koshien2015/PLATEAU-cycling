import { useEffect, useRef, useState } from 'react'
import type { SavedRideDetail } from '../history/api'
import type { LaneKey } from '../history/series'
import { ME } from '../ride/race'
import type { Route } from '../route/route'
import type { Viewpoint } from '../scene/camera'
import { createAnnouncer, stretchAt, type Announcement, type Climb } from './events'
import { formatTime } from './format'
import { when } from './History'
import { Banner, RaceBoard } from './Race'
import { LanePicker, RideChart } from './RideChart'
import { StretchCard } from './Stretch'
import type { ReplayControl } from './useReplay'

const VIEWS: [Viewpoint, string][] = [['chase', '後ろ'], ['front', '前'], ['side', '横'], ['high', '上空'], ['eye', '自分の目']]
/** none は、画面録画のために順位表なども消す */
export type ReplayDisplay = 'chart' | 'gauges' | 'none'
const DISPLAYS: [ReplayDisplay, string][] = [['chart', 'グラフ'], ['gauges', '計器'], ['none', 'なし']]
const SPEEDS = [0.5, 1, 2, 4, 8]
const SKIP_S = 10
/** 再生中に触らなければ、操作の帯を隠す。画面録画のじゃまにならないように */
const HIDE_MS = 3000
const BANNER_MS = 2600

interface Props {
  saved: SavedRideDetail
  route: Route
  climbs: Climb[]
  control: ReplayControl
  viewpoint: Viewpoint
  onViewpoint: (v: Viewpoint) => void
  display: ReplayDisplay
  onDisplay: (display: ReplayDisplay) => void
  lanes: LaneKey[]
  onLanes: (lanes: LaneKey[]) => void
  onReview: () => void
  onClose: () => void
}

export function ReplayView({
  saved, route, climbs, control, viewpoint, onViewpoint, display, onDisplay, lanes, onLanes, onReview, onClose,
}: Props) {
  const overlays = display !== 'none'
  const { moment, elapsedS, durationS, playing, speed, jumps, play, setSpeed, seek } = control
  const { distanceM, rideTimeS } = moment.ride
  const { laps } = saved
  const stretch = route.kind === 'sky' ? stretchAt({ lapM: route.lengthM, laps, climbs }, distanceM) : null

  const [banner, setBanner] = useState<{ key: number; news: Announcement } | null>(null)
  const announcer = useRef<ReturnType<typeof createAnnouncer> | null>(null)
  useEffect(() => {
    announcer.current = null
    setBanner(null)
  }, [jumps, saved])
  useEffect(() => {
    announcer.current ??= createAnnouncer({ lapM: route.lengthM, laps })
    const list = moment.standings
    const i = list.findIndex((r) => r.id === ME.id)
    const news = announcer.current({
      timeS: rideTimeS, distanceM, rank: i < 0 ? null : i + 1, riders: list.length, passed: list[i + 1]?.name ?? null,
    })
    if (news) setBanner((b) => ({ key: (b?.key ?? 0) + 1, news }))
  }, [moment]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!banner) return
    const timer = setTimeout(() => setBanner(null), BANNER_MS)
    return () => clearTimeout(timer)
  }, [banner])

  const [touched, setTouched] = useState(0)
  const [idle, setIdle] = useState(false)
  useEffect(() => {
    const wake = () => setTouched((n) => n + 1)
    const events = ['pointermove', 'pointerdown', 'keydown'] as const
    events.forEach((e) => window.addEventListener(e, wake))
    return () => events.forEach((e) => window.removeEventListener(e, wake))
  }, [])
  useEffect(() => {
    setIdle(false)
    if (!playing) return
    const timer = setTimeout(() => setIdle(true), HIDE_MS)
    return () => clearTimeout(timer)
  }, [touched, playing])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLElement && e.target.closest('button, input, select')) return
      if (e.key === ' ') play(!playing)
      else if (e.key === 'ArrowRight') seek(elapsedS + SKIP_S)
      else if (e.key === 'ArrowLeft') seek(elapsedS - SKIP_S)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [play, seek, playing, elapsedS])

  return (
    <div className="replay" data-idle={idle} data-display={display} data-testid="replay">
      <p className="replay-label">
        <b>リプレイ</b>{when(saved.startedAtMs)}{saved.mode === 'mock' && <em>模擬センサー</em>}
      </p>
      {overlays && stretch && <StretchCard key={`${stretch.kind}${stretch.from}`} route={route} stretch={stretch} />}
      {overlays && banner && <Banner key={banner.key} {...banner.news} />}
      {overlays && moment.standings.length > 0 && <RaceBoard list={moment.standings} draft={moment.draft} />}
      <div className="dock">
        <div className="transport" role="group" aria-label="再生の操作">
          {display === 'chart' && <LanePicker saved={saved} lanes={lanes} onLanes={onLanes} />}
          <button type="button" className="primary" data-testid="replay-play" onClick={() => play(!playing)}>{playing ? '止める' : '再生'}</button>
          <button type="button" onClick={() => seek(elapsedS - SKIP_S)} aria-label="10 秒戻る">−10</button>
          <button type="button" onClick={() => seek(elapsedS + SKIP_S)} aria-label="10 秒進む">＋10</button>
          <input
            type="range" min={0} max={durationS} step={0.1} value={elapsedS} aria-label="再生位置" data-testid="replay-seek"
            onChange={(e) => seek(Number(e.target.value))}
          />
          <span className="replay-time">{formatTime(elapsedS)} / {formatTime(durationS)}</span>
          <select value={speed} aria-label="再生の速さ" onChange={(e) => setSpeed(Number(e.target.value))}>
            {SPEEDS.map((n) => <option key={n} value={n}>{n} 倍</option>)}
          </select>
          <select value={viewpoint} aria-label="視点" data-testid="replay-view" onChange={(e) => onViewpoint(e.target.value as Viewpoint)}>
            {VIEWS.map(([v, label]) => <option key={v} value={v}>視点：{label}</option>)}
          </select>
          <select value={display} aria-label="画面に出すもの" data-testid="replay-display" onChange={(e) => onDisplay(e.target.value as ReplayDisplay)}>
            {DISPLAYS.map(([d, label]) => <option key={d} value={d}>表示：{label}</option>)}
          </select>
          <button type="button" data-testid="replay-review" onClick={onReview}>分析</button>
          <button type="button" data-testid="replay-close" onClick={onClose}>閉じる</button>
        </div>
        {display === 'chart' && <RideChart saved={saved} route={route} lanes={lanes} elapsedS={elapsedS} onSeek={seek} />}
      </div>
    </div>
  )
}
