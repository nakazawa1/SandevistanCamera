# SANDEVISTAN CAMERA

人物だけを切り抜き、過去の位置・姿勢・服装を保持した複数の残像を重ねるカメラWebアプリです。HTML / CSS / JavaScript、MediaPipe Image Segmenter、Canvas API、MediaRecorder APIで動作します。公式画像・ロゴは使用していません。

**ソースと実行用SDK・WASM・モデルを同梱済みです。ビルド、有料API、実行時の外部バックエンドは不要です。iPhone Safariの実機検証は未実施です。30 FPSは目標であり、保証値ではありません。**

今回の新版の配置先は、Windowsが返す実際のデスクトップにある `SandevistanCamera-20261127` です。既存の `SandevistanCamera` は変更していません。既存版のソースと同梱資産を複製して点検・改修した v1.1 です。

## Windows 11 / VS Codeで起動

1. VS Codeの「フォルダーを開く」で `Desktop/SandevistanCamera-20261127` を開く。
2. ターミナルを開いて、次を実行する（Node.js 22以上）。

```powershell
Set-Location (Join-Path ([Environment]::GetFolderPath('Desktop')) 'SandevistanCamera-20261127')
npm.cmd start
```

3. ブラウザで `http://localhost:8080` を開く。
4. 「カメラを起動」を押し、カメラを許可する。カメラなしの場合は「デモを見る」で合成人物の残像を試す。

停止はターミナルで `Ctrl+C`。起動用に `start-camera.cmd` も用意しています。実行用ファイルは同梱しているため、起動だけなら `npm install` は不要です。

Pythonがある場合は代わりに、プロジェクトのルートで次を実行できます。

```powershell
python -m http.server 8080 --bind 127.0.0.1
```

VS CodeのLive Serverでも使用できます。`index.html` をファイルとして直接開く `file://` はES Modules / Worker / WASM読み込みの制限があるため使用しないでください。

## 使い方

1. カメラ起動後、人物認識の準備が終わるまで待つ。初期状態では残像エフェクトが発動します。
2. カメラを固定し、人物が左右に移動するか、腕などを動かす。過去の姿がその位置に残ります。
3. 「サンデヴィスタン解除 / 発動」でON/OFF。現在の人物は通常の色です。
4. 下部中央の赤いボタンで録画開始、もう一度押して停止。静止画ボタンはPNGを撮影します。
5. 停止後にプレビューが開きます。「保存」はファイルとしてダウンロード、「共有」は対応端末の共有メニューを開きます。
6. iPhoneで写真アプリへ保存するときは「共有」内の「ビデオを保存」などを使用します。利用できる項目はOSとファイル形式に依存します。
7. 上部右の設定ボタンでパネルを開閉。モバイルでは下部のシート表示です。
8. カメラ停止・前後切り替えは「停止」「切り替え」。録画中のカメラ切り替えと出力品質変更は、ファイル破損を避けるため無効になります。

プレビューには最後の撮影1件を保持します。次の撮影で置き換わるため、必要な動画・静止画は先に保存してください。録画は音声なし、1クリップ最大120秒、データ約180 MBで自動停止します。録画中に静止画を撮った場合、録画終了時には完成した動画が最後の撮影になります。

### 残像の設定

| 設定 | 動作 |
| --- | --- |
| 残像数 | 同時に保持する最大数。1〜20体 |
| 生成間隔 | 基準50〜600 ms。認識間隔より短い間隔は実現できません |
| 持続時間 | 0.3〜5.0秒。最大数と持続時間の両方で制限 |
| 透明度 | 残像の最大不透明度10〜100%。古いほど減衰 |
| カラー | 緑 / シアン / 青 / 紫のスペクトラム、グリーン、パープル、カスタム基準色からの5色 |
| 輪郭の発光 | 小さなグローを追加。切り抜き本体の輪郭は保持 |
| 移動速度に連動 | 速い動きでは基準間隔の0.45倍まで短縮、遅い動きでは2.5倍まで延長 |
| 静止判定 | 2〜25%。高いほど微動・マスクの揺れによる残像を抑制 |
| 認識入力の解像度 | 長辺192 / 256 / 320 / 512 px |
| 認識頻度 | 5〜30 Hz。描画の頻度とは独立 |
| FPS | 左側はCanvas描画頻度、AIは人物認識の実測頻度 |
| カメラ要求 / 描画上限 | 30 / 60 FPS。変更時はカメラを再起動。非対応端末では実際のFPSが低くなります |

速度連動をOFFにしても、静止している人物の重複は抑制します。速さはマスク形状と人物内の画像差分から推定した相対値です。実世界のm/s測定や姿勢推定ではありません。人物の動きとカメラの動きの区別はできません。

### スローモーション

「スロー再生」で `0.5×` または `0.25×` を選ぶと、撮影後の動画プレビューが低速になります。**通常の「保存」は元の速度の動画を保存します。低速のファイルを保存するには、プレビュー内の「スロー動画を書き出す」を押してください。**

書き出しではカメラを停止し、録画済み動画を低速再生して専用Canvasへ描画し、MediaRecorderで端末内の再録画を行います。完成後の保存・共有対象はスロー動画へ置き換わります。中止・失敗の場合は元動画を保持します。

これは高速度撮影やAIフレーム補間ではありません。30 FPSの入力を0.5倍にすると動きの情報は約15 FPS相当、0.25倍なら約7.5 FPS相当になります。書き出し時間は元の尺の約2倍 / 4倍必要です。画面を前面に保ってください。約220 MBの容量制限を超えると中止します。非対応端末では元動画を保存して、写真アプリ等で低速再生してください。

v1.1では、カメラが届けたフレームと、実際にCanvasへ描画した異なる入力フレームを区別して計測します。対応ブラウザでは `requestVideoFrameCallback()`、それ以外では `currentTime` による推定です。カメラ申告の `getSettings().frameRate` は別に表示し、申告値だけで高FPS対応と判定しません。録画中の入力更新数を動画に付随して保持し、プレビューには「撮影実測（または推定）FPS × 速度」の目安を表示します。エンコード済みファイルを解析した厳密なFPSではありません。

60 FPSはカメラへの要求と描画上限です。カメラが30 FPSしか返さない場合や処理負荷が高い場合、60 FPSとして扱いません。MediaRecorderまたはCanvas録画がない環境では、スロー速度の選択を無効化し、非対応を画面に表示します。再生・書き出し自体が失敗した場合は元動画を残し、エラーを表示します。

## GitHub Pagesへ公開

GitHubアカウントへの公開操作はまだ行っていません。配布先はユーザー自身のリポジトリです。

1. GitHubで公開リポジトリ `SandevistanCamera` を作成する。
2. このフォルダーでGitを初期化してコミットし、リポジトリへpushする。`YOUR_NAME` は自分のユーザー名へ置き換える。

```powershell
git init
git add index.html styles.css js assets vendor models .nojekyll .gitignore README.md VALIDATION.md THIRD_PARTY_NOTICES.md package.json package-lock.json scripts tests playwright.config.js start-camera.cmd
git commit -m "Build Sandevistan Camera"
git branch -M main
git remote add origin https://github.com/YOUR_NAME/SandevistanCamera.git
git push -u origin main
```

3. リポジトリの **Settings → Pages → Build and deployment → Source → Deploy from a branch** を選ぶ。
4. Branchを `main`、フォルダーを `/(root)` にしてSave。
5. デプロイ完了後、`https://YOUR_NAME.github.io/SandevistanCamera/` を開く。
6. Pagesの **Enforce HTTPS** を有効にし、iPhone SafariからHTTPSの公開URLを開く。

サブディレクトリで動く相対パスを使用しています。`.nojekyll` を含め、`vendor/mediapipe/wasm/` と `models/` を必ず公開対象へ入れてください。`node_modules`、`.qa`、`test-results`、撮影した映像は公開しません。GitHub Freeでは公開リポジトリでPagesを利用できます。[公式の公開手順](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)、[HTTPS設定](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https)も参照してください。

## iPhone Safariでの注意

- `getUserMedia()` は安全なコンテキストが必要です。iPhoneからPCの `http://192.168.x.x:8080` にアクセスするだけではカメラを使用できません。GitHub PagesのHTTPSを使うか、信頼済みの証明書でHTTPS開発環境を用意してください。iPhoneの `localhost` はそのiPhone自身です。[MDN](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia)
- `playsinline`、`muted`、ユーザーのボタン操作からの起動を使用しています。マイク権限は要求しません。
- `MediaRecorder.isTypeSupported()` でMP4/H.264、MP4、WebM/VP9、WebM/VP8、WebMの順に確認。コンストラクタ失敗時も次候補を試し、最後にブラウザの既定形式を試します。拡張子は実際のMIME型から決めます。[MDN](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/isTypeSupported_static)
- Canvas録画やMediaRecorderが使えない場合は画面内で案内し、静止画またはiOSの画面収録を代替手段として示します。
- ファイル共有は `navigator.canShare({files})` を確認。非対応時はダウンロードを案内します。[MDN](https://developer.mozilla.org/en-US/docs/Web/API/Navigator/share)
- セーフエリアに対応。縦・横画面で配置が変わります。録画中の回転では動画の出力寸法を固定して中央でトリミングし、通常時はカメラが通知する寸法へ追従します。
- Worker / OffscreenCanvas / ImageBitmapが使用できない、またはWorker初期化に失敗した場合、メインスレッドのGPUへ移行し、GPUも使えなければCPUへ切り替えます。
- タブを隠す、画面をロックする、他アプリへ切り替えると録画とカメラを停止します。スロー書き出しも中止し、元動画を保持します。
- iOSのバージョン、端末温度、メモリ、省電力モードで実速度と録画互換性が変わります。最初は標準、重い場合は軽量・残像数4〜8・発光OFFを使ってください。

**実機未検証:** 実iPhoneでのカメラ許可・前後切替・回転、人物の髪や指や全身の切り抜き品質、長時間の温度とFPS、SafariのMP4録画、スロー再書き出し、共有から写真アプリへの保存。デスクトップのモバイル幅テストは実機Safari検証の代わりにはなりません。

## 残像処理の構造

1. カメラを取得してCanvasに描画。インカメラでは座標も含めて左右を反転。
2. 同じ撮影時点のRGB画像を `snapshot` に保持し、低解像度入力だけを人物認識へ渡す。推論待ちは最大1件。
3. MediaPipe Selfie Segmenterの人物確率をアルファへ変換。0.4〜0.65の狭い境界でアンチエイリアスし、広いモーションブラーは使用しない。
4. 同じ撮影時点のRGBに `destination-in` で人物マスクを適用。服装・顔の陰影を含む人物RGBA画像だけを保存。
5. 48×48のマスク差分＋人物内の輝度差分で静止と速度を判定。最新の姿は候補1枚として保持し、次の姿を取得した時点で過去の姿を最大20件のリングバッファへ入れる。残像1体の設定でも直前の姿を保持する。
6. 保存時の位置・姿勢を変えず、色を重ねる。着色画像はキャッシュし、毎描画で再生成しない。背景は残像バッファに含めない。
7. 現在の背景を含むカメラ映像 → 過去の人物（古い順・時間で減衰）→ 現在の人物（元のRGB）の順で合成。
8. 最後に合成済みCanvasの `captureStream(30または60)` を録画。UIは録画画像へ焼き込まない。[Canvas録画の仕様](https://www.w3.org/TR/mediacapture-fromelement/#html-canvas-element-media-capture-extensions)

認識の間にも描画は更新しますが、現在の人物マスクは直近の推論結果です。高速な動きでは境界の遅れが出ることがあり、マスクが400 ms以上古い場合は残像を描画しません。これは背景復元、カメラの位置追跡、世界座標への残像固定を行うアプリではありません。撮影画面内の座標へ固定するため、カメラを動かすと残像と背景の位置関係がずれます。髪・指・半透明の服・暗所・人物が小さい全身撮影ではモデルの限界があります。

### 性能とメモリ

| モード | 出力長辺 | 認識入力長辺 | 認識目標 | 保存人物の長辺 | 録画ビットレート目標 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 高画質 | 1280 | 512 | 20 Hz | 768 | 7 Mbps |
| 標準 | 960 | 320 | 15 Hz | 640 | 4.5 Mbps |
| 軽量 | 640 | 256 | 10 Hz | 480 | 2.5 Mbps |

入力が小さい場合は拡大しません。認識入力解像度を変えてもモデル固有の内部入力（256×256）は変わりません。調整は前処理・転送コストと元画像の縮小品質に影響します。

SDK 1.2.3には利用統計の外部送信処理があります。このアプリは `scripts/disable-sdk-metrics.mjs` で同梱SDKの統計送信部分のみを無効化し、推論コードとWASMは変更していません。`npm run assets` でも同じ変更を再適用します。固定バージョンの構造が一致しないときはスクリプトが失敗するため、SDK更新時は送信無効化とネットワーク検証をやり直してください。ページにも接続先を同一オリジンに制限するCSPを設定しています。[MediaPipe公式プライバシー説明](https://developers.google.com/edge/mediapipe/solutions/privacy)

描画は `requestAnimationFrame` を30または60 FPS上限に制限。認識は別タイマー条件で間引き、Workerを優先します。推論遅延中に画像を蓄積しません。リング上書き・期限切れ・停止で保存Canvasを解放し、Workerへの転送ImageBitmapは処理後にcloseします。MediaPipeのcallback外へSDK所有マスクを持ち出さず、必要なアルファだけをコピーします。カメラ切替・停止ではMediaStreamTrackと認識エンジンを破棄します。

最大20体でのメモリ量は解像度に比例します。残像本体と着色キャッシュだけで標準の横画面は約35 MiB、高画質は約51 MiBに加え、SDK/WASM・作業Canvas・録画用メモリが必要です。

## ファイル構成

```text
index.html / styles.css       UI・セーフエリア・レスポンシブ
js/app.js                    カメラ・設定・ライフサイクル・プレビュー
js/core.js                   リングバッファ・速度/静止判定・MIME判定
js/renderer.js               人物切り抜き・残像着色・合成
js/segmenter.js              Worker優先の認識制御とフォールバック
js/segmenter.worker.js       Worker内のMediaPipe推論
js/segmentation-common.js    モデル初期化・確率マスク変換
js/recorder.js               Canvas録画・端末内スロー書き出し
js/demo.js                   オリジナル合成人物のデモ
assets/icon.svg              オリジナルアイコン
vendor/mediapipe/            固定SDK 1.2.3 / WASM / ライセンス
models/                     Selfie Segmenter float16 v1
scripts/                    静的サーバー・資産再取得
tests/                      Nodeテスト・Edgeブラウザーテスト
VALIDATION.md               検証結果・実機確認の残項目
```

## 依存関係の再取得とテスト

### Windowsでの手動確認

1. `start-camera.cmd` を開き、表示された `http://localhost:8080` へEdgeまたはChromeでアクセスする。
2. 「カメラなしでデモを見る」で残像を確認。残像数1と20、カラー、間隔、寿命、発光、発動/解除を順に試す。
3. 停止して実カメラを起動。許可後、固定カメラの前で横移動や腕の動作を試す。背景や現在の人物まで色が付かないことを確認する。
4. 静止画を撮り、プレビューの「保存」でPNGを開く。数秒録画して停止し、動画の再生・保存を確認する。
5. スロー速度を0.5×に変更。「保存」が元速度であることを確認後、「スロー動画を書き出す」で低速のファイルを作成し保存する。FPSの目安も確認する。
6. 設定の30/60 FPSと軽量/標準/高画質を変更し、実測値と応答を比較する。カメラが1つしかないPCでは前後切り替えの実機確認はできない。
7. ウィンドウを縦長・横長にし、設定パネルと撮影ボタンが操作できることを確認する。終了時は画面の「停止」、サーバー側はCtrl+C。

### 自動確認

同梱ファイルがある場合は再取得不要です。再取得時だけネット接続が必要です。

```powershell
npm.cmd ci
npm.cmd run assets
npm.cmd test
npm.cmd run test:browser
```

ブラウザーテストはインストール済みMicrosoft Edgeを使用します。Playwrightブラウザーの追加ダウンロードは不要です。`playwright.config.js` の `channel` を変更すればChrome等にも切り替えられます。

追加の実人物画像検証は、Google公式テスト画像を `.qa/person.jpg` に配置した場合に実施します（Git対象外）。画像がない場合は無地画像でSDK・WASM・マスク返却のみを検証します。

```powershell
New-Item -ItemType Directory -Force .qa
Invoke-WebRequest https://storage.googleapis.com/mediapipe-assets/pose.jpg -OutFile .qa/person.jpg
npm.cmd run test:browser
```

初回の開発は、構成作成 → カメラ → 人物認識 → 人物保存 → 残像 → UI → 録画 → Safari向け機能判定 → 検証・修正 → 公開手順の順に実装しています。細かな実行結果は `VALIDATION.md` を参照してください。

## 参照した公式ドキュメント

2026-11-27にGoogle、WebKit、W3C、GitHubの公式資料を確認しました。SDKは既存版に同梱されている `@mediapipe/tasks-vision@1.2.3` を固定して使用・動作検証しています。この環境ではnpmレジストリへの接続に失敗したため、最新版であることの再確認・依存関係の再ダウンロードは行っていません。起動にネット接続やnpm installは不要です。

- [Google Image Segmenter Web / モデル / マスク仕様](https://developers.google.com/edge/mediapipe/solutions/vision/image_segmenter?tab=Web)
- [Google ImageSegmenter JavaScript API](https://developers.google.com/edge/api/mediapipe/js/tasks-vision.imagesegmenter)
- [MediaPipeの公式モデルカード](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MediaPipe%20Selfie%20Segmentation.pdf)
- [WebKit MediaRecorder API](https://webkit.org/blog/11353/)
- [WebKit Safari 18.4のWebM録画対応](https://webkit.org/blog/16574/webkit-features-in-safari-18-4/#media)：MP4専用とは決めつけず、端末で形式を判定します。
- [W3C MediaRecorder / isTypeSupported](https://www.w3.org/TR/mediastream-recording/#dom-mediarecorder-istypesupported)
- [GitHub Pagesの作成](https://docs.github.com/en/pages/getting-started-with-github-pages/creating-a-github-pages-site)
- [GitHub PagesのHTTPS](https://docs.github.com/en/pages/getting-started-with-github-pages/securing-your-github-pages-site-with-https)

この作品は個人開発のオリジナルUIです。アニメ作品・権利者の公式アプリではありません。
