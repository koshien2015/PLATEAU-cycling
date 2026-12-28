export function formatTime(seconds: number): string {
  const s = Math.floor(seconds)
  const mmss = [Math.floor(s / 60) % 60, s % 60]
  const h = Math.floor(s / 3600)
  const pad = (n: number) => String(n).padStart(2, '0')
  return h ? `${h}:${pad(mmss[0]!)}:${pad(mmss[1]!)}` : `${mmss[0]}:${pad(mmss[1]!)}`
}

export const formatKm = (m: number) => (Math.floor(m / 10) / 100).toFixed(2)
