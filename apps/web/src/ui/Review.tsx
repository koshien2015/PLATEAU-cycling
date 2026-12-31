import type { SavedRideDetail } from '../history/api'
import type { LaneKey } from '../history/series'
import type { Route } from '../route/route'
import { sectionsOf } from '../route/sections'
import { Fitness } from './Fitness'
import { formatKm, formatTime } from './format'
import { outcome, when } from './History'
import { PowerCurve } from './PowerCurve'
import { LanePicker, RideChart } from './RideChart'
import { SectionTable } from './Sections'
import type { InsightsState } from './useInsights'
import type { SectionRides } from './useSections'

interface Props {
  saved: SavedRideDetail
  /** 記録したときと同じ道。残っていなければ null で、リプレイは出せない */
  route: Route | null
  insights: InsightsState
  sections: SectionRides
  lanes: LaneKey[]
  onLanes: (lanes: LaneKey[]) => void
  onReplay: (fromS: number) => void
  onClose: () => void
}

/** 走行 1 回の振り返り。3D を出さずに、グラフと指標だけを見る */
export function Review({ saved, route, insights, sections, lanes, onLanes, onReplay, onClose }: Props) {
  const { all, failed, retry } = insights
  const ride = all?.find((r) => r.id === saved.id)
  const watch = route ? onReplay : null
  return (
    <div className="review" data-testid="review">
      <header>
        <div>
          <h2>{when(saved.startedAtMs)}{saved.mode === 'mock' && <em>模擬</em>}</h2>
          <p>{outcome(saved)}　{formatKm(saved.distanceM)} km　{formatTime(saved.timeS)}　平均 {saved.averageW === null ? '—' : Math.round(saved.averageW)} W</p>
        </div>
        {watch && <button type="button" className="primary" onClick={() => watch(0)}>リプレイ</button>}
        <button type="button" data-testid="review-close" onClick={onClose}>閉じる</button>
      </header>

      <section>
        <h3>走行中の変化</h3>
        <LanePicker saved={saved} lanes={lanes} onLanes={onLanes} />
        <RideChart saved={saved} route={route} lanes={lanes} elapsedS={null} onSeek={(s) => watch?.(s)} />
        {watch && <p className="note">グラフを押すと、その場面のリプレイを開きます。</p>}
      </section>

      {route && (
        <section>
          <h3>区間タイム<small>上りと下りの変わり目で区切り、同じコースのベストと比べる</small></h3>
          {sections.rides && <SectionTable sections={sectionsOf(route)} rides={sections.rides} rideId={saved.id} />}
          {!sections.rides && !sections.failed && <p>読み込んでいます…</p>}
          {!sections.rides && sections.failed && (
            <>
              <p className="error">区間タイムを読み込めませんでした。PC のプログラムが古いときは、起動し直してください。</p>
              <button type="button" onClick={sections.retry}>もう一度読み込む</button>
            </>
          )}
        </section>
      )}

      {failed && !all && (
        <section>
          <p className="error">指標を読み込めませんでした。PC のプログラムが古いときは、起動し直してください。</p>
          <button type="button" onClick={retry}>もう一度読み込む</button>
        </section>
      )}
      {!failed && !all && <p>読み込んでいます…</p>}
      {all && ride && (
        <>
          <section>
            <h3>パワーカーブ<small>その長さを続けて出せた、いちばん高い平均パワー</small></h3>
            <PowerCurve all={all} ride={ride} onWatch={watch} />
          </section>
          <section>
            <h3>心肺の目安<small>同じくらいの走りを、どれだけ楽にできたか</small></h3>
            <Fitness all={all} ride={ride} />
          </section>
        </>
      )}
    </div>
  )
}
