import { useEffect, useMemo, useRef, useState } from 'react'
import { getRide, listRides, type SavedRide, type SavedRideDetail } from '../history/api'
import { candidatesFor, lineupOf, olderFor, trackOf, type Candidate, type GhostEntry } from '../history/ghosts'
import { rerun } from '../history/rerun'
import type { Ghost, Track } from '../ride/ghost'
import { SPEED_MODEL_VERSION } from '../ride/ride'
import { gradeAt, type Route } from '../route/route'

const NONE: Ghost[] = []

export interface GhostState {
  /** 今の条件で選べる走行。速い順。読み込み前は null。推定が入るのは、過去の自分と走るときだけ */
  candidates: Candidate[] | null
  line: GhostEntry[]
  /** 走りの記録まで読み込めた顔ぶれ。過去の自分と走らないときは空 */
  ghosts: Ghost[]
  state: 'loading' | 'ready' | 'failed'
  retry(): void
}

interface Options {
  route: Route | undefined
  laps: number
  mode: SavedRide['mode'] | undefined
  picked: string[] | null
  /** 古い計算式の走行を、今の計算式で走り直すときの体重 */
  riderKg: number
  /** 過去の自分と走るときだけ、走りの記録まで読み込む */
  wanted: boolean
  /** 変わるたびに一覧を読み直す */
  stamp: string
}

/** 走る前に全員の記録を読み込み、走行中は通信に頼らない */
export function useGhosts({ route, laps, mode, picked, riderKg, wanted, stamp }: Options): GhostState {
  const [rides, setRides] = useState<SavedRide[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ key: string; ghosts: Ghost[] }>({ key: '', ghosts: NONE })
  const tracks = useRef(new Map<string, Track>())
  const [olderRides, setOlderRides] = useState<ReadonlyMap<string, SavedRideDetail>>(new Map())

  useEffect(() => {
    if (!mode) return
    let stale = false
    listRides().then(
      (list) => {
        if (stale) return
        setRides(list)
        setFailed(false)
      },
      () => !stale && setFailed(true),
    )
    return () => { stale = true }
  }, [mode, stamp, attempt])

  const { real, older } = useMemo(() => {
    if (!rides || !mode || !route) return { real: null, older: [] }
    const now = { routeId: route.id, routeVersion: route.version, laps, mode, speedModel: SPEED_MODEL_VERSION }
    return { real: candidatesFor(rides, now), older: olderFor(rides, now) }
  }, [rides, mode, route, laps])

  useEffect(() => {
    const missing = older.filter((r) => !olderRides.has(r.id))
    if (!wanted || !missing.length) return
    let stale = false
    Promise.all(missing.map((r) => getRide(r.id))).then(
      (list) => !stale && setOlderRides((had) => new Map([...had, ...list.map((r) => [r.id, r] as const)])),
      () => !stale && setFailed(true),
    )
    return () => { stale = true }
  }, [wanted, older, olderRides, attempt])

  const candidates = useMemo((): Candidate[] | null => {
    if (!real || !route || !wanted) return real
    if (older.some((r) => !olderRides.has(r.id))) return null
    const again = older.flatMap((r) => {
      const result = rerun(olderRides.get(r.id)!, (s) => gradeAt(route, s), riderKg)
      return result ? [{ ...r, timeS: result.timeS, averageW: result.averageW, rerun: result.track }] : []
    })
    return [...real, ...again].sort((a, b) => a.timeS - b.timeS)
  }, [real, older, olderRides, wanted, route, riderKg])
  const line = useMemo(() => lineupOf(candidates ?? [], picked), [candidates, picked])
  const key = line.map((g) => `${g.ride.id} ${g.name} ${g.ride.timeS}`).join('\n')

  useEffect(() => {
    if (!wanted || loaded.key === key) return
    let stale = false
    const load = async ({ id, name, color, ride }: GhostEntry): Promise<Ghost> => {
      const track = ride.rerun ?? tracks.current.get(ride.id) ?? trackOf(await getRide(ride.id))
      if (!ride.rerun) tracks.current.set(ride.id, track)
      return { id, name, color, timeS: ride.timeS, averageW: ride.averageW ?? 0, track }
    }
    Promise.all(line.map(load)).then(
      (ghosts) => !stale && setLoaded({ key, ghosts: ghosts.length ? ghosts : NONE }),
      () => !stale && setFailed(true),
    )
    return () => { stale = true }
  }, [wanted, key, attempt]) // eslint-disable-line react-hooks/exhaustive-deps

  const ready = candidates !== null && loaded.key === key
  return {
    candidates, line,
    ghosts: ready && wanted ? loaded.ghosts : NONE,
    state: ready ? 'ready' : failed ? 'failed' : 'loading',
    retry: () => {
      setFailed(false)
      setAttempt((n) => n + 1)
    },
  }
}
