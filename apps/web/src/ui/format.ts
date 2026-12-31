export function formatTime(seconds: number): string {
  const s = Math.floor(seconds)
  const mmss = [Math.floor(s / 60) % 60, s % 60]
  const h = Math.floor(s / 3600)
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(mmss[0]!)}:${pad(mmss[1]!)}` : `${mmss[0]}:${pad(mmss[1]!)}`
}

/** 5 秒、1 分、20 分のような、切りのよい長さ */
export const formatLength = (s: number) => (s < 60 ? `${s}秒` : `${Math.round(s / 60)}分`)

export const formatKm = (m: number) => (Math.floor(m / 10) / 100).toFixed(2)

/** タイム差の大きさ。どちらが前かは、並び順で示す */
export function formatGap(seconds: number): string {
  const s = Math.abs(seconds)
  return s < 59.95 ? s.toFixed(1) : formatTime(Math.round(s))
}

const tenths = (s: number) => Math.round(s * 10) / 10

/** 区間タイム。0.1 秒まで出す */
export function formatLap(seconds: number): string {
  const s = tenths(seconds)
  const m = Math.floor(s / 60)
  return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`
}

/** 速ければ −、遅ければ + */
export function formatDiff(seconds: number): string {
  const s = tenths(Math.abs(seconds))
  return s === 0 ? '±0.0' : `${seconds < 0 ? '−' : '+'}${s < 60 ? s.toFixed(1) : formatLap(s)}`
}
