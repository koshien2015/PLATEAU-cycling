// 空中回廊（架空の周回コース）の形を決める計算。場所は外から渡す。
const RAD = Math.PI / 180
const EARTH_M = 6371008.8

/** 閉じた曲線を等間隔の点にする。shape は角度 (0〜1) → [東, 北]。長さは lengthM に合わせる */
export function loopPoints(shape, lengthM, stepM = 5) {
  const N = 4000
  const raw = Array.from({ length: N + 1 }, (_, i) => shape((i % N) / N))
  const s = [0]
  for (let i = 1; i <= N; i++) s.push(s[i - 1] + Math.hypot(raw[i][0] - raw[i - 1][0], raw[i][1] - raw[i - 1][1]))
  const scale = lengthM / s[N]
  const count = Math.round(lengthM / stepM)
  let k = 1
  return Array.from({ length: count + 1 }, (_, i) => {
    const at = (s[N] * (i % count)) / count
    if (i === count) k = 1
    while (s[k] < at) k++
    const t = (at - s[k - 1]) / (s[k] - s[k - 1])
    return [0, 1].map((j) => (raw[k - 1][j] + (raw[k][j] - raw[k - 1][j]) * t) * scale)
  })
}

/** 大小のうねりを重ねた輪。直線に近い区間と曲がりくねった区間ができる */
export const wavyLoop = (rotationDeg) => (t) => {
  const a = t * 2 * Math.PI
  const r = 1 + 0.16 * Math.cos(2 * a + 0.6) + 0.1 * Math.sin(3 * a) + 0.045 * Math.cos(5 * a + 1.1)
  const b = -a + rotationDeg * RAD // 時計回り
  return [r * Math.cos(b), r * Math.sin(b)]
}

export const toLonLat = ([lon, lat], [east, north]) => [
  lon + east / (RAD * Math.cos(lat * RAD) * EARTH_M),
  lat + north / (RAD * EARTH_M),
]

/** 起伏の設計 [1 周の割合, 基準からの高さ] の、設定で決めないときの形。長い上り、短い急坂、ゴール前の小さなこぶ */
const PROFILE = [[0, 0], [0.1, 1], [0.29, 30], [0.35, 29], [0.41, 18], [0.46, 27], [0.6, 3], [0.74, 0], [0.8, 10], [0.87, 0], [1, 0]]
export function designedHeight(t, profile = PROFILE) {
  const i = profile.findIndex(([at]) => at >= t)
  if (i <= 0) return profile[0][1]
  const [[a, x], [b, y]] = [profile[i - 1], profile[i]]
  const k = (t - a) / (b - a)
  return x + (y - x) * k * k * (3 - 2 * k)
}

/** 手で書く起伏の設計を確かめる。周回なので、始まりと終わりは同じ高さにする */
export function checkProfile(profile) {
  const ok = Array.isArray(profile) && profile.length >= 2 &&
    profile.every((p, i) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite) && (i === 0 || p[0] > profile[i - 1][0])) &&
    profile[0][0] === 0 && profile.at(-1)[0] === 1 && profile[0][1] === profile.at(-1)[1]
  if (!ok) throw new Error('profile は [1 周の割合, 高さ m] を 0 から 1 まで順に並べ、最初と最後の高さをそろえてください')
}

/**
 * 設計した高さを、建物の上（obstacles + 余裕）を必ず越えるように持ち上げる。
 * 勾配の上限を守るため、手前から上り始める。周回なので端はつながっている。
 */
export function deckHeights(obstacles, baseM, { stepM = 5, clearM = 5, maxGrade = 0.055, smoothM = 60, profile = PROFILE } = {}) {
  const n = obstacles.length
  const gap = (i, j) => Math.min(Math.abs(i - j), n - Math.abs(i - j)) * stepM
  const window = Math.round(smoothM / 2 / stepM)
  // なだらかにすると頂上が下がるので、先に前後へ広げておく
  const need = obstacles.map((_, i) => {
    let top = -Infinity
    for (let d = -window; d <= window; d++) top = Math.max(top, obstacles[(i + d + n) % n])
    return top + clearM
  })
  const raised = need.map((_, i) => {
    let h = baseM + designedHeight(i / n, profile)
    for (let j = 0; j < n; j++) h = Math.max(h, need[j] - maxGrade * gap(i, j))
    return h
  })
  return raised.map((_, i) => {
    let sum = 0
    for (let d = -window; d <= window; d++) sum += raised[(i + d + n) % n]
    return sum / (2 * window + 1)
  })
}
