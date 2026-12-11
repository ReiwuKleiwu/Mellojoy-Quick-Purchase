# AI shared handoff

最終更新: 2026-12-11  
対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`

このファイルは現在状態の引き継ぎ情報の正本。正式な優先順位は `docs/improvement-roadmap.md`、役割分担は `docs/ai-collaboration-protocol.md`、作業履歴は追記専用の `docs/ai-progress-log.md` を参照する。作業開始時はGitHubのmain・PR・CIを再取得する。

## 最新main・CI

- 最新main: `919e93bfa55301eb092d6e85ea3285727230dcea`（PR #210 P1-3 completed prefetch handoff後）。
- PR #191〜#210はSquash Merge済み。#200・#202は重複差分として未マージでクローズ。PR #211はPR #210と重複のため未マージでクローズ。
- PR #201 merge commit: `1dc123b32741ce9ce811857878d8579af37dc61c`。
- PR #203 docs-only merge commit: `37392ccb761c5d3e3d0dbe658012fbe023ed9b79`。
- PR #204 Shopify URL utility merge commit: `b17e91e00b6accba6c8077a4fdcd2a8587efa6a8`。
- main Run #1648 / run ID `48696140256`: Validate / Chromium E2E / Package Extensionすべてsuccess。PR #210 main反映を確認。Artifact `Mellojoy-Quick-Purchase-0.1.7`、148,370 bytes、artifact ID `16478876262`、GitHub digest `sha256:23b542a5913e0222b2c847fe6b415fa4393b30621e0ddb1b2ed35d7a647ee1ae`。
- main Run #1538 / run ID `48685827550`: Validate success、Chromium E2E success、Package Extension success。
- main ZIP artifact: `Mellojoy-Quick-Purchase-0.1.7`、146,314 bytes、artifact ID `16473363041`、SHA-256 `bfbc3b33a045725f88524e06eed8ff7fbcd2942b877910a8bada33668532923d`。ZIP整合性検査成功、Manifest 0.1.7、`shopify-url-utils.js`同梱を確認。
- main Run #1512 / run ID `48683693709`: Validate success、Chromium E2E success、Package Extension success。
- main ZIP artifact: `Mellojoy-Quick-Purchase-0.1.7`、145,800 bytes、artifact ID `16473601545`、SHA-256 `8f765cae37e05c529ba1e5b0470e028430a349f07417e06228c6da5c2d77881d`。ZIP整合性・manifest version・popup-discovery-ui.js同梱を確認。
- PR #201で `popup-discovery-ui.js` に発見候補DOM描画・選択UIを分離。Storage read/write、候補登録・統合・削除、tombstone、画像ライブラリ更新、登録時再照合はpopup.js側に維持。
- PR #200・#202は重複作業として未マージでクローズ。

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
- PR #197で発見候補カードの表示文言・照合リスク分類をViewModel utilityへ分離しmain反映済み。
- PR #199でシリーズ候補・シリーズ画像・枝番候補・既存候補検索・新規Candidate payload生成を純粋utilityへ分離しmain反映済み。新規Candidateの `enabledForPurchase: false` を維持。
- PR #201で候補カードDOM描画・選択UIを `popup-discovery-ui.js` へ分離。UI moduleはStorage / Runtimeへ直接アクセスせず、hold / ignore / delete / link / register操作をcallback経由でpopup.jsへ返す。
- 候補の登録・統合・削除、tombstone、画像ライブラリ更新、Storage書き込み、登録時再照合はpopup.js側に維持。購入判定、prioritySlots、purchaseSession、cart / Checkout flowに変更なし。
- PR #204で `shopify-url-utils.js` をmain分離済み。`parseOfficialProductHandle` / `shopifyAjaxPath` を純粋関数化し、Content ScriptとPreflightの両方から利用。Manifest依存順・A035 URL fixture・batch communication / manual cancel fixtureを更新。main CI Run #1538の3ジョブ成功。次はContent Script監視制御とDOM collector呼び出し境界を調査する。
- 古いPR #180（A5-1静的調査）は調査基準が古いため一括マージしない。最新mainとの差分を確認し、必要な知見だけ反映する。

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

1. P1-3: PR #210 main反映済み。snapshot保存確認済み・5秒鮮度内・旧generation一致の完了済みProduct JSONだけをbatch開始時に新generationへ引き継ぐ。in-flight GETはAbort ownershipを維持してAbortするため、dispatch済み先読みGETと新generation preflight GETの重複は残る。実利用の取得回数・p50/p95・失敗率はログ待ち。
2. P1-5: PR #194でraw → normalized → sanitized → storedの画像監査をmain反映済み。過去23件の欠落原因はraw response未保存のため未確定。次回の実利用ログで段階を確定し、実データがobject形式と確認されるまではnormalizerを変更しない。
3. P1-2 AUD-005: PR #197 / #199 / #201 / #204 / #206 / #207 / #208までmain反映済み。監視ページ判定・polling state machine・DOM collector adapterの分離完了。Content Scriptはowner / generation / Abort / fetch / dispatchを保持し、collectorは抽出・Variant ID・WeakMap cache / metricsを保持する。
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


## 2026-12-11 PR #204 Shopify URL utility分離（main反映済み）

- Branch: `refactor/p1-2-shopify-url-utils-mainline`（main SHA `37392ccb761c5d3e3d0dbe658012fbe023ed9b79`から作成）。
- `extension/shopify-url-utils.js`を追加し、Shopify商品Handle解析とAjax path生成をDOM・通信・購入状態から独立。
- Content Scriptは既存の関数名を薄いwrapperとして維持。購入前照合にはwrapperを注入するため、Preflightの関数契約を変更しない。
- Shopify `routes.root` を呼び出し時に取得し、locale root対応と従来の不正root fallbackを維持。
- ValidateのURL fixtureとA035 HTTP 404 fixture、batch communication fixture、Manifest dependency testを更新。
- まだPR/CI前。差分レビューとValidate / Chromium E2E / Package Extension確認後にSquash Mergeする。購入・監視・通信の動作変更は含めない。


## PR #204 完了記録

- PR #204: https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/204 — Squash Merge済み。
- Merge commit: `b17e91e00b6accba6c8077a4fdcd2a8587efa6a8`。
- `shopify-url-utils.js`を追加し、商品Handle解析・Ajax path生成を純粋関数化。Content Scriptは互換wrapperを維持し、Preflightには従来の引数契約で注入。
- PR Run #1537: Validate success、Chromium E2E success、Package Extension skipped（PR event条件）。Push Run #1536: Validate / Chromium E2E / Package Extension success。
- main Run #1538 / `48685827550`: Validate / Chromium E2E / Package Extensionすべてsuccess。
- main artifact `Mellojoy-Quick-Purchase-0.1.7`: 146,314 bytes、artifact ID `16473363041`、SHA-256 `bfbc3b33a045725f88524e06eed8ff7fbcd2942b877910a8bada33668532923d`。ZIP整合性検査成功、Manifest 0.1.7、helper同梱確認。
- 初回PR CIで手動キャンセルfixtureが旧関数境界を参照し失敗。fixture抽出markerを新wrapper境界へ修正後、最新headのValidate / E2E成功。
- 購入・監視・通信・Storage・カタログ・画像・Variant mappingの動作変更なし。実ショップ・カート・Checkout・注文・決済通信なし。


## 2026-12-11 P1-2監視制御・DOM collector分離完了

- PR #206 monitorable page gate分離: `6ff2cb53038aac7f435e9b17db1531b9f835f458`。
- PR #207 polling state machine分離: `0e154a6abf8b07d602f0b43ca0db4f14cfc2f57e`。
- PR #208 DOM collector adapter分離: `264899375f1456dacb344987154dc44170685647`。
- PR #207 Push Run #1583 / PR Run #1584、PR #208 Push Run #1605 / PR Run #1606はsuccess。PR #208 Push RunのChromium E2Eは初回にCheckout arrival-timeout fixtureが不安定となり、E2E job単体rerunでsuccessを確認。
- main Run #1607 / `48692802976`: Validate / Chromium E2E / Package Extensionすべてsuccess。
- P1-2の今回の責務分離で実ショップ通信、cart POST、注文確定、決済は実施していない。

## 次の優先作業

- P1-3: PR #210 main反映済み。completed fresh prefetchだけ再利用し、in-flight GETはAbort ownershipを保ってAbort。in-flight duplicateを減らすには別途所有権設計が必要。取得削減量は実利用ログで確認。
- P1-5: 次回実利用ログでraw → normalized → sanitized → storedの件数を比較し、画像欠落原因を確定。raw応答がない過去ログから原因を推測しない。
- P1-4: 実利用ログのDOM cache hit値を確認し、0を即不具合と断定しない。


## 2026-12-11 P1-3 fresh Product JSON prefetch引継ぎ（PR準備中）

- Branch: `fix/p1-3-reuse-fresh-product-json-prefetch`。
- START_BATCH_PURCHASEだけ `invalidateMonitorRequests({ preserveFreshProductJson: true })` を指定し、旧generationのcache entryから同一旧generation・5秒鮮度内・Product JSON objectありのentryだけを新generationへretagする。
- START_PURCHASE、owner変更、access block等の通常invalidationsは従来どおりcacheを破棄。
- snapshot保存確認後かつrequestがcurrentの場合だけprefetch cacheへ登録。保存待ち中にgenerationが変わった場合、遅延callbackはcacheを再登録しない。
- in-flight GETは引き続きAbortされるため、PR #193で再現した「dispatch済み先読みGET + 新generation preflight GET」の重複はまだ解消しない。今回は完了済みデータの再利用だけを安全に改善する。
