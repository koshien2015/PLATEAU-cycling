import {
  Appearance,
  BoundingSphere,
  Cartesian3,
  ComponentDatatype,
  Geometry,
  GeometryAttribute,
  GeometryAttributes,
  GeometryInstance,
  Matrix4,
  Primitive,
  PrimitiveType,
  Transforms,
} from 'cesium'
import type { Route } from '../route/route'
import { lampMesh, placeScenery, treeMesh } from './scenery'

// 光の当たり方は色に焼き込み、描くときの計算を減らす。太陽は南東の高い位置（東, 北, 上）
const SUN = Cartesian3.normalize(new Cartesian3(0.45, -0.35, 0.82), new Cartesian3())
const VERTEX = `
  in vec3 position3DHigh;
  in vec3 position3DLow;
  in vec4 color;
  in float batchId;
  out vec3 v_color;
  void main() {
    v_color = color.rgb;
    gl_Position = czm_modelViewProjectionRelativeToEye * czm_computePosition();
  }`
const FRAGMENT = `
  in vec3 v_color;
  void main() { out_FragColor = vec4(v_color, 1.0); }`

/** 全部を 1 つの形にまとめ、1 回の描画命令で描く */
export function createScenery(route: Route): Primitive | null {
  const items = placeScenery(route).map((item) => ({ item, mesh: item.kind === 'tree' ? treeMesh(item.seed) : lampMesh() }))
  const count = items.reduce((n, { mesh }) => n + mesh.positions.length, 0)
  if (!count) return null
  const positions = new Float64Array(count * 3)
  const colors = new Uint8Array(count * 4)
  let at = 0
  for (const { item, mesh } of items) {
    const frame = Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(item.lon, item.lat, item.h))
    const [e, n] = item.toRoad
    const local = mesh.positions.map(([x, y, z]) => new Cartesian3(x * e - y * n, x * n + y * e, z))
    for (let i = 0; i < local.length; i += 3) {
      const [a, b, c] = [local[i]!, local[i + 1]!, local[i + 2]!]
      const normal = Cartesian3.cross(Cartesian3.subtract(b, a, new Cartesian3()), Cartesian3.subtract(c, a, new Cartesian3()), new Cartesian3())
      Cartesian3.normalize(normal, normal)
      const light = 0.68 + 0.14 * normal.z + 0.32 * Math.max(0, Cartesian3.dot(normal, SUN))
      for (let j = 0; j < 3; j++, at++) {
        Cartesian3.pack(Matrix4.multiplyByPoint(frame, local[i + j]!, new Cartesian3()), positions as unknown as number[], at * 3)
        colors.set([...mesh.colors[i + j]!.map((v) => Math.min(255, Math.round(v * light * 255))), 255], at * 4)
      }
    }
  }
  const attributes = new GeometryAttributes()
  attributes.position = new GeometryAttribute({ componentDatatype: ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: positions })
  attributes.color = new GeometryAttribute({ componentDatatype: ComponentDatatype.UNSIGNED_BYTE, componentsPerAttribute: 4, normalize: true, values: colors })
  return new Primitive({
    geometryInstances: new GeometryInstance({
      geometry: new Geometry({
        attributes,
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
