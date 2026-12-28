import { useEffect } from 'react'

export const wakeLockSupported = () => 'wakeLock' in navigator

/** 走行中だけ画面のスリープを防ぐ。HTTPS でない接続などで使えないときは何もしない。 */
export function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !wakeLockSupported()) return
    let released = false
    let lock: WakeLockSentinel | null = null
    navigator.wakeLock.request('screen').then(
      (l) => {
        if (released) void l.release()
        else lock = l
      },
      () => {}, // 省電力モードなどで拒否されても走行は続ける
    )
    return () => {
      released = true
      void lock?.release()
    }
  }, [active])
}
