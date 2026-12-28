import { useEffect, useMemo, useRef, useState } from 'react'
import { getRide, listRides, type SavedRide } from '../history/api'
import { candidatesFor, lineupOf, trackOf, type GhostEntry } from '../history/ghosts'
import type { Ghost, Track } from '../ride/ghost'
import { SPEED_MODEL_VERSION } from '../ride/ride'
import type { Route } from '../route/route'

const NONE: Ghost[] = []

export interface GhostState {
  /** 今の条件で選べる走行。速い順。読み込み前は null */
  candidates: SavedRide[] | null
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
  /** 過去の自分と走るときだけ、走りの記録まで読み込む */
  wanted: boolean
  /** 変わるたびに一覧を読み直す */
  stamp: string
}

/** 走る前に全員の記録を読み込み、走行中は通信に頼らない */
export function useGhosts({ route, laps, mode, picked, wanted, stamp }: Options): GhostState {
  const [rides, setRides] = useState<SavedRide[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [loaded, setLoaded] = useState<{ key: string; ghosts: Ghost[] }>({ key: '', ghosts: NONE })
  const tracks = useRef(new Map<string, Track>())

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

  const candidates = useMemo(
    () => rides && mode && route
      ? candidatesFor(rides, { routeId: route.id, routeVersion: route.version, laps, mode, speedModel: SPEED_MODEL_VERSION })
      : null,
    [rides, mode, route, laps],
  )
  const line = useMemo(() => lineupOf(candidates ?? [], picked), [candidates, picked])
  const key = line.map((g) => `${g.ride.id} ${g.name}`).join('\n')

  useEffect(() => {
    if (!wanted || loaded.key === key) return
    let stale = false
    const load = async ({ id, name, color, ride }: GhostEntry): Promise<Ghost> => {
      const track = tracks.current.get(ride.id) ?? trackOf(await getRide(ride.id))
      tracks.current.set(ride.id, track)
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
