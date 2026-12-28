import { useCallback, useEffect, useState } from 'react'
import { listInsights } from '../history/api'
import type { Insight } from '../history/insights'

export interface InsightsState {
  /** 読み込み前は null */
  all: Insight[] | null
  failed: boolean
  retry(): void
}

/** 全走行の指標。wanted の間だけ、stamp が変わるたびに読み直す */
export function useInsights(wanted: boolean, stamp: string): InsightsState {
  const [all, setAll] = useState<Insight[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!wanted) return
    let stale = false
    listInsights().then(
      (list) => {
        if (stale) return
        setAll(list)
        setFailed(false)
      },
      () => !stale && setFailed(true),
    )
    return () => { stale = true }
  }, [wanted, stamp, attempt])
  const retry = useCallback(() => {
    setFailed(false)
    setAttempt((n) => n + 1)
  }, [])
  return { all, failed, retry }
}
