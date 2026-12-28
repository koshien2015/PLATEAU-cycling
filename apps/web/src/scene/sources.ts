// 地図データの取得先。取得元を変えるとき（例: gateway での保存・配信）はここだけを直す。
export const TERRAIN_URL = 'https://tile.plateauview.mlit.go.jp/terrain'
export const ORTHO_URL = 'https://tile.plateauview.mlit.go.jp/tiles/plateau-ortho-2023/{z}/{x}/{y}.png'
export const ORTHO_MIN_LEVEL = 10
// 公式資料は 19 までとしているが、対象地域では 19 が 404 になる（2026-12-28 確認）
export const ORTHO_MAX_LEVEL = 18
/** 外壁は自前で描くので、画像なしのデータを使う。"/" で始まるものは手元のファイル（架空の建物） */
export const buildingsUrl = (spec: string) =>
  spec.startsWith('/')
    ? spec
    : `https://api.plateauview.mlit.go.jp/datacatalog/3dtiles/${spec.replace('-texture-', '-notexture-')}/tileset.json`

export const ATTRIBUTION =
  '出典：国土交通省 Project PLATEAU ／ 国土地理院 ／ © OpenStreetMap contributors ／ ' +
  '測量法に基づく国土地理院長承認（使用）R3JHs 778'
