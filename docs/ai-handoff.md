# AI shared handoff

最終更新: 2026-12-11  
対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`

このファイルは現在状態の引き継ぎ情報の正本。正式な優先順位は `docs/improvement-roadmap.md`、役割分担は `docs/ai-collaboration-protocol.md`、作業履歴は追記専用の `docs/ai-progress-log.md` を参照する。作業開始時はGitHubのmain・PR・CIを再取得する。

## 2026-12-11 現在の作業状態（PR #257）

- 最新main基準: `4689c61dc434103e5872251d1d3c3c993aa283c1`（PR #256 Squash Merge後）。main Run #2196 / `48777588688` はValidate・Chromium E2E・Package Extensionすべてsuccess。
- 現在の独立UI作業: 商品発見候補の照合リスク別表示優先順位と、全件照合時のカタログインデックス化。実機待ち項目は保留。
- Branch: `ui/discovery-risk-priority-display-20261211`。
- PR #257: https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/257 （Draft / Open / mergeable、base `main`、base SHA `4689c61dc434103e5872251d1d3c3c993aa283c1`）。
- 機能実装・修正commit: `578a201ca26b0b13e2498e4dfd72df85048de6d3`（表示優先順位）、`dc090f52f55c703f2d8cf94ed41605101a94cf55`（Validate静的契約更新）、`85b50a3acedfbc75f2dc5660b9f6eef9e6b59fe7`（空候補描画境界維持）。追加最適化: `c31f675870bab26ac10031876fdd27f6775f1284`（カタログ照合index API）、`739c620d29f27d9347adcc901c18a277462d520a`（List ViewModelでindexを1回再利用）、`c863ad5f3b9127a497b414a829999e3292629da5` / `54dfc16c898f196bcfcddfb4ef26ed7fafb9bde8`（差分・境界・ベンチマークテスト）、`0582ccb7c56d12b089f69894e730b4e8781557e9`（空リストindex構築回避）、`75cfa1f831ce8c0a4b1adb79336e603a94345348`（Validate契約）。
- CI記録時点のPR head: `f1911f0913544b42aff68d08f6dcfca8ae03cfcf`（共有handoff / progress記録更新前）。
- 表示順は商品コード衝突 → 名称一致 → 既存一致候補なし。同一区分内は検出順を維持。区分別件数と表示専用の注記を表示する。
- Push Run #2206 / `48788908169`: Validate / Chromium E2E / Package Extensionすべてsuccess。PR Run #2207 / `48788920429` attempt 2: Validate / Chromium E2E success、Package Extension skipped（PRイベント条件）。Node.js `v24.22.3` / npm `11.19.1`。
- インデックス最適化を含むhead `455da74f9f729d9f1890f84cf26d683492d5d880`: Push Run #2225 / `48809526650` はValidate / Chromium E2E / Package Extensionすべてsuccess。PR Run #2226 / `48809538686` はValidate / Chromium E2E success、Package Extension skipped（PRイベント条件）。
- CI benchmark（Node.js v24、200 discovery × 200 catalog、12 rounds）: indexed `47.20ms`、従来full-scan `5910.36ms`、fixture内で `125.23x`。合成データの処理時間比較であり、実機Popupの体感速度・実利用性能を保証しない。
- 初回Run #2223/#2224では境界テストのdeepStrictEqualがVM realm配列とNode realm配列のprototype差で失敗。製品コードの照合結果不一致ではなく、test assertion側を`Array.from`でNode配列に正規化。最新headのRun #2225/#2226で当該テストを含むValidateがsuccess。
- PR Run #2207 attempt 1のChromium E2Eは `test-chromium-e2e.mjs:88` の既存購入進捗パネル待機で30秒timeout。Push Run #2206は同一headでE2E success。PR側のChromium E2E jobのみattempt 2で再実行しsuccess。失敗原因は未確定で、製品コードの問題とは断定しない。
- 初回CIのValidate失敗は、旧Validate静的文字列契約と、空候補時にview utilityが不要なfixtureでも呼ばれる点。前者は新しいList ViewModel契約に更新、後者は空配列の早期returnで従来の空描画境界を維持し、最新CIで解消を確認。
- 追加最適化の方式: 既存のfindCatalogMatches / assessCatalogCandidateの結果契約は維持。候補側のURL・コード・正規化名称を一時Map indexへ1回だけ構築し、各発見候補は該当キーのrecord集合のみ評価。元カタログ順を保持し、同じ候補が複数キーに一致しても重複しない。空リストは即時return。インデックスはWeakMap内に保持し、公開オブジェクトは件数のみ。
- 受け入れ境界: 自動統合・自動登録・購入対象への追加なし。Storage・監視・通信・Variant照合・購入処理は変更しない。既存カタログ・画像・Variant ID・ログ・バックアップは変更しない。
- 次の操作: PR差分・CIの独立レビュー後、ユーザー承認を得てSquash Mergeを判断する。現時点ではDraftのまま、マージしない。

## 最新main・CI

- 最新main: `5ae5a89665ea8db01d737becd391e87537174b1f`（PR #240 P2-3計測分解 Squash Merge後）。
- PR #206〜#215はSquash Merge済み。PR #214でB002登録、PR #215でP1-2完了とP1-3残課題をロードマップへ反映。#200・#202は重複差分として未マージでクローズ。
- PR #201 merge commit: `1dc123b32741ce9ce811857878d8579af37dc61c`。
- PR #203 docs-only merge commit: `37392ccb761c5d3e3d0dbe658012fbe023ed9b79`。
- PR #204 Shopify URL utility merge commit: `b17e91e00b6accba6c8077a4fdcd2a8587efa6a8`。
- PR #214 B002 catalog merge commit: `2c4c9c42c7594cf7873ef947f632721e2c0d7f36`。catalog 113件。B002は `enabledForPurchase: false` / `status: 未確認`。Variant ID `51331910271216` はユーザー提供URL由来で、公式Product JSONとの独立照合は未確認。
- PR #215 roadmap status merge commit: `6c80d0324406dedb116621cae1a1846586abb803`。docs-only。
- PR #218 P1-3 in-flight Product JSON handoff merge commit: `1f06606427fee4fb527df3f0782af11caa2f7eab`。選択Handleだけを新generationへ移管し、in-flight Promise共有・session-bound cancel・5秒freshness guardを実装。
- main Run #1538 / run ID `48685827550`: Validate success、Chromium E2E success、Package Extension success。
- PR #214 merge後 main Run #1691 / run ID `48698382641`: Validate / Chromium E2E / Package Extensionすべてsuccess。
- PR #218 merge後 main Run #1750 / run ID `48707604776`: Validate / Chromium E2E / Package Extensionすべてsuccess。
- main ZIP artifact `Mellojoy-Quick-Purchase-0.1.7`: 149,777 bytes、artifact ID `16484376315`、SHA-256 `79fe211b15ae851062fb0b2e5612d5174119f7b3b76a46ec9c9f99881bd1aa53`。ZIP整合性検査成功、Manifest 0.1.7、`content.js` / `batch-purchase-preflight-utils.js` / `monitor-network-utils.js` / `popup-export-utils.js`同梱を確認。
- 同じmain commitに対するRun #1692 / run ID `48699453301`: 3ジョブすべてsuccess。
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
- PR #204で `shopify-url-utils.js` をmain分離済み。`parseOfficialProductHandle` / `shopifyAjaxPath` を純粋関数化。
- PR #206 / #207 / #208でmonitorable page判定、polling state machine、DOM collector adapterを分離。P1-2のContent Script監視制御・DOM collector呼び出し境界は完了。owner / generation / Abort / fetch / dispatch ownershipはContent Script側に維持。
- PR #214でB002をカタログ登録。113件。B002は未確認・購入対象外のまま維持。
- 古いPR #180（A5-1静的調査）は調査基準が古いため一括マージしない。最新mainとの差分を確認し、必要な知見だけ反映する。

### HTML重複取得・キャッシュ計測
- batch preflight内では同じhandleのProduct JSON取得Promiseを共有し、HTML fallbackも同じhandleの取得処理内にある。
- first-seen Product JSON snapshot queueとbatch preflightのin-flight重複GETはPR #218で修正。選択Handleのrequest tokenだけを新generationへ移管し、同じPromiseをpreflightと共有。選択外監視通信はAbort。sessionId / startedAt、generation、manual cancel、preflight abort、timeout、5秒freshnessをガードし、失敗時に代替GETを送らず停止する。PR #218はPush Run #1731でValidate / Chromium E2E / Package Extension success、PR Run #1732でValidate / Chromium E2E success（Package ExtensionはPR event条件でskip）。Squash Merge後のmain CI・ZIP確認待ち。
- DOM collectorのキャッシュカウンターは収集・検知統合まで接続済み。PR #192でCSV列追加済み。
- 12/9 performance JSON: 2,598 cache metric records、link/metadata cache hitsはいずれも0、cardLinkAnalysisCount / cardMetadataBuildCountは各35,009。
- 12/10 performance JSON: 2,561 records、hitsはいずれも0、analysis/buildは各35,374。分析数と生成数が一致しており、同一カードの複数対象リンクが観測されていない条件と整合。現時点でcache不具合の根拠なし。
- 同時期CSVはPR #192 merge前のexportでcache columnsなし。PR #192後の新CSVで再確認が必要。

### Product JSON画像情報
- 2026-12-10 snapshot exportは23商品・36 versions。全versionの `images` は空配列、`featuredImage` は空。raw responseは保存されていないため、過去分の欠落段階は確定できない。
- 同日のperformance JSONには14件の `product-json-snapshot` 失敗（HTTP 404）と0件の `product-json-image-audit` が記録されている。exportはPR #194 merge前のため、raw監査がないことは原因を示さない。
- PR #194で取得直後のraw field type / count / value type / host、normalized count、Background sanitize後・保存payloadのcountを同じperformance metricへ記録する監査をmain反映済み。
- Performance CSVにもraw → normalized → sanitized → storedの監査列を追加。画像URL本体は保存せず、host名のみ記録。
- PR #194 fixtureでstring URL / object URL / empty / missing fieldを検証。現行normalizerは文字列URLを保持し、object型は除外する挙動を確認したが、実際のMellojoy Product JSONがobject型かは未確認。
- main Run #1371でValidate / Chromium E2E / Package Extension success。実データでの欠落段階確定は次回の監視・Product JSON取得ログ待ち。
- 既存カタログ画像、手動割当、登録URL、Variant ID、既存バックアップ、保存済みsnapshotは変更していない。

## 次の作業順

1. P1-3: PR #193の `scripts/test-product-json-overlap.mjs` は先読みGET dispatch後のAbortと新generation preflight GETの再dispatchを確認（同一URL 2回）。PR #210は保存完了済み・5秒以内のfresh prefetchのみ引継ぎ。in-flight共有・Abort所有権移管は未実装。安全なrequest handoff設計とfixtureが次の作業。
2. P1-5: PR #194のraw → normalized → sanitized → stored監査はmain反映済み。ただし既存12/10ログはPR #194前で、snapshot GETは14件404、audit metricは0件。次回の成功Product JSON取得を含む新ログが必要。
3. P1-4: 12/9・12/10 JSONログのcache hitは両カウンター0。analysis数とmetadata build数は一致し、単一リンク/カード条件と整合。PR #192後の新CSVで列・値を再確認。
4. P1-2 AUD-005: PR #206 / #207 / #208で監視ページ判定・polling state machine・DOM collector adapterの分離完了。今回のP1-2対象は完了。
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

- P1-3: PR #193のmock再現を再確認し、既存GETのgeneration / Abort / freshness ownershipを監査。追加の重複抑止は実通信回数・在庫鮮度・キャンセル順序の契約をfixtureで証明できる範囲だけ実施。
- P1-5: 次回実利用ログでraw → normalized → sanitized → storedの件数を比較し、画像欠落原因を確定。raw応答がない過去ログから原因を推測しない。
- P1-4: 実利用ログのDOM cache hit値を確認し、0を即不具合と断定しない。


## 2026-12-11 P1-3 fresh Product JSON prefetch引継ぎ（PR #210 main反映済み）

- Branch: `fix/p1-3-reuse-fresh-product-json-prefetch`。
- START_BATCH_PURCHASEだけ `invalidateMonitorRequests({ preserveFreshProductJson: true })` を指定し、旧generationのcache entryから同一旧generation・5秒鮮度内・Product JSON objectありのentryだけを新generationへretagする。
- START_PURCHASE、owner変更、access block等の通常invalidationsは従来どおりcacheを破棄。
- snapshot保存確認後かつrequestがcurrentの場合だけprefetch cacheへ登録。保存待ち中にgenerationが変わった場合、遅延callbackはcacheを再登録しない。
- in-flight GETは引き続きAbortされるため、PR #193で再現した「dispatch済み先読みGET + 新generation preflight GET」の重複はまだ解消しない。今回は完了済みデータの再利用だけを安全に改善する。


## 2026-12-11 P1-3 in-flight Product JSON handoff（PR #218 Squash Merge済み・main CI / ZIP確認済み）

- Branch: `p1-3/inflight-product-json-handoff`。
- PR: https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/218
- Code/test head: `a12e08b8793b2483935feb506662d76fc0082a11`。Merge commit: `1f06606427fee4fb527df3f0782af11caa2f7eab`。
- Push Run #1740: Validate / Chromium E2E / Package Extensionすべてsuccess。
- PR Run #1741: Validate / Chromium E2E success、Package Extension skipped（PR event条件）。
- 選択batch candidateのHandleだけrequest gateの新generationへretag。選択外monitor requestはAbort。
- snapshot GETのin-flight Promiseをpreflightが共有し、同一HandleのProduct JSON GETを重複dispatchしない。
- sessionId / startedAtを照合し、requestの応答・snapshot保存完了時にもhandoff ownerを再確認。
- 手動キャンセルとpreflight abortを元request controllerへ伝播。owner loss / generation invalidation / timeout / failure / 5秒鮮度切れでは停止し、代替Product JSON GETを発行しない。
- 既存のVariant照合、在庫判定、5秒freshness、cart/add.js POST、cart verification、Checkout navigation、注文・決済の境界は変更なし。
- 初回Push Run #1729はtest-batch-communication fixtureに新しいinFlight map / cancel helperが不足して失敗。fixture依存を追加した最新headでRun #1740が全成功。
- 商品カタログ、画像、Variant ID、既存backup、Storage schemaは変更していない。テストはoffline mockのみ。
- `productJsonInFlightHandoffCount`を性能CSVにも出力。PR #218はCI成功・Squash Merge待ち。Merge後はmainのValidate / Chromium E2E / Package ExtensionとZIP artifactを確認する。


## 2026-12-11 PR #240 / latest main update

- 最新main: `5ae5a89665ea8db01d737becd391e87537174b1f`。PR #240 `perf: measure Product JSON and duplicate dispatch costs` をSquash Merge済み。
- PR: https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/240 。head `7c4e737e830829e8daca1fb026437c984a318bbd`、merge commit `5ae5a89665ea8db01d737becd391e87537174b1f`。
- 旧PR #237はclosed / unmerged / CI未実行だったため、旧差分をそのままmergeせず、最新mainから新branchを作成して9ファイルを再適用・再監査した。
- Product JSON fetch/retry、body read + JSON parse、snapshot build、image audit、Content→Background save round-trip、Background queue wait、Storage read/write、sanitize/merge、Background processing時間を性能ログ・CSVへ追加。
- duplicate detectionの抑止候補数・dispatch試行数を、次の実送信に集約して計測。新しいmessage typeやネットワーク要求は追加していない。
- 本文・商品URL・フォーム値は新規メトリクスへ保存しない。Chrome拡張APIから信頼できるCPU%は取得できないため、各処理時間をwork-cost proxyとして扱う。first-seenからProduct JSON開始までのp50/p95は実利用ログ待ち。
- PR Run #1989 / run ID `48737235802`: Validate / Chromium E2E success、Package Extension skipped（PR event条件）。Push Run #1988 / run ID `48737227385`: Validate / Chromium E2E / Package Extension success。
- main Run #1990 / run ID `48737528139`: Validate / Chromium E2E / Package Extensionすべてsuccess。
- main artifact `Mellojoy-Quick-Purchase-0.1.9`: artifact ID `16497661002`、153,711 bytes、SHA-256 `99d28e6b87e0f53e2e04ebd8e9053f8566223192bf0a19702a9bf6def1e69e24`。ZIP integrity PASS、54 files、Manifest V3 / version 0.1.9。`detection-dispatch-utils.js` / `popup-export-utils.js` / `content.js` / `background.js`に新しい計測列が含まれることをartifact内で確認。

### AUD-005 Popup UI boundary re-audit

- `popup-series-ui.js` / `popup-image-library-ui.js` はDOM描画専用moduleとして既に分離済み。両moduleにChrome Storage / Runtime / fetchへの直接アクセスがないことを確認。
- `test-popup-series-ui.mjs` / `test-popup-image-library-ui.mjs` があり、main Validateの該当ステップ成功。
- 残作業はシリーズ・画像割当・発見候補のStorage orchestrationと編集順序・競合の検証。UI DOM moduleを重複して分割しない。
- `validate.mjs`の検査グループ分割は未着手。検査条件・CI入口を維持した独立PRとして評価する。

### 次に進める作業（ユーザー待ちを除く）

1. AUD-005: PopupのStorage orchestrationを読み取り・書き込み・refresh順序の単位で調査し、純粋変換またはcallback境界をテスト可能な範囲だけ分離。
2. AUD-005: `validate.mjs`の独立検査グループを抽出できるか静的調査。検査条件を弱めず、既存CI順序を維持。
3. P2-2: Observer coalesce fixtureはPR #236で完了。実利用coalesce率・inspect回数・検知遅延の比較は実機ログ待ち。
4. P2-3: 処理コストの計測列はPR #240で完了。first-seen p50/p95・失敗率・検知遅延の比較は実機ログ待ち。
5. P1-3 / P1-4 / P1-5 / P1-7: handoff・DOM cache・画像形式・Checkout queue区間の実利用効果は次回ログ待ち。

### 明示的な保留

- A041公式Variant照合: 公式データ待ち。未確認・購入対象外を維持。
- AUD-002既存ログ保全: PC別バックアップ・SHA-256・復元確認のユーザーPC作業待ち。既存データは削除・追跡解除しない。
- 実機利用ログが必要な性能・Checkout・画像・handoff効果判定: ユーザーPCの最新0.1.9 build利用後まで保留。
