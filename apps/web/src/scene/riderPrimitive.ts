import {
  Appearance,
  BlendingState,
  BoundingSphere,
  Cartesian2,
  Cartesian3,
  Color,
  ComponentDatatype,
  Geometry,
  GeometryAttribute,
  GeometryAttributes,
  GeometryInstance,
  LabelCollection,
  LabelStyle,
  Matrix4,
  NearFarScalar,
  Primitive,
  PrimitiveType,
  Transforms,
  WebGLConstants,
  type Label,
  type Scene,
} from 'cesium'
import { isGhost } from '../ride/ghost'
import { gradeAt, headingAt, positionAt, type Route } from '../route/route'
import { moveM } from './road'
import { PART, RIDER, lookOf, riderMesh } from './rider'

const glsl = (v: number) => v.toFixed(4)
const vec3 = (v: readonly number[]) => `vec3(${v.map(glsl).join(', ')})`

// 足は、付け根とペダルの位置からひざの位置を求めて毎回曲げる
const VERTEX = `
  in vec3 position3DHigh;
  in vec3 position3DLow;
  in vec4 color;
  in vec2 part;
  in float batchId;
  uniform float u_crank;
  uniform float u_wheel;
  out vec4 v_color;
  vec3 spin(vec3 p, vec2 center, float a) {
    vec2 d = p.yz - center;
    return vec3(p.x, center + vec2(d.x * cos(a) + d.y * sin(a), d.y * cos(a) - d.x * sin(a)));
  }
  void main() {
    v_color = color;
    vec3 p = position3DHigh + position3DLow;
    float kind = part.x, side = part.y;
    float a = u_crank + (side > 0.0 ? 0.0 : 3.14159265);
    vec3 crank = ${vec3(RIDER.crankAt)};
    vec3 pedal = crank + vec3(side * ${glsl(RIDER.legX)}, sin(a) * ${glsl(RIDER.crankM)}, cos(a) * ${glsl(RIDER.crankM)});
    if (kind > ${PART.foot - 0.5}) {
      p += pedal;
    } else if (kind > ${PART.wheel - 0.5}) {
      p = spin(p, vec2(side * ${glsl(RIDER.wheelY)}, ${glsl(RIDER.wheelR)}), u_wheel);
    } else if (kind > ${PART.crank - 0.5}) {
      p = spin(p, crank.yz, a);
    } else if (kind > ${PART.thigh - 0.5}) {
      vec3 hip = ${vec3(RIDER.hip)} + vec3(side * 0.09, 0.0, 0.0);
      vec3 ankle = pedal + vec3(0.0, -0.05, 0.08);
      float t = ${glsl(RIDER.thighM)}, s = ${glsl(RIDER.shinM)};
      vec2 d = ankle.yz - hip.yz;
      float l = min(length(d), t + s - 0.001);
      d = normalize(d);
      float along = (t * t - s * s + l * l) / (2.0 * l);
      vec2 bend = vec2(-d.y, d.x) * sqrt(max(0.0, t * t - along * along));
      vec3 knee = vec3(mix(hip.x, ankle.x, 0.5), hip.yz + d * along + bend);
      vec3 from = kind > ${PART.shin - 0.5} ? knee : hip;
      vec3 to = kind > ${PART.shin - 0.5} ? ankle : knee;
      vec2 dir = normalize(to.yz - from.yz);
      p = mix(from, to, p.z) + vec3(p.x, vec2(-dir.y, dir.x) * p.y);
    } else {
      // ペダルを踏む側へ、上半身がわずかに揺れる
      p.x += sin(u_crank) * 0.016 * smoothstep(1.0, 1.45, p.z);
    }
    vec3 eye = (vec3(0.0) - czm_encodedCameraPositionMCHigh) + (p - czm_encodedCameraPositionMCLow);
    gl_Position = czm_modelViewProjectionRelativeToEye * vec4(eye, 1.0);
  }`
const FRAGMENT = `
  in vec4 v_color;
  uniform float u_alpha;
  void main() {
    if (v_color.a < 0.01) discard;
    out_FragColor = vec4(v_color.rgb, v_color.a * u_alpha);
  }`
const GHOST_ALPHA = 0.5

export interface RiderView {
  id: string
  name: string
  color: string
  /** コース上の位置。周回をまたいで増え続けてよい (m) */
  s: number
  /** 道の中央からの位置。左が負 (m) */
  x: number
  /** クランクの角度 (rad) */
  crank: number
  visible: boolean
}

interface Entry {
  primitives: Primitive[]
  uniforms: { u_crank: number; u_wheel: number; u_alpha: number }
  label: Label | null
}

function createPrimitives(id: string, color: string): Omit<Entry, 'label'> {
  const { vertices } = riderMesh(color, lookOf(id))
  const positions = new Float64Array(vertices.flatMap((v) => [...v.at]))
  const colors = new Uint8Array(vertices.flatMap((v) => [...v.color.map((c) => Math.min(255, Math.round(c * 255))), Math.round(v.alpha * 255)]))
  const attributes = new GeometryAttributes() as GeometryAttributes & { part?: GeometryAttribute }
  attributes.position = new GeometryAttribute({ componentDatatype: ComponentDatatype.DOUBLE, componentsPerAttribute: 3, values: positions })
  attributes.color = new GeometryAttribute({ componentDatatype: ComponentDatatype.UNSIGNED_BYTE, componentsPerAttribute: 4, normalize: true, values: colors })
  attributes.part = new GeometryAttribute({
    componentDatatype: ComponentDatatype.FLOAT, componentsPerAttribute: 2,
    values: new Float32Array(vertices.flatMap((v) => [v.part, v.side])),
  })
  const ghost = isGhost(id)
  const uniforms = { u_crank: 0, u_wheel: 0, u_alpha: ghost ? GHOST_ALPHA : 1 }
  const build = (depthOnly: boolean) => {
    const appearance = new Appearance({
      translucent: false,
      closed: false,
      // 影だけが半透明。路面は選手より先に描かれるので、不透明な物と同じ順番のまま重ねられる
      renderState: {
        depthTest: { enabled: true, func: WebGLConstants.LEQUAL },
        ...(depthOnly ? { colorMask: { red: false, green: false, blue: false, alpha: false } } : { blending: BlendingState.ALPHA_BLEND }),
      },
      vertexShaderSource: VERTEX,
      fragmentShaderSource: FRAGMENT,
    })
    // Appearance の型にはないが、Primitive は描画のたびにここから値を読む
    Object.assign(appearance, { uniforms })
    return new Primitive({
      geometryInstances: new GeometryInstance({
        geometry: new Geometry({
          attributes,
          primitiveType: PrimitiveType.TRIANGLES,
          boundingSphere: new BoundingSphere(new Cartesian3(0, 0, 0.8), 1.4),
        }),
      }),
      appearance,
      asynchronous: false,
      compressVertices: false,
      allowPicking: false,
    })
  }
  // ゴーストは先に奥行きだけを描く。体の向こう側の面が透けて重なるのを防ぐ
  return { primitives: ghost ? [build(true), build(false)] : [build(false)], uniforms }
}

/** コース上の点での、右・前・上の向き */
function frameAt(route: Route, s: number, x: number): Matrix4 {
  const heading = headingAt(route, s - 1, 3)
  const slope = Math.atan(gradeAt(route, s))
  const p = positionAt(route, s)
  const at = moveM(p, Math.cos(heading) * x, -Math.sin(heading) * x)
  const [sin, cos, up, flat] = [Math.sin(heading), Math.cos(heading), Math.sin(slope), Math.cos(slope)]
  // 列の順に 右・前・上（東, 北, 上の成分）
  const local = Matrix4.fromColumnMajorArray([cos, -sin, 0, 0, sin * flat, cos * flat, up, 0, -sin * up, -cos * up, flat, 0, 0, 0, 0, 1])
  return Matrix4.multiply(Transforms.eastNorthUpToFixedFrame(Cartesian3.fromDegrees(at.lon, at.lat, p.h)), local, local)
}

/** 選手の表示。1 人を 1 回の描画命令で描く */
export function createRiders(scene: Scene, route: Route) {
  const entries = new Map<string, Entry>()
  let lineup = ''
  const labels = scene.primitives.add(new LabelCollection()) as LabelCollection

  const addLabel = (name: string) =>
    labels.add({
      position: Cartesian3.ZERO,
      text: name,
      font: '600 28px system-ui, "Hiragino Sans", "Yu Gothic UI", sans-serif',
      scale: 0.5,
      style: LabelStyle.FILL,
      fillColor: Color.WHITE,
      showBackground: true,
      backgroundColor: Color.fromCssColorString('#080d16').withAlpha(0.72),
      backgroundPadding: new Cartesian2(14, 8),
      pixelOffset: new Cartesian2(0, -6),
      horizontalOrigin: 0,
      verticalOrigin: 1,
      scaleByDistance: new NearFarScalar(8, 1, 60, 0.6),
      translucencyByDistance: new NearFarScalar(60, 1, 100, 0),
    })

  return {
    update(riders: RiderView[]) {
      // 顔ぶれが変わったら全員を作り直す。ゴーストを最後に描く順番も保てる
      const next = riders.map((r) => `${r.id} ${r.name} ${r.color}`).join('\n')
      if (next !== lineup) {
        lineup = next
        for (const e of entries.values()) {
          for (const p of e.primitives) scene.primitives.remove(p)
          if (e.label) labels.remove(e.label)
        }
        entries.clear()
      }
      for (const r of riders) {
        let e = entries.get(r.id)
        if (!e) {
          e = { ...createPrimitives(r.id, r.color), label: r.name ? addLabel(r.name.replace(/^CPU /, '')) : null }
          for (const p of e.primitives) scene.primitives.add(p)
          entries.set(r.id, e)
        }
        for (const p of e.primitives) p.show = r.visible
        if (e.label) e.label.show = r.visible
        if (!r.visible) continue
        const frame = frameAt(route, r.s, r.x)
        for (const p of e.primitives) Matrix4.clone(frame, p.modelMatrix)
        e.uniforms.u_crank = r.crank % (2 * Math.PI)
        e.uniforms.u_wheel = (r.s / RIDER.wheelR) % (2 * Math.PI)
        if (e.label) e.label.position = Matrix4.multiplyByPoint(frame, new Cartesian3(0, 0.1, 1.85), new Cartesian3())
      }
    },
  }
}
