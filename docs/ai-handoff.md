# AI shared handoff

最終更新: 2026-12-10  
対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`

このファイルは現在状態の引き継ぎ情報の正本。正式な優先順位は最新mainの `docs/improvement-roadmap.md`、役割分担は `docs/ai-collaboration-protocol.md`、作業履歴は追記専用の `docs/ai-progress-log.md` を参照する。作業開始時はGitHubのmain・PR・CIを再取得する。

## 最新main・CI

- 最新main（PR #186 Squash Merge後）: `32501317b3121648334d94f61c53b6ee05e4ad3d`
- main Run #1278 / run ID `48543233473`: Validate success（63/63）、Chromium E2E success（11/11）、Package Extension success（6/6）。
- Artifact `Mellojoy-Quick-Purchase-0.1.6`（138,441 bytes、artifact ID `16403726941`）生成。
- PR #181・#183・#184・#185・#186はSquash Merge済み。P0-1コード／実購入経路モックテスト、P0-2 Checkout null/0分離はmain反映済み。

## P0の現在状態

### P0-1 A041 Variant ID不一致時の停止

- コードと回帰テストはmain反映済み（PR #183/#184）。
- 学習済み／登録済みVariant ID不一致なら `variant-id-mismatch` で停止し、SKU・option・単一Variantへの再照合をしない。
- mocked `startBatchPurchase` 統合テストで、不一致時に `cart/add.js` POST 0件を確認済み。
- A041の公式商品ページは売り切れ。Product JSONの全Variant IDを取得・照合できていないため、ページURLのvariant queryだけで登録IDを確定しない。
- A041は `status: 未確認` / `enabledForPurchase: false` のまま。商品台帳・Variant ID・URL・画像は変更しない。再販時までユーザー作業は不要。

### P0-2 Checkout計測のnull / 0分離

- PR #186 Merged、merge commit `32501317b3121648334d94f61c53b6ee05e4ad3d`。
- 未計測／取得不能はnull、実測0msは0として、Background・Navigation Timing・Popup・JSON・CSVで区別。
- main Run #1278: Validate 63/63 success、Chromium E2E 11/11 success、Package Extension 6/6 success。Artifact `0.1.6` を確認。

### P0-3 Checkout URL・セッション識別情報のログ保管

- PR #187: Draft / Open / 未マージ。作業ブランチ `fix/p0-3-checkout-log-privacy`。
- 修正: `checkoutProgressDiagnostics.senderRoute` に生pathnameを保存せずhost/route classだけを保存。Extension update/startup時に既存診断配列をredactし、状態・時刻・理由・tab ID等は保持。
- Checkout progress messageからfull `location.href` を削除。Full Backup export・validation・mergeも旧診断記録をredact。
- PR head `c0f0a9c03d3dde6f60592f7aacc7b317e2d4732f` のRun #1281（run ID `48544781416`）はValidate success（64/64）、Chromium E2E success（11/11）、Package Extension skipped。共有記録更新後の最新headで再実行が必要。
- Run #1279はbackup utilityのundefined配列処理、Run #1280は古いCheckout progressテスト期待値で失敗。いずれも修正済み、Run #1281で成功。
- **重要な既存データの発見:** リポジトリはpublic。追跡済み `review-upload/mellojoy-full-backup-2026-12-10T03-25-36-871Z.json` にCheckoutの `senderRoute` pathが2件含まれる。sessionId/tokenフィールドは見つかっていない。2026-12-09 Full Backup、Performance JSON/CSV、Product JSON snapshotsではCheckout pathは見つかっていない。
- 既存バックアップはユーザーデータ保全のため変更・削除していない。**ユーザー作業待ち:** 独立したPCバックアップとSHA-256を確認し、現行mainからのファイル削除とGit履歴からの除去要否を判断する。force push／履歴書換えは明示承認なしに行わない。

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

1. PR #187の最新head CI・差分監査を完了し、問題なければSquash Merge。mainの3ジョブと0.1.7 ZIPを確認。
2. ユーザーが公開済みFull Backupの独立PC保全・SHA-256を確認し、現行mainからの削除とGit履歴対応の範囲を判断する。
3. P0-4 PR #174を最新main基準で再検証。
4. AUD-002のPC別バックアップ・SHA-256・復元確認。
5. AUD-005残作業、HTML重複取得、キャッシュ計測、Product JSON画像欠落をロードマップ順に進める。
6. P2のObserver・監視通信・CPU最適化は変更前ベースラインを取得してから行う。

## ガードレール

- 商品台帳・Variant ID・画像・既存追跡データ・ローカルデータを保護する。明示的な作業範囲外の削除・上書き・再生成は禁止。
- Variant ID不一致・曖昧さ・在庫不明なら停止。類似度だけで商品を選ばない。
- 自動化はCheckout画面への遷移まで。注文確定・本人認証・決済は自動化しない。
- 購入テストはmock/fixtureのみ。実ショップのcart/add.js、Checkout、注文、決済への通信は禁止。
- force push・履歴書換えは禁止。PRは独立監査後にSquash Mergeし、ユーザーが明示的に許可した場合のみ行う。
- CIのsuccess / failure / skipped / not runを区別し、skipを成功扱いしない。
