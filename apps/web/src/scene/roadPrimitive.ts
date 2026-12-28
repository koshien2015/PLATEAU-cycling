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
import { CARRIAGEWAY_HALF_M, ROAD_HALF_M, clipOutlines, roadBase, roadRows, roadWalls, type RoadVertex } from './road'

// 路面の模様。st は (中心線からの距離, 始点からの距離)、単位は m。
// 細かい模様は遠くで平均の色へ寄せ、ちらつきを防ぐ。
const SOURCE = `
  float roadRandom(vec2 c) { return fract(sin(dot(mod(c, 997.0), vec2(12.9898, 78.233))) * 43758.5453); }
  float roadBand(float v, float from, float to, float blur) {
    return smoothstep(from - blur, from + blur, v) * (1.0 - smoothstep(to - blur, to + blur, v));
  }
  czm_material czm_getMaterial(czm_materialInput materialInput) {
    czm_material material = czm_getDefaultMaterial(materialInput);
    float x = materialInput.st.s, s = materialInput.st.t, side = abs(x);
    float bx = max(fwidth(x), 0.004), bs = max(fwidth(s), 0.004);
    float grain = roadRandom(floor(vec2(x + 20.0, s) * 25.0)) - 0.5;
    grain *= 1.0 - clamp(max(bx, bs) * 12.0, 0.0, 1.0);

    vec3 color = vec3(0.37, 0.38, 0.40) + grain * 0.07;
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
  const rows = roadRows(route)
  const heights = async (edge: (row: RoadVertex[]) => LonLat) => {
    const points = rows.map((row) => Cartographic.fromDegrees(edge(row).lon, edge(row).lat, Number.NaN))
    await sampleTerrainMostDetailed(terrain, points)
    return points.map((p) => (Number.isFinite(p.height) ? p.height : undefined))
  }
  const [left, right] = await Promise.all([heights((r) => r[0]!), heights((r) => r.at(-1)!)])
  return {
    primitive: new Primitive({
      geometryInstances: [rows, roadBase(route), ...roadWalls(rows, { left, right })].map(instance),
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
      polygons: clipOutlines(rows).map(
        (outline) => new ClippingPolygon({ positions: outline.map((p) => Cartesian3.fromDegrees(p.lon, p.lat)) }),
      ),
    }),
  }
}
