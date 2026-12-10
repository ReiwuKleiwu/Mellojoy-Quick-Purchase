# AI shared handoff

最終更新: 2026-12-10  
対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`

このファイルは現在状態の引き継ぎ情報の正本。正式な優先順位は最新mainの `docs/improvement-roadmap.md`、役割分担は `docs/ai-collaboration-protocol.md`、作業履歴は追記専用の `docs/ai-progress-log.md` を参照する。作業開始時はGitHubのmain・PR・CIを再取得する。

## 最新main・CI

- 最新main: `77066513a7892b7bc06d7d77307cb61c2ff613d3`（PR #187 Squash Merge後）
- main Run #1285 / run ID `48545695412`: Validate success（64/64）、Chromium E2E success（11/11）、Package Extension success（6/6）。
- Artifact `Mellojoy-Quick-Purchase-0.1.7`（139,213 bytes、artifact ID `16406011631`）生成。
- PR #181・#183・#184・#185・#186・#187はSquash Merge済み。
- P0-1のコード安全対策／実購入経路mock test、P0-2のCheckout null/0分離、P0-3のCheckout診断URL redactionはmain反映済み。

## P0の現在状態

### P0-1 A041 Variant ID不一致時の停止

- コードと回帰テストはmain反映済み（PR #183/#184）。
- 学習済み／登録済みVariant ID不一致なら `variant-id-mismatch` で停止し、SKU・option・単一Variantへの再照合をしない。
- mocked `startBatchPurchase` 統合テストで、不一致時に `cart/add.js` POST 0件を確認済み。
- A041の公式商品ページは売り切れ。Product JSONの全Variant IDを取得・照合できていないため、ページURLのvariant queryだけで登録IDを確定しない。
- A041は `status: 未確認` / `enabledForPurchase: false` のまま。商品台帳・Variant ID・URL・画像は変更しない。再販時までユーザー作業は不要。

### P0-2 Checkout計測のnull / 0分離

- PR #186 Merged。未計測／取得不能はnull、実測0msは0として、Background・Navigation Timing・Popup・JSON・CSVで区別。
- main Run #1278: Validate 63/63 success、Chromium E2E 11/11 success、Package Extension 6/6 success。Artifact `0.1.6` 確認済み。

### P0-3 Checkout URL・セッション識別情報のログ保管

- PR #187 Merged、merge commit `77066513a7892b7bc06d7d77307cb61c2ff613d3`。
- 新規Checkout診断はhost/route classのみ保存。content scriptからbackgroundへのfull `location.href` 送信を削除。
- Extension update/startup時に既存ローカル `checkoutProgressDiagnostics` をredact。状態・時刻・理由・tab ID等を保持。
- Full Backup export・validation・mergeでも旧診断記録のURL/session fieldsをredact。
- main Run #1285: Validate 64/64 success、Chromium E2E 11/11 success、Package Extension 6/6 success。Artifact `0.1.7` 確認済み。
- **重要な既存データの発見:** リポジトリはpublic。追跡済み `review-upload/mellojoy-full-backup-2026-12-10T03-25-36-871Z.json` にCheckoutの `senderRoute` pathが2件含まれる。sessionId/tokenフィールドは見つかっていない。2026-12-09 Full Backup、Performance JSON/CSV、Product JSON snapshotsではCheckout pathは見つかっていない。
- 既存バックアップは保全のため変更・削除していない。**ユーザー作業待ち:** 対象ファイルを独立したPCバックアップへコピーし、SHA-256で一致を確認する。その後、現行mainからのファイル削除とGit履歴からの除去要否を判断する。force push／履歴書換えは明示承認なしに行わない。

### P0-4 PR #174購入preflight分離

- PR #174はOpen / non-Draft / 未マージ。head/baseが古い。
- 最新mainとの差分・依存関係・読み取り専用性・session所有権・POST回数・キャンセル・generation guardを再検証する。検証前にマージしない。

## その他のOpen PR（作業開始時に再確認）

- #179 roadmap ledger update: Open / non-Draft、base古い。
- #180 AUD-005 A5-1調査: Draft / Open、base古い。
- #182 batch manual cancellation regression: Draft / Open、base古い。
- #178 purchase/checkout diagnostics hardening: Draft / Open、base古い・過去CI失敗あり。
- #156 Variant mismatch E2E: Open / non-Draft、base古い・過去Chromium E2E失敗あり。P0-1完了根拠として扱わない。

## 次の作業順

1. **ユーザー作業:** 既存公開Full Backupの独立PC保全とSHA-256確認。対象ファイルの現行mainからの削除、およびGit履歴からの除去要否を決める。
2. P0-4 PR #174を最新main基準で再検証。
3. AUD-002のPC別バックアップ・SHA-256・復元確認。
4. AUD-005残作業、HTML重複取得、キャッシュ計測、Product JSON画像欠落をロードマップ順に進める。
5. P2のObserver・監視通信・CPU最適化は変更前ベースラインを取得してから行う。

## ガードレール

- 商品台帳・Variant ID・画像・既存追跡データ・ローカルデータを保護する。明示的な作業範囲外の削除・上書き・再生成は禁止。
- Variant ID不一致・曖昧さ・在庫不明なら停止。類似度だけで商品を選ばない。
- 自動化はCheckout画面への遷移まで。注文確定・本人認証・決済は自動化しない。
- 購入テストはmock/fixtureのみ。実ショップのcart/add.js、Checkout、注文、決済への通信は禁止。
- force push・履歴書換えは禁止。PRは独立監査後にSquash Mergeし、ユーザーが明示的に許可した場合のみ行う。
- CIのsuccess / failure / skipped / not runを区別し、skipを成功扱いしない。
