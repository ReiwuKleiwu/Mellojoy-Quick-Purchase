# AI shared handoff

最終更新: 2026-12-11  
対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`

このファイルは現在状態の引き継ぎ情報の正本。正式な優先順位は `docs/improvement-roadmap.md`、役割分担は `docs/ai-collaboration-protocol.md`、作業履歴は追記専用の `docs/ai-progress-log.md` を参照する。作業開始時はGitHubのmain・PR・CIを再取得する。

## 最新main・CI

- 最新main: `92d48ac635b485b04f117418213c1da319f6f758`（PR #192 Squash Merge後）。
- PR #191はSquash Merge済み。merge commit: `1be2d2b9906e93323f2e842c06eb3719b5f1b9f`。main Run #1309でValidate / Chromium E2E / Package Extension success。
- PR #192「性能CSVにDOMキャッシュ計測値を追加」はSquash Merge済み。merge commit: `92d48ac635b485b04f117418213c1da319f6f758`。PR最新head Run #1325でValidate / Chromium E2E success、Package Extension skipped（PR event条件）。このmerge commitに紐づくpush runは取得時点で未確認。次のmain CI runで3ジョブとZIPを確認する。
- PR #193「Product JSON先読みと購入前照合の重複GETをモック再現」はOpen / 未マージ。PR Run #1334: Validate success、Chromium E2E success、Package Extension skipped。最新のroadmap/progress記録を同PRへ追記したため、更新後headのCI再確認が必要。

## P0の現在状態

### A041 Variant照合
- 不一致時の停止と、mocked startBatchPurchaseでcart/add.js POST 0件を確認する回帰テストはmain反映済み（PR #183/#184）。
- A041の公式Product JSON全Variant照合はユーザー指示により一時保留。
- 商品台帳・Variant ID・URL・画像は変更しない。A041は `未確認` / 購入対象外を維持する。

### Checkout計測・ログ保護
- PR #186: nullと実測0msの分離をmain反映済み。
- PR #187: Checkout URL / session識別情報の新規ログ保存・バックアップ出力をredactする修正をmain反映済み。
- ただし既存公開Full Backup `review-upload/mellojoy-full-backup-2026-12-10T03-25-36-871Z.json` にCheckoutの `senderRoute` pathが2件残る。ユーザーのPC別コピー・SHA-256確認と対応判断が必要。既存ファイル削除、追跡解除、履歴書換えは行わない。

### PR #174のpreflight分離
- 古いPR #174は未検証のまま扱わない。
- 現行mainにはPR #191の `batch-purchase-preflight-utils.js` 分離が反映済み。PR #191では読み取り専用preflight、POST位置、Variant・在庫照合、キャンセル・generation guardを再確認し、main Run #1309の3ジョブ成功を確認済み。

## P1の現在状態

### AUD-002 既存追跡データ保全
- PC上の独立バックアップ、ファイル名・サイズ・SHA-256比較、復元確認が未完了。ユーザー操作待ち。
- 完了前に既存追跡データの削除・追跡解除・Git履歴変更を行わない。

### AUD-005 責務分離
- Popup、DOM collector、監視制御、Background検知判断、batch preflightの主要分割がmain反映済み（PR #150〜#174、#191）。
- MutationObserver・DOM scan scheduler/executorは専用モジュール化済み。残るContent Script orchestration、Background通知・ログ整形、Popup UI/Storage orchestration、Validate検査群は依存関係を調べ、小さな差分で進める。

### HTML重複取得・キャッシュ計測
- batch preflight内では同じhandleのProduct JSON取得Promiseを共有し、HTML fallbackも同じhandleの取得処理内にある。
- first-seen Product JSON snapshot queueは独立経路。`START_BATCH_PURCHASE`受信時にmonitor request gateをinvalidateして先読みGETをAbortし、その後preflightが新世代で同じhandleをGETする構造。先読みGETがdispatch済みなら、Abortされても同一URLへの2回のGET dispatchとなる。`scripts/test-product-json-overlap.mjs`で本番request gate / retry utilityを使って再現し、PR #193 / Run #1339でValidate・Chromium E2E・Package Extension success。重複抑止の実装変更はまだ行っていない。
- DOM collectorのキャッシュカウンターは収集・検知統合まで接続済み。性能CSVの6列追加はPR #192でmain反映済み。実ログで0になる条件の切り分けは未完了。

### Product JSON画像情報
- 2026-12-10の追跡Full BackupではProduct JSON snapshotsが23商品あり、全商品の `images` は0件、`featuredImage` は空。
- 保存済みスナップショットにraw responseはないため、公式応答自体に画像がなかったか、取得後の処理で失われたかは未確定。
- 現行normalizerはURL文字列を受け付ける一方、object型の画像値は `String(object)` がURLにならず除外する。object fixtureでこの挙動を確認。実際のProduct JSONの型は未確認。
- PR #194候補でraw field type / count / value type / host、normalized count、Backgroundでのsanitized・保存payload countを計測し、同じperformance metricへまとめる変更を追加。URL本体は記録しない。CSV列・fixture testを追加。CI結果待ち。

## 次の作業順

1. PR #194の最新head CIを確認し、差分・raw URL非保存・既存画像非変更を独立レビューする。
2. PR #194をSquash Merge後、実ログでraw → normalized → sanitized → storedの件数を比較し、画像欠落段階を特定する。
3. P1-3はPR #193でmock再現・main反映済み。重複抑止はAbort ownership / inventory freshness / generation guardを維持できる場合だけ別PRで検討する。
4. P1-4: 新CSV列を使える実ログでcache hit値を確認し、0を不具合と断定しない。
5. AUD-005残作業を責務マップに沿って小さく分離する。
6. P2のObserver・監視通信・CPU最適化は変更前ベースラインを取得してから行う。
7. 実機確認は検知・通知・ログのみ。注文確定・本人認証・決済は自動化しない。

## ガードレール

- 商品台帳・Variant ID・画像・既存追跡データ・ローカルデータを保護する。明示的な作業範囲外の削除・上書き・再生成は禁止。
- Variant ID不一致・曖昧さ・在庫不明なら停止。類似度だけで商品を選ばない。
- 自動化はCheckout画面への遷移まで。注文確定・本人認証・決済は自動化しない。
- 購入テストはmock/fixtureのみ。実ショップのcart/add.js、Checkout、注文、決済への通信は禁止。
- force push・履歴書換えは禁止。ユーザーの継続指示に基づき、差分レビュー・必要テスト・CIが成功し、mergeableで安全性に問題がないPRはSquash Mergeしてよい。
- CIのsuccess / failure / skipped / not runを区別し、skipを成功扱いしない。
