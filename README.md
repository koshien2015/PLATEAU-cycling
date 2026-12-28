# まちなかサイクリング（PoC）

実在の街並みの中を、自分のペースで走る屋内サイクリングアプリです。Windows の PC で動かし、iPad の Safari で表示します。

バイク（NEXGIM MG03）の実測パワーで走れます。バイクがなくても、模擬センサー（MOCK）で試せます。標準のコースは街の上を走る 1 周 5km の空中回廊で、CPU の選手 5 人とレースができます。

- 仕様: [plateau-cycling-poc-spec.md](plateau-cycling-poc-spec.md)
- 調査と実機確認の結果: [docs/feasibility.md](docs/feasibility.md)

## 準備

すべて Windows の PowerShell で行います。WSL2 や Docker は使いません。

1. 次のソフトを入れます。
   - [Node.js](https://nodejs.org/) 22 LTS（22.12 以降）
   - pnpm 10（Node.js を入れたあと `corepack enable pnpm`）
   - [uv](https://docs.astral.sh/uv/)（Python 3.12 は uv が用意します）
2. このフォルダで次を実行します。

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\setup.ps1
   ```

環境変数や API キーは要りません。走行中は地図を取得するため、インターネット接続が必要です。

## 走ってみる（模擬センサー）

### PC で

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start-mock.ps1
```

表示された「開く URL」をブラウザで開き、「開始」を押します。右上の「模擬センサー」で出力（W）や途絶を切り替えられます。終わるときは PowerShell で Ctrl+C を押します。

### iPad で

信頼できる自宅の Wi-Fi だけで使ってください。**公開 Wi-Fi での使用と、ルーターのポート転送は禁止です。** 通信は暗号化されません。

```powershell
powershell -ExecutionPolicy Bypass -File scripts\start-mock.ps1 -Lan
```

1. Windows Firewall の確認が出たら、「プライベート ネットワーク」だけを許可するか判断します。
2. iPad（iPadOS 16.4 以降）を PC と同じ Wi-Fi につなぎ、カメラで PowerShell の QR コードを読み取って Safari で開きます。コードの入力は不要です。横画面で使います。
3. 走行中に画面が消えないよう、iPad の「設定 → 画面表示と明るさ → 自動ロック」を長めにします。

接続コードは起動のたびに変わります。途中で PC 側を起動し直したときは、新しいコードを画面に入力すると続きから走れます（QR コードを読み直すと最初からになります）。

## 実機のバイクで走る

1. バイクの純正アプリを、つないだことのある iPhone / iPad すべてで終了します。
2. ペダルを回してバイクを起こし、PC で起動します。

   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\start-ride.ps1 -Lan
   ```

3. iPad のカメラで QR コードを読み取り、画面を開きます。PowerShell に「バイク: 接続しました」と出たら「開始」を押します。

切れても自動でつなぎ直します。心拍計は任意で、見つかれば自動でつながります。PC は値を受け取るだけで、バイクの負荷は変えません。確認できているバイクは MG03 だけです。

## バイクと心拍計を調べる

バイクや心拍計が PC からどう見えるかを調べる道具があります。値を読むだけで、機器の設定は変えません。手順は [docs/device-checklist.md](docs/device-checklist.md) にあります。

```powershell
uv run --directory services/gateway python -m gateway.sensors.ble_cli scan
```

## 困ったとき

| 症状 | 対処 |
|---|---|
| iPad からつながらない | `powershell -ExecutionPolicy Bypass -File scripts\diagnose-lan.ps1` を実行する。原因の候補と、必要な場合の管理者用コマンドが表示される（自動では実行しない） |
| 「プライベート」のネットワークがないと出る | 自宅の Wi-Fi なら、Windows の設定でそのネットワークを「プライベート」にする |
| ポートが使われている | `-Port 8010` のように付けて起動する |
| 「バイクが未接続です」のまま | 純正アプリを終了し、ペダルを回す。Ctrl+C を使わずに閉じた直後は、つながるまで 30 秒ほどかかる。だめならバイクの電源を入れ直す |
| 地図が読み込めない | インターネット接続を確認し、「地図を再読み込み」を押す。配信元が止まっている場合もある |
| 動きが重い、描画が中断する | 開始前の右上か、一時停止の画面で「画質」を下げる |
| BLE の機器が見つからない | Windows の Bluetooth をオンにし、純正アプリを終了する |

## コースを追加する

走る場所が分かるデータは Git に入れず、`data/routes/local/` に置きます。このフォルダにコースがないときは、架空のサンプルコースになります。

1. [OpenStreetMap](https://www.openstreetmap.org/) で、走りたい道路の way の ID を順に調べます。
2. `data/routes/local/<コースの id>.config.json` を作ります。

   ```json
   {
     "id": "course-02",
     "version": 1,
     "name": "コースの表示名",
     "wayIds": [111, 222],
     "bridgeWayIds": [],
     "start": [139.0, 35.0],
     "end": [139.0, 35.0],
     "buildingTilesets": ["<市区町村コード>-bldg-lod2-texture-2025"]
   }
   ```

   `start` と `end` は `[経度, 緯度]` です。橋は `bridgeWayIds` にも書きます。建物データの名前は [PLATEAU 配信サービス](https://docs.plateauview.mlit.go.jp/datasets/3d-tiles/) で調べます。

3. コースを作って、画面をビルドし直します。

   ```powershell
   node scripts/build-route.mjs data/routes/local/course-02.config.json
   node scripts/sample-heights.mjs data/routes/local/course-02.path.json
   pnpm --filter web test
   pnpm --filter web build
   ```

コースに交わる道も OpenStreetMap から自動で取り込みます（コースの両側 60m 以内を問い合わせます）。

道路データを取り直すときは `<id>.osm.json` と `<id>.roads.osm.json` を消してから実行します。道筋を変えたら `version` を上げてください。

### 空中回廊（架空の周回コース）

`data/routes/local/<コースの id>.config.json` を作り、次を実行します。下の地形と建物の高さを測り、ぶつからない高さで一周 5km の道を作ります。

```json
{
  "id": "sky-02", "version": 1, "name": "コースの表示名",
  "center": [139.0, 35.0], "rotationDeg": 0, "lengthM": 5000, "aboveGroundM": 36,
  "buildingTilesets": ["<市区町村コード>-bldg-lod2-texture-2025"]
}
```

```powershell
node scripts/build-sky-course.mjs data/routes/local/sky-02.config.json
pnpm --filter web build
```

空中回廊があるときは、最初に開くコースになります。

### 道路のコースの注意

高架やトンネルのある道は、道路と地形の高さが合わないため向きません。このコースは道案内には使えません。

## 開発

```powershell
uv run --directory services/gateway pytest -q      # gateway のテスト
pnpm --filter web test                             # 画面側の計算のテスト
node --test "scripts/*.test.mjs"                   # コース作成のテスト
pnpm --filter web typecheck                        # 型検査
pnpm --filter web build; pnpm --filter web e2e     # 通しのテスト（約 3 分）
```

通しのテストを初めて動かすときは、先に `pnpm --filter web exec playwright install chromium` を実行します。

画面を直しながら確認するときは、2 つの PowerShell で動かします。

```powershell
uv run --directory services/gateway python -m gateway.server --source mock --dev-origin http://localhost:5173
pnpm --filter web dev    # http://localhost:5173/?code=<接続コード> を開く
```

| 場所 | 内容 |
|---|---|
| `services/gateway/` | センサー、値の集約、WebSocket、走行記録の保存、画面の配信（Python） |
| `services/gateway/src/gateway/analysis.py` | パワーカーブと、心肺の目安の計算 |
| `apps/web/src/history/` | 走行の記録と PC への送信、リプレイ、過去の自分の選び方、走行どうしの比較 |
| `apps/web/src/ride/` | 速度と距離の計算（`ride.ts`）、レースの相手（`race.ts`、過去の自分は `ghost.ts`） |
| `apps/web/src/scene/` | 街の描画。取得元の URL は `sources.ts`、画質の設定は `scene.ts` |
| `packages/contracts/` | gateway と画面の間でやり取りする値の形式 |

## CPU とのレース

空中回廊では、開始前の「誰と走るか」で「CPU」を選びます。

- 相手はコンピューターが動かす架空の選手です。自分と同じ計算式で走り、順位に合わせて手加減や加速をすることはありません。
- 「CPU の強さ (W)」を自分の平均パワーに近づけると競り合いになります。完走すると、次は今回の平均に合わせます。
- 前の人のすぐ後ろにつくと、空気抵抗が最大 35% 減ります。横の動きは自動です。
- 左の順位表の数字は、自分とのタイム差（秒）です。同じ地点を通った時刻の差で計算します。
- 上りの間は頂上まで、最後の 1km はゴールまでの残りを、画面の上に表示します。
- 走行を終えるときは、右上の一時停止を押してから「走行を終了」を選びます。画質もここで変えられます。
- 「視点」で、後ろからの眺めと自分の目の高さを切り替えられます。

## 過去の自分とのレース

「誰と走るか」で「過去の自分」を選ぶと、同じコースを完走したときの自分が、半透明の姿で一緒に走ります。道路のコースでも使えます。

- 最大 5 人です。自己ベストと前回の走行は必ず入り、残りは速い走行から遅い走行まで偏りなく選びます。「相手を選ぶ」で自分で選ぶこともでき、1 人だけなら 1 対 1 になります。
- 候補になるのは、コース、周回数、速度の計算式が今と同じで、完走した走行だけです。模擬センサーの走行は、実機の走行には混ざりません。
- 空中回廊では、5 人に足りない分を CPU で補えます。
- 過去の自分は、記録したとおりの位置を走ります。後ろにつくと、CPU と同じように空気抵抗が減ります。
- 一時停止の画面で、過去の自分と順位表をそれぞれ消せます。画質が「低」のときは、近い 3 人だけを描きます。
- 走る前に全員の記録を読み込むので、走行中に PC との通信が乱れても、過去の自分の動きには影響しません。

## 走行記録

10 秒以上走ると、走行は自動で PC に保存されます。開始前の画面の「走行記録」で見られ、1 件ずつ消せます。

- 残すもの：開始日時、コース、距離、時間、パワー、心拍、ケイデンス、レースの相手の位置と結果。1 秒ごとに記録します。体重は PC に送らず、残しません。
- 場所：このフォルダの直下の `rides.db`（1 つのファイル）。Git には入りません。PC の外へは送りません。
- バックアップ：PowerShell で Ctrl+C を押して止めてから、このファイルをコピーします。戻すときは同じ場所に置きます。PC の故障やファイルの削除で失われるので、ときどきコピーしてください。フォルダごと消したときや `git clean -fdx` を実行したときも消えます。
- 走行中に PC との接続が切れても、画面を開いたままなら、つながったあとに続きを保存します。ページを閉じると、送れていない分は失われます。
- 模擬センサーの走行には「模擬」と付きます。

### リプレイ

「走行記録」で「見る」を押すと、その走行を 3D の街で見返せます。PC のブラウザでも iPad でも使えます。

- 再生位置、速さ（0.5〜8 倍）、視点（後ろ、前、横、上空、自分の目）を選べます。空白キーで再生と停止、左右の矢印キーで 10 秒ずつ動きます。
- 画面の下に、心拍、パワー、コースの標高のグラフが出ます。ケイデンス、速度、順位も足せます。グラフを押すと、その場面に移ります。
- 「表示」で、グラフ、走行中と同じ計器、なしを切り替えられます。再生中に 3 秒さわらないと、操作の帯は消えます。動画に残すときは「なし」にして画面を録画してください。書き出しの機能はありません。
- 相手のケイデンスは記録していないので、相手の足の動きは一定です。
- コースを作り直すと、それより前の走行は再生できません（記録は残り、「分析」は見られます）。

### 分析

「走行記録」の「分析」か、ゴール後の「振り返る」で、1 回の走行をグラフと数字で見られます。計算は PC の中で行い、外へは送りません。

- **走行中の変化**：グラフを押すと、その場面のリプレイを開きます。
- **パワーカーブ**：5 秒から 20 分まで、その長さを続けて出せた、いちばん高い平均パワーです。過去最高、最近 60 日と比べられます。全力を出していない長さの値は、実力より低く出ます。更新するとゴール後の画面で知らせます。センサーの途切れは、長さの 2% までなら 0W として数え、それより長ければその区間は使いません。
- **心肺の目安**：同じパワーでの心拍、心拍 1 拍あたりのパワー、後半の心拍の上がり方、ゴール後 1 分で下がる心拍を、条件が近い過去の走行と比べます。近い走行がなければ「比較データ不足」と出ます。
- 心拍センサーが途中まで低い値を出していたと疑われる走行には「要確認」と出し、比較に使いません。
- ゴール後 1 分の心拍は、ゴールの画面を開いたまま、バイクに座って足を止めて待つと測れます。ふらつくときは、測るのをやめて軽くこいでください。

医療的な測定ではなく、自分の変化を見る目安です。心拍は、睡眠、気温、薬などでも変わります。

## 速度の決め方

平地の速度は、公開されている[パワーと速度の表](https://skirt-honmono.com/roadbike-average-speed/)（無風、車体と荷物 9kg）に合わせています。体重 65kg・80W でおよそ 23km/h です。体重は開始前の画面で入れます。速度の計算だけに使い、その端末の外へは送りません。

空中回廊では、上りは遅く、下りは速くなります。勢いも残ります。坂の効き方は実際どおりで、体重 65kg・94W なら、5% 前後の上りで時速 10km、下りで 40km ほどになります。バイクの負荷は変わらないので、必要なら本体で調整します。速度の計算式を変えると、それより前の走行は「過去の自分」の相手に選べなくなります（リプレイと分析は見られます）。道路のコースは平地として計算します。

## 既知の制約と未確認の項目

- MG03 での走行は確認済みです。HeartCast の心拍、30 分以上の連続走行、iPad での CPU や過去の自分とのレースの動作は**未確認**です。
- 記録のグラフと書き出しはまだありません。
- 建物の形と高さは PLATEAU のデータですが、**窓、外壁の色、路面、白線、歩道、横断歩道、停止線、木、街灯は演出**で、実物とは違います。道幅も仮の値（車道 7m、歩道 2.4m ずつ）です。交差する道は位置だけが OpenStreetMap のデータで、幅は道の種類などから決めています。
- コース以外の地面は航空写真のため、近くで見ると粗く見えます。
- 道と地形に段差があるところには壁を立てています。地形データに不自然なこぶがある場所では、高い壁になります。
- ページを再読み込みすると、走行は最初からになります。
- 走行中にインターネットが切れると、地図の続きが表示されなくなりますが、画面には知らせが出ません。
- HTTP で接続するため、画面のスリープ防止は iPad では使えない見込みです。
- iPad の Safari に固有の不具合は、自動テストでは見つけられません。

## データの出典とライセンス

| データ | 提供元 | 条件 |
|---|---|---|
| 建物 3D Tiles、航空写真 | [国土交通省 Project PLATEAU](https://www.mlit.go.jp/plateau/) | [サイトポリシー](https://www.mlit.go.jp/plateau/site-policy/) に従う。航空写真は CC BY 4.0 等に準拠。建物データ個別の条件は未確認 |
| 地形 | PLATEAU、[国土地理院](https://www.gsi.go.jp/) | 測量法に基づく国土地理院長承認（使用）R3JHs 778 |
| 道路の中心線 | [© OpenStreetMap contributors](https://www.openstreetmap.org/copyright) | ODbL |

PLATEAU の配信は試験運用で、提供期間は保証されていません。

主なライブラリ（版は `pnpm-lock.yaml` と `services/gateway/uv.lock` に固定）：CesiumJS 1.148（Apache-2.0）、React 19（MIT）、書体 Chakra Petch（SIL OFL 1.1）、Vite 8（MIT）、Bleak（MIT）、FastAPI（MIT）、Uvicorn（BSD-3-Clause）。
