import {
  Appearance,
  BoundingSphere,
  Cartesian3,
  ComponentDatatype,
  Geometry,
  GeometryAttribute,
  GeometryAttributes,
  GeometryInstance,
  Primitive,
  PrimitiveType,
} from 'cesium'
import type { Route } from '../route/route'
import { DECK_HALF_M, skywayMesh } from './skyway'

const VERTEX = `
  in vec3 position3DHigh;
  in vec3 position3DLow;
  in vec4 color;
  in vec3 deck;
  in float batchId;
  out vec3 v_color;
  out vec3 v_deck;
  void main() {
    v_color = color.rgb;
    v_deck = deck;
    gl_Position = czm_modelViewProjectionRelativeToEye * czm_computePosition();
  }`
// deck は (中心線からの距離, 始点からの距離, 路面なら 1)。細かい線は遠くで平均の色へ寄せる
const FRAGMENT = `
  in vec3 v_color;
  in vec3 v_deck;
  float band(float v, float from, float to, float blur) {
    return smoothstep(from - blur, from + blur, v) * (1.0 - smoothstep(to - blur, to + blur, v));
  }
  void main() {
    vec3 color = v_color;
    float x = v_deck.x, s = v_deck.y, bx = max(fwidth(x), 0.004), bs = max(fwidth(s), 0.004);
    if (v_deck.z > 0.5) {
      float far = clamp(bs * 1.2, 0.0, 1.0);
      float plank = fract(sin(floor(s / 0.6) * 12.9898) * 43758.5453);
      color *= mix(0.93 + 0.11 * plank, 0.985, far);
      color *= 1.0 - 0.18 * band(fract(s / 0.6), 0.0, 0.05, bs / 0.6) * (1.0 - far);
      // 目の前を流れる床で速さが分かるよう、2.5m おきに濃い継ぎ目を入れる
      color *= 1.0 - 0.3 * band(mod(s, 2.5), 0.0, 0.14, bs) * (1.0 - clamp(bs * 1.5, 0.0, 1.0));
      float line = band(abs(x), HALF - 0.45, HALF - 0.3, bx);
      line = max(line, band(abs(x), -1.0, 0.06, bx) * mix(band(mod(s, 4.0), 0.0, 1.6, bs), 0.4, clamp(bs * 0.5, 0.0, 1.0)));
      color = mix(color, vec3(0.97, 0.96, 0.92), line * 0.9);
      // スタートとゴールの市松模様
      float check = mod(floor(x + 20.0) + floor(s), 2.0);
      color = mix(color, vec3(check * 0.85 + 0.08), step(s, 3.0));
    }
    out_FragColor = vec4(color, 1.0);
  }`.replaceAll('HALF', DECK_HALF_M.toFixed(1))

/** 回廊全体を 1 回の描画命令で描く */
export function createSkyway(route: Route): Primitive {
  const { vertices, indices } = skywayMesh(route)
  const positions = new Float64Array(vertices.length * 3)
  const colors = new Uint8Array(vertices.length * 4)
  const deck = new Float32Array(vertices.length * 3)
  vertices.forEach((v, i) => {
    Cartesian3.pack(Cartesian3.fromDegrees(v.lon, v.lat, v.h), positions as unknown as number[], i * 3)
    colors.set([...v.color.map((c) => Math.round(c * 255)), 255], i * 4)
    deck.set([v.x, v.s, v.deck ? 1 : 0], i * 3)
  })
  const attribute = (componentDatatype: ComponentDatatype, componentsPerAttribute: number, values: Float64Array | Float32Array | Uint8Array, normalize = false) =>
    new GeometryAttribute({ componentDatatype, componentsPerAttribute, values, normalize })
  const attributes = new GeometryAttributes() as GeometryAttributes & { deck?: GeometryAttribute }
  attributes.position = attribute(ComponentDatatype.DOUBLE, 3, positions)
  attributes.color = attribute(ComponentDatatype.UNSIGNED_BYTE, 4, colors, true)
  attributes.deck = attribute(ComponentDatatype.FLOAT, 3, deck)
  return new Primitive({
    geometryInstances: new GeometryInstance({
      geometry: new Geometry({
        attributes,
        indices: new Uint32Array(indices),
        primitiveType: PrimitiveType.TRIANGLES,
        boundingSphere: BoundingSphere.fromVertices(positions as unknown as number[]),
      }),
    }),
    appearance: new Appearance({
      translucent: false,
      closed: false,
      renderState: { depthTest: { enabled: true } },
      vertexShaderSource: VERTEX,
      fragmentShaderSource: FRAGMENT,
    }),
    asynchronous: false,
    compressVertices: false,
  })
}
