import {
  Appearance,
  BlendingState,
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
import { headingAt, positionAt, type Route } from '../route/route'
import { moveM } from './road'
import { windStreaks } from './rush'

// 筋は、進む向きの線分をカメラに向けて太らせた帯。速いほど長く、濃くなる
const VERTEX = `
  in vec3 position3DHigh;
  in vec3 position3DLow;
  in vec3 along;
  in vec2 corner;
  in float batchId;
  uniform float u_rush;
  out float v_alpha;
  out float v_side;
  void main() {
    vec4 p = czm_computePosition();
    p.xyz += along * corner.x * (0.4 + 2.2 * u_rush);
    float away = length(p.xyz);
    p.xyz += normalize(cross(along, p.xyz)) * corner.y * max(0.01, away * 0.0014);
    v_alpha = u_rush * 0.8 * smoothstep(1.0, 4.0, away) * (1.0 - smoothstep(25.0, 55.0, away));
    v_side = corner.y;
    gl_Position = czm_modelViewProjectionRelativeToEye * p;
  }`
const FRAGMENT = `
  in float v_alpha;
  in float v_side;
  void main() {
    if (v_alpha < 0.01) discard;
    out_FragColor = vec4(1.0, 1.0, 1.0, v_alpha * (1.0 - v_side * v_side));
  }`
const CORNERS = [[0, -1], [1, -1], [1, 1], [0, 1]] as const

/** 風の筋をまとめて 1 回の描画命令で描く */
export function createWind(route: Route): { primitive: Primitive; setRush(rush: number): void } {
  const positions: number[] = []
  const alongs: number[] = []
  const corners: number[] = []
  const indices: number[] = []
  for (const { s, x, up } of windStreaks(route)) {
    const place = (at: number) => {
      const p = positionAt(route, at)
      const heading = headingAt(route, s)
      const side = moveM(p, Math.cos(heading) * x, -Math.sin(heading) * x)
      return Cartesian3.fromDegrees(side.lon, side.lat, p.h + up)
    }
    const from = place(s)
    const along = Cartesian3.normalize(Cartesian3.subtract(place(s + 2), from, new Cartesian3()), new Cartesian3())
    const k = positions.length / 3
    for (const corner of CORNERS) {
      positions.push(from.x, from.y, from.z)
      alongs.push(along.x, along.y, along.z)
      corners.push(...corner)
    }
    indices.push(k, k + 1, k + 2, k, k + 2, k + 3)
  }
  const attributes = new GeometryAttributes() as GeometryAttributes & { along?: GeometryAttribute; corner?: GeometryAttribute }
  attributes.position = new GeometryAttribute({ componentDatatype: ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: new Float64Array(positions) })
  attributes.along = new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 3, values: new Float32Array(alongs) })
  attributes.corner = new GeometryAttribute({ componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 2, values: new Float32Array(corners) })
  const uniforms = { u_rush: 0 }
  const appearance = new Appearance({
    translucent: true,
    closed: false,
    renderState: { depthTest: { enabled: true }, depthMask: false, blending: BlendingState.ALPHA_BLEND },
    vertexShaderSource: VERTEX,
    fragmentShaderSource: FRAGMENT,
  })
  // Appearance の型にはないが、Primitive は描画のたびにここから値を読む
  Object.assign(appearance, { uniforms })
  const primitive = new Primitive({
    geometryInstances: new GeometryInstance({
      geometry: new Geometry({
        attributes,
        indices: new Uint32Array(indices),
        primitiveType: PrimitiveType.TRIANGLES,
        boundingSphere: BoundingSphere.fromVertices(positions),
      }),
    }),
    appearance,
    asynchronous: false,
    compressVertices: false,
    allowPicking: false,
  })
  primitive.show = false
  return {
    primitive,
    setRush(rush) {
      uniforms.u_rush = rush
      primitive.show = rush > 0.02
    },
  }
}
