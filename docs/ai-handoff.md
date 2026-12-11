# AI shared handoff

最終更新: 2026-12-11  
対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`

このファイルは現在状態の引き継ぎ情報の正本。正式な優先順位は `docs/improvement-roadmap.md`、役割分担は `docs/ai-collaboration-protocol.md`、作業履歴は追記専用の `docs/ai-progress-log.md` を参照する。作業開始時はGitHubのmain・PR・CIを再取得する。

## 最新main・CI

- 最新main: `ac67c82d61b4c6b2cc9be1cc30c72dfc71f525de`（PR #194 Squash Merge後）。
- PR #191: Squash Merge済み、merge commit `1be2d2b9906e93323f2e8426c06eb3719b5f1b9f`。main Run #1309でValidate / Chromium E2E / Package Extension success。
- PR #192: Squash Merge済み、merge commit `92d48ac635b485b04f117418213c1da319f6f758`。PR Run #1325でValidate / Chromium E2E success、Package Extension skipped（PR event条件）。
- PR #193: P1-3重複GET mock再現をSquash Merge済み、merge commit `c4cfec98dce7bb5f62e44c2d81f7cd2db01eb86a`。Run #1339でValidate / Chromium E2E / Package Extension success。
- PR #194: P1-5 Product JSON画像監査をSquash Merge済み、merge commit `ac67c82d61b4c6b2cc9be1cc30c72dfc71f525de`。Run #1369 / run ID `48678187218`でValidate / Chromium E2E / Package Extension success。
- Run #1369 artifact: `Mellojoy-Quick-Purchase-0.1.7`、143,250 bytes、artifact ID `16469939565`、SHA-256 `fb5f19359de1506d940c5678bd8d1165b44d40cf241f916fb31c5b559ca07da2`。artifactはPR #194 head `02b3368b1bde91a85e05ad677e01d1a515efdcd5`で作成され、main merge後のtreeと同一。
- P1-2作業ブランチ `refactor/p1-2-content-script-orchestration`：Popup discovery ViewModel / candidate準備を純粋utilityへ分離。PR #196 Open・CI確認待ち。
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
- Popup、DOM collector、監視制御、Background検知判断、batch preflightの主要分割がmain反映済み（PR #150〜#174、#191）。PR #196候補でPopup discovery ViewModel / candidate準備の純粋処理を分離中。
- MutationObserver・DOM scan scheduler/executorは専用モジュール化済み。残るContent Script orchestration、Background通知・ログ整形、Popup UI/Storage orchestration、Validate検査群は依存関係を調べ、小さな差分で進める。

### HTML重複取得・キャッシュ計測
- batch preflight内では同じhandleのProduct JSON取得Promiseを共有し、HTML fallbackも同じhandleの取得処理内にある。
- first-seen Product JSON snapshot queueは独立経路。`START_BATCH_PURCHASE`受信時にmonitor request gateをinvalidateして先読みGETをAbortし、その後preflightが新世代で同じhandleをGETする構造。先読みGETがdispatch済みなら、Abortされても同一URLへの2回のGET dispatchとなる。`scripts/test-product-json-overlap.mjs`で本番request gate / retry utilityを使って再現し、PR #193 / Run #1339でValidate・Chromium E2E・Package Extension success。重複抑止の実装変更はまだ行っていない。
- DOM collectorのキャッシュカウンターは収集・検知統合まで接続済み。性能CSVの6列追加はPR #192でmain反映済み。実ログで0になる条件の切り分けは未完了。

### Product JSON画像情報
- 2026-12-10の追跡Full BackupではProduct JSON snapshotsが23商品あり、全商品の `images` は0件、`featuredImage` は空。
- 保存済みスナップショットにraw responseはないため、公式応答自体に画像がなかったか、取得後の処理で失われたかは未確定。
- 現行normalizerはURL文字列を受け付ける一方、object型の画像値は `String(object)` がURLにならず除外する。object fixtureでこの挙動を確認。実際のProduct JSONの型は未確認。
- PR #194でraw field type / count / value type / host、normalized count、Backgroundでのsanitized・保存payload countを計測する機能をmain反映済み。URL本体は記録しない。CSV列・fixture testもmain反映済み。次回Product JSON取得ログでraw → normalized → stored件数を比較する。

## 次の作業順

1. P1-2 PR #196候補のPopup discovery utility差分を確認し、Validate / Chromium E2E / Package Extensionが成功したらSquash Mergeする。
2. P1-2の次候補としてContent Scriptの状態を持たない処理を調査し、MutationObserver / 1秒監視 / generation / 中断条件を維持した小さな分離を進める。
3. P1-5はPR #194で計測機能をmain反映済み。次回Product JSON取得ログでraw → normalized → sanitized → stored件数を比較し、欠落段階を特定する。
4. P1-3はPR #193でmock再現・main反映済み。重複抑止はAbort ownership / inventory freshness / generation guardを維持できる場合だけ別PRで検討する。
5. P1-4: 新CSV列を使える実ログでcache hit値を確認し、0を不具合と断定しない。
6. P2のObserver・監視通信・CPU最適化は変更前ベースラインを取得してから行う。
7. 実機確認は検知・通知・ログのみ。注文確定・本人認証・決済は自動化しない。

## ガードレール

- 商品台帳・Variant ID・画像・既存追跡データ・ローカルデータを保護する。明示的な作業範囲外の削除・上書き・再生成は禁止。
- Variant ID不一致・曖昧さ・在庫不明なら停止。類似度だけで商品を選ばない。
- 自動化はCheckout画面への遷移まで。注文確定・本人認証・決済は自動化しない。
- 購入テストはmock/fixtureのみ。実ショップのcart/add.js、Checkout、注文、決済への通信は禁止。
- force push・履歴書換えは禁止。ユーザーの継続指示に基づき、差分レビュー・必要テスト・CIが成功し、mergeableで安全性に問題がないPRはSquash Mergeしてよい。
- CIのsuccess / failure / skipped / not runを区別し、skipを成功扱いしない。
