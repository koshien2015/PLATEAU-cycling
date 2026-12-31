import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listSections, type SectionQuery } from '../history/api'
import { RECORD_BY_S, bestsOf, type SectionRide } from '../history/sections'
import { startSections, stepSections, type SectionClock } from '../ride/sectionClock'
import type { RideState } from '../ride/ride'
import type { Route } from '../route/route'
import { sectionsOf, type Section } from '../route/sections'

export interface SectionRides {
  /** 読み込み前は null */
  rides: SectionRide[] | null
  failed: boolean
  retry(): void
}

/** 同じ道と計算式の、全走行の区間タイム。stamp が変わるたびに読み直す */
export function useSectionRides(
  { route, mode, speedModel }: { route: Route | undefined; mode: SectionQuery['mode'] | undefined; speedModel: number }, stamp: string,
): SectionRides {
  const [loaded, setLoaded] = useState<{ key: string; rides: SectionRide[] } | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const key = route && mode ? `${route.id} ${route.version} ${mode} ${speedModel}` : null
  useEffect(() => {
    if (!key || !route || !mode) return
    let stale = false
    listSections({ routeId: route.id, routeVersion: route.version, mode, speedModel, cuts: sectionsOf(route).map((s) => s.to) }).then(
      (rides) => {
        if (stale) return
        setLoaded({ key, rides })
        setFailed(false)
      },
      () => !stale && setFailed(true),
    )
    return () => { stale = true }
  }, [key, stamp, attempt]) // eslint-disable-line react-hooks/exhaustive-deps
  const retry = useCallback(() => {
    setFailed(false)
    setAttempt((n) => n + 1)
  }, [])
  return { rides: loaded?.key === key ? loaded.rides : null, failed, retry }
}

export interface SectionResult {
  timeS: number | null
  /** それまでのベストとの差。速ければ負。比べる相手がなければ null */
  diffS: number | null
  /** 走り終えた時刻 */
  atS: number
}

export interface LiveSections {
  sections: Section[]
  clock: SectionClock
  /** それまでのベスト。この走行の前の周も含める */
  bests: (number | null)[]
  /** 区間ごとの、いちばん新しい結果 */
  results: (SectionResult | undefined)[]
}

/** 走行中の区間タイム。step は、区間のベストを更新したときだけ、その区間と縮めた秒数を返す */
export function useLiveSections(route: Route | undefined, laps: number, rides: SectionRide[] | null) {
  const sections = useMemo(() => (route ? sectionsOf(route) : []), [route])
  const before = useMemo(() => bestsOf(rides ?? [], sections.length).map((b) => b?.timeS ?? null), [rides, sections])
  const state = useRef({ clock: startSections(), mine: [] as number[], results: [] as LiveSections['results'] })
  const [live, setLive] = useState(state.current)

  const step = (ride: RideState, lost: boolean): { section: Section; byS: number } | null => {
    if (!sections.length) return null
    // 走り直したら最初から
    if (ride.phase === 'idle' || ride.rideTimeS < state.current.clock.last.timeS) state.current = { clock: startSections(), mine: [], results: [] }
    if (ride.phase === 'riding' || ride.phase === 'finished') {
      const { clock, passed } = stepSections(state.current.clock, sections.map((s) => s.to), laps, { timeS: ride.rideTimeS, distanceM: ride.distanceM, lost })
      const mine = [...state.current.mine]
      const results = [...state.current.results]
      let record: { section: Section; byS: number } | null = null
      for (const { index, timeS } of passed) {
        const best = Math.min(before[index] ?? Infinity, mine[index] ?? Infinity)
        const diffS = timeS === null || best === Infinity ? null : timeS - best
        results[index] = { timeS, diffS, atS: ride.rideTimeS }
        if (timeS !== null) mine[index] = Math.min(timeS, mine[index] ?? Infinity)
        if (diffS !== null && diffS <= -RECORD_BY_S) record = { section: sections[index]!, byS: -diffS }
      }
      state.current = { clock, mine, results }
      setLive(state.current)
      return record
    }
    setLive(state.current)
    return null
  }

  const bests = before.map((b, i) => {
    const best = Math.min(b ?? Infinity, live.mine[i] ?? Infinity)
    return best === Infinity ? null : best
  })
  return { live: { sections, clock: live.clock, bests, results: live.results } satisfies LiveSections, step }
}
