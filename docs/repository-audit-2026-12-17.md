# リポジトリ全体監査 — 2026-12-17（再監査・統合版）

## 監査基準と対象

- Repository: `v3n1l/Mellojoy-Quick-Purchase`（Public）
- 再監査開始時main SHA: `25eb2706c6c2e546c8908e4199dacf95dc3cd72f`
- 再監査開始時のGit tree: 296 entries、recursive tree `truncated=false`
- main extension / package version: `0.1.17`
- 今回の修正ブランチ: `audit/repo-wide-hardening-current-20261217`（version `0.1.18`）
- 対象: repository tree全件の棚卸し、Manifest V3 / permissions、Background message boundary、Content / MAIN-world bridge、全Popup画像・リンクsink、商品URL・画像URLの正規化、Cart / Checkoutの安全ゲート、backup/export、全GitHub Actions workflow、npm lock / audit、README・handoff・roadmap・test-plan、open PR、tracked review-uploadのメタデータと限定パターンスキャン。
- 実サイト監視、Product JSON取得、Cart / Checkout通信、注文確定、決済は実施していない。テストはmock / fixture / offlineのみ。

## 優先順位付き監査結果

### P0 — Public repository内のユーザー環境データ・Checkout URL露出

**Owner action required**

- `review-upload/` の35ファイル、合計52,570,311 bytes（約50.13 MiB）がPublic repositoryで追跡されている。
- Full Backup 7件、Performance JSON 8件、Performance CSV 10件、Product JSON snapshot / catalog audit 9件、README 1件。
- 12/10 Full Backup `mellojoy-full-backup-2026-12-10T03-25-36-871Z.json` にCheckout URLが2件含まれる。実値は記載しない。
- 限定パターンスキャンではWebhook URL / Bearer token / Email形式 / Cookie等は検出されなかったが、全秘密情報・Git履歴・外部cloneの完全走査ではない。
- URLがまだ有効かは未確認。公開済みURLは露出済みとして扱い、必要なら発行元で無効化する。
- 既存データの削除・追跡解除・Git履歴rewrite・Private化はユーザーの明示判断待ち。今回のコードPRでは変更しない。
- 詳細: [review-uploadデータ棚卸し](review-upload-inventory-2026-12-17.md)。

### P1 — Background特権メッセージの送信元認証

- mainでは監視確定/解除、購入キャンセル、全Storage読取、Product JSON収集予約、手動購入結果記録等のUI専用メッセージの一部がPopup senderに限定されていなかった。
- 修正ブランチでは共通sender guardを導入し、`chrome.runtime.getURL("popup.html")` と完全一致し、tab senderでない場合だけ許可する。未登録extension page、公式サイトcontent script、外部サイト、別extension、tab senderを拒否する。
- `GET_STATE` が返す全StorageにはWebhook設定・候補・ログ・セッション等が含まれ得るため、Popup専用制限は重要。
- 新規 `test-background-ui-message-authorization.mjs` とValidate workflowで回帰を検証する。

### P1 — 商品URL・画像URLの信頼境界

- mainのPopupでは、Discovery候補・候補一覧・優先枠・購入進捗・画像ライブラリの一部で、Storage / backup由来URLをそのまま `href` / `img.src` に渡す経路があった。
- 商品URLをHTTPS・日本公式host・単一 `/products/<handle>` path・userinfoなし・非標準portなしに限定し、正規URLへ変換する。
- 画像URLをHTTPS・userinfoなし・非標準portなし・日本公式hostまたはShopify CDNに限定し、Popupの全表示sinkで検証する。
- Discovery候補の新規登録・既存候補への統合時にも商品URLを正規化し、不正URLなら保存・表示を拒否する。
- Background受信時点で検知URL・画像URLを再検証し、外部URLをlastDetections / discoveredProducts / candidatesへ保存せず、Discord通知の候補説明にも渡さない。DOM collectorとBackgroundは同じthumbnail-utils validatorを使う。
- Thumbnail collectorは公式商品URL以外をfetchしない。
- `innerHTML` のruntime利用は固定されたselect option文字列のみ。ユーザー由来文字列をHTMLへ連結する経路は確認されなかった。runtimeの `eval` / `new Function` 実行も確認されなかった。

### P1 — GitHub Actions credential / workflow hardening

- すべてのworkflowで `permissions: contents: read`（CodeQLは必要な `security-events: write` を追加）を維持。
- checkout actionの `persist-credentials: false` を全workflowへ適用。
- Validate / Chromium / Package jobにtimeoutを設定。
- Actionsをfull commit SHAへpinし、Dependabotで更新追跡する。
- Playwright 1.66.0へ更新後も残っていたChromium cache key 1.57.0を1.66.0へ同期。

### P1 — main branch protection

- GitHub branch metadataでは `main protected=false`。Required status checks / required PR reviewが設定済みとは確認できない。
- 現在の接続ではbranch protectionを更新する操作が利用できないため、OwnerがGitHub SettingsでmainのPR必須化・Validate / Chromium E2E / Windows E2E / CodeQLのrequired checksを設定する必要がある。

### P2 — ドキュメント・テスト整合性

- mainのREADME / handoff / roadmap / audit reportに旧main SHAや古い状態が残っていた。最新main・0.1.18修正ブランチ・CI状態へ同期する。
- test-planのcatalog件数を114 records（103 purchasable leaf + 11 parent）へ更新し、旧113-record資料は履歴として保持する。
- packageの `test:full-catalog-checkout-113` は114 test scriptへの互換alias。現行workflowは114を実行するため、直ちに削除しない。

### P2 — データ重複・サイズ

- `mellojoy-performance-2026-12-10T03-25-28-136Z.csv` と `mellojoy-performance-2026-12-10T03-25-30-950Z.csv` はGit blob SHAが同一。
- 元データ保全のため削除しない。ユーザー確認後に整理する。
- 追跡済みreview-uploadは `.gitignore` 追加だけではuntrackされない。

### P2 — 未統合PR

| PR | 現在状態 | 監査判断 |
|---|---|---|
| #367 | Open、mergeable_state=dirty、mainから6 commits behind | 古いbranchは直接mergeしない。今回の修正ブランチへ安全な差分を移植し、最新mainで再CI |
| #357 | Open、mergeable=false、Z085 childrenのVariant ID未確定 | そのままmerge禁止。公式根拠が揃うまで購入OFF・Variant未登録を維持 |
| #257 | Draft / Open / stale base | 現行Popupとの差分・競合・CIを再監査するまで保留 |
| #259 | Draft / Open / old baseline | 現行114-record fixtureでの有効性を再検証するまで保留 |

## セキュリティ境界・購入安全性の確認

- `externally_connectable` / `chrome.runtime.onMessageExternal` はManifest / runtimeに存在しない。
- host_permissionsは日本公式ショップとDiscord webhookに限定。
- MAIN-world bridgeのwindow messageはページ側から偽装可能だが、候補検知ヒントとして扱う。購入開始前に公式Product JSON、商品identity、exact Variant ID、available=true、空Cart baseline、Cart全体read-backで再検証する。
- 旧式単品DOM購入経路はmainで撤去済み。現行は一括購入経路のみ。
- P0-D / P0-E / P0-Fはmain反映済み。
- Cart Addは一回だけ。結果不明時に再POSTしない。注文確定・決済は自動化しない。

## CI・検証状況

### 再監査開始時main（0.1.17）

- Validate / Chromium E2E / Package Extension: Run ID `49987922201` success。
- Windows Chrome for Testing: Run ID `49987922174` success。
- CodeQL: Run ID `49987922156` success。
- Validate内 `npm audit --audit-level=high` success。
- Official Product JSON auditはskip。skipは成功扱いにしない。

### 修正ブランチ（0.1.18）

- PR #370は最新main基準で作成。sender authorization、URL/image allowlist、Actions SHA pinning、docs/version同期を含む最終headでCIを再実行中。
- Windows Chrome E2EはPRでも起動するようworkflowを更新し、PR #370 headで確認する。
- CIが完了するまでは実装完了・merge済みと扱わない。

## 今回の変更境界

- `review-upload/` の35ファイル、商品カタログ、画像、Variant ID、ユーザーデータは変更しない。
- 実サイト・Product JSON・Cart / Checkout・注文・決済にはアクセスしない。
- 既存の厳格な商品identity / Variant / inventory / Cart安全ゲートを緩和しない。
- 公開データの整理・履歴rewrite・Private化はOwner判断待ち。


---

## 旧監査スナップショット

## 監査基準

- Repository: `v3n1l/Mellojoy-Quick-Purchase`
- 監査対象main: `6c59e73cc935fc36eb2c705c196fe541b496e7c4`
- Manifest / package version: `0.1.16`
- Git tree: 293 entries、GitHub APIのrecursive treeはtruncated=false。
- 対象: Manifest V3設定、runtime主要経路、popup/MAIN-world bridge、通信・ログ・backup境界、商品カタログ、CI workflow、package-lock、仕様・handoff・roadmap、open PR、tracked review-upload。
- 実サイト監視・Product JSON取得・Cart / Checkout・注文・決済の通信は実施していない。実装テストは既存CIのmock / fixture範囲のみ。

## 優先度P0 — 公開リポジトリにユーザー環境データが追跡されている

**Owner action required**

GitHub repository metadataは `visibility=public`。一方、`review-upload/README.md` は生ログ・全データバックアップをGitへcommit/pushしないよう明記し、`.gitignore` も `/review-upload/*` を除外している。しかし、既に追跡された35ファイルは現在もmainに存在する。

- tracked files: 35
- aggregate size: 52,570,311 bytes（約50.13 MiB）
- 内訳: 7件の全データバックアップ、性能JSON/CSV、Product JSON snapshots、カタログ監査出力。
- 全データバックアップには商品候補、優先枠、購入セッション、通信ログ、性能ログ、Product JSON snapshots等のユーザー環境由来データが含まれる。
- 現在mainの35 tracked filesを対象にした限定パターンスキャンでは、Discord Webhook URL、メールアドレス、Bearer token、Cookie、Checkout tokenは検出されなかった。電話番号様パターンの一致はあったが、商品・Variant等の数値を含むため個人情報とは判定していない。
- Git履歴全体、外部fork/clone、GitHubキャッシュ、過去に取得されたコピーの完全走査は未実施。現在のblobで秘密情報が見つからないことは、公開して安全であることを意味しない。

**対応方針:** 既存データをこのPRで削除・追跡解除・履歴書き換えしない。ユーザーがリポジトリをPrivateへ変更するか、追跡解除と履歴対応を別作業として承認する必要がある。秘密情報が後から判明した場合は、ファイル削除だけでなく該当資格情報の失効・再発行を優先する。

## P1 — セキュリティ検査・CI権限

### 実施した改善

- CodeQL JavaScript/TypeScript workflowを追加。main push、main向けPR、週次scheduleで静的解析を行う。
- Dependabotを追加し、npm依存とGitHub Actionsを週次確認する。
- Validate workflowに `npm audit --audit-level=high` を追加。
- Validate workflowのGITHUB_TOKEN権限を `contents: read` に限定。

### 未解決

- main branch metadataは `protected=false`。詳細なbranch protection APIは接続権限不足で読み取り不可だった。Required status checks / PR reviewをGitHub Settings側で設定する必要がある。
- Actionsは現状major tag（例: `actions/checkout@v7`）参照で、完全なcommit SHA pinningではない。Dependabotによる更新監視は入れたが、SHA pinningは別タスク。
- PR #362はmerged。CodeQL Run #15とnpm audit high thresholdを含むValidate、Chromium E2E、Package Extension、Windows Chrome E2Eがすべて成功。

## P1 — ドキュメント整合性

- 監査開始時、READMEは0.1.13 / 2026-12-14のままなのに、Manifest・packageは0.1.16だった。README / handoff / roadmapを更新し、PR #362統合後のversion 0.1.17とmain SHA・artifact情報へ同期。
- handoffのmain SHA・ZIP artifact IDが実際のmainと不一致だった。main SHA、CI run、artifact ID・サイズ・digestを最新値へ修正。
- roadmapの最終統合情報を現在main SHAへ同期し、本監査の優先順位を正本へ追加。
- ai-progress-logは追記専用を維持し、監査記録を新規追記。

## P1 — 未統合PRの状態

| PR | 状態 | 監査判断 |
|---|---|---|
| #357 Z085 catalog | Open、`mergeable_state=dirty` | そのままmerge禁止。PR #362で0.1.17をmainへ反映済みのため、mainから再構成しversion 0.1.18へ更新後に再CI |
| #257 discovery risk UI | Draft / Open、`mergeable_state=dirty` | 旧base。差分の再base・最新UIとの互換性確認が必要 |
| #259 three-run virtual test | Draft / Open、`mergeable_state=clean` | 旧main基準のテスト。現行カタログでの再実行前にmergeしない |

未検証の旧PRを「CI成功済み」だけで現在mainへ統合しない。

## P2 — 依存・権限・重複

- `playwright` / `playwright-core` は1.57.0固定。2026-12-17時点のnpm latestは1.66.0。調査した脆弱性情報では1.57.0に直接既知の該当脆弱性は確認できず、Playwrightの過去の証明書検証問題は1.55.1で修正済み。ただし9 minor versions遅れているため、Dependabot PRで1.66.0へ更新し、Windows/Chromium E2Eを含む回帰確認を行う。
- Manifestの `activeTab` permissionはmain code search上manifest以外で利用箇所が見つからず、PR #362で削除済み。manifest dependency testで再導入を防ぐ。
- Validate workflowのActionsはmajor tag参照。SHA pinningを別タスク化。
- package.jsonの `test:full-catalog-checkout-113` と `test:full-catalog-checkout-114` は同一Playwright scriptを指す互換alias。直ちに削除せず、利用箇所を確認して整理する。

## Runtime / security review

- PR #362で旧式の単品DOM購入経路（Backgroundの到達不能legacy-start分岐、Content ScriptのSTART_PURCHASE handler / startPurchase関数）を削除。現行decision utilityはlegacy-startを返さず、旧opening-product sessionはlegacy-stopで安全停止するため、一括購入経路のみを保持する。
- PR #362で利用箇所のないactiveTab permissionをManifestから削除し、manifest dependency testで再導入を防止。Extension versionは0.1.17へ更新。

- runtime内に `eval` / `new Function` の実行は見つからず、`new Function` はtest harness内のみ。
- `innerHTML` のruntime利用はPopupの固定option文字列・固定texture choiceから構築され、現時点でユーザー入力を直接HTMLへ連結していない。今回確認範囲でDOM XSSは確認されなかった。
- MAIN-world page bridgeのwindow messageはページ側から偽装可能。ただし受信値は候補検知ヒントとして正規化され、購入判断は検知後の公式Product JSON、厳密な商品identity / Variant ID / available=true、Cart baseline / full read-backで再検証する。bridge payload単独でCart Addを認可しない。
- Discord Webhook URLはHTTPSの `discord.com/api/webhooks/<id>/<token>` 形式に限定し、通信はcredentials omit / redirect error / no-referrer。backup exportはWebhook URLを除外する。
- `chrome.runtime.onMessageExternal` / `externally_connectable` は見つからず、manifest host permissionsは日本公式ストアとDiscord webhookに限定。
- 商品identity・Variant ID・在庫・Cart照合の安全ゲートを緩和する修正は行っていない。注文確定・決済は自動化しない。

## CI / artifact evidence（監査開始時点と最終統合後）

- Audit baseline main SHA: `6c59e73cc935fc36eb2c705c196fe541b496e7c4`。
- Final main SHA after PR #362: `937347c94d9acf3c1056c863f910d8edfc9dc66a`。
- Validate / Chromium E2E / Package Extension: Run #4056 / `49985940411` success。
- Windows Chrome for Testing: Run #74 / `49985940346` success。
- CodeQL: Run #15 / `49985940353` success。
- `npm audit --audit-level=high`: success in Validate。
- Official Product JSON audit: skipped（成功ではない）。
- Artifact: `Mellojoy-Quick-Purchase-0.1.17`, ID `17084828403`, 193,257 bytes, SHA256 `d2b7c144f106de60b0eb1317d9570d5a11b8cab78773a1cdf6ba73e793d74437`。
- 以上はCI/mock/virtual inventoryの証拠。実サイトでのprefetch再利用率、404回復率、検知→Checkout到達p50/p95、1,000ms達成は未検証。

## 最終統合結果

- PR #362は2026-12-17にSquash Merge済み（commit `937347c94d9acf3c1056c863f910d8edfc9dc66a`）。旧単品DOM購入経路と未使用activeTab permissionを削除し、CodeQL / Dependabot / npm auditを追加。

## 今回の変更境界

- review-uploadの既存35ファイル、商品カタログ、画像、Variant ID、ユーザーデータは変更しない。
- 旧式の到達不能な単品DOM購入経路のみ削除。現行のbatch preflight / Cart / Checkout経路と監視時間窓は変更しない。unused activeTab permissionを削除し、Manifest / package versionを0.1.17へ更新。
- CodeQL / Dependabot / npm auditの自動化、Validate token権限最小化、旧単品DOM購入経路の撤去、activeTab権限削減、README / handoff / roadmap整合性更新を実施。PR #362とmain CIで検証済み。


## 2026-12-17 16:00 JST — post-merge repository audit closeout

### Verified current state
- Current main: `7f1dd7194e02bcfdd99cd703b503f56a2aa7e7b4`; extension / package version: `0.1.18`.
- PR #370 is merged. Push validation runs for this exact SHA: Validate #49995475036 success, CodeQL #49995164104 success, Windows Chrome for Testing #49995164115 success, and Validate/package workflow #49995475036 success. The Official Product JSON audit is conditional and was not run; do not describe it as passed.
- Main branch metadata explicitly reports `protected=false`, `protection.enabled=false`, and required checks enforcement off. The connected GitHub integration cannot read or update the admin-only branch-protection endpoint (403). Owner must configure PR-required protection and required checks in repository Settings.
- Recursive main tree contains 299 entries. The repository is Public.

### Priority order and disposition
1. **P0 — Public user-data exposure:** 35 tracked `review-upload/` files (52,570,311 bytes). The 2026-12-10 full backup contains two Checkout URL values. Their validity was not tested. Treat them as exposed; do not reproduce them. No file deletion, repository visibility change, or Git-history rewrite was performed because those actions can remove user backups, change public access, and invalidate existing clones. Owner decision is required. If those URLs represent live checkout sessions, invalidate them through the originating service.
2. **P1 — Branch protection:** not configured (`protected=false`). This cannot be changed through the current connection. Owner action: require pull requests, at least one approval if practical, and required Validate, Chromium E2E, Windows Chrome E2E, and CodeQL checks; require branches to be up to date where feasible.
3. **P1 — Stale PR #357:** Z085 data is explicitly unverified and purchase-disabled; the branch is stale/dirty and its version bump to 0.1.17 conflicts with current 0.1.18. Do not merge as-is. Preserve its unverified mapping; rebuild from current main only after official evidence is supplied. Keep all Z085 entries OFF and Variant IDs unset until verified.
4. **P2 — PR #257:** stale Draft UI work changes files not present in current main (including `extension/discovery-utils.js`). Historical synthetic benchmark is not proof of runtime benefit. Do not merge without porting only needed changes onto current main and rerunning current UI / callback / Chromium / Windows tests. No merge performed.
5. **P2 — PR #259:** old three-run virtual simulation and report are tied to the 2026-12-09–11 dataset; its added test script is not in current main and overlaps newer 114-record virtual Checkout verification. Keep as historical evidence, not a current acceptance gate. Do not merge as-is.
6. **P2 — duplicate export:** two 2026-12-10 performance CSVs have identical Git blob SHA. Preserve both until the owner confirms which backup/export may be removed; document as duplicate, not a runtime defect.

### Security / integrity conclusions
- PR #370 hardening is present on main: privileged Background messages require the exact Popup sender; product URLs and image URLs are normalized/allowlisted before persistence and rendering; Actions use pinned SHAs, disabled checkout credential persistence, least-privilege permissions, and timeouts.
- Current CI passes on main. This is static/mock/offline evidence only; no real-store request, Product JSON request, Cart/Checkout request, order, or payment was performed.
- Existing strict product identity, exact Variant ID, fresh inventory, empty-cart baseline, single Cart Add attempt, uncertainty lock, and full cart read-back gates remain required.
- No claim is made that the 1,000ms detection-to-Checkout goal is achieved. Real-store prefetch reuse, 404 recovery, and p50/p95 remain unmeasured.

### Next executable work
- Continue code-only review of the stale PR #257 diff and current popup discovery flow; port only demonstrably useful, non-regressive changes into a fresh PR if justified.
- Reassess #259 against the current 114-record test suite; close or archive as superseded only after confirming no unique regression coverage is lost.
- Rebuild #357 from current main only after Z085 source/Variant mapping is verifiable; do not infer the child Variant from the unresolved shared URL parameter.
- Keep the P0 data cleanup and branch protection as explicit owner actions; do not silently delete backups or alter repository visibility.
