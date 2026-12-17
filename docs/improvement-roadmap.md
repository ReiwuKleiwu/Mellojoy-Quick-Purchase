# Mellojoy Quick Purchase — 統合改善ロードマップ

更新日: 2026-12-17  
正本: このファイルを唯一の実装優先順位・進行管理の正本とする。個別監査レポートやフェーズ別資料は根拠・詳細仕様として参照し、優先順位が異なる場合は本書を優先する。

## 2026-12-17 リポジトリ全体再監査 — 最新状態

- 再監査開始時main SHA: `25eb2706c6c2e546c8908e4199dacf95dc3cd72f`、tree 296 entries、extension/package version 0.1.17。
- 修正ブランチ: `audit/repo-wide-hardening-current-20261217`。sender boundary、Product URL / image URL allowlist、Actions checkout credential無効化、Actions SHA pinning、Playwright cache key整合、ドキュメント更新を実装中。Manifest / package / lock versionは0.1.18。
- P0-D / P0-E / P0-Fはmain反映済み。商品identity / exact Variant ID / fresh availability / empty Cart / one Cart Add / uncertainty lock / full Cart read-backは維持。
- 監査詳細: [repository-audit-2026-12-17.md](repository-audit-2026-12-17.md)。公開データ棚卸し: [review-upload-inventory-2026-12-17.md](review-upload-inventory-2026-12-17.md)。

## 統合優先順位（2026-12-17再監査）

| 優先 | 項目 | 状態 | 次の対応 |
|---|---|---|---|
| P0 | Public repository内のreview-uploadユーザーデータ / Checkout URL露出 | **Owner判断待ち** | 35 tracked files / 52,570,311 bytes。12/10 Full BackupにCheckout URL 2件。URL失効確認、Private化または履歴scrubの方針を決める。承認前に削除・履歴rewriteしない |
| P1 | Background特権message sender authorization | **PR #370 CI全件成功・Squash Merge待ち** | 特権messageを正確なPopup URLに限定し、別extension / website / content script / tab senderを拒否 |
| P1 | Product URL / image URL trust boundary | **PR #370 CI全件成功** | 全Popup表示sink、Discovery登録、Thumbnail collectorでHTTPS・公式host・pathを検証 |
| P1 | GitHub Actions token / checkout credential / SHA pinning | **修正ブランチ実装済み・CI待ち** | least privilege、persist-credentials:false、commit SHA pinning、Dependabotで更新追跡 |
| P1 | main branch protection / required checks | **Owner設定待ち** | mainはprotected=false。PR必須、Validate / Chromium / Windows / CodeQLをrequiredにする |
| P1 | 実サイトのprefetch reuse / 404 recovery / detection→Checkout latency | **許可監視窓で実測待ち** | 実サイトアクセスは明示許可された時間だけ。1,000ms達成を未検証のまま主張しない |
| P2 | Playwright cache key 1.57.0 → 1.66.0 | **修正ブランチで同期済み・CI待ち** | lockfileのPlaywright 1.66.0とCI cache keyを一致させる |
| P2 | README / handoff / roadmap / test-plan整合性 | **修正ブランチで同期中** | current SHA・version・114-record test・security境界を統一 |
| P2 | review-uploadの重複CSV | **確認待ち** | 2ファイルは同一blob SHA。ユーザー元データ保全のため削除しない |
| P2 | 古いPR #357 / #257 / #259 | **再検証待ち** | #357はZ085 child Variant未確定、#257はstale UI差分、#259はold baseline。最新mainで再検証するまでmergeしない |
| P3 | 旧互換script alias / 歴史資料 | **維持** | 113→114移行の履歴・互換aliasは利用影響を確認するまで保持 |

## 監査時点のCI証拠（main 0.1.17）

- Validate / Chromium E2E / Package Extension Run ID `49987922201`: success。
- Windows Chrome for Testing Run ID `49987922174`: success。
- CodeQL Run ID `49987922156`: success。
- `npm audit --audit-level=high`: Validate内success。
- Official Product JSON audit: skipped。skipは成功扱いではない。
- PR #370 runtime code commit `aac985a171a7a85d8b4feb2bca5d035cb5ef46c8`、docs-only follow-up head `59c7a3dc1071c080deca56e953d3aa56560e0580`。最終docs headでValidate / Chromium / Package Run ID `49994375595`、Windows Run ID `49994375576`、CodeQL Run ID `49994375613`すべてsuccess。Official Product JSON auditはskip。Squash Merge可能。

## 統合ルール

- 商品コード・Handle・商品名・exact Variant ID・available=true・空Cart baseline・Cart全体read-backの安全条件を緩和しない。
- Cart Addは一回のみ。結果不明時に再POSTしない。
- 実サイトの監視・Product JSON・Cart / Checkout通信は、ユーザーが明示的に許可した時間帯だけ実施する。
- 注文確定・決済は自動化しない。
- review-upload、商品カタログ、画像、Variant ID、バックアップはユーザー承認なしに削除・上書きしない。

---

## 1. 目的と完了条件

商品検知から、商品・Variantの厳密な照合、在庫確認、カート全体検証、Checkout画面到達までを、安全性・速度・再現性を保って実行できるChrome拡張機能にする。注文確定・決済は自動化しない。

最終的な受け入れ条件:

- ユーザーが明示選択した最大3商品だけを購入対象にする。新商品候補を自動で希望枠へ追加しない。
- 商品コード・登録名・公式商品名・Handle・URL・Variant IDの整合性を確認し、類似度だけで別商品を選ばない。
- 選択Variantの公式在庫が `available === true` で、在庫情報が規定の鮮度内の場合だけ購入候補にする。不一致・不明・古い情報は停止する。
- カート追加後に公式カート全体の商品・Variant ID・数量を照合し、期待値と一致しなければCheckoutへ進まない。
- Checkout画面到達を自動処理の終点とし、注文内容の最終確認・本人認証・注文確定・決済はユーザーが行う。
- 監視・通信・計測はサイトへの負荷を抑え、正規の待機列・購入制限・アクセス制御を回避しない。
- カタログ・画像・Variant mapping・希望枠・設定・ログ等の既存データをアップデートで失わない。
- 実装、テスト、CI、差分レビュー、main成果物の確認が揃った項目だけを完了にする。

## 2. 優先順位サマリー

| 優先 | 項目 | 状態 | 次のアクション |
|---|---|---|---|
| P0-A | 同一タブCart read-back | 完了（PR #343 main反映・PR/main/Windows CI成功） | 実サイトでの短縮効果は許可監視窓で測定。Cart read-backと全安全照合は維持 |
| P0-B | Cart read-back〜Checkout dispatch工程別計測 | 完了（PR #345 main反映・PR/main/Windows CI成功） | Background queue待ち・read-back・検証・Storage read/write・Checkout dispatchを同一sessionで記録し、mock E2E / CSVを検証 |
| P0-C | 1 / 2 / 3商品別の1,000ms benchmark整合 | 完了（PR #347 main反映・PR/main/Windows CI成功） | 1 / 2 / 3商品別p50 / p95 / maxとnetwork/internal分解を維持し、実利用ログとmock値を混同しない |
| P0 | 商品検知→Checkout画面到達の1,000ms挑戦目標 | 継続KPI | 外部通信・Shopify応答・queueと拡張機能内処理を分離し、同条件p50 / p95 / maxで評価。保証値にしない |
| P0 | Checkout到達→準備完了・14分51秒区間の原因切り分け | 計測基盤あり／実利用ログで原因確定待ち | queue / access challenge / hydration / observerを同一sessionで照合。正規の待機を迂回しない |
| P0-D | 検知後Product JSON handoffのセッション遷移競合 | main反映済み（PR #359統合）・Validate / Chromium E2E / Package Extension / Windows E2E success | Backgroundがadding-to-cartを保存した直後でも、対象候補・同一session・ownerを検証して検知後GETを維持・handoffする。無関係通信は引き続き破棄 |
| P0-E | 公開直後404の限定再取得・候補単位の失敗分離 | main反映済み（PR #360統合）・Validate / Chromium E2E / Package Extension / Windows E2E success | bounded retry/backoffと候補単位のunresolved分類。404を不存在と断定せず、他の独立した確認済み候補を止めない |
| P0-F | 後続priority候補の再評価 | main反映済み（PR #361統合）・Validate / Chromium E2E / Package Extension / Windows E2E success | Cart Add POST前・uncertainty lock未取得の安全な状態に限り、後続候補を同一処理へ合流または再評価。POST後の再送・session再開は禁止 |
| P1 | Product JSON / Cart / Checkoutの不要通信・重複処理監査 | PR #352 / #355 / #356 main反映・CI成功。ただし12/17実機ログでprefetch reuse 0、fallback計測0 | P0-D〜F修正後、許可監視窓でGET数・reuse / fallback数・検知→JSON開始・検知→Checkout到達を同条件比較 |
| P1 | 監視障害からの復旧・検知完全性 | PR #340 / #341 main反映済み | HTTP 5xx recovery、monitor gap、復旧後catch-upを実利用ログで確認 |
| P1 | 公式Product JSON不足情報・Variant mapping監査 | 実PC snapshot待ち | 公式根拠が揃った場合のみcatalog補完。A041・曖昧IDは停止維持 |
| P2 | Page Bridge / Checkout Observer負荷改善 | mock最適化・計測基盤あり | 実利用でCPU代理指標・検知遅延を比較し、購入経路P0を阻害しない範囲で実施 |

**進行ルール:** P0-A / P0-B / P0-Cは完了済み。2026-12-17の実機ログで新たに判明したP0-D → P0-E → P0-Fを最優先で実装・検証する。商品identity / Variant / latest available / 空Cart / Cart read-back等の安全条件は緩和せず、待ち時間・handoff・再取得・候補再評価だけを改善する。実サイト通信はユーザーが許可した時間帯のみ、注文確定・決済は実行しない。

### P0-D〜P0-F — 2026-12-17実機ログで判明した発売直後の停止要因（最優先）

**監査資料:** [`docs/runtime-log-analysis-2026-12-17.md`](runtime-log-analysis-2026-12-17.md)。対象は12/17のperformance JSON / CSV / Full Backup。実サイトへの追加アクセスは行わず、保存済みログとmainコードを照合した。

**確認された事実:**
- A040 / A041は12:00:04頃に検知。post-detection Product JSON prefetchは12:00:04.438頃にAbortError。購入用JSON取得は404、商品ページHTML代替も404となり、12:00:06.472頃に停止。
- Z095-1は12:00:08.100頃に後続検知されたが、先行バッチ停止後に購入再評価された記録はない。
- Full BackupにはA040 / A041 / Z095-1のProduct JSON snapshotが12:00:44台に保存され、3商品の選択Variantはavailable=true、保存済みVariant IDとも一致。
- 先行取得hit 0、in-flight handoff 0、overlap 0ms、fallback count 0。よって今回の高速化は実利用上成立していない。
- Homepage 224 / Collection 216のHTML pollは全件HTTP 200、HTTP 5xxは0。JSON/HTMLの404が直接停止原因であり、監視全体のHTTP 500停止ではない。

**P0-D: handoffのsession transition race（PR #359実装中）**
- PR #359では、BackgroundからContentへ保存済みbatch sessionの最小識別情報を渡し、同一session / official homepage / tab / selected code / Handleの一致時だけ遷移中の先行GETを継続する修正を実装。PR #359の最新Run #3905 / #3906でValidate / Chromium E2E / Package Extensionすべてsuccess。Windows Chrome for Testingは未実施であり、main未反映。
- main `background.js`は購入sessionを`adding-to-cart`としてStorageへ保存してから`START_BATCH_PURCHASE`をContent Scriptへ送る。
- main `content.js`の先行GET有効性判定はhandoff前に`purchaseSession.status === "idle"`を要求する。Backgroundの保存が先に完了すると、handoff messageを受け取る前に進行中GETが無効化され、AbortErrorになり得る。
- handoff後は`purchaseBusy` / `activeBatchPurchase` / sessionId / startedAtを要求するため、前後の状態遷移を安全に橋渡しする明示的なtransition authorizationが必要。
- 修正は、同一公式origin・homepage・monitor owner・enabled・not detection-onlyに加え、保存済みbatch sessionの候補コード/Handle・sessionId・startedAt・tab ownershipが一致する場合だけtransition中GETを継続させる。無関係なsession、候補外Handle、検知前GET、古いgenerationは拒否する。
- pending requestのresponse到着がBackground保存〜message配送の間に発生するケース、message受信前後、cancel/owner changeをmockで検証する。

**P0-E: 404を短時間で失敗確定する問題**
- 現状のpost-detection GETは404を最大2 attempts・350ms retry delayで処理し、その後HTML fallbackへ移る。今回のJSON/HTMLは初期時点で404だったが、後続snapshotは取得成功している。
- 404は商品不存在と同義にせず、発売直後の公開反映遅延としてbounded retry/backoffで再確認する。再取得は選択済み最大3候補・公式Handleのみとし、監視負荷を制限する。
- 再取得上限/時間窓を超えた候補は`unresolved`として当該候補だけを除外。別候補のidentity・最新在庫確認が独立して成功した場合は継続可能とする。HTML fallbackは診断・既存仕様に沿って使用し、404を成功扱いしない。
- timeout / 429 / 5xx / abort / permanent 4xxを区別し、retryable statusだけ再試行。Cart Add POSTの再送とは完全に分離し、POSTは既存どおり1回のみ。

**P0-F: 後続候補の再評価（PR #361実装中）**
- Content Scriptは全候補がretry-safe preflight failureで、Cart Add未実行、手動キャンセル・AbortErrorなしの場合だけretry flagを付ける。Backgroundは候補コード別failureKindを再検証し、uncertainty lockがない場合だけ保存。
- 停止sessionと同じowner tab、同じ有効監視窓、最大2回の再評価に限定。累積attempted codeを保持し、既に試行した候補は再評価から除外する。
- Cart Add開始後・結果不明・uncertainty lockあり・identity mismatch・stale inventory・manual cancel・owner lossでは再評価しない。POST再送は行わない。
- 後続検知候補をpriority order・max 3・明示登録済みslotに限って統合する。新候補のProduct JSON prefetchはretryable stopped session中から開始し、Background再評価と並列化する。
- 再評価はCart Add POST開始前、uncertainty lock claim前に限る。POST開始後・結果不明・lock保持中は新しい候補を投入せず、session再開・POST再送をしない。
- 先行候補のpreflight失敗だけでバッチ全体を即時終了せず、候補単位で`verified / sold-out / unresolved / identity-mismatch`を分類。独立したverified候補のみを一括POST対象とする。曖昧な候補は決して代替選択しない。
- 既存sessionの安全な更新または未POST終了後の新規評価について、session/tab/generation/owner lockと重複実行防止を設計・テストする。後続候補を待つために常時待機時間を増やさず、検知後GETはdetection settleと並列に開始する。

**商品検査の厳格さについての決定:**
- 厳格な商品名・商品コード・Handle・登録Variant ID・選択Variant `available === true`・空Cart baseline・Cart全体read-backは維持する。
- これらの検査条件を緩める変更は行わない。今回の停止はidentity mismatchではなく、検査用JSONの取得前段階のAbortError / 404で発生した。
- Product JSONが取得できない候補は検査を省略して通過させず、再取得・unresolved分類へ送る。

**完了条件:**
1. 先行GETがsession `idle → adding-to-cart`遷移の前後で中断せず、同一sessionへ安全にhandoffできる。
2. hit / in-flight handoff / fallback / abort reason / JSON 404 retry回数を正しく計測し、fallback 0と誤記しない。
3. 初回404→後続200、404継続、timeout、abort、429/5xxをfixtureで検証。
4. A040/A041失敗後にZ095-1等の後続候補が検知されたケースで、POST前なら再評価される。
5. 同一Handle dedupe、最大3候補、優先順位、最新JSON、厳格Variant ID、available=true、空Cart、Cart read-back、uncertainty lock、Cart Add一回を回帰テスト。
6. Validate / Chromium E2E / Package Extension / Windows Chrome for Testing成功。実サイト効果は別途許可監視窓で測定。


### P1. 公式Product JSON不足情報のコード別補完

**PR #300適用前のmain baseline（2026-12-12保存済みデータ）:**
- カタログ113レコードのうち購入候補leafは102件、親seriesは11件。
- 保存済み公式Product JSON snapshotは9商品・9 versions。含まれるVariantは16件。
- 102 leaf中、登録Variant IDあり21件／なし81件、公式商品URLあり15件／なし87件、officialTitleあり15件／なし87件（不足項目は重複する）。
- snapshot内のVariant IDと登録Variant IDが一致する候補は7件。登録Variant IDがsnapshotに見つからない候補は14件。後者のうち9件は登録Variant IDと公式URLを持つが、今回のsnapshot集合には商品が含まれていない。
- 12:03 JST時点のsnapshot auditは進行可能5・要確認86・停止11。これはその時点のsnapshot鮮度を含む監査結果であり、現在在庫や99件の仮想Checkout成功とは別指標。

**商品コード別棚卸し:** `docs/product-json-coverage-audit-2026-12-12.md`。102 leafすべてを一覧化。PR #300 main反映後の6/86/10をpost-merge CIで確認済み。

**PR #300:**
- Z002の公式title / source URL / Variant titleを保存済みsnapshotから補完。登録Variant ID `47712223985904` とsnapshot唯一のVariant IDが一致する。
- identity resolver・Product JSON audit・cart validatorで `officialTitle` を厳格照合根拠として使用する。officialTitleが登録され、公式Product JSON title／cart titleと一致する場合に限る。officialTitleがない短い名前は引き続き停止。
- Z002-1 / Z019-2は短い登録名以外の独立した公式商品名・Variant ID根拠が不足するため停止を維持する。
- `enabledForPurchase: false` は維持。snapshotの在庫値を現在在庫として扱わない。

**次の作業:**
1. main post-merge時点の96件（要確認86・停止10）を、snapshot未取得・公式名不足・Handle/URL不足・Variant ID未登録・Variant ID不一致・snapshot staleへ分類する。
2. 保存済みsnapshotに存在する公式データを先にcatalogへ反映し、登録情報と矛盾する場合は自動上書きせず停止理由として記録する。
3. snapshotに存在しない商品は、実PCでの次回Product JSON収集・export待ちとし、架空IDや類似商品からの補完をしない。
4. 113件の仮想Checkoutテストで改善数と厳格停止数を比較する。
5. 実PCログの時間計測はoffline fixture時間と分離する。

**2026-12-13 公開Product JSON監査（PR #302 main反映済み）:**
- 公式公開一覧3 endpointのページ終端までの取得で4商品・4 Variant。カタログ登録URL16件の直接GETは4件HTTP 200、12件HTTP 404。公式URL未登録86件。
- D002 / Z094 / Z095-1 / Z095-2は公式商品名・Handle・URL・Variant IDを一意照合でき、登録Variant IDも4件すべて一致。ただし取得時available=false。既存mappingの再確認であり、新規catalog mappingは未追加。
- 公式検索から発見したA035 2 Handle、A036、A041、Z002-1、Z079-3、Z001-1の候補はProduct .js GETがHTTP 404。Shopify predictive searchは12 probeすべてHTTP 417であり、商品不存在の根拠にはしない。
- strict auditは全catalog collection completeと証明できないためcollectionComplete=falseを維持。進行可能0・要確認96・停止6。停止6は在庫false 4件と、Z080-1/Z080-2の商品コード不一致2件。未発見98件は未公開と断定しない。
- 商品別102行の証拠: CI artifact official-product-json-coverage-49056490833-1、Run https://github.com/v3n1l/Mellojoy-Quick-Purchase/actions/runs/49056490833
- 同じCIで113-record virtual-inventory Checkout testを再実行: 100/102 Checkout ready、Z002-1/Z019-2 identity stop、other failures 0、注文送信0・決済要求0。仮想在庫は全102 leaf available=true。
- 前回Run #2682からのoffline timing差分（最終PR Run #2724）: purchase中央値36.554→35.0135ms（-4.21%）、suite wall-clock 4,067.164→3,914.895ms（-3.74%）。同一100コード比較ではpurchase 75短縮/25増加、cart 71短縮/29増加、Checkout navigation 71短縮/29増加。環境変動を含むfixture値であり、本番速度改善とは断定しない。

**次の作業（実PCデータ待ち）:**
1. 既存Product JSON収集Alarmで、商品一覧・DOMから発見したHandleと全Variantを含むsnapshotを実PCで再exportする。
2. 102候補をコード別に再監査し、official title / Handle / URL / Variant IDが一意一致したものだけcatalogへ補完する。
3. ID不一致・商品コード不一致・曖昧なVariantは停止を維持する。推測IDや検索結果だけでmappingしない。
4. 補完後に113-record virtual-inventory Checkout testを再実行し、今回の100/102・商品別時間と比較する。

**PR #302 post-merge:** Squash Merge commit 2529ff6a868f3bb3f33f2799570e2d474398af8f。main Run #2731 / 49056836186でValidate・Chromium E2E・Package Extensionすべてsuccess。PR専用の公式Product JSON audit jobはPR Run #2730でsuccess、main pushではskip。

### P1 — 購入前Product JSONの監査Snapshot反映（PR実装中）

**問題:** 購入前照合は在庫検知後に最新Product JSONを取得し、商品・Variant・在庫を厳格照合するが、その購入判断に使用したJSONは既存の productJsonSnapshots へ保存されていない。監視中の先読みSnapshotだけでは、購入時点の根拠を監査できない。

**実装方針:**
- 購入前照合で取得・解析済みの同一Product JSONを MellojoyProductJsonSnapshotUtils.buildSnapshot で正規化し、既存の PRODUCT_JSON_SNAPSHOT Background保存経路へ渡す。
- 新しいProduct JSON GETは追加しない。購入判断に使ったレスポンスを再利用する。
- Snapshot送信はfire-and-forgetとし、BackgroundのStorage保存完了を待たない。Snapshot生成・保存の失敗は購入判断・Variant照合・カート処理を変更しない。
- Snapshotの sourceUrl は公式商品ページURL（.jsなし）に正規化し、既存のHandle・Product ID・公式origin検証を通す。
- 既存のFingerprint重複統合、Handle単位の履歴上限、Storage上限を維持する。
- Popupの監査処理は全保存Snapshotを入力にする既存実装を維持し、監査を再実行した時点の鮮度条件で商品別結果を再計算する。
- 102 leafのうち未解決100件は、公式Product JSONのHandle・商品名・Variant ID・在庫根拠が揃ったものだけを再判定する。未取得を未公開と断定せず、推測によるCatalog・Variant ID補完を行わない。
- A041、Catalog、画像、Variant mapping、既存バックアップは変更しない。注文確定・決済も自動化しない。

**検証条件:**
- 購入前JSONの取得回数が変更前と同じで、Snapshot保存のための追加GETが0。
- Snapshot保存メッセージをawaitせず、保存失敗・Background応答遅延でも購入preflightの結果が変わらない。
- 保存後の監査で同じHandleの最新versionが採用され、5分を超えた在庫情報は従来どおり「要確認」へ降格する。
- Variant ID不一致・商品識別不一致・在庫不明は従来どおり停止する。
- 注文送信attempt 0、決済request attempt 0。

### P2 — HTML監視の追加通信量削減（P1検証完了後）

- P1のValidate / Chromium E2E / Package Extensionと差分監査が完了するまで着手しない。
- 既存PR #291のETag / Last-Modified・304処理は維持し、追加変更は独立PRにする。
- 監視周期・MutationObserver・在庫検知dispatchを遅らせず、request数・転送量・p50/p95・検知遅延を変更前後で比較する。
- **2026-12-14 オフラインP2着手:** 12/12ログの653 HTML responses / 約320.67 MiB（decoded body bytes）を基準値として扱う。実wire bytesとは区別する。
- mainの200応答処理では、同じHTML本文に対するUTF-8 byte length計算がhomepageで2回、collectionで4回行われていた。各応答につき1回だけ計算し、dispatch / performance log間で再利用する。これはCPU・一時メモリの重複を減らす変更であり、HTTP request数・本文転送量は減らさない。
- ETag / Last-Modifiedの実サポート・304率・Content-Length / Content-Encodingは、PR #291後の次回実機ログで初めて評価する。実測前に通信削減効果を断定しない。
- 今回のオフライン変更では1秒poll、homepage / collection両方の取得、MutationObserver、検知dispatch、Product JSON・購入処理を変更しない。

### P0 — 在庫検知時の最新Product JSON確認（PR #355 / #356 main反映・main / Windows CI成功・実機ログ待ち）

- 通常監視中のProduct JSON先読みは継続する。
- 在庫ありを検知した希望商品だけを一括購入候補にし、購入開始時に先読みcache・検知前in-flight通信を無効化する。
- 候補ごとに在庫検知時刻を引き継ぎ、その時刻以降に開始・完了したProduct JSON取得で商品名・Variant ID・availableを再照合する。
- 5秒は通常監視用先読みcacheの保持条件に限定し、購入可否の時間期限にはしない。
- 複数候補は最新取得・照合を並列実行し、available=trueの確認済み商品をまとめてカートへ追加する。最新取得で売り切れと確認できた候補だけ除外し、通信失敗・在庫不明・識別不一致があれば一括追加を停止する。
- カート全体のVariant ID・商品名・数量をread-back検証してからCheckoutへ進む。注文確定・決済は自動化しない。
- Validate / Chromium E2Eと実機ログで、候補選別・再取得開始時刻・重複GET抑止・一括カート照合を確認する。
- **PR #355 main反映:** 選択済みpriority候補のraw detection後に専用の `cache: no-store` Product JSON GETを開始し、最大3 unique Handlesへ制限。同一Handleは共有し、request start / response timestampと既存freshness windowを満たす場合だけ最終購入sessionへhandoff。first-seen monitor snapshotは購入根拠にしない。
- **PR #356 main反映:** 1秒HTML / DOM pollingで同一Handleが繰り返し観測されても、pending / completed / failedの先行GETを再起動しない。最終merge時に古い場合はhandoffを拒否し、通常の購入preflightで新しいGETを行う。再取得ループを避けつつ最新在庫ゲートを維持。
- PR #355 / #356のValidate・Chromium E2E・Package Extensionは成功。PR #356で拡張機能versionを0.1.16へ更新。main Run #49740828488のValidate / Chromium E2E / Package Extension、およびWindows Chrome for Testing Run #49740828496もすべてsuccess。Artifact `Mellojoy-Quick-Purchase-0.1.16` ID `16972032628`（192,094 bytes）。実サイト効果は許可監視窓のログで確認する。

### 優先順位の判断基準

1. 購入誤り・誤判定・機微情報漏えい・既存データ損失につながる項目を最優先。
2. 購入経路の安全性と回帰テストを固めてから構造改善を進める。
3. 性能改善はログによる変更前ベースラインと変更後比較ができる項目から行う。
4. 実機でしか確認できない事項は、オフラインテスト完了と分けて管理する。

## 3. P0 — 次の実利用前に解決する項目

### P0-1. A041 Variant照合条件

**問題:** A041の公式Product JSON全Variant IDと登録Variant IDの照合根拠が未確定だった。コード上の不一致時フォールバックと、単一Variantを理由に進行する既存テストは修正済み。A041の公式ページが売り切れのため、商品データ自体の最終照合は保留中。

**対応:**
- [ ] A041の登録コード・登録名・公式商品名・Handle・公式URL・登録Variant ID・公式JSONの全Variant IDを照合する。
- [x] 学習済み／登録済みVariant IDが公式JSONと不一致なら停止する（PR #183）。
- [x] 単一Variantであることだけを根拠にVariant ID不一致を許容しない（PR #183）。
- [x] ID条件を外して再照合する処理と、その呼び出し元を確認する（PR #183）。
- [x] 不一致時にカート追加POSTへ到達しないテストを追加する（PR #184、mocked startBatchPurchase）。
- [x] 単一Variantでも登録ID不一致なら停止するテストを追加する（PR #183/#184）。
- [x] 公式情報と登録元の再確認前にcatalogのVariant IDを変更していない。A041は未確認・購入対象外を維持。

**完了条件:** 商品識別・Variant IDに矛盾があると必ず停止し、カート追加要求が発生しない。正しい公式情報に基づくカタログ更新は別差分でレビューする。

### P0-2. Checkout計測のnull / 0分離

**問題:** 未計測・取得不能と実測0msが同じ数値として記録されると、待機時間や区間所要時間を誤認する。nullをNumber()で変換すると0になる点にも注意する。

**対応:**
- [x] Checkout計測の入力・正規化・保存・表示・CSV出力の経路を確認する。
- [x] 未計測／取得不能はnullのまま保持する。
- [x] 実際に計測できた0msは0として保持する。
- [x] 区間の開始条件・終了条件・欠損条件を定義する。
- [x] null、undefined、空文字、不正値、0、正数のテストを追加する。
- [x] JSON・CSV・Popup表示でnullが0へ変換されないことを確認する（PR #186）。

**完了条件:** 未計測と実測0msをすべての出力形式で区別でき、計測値から実測していない時間を推定しない。

### P0-3. Checkout URL等のログ保管

**問題:** Checkout URLのpathnameにもセッション識別情報が含まれる可能性がある。旧実装は `checkoutProgressDiagnostics.senderRoute` に `origin + pathname` を保存し、Full Backupは診断記録をそのまま含めていた。content scriptからbackgroundへの進捗メッセージにも不要な `location.href` が含まれていた。

**対応:**
- [x] performance log、navigation trace、diagnostic log、CSV／JSON exportの保存項目を監査する。Checkoutのnavigation traceはhost/route classのみ、通常performance logにCheckout URLは含まれないことを確認。
- [x] 新規Checkout診断ログはhost/route class・状態・時刻等のみ保存し、生URL・pathnameを保存しない（PR #187）。
- [x] content scriptからbackgroundへのCheckout progress messageからfull `location.href` を削除（PR #187）。
- [x] Extension update / startup時に既存 `checkoutProgressDiagnostics` を非破壊でredactし、状態・時刻・理由・tab ID等を保持（PR #187）。
- [x] Full Backup export・validation・mergeでも旧診断データのURL／session fieldsをredact（PR #187）。
- [x] URL query・fragment・パス中識別子を削除し、host/route classへ変換するテストを追加（PR #187）。
- [x] review-uploadの追跡済みデータを監査。2026-12-10付Full Backupに `senderRoute` の `/checkouts/` パスが2件あることを確認。sessionId/tokenフィールドは確認されなかった。他の追跡済みPerformance JSON/CSV・Product JSON snapshotsではCheckoutパスは確認されなかった。
- [ ] **既存公開バックアップの対応はユーザー作業待ち。** 公開リポジトリの `review-upload/mellojoy-full-backup-2026-12-10T03-25-36-871Z.json` は変更・削除していない。独立PCバックアップとSHA-256確認後、ファイルの現行mainからの削除、およびGit履歴からの除去要否をユーザーが判断する。force push／履歴書換えは明示承認なしに行わない。

**完了条件:** 新規ログ・ローカル診断・backup export/import/mergeからCheckout秘密情報を除去し、必要な障害調査が可能。公開済みの既存バックアップはPC別保全とユーザー承認後に別作業で対処する。

### P0-4. 購入事前確認処理の責務分離

- [x] 読み取り専用preflightを専用モジュールへ分離（PR #191）。
- [x] カート追加POSTはContent Script側に残し、preflightにPOST・Checkout遷移を持たせないことを確認。
- [x] Variant・在庫・通信失敗・キャンセル・generation guardの既存条件を維持。
- [x] PR #191のValidate・Chromium E2Eとmain Run #1309のValidate・Chromium E2E・Package Extensionが成功。
- [x] 古いPR #174の残差分を最新mainと監査し、重複コードは取り込まずクローズ。B002カタログ登録はmainに存在し、個別記録のみPR #227で追加済み。workflow等の旧差分を一括マージしていない。

**状態:** preflight分離自体はmain反映済み。古いPR #174の残差分確認は別作業であり、PR #191の完了を取り消すものではない。

## 4. P1 — データ保全・責務分離・ログ根拠の確認

### P1-1. AUD-002 既存追跡データ保全

対象は既存追跡4ファイル（Full Backup JSON、Performance JSON、Performance CSV、Product JSON snapshots）。新規review-uploadファイルをGit管理しない仕組みはPR #135で導入済み。既存4ファイルは保全対象。

- [ ] GitHubとは独立したPC上のバックアップを作成する。
- [ ] 元・コピー先のファイル名、サイズ、SHA-256を比較する。
- [ ] 別フォルダへ復元し、JSON／CSVの読み取りと内容を確認する。
- [ ] .gitignore・追跡状態・容量・秘密情報の混入を再確認する。
- [ ] 追跡解除の必要性を別途判断する。

**禁止:** PC別バックアップ・ハッシュ照合・復元確認が完了するまで、既存ファイルの削除、追跡解除、force push、履歴書換えを行わない。履歴変更は影響と復元方法を説明し、明示合意を得た場合のみ扱う。

詳細: [review-upload既存追跡ファイル棚卸し](review-upload-inventory-2026-12-09.md)

### P1-2. AUD-005 大型ファイルの責務分離

目的はファイルサイズを小さくすること自体ではなく、責務・状態所有者・副作用・メッセージ境界を明確にすること。

**反映済みの主な分割:**
- Popupの状態・CSV・通信ログ・シリーズ・画像ライブラリ等（PR #150〜#162）。
- Content Script DOM商品収集（PR #164）。
- Content Script監視タイマー／状態管理（PR #166）。
- Background検知判断（PR #173）。
- Batch purchase preflight（PR #191、Squash Merge済み。main Run #1309の3ジョブ成功）。

**残作業:**
- [x] Popup発見候補カードの表示文言・照合リスク生成を、Storage / DOM / 購入処理を持たないViewModel utilityへ分離（PR #197 main反映済み）。
- [x] シリーズ候補・シリーズ画像・枝番候補・既存候補検索・新規Candidate payload生成を純粋utilityへ分離（PR #199 main反映済み）。新規Candidateは `enabledForPurchase: false`。
- [x] 候補カードDOM描画・選択UIを `popup-discovery-ui.js` へ分離（PR #201）。操作callback・Storage更新・登録時再照合はpopup.js側に残す。
- [x] 古いPR #174のpreflight以外の残差分を監査。B002カタログ登録はmainに存在し、個別記録のみPR #227で追加。旧コード・workflow差分は後続mainと重複するためクローズ。
- [x] PR #165（Closed・未マージ）のMutationObserver分離案を現行mainと比較。`dom-mutation-observer.js` は現行mainに存在し、Manifest・CI・専用テストにも接続済みのため、旧PRの再取り込みは不要。
- [x] 監視対象ページ判定をmonitor-control-utilsへ集約し、top / product-opening / idle / collection / checkoutの境界テストを追加（PR #206 main反映済み）。
- [x] Content Scriptのmonitorable page判定を共通utilityへ集約（PR #206）。
- [x] poll state machineのin-flight / nextAt / failureCountを分離（PR #207）。
- [x] DOM collector環境adapterを分離（PR #208）。
- [x] Product JSON取得・購入進行オーケストレーションの追加分離要否を評価。Content Scriptの通信generation / in-flight handoffとBackgroundのpurchaseSession queueは状態所有者が異なるため、現行境界を維持する。中断・旧応答破棄・handoff・stale sessionは独立テスト済み（`test-monitor-network-cancellation.mjs`、Product JSON retry / handoff、purchase queue tests）。
- [x] Backgroundの通知・通信ログ整形境界を評価。Discord payload構築・イベント重複抑止は `discord-webhook-utils.js`、navigation traceの分類・整形・sanitizationは `checkout-navigation-trace-utils.js` へ分離済み（PR #232）。残る `notifyDiscordEvent` / `addCommunicationLog` / `addPerformanceMetric` はStorage・Runtime・送信の副作用を持つためBackgroundに維持。
- [x] Background監視所有者の純粋判定（検知送信元URL・tab ownership・owner transfer eligibility）を `background-monitor-ownership-utils.js` へ分離（PR #249）。Storage・Chrome tabs API・所有者遷移の直列化はBackground側に維持し、既存条件のfixture testを追加。
- [x] 優先枠UIの検索・シリーズ／Variant選択・preview DOMを `popup-priority-slots-ui.js` へ分離し、Storage更新・日次確定解除・監視キャンセルはpopup.jsのcallback側に維持する（PR #233 Squash Merge済み）。
- [x] シリーズ編集・画像ライブラリのDOM描画を `popup-series-ui.js` / `popup-image-library-ui.js` へ分離し、Storage / Runtimeを持たないことを専用fixtureで検証済み（`test-popup-series-ui.mjs` / `test-popup-image-library-ui.mjs`）。
- [x] 画像ライブラリの描画時Storage書き込みを廃止し、割当操作を最新Storage読み込み＋候補・画像ライブラリの単一更新へ分離（PR #242 Squash Merge済み。Validate / Chromium E2E / main Package Extension成功）。
- [x] 発見候補の削除・登録済み処理・保留／無視状態のStorage mutationを、最新Storage読み込みの専用utilityへ分離（PR #243 Squash Merge済み。Validate / Chromium E2E成功）。
- [x] シリーズ名変更・削除のStorage mutationを最新状態読み込みの専用utilityへ分離（PR #244 Squash Merge済み。Validate / Chromium E2E成功）。
- [x] validate.mjsの分割要否を評価。現状はManifest・script load order・cross-module contractの静的統合検査で、実行動作テストはCI workflowの個別stepへ既に分離済み。共通fixtureを重複させる分割は現時点では行わず、検査責務が増えた時点で再評価する。
- [x] 2026-12-11時点の古いOpen PRを最新mainとの差分・重複・取り込み漏れの観点で監査し、重複PRをクローズ。必要なB002記録・`.gitignore`・AUD-002調査記録は独立PR #227〜#229でmainへ反映。以後も未確認PRはマージしない。

**共通受け入れ条件:** Manifest読み込み順、状態所有権、メッセージ契約、Storage schema、監視間隔、購入フローを変えず、専用テスト・Validate・Chromium E2Eが成功する。

詳細: [AUD-005責務マップ](aud005-responsibility-map.md)

### P1-3. HTML取得・重複取得

- [x] batch preflight内では同じhandleのProduct JSON取得Promiseを共有し、同じhandleの候補が同一バッチ内で重複GETしない構造を確認。
- [x] HTML fallbackはProduct JSONの404時に限り、同一handleのpreflight取得処理内で実行する。認証拒否・レート制限等では追加HTML GETを行わず停止。
- [x] `monitor-network-utils.js` / `purchase-network-utils.js` の本番request gate・retry utilityを使ったmock testで、先読みGET dispatch → generation invalidation / Abort → 新generationの購入前照合GETを再現。PR Run #1334・#1339でValidate / Chromium E2E success。Run #1339はPackage Extensionもsuccess。PR #193 Squash Merge済み。
- [x] PR #210でSTART_BATCH_PURCHASE時にsnapshot保存確認済み・5秒鮮度内・旧generation一致のProduct JSONだけを新generationへ引き継ぐ。snapshot保存前のcache登録を禁止し、generation無効化後の遅延callbackから再登録しない。
- [x] `scripts/test-product-json-overlap.mjs` を更新し、選択Handleの先読みGETだけを新generationへ移管、同じPromiseをpreflightと共有して同一URLのGETを1 dispatchに抑止することを確認。選択外通信はAbort。
- [x] in-flight snapshot GETとpreflight GETの共有・所有権移管を実装（PR #218、Squash Merge済み）。選択Handle・sessionId・startedAtを照合し、購入前照合のAbortを元GETへ伝播。owner/generation変更、手動キャンセル、通信失敗・timeout、5秒鮮度切れでは停止し、代替Product JSON GETを送らない。
- [ ] PR #218後の実利用ログで `productJsonInFlightHandoffCount` とProduct JSON GET dispatch数を確認する。12/11ログはPR #218 merge（03:40Z）前の出力（03:03Z）であり、CSVにもhandoff列がないため、実利用効果の判定には使わない。
- PR #210 Squash Merge: `919e93bfa55301eb092d6e85ea3285727230dcea`。Push Run #1640とPR Run #1641のValidate / Chromium E2E / Package Extension（PR eventはskip）成功。
- [x] トップ／商品一覧のHTML取得時間（fetchMs）、HTML parse時間（parseMs）、DOM商品収集時間（collectMs）を別々に計測し、responseBytes・totalCount・collector詳細metricsとともに記録する。専用fixtureで各区間の計測・ログ出力を回帰検証（本PR）。
- [ ] 通信キャンセル・generation管理・キャッシュとの関係を確認する。
- [ ] 変更前後の取得回数・p50/p95・失敗率を比較する。

### P1-4. キャッシュヒット計測

対象カウンター: cardLinkCacheHits / cardMetadataCacheHits（DOM収集内）、domCardLinkCacheHits / domCardMetadataCacheHits（検知統合・性能ログ上の名称）。

- [x] DOM collectorでWeakMap cache hitを計測し、detection dispatchがDOM計測値をPRODUCT_DETECTIONS metricsへ渡すことをソース・fixture testで確認。
- [x] performance log utilityが任意metrics objectを保持することを確認。
- [x] 性能CSVのPERFORMANCE_COLUMNSにDOM計測6項目が欠落していたため、PR #192でCSV列と値出力テストを追加し、Squash Merge済み。
- [x] 12/9 performance JSON: 2,598件のDOM cache metric records、cardLinkCacheHits 0 / cardMetadataCacheHits 0、cardLinkAnalysisCount 35,009 / cardMetadataBuildCount 35,009。
- [x] 12/10 performance JSON: 2,561件、cache hitsは両方0、cardLinkAnalysisCount 35,374 / cardMetadataBuildCount 35,374。全記録で分析数と生成数が一致し、同一カードの複数対象リンクが観測されていない条件と整合。
- [x] JSONログにはcache counterがあるが、同時期CSVはPR #192 merge前（2026-12-10 23:49Z）にexportされておりcache columnsなし。
- [x] 12/11 CSV（Performance JSON/CSVとも03:03Z出力）で124列・3,757行と新DOM計測列を確認。DOM collector計測1,265件、link分析数・metadata生成数は中央値12、cache hitは両方0。`collectMs`中央値1ms / p95 2ms / 最大7ms、`domCollectMs`中央値1ms / 最大5ms。
- [x] `scripts/test-product-card-boundaries.mjs` の同一カード3リンクfixtureで、リンク解析1回・link cache hit 2回・metadata生成1回・metadata cache hit 2回を明示検証する（PR #225 Squash Merge済み、main反映済み）。
- [ ] 実利用ログのcache hit 0は直ちに不具合としない。同一カード複数リンクの実測機会・実際の再利用率を次回ログで確認する。

### P1-5. Product JSON画像情報の欠落

2026-12-11実利用ログではimage audit 10件を確認。全件でraw `images` はarray（6〜11要素）、要素型はstring、raw featured image fieldもstring型として存在。一方、raw image host情報は空で、normalized images / featured image、sanitized images / featured image、stored images / featured imageは全件0。Snapshot保存確認は全件trueだが、保存内容は画像0件。欠落段階はraw取得後〜normalizationの境界。12/11ログにはraw string形式がなく、実際の値がprotocol-relative / root-relative / その他のどれかは未確定。12/11 snapshotは26商品・41 versions。
ソース監査で `officialUrl` がbase URLなしの `new URL(value)` を使っており、protocol-relative / relative stringを拒否することを確認。PR #223で公式ストアをbaseに解決し、HTTPS・公式host allowlist・credential/port制限を再検証する処理をmain反映済み。実際のraw形式は次回ログの形式分類列で確定する。

- [x] raw imagesのfield type・件数・値の型・URL host、raw featured_imageの型・有無・hostを計測するhelperを追加（PR #194）。
- [x] normalized images件数・featured image有無を計測する。
- [x] Backgroundのsnapshot保存応答からsanitized / 保存payloadの件数をContentへ返し、同じ監査メトリクスへ統合する。
- [x] 性能CSVにraw → normalized → sanitized → storedの画像計測列を追加。URL本体は記録せずhostのみ記録する。
- [x] string URL / object URL / field missingのfixtureを追加し、正規化・snapshot mergeで画像を保持するケースを検証。
- [x] PR #194最新head Run #1370でValidate / Chromium E2E success、Package Extension skipped（PR event条件）。
- [x] PR #194をSquash Mergeし、main Run #1371でValidate / Chromium E2E / Package Extension success、ZIP artifactを確認。
- [x] 既存12/10 snapshot exportは23商品・36 versionsで、全versionのimagesは空配列、featuredImageも空。performance exportには14件のproduct-json-snapshot取得失敗（HTTP 404）と0件のproduct-json-image-auditが記録されている。
- [x] これらのログはPR #194 merge（2026-12-11 00:06Z）前のexport（2026-12-10 03:25Z）であり、raw監査がないこと自体は原因を示さない。
- [x] PR #194反映後の12/11ログでraw / normalized / sanitized / stored件数を比較し、欠落がraw取得後〜normalizationまでの間にあることを確認。
- [x] `officialUrl` がbase URLなしで相対・protocol-relative URLを拒否するsource-level原因を特定。
- [x] protocol-relative / root-relative / relative path / object src/url / absolute HTTPS / HTTP / 外部hostの安全fixtureを追加し、公式hostとHTTPS条件を維持して正規化する（PR #223）。
- [x] raw URL形式カテゴリをログへ追加。フルURLや画像pathは記録せず、次回実利用で実際のraw形式を特定できるようにする。
- [x] PR #223のValidate・Chromium E2E・差分監査とmain反映を確認（PR run #1815成功、main run #1816でValidate / Chromium E2E / Package Extensionすべて成功）。
- [x] main v0.1.9 artifact（150,918 bytes、53 files）のZIP integrity・Manifest V3・versionを確認。
- [ ] ユーザーPCでv0.1.9を読み込み、次回の実利用ログでraw format / normalized / sanitized / storedの件数を比較する。
- [x] 既存カタログ画像・手動割当・登録済みURLは変更・上書きしていない。

### P1-6. GitHub Actions復旧後の統合確認

- [x] Self-hosted Windows Runnerの手動スモークテスト成功（2026-12-10、run #2）。Node.js 24 / npm ci --ignore-scripts / npm run validate が成功。Windows実機でManifest V3・商品台帳112件・シリーズ／Variant・公式サムネイル・重複コード・初期自動購入OFF・購入フロー安全条件を検証。
- [x] PRごとにValidate・Chromium E2E・Package Extensionの結果を確認する（PR #255 Run #2182はValidate / Chromium E2E成功、PRイベント条件によりPackage Extensionはskip。main Run #2183で3ジョブ成功）。
- [x] CI失敗がrunner未起動か、実テスト失敗かを分けて判断する（Run #2178 / #2179はrunner起動失敗ではなくValidate job内の「Validate manifest and product catalog」stepでfailure。Run #2180以降はsuccess）。
- [x] 差分レビューとテスト結果の確認後にSquash Mergeする（PR #255はSquash Merge済み）。
- [x] mainの3ジョブとZIP成果物を確認する（PR #255反映後のmain Run #2183で3ジョブsuccess、v0.1.9 ZIP artifactを確認）。
- [x] manifest.json / package.json / package-lock.jsonのバージョン一致を確認する（v0.1.9、Validate成功）。

Actionsの枠が戻るまでは、無意味な再実行を繰り返さない。Private repositoryを公開して枠を回避しない。

### P1-7. Checkout順番待ち・準備完了時間の短縮

**重要度:** 実用性に直結する最優先の性能課題。目標はカート検証完了からCheckout準備完了まで5分以内。ただし販売サイト側の正規キュー・購入制御に依存するため、拡張機能単独で達成を保証しない。キュー回避・多重セッション・過剰アクセスは行わない。

**12/11実利用ベースライン:**
- [x] カート検証成功2セッション（合計5商品）でCheckout準備完了まで進んだことを確認。
- [x] `cartVerifiedToCheckoutReadyMs`: 1,255,880ms（20分55.880秒）と1,481,651ms（24分41.651秒）。表示上は約20分56秒／24分42秒。
- [x] `checkoutRequestToArrivalMs`: 12,542msと17,982ms。
- [x] `navigationTtfbMs`: 計測できた1件は約166ms。Checkout到着後の大部分はnavigation TTFBでは説明できない。
- [x] `queueWaitMs`はnull、`queueIndicator`と推定待ち表示は空。1セッションの画面titleは「キュー - MellojoyJapan - チェックアウト」、もう1件は「お支払い - MellojoyJapan」。
- [x] この区間値はカート検証完了からCheckout準備完了までの総経過であり、キュー滞在時間だけを直接測った値ではない。キュー待ちとCheckoutページ内準備時間を分離できていない。

**今回の実装（PR #221、main反映済み）:**
- [x] queue entered / queue released / checkout-readyを読み取り専用の別イベントとして扱う。キュー開始・通過・準備完了のイベントは既存purchaseSessionのsessionId / startedAt検証を通す。
- [x] 同一document内の待機開始→通過、通過→Checkout準備完了は `performance.now()` の単調時計差分で計測する。
- [x] `queueMeasurementStatus` を `complete` / `incomplete` / `not-observed` で記録し、欠損と実測0msを区別する。
- [x] Checkout準備完了をqueue releasedの代用にしない。queue releaseが欠けた場合の `queueWaitMs` はnullのまま保持する。
- [x] `checkoutRequestToReadyMs`、`queueWaitMonotonicMs`、`checkoutReadyAfterQueueMonotonicMs`、queue enter/release時刻、`purchaseSessionStartedAt` を性能ログへ追加。sessionId・Checkout URL・本文・入力値は保存しない。
- [x] no queue / complete queue / incomplete queue / invalid monotonic value / 実測0msの単体テストを追加。
- [x] PR #221のValidate・Chromium E2E・差分監査を確認する（PR run #1795成功）。
- [x] mainのValidate / Package Extensionとv0.1.8 artifactを確認する（main run #1796、Artifact ZIP integrity PASS、Manifest V3 / version 0.1.8）。
- [x] main run #1796のChromium E2E完了を確認する（Validate / Chromium E2E / Package Extensionすべて成功）。
- [ ] ユーザーPCでv0.1.9を読み込み、次回の実利用ログでqueue measurement statusと各区間を検証する。旧12/11ログは新しい単調時計列を持たないため再利用しない。
- [ ] 実利用ログでp50 / p95 / maxを算出できるだけの複数セッションを蓄積し、販売開始直後と通常時を分けて比較する。
- [ ] 拡張機能側の遷移前処理・二重待機・不要な再描画・余分な通信を調べ、改善可能な時間だけを削減する。
- [ ] 改善前後を同じ区間定義で比較する。5分以内を目標とするが、サイト側キューの時間は拡張機能の保証対象外。

**受け入れ条件:** キュー滞在と拡張機能側の処理時間を分離して観測できる。正規キューを維持し、既存のカート検証・購入安全条件・ユーザー最終確認を壊さず、測定可能な拡張機能側の遅延を削減する。

### P1-8. Product JSON診断ログの秘密情報保護

- [x] 新規Product JSON失敗診断から生のrequest/response URL、レスポンス本文、例外メッセージを除去し、host/route class・本文分類・本文長・error classのみ保存する。
- [x] 性能CSV・JSON exportとbackup export/import/mergeで、既存Product JSON診断に残る生URL・本文・例外メッセージをredactする。ローカルの元ログ自体は書き換えず、export／backupのコピーだけを対象にする。
- [x] Backgroundの新規通信ログ・性能ログ保存境界でWebhook URL・Cookie・Authorization・token・メールアドレス等をredactし、Checkout pathとURL queryを除去する。既存ログのbackup export/import/mergeもコピー上でredactする（本PR）。
- [x] Product JSON以外も含む全ログsourceを監査。`communicationLogs` と通常／重要 `performanceMetrics` の保存はBackgroundの共通writer 2か所に集約され、Popupは表示・消去のみ。新規保存時とJSON/CSV export、backup export/import/mergeの全経路で共通sanitizerを通す（PR #252）。

**状態:** 新規保存・export・backupのログ経路監査と回帰テストは完了。既存のPC上ログそのものは非破壊で保持し、バックアップコピーだけをredactする。

## 5. P2 — 計測に基づく性能改善

### P2-1. 検知差・MutationObserver計測

- [x] homepage / collectionのfirst-seen時刻を別々に記録する（page-comparison-utils、Background永続重複抑止、ページ間delta metric、`test-page-comparison.mjs`で確認済み）。
- [x] MutationObserverの発火時刻、DOM scan開始・完了時刻、record数、target数、追加node数を分離して計測する（PR #231 Squash Merge済み）。個別URL・DOM本文は保存しない。
- [x] observer発火→scan開始／完了／検知dispatchまでの遅延を `domMutationToScanStartMs` / `domMutationToScanCompleteMs` / `domMutationToDetectionDispatchMs` として算出し、性能CSVへ出力する（PR #231 Squash Merge済み）。既存 `domMutationToScanMs` は後方互換で維持。
- [ ] ページ間の先行検知差を確認し、先行検知が実際の処理短縮につながっているか実利用ログで評価する。

### P2-2. AUD-007 Checkout Observer負荷改善

- [x] MutationObserver callback数・受信record数・inspect回数・本文テキスト読取時間・inspect所要時間を個人情報や本文を保存せず計測し、performance log / CSVへ出力する（PR #226 Squash Merge済み）。
- [x] 各inspectで取得した `document.body.innerText` をCheckout準備判定でも再利用し、同一inspect内の重複した全文読取を1回にする（PR #234 Squash Merge済み）。
- [x] オフラインfixtureで同一microtask前の複数Observer callbackが1回のinspectへ集約され、callback / record数はすべて保持されることを確認する（PR #236 Squash Merge済み、runtime変更なし）。
- [ ] 実利用ログで同一microtask内のcoalesce率とinspect回数を確認し、重複処理の実態を評価する。
- [ ] 不要な全体DOM走査、不要な再描画の残りを特定する。
- [ ] 最小限の改善を行い、検知遅延を増やしていないことを確認する。
- [ ] 改善前後のCPU負荷・検知遅延を比較する。

### P2-3. AUD-008 監視通信量・CPU・検知速度改善

- [x] HTML polling / collection polling / AJAX Product JSONのrequest回数、HTTP状態、失敗理由、応答サイズをperformance logで記録する（既存実装）。
- [x] detection/page-state/merge-dispatchからProduct JSON開始までのper-session遅延を `detectionToJsonStartMs` / `pageStateToJsonStartMs` / `mergeDispatchToJsonStartMs` として記録する。first-seen起点の厳密なp50/p95集計は引き続き未完了。
- [x] Product JSONのfetch・body read/parse・snapshot build・image audit・Runtime save round-trip・Background queue wait・Storage read/write・sanitize/mergeと、重複検知dispatch抑止数を分解してperformance log / CSVへ出力する（本PR）。
- [x] Chrome拡張から信頼できるCPU使用率%は取得できないため、DOM collect / JSON parse / snapshot build / Storage / inspectの処理時間をmain-thread work costの代理指標として計測する（CPU%とは区別）。
- [x] 現行の1秒監視＋MutationObserver方針を基準にし、サイト負荷を増やす無条件な高頻度化をしない。
- [ ] 実利用ログのp50/p95・失敗率・検知遅延を比較し、速度と安定性の両方が改善した場合だけ最適化を採用する。

### P2-4. MAIN world Page Bridge JSON解析の重複抑止・負荷計測

目的は商品検知の速度を落とさず、同じJSON scriptの再parseと重複した商品snapshot処理を減らすこと。監視間隔の延長やMutationObserverの一律debounceで検知を遅らせない。

- [x] JSON script DOM nodeごとにWeakMap cacheを持ち、本文が同一なら保存済みparse結果を再利用、本文が変化した場合だけ再parseする。
- [x] 収集対象script数・UTF-8本文サイズ（oversizeは先頭262,148 bytesまでの下限値）・JSON.parse実行回数・parse cache hit・262,144 bytes超過script数・parse時間・extract処理時間を計測する。
- [x] snapshot内容が変わらない場合はmetrics-only messageを最大1秒間隔で送信し、Content Scriptから候補の再dispatchを行わない。
- [x] 既存のJSON script追加・内容変更検知、商品上限40件・Variant上限100件・script上限60件・1script 262,144 UTF-8 bytes上限を維持する。
- [x] 同一JSON・変更JSON・新規script・無関係DOM mutation・256KB超過・100回mutation stress testを追加（作業branch）。
- [x] PR Run #3394 attempt 2（code head `05ff52bd7912b5bac968a04b055a1129301f8d13`）でValidate / Chromium E2E / Package Extension success。docs/handoff/progress-log更新後の最新PR Run #3401（head `a1f771c9dc89ba9e29338b4e986ad6a7494030f0`）でも3項目すべてsuccess。Official Product JSON auditはworkflow条件によりskip（本PR対象外）。初回Chromium E2Eは`packages.microsoft.com`のHTTP 403で依存導入前に失敗し、job rerunで成功。
- [ ] Windows Chrome for Testing E2Eを確認する。workflowは`workflow_dispatch`またはmain pushで起動し、pull_requestでは起動しない。
- [ ] 実PCの通常版Chromeで新しいCSV列を確認し、cache hit / parse count / bytes / parseMs / 検知遅延を採取する。実機計測前にCPU%や本番速度改善を断定しない。

### P2-5. Cart Add POSTのredirect・応答origin検証

- [x] `/cart/add.js` POSTのfetchに `redirect: "error"` を指定し、redirectを拒否する。
- [x] 応答URLをURLとして解析し、公式ストアoriginと一致すること、および `response.redirected === false` を確認する。
- [x] HTTP非成功・URL parse失敗・別origin・redirect・JSON parse失敗・items配列を持たない応答を成功扱いせず、既存の `CART_ADD_ATTEMPT_UNCERTAIN` 経路へ送る。POST後の不確定状態ではP1-2の永続lockを維持し、自動再送しない。
- [x] 既存の不確定ロック回帰テストにredirect / cross-origin / malformed responseのfail-closed source assertionsを追加。Validate / Chromium E2Eで検証予定。
- [x] PR #333 Run #3419でValidate / Chromium E2E / Package Extension success。Windows Chrome for Testing E2Eはmain反映後に確認する。実ショップのCart / Checkoutへはテスト通信しない。

## 6. 機能領域別の継続要件

### 商品検知・カタログ未登録候補
- [x] 自由キーワードによる新商品候補検知（PR #106）。
- [x] カタログ未登録候補の安全な候補化（PR #107）。
- [x] 類似商品・コード衝突・URL不明を自動購入へ進めない。
- [ ] 複数候補時に識別根拠と優先順位を表示する。
- [ ] 商品コード・登録名・シリーズ名・公式名・Handle・URLの関係をログで確認する。

### Product JSON・Variant・在庫
- [x] 登録Variant ID優先照合と一意SKU／完全オプション組の補完（PR #108）。
- [x] Product / Variant双方のavailable状態と5秒以内の鮮度ゲート（PR #108・#140）。
- [x] 不明・矛盾・通信失敗・鮮度切れを停止（PR #140）。
- [ ] P0-1 A041の不一致時フォールバックを修正する。
- [ ] 公式Product JSONから全Variantと画像情報を収集・監査できるようにする。
- [ ] 売り切れVariantだけの場合にカートへ進まないことを維持する。

### カート・Checkout・順番待ち
- [x] カート全体のVariant ID・商品名・数量照合。
- [x] 余計な商品・重複・数量違いでCheckoutを遮断。
- [x] Checkout遷移要求・到達・待機開始・通過を記録。
- [x] 遷移タイムアウト・待機エラー・二重遷移を安全停止。
- [x] P0-2のnull / 0計測を修正（PR #186 main反映済み）。
- [x] P0-3の新規Checkout URL等のログ保管を修正（PR #187 main反映済み）。公開済みFull Backupの既存対応は別途ユーザー判断待ち。
- [ ] 実サイトの待機列表示と区間計測を検知のみ・安全な条件で確認する。P1-7のqueue entered / released計測と同じpurchase sessionで記録する。

### 監視・実行制御
- [x] 日本時間11:55から監視し、毎日の作動はユーザーが明示的に確定する（Popupの明示ボタンがCONFIRM_DAILY_RUN / CANCEL_DAILY_RUNを送り、Backgroundは当日dailyConfirmedDateが一致しない限り監視しない。`test-monitor-control-utils.mjs`で11:55境界・12:10終了、`test-monitor-ownership.mjs`で当日確認済み条件を検証）。
- [x] 監視所有者タブを一つに保ち、複数タブによる通信重複を避ける（`test-monitor-ownership.mjs`で複数タブ選択・古いイベント・購入中の所有者固定・直列化を検証）。
- [x] 1秒ポーリング＋MutationObserverを維持し、不要な再読み込み・画面遷移を避ける（`test-monitor-control-utils.mjs` / `test-dom-mutation-scheduler.mjs`で1秒間隔・Observer・フレーム重複抑止を検証）。
- [x] 通信キャンセル・generation管理で古い処理が新しい状態を上書きしない（`test-monitor-network-cancellation.mjs` / Product JSON retry・handoff testsでAbort・旧応答破棄・再開後の世代分離を検証）。
- [x] トップページと一覧ページの候補を統合する（`test-cross-page-aggregation.mjs` / `test-collection-detection.mjs`でTTL・重複排除・在庫矛盾時unknownを検証）。
- [x] first-seenの再送はBackgroundのsession storageで日本時間当日・ページ種別・商品単位に重複抑止する（`test-page-comparison.mjs`でcontent script再生成9回→永続記録1件を確認）。
- [x] stock-state-changeは既知状態の連続2回確認を要求し、unknown・単発揺れ・元状態への復帰を無視する（`test-page-comparison.mjs`）。
- [x] Backgroundのpage-comparison metric check/writeを直列化し、同一商品・同一ページ・同一stockStateの5秒以内の重複だけを抑止する（PR #248）。異なる状態・別ページのイベントは保持し、状態反転と5秒経過後の再イベントは許可する。
- [ ] 実利用で報告されたstock-state-change重複の発生経路をログから特定し、同一遷移の再送か別ページ由来の正当な変化かを区別する。
- [ ] サーバー時刻同期・PC時刻との差・発売時刻カウントダウンを検証する。

### UI・通知
- [x] 希望商品最大3枠・優先順位・選択商品だけ購入対象。
- [x] 商品別に進行可能／要確認／停止の状態を表示。
- [x] Discord通知イベント・重複抑止・イベント別ON/OFF・Webhook URLをバックアップに含めない設計（PR #114〜#116）。
- [ ] 商品別の検知・JSON取得・Variant・カート検証・Checkout・停止理由を一貫して表示する。
- [ ] Chrome Service WorkerでWebhook設定値・utility読み込み・接続テストを実機再確認する。
- [ ] Discordチャンネルとスマートフォンへの実通知到達を確認する。

### ログ・診断・カタログ・画像
- [ ] first-seenからCheckout到達／待機列通過／画面到達までの区間を計測する。Checkout区間はP1-7のキュー滞在・Checkout準備時間の分離定義を共用する。
- [x] 通信エラー・HTTP状態・応答サイズ・失敗理由を記録する（`test-monitor-timing.mjs` / `test-product-json-diagnostics.mjs`でHTML通信状態・responseBytes・HTTP metadata・network failure・bounded response previewを検証）。
- [x] 重要診断ログと通常性能ログを分離する（`test-performance-log-utils.mjs`で通常／重要枠の独立保持・統合exportを検証）。
- [x] 20,000件規模のログ保持・JSON/CSV出力を確認する（`test-performance-log-utils.mjs` / `test-popup-export-utils.mjs`で20,000件上限・byte上限・JSON/CSV列を検証）。
- [x] 新規Checkout診断・navigation trace・backup exportでは生Checkout URL／pathname・session識別情報を保存せず、host／route classへredactする（PR #187、`test-checkout-privacy.mjs` / `test-checkout-navigation-trace.mjs`）。
- [x] Webhook URL・Cookie・Authorization（Bearer/Basic以外も含む）・token/session・メールアドレス・Checkout/auth URL・request/response body系フィールドが通常／重要ログ保存とJSON／CSV exportへ混入しないことを専用テストで確認（PR #252・#253）。
- [x] extension/catalog.jsonを商品カタログ正本として維持し、docs/product-catalog.mdと同期する（catalog sync・Markdown generatorのValidate testを維持）。
- [ ] 商品コード順・親子シリーズ・枝番・公式名・Handle・URL・Variant IDの対応を維持する。
- [ ] 未確認情報を推測で補完せず、未確認として扱う。
- [x] 既存画像・手動割当・登録済みURLを保護し、誤上書き・無駄な再取得をしない（`test-thumbnails.mjs` / `test-thumbnail-collector.mjs`で手動画像保護・手動画像商品の再取得抑止・割当済み画像除外を検証）。
- [x] PC移行時にカタログ・画像・希望枠・学習済み情報・設定を保持する（`test-backup-utils.mjs`でbackup envelope・複数PC候補統合・画像・Product JSON／HTML履歴・希望枠・設定保持を検証。AUD-002既存追跡ログの独立PC保全は別項目で継続）。

## 7. AUD監査一覧

| AUD | 内容 | 状態 | 完了・残作業 |
|---|---|---|---|
| AUD-001 | purchaseSession更新の直列化 | 完了 | PR #131・#134。競合テストとmain CI確認 |
| AUD-002 | 既存追跡データの保全 | 一部完了 | PR #135で新規ログのGit混入防止。既存4ファイルのPC別バックアップ・SHA-256・復元確認待ち |
| AUD-003 | 仕様・テスト計画と実装の整合 | 完了 | PR #137・#138 |
| AUD-004 | package.json / package-lock.json整備 | 完了 | Node.js 24 / Playwright固定、npm ci |
| AUD-005 | 大型ファイル責務分離 | 完了 | Content Script監視・DOM collector・Background監視所有者・Popup UI／Storage orchestrationの責務境界を分離・テスト済み。旧PR #174/#165を監査し、Validate入口は現状維持と判断 |
| AUD-006 | JS構文・Manifest自動検証 | 完了 | 構文検査・依存関係検査 |
| AUD-007 | Checkout Observer負荷改善 | 計測基盤・オフライン最適化済み／実利用比較待ち | PR #226でcallback／record／inspect／text読取時間を計測、PR #234でinspect内の本文再読取を抑止、PR #236でcallback集約をfixture検証。実利用ログでcoalesce率・CPU代理指標・検知遅延を比較 |
| AUD-008 | 監視通信量・CPU・検知速度改善 | 計測基盤実装済み／実利用比較待ち | request数・HTTP状態・応答サイズ・DOM／JSON／Storage／Observer処理時間の計測列を実装済み。実利用ログのp50/p95・失敗率・検知遅延を比較してから最適化 |
| AUD-009 | 過去PR改善の再設計・統合 | 完了 | PR #139〜#141等で現行mainへ再設計反映 |

## 8. PR・リリース運用

- 大きな変更は独立した小さなPRに分ける。
- A041照合とCheckout計測は別PRにする。Checkout URLログ保管も独立した監査・修正単位にする。
- PRごとに関連テスト、Validate、Chromium E2E、差分レビューを実施する。
- 全チェック成功後にSquash Mergeし、mainのValidate / Chromium E2E / Package ExtensionとZIP artifactを確認する。
- manifest.json / package.json / package-lock.jsonのpatch versionを必ず同期する。
- Actions利用枠がない期間はローカル検証を進める。未実行テストを成功扱いにしない。
- PR #174の検証が終わる前に、後続PRへ同じ購入処理の変更を重ねない。
- リポジトリを公開してActions枠を回避しない。

## 9. ローカル検証の標準入口

まず作業ブランチ・Node.js・未コミット変更を確認する。

```powershell
node -v
git status --short --branch
git branch --show-current
```

依存関係を整え、重点テストを実行する。

```powershell
npm ci
npm run validate
npm run check:syntax
npm run test:manifest
npm run test:batch
node scripts/test-cart-validation.mjs
node scripts/test-purchase-network.mjs
node scripts/test-purchase-session-queue.mjs
node scripts/test-monitor-network-cancellation.mjs
node scripts/test-monitor-ownership.mjs
node scripts/test-product-json-retry.mjs
node scripts/test-batch-communication.mjs
npm run test:e2e
```

実際のscript名・package scriptsに合わせて実行対象を確認する。ローカル実行結果はコマンド・終了コード・Node.jsバージョン・ブランチ・作業ツリー状態とともに記録する。Chromium E2Eはmock/fixtureで実施し、実ショップで注文・決済しない。

## 10. 既知の実測課題・再確認リスト

- [ ] A035 Product JSON HTTP 404（Variant ID 49705257763056）。
- [ ] A036（49831452737776）、A039（50407719010544）、Z072-9（50481458151664）、Z060-2（49734474694896）、Z048-8（49487400534256）の照合状況。
- [ ] A039の `.js?variant=...` URLがHTTP 404となった件。
- [ ] A040の登録コードとSKU不一致時の扱い。
- [ ] Z072-2の登録名と公式タイトル不一致時の扱い。
- [ ] PR #248後の実利用ログでfirst-seenが約30秒おきに繰り返される事象が解消しているか確認する。Backgroundのsession storage日次抑止はfixtureで検証済みだが、実機での再発有無は未確認。
- [ ] 約4分10秒の監視中に通信エラーが2回発生した事象。
- [ ] PR #248後の実利用ログで5秒以内の同一商品・同一ページ・同一stockState重複が再発しないか確認する。異なる状態・別ページのイベントは抑止対象外。
- [ ] 12/11実利用で2セッション・計5商品のカート検証成功を確認。Checkout準備完了まで20分56秒／24分42秒を要し、5分目標に未達。
- [ ] 12/11 image audit 10件でraw images 6〜11件からnormalized / stored 0件となった原因。
- [ ] 12/11 CSVでDOM cache hitは0。対象カード内の再利用機会が存在したかを確認。

実測の事実・推定・コード上の懸念を区別する。3商品のCheckout到達実績は有益だが、A041の照合安全性やCheckout計測の正確性が解決したことを意味しない。

## 11. 完了済み主要マイルストーン（履歴）

- PR #106：自由キーワードによる新商品検知。
- PR #107：未登録商品候補の安全な候補化。
- PR #108：Variant選択・在庫鮮度確認。
- PR #109：商品別状態表示。
- PR #110・#112：Checkout前処理・順番待ち計測と安全停止。
- PR #114〜#116：Discord通知・Webhook設定・重複抑止・バックアップ移行。
- PR #131・#134：purchaseSession更新の直列化と古い画面からの更新防止。
- PR #135：新規review-uploadデータのGit混入防止。既存4データは保全継続。
- PR #137・#138：仕様・性能ガイド・テスト計画の整合。
- PR #139〜#141：手動画像保護、在庫ゲート再設計、D002画像復元。
- PR #150〜#164：Popup / Content Scriptの段階的分割、DOM商品収集分離。
- PR #166：監視タイマー・状態管理分離。
- PR #167：Webhook関連修正（Chrome実機の接続問題は再確認待ち）。
- PR #173：Background検知判断の分離。
- PR #191：購入前照合処理の専用モジュール化（Squash Merge、main Run #1309 Validate / Chromium E2E / Package Extension success）。
- PR #192：DOMキャッシュ計測値の性能CSV出力追加（Squash Merge済み、merge commit `92d48ac635b485b04f117418213c1da319f6f758`）。
- PR #193：P1-3のProduct JSON先読み／購入前照合GET重複を本番request utilityの通信mockで再現（Squash Merge済み、Run #1339 Validate / Chromium E2E / Package Extension success、artifact `Mellojoy-Quick-Purchase-0.1.7`）。
- PR #194：P1-5のProduct JSON raw / normalized / sanitized / stored画像監査を追加しSquash Merge済み。PR Run #1370とmain Run #1371成功。
- PR #201：Popup発見候補DOM描画・選択UIを `popup-discovery-ui.js` へ分離しSquash Merge済み。PR Run #1511、main Run #1512でCI成功。main ZIP `0.1.7`（145,800 bytes）を確認。
- PR #252：全ログsourceの共通sanitizerを新規保存・export・backup export/import/mergeへ適用。main Run #2146 Validate / Chromium E2E / Package Extension成功。
- PR #253：Authorization任意scheme・旧discordapp.com Webhook・request/response body系フィールドを追加redact。PR Run #2164、main Run #2168のValidate / Chromium E2E / Package Extension成功。
- PR #174：旧Batch purchase preflight案を含むPR。PR #191でpreflight分離をmain反映後、残差分を監査してクローズ。重複コード・workflow差分の再取り込みは不要。

### 最新main基準の再点検（2026-12-11）

- 再点検基準: main `bf50543072caef723e0370bae71c4696fbffe750`（AUD-005責務監査完了）。
- オープンPR: 0件。旧PR #174 / #165は差分監査済みで、後続mainと重複する変更の再取り込みは不要。
- PR #255「fix: serialize popup storage mutations」はSquash Merge済み（merge commit `6d38d8b82993ba0756bd3f3af5325cb8a37ed04a`）。PR Run #2182はValidate / Chromium E2E成功、Package ExtensionはPRイベント条件によりskip。main Run #2183はValidate / Chromium E2E / Package Extensionすべて成功。
- 最新main Run #2189（`bf50543072caef723e0370bae71c4696fbffe750`）もValidate / Chromium E2E / Package Extensionすべて成功。
- Run #2178 / #2179の失敗はrunner未起動ではなくValidate job内のmanifest / catalog validation step。後続Run #2180〜#2183と#2189は成功している。失敗の再発を示す最新main上の証拠はない。

**オフラインで完了済みと判断した領域:**
- AUD-005 / P1-2: Content Script監視・poll state・DOM collector・Background ownership・Popup UI / Storageの責務分離。PR #206〜#208、#232〜#244、#249、#255等をmain反映し、fixture / CIで検証済み。
- P1-8: 新規ログ保存とJSON / CSV / backup export / import / mergeの共通sanitizer。PR #252 / #253でテスト済み。
- P2-2: Checkout Observer callback集約と本文再読取抑止。PR #234 / #236でオフラインfixture検証済み。
- P2-3: 監視通信・Product JSON・DOM / Storage / Observer処理時間の計測基盤は実装済み。実利用比較前にCPU・通信頻度をさらに変更しない。

**引き続き実機・ユーザー操作を待つ領域:**
- A041公式Product JSON全Variant照合、AUD-002のPC別バックアップ / SHA-256 / 復元確認、P0-3公開済みバックアップへの対応判断。
- P1-3 Product JSON handoff実利用効果、P1-4 cache hit再利用機会、P1-5画像raw形式、P1-7 queue / Checkout区間計測。
- P2-1 / P2-2 / P2-3の実利用比較、Webhook実通知、時刻同期、stock-state-change重複の実利用再確認。

**残るオフライン候補:** 発見候補UIはURL完全一致・商品コード衝突・名称一致の識別根拠とリスク表示をすでに実装している。一方、複数の既存候補が並ぶ場合の根拠別優先順位表示は未確認・未実装の余地がある。実装する場合も表示専用の順位付けに限定し、自動統合・自動登録・購入対象への追加は行わない。購入・監視・通信・Variant照合のコア経路を変更する根拠は、現時点のオフライン証拠からは見つかっていない。


## 12. 直近の実行順（2026-12-11更新）

1. **P1-7 Checkout順番待ちの分解・改善。** 12/11実測の20分56秒／24分42秒をベースラインとして、queue entered / releasedとCheckout準備時間を分離する。5分以内を目標とするが、正規キューの回避やサイト制御の迂回はしない。
2. **P1-5 画像正規化の原因特定。** raw imagesがarray/stringで存在する一方normalized以降0件。raw string形式とnormalizerの条件を照合し、根拠を得てから最小修正する。
3. **P1-3 PR #218の実利用効果確認。** 12/11ログはmerge前なので、次回のPR #218反映済みログでhandoff counter・Product JSON GET dispatch数・失敗率を確認する。
4. **P1-4 CSV計測の継続確認。** 12/11 CSVで124列・3,757行・新DOM計測列を確認済み。cache hit 0は再利用機会の有無を調べるまで不具合と断定しない。
5. **A041公式照合はユーザー指示により一時保留。** A041は未確認・購入対象外のまま維持し、商品台帳・Variant ID・URL・画像は変更しない。
6. **AUD-002のPC別バックアップ・SHA-256・復元確認。** ユーザーのPC操作が必要。確認前に既存追跡ファイルを削除・追跡解除・書換えしない。
7. **AUD-005の残作業を最新main基準で小さく分離する。** Content Scriptの今回の境界分離は完了。旧PR #174/#165、Background / Popup / Validateの残差分を評価する。
8. P2のObserver・監視通信・CPU改善を変更前ベースラインに基づいて進める。
9. 実機は検知のみモード・ユーザー操作で確認し、注文確定・本人認証・決済は手動のまま維持する。


### P1-2 次の実装候補（2026-12-11）

- 作業ブランチ: `refactor/p1-2-shopify-url-utils-mainline`（最新main `37392ccb761c5d3e3d0dbe658012fbe023ed9b79` 基準）。
- `extension/shopify-url-utils.js` を追加し、純粋関数 `parseOfficialProductHandle` と `shopifyAjaxPath` を集約。
- Content Scriptは薄いwrapperからutilityを呼び、購入前照合へ同じwrapperを注入する。Shopifyの `routes.root` は呼び出し時に読み、locale prefixを維持する。
- ManifestでutilityをPreflight / Content Scriptより前にロード。ValidateとManifest dependency testに読み込み順を追加。
- A035日本語Handle、URL拒否条件、Ajax root正規化、既存HTTP 404 fixture、batch communication fixtureを更新。
- 監視周期、MutationObserver、Product JSON fetch / retry / abort、在庫鮮度、Variant照合、cart/add.js POST、Checkout遷移、Storage、カタログ・画像・Variant ID・既存backupは変更しない。
- PR #204はSquash Merge済み。main SHA `b17e91e00b6accba6c8077a4fdcd2a8587efa6a8`。main Run #1538の3ジョブ成功。ZIP artifact `Mellojoy-Quick-Purchase-0.1.7`（146,314 bytes、SHA-256 `bfbc3b33a045725f88524e06eed8ff7fbcd2942b877910a8bada33668532923d`）を取得し、ZIP整合性・Manifest・utility同梱を確認。


### PR #204 完了（2026-12-11）

- Squash Merge: `b17e91e00b6accba6c8077a4fdcd2a8587efa6a8`。
- main Run #1538: Validate / Chromium E2E / Package Extension success。
- Artifact: `Mellojoy-Quick-Purchase-0.1.7`、146,314 bytes、SHA-256 `bfbc3b33a045725f88524e06eed8ff7fbcd2942b877910a8bada33668532923d`。ZIP test成功。
- 次のP1-2はContent Script監視制御／DOM collector境界の静的処理を候補にする。監視間隔・generation・Abort・購入状態所有権を変えない。


### P1-2 Content Script監視ページ判定の分離（2026-12-11）

- `isMonitorablePage(pathname, sessionStatus)` を `monitor-control-utils.js` へ移動し、content.jsから共通utilityを参照。
- Top / 商品ページopening-product / 商品ページidle / collection / checkoutの境界テストを追加。
- MutationObserver、1秒interval、request gate / generation / Abort、Product JSON取得、dispatch、購入handler、cart POST、Checkout、Storage schemaは変更しない。
- 詳細調査: `docs/aud005-content-monitor-boundary-investigation-2026-12-11.md`。


### P1-2 polling state machineの純粋状態分離（PR #207 main反映済み・2026-12-11）

- 通常ページpoll / collection pollのin-flight、nextAt、failureCountを独立utilityへ分離。
- fetch、request gate / Abort、owner、HTTP policy、DOMParser、dispatchはContent Script側に維持。
- DOM scan executorのmonitorable page判定もmonitor-control-utilsへ委譲し、重複判定を解消。
- PR #207 Squash Merge: `0e154a6abf8b07d602f0b43ca0db4f14cfc2f57e`。PR Run #1584 / Push Run #1583のValidate・Chromium E2E・Package Extension成功。
- DOM scan executorのページ判定もmonitor-control-utilsへ統一。


### P1-2 DOM collector adapterの環境依存境界分離（PR #208 main反映済み・2026-12-11）

- Content Script内のcollector設定組み立て（regex / visibility / button text / official image URL / origin / document / CSS.escape）を専用adapterへ移す。
- visible / buttonTextはCheckout・購入処理でも使うためContent Scriptに残し、adapterへ注入する。
- Variant ID parserは購入処理からの共有参照を維持し、collector本体の抽出規則・WeakMap cache・metricsは変更しない。


### P1-2責務分離完了記録（2026-12-11）

- PR #206: monitorable page gateをmonitor-control-utilsへ集約。Merge commit `6ff2cb53038aac7f435e9b17db1531b9f835f458`。PR Validate / Chromium E2E成功、Push Package Extension成功。main Run #1558の3ジョブ成功。
- PR #207: polling state machineを分離。Merge commit `0e154a6abf8b07d602f0b43ca0db4f14cfc2f57e`。1秒間隔・既存backoff・3回連続失敗停止・cross-channel stopを維持。
- PR #208: DOM collector adapterを分離。Merge commit `264899375f1456dacb344987154dc44170685647`。official image allowlist、visible / buttonText共有、Variant ID parser、collector cache / metrics契約を維持。
- PR #248: Background page-comparison metric persistenceを直列化し、5秒以内の同一商品・ページ・stockState重複を抑止。状態反転・別ページ・window経過後のイベントは保持（merge commit `647e275ebd105c9b8a0790627f30447515a7dfa9`）。
- PR #249: Background monitor ownershipの純粋判定を専用utilityへ分離。Merge commit `73747b8cab333a9e1c17305cb29fbf0e00586147`。PR Validate / Chromium E2E、main Run #48750412136のValidate / Chromium E2E / Package Extension成功。
- main Run #1607: Validate / Chromium E2E / Package Extensionすべて成功。
- PR #255: Popup Storage mutationをutility単位で直列化。PR Run #2182 Validate / Chromium E2E成功。Squash Merge `6d38d8b82993ba0756bd3f3af5325cb8a37ed04a`。main Run #2183 Validate / Chromium E2E / Package Extension成功。main ZIP `0.1.9`（159,061 bytes、SHA-256 `f8099de05bd416e68cdda885d7bd4382ca48f042ece6002a0395ef37254fb1ba`）artifactを生成。
- P1-2 / AUD-005の現行main責務分離は完了。Content Script監視制御・polling state・DOM collector・Background監視所有者・Popup Storage orchestrationを独立テスト付きで分離済み。旧PR #174/#165の残差分監査も完了し、追加取り込みは不要。


### P1-3 fresh Product JSON prefetch引継ぎ（PR #210 main反映済み・2026-12-11）

- Merge commit: `919e93bfa55301eb092d6e85ea3285727230dcea`。
- START_BATCH_PURCHASEのみ、保存完了済み・5秒以内・旧generation一致のProduct JSONを新generationへretagして購入前照合に再利用。
- PR #218でin-flight snapshot GETとpreflight GETのPromise共有・request ownership移管を実装済み。Abort ownership・generation guard・5秒鮮度条件を維持。実利用ログはPR #218 merge前のため、次回ログで効果を確認する。


### P1-3 in-flight Product JSON request handoff（PR #218・CI確認済み）

- Branch: `p1-3/inflight-product-json-handoff`。
- 選択batch candidateのHandleと一致するsnapshot GETだけをrequest gateの新generationへretag。選択外の監視通信は従来どおりAbort。
- snapshot GETのPromiseをin-flight mapで共有し、batch preflightが同一GETの結果を利用。snapshot保存確認後のJSONのみ引き継ぐ。
- request ownershipはpurchase sessionのsessionId / startedAtと照合。手動キャンセル・preflight abort・owner change / generation invalidationは元GETへ伝播する。
- 完了時に5秒鮮度を再検証。Abort / timeout / network failure / ownership mismatch / stale resultでは代替GETを発行せず停止する。
- 既存のVariant照合・Product/Variant availability・5秒在庫鮮度・cart/add.js POST・カート照合・Checkout処理は変更しない。
- PR #218のPush Run #1740: Validate / Chromium E2E / Package Extension success。PR Run #1741: Validate / Chromium E2E success、Package Extension skipped（PR event条件）。
- `productJsonInFlightHandoffCount`を性能CSVにも追加。PR #218 Squash Merge済み（merge commit `1f06606427fee4fb527df3f0782af11caa2f7eab`）。main Run #1750のValidate / Chromium E2E / Package Extension成功。artifact `Mellojoy-Quick-Purchase-0.1.7`（149,777 bytes、SHA-256 `79fe211b15ae851062fb0b2e5612d5174119f7b3b76a46ec9c9f99881bd1aa53`）を取得しZIP integrity・Manifest・handoff filesを確認。
- 12/11 Performance JSON/CSVは03:03Z出力でPR #218 merge（03:40Z）より前。CSVにhandoff列がないため、同日のログでは新実装の実利用ヒットを評価できない。


### 2026-12-11 AUD-005 Popup UI境界の再監査

- `popup-series-ui.js` と `popup-image-library-ui.js` はDOM描画・イベントUIを専用moduleへ分離済み。両moduleにChrome Storage / Runtime / fetchへの直接アクセスがないことを確認。
- `test-popup-series-ui.mjs` / `test-popup-image-library-ui.mjs` があり、main Validateの該当ステップは成功。
- `popup.js`にはStorage read/write、手動画像割当時の候補更新、割当済み画像prune、refresh orchestrationが残る。画像割当・シリーズ編集・発見候補更新のread-modify-writeを各utility内で直列化し、同時操作でのlost updateをfixture testで検証済み（PR #255）。
- `validate.mjs`の検査グループ分割は評価済み。現状の検証入口・CI条件を維持する方が安全と判断し、不要な分割は行わない。


## P0: Playwright Chromium E2E failure diagnostics

- [x] On Chromium extension E2E failure, save screenshots for open pages and a Playwright Trace archive (trace.zip) using the existing offline-fixture browser context. Trace capture includes screenshots, DOM snapshots, and sources.
- [x] Upload diagnostics from the Chromium E2E job only after failure; retain the artifact for 7 days. Successful runs do not upload diagnostic artifacts.
- [x] Add a Node fixture test for diagnostic capture, including a screenshot failure that must not prevent Trace saving.
- [ ] Confirm the first CI run produces a downloadable artifact on an intentionally failing diagnostic fixture or a naturally failing E2E run. Do not introduce a live-store request or order action to force a failure.
- [ ] Review artifact contents and size after the first failure capture; adjust the 7-day retention or page-count bound only if evidence requires it.

Safety: this changes test diagnostics and CI artifact handling only. The E2E continues to fulfill store-origin requests locally; no real cart, Checkout, order, or payment request is introduced. The diagnostic helper caps screenshots at eight open pages and reports capture errors without masking the original test failure.

- PR #261 Run #2325: Validate success, Chromium E2E success, diagnostics helper test success; Package Extension skipped by the existing pull_request condition. The failure-only upload step was correctly skipped on a passing E2E. A failure artifact remains unobserved because no failure was intentionally injected.


### PR #261 main integration
- PR #261 was Squash Merged as commit `7835f38447d32f2edc8536fbd639fb2f3e827a30`.
- Main Run #2328 / `48898423283`: Validate / Chromium E2E / Package Extension all success. The failure-only diagnostic upload step was skipped because E2E passed, as intended.
- Main extension artifact `Mellojoy-Quick-Purchase-0.1.9`: 159,061 bytes; SHA-256 `d3b1a33e8d4e264f254dca270bed9faf80b43cad7a0a46b0ad81155a4d923b95`.
- Real failure-artifact download remains unobserved. PR #262 adds a headless, local-only Playwright integration fixture that verifies a genuine PNG screenshot and ZIP Trace archive without intentionally failing the main E2E or contacting the shop.

### PR #262 real Playwright Trace integration
- PR #262 was Squash Merged as `20faa9a674a88f3a7f2005a0185ebee550b8ab22`.
- PR Run #2331 / `48898769394`: Validate and Chromium E2E success; real Playwright diagnostics fixture passed; Package Extension skipped by PR condition.
- Branch Push Run #2330 / `48898755199`: Validate / Chromium E2E / Package Extension all success.
- Main Run #2332 / `48899036886`: Validate / Chromium E2E / Package Extension all success.
- Main v0.1.9 artifact: 159,061 bytes; SHA-256 `97b499e721ed8ca7bb94fe1950bc8b47af8aaff847356d098eeb270ccee08dee`.
- The new integration test verified a genuine PNG screenshot and a non-empty ZIP Trace archive from a local-only page. The failure-only CI upload remains untriggered because all E2E runs passed; no live-store or forced-order failure was used.


## Playwright E2E diagnostics roadmap

1. [x] **P0-1 — failure-cause classification:** classify known E2E failures into service-worker / popup / product detection / Product JSON communication / Variant identity / cart verification / Checkout navigation / generic communication. Keep the original assertion, stack, screenshots, Trace, and existing AUD diagnostics as detailed evidence; classification is a compact index, not a replacement.
2. [x] **P0-2 — detection-to-Product-JSON timing:** extend the offline-fixture E2E to assert detection-to-JSON start latency, Product JSON request durations, request / retry counts, and pre-cart / cart-add timing from the existing persisted critical purchase-flow metric. Preserve production timing semantics and avoid duplicate AUD or performance-log records.
3. [ ] **P1-1 — Windows Chrome E2E:** GitHub-hosted `windows-latest` manual workflow added; first cloud Windows Chrome run pending. Self-hosted PR #266 workflow remains optional for physical-PC validation.
4. [x] **P1-2 — Service Worker recovery:** Chromium MV3 Worker stop/restart + Storage recovery, Background stale-generation / duplicate-message handling, and Content Script one-shot cart-add POST guard verified with isolated fixtures.

Safety: do not change purchase execution, cart / Checkout / order handling, product catalog, Variant mappings, or live-store request behavior as part of test-infrastructure work. Keep mock-only store-origin routing and the zero order-submission assertion. Monitor CI duration and artifact size; use small PRs and Squash Merge only after PR checks and main verification pass.


### P1-1 Windows Chrome E2E（GitHub-hosted優先）
- [x] PR #266 adds the optional manual self-hosted workflow for `[self-hosted, Windows, X64, mellojoy-ci]` physical-PC Chrome validation.
- [x] This branch adds `.github/workflows/github-hosted-windows-chrome-e2e.yml`, a manual-only `windows-latest` workflow that runs without the user's PC or self-hosted runner.
- [x] Both Windows workflows verify installed Google Chrome stable, use `PLAYWRIGHT_CHANNEL=chrome`, run the existing offline/mock E2E, and upload diagnostics only after failure (7-day retention). Normal Ubuntu CI remains unchanged.
- [ ] First GitHub-hosted Windows Chrome run is pending; dispatch it from Actions after this PR is merged. Self-hosted validation is optional and no longer blocks P1-1 cloud verification.
- [x] All store-origin requests remain locally fulfilled by the existing E2E route; no live cart, Checkout, order, or payment request is introduced.


## 2026-12-12 — P1-1 Windows-hosted Chromium E2E成功・P1-2開始条件達成

- PR #270「Fix Windows extension E2E browser selection」をCI成功後にSquash Merge。Merge commit / main SHA: `1046b307d2644b61d1f1a1e5ee32e85bdabbeebd`。
- GitHub-hosted Windows workflow Run #5 / run ID `48918837701`、job ID `150452605418`、branch `main`、head SHA `1046b307d2644b61d1f1a1e5ee32e85bdabbeebd`: overall success。
- Runner: Windows Server 2025。Google Chrome stable 158.0.8127.108の存在を確認。拡張機能E2E自体はPlaywright Chromium 143.0.7499.4（PLAYWRIGHT_CHANNEL=chromium）で実行。Chrome本体での拡張機能起動検証とは区別する。
- E2E log: Manifest V3 Service Worker / Popup起動、MAIN-world bridge、Content Scriptの商品JSON取得、Product / Variant ID照合、A035 HTTP 404時のHTML fallback、誤Variant・誤商品コード・HTML failure時のcart追加前停止、cart内容検証、Checkout前処理・遷移・模擬待機計測を確認。
- Checkout遷移未到達のAlarm timeout、明示待機エラー時の停止、Checkout二重遷移抑止もPASS。注文送信・決済要求は0。
- すべてPlaywright local mock / fixture内で実施。実ショップ・実カート・実Checkout・注文・決済・Discord通信なし。
- P1-1のWindows-hosted mock E2Eゲートを達成。次はP1-2 Service Worker termination/restart、persisted state recovery、generation ownership、duplicate-action preventionのfixture設計・実装へ進む。


## 2026-12-12 — P1-2 Service Worker recovery fixture first milestone

- PR #271 was Squash Merged after Validate / Chromium E2E success. Merge commit: `0b44929919845685032a7615af06d55d386e45b0`.
- PR #272 added `scripts/test-service-worker-recovery.mjs`, registered `npm run test:service-worker-recovery`, and wired it into `.github/workflows/validate.yml`.
- PR #272 Squash Merge: `8c1f6d1a55d4d6b8562bad044e02a85a78f1fa52`. PR head: `d2b27e7c8dbe43104868edc5ebbafc40274299ec`.
- PR Run #2385 / run ID `48919653019`: Validate success, Chromium E2E success, Package Extension skipped by PR event condition. Push Run #2384 / run ID `48919647654`: Validate / Chromium E2E / Package Extension all success.
- New fixture creates fresh worker-scoped VM globals, queue, and purchase-session store while retaining a shared mock persistent Storage area. It verifies persisted purchase session / enabled / daily confirmation recovery, stale session response rejection, and exactly one successful preflight-to-adding-to-cart state claim under concurrent calls.
- Existing `test-monitor-network-cancellation.mjs` already covers generation invalidation, abort, delayed old-response discard, and fresh-generation response acceptance; existing `test-purchase-session-queue.mjs` covers the shared single-writer queue. These are complementary tests, not a claim that real Chrome forcibly terminated and restarted the worker during E2E.
- No production code, Storage schema, catalog, Variant mapping, or purchase execution behavior changed. Tests use mock storage only; no live store, real cart, Checkout, order, payment, or Discord traffic.
- **P1-2 remains in progress.** Remaining: real Chromium extension E2E that explicitly terminates/restarts the MV3 Service Worker and checks persisted recovery; end-to-end generation ownership across worker restart; duplicate runtime message/action delivery guard including proof that cart-add dispatch count remains zero in duplicate/stale cases. Keep all network paths mocked and preserve the no-order/no-payment boundary.


## 2026-12-12 — P1-2 Service Worker recovery / generation / duplicate cart-add guard 完了

- PR #275: Chromium MV3 Service WorkerをChrome internals UIで明示的にStop→STOPPED観測→Start→RUNNING観測し、`chrome.storage.local`の`enabled` / `dailyConfirmedDate` / `purchaseSession`が維持される実ブラウザーfixtureを追加。Squash Merge commit: `30daff67fb9bc79e499dd0ed2af3b706efbb5bd5`。
- PR #276: Backgroundの実`PURCHASE_RESULT`分岐をmock Chrome Storage / tabsで実行し、旧`sessionId`・旧`startedAt`応答の破棄、同一結果メッセージ同時配送時の状態遷移1回・カート画面遷移要求1回を検証。Squash Merge commit: `92a267c66c4444174928e44552b95cd7a27b2951`。
- PR #277: Content Scriptにsession generation単位のone-shot cart-add POST guardを追加。現行monitor generation assertion後にclaimし、同じsessionの重複POSTおよび曖昧なPOST応答後の再送を拒否。重複起動は先行処理の`PURCHASE_RESULT`を上書きしない。旧session generationはPOST前に拒否。Squash Merge commit: `8178001810e314900449b06346bbc91f04ace86b`。
- PR #277 Push Run `48922981560`: Validate / Chromium E2E / Package Extension success。PR Run `48922986384`: Validate success。
- Validateの既存batch communication fixtureも新guard utilityを読み込み、session identityを明示して実行するよう更新。Content Script専用fixtureはmock POST counterで、同一generationは1回、duplicate / ambiguous retryは追加0回、stale generationはPOST 0回、次世代は1回を確認。
- Chromium E2E log: Service Worker stop/restart + Storage recovery PASS。実Content Script / Background / cart validation経由の初回およびA035 cart-add POSTをローカルfixtureで検証し、Checkoutページまで到達。注文送信・決済要求なし。
- 全store-origin通信はPlaywright route mock。実ショップ、実カート、実Checkout、注文、決済、Discord通信なし。注文確定・決済の自動化は引き続き禁止。
- PR #274は依頼どおり未マージのままOpen維持（PR #275の統合版に置き換わった旧試行）。P1-2はこのfixture / E2E範囲で完了。`cartAddAttemptGuard`はContent Scriptのページ寿命内のin-memory guardであり、ページ再読み込みを跨ぐ永続的なPOST履歴を保証するものではない。再読み込み後の再配送を対象にする場合は別途Background側session status gateのテストを追加する。


## 2026-12-12 — P0-3 failure diagnostic Artifact upload verification (実測完了)

- 新しいmanual-only workflow `.github/workflows/e2e-diagnostics-artifact-verification.yml` を追加。通常のChromium E2Eを失敗させず、別workflow内のoffline Playwright fixtureだけを意図的にexit 23で失敗させる。
- fixtureは外部通信を拒否したローカルHTMLだけを使い、実PNG screenshot・Playwright Trace ZIP・SHA-256 manifestを生成する。fixture stepはcontinue-on-errorとし、`steps.fixture.outcome == 'failure'` のときだけArtifactをuploadする。
- Artifact名はrun ID / attemptを含み、保存期間は7日。通常のValidate / Chromium E2E / Package Extension workflowや購入処理には影響しない。
- Validateにもupload-ready bundle生成テストを追加し、PNG / ZIP signature・file size・manifestをPR CIで確認する。
- [x] manual-only workflowをdispatchし、failure-only upload経路で生成された実Artifactを取得・内容・サイズ・SHA-256まで検証（Run `48926758692`）。
- 安全境界: live shop / cart / Checkout / order / payment / Discord requestなし。注文確定・決済の自動化なし。


### PR #279 CI / main verification
- PR #279: https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/279 — Squash Merge commit `d3914d468d79866fd902e53bf6fa4a25b61e92ce`.
- Branch Push Run #2448 / `48924661997`: Validate / Chromium E2E / Package Extension all success.
- PR Run #2449 / `48924676709`: Validate / Chromium E2E success; Package Extension skipped by pull_request condition.
- Main Run #2450 / `48924863641`: Validate / Chromium E2E / Package Extension all success.
- The new upload-ready bundle test passed in push, PR, and main Chromium E2E jobs. Main E2E logs recorded screenshot `failure-page-01.png` 15,915 bytes (SHA-256 `b9cc66e6f855be795a9eafc5d522606056d08653b9618ef34947426e0c891327`) and `trace.zip` 11,695 bytes (SHA-256 `2f45fedc851a87fad330690465a3430199e766a085a6daf38cef69bb2e2cd1f2`). The fixture also writes `artifact-manifest.json`.
- Ordinary E2Eではfailure-only uploadがskipされることを確認。別のmanual workflowでoffline fixtureだけを意図的に失敗させ、実Artifactのupload / download / integrityを検証済み。

 
## 2026-12-12 — P0-3 failure diagnostic Artifact upload 実測完了

- PR #279で追加したmanual-only workflow `.github/workflows/e2e-diagnostics-artifact-verification.yml` をmainからdispatch。
- Workflow Run: `48926758692`（workflow ID `450662237`）、job `150479036137`。結論 `success`。
- offline diagnostic fixture生成・意図的なfixture failure、failure-only Artifact upload、failure path assertionの全てsuccess。通常のChromium E2Eを失敗させず、独立fixture内だけでfailureを発生させた。
- Artifact: `chromium-e2e-diagnostics-fixture-48926758692-1`、artifact ID `16595064777`、23,528 bytes。作成 `2026-12-12T03:45:00Z`、期限 `2026-12-19T03:44:59Z`。GitHub API digest `sha256:adab00a6b9a47f3e4677d3132476c9c39d23a71519fa057daf96e85aeade1c59`。
- 実ダウンロードZIPのtestzip()はNone。内容は `artifact-manifest.json` / `failure-page-01.png` / `trace.zip`。
- PNG: 15,915 bytes、SHA-256 `b9cc66e6f855be795a9eafc5d522606056d08653b9618ef34947426e0c891327`。manifestと一致し、PNG signature valid。offline fixture画面を目視確認。
- Trace ZIP: 18,815 bytes、SHA-256 `5aec19e3da30d74b4643d19527aafbbaf28c306a400751776caf294a36e76d78`。manifestと一致し、ZIP signature / testzip() valid。
- manifest SHA-256: `5d25c2ebe717c4b77baefbd6ca9fc7692893f66c39b70c4d34e9e446a0ea00`。
- 結論: P0-3「失敗時診断アーティファクトのアップロード経路」はGitHub Actions実行・実Artifact取得・内部ファイル整合性確認まで完了。保持期間は7日。
- 安全境界: 外部通信を遮断したoffline fixtureのみ。実ショップ / cart / Checkout / order / payment / Discord通信なし。注文確定・決済の自動化なし。


## 2026-12-12 — 実利用ログ詳細分析（11:55〜12:03 JST）

対象: commit `22c735ef0bed337c1d2a2868447c42321811ab5a` で追加されたFull Backup / Performance JSON・CSV / Product JSON catalog audit JSON・CSV / Product JSON snapshots。詳細は `docs/runtime-log-analysis-2026-12-12.md`。

### 確認できた事実
- Performance JSONは1,460 records。記録範囲は2026-12-12 11:55:01〜12:03:18 JST（約8分17秒）。12:03:18以降〜12:10の記録はなく、監視窓全体の完了・停止挙動は評価できない。
- Full Backup時点（12:03:27 JST）でProduct JSON collection statusは `scheduled` のまま。予定時刻は11:55 JST、updatedAtも予約時刻のまま。通信ログ100件内に全商品収集の開始・終了記録がない。Alarm未発火または処理開始に至らなかった可能性が高いが、ブラウザー側Alarm履歴はログにないため原因は未確定。
- Catalog auditはcatalog 113件（親series 11件を除く候補102件）すべて「要確認 / not-found」、publishedProductCount=0、collectionComplete=false。一方snapshot exportは9商品・9 versionで、A039/A040/B002/Z001/Z002/Z060-2/Z072-12/Z079/Z089の公式JSONが保存されている。監査入力がsnapshotを取り込めていない。Popup監査コードのcollectedHandlesフィルターと収集状態の時系列を重点調査する。
- Purchase flowは1回、status=stopped。優先候補B002のavailable=trueを確認できず停止。productJsonRequestCount=3、retry=0、productJsonTotalMs=2,543ms、prefetchHit=0、inFlightHandoff=0、batchCount=0、cartAddStatus=0。カート追加POSTなし。B002のProduct JSON 200 snapshotは購入停止後の12:00:52 JSTに保存されており、取得タイミングが間に合っていない。
- 初回Product JSON系はHTTP 404が8件（snapshot 6、fetch 2）。A040のHTML fallbackも404、B002はHTML 200だがproductIdAvailable=false。後続のimage-auditは9商品すべてHTTP 200、保存確認true。
- Z079のsnapshotでは選択slot Z079-3のVariant ID `50408637661424` はavailable=false。Z079-4 `50408637694192` はtrue。ユーザー選択のZ079-3を自動でZ079-4へ切り替えず、停止条件を維持する。
- 画像は9/9商品でraw / normalized / sanitized / storedの件数が一致（6〜12枚）、featured imageも9/9保存。protocol-relativeのShopify CDN URL。今回のログでは画像保存欠落は再現していない。
- HTML監視は `poll-html` 326件（151.51 MiB）と `page-comparison-poll` 327件（169.16 MiB）、計653件・decoded body bytes約320.67 MiB（wire bytesではない。Content-Length / Content-Encoding未記録）。fetch時間medianは約824〜832ms、p95は約858〜868ms。2ページを別々に取得しているため、同一URL重複と断定はしないが、本文解析コスト削減とwire-byte計測の追加が必要（responseBytesはdecoded body bytes）。
- DOM metrics 733行でlink cache hit / metadata cache hitはともに0。merged-detectionは744行、changedCountは4/13/14件が反復。cardNameはcard.innerText全体を採用し、ボタン等のUI文言を含むため、署名の不安定化要因になり得る。

### 優先アクション
1. P0: collection Alarmの発火・実行・期限切れを時系列で記録し、SW休止・再起動時の回復をmockで検証。
2. P0: catalog auditが保存済み9 snapshotを受け取れなかった原因を特定。未収集・未公開・部分収集・保存済みを別状態にする。
3. P1: preflightとsnapshot collectorのcanonical handle / in-flight / fresh snapshot共有を検証。古い・別Variant・曖昧な情報は必ず停止。
4. P1: 2ページのHTML通信量、DOM再解析、検知再dispatchを減らす。サイト側のアクセス制限や待機列を回避せず、監視窓・ユーザー指定の監視間隔を守る。
5. P1: DOMカード名から購入ボタン等のUI文言を分離し、商品同一性署名を安定化。

安全判定: このログのpurchase flowはカート追加前に停止し、cart-add POSTは0。注文送信・決済なし。保存済み在庫は取得時点の観測であり、現在在庫を保証しない。


### 2026-12-12 P0 Product JSON collection Alarm recovery implementation

- PR #284 merged: `369d5e2b0ba1bbd4cc78015ec8858036fe3479b3`.
- Added `extension/product-json-collection-alarm-utils.js` and imported it in Background Service Worker.
- Reservation state is now persisted before creating the Chrome alarm. On extension install/update and browser startup, Background compares the saved date/state/scheduledFor with `chrome.alarms.get()`.
- A missing future alarm is re-created. A due-but-unfired reservation is recovered only inside 11:55–12:10 JST. After 12:10 it is marked expired; old-day, cancelled, completed, partial and error states are not rerun.
- Actual alarm firing routes through the same recovery decision. Performance diagnostics record trigger/action/reason/alarm presence.
- Offline decision tests cover missing/armed/future/due alarm, stale date, expired window, missing schedule time, cancelled/completed/running state. Validation and Chromium E2E passed.
- Not yet proven on the user's physical PC or with the next actual daily run. Keep the operational verification pending; no claim that a real alarm fired successfully.


### 2026-12-12 P0 saved Product JSON snapshot / catalog audit reconciliation

- PR #286 merged: `0f8de40f8b0a79c0a2c2c19d5c4818f8fab9e54f`.
- Root causes: Popup treated any array-valued `collectedHandles` (including empty array in `scheduled` state) as an authoritative allowlist and filtered out every saved snapshot. It also passed `productsFetched=0` as `publishedProductCount`, overriding the actual snapshot count.
- Audit now uses all saved per-handle snapshots, selecting the newest version by `fetchedAt`; the collector's current `collectedHandles` is not used to exclude snapshots from independent preflight/page fetches.
- Known snapshot count is `max(productsFetched, preparedSnapshots.length)` so a not-yet-run collection cannot report 0 when saved snapshots exist.
- Collection is considered complete for absence decisions only when state=completed, complete=true, and the scheduled date is today in Asia/Tokyo. Otherwise missing candidates remain 要確認.
- Snapshot freshness: 5-minute audit window. Older/missing/future-dated snapshots preserve identity evidence and historical observed availability, but current availability becomes 不明 and classification becomes 要確認; old available=true cannot be labeled 進行可能.
- Tests cover empty-handle-list inclusion, newest version selection, snapshot count fallback, fresh match, and stale inventory downgrade. Validate and Chromium E2E passed.
- Real user Popup/export against the 9 existing snapshots remains pending after updating/reloading the extension. Do not mark those 9 live records as re-audited until a new export confirms it.


### 2026-12-12 P1 preflight / Product JSON snapshot handoff

- PR #288 merged:  f00648236ef494d061b58df6c22b6affa9ef72bd.
- Dec 12 B002 chronology: first-seen at 12:00:18.945 JST; Product JSON .js returned 404 at 12:00:21.904; HTML fallback returned 200 but could not establish Product ID; preflight safely stopped at 12:00:22.508; a later snapshot attempt succeeded after the stop.
- Shared read-only fetch helper now accepts an explicit retryableStatuses opt-in. Default 404 behavior remains no-retry; only official Product JSON .js snapshot and preflight GETs opt in to one retry after 350ms (maximum two attempts total). 429 remains non-retryable.
- Existing Handle + generation + session-bound in-flight handoff remains intact, including five-second inventory freshness check. A completed but stale request is rejected; no fallback to another Variant.
- Tests prove default 404 no retry, explicit 404 one retry, persistent 404 stops after two attempts, 429 no retry, generation cancellation, and selective in-flight handoff.
- PR head c71cb0903619c47697959a4856bc812f030233f2: Validate success, Chromium E2E success, Package skipped as expected.
- Real-use proof pending: inspect next performance export for productJsonRetryCount, productJsonPrefetchHitCount, productJsonInFlightHandoffCount, Product JSON HTTP statuses, and purchase-flow result. Do not claim a real B002 retry recovered until observed.


### 2026-12-12 P1 conditional HTML polling

- PR #291 merged: d380daddf4cd1ba3752b191690af61488b5e6bcc.
- Homepage and /collections/all now keep separate in-memory ETag / Last-Modified validators and send conditional headers. Fetch uses cache:no-store so a fresh Content Script starts with an unconditional 200; only its own validators can cause 304.
- 304 is treated as a successful unchanged poll. The last parsed item list is reused and its observation timestamp refreshed; HTML body read, DOMParser, and collect are skipped. This keeps homepage/collection source-pair freshness and does not lose products only present on the collection page.
- 200 responses store validators only after successful parse/collect. ETag values are not logged. Metrics record validatorHeaderSent, responseNotModified, responseEtagPresent, responseLastModifiedPresent, server Content-Length header, Content-Encoding class, Cache-Control class, decodedResponseBytes, and responseBytesMeasurement.
- Important correction: Dec 12 responseBytes (151.51 + 169.16 = 320.67 MiB) was measured from response.text() via TextEncoder, i.e. decoded response body size, not actual wire transfer bytes. Content-Length / Content-Encoding were not captured in the old logs, so do not claim 320.67 MiB of network transfer.
- Offline tests cover validator lifecycle, 304 handling, cached item timestamp refresh, and metric labels. PR head 832f813bbadebeed6fe2e2defda70eed2363c5d6: Validate and Chromium E2E passed.
- Real store behavior remains unverified until next daily run shows whether the server provides ETag/Last-Modified and returns 304. If absent, the poll remains correct but this optimization yields no response-body savings.


### 2026-12-12 P1 DOM product identity / dispatch signature stabilization

- PR #293 merged: bbd4f678dc248ae75b2a942712df6848960eae16.
- DOM collector now clones the card/product info area and removes buttons, submit inputs, role=button controls, selects, and cart/add forms before deriving identity text. Product title node is preferred; action-stripped text is only fallback.
- Stock-state evaluation continues to use the original full visible text and enabled add-button state, so availability evidence is not lost.
- Product-page name now uses the heading/stable identity text rather than concatenating the entire form and controls.
- Detection signature prefers productTitle over name while retaining product code, URL, stock state, page type, image URL and variantName. Button label changes alone do not create a new product signature; real stock state changes still do.
- Offline tests prove action-control text removal, stable product name fallback, no signature change for add/add-added text, and signature change for stock state. Validate and Chromium E2E passed.
- Real-use verification pending: next performance export should compare merged-detection changedCount / duplicateSuppressedCount, DOM scan counts, and product/state changes. Dec 12's repeated 4/13/14 changedCount was a plausible UI-text signature source, not proven as the only cause.


## 2026-12-12 — P1 全113レコード仮想Checkout検証（PR #298 main反映済み）

- PR #298をSquash Merge。main SHA: `26fd06f25c7b74e24234706199776ab3810d4361`。
- Canonical catalog 113件を全件レポート化。内訳はpurchasable leaf 102件、parent/series 11件。親seriesは単独Variantとしてカート投入しない。
- Offline Playwright fixtureで全102 leafのVariantを `available=true` として作成。Production identity resolver、cart payload builder、cart snapshot validatorを通し、99/102がCheckout DOM-readyまで到達。仮想identityの停止はZ002、Z002-1、Z019-2の3件。短い商品名でstrict title identityが成立しないため停止し、照合条件は緩和しない。
- Cart add / cart read / Checkout GETは各99回。その他の失敗0。注文送信attempt 0、決済request attempt 0。
- 商品別購入処理時間: fastest 33.507ms、slowest 67.903ms、median 35.911ms。商品別時間合計3,616.405ms、suite wall-clock 3,954.634ms。すべて完全intercept済みoffline fixtureの計測であり、実サイト通信・サーバー・待機列時間ではない。
- 保存済み公式Product JSON snapshot auditは別集計: 9商品snapshotを使い、102 leaf中 進行可能5 / 要確認86 / 停止11。要確認＋停止97。Synthetic Checkout成功数と公式情報の充足数を混同しない。
- CI: PR Run #2633 / `48968990245` Validate・Chromium E2E success、Package Extension skipped（PR条件）。Push Run #2632 / `48968985826` 3 jobs success。Merge後main Run #2634 / `48969150636` 3 jobs success。
- CI artifact: `full-catalog-113-checkout-48969150636-1`（artifact ID `16614905887`、30日保持）。CSV / JSON / Markdown。
- 実PCの最新公式Product JSON、実在庫、実サイトCheckout時間、Shopify queue時間は未検証。次の候補は公式Product JSONの追加取得と、要確認86・停止11の根拠を商品単位で補完すること。ユーザー選択を伴うVariantの曖昧さは停止を維持。


## 2026-12-13 — P1 既存Product JSON履歴の統合監査（PR #304）

- PR #304で12/9〜12/12 snapshotと12/12 Full Backup内のProduct JSON snapshotを統合。27 Handles / 63 versions / 43 Variant IDs。
- 102 leaf候補とのコード照合: exact title/Variant code 33、登録Variant ID完全一致17、Variant title子コード一致だが登録ID不足11、単一Variant商品コード候補5、ID/Handleのみ追加根拠6、完全一致コード根拠なし69。検知履歴leadは14コード・14商品パス。
- Production audit（12/12 export時点）: 進行可能6 / 要確認84 / 停止12。過去available=trueは現在在庫ではない。最新実PC snapshotを取得するまでは購入可否を更新しない。
- 113-record virtual Checkout test: 100/102 Checkout ready、2 strict identity stops、other failures 0。全102 leafを仮想available=trueにし、注文送信0・決済要求0。offline Playwright timing p50 27.385ms（最速25.314ms、最遅65.399ms）。
- PR #304 CI Run #2756 push（Validate / Chromium E2E / Package Extension）success、PR Run #2757（Validate / Chromium E2E）success。
- 詳細レポート: `docs/historical-product-json-integration-audit-2026-12-13.md`。CI artifact `full-catalog-113-checkout-49059147986-1`。
- 次のP1作業: 実PCの11:55〜12:10 Product JSON収集Alarmで新しいsnapshotを取得し、既存Handleを再利用して未取得分だけを補完。全商品・必要情報を取得したら通信を停止する。確認済みの完全一致以外はcatalogへ反映せず、Variant曖昧時は停止。



## 2026-12-13 — 実機ログ統合・Checkout readiness再評価（PR #305）

### 完了
- **P1 実機ログ統合:** 12/13 Full Backup・Performance JSON・CSVを商品コード別に照合。A032成功、Z050-1売り切れ停止を公式Product JSON証拠へ統合。
- **P1 Catalog identity補完:** 27 Handles / 63 historical versionsを再利用し、今日の4 fresh fingerprint versionsを追加。統合 evidenceは27 Handles / 67 versions / 43 Variant IDs。A028 / A032 / A036 / A038 / A041 / Z048-8 / Z050-1のidentityを補完。購入ONは0。
- **P1 Checkout readiness診断:** queue title detectionとreadiness reason enumを追加。CI Validate / Chromium E2E成功、PR #305をSquash Merge（main SHA `03e7bd0`）。
- **P1 計測の意味を修正:** 891.175秒はCheckout前処理や確定したqueue時間ではなく、cart verified→Checkout UI ready。checkoutPreparationMs=0、page arrival→ready約884.278秒。queue signal未観測。

### 未完了・次の優先作業
1. **P1 global collection completion gate / collection poll stop:** PR #324で実装中。全leafの公式商品名・Handle・一意Variant ID・Variant在庫観測を要求し、親シリーズを除外。完了時はProduct JSON Alarmと商品一覧pollを停止。未解決コード・停止理由をStorageへ保存。CI待ち。
2. **P1 communication stop reason:** PR #324で収集完了・時間切れ・未解決の停止理由を区別。selected-product detection observerは購入検知に必要なため維持し、商品一覧pollのみ停止。実機ログで停止理由の確認が必要。
3. **P1 Checkout wait classification:** 14分51秒は依然として5分目標を超える。queue start/pass未観測のため待機列と断定せず、次回はdocument.title、queue indicator、readiness reason、Navigation Timingを同一sessionで取得する。Queue回避やサーバー制御の迂回は行わない。
4. **P1 公式商品情報補完:** 既存Handleを再利用し、実機で発見した不足Product JSONだけ取得。コード・officialTitle・Handle・Variant IDの完全一致を確認できない商品は要確認／停止を維持。


## 2026-12-13 実機ログ・CI確認の追記

- **Windows Chrome for Testing:** PR #308をSquash Mergeし、main Run #49079649151で成功。
- **Service Worker復旧:** PR #309をSquash Mergeし、main Run #49091103111でWindows Chrome for Testingのstop/restart・Storage recovery E2E成功。
- **通常版Google Chrome stable:** Run #49079252418は拡張機能が読み込まれず失敗。Chrome for Testingの成功を通常版Chromeの成功として扱わない。実PCの通常版Chrome確認が残る。
- **12/13 Product JSON統合:** 12/9〜12/13の5 snapshotsと12/12・12/13 Full Backupを読み取り専用で統合。CIの統合結果は27 Handles / 67 versions / 43 unique Variant IDs、登録Variant ID完全一致22件。102 leafの現行公式情報充足・在庫保証を意味しない。
- **113件仮想Checkout:** 102 leafすべてを仮想在庫available=trueでテストし、100件Checkout到達、2件は厳格識別で停止。注文送信・決済要求は0。実サイト通信や実Checkout所要時間ではない。
- **891.175秒:** docs/runtime-log-analysis-2026-12-13.md の定義どおり、cartVerifiedAtからCheckout準備完了までの壁時計区間。Checkout page arrival後のreadyまで約884.278秒。queue indicator未観測のため、待機列時間とは断定しない。
- **次の優先:** ①PR #310の最新CI成功・Squash Merge・main run確認、②全102 leafの収集完了を誤認しないglobal completion gate、③11:55〜12:10のpoll停止理由をcollection完了・monitor stop・navigation終了に分けて記録、④通常版Chrome実機確認。実機ログが必要な段階で作業を止めて依頼する。
\n\n## 2026-12-13 最終受け入れ境界\n\n- **実装・CI済み:** Windows Chrome for Testing E2E、Service Worker stop/restart + Storage recovery、113件仮想Checkout、12/13 Product JSON・Full Backup統合、実機ログ監査、891.175秒のタイミング回帰テスト、注文結果記録からDiscord通知dispatchまでのmock統合テスト。\n- **未確認:** 通常版Google Chromeを使った実PCでの拡張機能ロード、実販売サイトでの監視通信・収集完了・停止理由、実Webhookの到達、実際の注文結果画面を使った手動記録・通知。\n- **注文結果の扱い:** 現在は注文完了／失敗をポップアップでユーザーが公式画面を確認して記録する。注文完了画面を自動推定して通知する機能が実環境で検証済みという意味ではない。注文確定・決済は自動化しない。\n- **次にユーザー操作が必要になる時点:** 通常版Google Chromeで拡張機能を読み込み、次回の販売監視で実測ログを取得する段階。そこで得たFull Backup / Performance JSON / CSVと、Webhook送信結果を使って最終判定する。\n

## 2026-12-13 — P1 同一セッション検知→Checkout到達KPI計測（PR #316 main反映済み）

- PR #316をSquash Merge。main SHA: `a94f06e4735730b9c8d6e567986fdaa14414f6e8`。PR Run #49096498058でValidate・Chromium E2E成功。
- 拡張機能をv0.1.10へ更新。購入セッションに最初の商品検知時刻、候補集約完了時刻、拡張機能バージョンを保持。
- Product JSON取得・Variant照合・カート追加POST・カート内容確認・Checkout要求・Checkout画面到達を同一session start timestampで相関。
- `detectionToCheckoutMs` は商品検知時刻から公式Checkout画面到達確認時刻までの直接差分。同じsessionの時刻ペアから算出し、別ログ区間の足し算で推定しない。
- CSVへpurchaseSessionStartedAt・extensionVersion・batchCount・工程時刻・工程所要時間・総時間を固定列として追加。session ID、Checkout URL、tokenは追加しない。
- `node scripts/summarize-checkout-kpi.mjs` で商品数1/2/3件別にサンプル数・中央値・最大値を集計し、rolling exportの重複と矛盾するsessionを除外。拡張機能バージョン別の集計も出力する。
- 各商品数3セッション以上は最低サンプル数の目安であり、同条件を保証しない。改善判定時は販売日・商品構成・拡張機能バージョン・サイト/通信条件を確認する。
- 変更は計測のみ。監視間隔、購入条件、厳格照合、カートPOST再送制御、Checkout遷移方針、注文確定・決済は変更しない。
- **実販売環境の性能改善は未確認。** 既存12/9〜12/13ログは同一条件の総時間比較には使えない。v0.1.10を実PCの通常版Google Chromeへ導入後、次回実利用で1/2/3件のログを複数回集めて判定する。


## 2026-12-13 — リポジトリ横断整合性監査

- 監査レポート: `docs/repository-audit-2026-12-13.md`。Git tree 255ファイル、README / Manifest / package / workflow / 主要コード・テスト / docs / open PRを確認。
- CSVの6重複列、queue / Checkout診断列の欠落、12:10以降のCheckout後セッション追跡境界、Popupの固定100件表記、README・handoff・CI状態の古さを検出。修正PRで専用回帰テストを追加。
- canonical catalog / images / Variant ID / local backup / review-uploadは今回変更しない。注文確定・決済・実ショップCart / Checkout通信は行わない。
- 現在のopen PRは#257 / #259。#260の回復データはPR #323へ選別移植してSquash Merge済み。#314 / #281 / #274 / #258もPR #318のmain反映後にコメント付きでクローズ。#259はuniqueなmulti-run integration testとして残し、最新baselineへ更新する。


### 2026-12-13 main統合履歴の補足

- PR #310（`da0c21b29b9355feee9a00996f00d3ed349c8eb8`）は12/13 09:19 UTCにSquash Merge。Product JSON snapshot / Full Backup統合監査を反映。
- PR #312（`0ecbaecfc4e79b7224f683f7e96c127da54d47b4`）は12/13 09:26 UTCにSquash Merge。注文結果の手動記録とDiscord通知dispatchをmock統合テスト。実Webhook到達は未確認。
- PR #316（`a94f06e4735730b9c8d6e567986fdaa14414f6e8`）は12/13 10:09 UTCにSquash Merge。同一セッション検知→Checkout KPI、v0.1.10。
- PR #317（`926a9d8b79b8f0b59ed0898d98b0033ee91089b2`）は12/13 10:14 UTCにSquash Merge。KPI実装・実PC残作業をロードマップへ記録。


### P1-5 選別移植の実施記録（2026-12-13）

- 最新mainを基準に作業ブランチを作成し、#260からZ072-13、18件の保存済み公式Product JSON Variant情報、33件の公式画像情報を選別移植。
- 既存のmainデータを優先し、公式情報は空欄のみ補完。A041・Z050・Z050-1の既存情報、ユーザー管理の表示名・購入OFFを維持。
- A032・A042・D002・Z078-1の手動画像割当を保護。画像同期はローカル手動画像を最優先し、既存ローカル自動画像も維持。画像取得処理は既存imageUrl / manualImageUrl / autoImageUrlを再取得・上書きしない。
- 商品情報回復は保存済みスナップショットとバックアップに基づく。現在の在庫・購入可否を示さず、購入ON・カート操作・注文確定・決済は行わない。

- PR #323（P1-5 catalog / image selective recovery）をSquash Merge。Merge commit / main SHA: `252fdc84648a460b930ce5b8d74f657b1fd0487b`。PR #260は#323で置換したためコメント付きでClosed。
- PR Run #3079 / `49103092538`: Validate / Chromium E2E success。Push Run #3075 / `49102919020` とmain Run #3080 / `49103301649`: Validate / Chromium E2E / Package Extension success。GitHub-hosted Windows Chrome for Testing Run #22 / `49103301652` success。


## 2026-12-14 — JST日付変更時の性能計測データ自動リセット

- 通常性能ログ（最大20,000件）と重要ログ（最大5,000件）を、`Asia/Tokyo` の日付キー `performanceMetricsDate` で日次管理する。
- 日付が前日から変わった状態で次の計測保存またはPopup表示・JSON/CSV出力が行われた場合、通常・重要ログ、両方のbyte counterを初期化し、新しい日付で保存を開始する。
- 同じ日付では保持。初回導入時に日付キーがない場合は、既存レコードのatをJST日付で検査し、当日分だけなら保持、前日以前または日付不明のレコードが1件でもあれば通常・重要の両枠を初期化する。
- 「表示ログ消去」は従来どおりcommunicationLogsだけを消去し、計測データには触れない。
- 回帰テストはJSTの午前0時境界、通常・重要枠の両方のリセット、同日保持、初回移行保持を対象とする。
- PR作成後のCIで検証する。日付変更の実機確認は、JST午前0時を跨ぐか、テスト用Storage状態を用いたPC確認が必要。


## 2026-12-14 — P0 性能改善ロードマップ更新（1秒目標・遅延切り分け）

### 現状ベースライン（実機ログ・2026-12-13）

| 工程 | 現状 | 判定 |
|---|---:|---|
| 商品検知 → カート照合成功 | 2,052ms | 1秒目標に対して未達。改善未証明 |
| Checkout要求 → 画面到達 | 6,897ms | 過去ログより短いが、同条件比較がなく改善確定ではない |
| カート照合成功 → Checkout準備完了 | 891,175ms | 最優先。原因未確定 |
| Checkout画面到達 → 準備完了 | 約884,278ms | 初期DOM loadは約1,066ms。残りの長時間区間を要切り分け |

12/13 A032のProduct JSON取得wallは約1,256.6ms、pre-cart ready約1,257.8ms、cart add POST約725.9ms、detection→cart verified 2,052ms。別境界の計測値を重複加算しない。Checkout Navigation TimingはTTFB約58.1ms、DOMContentLoaded約1,063.7ms、load約1,065.5ms。queue start/pass未観測、queueWaitMs=null、access challenge未検知。891.175秒の原因は未確定であり、queue・拡張機能・Shopify処理と断定しない。

### 目標と境界

- 最終希望は商品検知からCheckout準備完了まで可能な限り1,000ms以内。
- これは外部待機がない通常時の挑戦目標。Product JSON / Cart通信 / Shopify Checkout応答 / queue / access challengeを拡張機能だけで1秒以内に保証しない。
- 外部通信待ちと拡張機能内処理を分けて計測し、商品数別・同一条件複数回のp50 / 最大値 / sample countで改善を判定する。
- 未計測nullと実測0msを区別し、queue未観測を0msに変換しない。

### 優先ロードマップ

1. **P0-1 Checkout 14分51秒の原因特定**
   - document_start observerからDOMContentLoaded/load、Checkout到達、Checkout準備完了までの単調時計区間を保存。
   - document.readyState / visibilityState、readiness reason、blocking reasonを保存。
   - blocking reasonはready / queue-indicator / access-challenge / checkout-ui-not-readyのenumのみ。本文・フォーム値・個人情報・Checkout URL/tokenは保存しない。
   - Navigation Timing、queue start/pass、Observer負荷と同一sessionで照合。queue開始・通過がなければ待機列時間を推定しない。
   - 高頻度pollを追加せず、MutationObserverと既存document lifecycleイベントを利用する。

2. **P0-2 商品検知→カート照合の1,000ms目標**
   - Product JSON先読みhit / in-flight handoff / miss / retry / stale / parse / Storage round-tripを商品・session単位で分離。
   - 希望登録済み商品の先読み優先度を検証。Handle重複取得を避け、取得完了データのみ再利用。
   - detection dispatch、candidate aggregation、Background queue、identity resolve、pre-cart readiness、Cart POST、cart read-backを分離計測。
   - 外部通信待ちと拡張機能内処理を分け、CPU / Storage処理・二重計算・待ち行列を削減。
   - Cart POST/read-back、在庫鮮度5秒、厳格な商品・Variant照合を省略しない。曖昧なVariantや別Variantへの自動代替を許さない。

3. **P0-3 Checkout要求→画面到達の1,000ms目標**
   - navigation dispatch、tabs.update / webNavigation、redirect、TTFB、DOM milestonesを分離。
   - 6,897msを外部サイト待ちと拡張機能側遅延へ分解。Checkout到達定義を固定。

4. **P0-4 Checkout到達→準備完了の1,000ms目標（待機なしの場合）**
   - visible form / checkout body / queue / access challenge / hydration待ちを区別。
   - queueやアクセス確認はサイトの正規処理を待つ。迂回・回避・自動解答をしない。
   - queueなしでreadyが遅い場合、DOM mutation / lifecycle / readiness reasonから検出条件の誤りや不要な再走査を改善。

5. **P0-5 総合KPI・回帰防止**
   - 同一sessionでdetection→cart verified→Checkout arrival→Checkout readyを直接相関。
   - 1 / 2 / 3商品別に同条件複数runのp50・max・sample countを比較。
   - 114件仮想カタログ、Service Worker復旧、重複アクション防止を継続。注文確定・決済は対象外。自動化境界はCheckout画面到達まで。

### 今回の実装範囲

- Checkout document lifecycleとarrival→readyの単調時計区間を追加。DOMContentLoaded/load/arrival/readyを一度だけmarkし、未観測値はnull。
- Checkout到達・準備完了時にdocument readyState / visibilityState、ready阻害理由enumを記録。Background Storageへ許可enum・数値のみを保存し、Performance JSON/CSVへ出力。
- 新しい定期pollは追加しない。既存MutationObserver / DOMContentLoaded / loadイベントを利用。
- 実機通常版Chromeで新fieldのPerformance JSON/CSV保存を確認する作業はユーザー側の次回実利用が必要。

### 受け入れ基準

- lifecycle helperのイベント順序・elapsed・重複mark・null境界テスト。
- Checkout timing regression / Validate / Chromium E2E / Windows Chrome E2Eが成功。
- 注文確定・決済・Catalog・画像割当の差分なし。
- 実機計測前に「原因特定済み」「1秒達成」「速度改善済み」と扱わない。


## 2026-12-14 — P0/P1/P2 1秒目標の追加実装（PR #327提出済み）

### P0 — Checkout 14分51秒の原因切り分け
- Checkout到達時にform数・表示form数・入力field数・表示field数・iframe数・body有無を数値/booleanで記録。画面構造signatureが変化したときだけ最大16イベントを保存し、本文・フォーム値・iframe URLは保存しない。
- Checkout準備完了後は、同一Checkout document内で注文結果ルートへ遷移するまで本文全文の再走査を終了。MutationObserverはroute change検知の軽量トリガーとして残し、注文結果検知の既存経路を壊さない。
- Queue / access challenge / checkout-ui-not-readyの分類は維持。queue未観測を0ms扱いしない。高頻度pollを追加しない。

### P1 — 希望商品Product JSON先読み優先
- page-comparison first-seen eventsをprioritySlotsの第1〜第3希望順に安定ソートし、希望商品をsnapshot queueへ先に投入する。希望枠未選択・未一致の商品は元の観測順を維持。
- Product JSON snapshotごとにqueue wait、first-seen→fetch start、priority rank、selected flagを計測。既存の同一Handle・generation・session・5秒freshness handoffを維持し、完了保存前のJSONは再利用しない。
- Cart baseline GET、Variant照合、Cart Add POST、Cart read-backの各所要時間を既存の工程別値と同一session KPIで比較する。通信や安全確認を省略しない。

### P2 — Checkout navigation工程分離
- Checkout要求・dispatch・webNavigation start / first response / redirect count / commit / complete・document arrivalを同一sessionでPerformance JSON/CSVへ出力。
- Checkout到達後のform / iframe構造とNavigation Timingを突合し、サイト待機・redirect/network・フォームhydration・検出条件を区別する。

### 変更の検証境界
- オフラインテストはpriority ordering、5秒freshness、Checkout構造イベントの上限・本文再走査停止、navigation timingのnull/0境界を確認する。
- 実機での速度短縮・1秒達成はまだ未証明。次回通常版Chromeの実利用Performance JSON/CSVで同条件のp50/maxを比較する。
- 商品識別・Variant ID厳格照合・在庫鮮度5秒・Cart全体検証・二重POST防止・11:55〜12:10監視窓・注文確定/決済を自動化しない境界を維持する。

- 先読み待ち時間は `productJsonPrefetchQueueWaitMs`、Background保存待ちは既存 `productJsonSnapshotQueueWaitMs` として別列に保持し、同じCSV列へ異なる工程値を混在させない。


### 2026-12-14 — P2 200応答のDOM解析省略（strong ETag限定）
- 同じURLについて、前回保存済みstrong ETagと今回の200応答ETagが完全一致し、かつ前回の解析済み商品itemsがメモリに存在する場合のみ、DOMParserとcollectを省略する。
- weak ETag、ETagなし、ETag不一致、キャッシュitems欠落では必ず従来どおりDOMParser / collectを実行する。Last-Modified単独では省略しない。
- HTML bodyは従来どおり読み取り、decoded body bytesを計測する。HTTP request、本文転送、1秒周期、トップページ / 商品一覧の両監視、MutationObserver、検知dispatch、Product JSON先読み・購入判定は変更しない。
- 省略時は保存済みitemsで通常の検知dispatchを継続し、parseMs / collectMsは0、unchangedRepresentation=trueを記録。200応答ごとにETagキャッシュを更新する。
- 実機でのstrong ETag一致率・parse/collect時間・検知漏れの有無は次回許可された監視窓で確認する。mock/offlineテストではstrong/weak/changed/missing ETagを検証し、実サイト・Cart・注文・決済通信は行わない。


### 2026-12-14 — P2 strong ETag DOM解析省略のmain反映
- PR #336をSquash Merge。main SHA: `47c8964bacfa54e7b892b09c54f6f1da78488265`。
- PR Run #3454 / `49226866305`: Validate / Chromium E2E / Package Extension success。
- main Run #3455 / `49227203991`: Validate / Chromium E2E / Package Extension success。Windows Chrome for Testing Run #42 / `49227204008` success。
- main Extension ZIP artifact `Mellojoy-Quick-Purchase-0.1.15` SHA256: `c67caec0593f4e0cfb653fd8c58d11329d80b9499c18955c7596af3addd498f6`。
- 実サイトでのstrong ETag一致率・DOM解析短縮・検知漏れ有無は次回許可監視窓で確認する。通信量削減とは扱わない。


## 2026-12-16 — 全体監査・Checkout到達高速化の優先順位更新

### 監査対象とmain基準
- 監査基準main: `291ff74b60f80012efbdbb29bab83a1799d06209`（PR #341反映後）。リポジトリtreeは274 blob。仕様・handoff・roadmap・performance資料・manifest・主要runtime経路・関連テストを横断確認。
- PR #340: HTTP 5xxを監視停止条件にせず、最大30秒間隔で再試行を継続。
- PR #341: page lifecycle / Long Task / monitor gap / 5xx recovery telemetryと、復旧時点で既に公開済みの商品を検知するmock regressionを追加。
- PR #341 main CI: Validate / package-extension / Chromium E2E success。Windows Chrome for Testing E2E success。Official Product JSON auditはworkflow条件によりskip（成功扱いではない）。
- 2026-12-16の実利用ログは監視段階でHTTP 500が続き、旧停止条件により商品検知から購入処理へ進めなかった。したがって同日のログはCheckout高速化の測定値ではない。

### 現行購入経路の監査結果
- 検知側はprioritySlotsから最大3候補を選択し、`startBatchPurchase` も1〜3候補を強制する。Product JSON preflightが全カタログ103候補を取得している、という懸念は該当しない。
- 同一HandleのProduct JSON取得はMap内のPromiseを共有し、重複GETを抑制する。
- 購入判断は検知後に開始したProduct JSON取得を必須とし、商品Handle / 商品名等 / Variant ID / 商品・選択Variantのavailable=trueを照合する。既存の先読みcacheや検知前in-flightを購入認可に流用しない。
- カート追加前に空カートbaselineを読み取り、Cart Add POST後は不確実応答を再送せず、Cart全体のread-backでVariant ID・商品名・数量・件数を検証する。これらは安全ゲートであり、単純に削除しない。
- Checkout progress scriptはCheckout / 注文結果routeに限定して起動し、固定300ms pollingを使わずMutationObserver / lifecycleイベントを使う。従ってトップページでCheckout observerが常時本文を走査する、という懸念は該当しない。
- 404時のProduct JSON再試行（350ms待機）とHTML fallbackは通常成功時の経路ではなく、404時だけの遅延要因。429やその他の恒久4xxへ追加fallbackを広げない。
- Checkout到達前の現行経路は、Cart Add後にBackgroundが `/cart` へtab navigationし、CartページのContent Scriptが `cart.js` を再取得、Backgroundが全体照合後にCheckout遷移を指示する。全体照合は維持すべきだが、照合のための完全な`/cart`ページロードは削減候補。

### 優先ロードマップ（Checkout到達時間を最優先）
1. **[完了] P0-A: 同一タブCart read-back実装・mock検証（PR #343）**
   - PR #343をSquash Merge。main merge commit: `f421bdb494ad3283317abd528502a03988e748ee`。
   - Batch購入ではCart Add POST後、現在の公式商品ページ上で`cart.js`を取得し、BackgroundでCart全体を照合してからCheckoutへ直接遷移する。中間の`/cart` document loadとContent Script再起動を省略した。
   - Cart read-back GET自体は省略していない。空Cart baseline GETとCart Add POSTも維持し、Cart Add後の全体read-backでVariant ID・商品名・数量・件数を検証する。
   - `PURCHASE_RESULT`でchecking-cart状態とsame-tab modeをStorageへ保存し、Backgroundの受理応答後にのみread-backを開始する。Cart検証側は公式トップページのsender URL・同一session/tab・保存済みmodeを照合する。
   - 検証成功時のみ直接Checkoutへ遷移。Content Script側もsame-tab modeかつcheckout-opening sessionを確認する。旧`/cart`遷移経路はlegacy fallbackとして残す。
   - Cart Add uncertainty lock、曖昧なPOST結果の再送禁止、検知後Product JSON、厳格Variant ID、空Cart baseline、完全なCart照合は変更していない。
   - PR Run #3553 / `49722603263`: Validate / Chromium E2E / Package Extension success。main Run #3554 / `49722902432`: 同3項目success。Windows Chrome for Testing Run #50 / `49722902357`: success。Official Product JSON auditは条件skip。
   - Mock E2Eの単一fixtureではdetection→Checkout arrival 68ms、A035 404→HTML fallback fixtureでは563ms。実サイトの速度実績ではなく、外部通信・実Shopify待機列を含まない。通常のmock flowでcart page document requestが0回、Cart preflight/read-backは維持された。
   - `cart-validation` metricに`cartReadbackMode`と`cartReadbackStartDelayMs`を追加。工程別・queue計測全体はまだ未完了。
2. **[完了・PR #345 main反映] P0-B: Cart Add完了からCheckout dispatchまでの工程別計測**
   - 同一タブread-back開始・fetch開始/完了・JSON parse完了・message送信・Background受信、purchaseQueue enqueue/start/wait、Storage read/write、Cart validation、Checkout dispatch start/completeを同一sessionで記録する。
   - queue待ち時間とtask処理時間を分離する。既存queue順序・session/tab guard・Cart全体照合・uncertainty lockは変更しない。
   - performance JSON/CSVには数値・固定enumだけを追加し、本文・個人情報・Checkout URL/token・フォーム値を保存しない。未計測はnull、実測0msは0を維持する。
   - mock E2Eで各timestampの順序・非負duration・same-tab mode・CSV列をassert済み。PR Run #3604 / `49725004954`、main Run #3606 / `49725239078`、Windows Chrome for Testing Run #52 / `49725239052` はValidate / Chromium E2E / Package Extensionがすべてsuccess。Official Product JSON auditは条件skip。
   - Mock E2E単一fixture: detection→Checkout arrival 72ms、Cart read-back fetch 3ms、Background queue wait 0ms、Cart validation 0ms、Storage.set 3ms、Checkout dispatch 1ms。A035 404→HTML fallback fixtureは617ms。実サイトの性能値ではない。
3. **[完了・PR #347 main反映] P0-C: 1,000ms目標に対するテスト基準の整合**
   - `scripts/purchase-flow-benchmark-utils.mjs`を追加し、`scripts/test-fast-flow.mjs`と`scripts/benchmark-batch-flow.mjs`で共通利用。1 / 2 / 3商品×5種類の固定遅延fixtureを比較する。2026-12-16 follow-upでdetection mergeを実装どおり3種類（fresh source pair即時0ms / subsequent batch settle 650ms / initial merge fallback 1,500ms）に補正。
   - 現行の処理境界を反映: detection aggregation → 空Cart baselineとunique HandleごとのProduct JSON取得の並列preflight → Cart Add uncertainty-lock受理handshake → 1回のbatch Cart Add POST → PURCHASE_RESULT受理・session保存handshake（read-back開始までの集約時間）→ 同一タブcart.js read-back → CART_PAGE_LOADED message / Background queue → Storage read → 全Cart validation → Storage.set → Checkout dispatch → document arrival。
   - Product JSON取得はunique Handleごとにdedupeし、異なるHandleは同一preflight内で並列。空Cart baselineと同時に開始する。同じHandleの別Variant候補は1回のProduct JSON取得を共有する。商品数に対して全段階を単純に3倍加算しない。
   - detection→Checkout document arrivalを1,000ms targetで集計し、network waitとextension internal workを分ける。Checkout arrival→Shopify queue / hydration / UI readyは別KPIとし、arrival targetへ加算しない。
   - p50 / p95 / max / sample countを1 / 2 / 3商品別に出力。serial-equivalent preflightとの差分は理論上の比較値としてのみ表示する。
   - Variant ID / 商品identity / available=true / 空Cart baseline / Cart全体read-back / 商品コード・商品名・数量・件数一致 / POST一回・再送なしの停止条件を回帰テスト済み。同一Handleの複数候補はProduct JSON取得をdedupeする。
   - PR Run #3640 / `49726732180`、main Run #3641 / `49726977237`、Windows Chrome for Testing Run #54 / `49726977118` はValidate / Chromium E2E / Package Extension success。Follow-up PR #349はPR Run #3656 / `49728201726`、main Run #3657 / `49728493789`、Windows Chrome for Testing Run #56 / `49728493765` もsuccess。Official Product JSON auditは条件skip。
   - Follow-upでdetection dispatch実装に合わせ、0ms fresh source-pair immediate / 650ms subsequent batch-settle / 1,500ms initial-merge fallbackへ補正。初版の「全profile 650ms」は不正確だったため superseded。
   - 補正後fixture 5件/商品数: 1商品 arrival p50/p95/max 1,342/3,305/3,305ms、2商品 1,362/3,305/3,305ms、3商品 1,362/3,305/3,305ms。各商品数とも1,000ms以内は1/5 fixture。Checkout arrival→ready p50 5,200ms / p95 30,700msは別KPI。
   - 1商品はnetwork wait p50 660ms / extension internal p50 682ms、2・3商品はnetwork p50 680ms / internal p50 682ms。parallel preflightのserial-equivalent比の短縮p50は160ms、p95/maxは520ms。これらは固定遅延の仮定値で、実サイト性能値ではない。
   - 判定: 1秒は高速fixtureのみ到達。通常・混雑fixtureでは未達。1,000msは挑戦目標であり、全fixtureの合格保証や実サイトSLAにしない。
4. **[PR #351実装・CI確認中] P1: detection settle中のpost-detection Product JSON先行開始**
   - 明示的な在庫あり（state=available / available=true）を観測した最大3つのpriority slotだけ、検知時刻を保持してProduct JSON GETを開始する。コード一致・公式Handle一致を必須にし、unknown / sold-out / 未選択候補は対象外。
   - 既存650ms detection settleと候補統合の間にGETを重ねる。最終候補に一致した場合だけ、同一Handle・同一purchase sessionへhandoffする。
   - 検知前に開始した通常監視cache / in-flight GETは引き続き購入判断へ流用しない。検知後開始・検知後完了を確認できない場合は既存の通常preflight GETを実行する。
   - 空Cart baselineと候補Product JSONは引き続き並列。baseline失敗時は先行GETもabort。同一Handleの複数Variant候補は1 GETを共有する。
   - Product JSON 404 retry / HTML fallback、Cart Add、Cart read-backを削らず、POST前に最新JSON・商品identity・Variant ID・商品/Variant available=trueを検証する。
   - productJsonPrefetchBeforeDispatchMs / productJsonDetectionToStartMs / hit・in-flight handoff数を記録し、先行GETによる実際の短縮量と追加通信有無を分離する。
   - mock / offline testで優先枠限定・同一Handle dedupe・検知時刻・session handoff・在庫状態変化時の破棄を検証。実サイト効果は許可監視窓のみで測る。
5. **P1: 監視・DOMの既存最適化効果を実測**
   - PR #335 / #336 / #293の実利用効果（ETag / 304 / unchanged strong ETag / parse・collect / bytes / CPU / detection latency）を次の許可監視窓のログで確認する。これらは監視負荷改善であり、Checkout直前のserial navigationを直接短縮するものではない。
6. **P1: Checkout navigation / site waitの切り分け**
   - navigation dispatch→start→TTFB→commit→document arrivalを外部応答と拡張側待ちに分ける。Checkout到達後のqueue / access challenge / hydrationは別区間として扱い、正規の待機・確認を迂回しない。

### 速度改善の評価基準・不変条件
- 最終希望は商品検知からCheckout画面到達まで1,000ms以内。ただしProduct JSON GET / Cart baseline GET / Cart Add POST / Cart read-back GET / Shopify navigationは外部通信を含み、常時1秒を保証できない。PR #343で中間`/cart` document loadは省略したが、Cart read-back GETは維持している。実サイトの短縮効果は未測定であり、許可された実監視窓で同条件のp50 / p95 / max / sample countを比較する。
- detection→Checkout page arrivalを主KPIとし、Checkout arrival→UI ready / queue waitは別KPI。過去の891,175msはCheckout到達ではなく、Cart verified→Checkout ready区間であり、Checkout到達時間と混同しない。
- 商品名・公式Handle/URL・登録Variant IDの厳格照合、検知後最新Product JSON、商品/Variant available=true、空Cart baseline、Cart全体read-back、二重POST防止、優先枠のみ、最大3商品、11:55〜12:10監視窓を維持する。
- 注文確定・決済・実購入は自動化しない。実店舗のCart / Checkout endpointへのテスト通信を行わず、すべてmock / fixtureで検証する。


### 2026-12-16 — P0-A 同一タブCart read-back main反映
- PR #343をSquash Mergeし、Batch購入経路の`/cart` document navigationを省略。Cart全体read-back GETは維持し、成功した照合後だけCheckoutへ直接遷移する。
- 通常のChromium E2EでCart baseline + Cart read-backの2回のCart JSON readを確認し、成功fixtureで`/cart` document requestが0回であることをassert。
- CI: PR Run #3553 / `49722603263`、main Run #3554 / `49722902432` はValidate / Chromium E2E / Package Extension success。Windows Chrome for Testing Run #50 / `49722902357` success。Official Product JSON auditは条件skip。
- Mock timing: detection→Checkout arrival 68ms（単一fixture）、A035 404→HTML fallback fixture 563ms。実サイト速度・1秒達成の証拠ではない。Checkout ready 1,538ms / mock queue wait 1,505.2msは別KPIであり、Checkout arrivalと混同しない。
- P0-A / P0-B / P0-C完了。P1 post-detection Product JSON overlapはPR #352でmain反映済み。PR / mainのValidate・Chromium E2E・Package ExtensionとWindows Chrome for Testingが成功。fresh source pair即時0ms / subsequent batch-settle 650ms / initial merge fallback 1,500msは変更せず、明示的available=trueのselected priority candidateだけを検知直後にGETする。実サイトp50 / p95 / maxとGET数・reuse数・fallback数はユーザー許可監視窓でのみ採取する。実サイト通信は許可時間帯以外行わず、注文確定・決済は実行しない。


### 2026-12-16 — P1 detection settle中のProduct JSON overlap（PR #352）

- DOM / page-state / collection snapshotで明示的に在庫ありを検知した選択済みpriority slotの完全一致コード・公式Product Handleだけを対象に、650ms detection settle中からProduct JSON GETを開始する。
- 最大3優先枠。未選択商品・unknown / sold-out・商品ページそのもの・公式外URLは対象外。同一Handleの複数Variant候補は1 GETを共有する。
- 最初の在庫検知時刻をitemへ保持し、後続snapshotでsettle timestampが更新されても購入用inventoryDetectedAtは後ろへずらさない。
- 最終merge後にBackgroundが同じpriority candidateとして採用した場合のみ、同一Handle・session ID・sessionStartedAtへhandoff。検知前の通常snapshot cache / in-flight GETは引き続き破棄する。
- Product JSON取得はcache:no-store、公式origin・Handle・検知後開始/完了を確認。失敗時は既存preflightの404/HTML fallback・4xx停止ルールへ引き継ぐ。成功レスポンスのsnapshot保存はfire-and-forgetで、追加GET・保存完了待ちはしない。
- 空Cart baselineは既存どおり同時に開始し、baseline失敗時はhandoff GETをabort。商品名・コード・Handle・登録Variant ID・product/variant available=trueの照合、Cart Add uncertainty lock、POST一回、Cart全体read-backは維持。
- Offline testはpriority-only / exact available / official Handle / same-Handle dedupe / timestamp eligibility / handoff session guardを追加。実サイト通信・Cart・Checkout・注文・決済なし。
- 実サイトの速度短縮・HTTP負荷は未測定。次回はユーザーが許可した監視窓でのみ、Product JSON GET数・p50/p95・検知→JSON開始・検知→Checkout arrivalを比較する。
- PR Run #3803 / `49733429367`: Validate / Chromium E2E / Package Extensionすべてsuccess。Official Product JSON auditは条件skip。実サイトへのアクセス・Cart / Checkout / 注文 / 決済は未実施。
- main Run #3811 / `49734216890`: Validate / Chromium E2E / Package Extension success。Official Product JSON auditは条件skip。Windows Chrome for Testing Run #58 / `49734216924` success。main ZIP artifact: `Mellojoy-Quick-Purchase-0.1.15`（artifact ID `16968513948`）。


---

## 2026-12-17 — privacy/data-minimization priority update

| Priority | Item | Action / status |
|---|---|---|
| P0 | Raw diagnostic exports in public `review-upload/` | Owner authorized removal. Cleanup branch deletes 34 raw full-backup, performance, catalog-audit and Product JSON snapshot files; retains only a safe README and curated findings in docs. PR validation/merge pending. |
| P0 | Historical exposure of previously committed raw files | Not resolved by current-tree deletion. Requires coordinated Git history rewrite and force-update; verify exposed session URLs are invalidated. Do not claim complete purge before verification. |
| P1 | Main branch protection | Still disabled; owner must configure PR requirement and mandatory CI checks in GitHub Settings. |
| P1 | Stale/unverified catalog PR #357 | Do not merge until official product and exact Variant mapping evidence exists. |
| P2 | Stale PR #257 and #259 | Port only unique, still-useful coverage to current main; do not merge stale branches as-is. |
| P2 | Duplicate export | Raw duplicate CSV is removed with the raw export set; no runtime impact. |

The cleanup is documentation/data-only: no extension runtime code, catalog purchase eligibility, product identity, Variant ID, or real-store interaction changes.


---

## 2026-12-17 — final public diagnostic data cleanup status

| Priority | Item | Verified status | Remaining action |
|---|---|---|---|
| P0 | Raw diagnostic exports in public tree | PR #372 merged; 34 raw files removed; only safe README remains | None for current tree |
| P0 | Raw diagnostic exports in reachable branch/tag history | History purge completed; verification #50002219353 passed across 393 branches / 0 tags / 4,293 commits | None for advertised branch/tag refs |
| P0 | GitHub internal PR refs / cached views | Historical paths still observed by broad mirror scan through internal PR refs | Owner to contact GitHub Support for cached views and internal PR refs cleanup |
| P0 | Potentially live exposed Checkout URL | Validity/revocation not checked | Invalidate at source if still live; do not reproduce values |
| P1 | main branch protection | Still disabled | Owner configures PR-required protection and required checks |
| P1 | Z085 catalog proposal (#357) | Draft; unverified child Variant mapping; purchase disabled | Obtain authoritative official evidence before re-review |
| P2 | Stale PR #257 / #259 / #371 | Closed; no stale code merged | Port unique useful work only through fresh current-main PRs |
| P3 | Live-store performance validation | Not performed | Explicitly authorized monitoring window only; no order/payment automation |

The successful history rewrite changes commit hashes on all advertised branches. Do not merge old local clones or push pre-rewrite history back. GitHub Support is needed for internal PR refs/cached views; forks, clones, caches, and previously downloaded artifacts may retain copies.


## Final closeout update — 2026-12-17

- P0 current-tree cleanup: complete (34 raw files removed; safe README only).
- P0 advertised branch/tag history cleanup: complete and verified (393 branches / 0 tags / 4,293 reachable commits at verification time; no raw `review-upload/` paths).
- P0 GitHub internal PR refs/cached views: external Support follow-up only, subject to GitHub's sensitive-data eligibility test; first invalidate any still-live exposed URL. Do not claim complete GitHub object-store purge until Support confirms.
- One-time purge and verification workflows removed from main; trigger branches made inert.
- Main closeout CI passed: Validate / Chromium E2E / Package Extension, Windows Chrome E2E, CodeQL.
- Remaining owner actions: main branch protection; assess/revoke any still-live exposed Checkout URL; optionally submit GitHub Support request if the remaining PR refs meet GitHub's sensitive-data criteria.
- PR #357 remains Draft and not mergeable until official Z085 child Variant evidence is available.
