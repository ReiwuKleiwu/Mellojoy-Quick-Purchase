# Current handoff — 2026-12-17 public data minimization

- Owner explicitly authorized removal of unnecessary private information and raw diagnostic exports from the public repository.
- Branch `security/remove-public-raw-review-data-20261217` removes 34 raw files from `review-upload/`: dated full backups, performance JSON/CSV, Product JSON snapshots, and catalog audit exports. It retains a policy README; curated findings remain in docs.
- No private vault/archive destination was provided or written. Raw exports are removed rather than copied to another service; keep any needed originals only in an owner-controlled private location outside this public repository.
- Current-tree removal is proposed in a PR and must pass CI before merge.
- Important: Git history still contains previous versions until a separate history rewrite is completed. Existing clones, forks, caches, and downloaded artifacts may also retain copies. Any still-live exposed Checkout URL must be invalidated at its source.
- Branch protection is still disabled and cannot be configured with the current GitHub integration permissions.
- No runtime/catalog/Variant/purchase-setting changes and no live Mellojoy, Product JSON, Cart, Checkout, order, or payment requests were made.

---

# Current handoff — 2026-12-17 repository-wide re-audit

- Re-audit baseline main SHA: `25eb2706c6c2e546c8908e4199dacf95dc3cd72f`; recursive tree 296 entries; extension/package version 0.1.17.
- Working branch based directly on current main: `audit/repo-wide-hardening-current-20261217`; PR #370 opened against main. Extension / package / lock version bumped to 0.1.18.
- Implemented on working branch: exact Popup-only authorization for privileged Background messages; HTTPS official product URL normalization; HTTPS official / Shopify CDN image allowlist across all Popup image sinks; safe Discovery registration / link rendering / thumbnail fetch; checkout credentials disabled in workflows; Actions pinned to reviewed commit SHAs; Playwright cache key synchronized to 1.66.0; README / audit / roadmap / test-plan / security policy / review-upload inventory updates.
- The previous PR #367 is stale and `mergeable_state=dirty` (main is six commits ahead of its base). Its relevant changes were independently reviewed and ported to the new current-main branch; do not merge #367 as-is.
- PR #370 runtime code commit `aac985a171a7a85d8b4feb2bca5d035cb5ef46c8`; final documentation commit `59c7a3dc1071c080deca56e953d3aa56560e0580` contains no runtime changes. Validate / Chromium E2E / Package Extension Run ID `49994375595` success on final docs head, Windows Chrome E2E Run ID `49994375576` success, CodeQL Run ID `49994375613` success. Official Product JSON audit skipped. PR #370 is mergeable and ready for squash merge. Main baseline Validate / Chromium E2E / Package Extension Run ID `49987922201`, Windows E2E `49987922174`, and CodeQL `49987922156` succeeded; Official Product JSON audit skipped.
- P0 public-data finding: `review-upload/` has 35 tracked files / 52,570,311 bytes. The 12/10 Full Backup contains two Checkout URL values. No values are reproduced. No existing backup, Git history, or repository visibility was changed; explicit owner decision required for invalidation / Private conversion / history scrub.
- Duplicate data: two 12/10 performance CSV files have identical Git blob SHA. Preserved pending user confirmation.
- main branch metadata reports `protected=false`; required PR review / status checks need owner-side GitHub Settings.
- Open backlog: #357 Z085 children have unresolved Variant mapping; #257 stale Draft UI PR; #259 old-baseline Draft simulation. Do not merge without rebase and current-main tests.
- No live Mellojoy monitoring, Product JSON request, Cart / Checkout request, order confirmation, or payment was performed. Real-site prefetch reuse / 404 recovery / detection→Checkout p50/p95 and 1,000ms target remain unverified.

# AI shared handoff

## 2026-12-17 実機ログ監査（P0-D〜P0-F実装前の履歴。現在の状態は冒頭のCurrent handoffを正とする）

- 2026-12-17のperformance JSON / CSV / Full Backupを監査。詳細は `docs/runtime-log-analysis-2026-12-17.md`、優先順位の正本は `docs/improvement-roadmap.md`。
- 結論: Checkout前の商品identity/Variant/在庫検査が厳しすぎたのではない。A040 / A041の検知後Product JSON先行GETがAbortError、通常JSONとHTML fallbackも404となり、Product JSON検証へ到達する前に停止。後続Z095-1も最初のバッチ終了後に再評価されなかった。
- Full Backupには12:00:44台のA040 / A041 / Z095-1 snapshotがあり、3商品とも選択Variant available=true、登録Variant ID一致。初期404が商品不存在やVariant不一致を示す証拠ではない。
- コード監査: Backgroundは`adding-to-cart` sessionを保存後にSTART_BATCH_PURCHASEを送信。一方Content Scriptの先行GET有効性判定はhandoff前にsession `idle`を要求するため、状態遷移と競合してpending GETがAbortErrorになり得る。P0-Dとして修正。
- P0-E: 404のbounded retry/backoffと候補単位のunresolved分類。P0-F: Cart Add POST前・uncertainty lock claim前だけ後続priority候補を再評価。
- 商品コード・Handle・商品名・Variant ID・available=true・空Cart・Cart全体read-back・POST一回の条件は一切緩めない。商品情報未取得の候補は通過させず、再取得または除外する。
- 最新main extension versionは0.1.16。PR #355/#356のpost-detection prefetch / repeated-detection guardはmain反映済みだが、12/17実機ログでhit 0 / handoff 0 / overlap 0ms / fallback count 0を確認。修正未着手。
- 監視HTMLはHomepage 224 / Collection 216件が全HTTP 200、HTTP 5xxは0。HTML pollは継続した。ETag送信/304は0で、decoded response bytesは約225MiB。これはP0-D〜F完了後のP1計測課題。
- 監視loopには11:56:05頃のhidden tab約5.97秒gap、12:00:42頃のvisibility change、12:00:47頃のowner releaseを記録。直接原因と断定せず、再現テストと実機での追加確認対象。
- P0-D実装PR #359: `fix/dec17-post-detection-handoff-20261217`。保存済みbatch session metadataをBackgroundから渡し、同一session / tab / selected code / official Handleに一致するtransitionだけを許可する。PR #359のRun #3905 / #3906でValidate / Chromium E2E / Package Extension success。Windows Chrome for Testing未実施、main未反映。
- 次の実装順: (1) P0-DのValidate / Chromium E2E / Windows E2E成功を確認 (2) bounded 404 retry / candidate-level failure isolation (3) pre-POST後続候補re-evaluation (4) observability correction。
- 実サイトへの追加アクセス・監視、Cart / Checkout操作はユーザーの明示許可まで行わない。注文確定・決済は実行しない。

---

最終更新: 2026-12-17  
対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`

このファイルは現在状態の引き継ぎ情報の正本。正式な優先順位は `docs/improvement-roadmap.md`、役割分担は `docs/ai-collaboration-protocol.md`、作業履歴は追記専用の `docs/ai-progress-log.md` を参照する。作業開始時はGitHubのmain・PR・CIを再取得する。

## 2026-12-16 main反映済み機能（PR #355 / #356）

- main SHA: `0515a1844c43370aa2715fb4df25b73d81aeb7e1`（handoff更新前）。拡張機能 / package versionは `0.1.16`。
- PR #355 Squash Merge: `f9930405980734d988c0212340665ea843b3d8e9`。selected priority候補のraw detection後に専用 `cache: no-store` Product JSON GETを開始し、最大3 unique Handlesで同一Handleをdedupe。検知後に開始・完了したfresh requestだけをpurchase sessionへhandoff。
- PR #356 Squash Merge: `7dfdf661fdf853222e9aba7bc36f69b75355b432`。同一Handleの1秒poll繰り返し観測でpending / completed / failed speculative GETを再起動しない。stale requestはhandoffで拒否し、通常purchase preflightが新しいGETを行う。aborted entryのみ再試行可能。
- Product JSONのfirst-seen monitor snapshotや検知前in-flight requestは購入根拠にしない。requestStartedAt / fetchedAt / failedAt、既存freshness window、official origin、Handle、商品identity、exact Variant ID、available=trueを維持。
- Empty-Cart baselineとの並列処理、Cart Add uncertainty lock、単一Cart Add POST、同一タブCart全体read-back、Checkout到達までの自動処理、注文確定・決済の非自動化は維持。
- PR #355 Run #49738845644: Validate / Chromium E2E / Package Extension success。main Run #49740268349: Validate / Chromium E2E / Package Extension success。Windows Chrome for Testing Run #49740113196: success。
- PR #356 Run #49740452210: Validate / Chromium E2E / Package Extension success。main post-merge Run #49740723531およびWindows Chrome for Testing Run #49740723307の完了結果・artifactは確認待ち。
- 0.1.16はPR #356のPackage Extension jobで生成確認済み。main post-merge artifact ID・ZIPサイズ・checksumはCI完了後に確認する。
- 実サイトの追加GET負荷・検知→Checkout短縮効果は未測定。今回のテストはmock / offline / virtual inventoryのみ。実サイトアクセス・Cart / Checkout / 注文 / 決済は実施していない。
- 次回の実利用確認はユーザーが明示許可した監視窓のみ。Product JSON GET数 / reuse / fallback / detection→JSON start / detection→Checkout arrivalを同条件で記録する。1秒目標の達成とは扱わない。
- Catalog / images / Variant IDs / A041 / review-uploadはPR #355 / #356で変更していない。


## 最新状態（2026-12-16 PR #352 P1 post-detection Product JSON overlap main反映・CI成功）

- main SHA: `9868a785cdf8cd91334c61a1abf808e38a712296`。拡張機能 / package versionは `0.1.15`。
- P0-A / P0-B / P0-C完了。PR #343同一タブCart read-back、PR #345工程別計測、PR #347 1 / 2 / 3商品benchmark、PR #349 detection merge timing補正はmain反映済み。
- PR #352 `perf: overlap selected post-detection Product JSON with detection settle`をSquash Merge。merge commit / main SHA: `9868a785cdf8cd91334c61a1abf808e38a712296`。旧PR #351は重複branchとしてclose（未merge）。
- P1実装: DOM / page-state / collectionで明示的なavailable=trueを観測した場合だけ、選択済みpriority slotの完全一致コード・公式Handleに限り、650ms detection settle中からProduct JSON GETを開始。最大3枠。unknown / sold-out / 未選択 / 公式外 / product page itemは対象外。
- 初回の在庫検知時刻をitem.inventoryDetectedAtへ保持し、後続scanのsettle timestamp更新で後ろへずらさずBackground candidateへ引き継ぐ。同一Handleの別Variantは、そのVariantの検知時刻以降にrequestが開始済みの場合だけ共有し、それより前なら再開始する。
- 最終merge後にBackgroundが同じpriority candidateとして採用した場合だけ、同一Handle / sessionId / sessionStartedAtへhandoff。検知前の通常snapshot cache / in-flight GETは引き続き破棄する。選択済み候補はgeneric snapshot queue GETを省き、post-detection GETの応答を監査Snapshotへfire-and-forgetで保存する。
- 空Cart baselineとProduct JSONは並列。baseline失敗時は先行GETをabort。GETはcache:no-store、公式origin・Handle・検知後開始/完了を確認。失敗時は既存の404 / HTML fallback・恒久4xx停止条件を維持。商品identity / exact Variant ID / product・variant available=true、Cart Add uncertainty lock / POST一回 / Cart全体read-back / Checkout gateは変更なし。
- 追加metrics: detection→Product JSON start、Product JSON prefetch duration、hit / in-flight handoff数、merge dispatch前overlap時間、dispatch時点でprefetchが完了済みかどうか。
- Tests: scripts/test-detection-product-json-prefetch.mjs、scripts/test-detection.mjs、scripts/test-batch-purchase.mjs、scripts/test-product-json-overlap.mjs、scripts/test-product-json-prefetch-cache.mjs、scripts/test-batch-communication.mjs、scripts/benchmark-detection-to-json.mjs。Validateへ統合。
- PR Run #3803 / `49733429367`: Validate / Chromium E2E / Package Extension success。main Run #3811 / `49734216890`: 同3項目success。Official Product JSON auditは条件skip。Windows Chrome for Testing Run #58 / `49734216924` success。
- main package artifact: `Mellojoy-Quick-Purchase-0.1.15`（artifact ID `16968513948`、Run #3811 / `49734216890`）。ZIP versionは0.1.15のまま。
- 実サイトの短縮効果・GET負荷は未測定。今回のCIはoffline / mock / Playwright interceptのみ。実サイトアクセス・Cart / Checkout / 注文 / 決済は実施していない。
- 次の実利用確認はユーザーが明示許可した監視窓だけ。Product JSON GET数 / reuse / fallback / detection→JSON start / detection→Checkout arrivalを同条件で記録する。1秒目標の達成とは扱わない。
- Catalog / images / Variant IDs / A041 / review-uploadはPR #352で変更していない。


## 2026-12-12 — PR #300 Z002公式商品名の厳格照合（main反映・post-merge CI成功）

- PR #300: https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/300。branch `fix/z002-official-title-identity`、base main `b423144135b523dc5a98a329c0b2b14b8552c69f`。
- 保存済みProduct JSON snapshotから、Z002の公式商品名・公式商品URL（観測されたvariant queryを含む）・Variant名をカタログへ補完。Variant ID `47712223985904` はsnapshotの唯一のVariant IDと一致。
- Purchase identity resolver・Product JSON audit・cart validatorの3か所で、カタログの `officialTitle` を厳格な商品名照合根拠に追加。類似度判定・短い名前の無条件許可は追加していない。
- 113件Playwright fixtureは登録済みofficialTitleがある場合にその値を使用。Z002は公式商品名・商品コード・登録Variant IDの一致を確認し、Z002-1とZ019-2は公式商品名等の根拠が不足するため `product-title-mismatch` で停止する回帰assertを追加。
- 公式snapshotの在庫値は履歴として扱い、現在在庫の根拠にしない。Z002を含め `enabledForPurchase: false` は維持。実サイトへのカート・Checkout・注文・決済通信は行わない。
- 商品コード別102件のsnapshot照合表: `docs/product-json-coverage-audit-2026-12-12.md`。PR #300 main反映後は6進行可能・86要確認・10停止。main適用前baselineの5/86/11からZ002を補完。
- PR #300 Squash Merge commit / main SHA: `a73a6a06e3ad638d20aa26ff511f213f1ae14b43`。
- main post-merge Run #2682 / run ID `48978024630`: Validate / Chromium E2E / Package Extensionすべてsuccess。
- main CI artifact: `full-catalog-113-checkout-48978024630-1`（artifact ID `16618118489`、30日保持）。
- main上の113件Playwright: Checkout到達100/102、identity停止2（Z002-1・Z019-2）、その他失敗0。cart add/read/checkout GET各100、注文送信0・決済要求0。
- main offline timing（ms）: 最速32.330、最遅65.696、中央値36.554、商品別処理時間合計3,702.644、suite wall-clock 4,067.164。実サイト通信・Shopify待機列時間ではない。
- 保存済み公式snapshot audit: 進行可能6・要確認86・停止10（未解決96）。12:03 JST snapshot時点の監査であり、現在在庫を示さない。
- PR #300はmain反映済み。実PCでの公式Product JSON再収集・本番時間計測は別途必要。

## 2026-12-12 — PR #298 全113レコード仮想Checkout検証（main反映済み）

### 最新main / PR / CI
- 最新main: `26fd06f25c7b74e24234706199776ab3810d4361`（PR #298 Squash Merge）。
- PR #298: [113-record virtual-inventory Checkout verification](https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/298)、Squash Merge済み。最終PR head `805014d56a03b607531d8d1728c67e123f806bcc`。
- Merge後main Run #2634 / run ID `48969150636`: Validate / Chromium E2E / Package Extensionすべてsuccess。
- PR Run #2633 / run ID `48968990245`: Validate success、Chromium E2E success、Package Extension skipped（pull_request条件）。
- Final-head push Run #2632 / run ID `48968985826`: Validate success、Chromium E2E success、Package Extension success。
- Test command: `npm run test:full-catalog-checkout-113`。CI runtime: Node.js 24、Playwright 1.57.0、headless Chromium。
- CI artifact: `full-catalog-113-checkout-48969150636-1`（artifact ID `16614905887`、30日保持）。CSV / JSON / Markdownの3ファイルを含む。

### 113件の仮想Checkout結果
- 正本 `extension/catalog.json`: 113レコード。内訳は購入可能leaf 102件、親series 11件。親seriesは単独Variantとしてカート投入せず、レポートには明示的な非購入対象行として残す。
- 仮想在庫は102 leafすべてのfixture Variantで `available=true`。
- 99/102 leafがProduction identity resolver → cart payload → cart read-back validation → Checkout DOM-readyまで到達。カート追加・カート読戻し・Checkout GETは各99回。
- 仮想identity照合停止は3件: Z002「バター」、Z002-1「バター」、Z019-2「お餅」。商品名が短く、resolverの完全一致条件で公式商品名を十分に識別できないため停止。厳格照合を緩和しない。
- その他のカート / Checkout失敗は0件。注文送信0回、決済要求0回。
- 商品処理時間（ms）: 最速33.507、最遅67.903、中央値35.911。商品別処理時間合計3,616.405ms、テスト全体wall-clock 3,954.634ms。
- これらはPlaywrightの完全intercept済みoffline fixtureの時間。実サイト通信、Shopifyサーバー処理、Checkout描画、待機列時間の実測ではない。

### 保存済み公式snapshotの別監査
- snapshot export: 2026-12-12 12:03:35 JST、9商品。
- 102 leafのaudit結果: 進行可能5、要確認86、停止11（要確認＋停止97）。
- この公式snapshot監査と99件のsynthetic virtual Checkout成功は別指標。合成Product JSON / title / Handle / 未登録Variant IDはテストメモリ内だけで生成し、カタログ・Storage・公式Variant mappingへ保存しない。99件を実商品の公式照合完了数と解釈しない。
- 3つのレポート: `113-product-results.csv`、`113-product-diagnostics.json`、`113-product-timing-report.md`。
- 実PCでの最新公式Product JSON再収集、実在庫、実サイトのCheckout所要時間は未検証。注文確定・決済は引き続き自動化しない。

### 変更範囲
- 追加: `scripts/test-full-catalog-113-checkout-playwright.mjs`、`docs/full-catalog-113-checkout-verification.md`。
- 更新: `package.json`、`.github/workflows/validate.yml`。
- 商品台帳、Variant mapping、Storage schema、実購入ロジック、画像データは変更なし。
- 次の候補（提案）: 公式Product JSONの実データを追加取得し、102 leafの要確認・停止理由を商品単位で補完。曖昧な商品名・Variant IDは厳格停止を維持する。実PCの新規exportが得られるまでは実利用成功と扱わない。

---

## 2026-12-12 Windows Chrome E2E cloud execution update

- PC-free path added on branch `test/github-hosted-windows-chrome-e2e`: `.github/workflows/github-hosted-windows-chrome-e2e.yml` uses GitHub-hosted `windows-latest`, verifies installed Google Chrome stable, and runs the existing mock-only Playwright E2E.
- Manual-only `workflow_dispatch`; no PR/push execution or recurring runner cost. It does not require the user's PC, local runner process, or local Chrome installation.
- Existing `.github/workflows/self-hosted-chromium-e2e.yml` is retained as an optional physical-PC validation path, not a blocker for cloud Windows validation.
- First GitHub-hosted Windows run is pending merge and manual dispatch. A passing Ubuntu Chromium run is not counted as Windows Chrome evidence.
- Safety unchanged: only local Playwright fixtures, zero order submissions, no live Mellojoy cart / Checkout / order / payment requests.

## 2026-12-12 Playwright E2E diagnostics current status

### Main / latest CI
- Latest code-bearing main before this docs-only handoff PR: `33fe3b80412749630c471af02d4b5b5ddf2dd05d`.
- Main Run #2349 / `48901077264`: Validate / Chromium E2E / Package Extension all success.
- Main artifact `Mellojoy-Quick-Purchase-0.1.9`: 159,061 bytes; SHA-256 `9f2a2bca313ea4ba65d45f96288b36c86c79ef758f6f78294bd090d0c7946658`.

### P0 — Playwright E2E diagnostics
- PR #264 `test: classify Playwright E2E failures`: Squash Merge `ac085c41d9b567d11c73e50d21cc9850e56a6fc3`. Adds stable failure-stage categories/codes for service-worker startup, popup initialization, Variant identity, Product JSON network, cart verification, Checkout navigation, product detection, and generic communication. Unknown signatures remain `E2E_UNKNOWN`; classification is diagnostic indexing, not a root-cause replacement.
- PR #264 CI: branch Run #2338 / `48900094129` all success; PR Run #2339 / `48900099915` Validate and Chromium E2E success, Package Extension skipped as expected; main Run #2340 / `48900294161` all success.
- PR #265 `test: assert detection-to-Product-JSON E2E timing`: Squash Merge `07bf7f384581921103260e3fd0e6d60cd08f0d48`. E2E now reads the persisted critical `purchase-flow` metric and asserts detection-to-JSON start latency, Product JSON wall / total / max duration, request / retry counts, pre-cart readiness, and cart-add duration. No production timing implementation or log schema was changed.
- PR #265 CI: branch Run #2343 / `48900477993` all success; PR Run #2344 / `48900507927` Validate and Chromium E2E success, Package Extension skipped as expected; main Run #2345 / `48900697939` all success. Additional main-base Run #2346 / `48900832001` all success.

### P1 — Self-hosted Windows Chrome
- PR #266 `test: add manual Windows Chrome E2E workflow`: Squash Merge `33fe3b80412749630c471af02d4b5b5ddf2dd05d`.
- Adds `.github/workflows/self-hosted-chromium-e2e.yml`, manual-only, using existing labels `[self-hosted, Windows, X64, mellojoy-ci]`, installed Google Chrome stable (`PLAYWRIGHT_CHANNEL=chrome`), existing offline-fixture E2E, and failure-only diagnostic artifact (7-day retention). Normal Ubuntu CI continues to use pinned Playwright Chromium.
- PR #266 CI: branch Run #2347 / `48900859039` all success; PR Run #2348 / `48900866006` Validate and Chromium E2E success, Package Extension skipped as expected; main Run #2349 / `48901077264` all success. The manual Windows workflow itself has **not** been run.
- User action required: keep the existing Windows self-hosted runner process active in an interactive desktop session, then manually run **Actions → Self-hosted Windows Chrome E2E → Run workflow**. This is needed to verify installed Chrome and the Windows desktop session. Do not treat the Linux Chromium E2E as Windows Chrome verification.

### Safety / scope
- No production purchase code, cart / Checkout / order handling, catalog, Variant mapping, Storage schema, AUD records, or performance-log schema changed in PRs #264–#266.
- Existing Mellojoy-origin E2E requests remain locally fulfilled by Playwright; order submission remains asserted to be zero.
- P1-2 Service Worker termination/restart and persisted-state recovery tests are not started. Start after the first Windows Chrome run is verified.

## 最新main・CI

- 最新コード変更main: `33fe3b80412749630c471af02d4b5b5ddf2dd05d`（PR #266 P1-1 Self-hosted Windows Chrome E2E workflow Squash Merge後。以降のPR #267は共有記録のみ）。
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


## 2026-12-12 Playwright E2E failure diagnostics (PR in progress)

- Current main baseline for this task: 4689c61dc434103e5872251d1d3c3c993aa283c1.
- Dedicated branch: test/playwright-e2e-diagnostics.
- Add failure-only screenshots for up to eight open E2E pages and Playwright Trace (trace.zip, screenshots / DOM snapshots / sources).
- GitHub Actions uploads the diagnostics only when the Chromium E2E job fails; artifact retention is 7 days and missing artifacts are ignored so the upload step does not replace the original test result.
- Add scripts/test-e2e-diagnostics.mjs to verify screenshot failure isolation and Trace saving using local fake pages/filesystem. No live store, cart, Checkout, order, payment, or Discord endpoint is contacted.
- Purchase logic, product catalog, Variant mappings, AUD logs, performance CSV schema, and Storage schema are unchanged.
- CI validation and PR review are pending. Do not describe the implementation as merged until the PR checks and main verification complete.

- PR #261 Run #2325 (`48897976620`): Validate success; Chromium E2E success; diagnostics helper fixture success; Package Extension skipped as expected for pull_request. Failure-only upload step skipped because E2E passed. No intentional failure was injected; artifact contents/size remain unverified until a naturally occurring failure or separately approved isolated failure-path exercise.


## 2026-12-12 PR #261 merged / main verification
- PR #261: https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/261 — Squash Merge complete. Merge commit `7835f38447d32f2edc8536fbd639fb2f3e827a30`.
- PR Run #2325 (`48897976620`) and docs-only follow-up Run #2327 (`48898209536`): Validate / Chromium E2E success; Package Extension skipped by PR condition.
- Main Run #2328 (`48898423283`): Validate / Chromium E2E / Package Extension all success.
- Main artifact `Mellojoy-Quick-Purchase-0.1.9`: 159,061 bytes, SHA-256 `d3b1a33e8d4e264f254dca270bed9faf80b43cad7a0a46b0ad81155a4d923b95`.
- The failure-only upload step was skipped on all successful E2E runs. Actual downloadable failure artifact remains unobserved; no forced failure was injected.
- PR #262 (`test/playwright-trace-archive-integration`) adds a real headless Playwright fixture to validate PNG screenshot and ZIP Trace creation with local-only content, plus the existing failure-isolation and eight-page-bound tests.


## 2026-12-12 PR #262 merged / main verification
- PR #262: https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/262 — Squash Merge complete. Merge commit `20faa9a674a88f3a7f2005a0185ebee550b8ab22`.
- PR Run #2331 (`48898769394`): Validate / Chromium E2E success; real Playwright diagnostics integration fixture success; Package Extension skipped as expected.
- Branch Push Run #2330 (`48898755199`): Validate / Chromium E2E / Package Extension all success.
- Main Run #2332 (`48899036886`): Validate / Chromium E2E / Package Extension all success.
- Main artifact `Mellojoy-Quick-Purchase-0.1.9`: 159,061 bytes, SHA-256 `97b499e721ed8ca7bb94fe1950bc8b47af8aaff847356d098eeb270ccee08dee`.
- The test generated and validated a real PNG and ZIP Trace archive using local-only page content. The failure-only upload step was skipped on successful E2E runs; no forced failure or live-store request was introduced.


## 2026-12-12 — Latest Windows Chromium E2E / P1-2 handoff

- Latest main: `1046b307d2644b61d1f1a1e5ee32e85bdabbeebd`（PR #270 Squash Merge）。
- PR #270 CI: Validate / Chromium extension E2E / Package Extension success。変更対象はWindows E2E workflowのみ。
- GitHub-hosted Windows workflow Run #5: https://github.com/v3n1l/Mellojoy-Quick-Purchase/actions/runs/48918837701 — success。RunnerはWindows Server 2025。Google Chrome stable 158.0.8127.108を検出したが、拡張機能テストはPlaywright Chromium 143.0.7499.4で実行（Chrome本体での拡張機能実行と混同しない）。
- Log confirms Manifest V3 Service Worker and popup startup; product JSON bridge / Content Script; Product / Variant identity; A035 404 HTML fallback; strict stop before cart add on mismatches; cart verification; checkout preparation and navigation; simulated queue measurement; timeout / duplicate navigation guards. Order submission and payment requests: none.
- Scope remains offline mock only. No live store, real cart / Checkout, order, payment, or Discord traffic.
- P1-1 Windows-hosted mock E2E gate is satisfied. P1-2 may now begin: isolate Service Worker termination/restart, persisted Storage recovery, generation ownership, and duplicate-action prevention fixtures. Preserve production purchase flow and all safety boundaries; no order/payment automation.


## 2026-12-12 — P1-2 first recovery fixture merged

- Latest main after PR #272: `8c1f6d1a55d4d6b8562bad044e02a85a78f1fa52`.
- PR #272: https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/272 — Squash Merged after PR Run #2385 success (Validate / Chromium E2E; Package Extension skipped as expected for pull_request). Push Run #2384 passed Validate / Chromium E2E / Package Extension.
- Added `scripts/test-service-worker-recovery.mjs`, package script `test:service-worker-recovery`, and a dedicated Validate workflow step.
- The mock retains persistent Storage while recreating VM worker globals, queue, and store. It checks recovery of `purchaseSession`, `enabled`, and `dailyConfirmedDate`; rejects an old-session update after a newer session is persisted; and proves concurrent preflight-to-cart state claims allow exactly one mutator to run.
- Existing `test-monitor-network-cancellation.mjs` independently covers generation invalidation / abort / delayed stale response discard / fresh response acceptance. Existing purchase-session queue fixture covers single-writer serialization.
- Important limitation: this is a worker-runtime recreation fixture over a mock Storage adapter, not yet a browser-driven forced Service Worker termination/restart test. Do not mark P1-2 complete.
- Next: add a Playwright Chromium extension test that explicitly stops the MV3 worker, wakes it through a registered event/message, and verifies state recovery; then test stale generation / duplicate message replay through the real Background message boundary with mocked Chrome APIs and assert no duplicate cart-add dispatch.
- Keep mock-only routing. No real store/cart/Checkout/order/payment/Discord requests. Do not automate order submission or payment. No production code or Storage schema change without a failing fixture proving necessity.


## 2026-12-12 — Latest handoff: P1-2 completed

- Main after PR #277: 8178001810e314900449b06346bbc91f04ace86b.
- PR #275 merged: 30daff67fb9bc79e499dd0ed2af3b706efbb5bd5. Chrome internals Stop / Start visibly observed STOPPED -> RUNNING; persisted chrome.storage.local enabled / dailyConfirmedDate / purchaseSession recovered.
- PR #276 merged: 92a267c66c4444174928e44552b95cd7a27b2951. Actual Background PURCHASE_RESULT branch fixture rejects stale sessionId and startedAt, and concurrent duplicate cart-added messages cause one state transition and one cart navigation.
- PR #277 merged: 8178001810e314900449b06346bbc91f04ace86b. Content Script now claims one cart-add POST per purchase session generation after assertPurchaseGeneration. Duplicate and ambiguous-response retries are blocked. Duplicate invocation returns silently so it cannot overwrite the first attempt with a stopped result.
- PR #277 Push Run 48922981560: Validate / Chromium E2E / Package Extension success. PR Run 48922986384: Validate success.
- Chromium E2E output explicitly reports Service Worker stop/restart + Storage recovery PASS and Chromium extension E2E PASS. Initial and A035 cart-add POSTs were validated against the local mocked cart before Checkout. No order submission or payment request.
- PR #274 remains Open / unmerged per user request. It is the earlier superseded attempt; do not merge it.
- Safety: all store-origin traffic is Playwright route-mocked. No live shop, cart, Checkout, order, payment, or Discord traffic. Do not automate final order submission or payment.
- Scope caveat: Content Script cartAddAttemptGuard is in-memory for the lifetime of that Content Script page. It is not a persistent POST ledger across page reloads. If reload/re-delivery becomes a target, separately test and strengthen the Background session-status gate before claiming cross-reload exactly-once behavior.
- P1-2 sequence is complete for the defined browser/Background/Content Script fixtures. Next roadmap work should move to the next priority item, not reopen P1-2 unless new evidence appears.


## 2026-12-12 — Next task: P0-3 diagnostic Artifact upload proof

- Branch: `test/e2e-diagnostics-artifact-upload-20261212`.
- Added an isolated manual workflow that intentionally fails only its offline diagnostic fixture after generating a real PNG screenshot, Playwright Trace ZIP, and SHA-256 manifest. The failure is contained with `continue-on-error`; upload runs only when that fixture step outcome is failure.
- Added the artifact bundle generator to the normal Validate job in non-failing mode.
- Remaining user-facing gate: after PR merge, dispatch `.github/workflows/e2e-diagnostics-artifact-verification.yml` once and inspect the uploaded artifact. P0-3 must remain pending until the artifact is actually listed and its contents / size are verified.
- No live shop, cart, Checkout, order, payment, or Discord traffic. No purchase flow changes.


## 2026-12-12 — PR #279 merged; only manual Artifact proof remains

- PR #279 Squash Merge: `d3914d468d79866fd902e53bf6fa4a25b61e92ce`.
- Push Run `48924661997`, PR Run `48924676709`, and main Run `48924863641`: all required checks passed (Validate / Chromium E2E; Package Extension passed on push and main, skipped on PR as expected).
- The upload-ready local fixture passed. Main E2E logs show a valid PNG screenshot (15,915 bytes) and Trace ZIP (11,695 bytes), plus SHA-256 manifest generation.
- The regular E2E was successful, so the real failure-only upload step remained skipped by design.
- Remaining: run the manual-only workflow `.github/workflows/e2e-diagnostics-artifact-verification.yml` and inspect its downloadable Artifact. Do not mark P0-3 complete before that evidence exists.

 
## 2026-12-12 — P0-3 failure diagnostic Artifact upload 検証完了 / 次工程へ

- P0-3のmanual workflow Run `48926758692` はsuccess。offline fixture failureを起点にfailure-only uploadが実行され、Artifact `chromium-e2e-diagnostics-fixture-48926758692-1`（ID `16595064777`、23,528 bytes）が実際に作成された。
- Artifactをdownloadし、外側ZIP、PNG screenshot、Trace ZIP、SHA-256 manifestの整合性を検証済み。PNG 15,915 bytes、Trace ZIP 18,815 bytes。詳細hashは `docs/ai-progress-log.md` の実測記録を参照。
- **P0-3「失敗時診断アーティファクトのアップロード経路」は完了。** Artifact保持期限は2026-12-19T03:44:59Z。
- 次は統合ロードマップの次優先項目へ進む。P0-3を再開するのは、CIでupload失敗・破損・欠落など新しい証拠が出た場合のみ。
- 安全境界: offline fixtureのみ。実ショップ / cart / Checkout / order / payment / Discord通信なし。注文確定・決済自動化なし。


## 2026-12-12 — 最新実利用ログ分析と次の優先作業

- 最新ログはupload commit `22c735ef0bed337c1d2a2868447c42321811ab5a`。詳細分析: `docs/runtime-log-analysis-2026-12-12.md`。優先順位の正本は `docs/improvement-roadmap.md`。
- P0 next: (1) 11:55 JSTに予約された全商品Product JSON collection Alarmが12:03:27 JST時点でもscheduledのままで、開始ログがない問題の原因調査とSW restart mock test、(2) catalog auditが102候補すべてnot-found / publishedProductCount=0とする一方、9 snapshotsが保存されている不整合の再現・修正。
- P1 next: purchase preflightとcanonical handle / fresh snapshot / in-flight fetch共有。今回B002はpreflightでHTTP 404・HTML fallback後もproductId未確認のため安全停止。200 snapshotは後続取得だった。prefetchHit=0 / inFlightHandoff=0。
- P1 next: monitoring request load optimization. 11:55:01〜12:03:18 JSTの8m17sでhomepage HTML 326 responses / 151.51 MiBとcollection HTML 327 / 169.16 MiB、合計約320.67 MiB。2 URLの別取得なので同一URL重複とは断定しない。ETag / 304 supportを計測してから最適化。
- P1 next: stabilize DOM product signatures. 733 metrics rows show both cache-hit counters zero; 744 merged-detection dispatches with repeated changedCount 4/13/14. Collector cardName includes whole card.innerText, including action UI labels; isolate UI text from product identity signature.
- Product JSON image pipeline appears healthy in this sample: 9/9 raw/normalized/sanitized/stored image counts match, featured image 9/9, save confirmed.
- Priority slot Z079-3 was sold out in its snapshot (variant 50408637661424 false); Z079-4 was available but must not be substituted automatically. B002 and A040 snapshots were available=true, but those snapshots were saved after the purchase-flow stop.
- Purchase flow stopped safely before cart add: batchCount=0, cartAddStatus=0, cartAddResponseItems=0. No order or payment.
- Performance records end at 12:03:18 JST; there is no evidence for 12:03–12:10 monitoring or automatic stop. Keep this unverified.
- All follow-up tests must be offline/mock-only. Preserve strict Variant identity and fail-closed behavior; no live order/payment. The next work is not a retry loop against the store.


## 2026-12-12 — P0 Product JSON collection Alarm recovery updated

- PR #284 merged to main: `369d5e2b0ba1bbd4cc78015ec8858036fe3479b3`.
- On extension install/update and browser startup, Background now reconciles persisted Product JSON collection schedule with the actual Chrome Alarm. It re-arms a missing future alarm, recovers a due alarm only within 11:55–12:10 JST, and expires stale/late schedules.
- Reservation state is persisted before Alarm creation. Alarm-fired handling shares the same decision helper. New recovery metrics record trigger/action/reason.
- Offline tests and full Validate + Chromium E2E passed on PR #284. Real physical-PC alarm behavior and next daily collection window still require observation; do not mark operational verification complete yet.
- Next task in priority order remains P0 #2: fix the 9 saved Product JSON snapshots being excluded from catalog audit (102/102 not-found while snapshots exist). Reproduce empty/partial/non-empty collectedHandles semantics offline; keep "uncollected" distinct from "unpublished".
- No real purchase or live-store request was used in the recovery tests.


## 2026-12-12 — P0 snapshot/audit reconciliation merged

- PR #286 merged: `0f8de40f8b0a79c0a2c2c19d5c4818f8fab9e54f`.
- Popup audit no longer treats empty `collectedHandles` as "exclude all saved snapshots". It audits newest saved version per handle regardless of whether the snapshot originated in bulk collection or preflight/page fetch.
- Count fallback uses max(productsFetched, prepared snapshots). Collection absence decisions require same-day JST completion; otherwise missing candidates remain 要確認.
- Snapshots older than five minutes are historical evidence only: availability is 不明 and classification 要確認. Do not treat an old available=true as current stock.
- Offline regression tests and Validate / Chromium E2E passed. User must update/reload extension and export a new audit to verify the nine existing saved snapshots are counted in actual Popup behavior.
- Next priority: P1 preflight + fresh snapshot/in-flight Product JSON sharing. Keep strict product/Variant ID identity, generation ownership and fail-closed behavior. No unbounded 404 retries.
- P1 follow-ups after that: HTML request/dispatch reduction, then DOM identity signature separation from UI labels.


## 2026-12-12 — P1 Product JSON preflight/snapshot retry hardening merged

- PR #288 merged: f00648236ef494d061b58df6c22b6affa9ef72bd.
- Official Product JSON .js read-only GETs (snapshot prefetch and purchase preflight only) now opt into one 404 retry after 350ms. Default read requests still do not retry 404; 429 remains non-retryable. Maximum two attempts.
- Existing in-flight handoff still requires exact Handle, current generation, purchase session identity, and <=5s freshness. Stale or mismatched data fails closed.
- Validate + Chromium E2E passed on PR head. The next real log must verify productJsonRetryCount, productJsonPrefetchHitCount, productJsonInFlightHandoffCount, and final preflight result. No real-use success claim yet.
- Next implementation priority: P1 #4 reduce monitoring HTML transfer and repeated detection dispatch. Measure separate homepage vs collection requests; do not assume same-URL duplication. Preserve 11:55–12:10 window and 1s monitor requirement; no bypass of rate limits or queue.


## 2026-12-12 — P1 conditional HTML polling merged

- PR #291 merged: d380daddf4cd1ba3752b191690af61488b5e6bcc.
- Separate ETag / Last-Modified validator caches for homepage and collection. Explicit conditional headers; cache:no-store ensures fresh content-script instances start with 200. HTTP 304 reuses last parsed items and refreshes observedAt, skipping body read/DOMParser/collect while keeping source snapshots fresh.
- New diagnostics capture 304 and response validator/cache metadata plus server Content-Length and decoded body bytes. No ETag values are stored in logs.
- Dec 12's 320.67 MiB was decoded response body size, not wire transfer bytes. Actual wire volume was not recorded; do not conflate the two.
- Validate and Chromium E2E passed. Real ETag/304 support remains unverified until next daily monitoring run. If server has no validators, optimization stays behavior-neutral but will not reduce body size.
- Next priority P1 #5: separate product identity fields from card UI/action text and stabilize detection signatures. Preserve item identity and avoid false stock-state changes.


## 2026-12-12 — P1 DOM identity/signature stabilization merged

- PR #293 merged: bbd4f678dc248ae75b2a942712df6848960eae16.
- Product card identity text now excludes buttons, submit controls, role=button, selects and cart/add forms. Product title node is preferred; fallback text is action-stripped. Product page name uses heading/stable identity.
- StockState still reads full visible text and enabled add button, so removing UI text from identity does not discard availability evidence.
- Detection signature prefers productTitle and retains code, URL, stock state, page type, image and variantName. UI label-only changes no longer trigger a changed signature; real stock-state changes remain significant.
- Offline tests + Validate + Chromium E2E passed. Next real-use log must compare changedCount / duplicateSuppressedCount to confirm reduction; Dec 12's 4/13/14 pattern was only a plausible symptom.
- P1 #4 conditional HTML polling is code-complete; actual server ETag/304 support and response savings still need next monitoring-window evidence. P0 alarm actual physical-PC run and P0 snapshot audit actual 9-item re-export also remain pending.

## 2026-12-12 — 全102商品Checkout仮想検証・Windows Chrome診断の整理

- 対象PR: [#295](https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/295)（全102商品・全在庫あり仮想Checkoutシミュレーション）。2026-12-12にSquash Merge済み。Merge commit / main SHA: `9e9ddd6d4b273694afb57b08cdb03fe0f48f4058`。
- 正式ロードマップのP1 Windows E2E条件はPR #270 / Run #5（run ID `48918837701`）で完了済み。Windows Server 2025上でPlaywright Chromium 143によりManifest V3 Service Worker起動、商品照合、カート検証、Checkout遷移までmock E2E成功。Google Chrome stable 158は検出したが、このRunの拡張機能テスト実行エンジンではない。
- 別のGoogle Chrome stable 158実行Run #48918017150はService Worker未登録で失敗。Artifactの`service-worker-startup.json`ではChrome 158.0.8127.108、manifest読込成功、Service Worker 0件、`chrome://extensions/`に「This setting is managed by your administrator」の表示を確認。拡張機能自体がChromeにロードされていないため、Backgroundコード実行後のService Worker障害とは区別する。管理ポリシーが原因候補だが、具体的なpolicy名は未確認。P1-1の成功済みChromium gateを未完了へ戻さない。
- Snapshot export `review-upload/mellojoy-product-json-snapshots-2026-12-12.json` は12:03:35 JST、9商品・9 versions。従来のaudit JSONは11:50:42 JST生成で、Snapshot exportより約12分53秒古い。したがってpublishedProductCount=0の旧audit結果は、最新9件を取り込んだ後の監査結果ではない。
- PR #286の実装どおり、Popupは保存済みsnapshotを`prepareAuditProducts`経由で監査する。PR #295の新規offline testは実際の`prepareAuditProducts` / `auditCatalog`を最新snapshot exportに対して実行し、102候補・公開Product JSON 9件・登録Variant ID一致7候補・未解決97候補を確認。5分超の過去snapshotを現在在庫として扱わない。実PCで拡張機能を更新／再読込した後のPopup再exportは別途未確認。
- カタログの不足項目は102 leaf候補中、Variant ID未登録81、公式商品URL未登録87、officialTitle未登録87。最新9 snapshotのVariant IDに含まれない登録IDは14候補（そのうち9候補は登録Variant IDと公式URLを持つがsnapshot未収録）。これらの数は重複する分類。
- PR #295の仮想シミュレーションは、合成ID・合成URL・合成title aliasをテスト実行中のメモリだけで生成。公式カタログ、Variant mapping、Storageへ書き込まない。全102候補のstrict identity照合、在庫あり、3商品単位34グループ、102 cart itemsのread-back validation、34 Checkout route assertionsがPASS。注文確定・決済・live store requestは0。
- 最終PR head Run #2603 / #48943691726（push）: Validate / Chromium E2E / Package Extension success。PR Run #2604 / #48943695581: Validate / Chromium E2E success、Package ExtensionはPR workflow条件でskip。仮想テストのNode logic-only elapsedは16.902496ms（0.016902秒）。
- PR #295はSquash Merge済み。残る実PC確認は、拡張機能更新／再読込後にPopupで9 snapshotを再exportし、監査結果を確認すること。実利用の本番サーバー応答・Shopify queue時間は未計測。注文確定・決済は自動化しない。

### 2026-12-12 — Mock browser E2E timing capture added
- PR #295 now prints the existing successful Playwright Chromium E2E timing fields instead of only asserting that they exist.
- Repeated mock Chromium E2E runs: Run #2597 measured single-item detection→Checkout page arrival **124ms (0.124s)**; final-head Run #2600 measured **138ms (0.138s)**. This gives a mock-run range of 124–138ms, not a live-site guarantee.
- Final-head Run #2600 breakdown: detection→first Product JSON start 17ms; Product JSON wall 6.7ms; pre-cart-ready 12ms; cart-add request 5.1ms; Checkout preparation 0ms; Checkout request→page arrival 53ms; total detection→Checkout page arrival 138ms.
- After Checkout page arrival, the isolated mock queue waited 1,503ms; Checkout request→ready was 1,557ms. Queue wait is separate from detection→Checkout page arrival.
- A035 404→bounded retry→HTML fallback: Run #2597 measured detection→Checkout page arrival **509ms (0.509s)**; final-head Run #2600 measured **516ms (0.516s)**.
- These are Playwright Chromium browser E2E values against fully intercepted/mock store routes, not live Mellojoy latency. They demonstrate timing instrumentation and mocked-flow behavior; do not treat them as a production guarantee or as a 102-item single-cart timing.


## 2026-12-13 — 公式Product JSONの公開取得監査と113件Checkout再実行

- 作業PR: [#302](https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/302)。公式公開Product JSONのread-only collector、商品コード別CSV/JSON/Markdown出力、Validate内の専用CI jobを追加。Squash Merge済み（main commit 2529ff6a868f3bb3f33f2799570e2d474398af8f）。
- 取得時刻: 2026-12-13 11:28 JST。公開一覧3 endpoint（products.json / collections/all/products.json / collections/mellojoy/products.json）をページ終端まで取得。公開一覧から4商品・4 Variantを取得。カタログ登録URL16件のうち4件HTTP 200、12件HTTP 404。公式URL未登録86件。
- 一意照合できた4件はD002 / Z094 / Z095-1 / Z095-2。Variant IDは全件登録値と一致。4件とも取得時available=false。既存カタログmappingが既に一致していたため、新規Variant mappingの追加・カタログ書換えはなし。
- A035（検索結果上の旧Handle 2件）、A036、A041、Z002-1、Z079-3、Z001-1の公式Product .js endpointを確認したがHTTP 404。登録URLの404も、古い検索結果のHandleも、別Handleの推測根拠にはしない。
- Shopify predictive search endpointは12コードのprobeで全件HTTP 417。検索APIが要求を受け付けなかったため、検索probe結果を「商品不存在」と解釈しない。
- strict auditはcollectionComplete=falseで実行。進行可能0・要確認96・停止6。停止はD002/Z094/Z095-1/Z095-2の在庫false 4件、およびZ080-1/Z080-2の商品コード不一致2件。Product JSON未発見98件は未公開と断定せず、要確認に維持。
- 商品別102行の結果はCI artifact official-product-json-coverage-49056490833-1。公式snapshot 4件、コード別CSV/JSON/Markdownを保存。Run: https://github.com/v3n1l/Mellojoy-Quick-Purchase/actions/runs/49056490833
- 同じPR CI Run #2724で113-record virtual-inventory Checkout testを再実行。100/102 Checkout ready、identity stop 2件（Z002-1 / Z019-2）、other failures 0、注文送信0・決済要求0。102 leafすべて仮想available=true、11 parent seriesはnon-purchasableとして保持。
- 113件テスト時間（offline intercepted fixture）: 最速32.492ms、最遅83.918ms、中央値35.0135ms、商品別合計3,574.017ms、suite wall-clock 3,914.895ms。前回Run #2682の中央値36.554ms / suite 4,067.164msと比較し、今回のrun値は中央値-4.21%、suite -3.74%。環境変動を含むオフライン測定であり、コード変更による本番速度改善とは断定しない。
- 同一100商品のper-code timing比較: purchase processingは75商品で短縮・25商品で増加、cart processingは71短縮・29増加、checkout navigationは71短縮・29増加。平均purchase 37.023→35.737ms、中央値36.554→35.0135ms。詳細CSVはローカル比較CSVとして生成済み。
- 公式Product JSONの取得不足は未解決。次は実PCのProduct JSON収集Alarmで、販売サイトのページから実際に発見したHandleを含むsnapshotを再exportする。取得できた公式title / Handle / URL / Variant IDが一意一致するものだけcatalogへ反映し、反映後に113件Checkout testを再実行する。注文確定・決済は自動化しない。


### 2026-12-13 — PR #302 main反映確認

- PR #302は2026-12-13にSquash Merge済み。main commit: 2529ff6a868f3bb3f33f2799570e2d474398af8f。
- Merge後main Run #2731 / 49056836186: Validate success、Chromium E2E success、Package Extension success。PR専用official-product-json-audit jobはmain pushではskip（監査実行はPR Run #2730でsuccess）。
- 最新PR Run #2730の113-record virtual Checkout: 100/102 ready、Z002-1 / Z019-2 strict identity stop、other failures 0、注文送信0、決済要求0。
- Run #2730 timing（offline fixture）: fastest 30.966ms、slowest 81.319ms、median 32.819ms、商品別合計 3,366.088ms、suite wall-clock 3,697.960ms。
- Run #2682 baselineと同一100コード比較: purchase 96短縮/4増加、cart 91短縮/9増加、Checkout navigation 91短縮/9増加。Median purchase 36.554→32.819ms。複数run間で測定値は変動するため、実装改善による本番速度向上とは断定しない。


## 2026-12-13 — 過去Product JSON・Full Backup・検知履歴の統合監査（PR #304）

- PR #304: [Audit merged historical Product JSON before live re-collection](https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/304)。4日分のsnapshotとFull Backup内のProduct JSON snapshotを統合し、production auditへ接続。Full Backupの必要フィールドだけをread-only抽出し、全バックアップや無関係な個人環境データはCI artifactへ出力しない。
- 統合結果: 27 unique Handles / 63 versions / 43 unique Variant IDs。113 catalog records（102 leaf / 11 parent series）を再照合。公式titleまたはVariant titleでコード一致33件、登録Variant ID完全一致17件、Variant titleに子コードがあるが登録ID不足11件、単一Variantの商品コード候補5件、ID/Handleだけの追加根拠6件、コード完全一致根拠なし69件。検知履歴から14コード・14商品パスの追加leadを抽出。これらは互いに重複する証拠指標であり、購入可能件数ではない。
- Production strict audit（12/12 export時点）: 進行可能6 / 要確認84 / 停止12。collectionComplete=false。6件の進行可能は12/12 export時点の5分鮮度判定であり、12/13現在の在庫保証ではない。売り切れ観測1件、在庫不明95件。現在在庫は新しい実PC snapshotが必要。
- 公式商品名・Variant title・Handle・Product ID・全Variant ID・登録情報をコード別にCSV/JSON/Markdownへ出力。曖昧な候補やID不足を自動補完せず、strict stopを維持。
- 113-record offline Playwright Checkout testを統合snapshotで再実行。100/102 leafがCheckout DOM ready、2件はstrict identity stop、other failures 0。仮想available=true 102件、cart add/read/Checkout GET 100回ずつ、注文送信0・決済要求0。最速25.314ms、最遅65.399ms、中央値27.385ms（offline fixtureのみ）。
- CI push Run #2756 / `49059147986`: Validate / Chromium E2E / Package Extension success。PR Run #2757 / `49059151120`: Validate / Chromium E2E success、Package ExtensionはPR条件でskip。
- Artifact: `full-catalog-113-checkout-49059147986-1`（30日保持）。統合snapshot、102行コード別監査、113行Checkout結果、timing reportを含む。
- 詳細: `docs/historical-product-json-integration-audit-2026-12-13.md`。
- 次は実PCの11:55〜12:10収集Alarmで新しいsnapshotを取得し、既存27 Handleを重複再取得せず不足分だけ補完する。収集完了後は既存方針どおり通信を停止。カタログmappingは今回変更していない。


## 2026-12-14 — P2-5 Cart Add POST redirect / response-origin guard

- Main post-merge gates confirmed before implementation: main Run `49213701753` Validate / Chromium E2E / Package Extension success; Windows Chrome for Testing Run `49213701776` success. Official Product JSON audit skipped by workflow condition.
- Branch: `fix/cart-add-redirect-origin-guard-20261214`.
- `extension/content.js`: Cart Add POST now uses `redirect: "error"`; validates `response.url` parses and matches `https://www.mellojoyjapan.com` origin and rejects `response.redirected`; requires successful HTTP response and valid JSON object with an `items` array.
- Any rejected redirect, invalid/cross-origin response URL, non-success HTTP status, JSON parse failure, or malformed payload enters the existing `CART_ADD_ATTEMPT_UNCERTAIN` path. The persistent lock remains in place; no automatic POST retry is added.
- `scripts/test-cart-add-uncertainty-lock.mjs`: added fail-closed source assertions for redirect, response origin, malformed JSON/payload, and uncertain-lock routing. CI will provide execution evidence.
- Safety: no live store, cart, Checkout, order, payment, or Discord requests. No catalog, image, Variant ID, or purchase-setting changes. New PR must not be merged without explicit user approval.


- PR #333 CI follow-up: Chromium E2E and Package Extension passed; Validate initially failed because the new generic HTTP error masked Shopify's 422 response description. Corrected handling to parse JSON after URL/origin validation, preserve server-provided description/message for non-2xx responses, and still route through uncertain-lock handling. Latest PR Run #3419 (`49215199324`, head `1a4c318d923b76339e894d0f026c6c71a406c70d`): Validate / Chromium E2E / Package Extension all success; Official Product JSON audit skipped by workflow condition. Windows E2E will run after main merge.


- PR #333 final validation: Run #3419 / #49215199324, head `1a4c318d923b76339e894d0f026c6c71a406c70d`: Validate success, Chromium E2E success, Package Extension success; Official Product JSON audit skipped. First Validate failure was fixed by preserving server-provided HTTP 422 description/message. Draft PR remains unmerged; Windows E2E is scheduled by main push after approved merge.


## 2026-12-17 — privacy/history cleanup closeout

- Current main after history rewrite and verification: `22852004c2faa135bac7402723da2691ac85af71` (before this docs-only closeout PR).
- Current `review-upload/` tree contains only `README.md`.
- 34 raw exports were removed by PR #372. History rewrite run #50001596203 updated all advertised branches and tags. Verification run #50002219353 passed: 393 branches, 0 tags, 4,293 reachable commits, no raw `review-upload/` paths in branch/tag history.
- GitHub internal PR refs may still retain old objects; contact GitHub Support for cached-view / internal PR-ref cleanup. Forks, clones, caches, and downloaded artifacts may also retain copies.
- No raw export was copied to a private external destination. If originals are still needed, owner must retain them in a private location outside the public repository.
- PR #371/#257/#259 closed; #357 remains Draft pending authoritative Z085 Variant mapping. PR #372/#373/#374/#375 merged.
- main branch protection remains disabled and requires owner configuration in GitHub Settings.
- No live Mellojoy site, Product JSON, Cart, Checkout, order, or payment requests.


## Final state after one-time workflow retirement — 2026-12-17

- PR #376 merged; one-time purge/verification workflow files removed from main. Their trigger branches were made inert by deleting workflow and marker files.
- Main: `39b685b9813eaf6acf104bbd42a5411f3d26391f` before this docs-only update. Current `review-upload/` contains only the safe README.
- Main CI after #376: Validate / Chromium E2E / Package Extension, Windows Chrome E2E, and CodeQL all passed.
- Branch/tag history verification remains: 393 branches, 0 tags, 4,293 reachable commits; no raw `review-upload/` paths. Additional temporary/maintenance branches were created after that verification; they were created from rewritten history and contain no raw exports.
- GitHub internal PR refs/cached views remain a Support follow-up. Support may decline if the content is not considered sensitive or the risk can be mitigated by invalidating a URL. Do not send actual URL values in a ticket.
- PR #357 refreshed to current main and remains Draft / not mergeable pending authoritative Z085 child Variant evidence.
- Main branch protection remains disabled; owner action required.
