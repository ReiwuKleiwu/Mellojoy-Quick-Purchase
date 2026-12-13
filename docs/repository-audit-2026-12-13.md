# リポジトリ総合監査（2026-12-13）

## 対象・基準

- Repository: `v3n1l/Mellojoy-Quick-Purchase`
- 監査基準main: `926a9d8b79b8f0b59ed0898d98b0033ee91089b2`
- 監査基準時の拡張機能 / package version: `0.1.10`。監査修正後の配布versionは `0.1.11`。
- 監査対象: 監査開始時mainのGit tree 255ファイル（Markdown 66件）。PR #318で監査レポートとdocs indexの2 Markdownを追加し、現行mainは257ファイル（Markdown 68件）。README、Manifest / package / lockfile、5 workflow、主要なBackground / Content Script / Popup経路、商品カタログ、仕様・テスト計画、監査記録、handoff / progress log、open PR 7件を照合。
- 方法: Git tree全件のパス・サイズ・種別を棚卸しし、実行経路と契約に関係するソース・テスト・文書を直接比較。open PRはmainとの差分・変更ファイル・重複有無を比較。
- 制約: この監査はGitHub上のmainソース・CI定義・記録の静的監査。ユーザーPC上の通常版Chrome、次回の実販売、実Webhook、実注文結果は実行していない。255ファイルすべての各行を人手で逐語レビューしたという意味ではない。変更対象のテストとCIで回帰を検証する。

## 1. リポジトリ構成

監査開始時Git treeは255ファイル。内訳は次のとおり（PR #318でMarkdown 2件を追加した現行mainは257ファイル・Markdown 68件）:

| 種別 | 件数 |
|---|---:|
| Markdown | 66 |
| JavaScript | 58 |
| MJS scripts/tests | 94 |
| JSON | 20 |
| CSV | 8 |
| GitHub Actions YAML | 5 |
| SVG / CSS / gitignore | 各1 |

主な領域:

- `extension/`: Manifest V3拡張機能、Background、Content Script、Popup、状態・通信・照合utility、canonical catalog。
- `products/`: 商品データ補助。
- `scripts/`: Validate、単体・統合・ブラウザーE2E、監査・ベンチマーク。
- `.github/workflows/`: Validate、Windows / self-hosted Chromium、診断artifact検証。
- `docs/`: canonical仕様、ロードマップ、商品台帳、実行ログ、監査・引き継ぎ資料。
- `review-upload/`: 実利用ログ・バックアップ等。監査では既存ファイルを変更しない。

大きいファイル（サイズが大きいことだけで分割対象とはしない）:

- `scripts/validate.mjs`: 約123 KB。Manifest・script order・cross-module contractの静的統合検査。
- `docs/ai-progress-log.md`: 約138 KB。追記専用の履歴。
- `docs/improvement-roadmap.md`: 約112 KB。優先順位の正本。
- `extension/background.js`: 約111 KB。副作用・Storage・Runtime・購入セッションのオーケストレーションを含む。
- `extension/content.js`: 約68 KB。DOM検知とContent Script側の処理制御。
- `docs/ai-handoff.md`: 約63 KB。現在状態の共有記録。

大きなファイルは保守性上の監視対象。ただし状態所有権や副作用境界を崩す機械的分割は避け、独立テスト可能な責務が確認できた場合に小さく分割する。過去ログ・商品台帳・追跡バックアップをサイズ削減目的で削除しない。

## 2. 発見事項と対応

### AUD-2026-12-13-01 — Performance CSVの重複ヘッダー

**重大度: 高 / 修正対象**

`extension/popup-export-utils.js` の `PERFORMANCE_COLUMNS` に6つの重複列があった:

- `productJsonRequestCount`
- `productJsonRetryCount`
- `productJsonTotalMs`
- `variantCount`
- `batchCount`
- `detectionObservedAt`

修正では重複定義を削除し、queue / Checkoutの既存計測値もCSV列へ追加する。テストはCSVヘッダーの一意性を直接assertする。既存の列名・値・nullと0の区別を維持する。

さらに、Background / Checkout observerが保存している次の値がPerformance CSV列に不足していた:

- stage、queueMeasurementStatus、queueTimingClock
- queueEnteredAt / queueReleasedAt、checkoutReadyAt
- queueWaitMonotonicMs、checkoutReadyAfterQueueMonotonicMs
- queueIndicator、queueEstimateText、accessChallengeIndicator
- checkoutPageRoute、Navigation traceのtype / hostClass / routeClass

これらをCSVに追加し、Navigation trace行にも同一購入セッションのpurchaseSessionStartedAtを付与する。生URL、Checkout pathname、session ID、ページ本文、ページタイトルは追加しない。queueの推定表示は短い時間表現だけを出力し、キュー時間は `queueMeasurementStatus=complete` の場合に限り実測値として扱う。

### AUD-2026-12-13-02 — 12:10以降のCheckout追跡とDOM検知gateの分離

**重大度: 高 / 競合リスクを確認。誤った結合は採用しない**

旧PR #258は `checkout-arrived` / `queue-waiting` / `queue-passed` / `checkout-ready` を `monitor-control-utils.js` の `PURCHASE_IN_PROGRESS` に追加する案を含んでいた。しかし `isMonitoringActive` はContent ScriptのMutationObserverとDOM scan executorからも呼ばれ、これらの状態を追加すると12:10以降もDOM商品検知・dispatchを有効にしてしまう。これは「12:10で新規商品検知・定期pollを止める」という運用境界と競合するため、monitor-controlへの追加は行わない。

現行構成ではCheckout専用 `checkout-progress.js` がManifestで独立した `document_start` Content Scriptとして読み込まれ、Checkoutページ内のqueue / readyを独立監視する。BackgroundのCheckout progress handlerとwebNavigation traceも購入セッション状態に基づいて処理する。商品DOM検知の `isMonitoringActive` / `isWithinMonitoringWindow` gateは延長しない。

回帰テストは、Checkout後状態が12:10以降のDOM監視gateを延長しないこと、およびManifestでCheckout observerが独立したdocument_start script groupとして残ることを確認する。

### AUD-2026-12-13-03 — 固定「100件」UI表記

**重大度: 中 / 修正対象**

`extension/popup.html` のProduct JSON監査ボタンが「購入候補100件を照合」と固定表示していた。canonical catalogは113レコード（leaf 102・parent series 11）のため、固定値は現行カタログと一致しない。ボタン文言を「購入候補を照合」に変更し、manifest/dependency testで再発を防ぐ。`docs/specification.md` のボタン名も同期する。

### AUD-2026-12-13-04 — READMEの実装状況と実機未確認境界

**重大度: 中 / 修正対象**

READMEのチェックリストには、実利用ログで確認済みのA032 Cart / Checkout到達やZ050-1の在庫false停止が反映されず、実機テストが一括して未完了のように読める項目が残っていた。逆にCI/mock成功を実販売の性能保証と誤認しないよう、次の区分へ整理:

- 実利用で確認済み: A032のProduct JSON Variant照合・Cart HTTP 200・cart read-back・Checkout page arrival、Z050-1のfail-closed停止。
- offline仮想テスト: 102 leafを全在庫ありfixtureで検証し、100 Checkout-ready / 2 strict identity stop、注文・決済要求0。
- v0.1.10 CI: 同一セッションKPI計測のValidate / Windows Chromium E2E。
- 実PCで未確認: 通常版Chrome load、商品数1/2/3の複数回同条件ログ、実Webhook到達、全catalog Product JSON収集完了。

READMEの監視開始説明に、毎日の「Bot作動を確定」操作が必要であることを明記。READMEから最新監査・KPI・ドキュメント案内へリンクする。

### AUD-2026-12-13-05 — 古い監査状態・文書導線

**重大度: 中 / 修正対象**

- READMEは2026-12-09の監査だけを案内していた。最新の2026-12-13監査レポートへ更新し、過去監査は履歴として残す。
- `docs/improvement-roadmap.md` のGitHub統合行に、PR #191〜#255 / Run #2189 / 「オープンPRなし」といった古い状態が残っていた。現在のmain SHA・PR #316/#317・open PRの実状態と一致するよう更新する。
- handoffの冒頭に最新main / version / PR / 未確認項目を追加し、旧記録は履歴として保持する。progress logにはmain反映済みPR #310 / #312 / #316 / #317のmerge SHAと検証境界を追記する。
- test-planを12/13時点の実利用A032 / Z050-1、102 leaf仮想Checkout、v0.1.10 KPI、実PC未確認項目へ同期する。
- `docs/README.md` を追加し、canonical仕様・ロードマップ・商品台帳・KPI・監査・共同作業記録の役割を案内する。
- progress logは追記専用とし、古い時点の記録を削除・書換えしない。

### AUD-2026-12-13-06 — 未マージPRの重複・競合

監査開始時点のopen PRは7件。重複整理後、残すopen PRは#257 / #259 / #260の3件:

| PR | 監査判断 | 対応 |
|---|---|---|
| #314 | PR #316の同一セッションCheckout KPI実装と重複。#314はpurchaseSession.startedAt起点、#316は最初の商品検知時刻起点で、#316の方が要求されたKPI境界に一致 | **Closed**（PR #316 / #318で置換） |
| #281 | Artifact download検証のRun ID・SHA-256・内容確認がmainのhandoff / progress / roadmapにすでに記録済み | **Closed**（mainの証拠記録と重複） |
| #274 | Service Worker browser restart test・package script・Validate workflowがmainに存在 | **Closed**（PR #309で取り込み済み） |
| #258 | Queue / Checkout診断のCSV列がmainに不足。monitor-controlへCheckout後状態を加える案はDOM検知gateを延長する競合あり | **Closed**。queue / navigation CSV列・Navigation trace相関キーはPR #318へ移植。monitor-control変更案は不採用 |
| #259 | 12/9〜12/11の3-run Product JSON / performance統合と一括Checkout fixture。26 Handles / 40 Variant IDsの古いbaselineを使い、最新mainとの再基準化が必要 | **Open維持**。uniqueなmulti-run integration testとして最新27 Handles / 67 versions / 43 IDsと113-record catalogへrebase・再検証 |
| #260 | main 113 recordsに対しbranch 114 records。Z072-13追加、36 codeに商品情報 / 画像差分、A032 / A042 / Z078-1のmanual image変更、A041のofficialTitle / productUrl / variantId削除を含む | **Open維持**。証拠snapshot・A041保留条件・manual image保全をコード単位で独立レビュー。単純マージ禁止 |
| #257 | 発見候補UIの表示優先順位・index化の独自差分 | **Open維持**。最新mainとの差分・CI・UI回帰を独立レビュー |

重複PR #314 / #281 / #274 / #258はPR #318 main反映後に理由を添えてクローズ済み。#259はuniqueなmulti-run integration testとして残し、最新baselineへ更新して評価する。#260のcatalog / image変更は今回の監査PRへ混ぜない。#257のUI改善も別PRとして評価し、購入ロジック・Storage境界へ影響させない。

## 3. 仕様・安全境界の整合

次の境界は変更しない:

- 公式日本ストアのみを購入・在庫・商品識別の確定情報源とする。
- Variant ID・商品コード・公式商品名・Handleに矛盾や曖昧さがあれば停止する。類似度だけで別Variantへ進めない。
- 選択Variant自身の `available === true` と規定鮮度を必須にする。
- カート追加後は公式カート全体をVariant ID・商品名・数量でread-back照合する。
- 一括Cart POSTが不明な場合に再送しない。
- Bot対策、CAPTCHA、正規の待機列、購入制限、アクセス制限を回避しない。
- 11:55〜12:10の監視・収集窓を維持する。終了後は新しい商品pollを開始せず、進行中の購入セッション追跡のみを継続する。
- 自動処理の終点はCheckout画面到達。注文確定・決済はユーザーが公式画面で行う。
- 既存catalog、manual image、local backup、review-upload、Product JSON snapshots、Performance logsを監査目的で削除・再生成しない。

## 4. 公開・保全上の注意

- Repositoryはpublic。rootにLICENSE / CONTRIBUTING / SECURITY policyが見当たらず、再利用条件・脆弱性連絡先・外部貢献手順は明示不足。ライセンスを推測して追加せず、ユーザーが公開・再利用条件を決めるまで保留する。
- `review-upload/` は追跡済みの実利用記録・バックアップを含む。過去の監査記録にはCheckout routeを含む旧バックアップが存在したとの記録がある。今回のPRでは追跡ファイル、Git履歴、秘密情報候補を削除・書換えしない。独立PCバックアップ・SHA-256・復元確認・ユーザー判断を必要とする既存AUD-002の保全ゲートを維持する。
- Discord Webhook URLはローカル保存し、Git / exportへ含めない既存設計を維持する。
- GitHub Actions artifactは保持期限があるため、長期的な唯一のバックアップとして扱わない。

## 5. 修正後の受け入れテスト

このPRで実行する対象:

- `npm run test:popup-export`: CSV列一意性、queue/Checkout診断項目、nullと0、既存項目の位置・値。
- `npm run test:monitor-control`: 11:55 / 12:10境界、Checkout後状態がDOM検知gateを延長しないこと。
- `npm run test:manifest`: Popupラベル、Checkout observerと商品検知Content Scriptの独立性、Manifest依存関係。
- `npm run validate`: Manifest、catalog、静的契約全体。
- `npm run test:e2e`: mock-only Chromium E2E。実サイトcart / Checkout / order / payment requestなし。
- `docs/test-plan.md`: A032 / Z050-1実利用の限定証拠、102 leaf仮想Checkout、v0.1.10 KPI、12:10 DOM検知gate / Checkout observer分離を同期。
- CI Package Extension: Manifest version 0.1.10とZIP生成を確認。

実PC通常版Chrome・次回実販売・Discord実WebhookはこのPRのCIでは検証できない。実機操作が必要な段階で止める。

## 6. 結論

mainの安全境界と購入フローは維持しつつ、性能CSVの一意性とqueue診断の完全性、12:10以降の購入セッション追跡、固定件数UI、README / handoff / roadmapの状態同期を優先して修正する。カタログの大規模変更、Storage schema変更、購入照合緩和、注文確定・決済自動化は今回の対象外。


### 2026-12-13 follow-up — PR #318 main反映と重複PR整理

- PR #318 Squash Merge: `79d5767f78cae0241bf4b0cd9d644cbb52223534`。PR CI Validate / Chromium E2E success。変更したpopup export / monitor control / manifest testsもValidateでsuccess。
- mainへPerformance CSVの重複ヘッダー解消、queue / Checkout / navigation診断列、Navigation traceのpurchaseSessionStartedAt、Checkout専用observerとDOM検知gateの独立性、固定100件表記の修正、README / test plan / docs index / KPI docs / roadmap / handoff / audit / progress同期を反映。
- PR #314 / #281 / #274 / #258を理由付きでクローズ。PR #257 / #259 / #260は独自差分のためopen維持。PR #320はこの監査結果の最終文書同期のみを行うdocs-only PR。
- #260はA041 identity fieldsの削除とmanual image更新を含むため、商品単位の証拠レビュー前にmergeしない。#259はmulti-run integration fixtureを最新baselineへrebaseする。#257はUI-onlyとして独立回帰を確認する。
- main post-merge Run #49099274694: Validate / Chromium E2E / Package Extension success。Windows Chrome for Testing Run #49099274745もsuccess。


### 2026-12-13 final documentation sync — PR #320

- PR #320をSquash Merge。main commit `8d16bdccedb80dfa7a7c74ff7d59f16796c4aacd`。
- PR #320はdocs-only。Validate / Chromium E2E success。残存open PRは#257 / #259 / #260。
- main post-merge Run #49099715177: Validate / Chromium E2E / Package Extension success。Windows Chrome for Testing Run #49099715162もsuccess。


### 2026-12-13 release metadata follow-up — v0.1.11

- PR #318 updated user-visible diagnostics and CSV output after v0.1.10 had already been packaged. The release version is therefore bumped to 0.1.11 in Manifest / package / lockfile and all version-dependent test fixtures.
- Purchase matching, monitor interval, cart / Checkout execution, catalog data, manual images, backups, and order/payment automation are unchanged. PR #321 must pass Validate / Chromium E2E / Package Extension before v0.1.11 is treated as released.


### 2026-12-13 final release validation — PR #321 / v0.1.11

- PR #321 Squash Merge: `9334659971eefd591760198c84fd7647fa201894`。Manifest / package / lockfileを0.1.11へ統一し、version依存fixtureを更新。
- PR CI: Validate / Chromium E2E success。Push Package Extension success。
- Main Run #49100287208: Validate 85 steps / Chromium E2E 18 steps / Package Extension 6 stepsすべてsuccess。
- Windows Chrome for Testing Run #49100287220: 10 steps success。
- Artifact `Mellojoy-Quick-Purchase-0.1.11` ID `16670770504`（167,884 bytes、期限2027-01-12）。
- 変更はversion metadata・test fixture・documentation。購入ロジック・catalog / images / backups・照合厳格度・監視窓・Cart / Checkout behaviorは変更しない。


## Follow-up: P1-5 selective recovery completed (2026-12-13)

- PR #323 was created from latest main after selective review of PR #260, then Squash Merged as `252fdc84648a460b930ce5b8d74f657b1fd0487b`.
- PR #260 was commented and closed as superseded; its stale catalog state was not merged. Current open functional PRs are #257 and #259.
- The canonical catalog is now 114 records / 103 leaf records. Z072-13 and 18 saved official identity records were selectively recovered; 33 official image URLs were reconciled. A041 and Z050/Z050-1 latest-main metadata were preserved; A032/A042/D002/Z078-1 manual image assignments remain protected. All entries remain purchase-OFF.
- PR Run #3079 Validate / Chromium E2E success; push Run #3075 and post-merge main Run #3080 Validate / Chromium E2E / Package Extension success; GitHub-hosted Windows Chrome for Testing Run #22 success.
