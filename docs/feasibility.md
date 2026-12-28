# 実現性の調査記録

状態の意味：**実測**＝この環境で動かして確認、**公式資料**＝文書で確認、**未確認**＝まだ確かめていない。
走行場所が分かる情報はこの文書に書かない。

## 地図データ（2026-12-28）

| 項目 | 状態 | 結果 |
|---|---|---|
| 建物 3D Tiles | 実測 | `https://api.plateauview.mlit.go.jp/datacatalog/3dtiles/{市区町村コード}-bldg-lod2-texture-2025/tileset.json`。対象地域のテクスチャ付き LOD2（2025 年度版、3D Tiles 1.0 / b3dm）を取得でき、ルート一帯のタイルがある |
| 地形 | 実測 | `https://tile.plateauview.mlit.go.jp/terrain`。quantized-mesh、トークン不要、最大ズーム 18。高さは楕円体高（公式資料） |
| 航空写真 | 実測 | `https://tile.plateauview.mlit.go.jp/tiles/plateau-ortho-2023/{z}/{x}/{y}.png`。ズーム 10〜19（公式資料） |
| CORS | 実測 | 上記と建物タイル本体の配信元すべてで `access-control-allow-origin: *` |
| 道路 LOD3 | 実測（範囲のみ） | ルート付近は 4 タイルだけで、ルート全体の路面には使えない見込み。見た目は未確認 |
| 植生・都市設備 LOD3 | 実測（範囲のみ） | ルート付近のタイルなし |
| 利用条件 | 公式資料 | 航空写真は CC BY 4.0 等に準拠。地形は「PLATEAU \| 国土地理院」と「測量法に基づく国土地理院長承認（使用）R3JHs 778」の表示が必要。3D Tiles 個別の条件は配信文書に記載がなく、サイトポリシーは**未確認** |
| 安定性 | 公式資料 | 試験運用で、提供期間やサービスレベルの保証なし |
| ルート | 実測 | OpenStreetMap で連続した約 1.19km の経路を確認。一方通行に従う。橋は 1 か所（19m） |

## センサー

| 項目 | 状態 | 結果 |
|---|---|---|
| MG03 が FTMS / Cycling Power / CSC を提供するか | 未確認 | 公開情報からは分からなかった |
| MG03 のパワー・ケイデンスが本体表示と合うか | 未確認 | |
| Indoor Bike Data の負荷フィールドの長さ | 未確認 | 資料により 8bit と 16bit が割れている。16bit として実装した。違う場合はパワーの値がずれる |
| HeartCast の心拍を Windows で受信できるか | 未確認 | |

## iPad

| 項目 | 状態 | 結果 |
|---|---|---|
| LAN 経由の表示、WebGL2、3D Tiles | 未確認 | |
| 品質ごとの FPS、連続動作 | 未確認 | |
| 画面スリープ防止（Wake Lock） | 未確認 | HTTPS が必要な機能のため、HTTP の LAN 接続では使えない見込み |

実機での確認手順は [device-checklist.md](device-checklist.md)。
