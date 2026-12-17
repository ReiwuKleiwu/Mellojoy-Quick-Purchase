# リポジトリ全体監査 — 2026-12-17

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
