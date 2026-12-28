// 架空のコースに並べる建物。実在の建物とは関係ない。
const ROAD_GAP_M = 12
const STEP_M = 25

function random(seed) {
  let a = seed
  return () => (a = (a * 16807) % 2147483647) / 2147483647
}

/** corners は [東 m, 北 m, 高さ m]。道の両側に、道と重ならない建物を並べる。x, y は中心。crossings は交差する道の [始点, 終点]。 */
export function layoutBuildings(corners, crossings = []) {
  const next = random(20261228)
  const legs = corners.slice(1).map((b, i) => [corners[i], b])
  const clear = (b) =>
    [...legs, ...crossings].every(([p, q]) => {
      for (let t = 0; t <= 1; t += 0.01) {
        const dx = Math.max(0, Math.abs(p[0] + (q[0] - p[0]) * t - b.x) - b.w / 2)
        const dy = Math.max(0, Math.abs(p[1] + (q[1] - p[1]) * t - b.y) - b.d / 2)
        if (Math.hypot(dx, dy) < 9) return false
      }
      return true
    })
  const out = []
  for (const [p, q] of legs) {
    const length = Math.hypot(q[0] - p[0], q[1] - p[1])
    const [ux, uy] = [(q[0] - p[0]) / length, (q[1] - p[1]) / length]
    for (let s = STEP_M / 2; s < length; s += STEP_M) {
      for (const side of [-1, 1]) {
        const along = 17 + next() * 5
        const deep = 12 + next() * 6
        const away = side * (ROAD_GAP_M + deep / 2)
        const b = {
          x: p[0] + ux * s + uy * away,
          y: p[1] + uy * s - ux * away,
          w: Math.abs(ux) * along + Math.abs(uy) * deep,
          d: Math.abs(uy) * along + Math.abs(ux) * deep,
          ground: p[2] + ((q[2] - p[2]) * s) / length,
          height: 9 + next() ** 2 * 32,
        }
        const overlaps = out.some((o) => Math.abs(o.x - b.x) < (o.w + b.w) / 2 && Math.abs(o.y - b.y) < (o.d + b.d) / 2)
        if (clear(b) && !overlaps) out.push(b)
      }
    }
  }
  return out
}

const pad = (buffer, fill) => Buffer.concat([buffer, Buffer.alloc((8 - (buffer.length % 8)) % 8, fill)])

/** PLATEAU の建物と同じ b3dm 形式にする。座標は東・北・上 (m)。 */
export function buildingsB3dm(buildings) {
  const position = [], normal = [], batch = [], index = []
  buildings.forEach((b, id) => {
    const [x0, x1, y0, y1] = [b.x - b.w / 2, b.x + b.w / 2, b.y - b.d / 2, b.y + b.d / 2]
    const [z0, z1] = [b.ground - 30, b.ground + b.height] // 地形とのすき間が出ないよう、地中まで伸ばす
    const faces = [
      [[0, -1, 0], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
      [[1, 0, 0], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1]],
      [[0, 1, 0], [x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1]],
      [[-1, 0, 0], [x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1]],
      [[0, 0, 1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
    ]
    for (const [n, ...quad] of faces) {
      const first = batch.length
      for (const [x, y, z] of quad) {
        position.push(x, z, -y) // glTF は Y が上
        normal.push(n[0], n[2], -n[1])
        batch.push(id)
      }
      index.push(first, first + 1, first + 2, first, first + 2, first + 3)
    }
  })
  const views = [new Float32Array(position), new Float32Array(normal), new Float32Array(batch), new Uint16Array(index)]
  const bounds = (f) => [0, 1, 2].map((a) => position.filter((_, i) => i % 3 === a).reduce((m, v) => f(m, v)))
  let offset = 0
  const bufferViews = views.map((v, i) => {
    const view = { buffer: 0, byteOffset: offset, byteLength: v.byteLength, target: i === 3 ? 34963 : 34962 }
    offset += v.byteLength
    return view
  })
  const gltf = {
    asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, _BATCHID: 2 }, indices: 3 }] }],
    accessors: [
      { bufferView: 0, componentType: 5126, count: batch.length, type: 'VEC3', min: bounds(Math.min).map(Math.fround), max: bounds(Math.max).map(Math.fround) },
      { bufferView: 1, componentType: 5126, count: batch.length, type: 'VEC3' },
      { bufferView: 2, componentType: 5126, count: batch.length, type: 'SCALAR' },
      { bufferView: 3, componentType: 5123, count: index.length, type: 'SCALAR' },
    ],
    bufferViews, buffers: [{ byteLength: offset }],
  }
  const chunk = (type, body) => {
    const head = Buffer.alloc(8)
    head.writeUInt32LE(body.length, 0)
    head.write(type, 4, 'latin1')
    return Buffer.concat([head, body])
  }
  const chunks = Buffer.concat([
    chunk('JSON', pad(Buffer.from(JSON.stringify(gltf)), 0x20)),
    chunk('BIN\0', pad(Buffer.concat(views.map((v) => Buffer.from(v.buffer))), 0)),
  ])
  const glbHead = Buffer.alloc(12)
  glbHead.write('glTF', 0, 'latin1')
  glbHead.writeUInt32LE(2, 4)
  glbHead.writeUInt32LE(12 + chunks.length, 8)
  const glb = pad(Buffer.concat([glbHead, chunks]), 0)

  // 先頭 28 バイトを足した位置が 8 の倍数になるよう、空白で揃える
  const align = (json, before) => {
    const text = JSON.stringify(json)
    return Buffer.from(text + ' '.repeat((8 - ((before + Buffer.byteLength(text)) % 8)) % 8))
  }
  const feature = align({ BATCH_LENGTH: buildings.length }, 28)
  const table = align({ gml_id: buildings.map((_, i) => `sample-${i}`) }, 28 + feature.length)
  const head = Buffer.alloc(28)
  head.write('b3dm', 0, 'latin1')
  const sizes = [1, 28 + feature.length + table.length + glb.length, feature.length, 0, table.length, 0]
  sizes.forEach((v, i) => head.writeUInt32LE(v, 4 + i * 4))
  return Buffer.concat([head, feature, table, glb])
}

/** 経度・緯度 (度) の点を原点とする 3D Tiles の目録 */
export function buildingsTileset(lonDeg, latDeg, uri) {
  const [lon, lat] = [(lonDeg * Math.PI) / 180, (latDeg * Math.PI) / 180]
  const [sl, cl, sp, cp] = [Math.sin(lon), Math.cos(lon), Math.sin(lat), Math.cos(lat)]
  const e2 = 0.0066943799901413165
  const n = 6378137 / Math.sqrt(1 - e2 * sp * sp)
  const transform = [-sl, cl, 0, 0, -sp * cl, -sp * sl, cp, 0, cp * cl, cp * sl, sp, 0, n * cp * cl, n * cp * sl, n * (1 - e2) * sp, 1]
  const root = {
    transform, refine: 'REPLACE', geometricError: 0,
    boundingVolume: { box: [300, 300, 50, 450, 0, 0, 0, 450, 0, 0, 0, 100] },
    content: { uri },
  }
  return { asset: { version: '1.0' }, geometricError: 500, root }
}
