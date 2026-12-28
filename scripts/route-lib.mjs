// ルート生成スクリプト共通の計算
const RAD = Math.PI / 180
const EARTH_M = 6371008.8

export function distanceM(a, b) {
  const x = (b[0] - a[0]) * RAD * Math.cos(((a[1] + b[1]) / 2) * RAD)
  return EARTH_M * Math.hypot(x, (b[1] - a[1]) * RAD)
}

/** 5m 以下の間隔に補間する。元の頂点は残す。tags は区間ごとの付加情報。 */
export function resample(points, stepM = 5) {
  const out = [points[0]]
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]
    const b = points[i]
    const n = Math.ceil(distanceM(a, b) / stepM)
    for (let k = 1; k <= n; k++) out.push(a.map((v, j) => v + ((b[j] - v) * k) / n))
  }
  return out
}

/** hit が真の地点を、前後に marginM を足してつなげた区間 [始まり, 終わり] にまとめる */
export function rangesWhere(s, hit, marginM) {
  const out = []
  s.forEach((at, i) => {
    if (!hit[i]) return
    const [from, to] = [Math.max(s[0], at - marginM), Math.min(s.at(-1), at + marginM)]
    if (out.length && from <= out.at(-1)[1]) out.at(-1)[1] = to
    else out.push([from, to])
  })
  return out
}

const SPIKE_WINDOW_M = 140
const SPIKE_M = 1
const SMOOTH_WINDOW_M = 30

/**
 * 地形の高さを路面の高さに整える。
 * 橋は両端から補間する。周囲の中央値から 1m 以上外れる短いこぶや穴は、前後の地点から
 * 補間し直す。最後に移動平均でなだらかにする。
 */
export function smoothHeights(s, heights, bridges) {
  const h = [...heights]
  for (const [from, to] of bridges) {
    const a = Math.max(0, s.findLastIndex((x) => x <= from + 0.01))
    const b = s.findIndex((x) => x >= to - 0.01)
    for (let i = a + 1; i < b; i++) h[i] = h[a] + ((h[b] - h[a]) * (s[i] - s[a])) / (s[b] - s[a])
  }
  // 端でも左右対称の窓にして、始点・終点の高さがずれないようにする
  const windowed = (values, widthM, pick) =>
    values.map((_, i) => {
      const half = Math.min(widthM / 2, s[i] - s[0], s.at(-1) - s[i]) + 0.01
      return pick(values.filter((_, k) => Math.abs(s[k] - s[i]) <= half))
    })
  const median = (xs) => {
    const v = [...xs].sort((x, y) => x - y)
    const m = v.length >> 1
    return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2
  }
  const mean = (xs) => xs.reduce((x, y) => x + y, 0) / xs.length
  const typical = windowed(h, SPIKE_WINDOW_M, median)
  const ok = h.map((x, i) => Math.abs(x - typical[i]) <= SPIKE_M)
  const repaired = h.map((x, i) => {
    if (ok[i]) return x
    const a = ok.lastIndexOf(true, i)
    const b = ok.indexOf(true, i)
    return h[a] + ((h[b] - h[a]) * (s[i] - s[a])) / (s[b] - s[a])
  })
  return windowed(repaired, SMOOTH_WINDOW_M, mean)
}
