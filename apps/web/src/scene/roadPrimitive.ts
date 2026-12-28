import {
  BoundingSphere,
  Cartesian3,
  Cartographic,
  ClippingPolygon,
  ClippingPolygonCollection,
  ComponentDatatype,
  Geometry,
  GeometryAttribute,
  GeometryAttributes,
  GeometryInstance,
  GeometryPipeline,
  Material,
  MaterialAppearance,
  Primitive,
  PrimitiveType,
  sampleTerrainMostDetailed,
  type TerrainProvider,
} from 'cesium'
import type { LonLat, Route } from '../route/route'
import { MARKINGS_END_M, X_STRIDE, crossOutline, crossWalls, layoutCross, levelCross } from './crossRoad'
import { CARRIAGEWAY_HALF_M, ROAD_HALF_M, clipOutlines, roadBase, roadRows, roadWalls, type EdgeHeights, type RoadVertex } from './road'

// 路面の模様。st は (中心線からの距離, 始点からの距離)、単位は m。
// 細かい模様は遠くで平均の色へ寄せ、ちらつきを防ぐ。
const SOURCE = `
  float roadRandom(vec2 c) { return fract(sin(dot(mod(c, 997.0), vec2(12.9898, 78.233))) * 43758.5453); }
  float roadBand(float v, float from, float to, float blur) {
    return smoothstep(from - blur, from + blur, v) * (1.0 - smoothstep(to - blur, to + blur, v));
  }
  // 交差する道：車道の線、横断歩道、停止線（左側通行で、交差点へ向かう車の側）
  vec3 crossRoad(vec3 color, float x, float s, float half_, float bx, float bs) {
    float side = abs(x), far = clamp(bs * 0.2, 0.0, 1.0), line = 0.0;
    if (half_ > 2.4) {
      line = roadBand(side, half_ - 0.40, half_ - 0.28, bx) * step(3.4, s);
      float stripe = mix(roadBand(mod(x + half_, 0.9), 0.2, 0.65, bx), 0.5, clamp(bx * 2.0, 0.0, 1.0));
      line = max(line, stripe * roadBand(s, 0.6, 2.8, bs) * step(side, half_ - 0.3));
    }
    if (half_ > 2.9) {
      line = max(line, roadBand(side, -1.0, 0.07, bx) * step(CROSSING, s) * mix(roadBand(mod(s, 10.0), 0.0, 5.0, bs), 0.5, far));
      line = max(line, roadBand(s, CROSSING - 0.4, CROSSING, bs) * step(0.0, x) * step(side, half_ - 0.4));
    }
    return mix(color, vec3(0.88, 0.88, 0.85), line * 0.92);
  }
  czm_material czm_getMaterial(czm_materialInput materialInput) {
    czm_material material = czm_getDefaultMaterial(materialInput);
    float kind = floor(materialInput.st.s / STRIDE + 0.5);
    float x = materialInput.st.s - kind * STRIDE, s = materialInput.st.t, side = abs(x);
    float bx = max(fwidth(materialInput.st.s), 0.004), bs = max(fwidth(s), 0.004);
    float grain = roadRandom(floor(vec2(x + 20.0, s) * 25.0)) - 0.5;
    grain *= 1.0 - clamp(max(bx, bs) * 12.0, 0.0, 1.0);

    vec3 color = vec3(0.37, 0.38, 0.40) + grain * 0.07;
    if (kind > 0.5) {
      material.diffuse = crossRoad(color, x, s, kind * 0.5, bx, bs);
      return material;
    }
    float edge = roadBand(side, HALF - 0.50, HALF - 0.36, bx);
    float dash = roadBand(side, -1.0, 0.07, bx) * mix(roadBand(mod(s, 10.0), 0.0, 5.0, bs), 0.5, clamp(bs * 0.2, 0.0, 1.0));
    color = mix(color, vec3(0.88, 0.88, 0.85), max(edge, dash) * 0.92);

    if (side > HALF - 0.001) {
      vec2 tile = abs(fract(vec2(side - HALF, s) / 0.5) - 0.5);
      float joint = max(smoothstep(0.47 - bx * 2.0, 0.49, tile.x), smoothstep(0.47 - bs * 2.0, 0.49, tile.y));
      joint *= 1.0 - clamp(max(bx, bs) * 5.0, 0.0, 1.0);
      color = vec3(0.70, 0.67, 0.62) + grain * 0.04 - joint * 0.10;
      color = mix(vec3(0.80, 0.79, 0.76), color, smoothstep(HALF + 0.15 - bx, HALF + 0.15 + bx, side));
    }
    if (side > EDGE + 0.01) color = vec3(0.62, 0.62, 0.59);
    material.diffuse = color;
    return material;
  }`
  .replaceAll('HALF', CARRIAGEWAY_HALF_M.toFixed(2))
  .replaceAll('EDGE', ROAD_HALF_M.toFixed(2))
  .replaceAll('CROSSING', MARKINGS_END_M.toFixed(2))
  .replaceAll('STRIDE', X_STRIDE.toFixed(1))

function instance(rows: RoadVertex[][]): GeometryInstance {
  const width = rows[0]!.length
  const vertices = rows.flat()
  const positions = new Float64Array(vertices.length * 3)
  const st = new Float32Array(vertices.length * 2)
  vertices.forEach((v, i) => {
    Cartesian3.pack(Cartesian3.fromDegrees(v.lon, v.lat, v.h), positions as unknown as number[], i * 3)
    st.set([v.x, v.s], i * 2)
  })
  const indices: number[] = []
  for (let i = 1; i < rows.length; i++) {
    for (let j = 1; j < width; j++) {
      const [a, b, c, d] = [(i - 1) * width + j - 1, (i - 1) * width + j, i * width + j, i * width + j - 1]
      indices.push(a, b, c, a, c, d)
    }
  }
  const attributes = new GeometryAttributes()
  attributes.position = new GeometryAttribute({ componentDatatype: ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: positions })
  attributes.st = new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: st })
  return new GeometryInstance({
    geometry: GeometryPipeline.computeNormal(
      new Geometry({
        attributes,
        indices: new Uint32Array(indices),
        primitiveType: PrimitiveType.TRIANGLES,
        boundingSphere: BoundingSphere.fromVertices(positions as unknown as number[]),
      }),
    ),
  })
}

export interface Road {
  primitive: Primitive
  /** 路面の下と、路面より高い地形を取り除く */
  clipping: ClippingPolygonCollection
}

export async function createRoad(route: Route, terrain: TerrainProvider): Promise<Road> {
  const crossings = route.crossRoads.flatMap((road) => {
    const rows = layoutCross(route, road)
    return rows ? [{ road, rows }] : []
  })
  const roads = crossings.map((c) => c.road)
  const rows = roadRows(route, roads)
  const heights = async (rows: RoadVertex[][], edge: (row: RoadVertex[]) => LonLat): Promise<EdgeHeights> => {
    const points = rows.map((row) => Cartographic.fromDegrees(edge(row).lon, edge(row).lat, Number.NaN))
    await sampleTerrainMostDetailed(terrain, points)
    return points.map((p) => (Number.isFinite(p.height) ? p.height : undefined))
  }
  const [left, right] = await Promise.all([heights(rows, (r) => r[0]!), heights(rows, (r) => r.at(-1)!)])
  const crossed = await Promise.all(
    crossings.map(async (c) => {
      const [l, center, r] = await Promise.all([0, 1, 2].map((j) => heights(c.rows, (row) => row[j]!)))
      const level = levelCross(c.rows, c.road.level ? [] : center!)
      return { surface: level, walls: crossWalls(c.road, roads, level, { left: l!, right: r! }) }
    }),
  )
  return {
    primitive: new Primitive({
      geometryInstances: [rows, roadBase(route), ...roadWalls(rows, { left, right }, roads), ...crossed.flatMap((c) => [c.surface, ...c.walls])].map(instance),
      appearance: new MaterialAppearance({
        flat: true,
        translucent: false,
        closed: false,
        materialSupport: MaterialAppearance.MaterialSupport.TEXTURED,
        material: new Material({ translucent: false, fabric: { type: 'RideRoad', source: SOURCE } }),
      }),
      asynchronous: false,
      // 圧縮すると st が 0〜1 の値として丸められ、m 単位の模様が崩れる
      compressVertices: false,
    }),
    clipping: new ClippingPolygonCollection({
      polygons: [...clipOutlines(rows), ...crossed.map((c) => crossOutline(c.surface))].map(
        (outline) => new ClippingPolygon({ positions: outline.map((p) => Cartesian3.fromDegrees(p.lon, p.lat)) }),
      ),
    }),
  }
}
