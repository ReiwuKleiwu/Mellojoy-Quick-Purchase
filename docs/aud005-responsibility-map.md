# AUD-005 責務境界マップ（2026-12-11）

## 目的と読み方

この文書は大型ファイルの責務と外部境界を、分割前に確認するための静的な調査メモ。関数の呼び出しグラフを完全に表すものではなく、関数名・イベント登録・メッセージ文字列・Storageアクセスをソースから抽出した概要である。動的キー、間接呼び出し、実行時に組み立てるメッセージは網羅しない。

## 大型ファイルの現状

| ファイル | Git tree bytes | 主な責務 | 実行コンテキスト |
|---|---:|---|---|
| `extension/background.js` | 104,360 | 監視所有権、日次スケジューラ、purchaseSession調停、検知受付、Product JSON収集調整、Discord通知、性能・通信ログ | Extension Service Worker |
| `extension/content.js` | 63,830 | DOM収集モジュールの接続、MutationObserver、監視ポーリング、ページ比較スナップショット、Product JSON/HTML取得、Variant照合、カート投入、Checkout要求 | ISOLATED Content Script |
| `extension/dom-product-collector.js` | 8,836 | DOM商品カード特定、商品コード・名称・在庫・公式画像・Variant ID抽出 | ISOLATED Content Script |
| `extension/popup.js` | 58,650 | カタログ同期、優先枠・候補・シリーズ・画像・発見候補UI、Popup状態取得、設定・バックアップ・CSV出力操作 | Popup document |
| `scripts/validate.mjs` | 115,671 | Manifest/カタログ/購入安全条件/依存関係/コード構造の静的検証 | Node.js 24 |

## 境界一覧

### Popup

- `popup-state-utils.js`：グループ化、優先枠正規化、購入フラグ同期、購入進行表示状態、セッション解除可否・ラベルの純粋関数。
- `popup-export-utils.js`：CSV/監査データの純粋な整形。Storage読込、Blob、ダウンロードはPopup側。
- `popup-communication-ui.js`：通信ログのDOM描画。ログ配列とdocumentを受け取り、最新30件を降順で描画する。
- `popup-discovery-view-utils.js`（PR #197）：発見候補カードの表示文言・照合リスクを生成する純粋ViewModel。DOM・Storage・購入処理を持たない。
- `popup-discovery-utils.js`（PR #199）：シリーズ候補・シリーズ画像、枝番候補、既存候補検索、新規Candidate payload生成の純粋関数。DOM・Storage・runtime messageを持たない。
- `popup-discovery-ui.js`（PR #201）：発見候補カードのDOM描画・選択UI。ViewModel / candidate preparation utilityを受け取り、操作はcallbackでpopup.jsへ委譲。Storage / Runtimeを持たない。
- `popup-priority-slots-ui.js`（PR #233）：優先枠の検索・シリーズ／Variant選択・preview DOMを描画し、Storage更新はcallbackでpopup.jsへ委譲。Chrome Storage / Runtimeを持たない。
- `popup-series-ui.js`：シリーズ一覧・rename/remove UIのDOM描画。`onRename` / `onRemove` callbackを受け取り、Chrome Storage / Runtime / networkを持たない。`test-popup-series-ui.mjs`で確認。
- `popup-image-library-ui.js`：画像ライブラリ一覧・割当先選択UIのDOM描画。`onAssign` callbackを受け取り、Chrome Storage / Runtime / networkを持たない。`test-popup-image-library-ui.mjs`で確認。
- `official-thumbnail-collector.js`：公式画像収集の処理。
- 残る大きな領域：発見候補UIのStorage orchestration、シリーズ／画像割当のStorage callback orchestration、Popup全体のStorage orchestration。シリーズ・画像ライブラリのDOM描画は `popup-series-ui.js` / `popup-image-library-ui.js` へ分離済み。Storage read/write、候補更新、画像prune、登録時再照合はpopup.js側に残す。

### Content Script

- `page-state-utils.js`：ページ状態の正規化。
- `page-comparison-utils.js`：ページ別初回検知・在庫状態の連続確認。
- `detection-aggregation-utils.js`：複数ページの候補スナップショット統合。
- `dom-product-collector.js`：DOM商品カードの特定と、商品コード・商品名・在庫状態・公式画像URL・Variant IDの抽出。`content.js`から依存関数を受け取り、Storage・通信・購入処理を持たない。
- `product-identity-utils.js` / `purchase-decision-utils.js)：商品・Variant識別、購入候補選定。
- `purchase-network-utils.js` / `monitor-network-utils.js)：購入前通信と監視通信の制御。
- 残る大きな領域：監視タイマー、MutationObserver、Product JSON取得、購入進行のオーケストレーション。これらは同じIIFE内の状態を共有するため、専用の中断・世代管理テストなしに移動しない。DOM抽出は`dom-product-collector.js`へ分離済み。

### Background Service Worker

- `purchase-session-queue-utils.js)：purchaseSessionの直列更新とセッション識別。
- `cart-validation-utils.js)：カート全体の厳密照合。
- `product-json-collection-utils.js` / `product-json-snapshot-utils.js` / `product-page-html-utils.js`：商品情報収集・保存・HTML比較。
- `checkout-navigation-trace-utils.js`：URLのhost/route分類、navigation trace eventの純粋な整形、trace上限、既存diagnosticsのredaction。Backgroundからはnavigation event builderを呼び出し、purchaseSessionやChrome APIをutilityへ持ち込まない。
- 残る大きな領域：監視所有権、スケジューラ、runtime message調停、通知・ログの副作用。purchaseSession更新経路はAUD-001の直列キューに結合しているため、専用の競合テストなしに移動しない。

### Validate

- `check-js-syntax.mjs`：Git管理下のJS/MJSを列挙し、構文検査。
- `test-manifest-dependencies.mjs`：Manifest / Popup / Content Script / Service Workerの参照先と読み込み順を検証。
- `validate.mjs`：多数の静的assertをまとめた統合検証入口。次の候補は、独立した検査群を副作用のない小モジュールへ移すこと。ただし検査条件を弱めず、CI実行順を維持する。

## メッセージ境界（ソース内の静的文字列から抽出）

- Background側の主な受信・通知型：`START_BATCH_PURCHASE`、`GO_TO_CHECKOUT`、`MONITOR_OWNER_CHANGED`。旧`START_PURCHASE`単品DOM購入経路は2026-12-17に削除。旧`opening-product` sessionは`legacy-stop`で安全停止する。
- Content Script側の主な送信・受信型：`PRODUCT_DETECTIONS`、`PRODUCT_JSON_SNAPSHOT`、`PRODUCT_PAGE_HTML_SNAPSHOT`、`PURCHASE_RESULT`、`CHECKOUT_PROGRESS`、`CART_PAGE_LOADED`、`MONITOR_ACCESS_BLOCKED`、`CHECK_MONITOR_OWNER`。
- Popup側からの主な操作型：`RESET_PURCHASE_SESSION`、`RECORD_PURCHASE_OUTCOME`、`SCHEDULE_PRODUCT_JSON_COLLECTION`、`CANCEL_PRODUCT_JSON_COLLECTION`、`SAVE_DISCORD_WEBHOOK`、`TEST_DISCORD_WEBHOOK`。
- 実際の送信方向・payload・応答条件は、各ハンドラと送信元を確認する。上記一覧だけで互換性を判断しない。

## Storage / 副作用境界

- Popup：候補・優先枠・シリーズ・画像ライブラリ・発見候補・Webhook設定・性能ログ・Product JSON監査情報の読み書きと、バックアップ/エクスポート操作を担う。描画関数の外へStorageアクセスを持ち出す場合は、読み書きの順序とユーザー編集の競合をテストする。
- Content Script：購入セッション・候補スナップショット・性能診断の読み書きやruntime messageを行う。購入中断、監視世代、タブID、sessionIdの条件を保つ。
- Background：purchaseSessionは共通直列キュー経由で更新する。監視所有権・ログ・Product JSON収集状態もBackgroundが管理する。Popup/Content Scriptから直接書き込む設計へ戻さない。
- Backup / catalog：既存Storage schema、カタログ正本、画像URL、Variant mapping、バックアップ形式を変更しない。ローカルデータの削除・移行はAUD-005の対象外。

## 次の小分け順

1. Popup発見候補カードのViewModelはPR #197で分離済み。
2. シリーズ／枝番候補・既存候補検索・新規Candidate payloadはPR #199で分離済み。DOM描画・イベント結線・Storage更新はpopup.jsに残す。
3. 発見候補DOM描画はPR #201でPopup専用UI moduleへ分離。操作callback・Storage更新はpopup.js側に残す。
4. 優先枠UIはPR #233でDOM描画とStorage callbackを分離。Storage更新・日次確定解除・監視キャンセルはpopup.jsが所有する。
5. シリーズUI / 画像ライブラリUIのDOM描画も専用moduleへ分離済み。残りはStorage callback orchestrationの競合・順序を確認する。
5. Content Scriptの監視対象ページ判定をmonitor-control-utilsへ分離済み。本PRで境界テストを追加。polling state machineとDOM collector adapterもPR #207/#208で分離済み。
6. Backgroundのnavigation event整形はPR #232でutilityへ分離済み。残る通知・通信ログの整形はpurchaseSession非依存の純粋処理だけを候補にする。
7. `validate.mjs` は検査グループ単位で分割し、最終的な失敗集約とCI入口を維持する。
## 2026-12-10 Content Script DOM収集分離（PR #164）

- `dom-product-collector.js`へ商品カード特定、商品コード・名称・在庫状態・公式画像URL・Variant ID抽出を移動。
- `content.js`は従来の`collect()`呼び出し形を維持し、ページ状態・監視・購入オーケストレーションを引き続き所有する。
- Manifest V3のISOLATED / document_idleグループで、新モジュールを`content.js`より前に読み込む。
- 本番モジュールを使うオフラインDOM fixture、Manifest依存関係検証、JavaScript全ファイル構文検査、既存Validateが成功。Chromium E2Eも再実行で成功。Package Extension artifactは全ジョブ再実行で確認する。
- MutationObserver、1秒監視、Product JSON取得、カートPOST、Checkout遷移、Storage schema、カタログ・画像・Variant mappingは変更していない。

## 各PR共通の受け入れ条件

- 変更前後の既存Validate / Chromium E2Eが成功する。
- 新規モジュール専用テストとManifest/Popup読み込み順テストが成功する。
- 購入状態遷移、監視間隔、ネットワーク要求順、カートPOST、Checkout遷移条件を変更しない。
- Storage schema、ユーザーのカタログ・画像・Variant mapping・バックアップ・ログを変更/削除しない。
- CI成功と差分確認後にSquash Mergeし、mainの3ジョブとZIP artifactを確認する。


## 2026-12-11 Shopify URL utility境界（実装PR準備中）

- 新規 `extension/shopify-url-utils.js`：純粋関数として公式商品Handle解析とShopify Ajax path生成のみを担当。DOM、Storage、fetch、AbortController、purchaseSession、カートPOSTを参照しない。
- Content Script：`parseOfficialProductHandle` / `shopifyAjaxPath` の互換wrapperを保持し、現在の `window.Shopify?.routes?.root` をpath生成時にutilityへ渡す。
- Batch Preflight：既存の引数契約を維持し、Content Scriptから渡されたwrapperを使う。Preflight内にURL実装を複製しない。
- Manifest：utilityをContent Script群内でPreflight / content.jsより前にロードする。
- 受け入れ条件：A035日本語Handle・不正URL拒否・locale root・invalid root fallback・A035 404 fixture・batch communication mock・Manifest dependency test・Validate・Chromium E2E。
- 監視、Product JSON通信、generation / cancellation、在庫・Variant照合、cart/add.js POST、Checkout、Storage ownershipはこの分離PRの変更対象外。


## 2026-12-11 PR #204 Shopify URL utility分離（main反映済み）

- `extension/shopify-url-utils.js`：公式商品Handle解析とShopify Ajax path生成のみ。DOM、Storage、fetch、AbortController、purchaseSession、カートPOSTなし。
- Content Script：既存関数名のwrapperを維持し、Shopify `routes.root`を呼び出し時にutilityへ渡す。
- Batch Preflight：既存引数契約を維持し、Content Scriptからwrapperを受け取る。
- Manifest：utilityをPreflight / content.jsより前にロード。
- PR #204 merge commit `b17e91e00b6accba6c8077a4fdcd2a8587efa6a8`。PR Validate / Chromium E2E成功、main Run #1538の3ジョブ成功。
- Artifact `Mellojoy-Quick-Purchase-0.1.7` 146,314 bytes、SHA-256 `bfbc3b33a045725f88524e06eed8ff7fbcd2942b877910a8bada33668532923d`、ZIP test成功。
- 次の責務分離候補はContent Script監視制御／DOM collector呼び出し境界。monitor interval、MutationObserver、generation、Abort、購入状態所有権は維持。


## 2026-12-11 Content Script監視ページ判定の分離（PR #206 main反映済み）

- `isMonitorablePage(pathname, sessionStatus)` を `monitor-control-utils.js` に集約し、Content Scriptの監視リクエスト判定とpolling gateから参照。
- Topは監視対象、商品ページは `opening-product` のみ対象。collection / checkout / idleの商品ページは対象外。
- `test-monitor-control-utils.mjs` に5つの境界条件を追加。
- timer、MutationObserver、generation / Abort、fetch、dispatch、購入処理、cart POST、Checkout、Storage schemaは変更しない。
- 静的な依存・副作用調査は `docs/aud005-content-monitor-boundary-investigation-2026-12-11.md` を参照。


## 2026-12-11 polling state machine調査（PR #207 main反映済み）

- monitor-polling-state-utils.jsはpoll channelのin-flight / nextAt / failureCount遷移のみ所有する。
- owner、generation、Abort、fetch、response policy、DOMParser、dispatchはcontent.js側に維持する。
- dom-scan-executor.jsのページ適格性判定をmonitor-control-utilsへ注入し、判定ロジックの二重化を解消する。
- 次の独立PR候補はDOM collector adapter。visible / buttonTextの購入側利用とVariant ID parserの共有契約を維持する。


## 2026-12-11 DOM collector adapter調査（PR #208 main反映済み）

- dom-product-collector.jsは商品カード・商品ページからの抽出、Variant ID解析、WeakMap cache / metricsを所有する。
- dom-product-collector-adapter.jsはregex、可視性・ボタン文言関数、公式画像URL allowlist、origin、document、CSS.escapeを束ねる。
- visible / buttonTextはCheckout・購入handlerの共通依存なのでContent Scriptに残し、adapterへ注入する。Variant ID parserのcollector exportも維持する。


## P1-2監視制御・collector責務分離完了（2026-12-11）

- PR #206: monitorable page判定をmonitor-control-utilsへ集約。
- PR #207: poll channelのin-flight / nextAt / failureCountをmonitor-polling-state-utilsへ分離。request gate / Abort / fetch / owner / dispatchはContent Scriptに維持。
- PR #208: DOM collector環境設定をdom-product-collector-adapterへ分離。DOM抽出・Variant ID parser・WeakMap cache / metricsはcollector本体に維持。
- main Run #1607のValidate / Chromium E2E / Package Extensionはすべてsuccess。


## 2026-12-11 Popup series / image UI boundary re-audit

- `popup-series-ui.js` (2,164 bytes) and `popup-image-library-ui.js` (2,561 bytes) render DOM and delegate mutations through callbacks. Source inspection confirms neither module directly accesses Chrome Storage, Runtime messaging, or network APIs.
- `popup.js` remains the owner of storage reads/writes, candidate mutation, assigned-image pruning, and popup refresh. Future extraction should isolate this orchestration only with ordering/concurrency fixtures; do not move Storage ownership into UI modules.
- Current tracked source sizes: background.js 104,360 bytes; content.js 63,830 bytes; popup.js 58,650 bytes; validate.mjs 115,671 bytes. These are Git tree byte sizes at main `5ae5a89665ea8db01d737becd391e87537174b1f`.
