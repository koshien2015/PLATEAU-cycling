import {
  Cartesian3,
  Color,
  CustomShader,
  LightingModel,
  Matrix4,
  Transforms,
  UniformType,
  type Camera,
  type Cesium3DTile,
} from 'cesium'

/** 落ち着いた外壁色。シェーダーの明るさに掛け合わせる */
export const WALL_COLORS = ['#dfd8c8', '#c9cbc8', '#e8e6df', '#b98f75', '#a9b2b8', '#cdb59a', '#d8cfc4'] as const

/** 建物の固定 ID から色を決める。遠景用と近景用のタイルで同じ建物の色が変わらないようにする */
export function wallColor(id: unknown): string {
  let hash = 2166136261
  for (const c of String(id)) hash = Math.imul(hash ^ c.charCodeAt(0), 16777619)
  hash ^= hash >>> 15
  return WALL_COLORS[(hash >>> 0) % WALL_COLORS.length]!
}

export function paintBuildings(tile: Cesium3DTile) {
  const { content } = tile
  for (let i = 0; i < content.featuresLength; i++) {
    const feature = content.getFeature(i)
    feature.color = Color.fromCssColorString(wallColor(feature.getProperty('gml_id')))
  }
}

// 壁の模様は origin を原点とする東・北・上の座標 (m) で描く。
// 窓の幅や階高はタイル内の番号で変える。模様の細かさは距離に応じて平均の明るさへ寄せ、ちらつきを防ぐ。
const FRAGMENT = `
  float random(float n) { return fract(sin(n * 91.345) * 47453.5453); }
  float band(float v, float from, float to, float blur) {
    return smoothstep(from - blur, from + blur, v) * (1.0 - smoothstep(to - blur, to + blur, v));
  }
  void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
    vec3 p = (u_toLocal * vec4(fsInput.attributes.positionEC, 1.0)).xyz;
    vec3 n = normalize(mat3(u_toLocal) * fsInput.attributes.normalEC);
    float id = float(fsInput.featureIds.featureId_0) + 1.0;
    float r1 = random(id), r2 = random(id + 7.3), r3 = random(id + 19.1);

    vec3 color = vec3(0.80, 0.82, 0.81); // 屋根
    if (abs(n.z) < 0.55) {
      vec2 along = normalize(vec2(-n.y, n.x));
      vec2 grid = vec2((dot(p.xy, along) + r1 * 7.0) / mix(2.2, 3.6, r2), (p.z + r2 * 3.0) / mix(3.0, 3.7, r3));
      vec2 cell = fract(grid);
      vec2 blur = max(fwidth(grid), vec2(0.004));
      float far = clamp(max(blur.x, blur.y) * 1.6 - 0.25, 0.0, 1.0);

      float ribbon = step(0.72, r3); // 横長の窓が続く建物
      float across = mix(band(cell.x, 0.18, 0.82, blur.x), band(cell.x, 0.03, 0.97, blur.x), ribbon);
      float glass = mix(across * band(cell.y, 0.30, 0.80, blur.y), 0.36, far);
      float sill = across * band(cell.y, 0.26, 0.30, blur.y) * (1.0 - far);
      float mullion = band(cell.x, 0.485, 0.515, blur.x) * (1.0 - far);
      float floorLine = band(cell.y, 0.0, 0.05, blur.y) * (1.0 - far);

      vec3 wall = vec3(1.0 - 0.10 * floorLine - 0.25 * sill);
      vec3 pane = mix(vec3(0.27, 0.36, 0.45), vec3(0.52, 0.64, 0.74), random(floor(grid.x) * 3.1 + floor(grid.y) * 17.7 + id) * 0.8 + 0.2 * cell.y);
      color = mix(wall, mix(pane, vec3(0.92), mullion * 0.8), glass);
    }
    // 南東寄りの日差しと、青みのある空の光
    float sun = max(dot(n, normalize(vec3(0.55, -0.45, 0.7))), 0.0);
    color *= vec3(0.62, 0.67, 0.75) + vec3(0.60, 0.55, 0.45) * sun;
    material.diffuse = pow(min(color, vec3(1.0)), vec3(2.2));
  }`

export interface Facade {
  shader: CustomShader
  /** 描画の直前に呼び、カメラの動きを模様の座標に反映する */
  update(camera: Camera): void
}

export function createFacade(origin: Cartesian3): Facade {
  const toLocal = Matrix4.inverseTransformation(Transforms.eastNorthUpToFixedFrame(origin), new Matrix4())
  const matrix = new Matrix4()
  const shader = new CustomShader({
    lightingModel: LightingModel.UNLIT,
    uniforms: { u_toLocal: { type: UniformType.MAT4, value: Matrix4.clone(Matrix4.IDENTITY) } },
    fragmentShaderText: FRAGMENT,
  })
  return {
    shader,
    update(camera) {
      shader.setUniform('u_toLocal', Matrix4.multiply(toLocal, camera.inverseViewMatrix, matrix))
    },
  }
}
