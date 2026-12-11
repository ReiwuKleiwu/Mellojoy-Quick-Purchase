# AI shared handoff

最終更新: 2026-12-11  
対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`

このファイルは現在状態の引き継ぎ情報の正本。正式な優先順位は `docs/improvement-roadmap.md`、役割分担は `docs/ai-collaboration-protocol.md`、作業履歴は追記専用の `docs/ai-progress-log.md` を参照する。作業開始時はGitHubのmain・PR・CIを再取得する。

## 最新main・CI

- 最新main: `c74e91272f058419e05068a8670bcec12bdb2ecb`（PR #197 Popup discovery ViewModel分離後）。
- PR #191〜#197はSquash Merge済み。PR #194はProduct JSON画像監査、PR #195はそのマージ結果と進捗の文書更新、PR #197はPopup discovery card ViewModel分離。
- PR #197 merge commit: `c74e91272f058419e05068a8670bcec12bdb2ecb`。
- Run #1438 / run ID `48680899161`: Validate / Chromium E2E / Package Extension success。
- Run #1438 ZIP artifact: `Mellojoy-Quick-Purchase-0.1.7`、143,966 bytes、artifact ID `16470574726`、SHA-256 `9270e4b39e190e669a802ab846a594239872fb05bfe4016113a3915e6b787496`。artifact headはPR #197 merge commitと同一tree。
- PR #199 Open：PR #197のViewModelを維持したまま、シリーズ候補・枝番候補・既存候補検索・新規Candidate payload生成を別utilityへ分離。DOM描画・Storage更新はpopup.jsに保持。Run #1458 / #1459で最新head CI実行中。PR #196 / #198は未マージのままクローズ済み。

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
- PR #197で発見候補カードの表示文言・照合リスク分類を、Storage / DOM / 購入処理を持たないViewModel utilityへ抽出しmain反映済み。
- PR #199候補でシリーズ候補・枝番候補・既存候補検索・新規Candidate payload生成を純粋utilityへ分離中。DOM描画・Storage更新・登録時再照合はpopup.js側に保持。
- 次はカードDOM描画のみをPopup専用UI moduleへ抽出し、操作callback・Storage更新はpopup.js側に残す。
- 古いPR #180（A5-1静的調査）は調査基準が古いため一括マージしない。最新mainとの差分を確認し、必要な知見だけ反映する。
- 残るContent Script orchestration、Background通知・ログ整形、Popup UI/Storage orchestration、Validate検査群は依存関係を調べ、小さなPRで進める。

### HTML重複取得・キャッシュ計測
- batch preflight内では同じhandleのProduct JSON取得Promiseを共有し、HTML fallbackも同じhandleの取得処理内にある。
- first-seen Product JSON snapshot queueは独立経路。`START_BATCH_PURCHASE`受信時にmonitor request gateをinvalidateして先読みGETをAbortし、その後preflightが新世代で同じhandleをGETする構造。先読みGETがdispatch済みなら、Abortされても同一URLへの2回のGET dispatchとなる。`scripts/test-product-json-overlap.mjs`で本番request gate / retry utilityを使って再現し、PR #193 / Run #1339でValidate・Chromium E2E・Package Extension success。重複抑止の実装変更はまだ行っていない。
- DOM collectorのキャッシュカウンターは収集・検知統合まで接続済み。性能CSVの6列追加はPR #192でmain反映済み。実ログで0になる条件の切り分けは未完了。

### Product JSON画像情報
- 2026-12-10の追跡Full BackupではProduct JSON snapshotsが23商品あり、全商品の `images` は0件、`featuredImage` は空。raw responseは保存されていないため、過去23件の欠落段階は確定できない。
- PR #194で取得直後のraw field type / count / value type / host、normalized count、Background sanitize後・保存payloadのcountを同じperformance metricへ記録する監査をmain反映済み。
- Performance CSVにもraw → normalized → sanitized → storedの監査列を追加。画像URL本体は保存せず、host名のみ記録。
- PR #194 fixtureでstring URL / object URL / empty / missing fieldを検証。現行normalizerは文字列URLを保持し、object型は除外する挙動を確認したが、実際のMellojoy Product JSONがobject型かは未確認。
- main Run #1371でValidate / Chromium E2E / Package Extension success。実データでの欠落段階確定は次回の監視・Product JSON取得ログ待ち。
- 既存カタログ画像、手動割当、登録URL、Variant ID、既存バックアップ、保存済みsnapshotは変更していない。

## 次の作業順

1. P1-5: 画像監査計測はmain反映済み。次回の実利用ログでraw / normalized / sanitized / stored画像件数を比較し、実際の欠落段階を確定する。実データがobject形式と確認されるまではnormalizerを変更しない。
2. P1-2 AUD-005: PR #197の最新head CIと差分を確認し、安全ならSquash Merge。その後、Popup discovery cardのDOM描画だけを専用UI moduleへ抽出し、操作callback・Storage更新・商品登録処理はpopup.js側に残す。
3. P1-3重複GETはPR #193で再現・main反映済み。重複抑止はAbort ownership / inventory freshness / generation guardを維持できる場合だけ別PRで検討する。
4. P1-4: 新CSV列を使える実ログでDOM cache hit値を確認し、0を不具合と断定しない。
5. AUD-002のPC別バックアップ・SHA-256・復元確認はユーザーのPC操作待ち。既存追跡データを先に削除・追跡解除しない。
6. P2のObserver・監視通信・CPU最適化は変更前ベースラインを取得してから行う。
7. 実機確認は検知・通知・ログのみ。注文確定・本人認証・決済は自動化しない。

## ガードレール

- 商品台帳・Variant ID・画像・既存追跡データ・ローカルデータを保護する。明示的な作業範囲外の削除・上書き・再生成は禁止。
- Variant ID不一致・曖昧さ・在庫不明なら停止。類似度だけで商品を選ばない。
- 自動化はCheckout画面への遷移まで。注文確定・本人認証・決済は自動化しない。
- 購入テストはmock/fixtureのみ。実ショップのcart/add.js、Checkout、注文、決済への通信は禁止。
- force push・履歴書換えは禁止。ユーザーの継続指示に基づき、差分レビュー・必要テスト・CIが成功し、mergeableで安全性に問題がないPRはSquash Mergeしてよい。
- CIのsuccess / failure / skipped / not runを区別し、skipを成功扱いしない。
