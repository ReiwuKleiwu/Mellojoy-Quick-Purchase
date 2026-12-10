# AI shared handoff

最終更新: 2026-12-10  
対象リポジトリ: `v3n1l/Mellojoy-Quick-Purchase`

このファイルは現在状態の引き継ぎ情報の正本。正式な優先順位は最新mainの `docs/improvement-roadmap.md`、役割分担は `docs/ai-collaboration-protocol.md`、作業履歴は追記専用の `docs/ai-progress-log.md` を参照する。作業開始時はGitHubのmain・PR・CIを再取得する。

## 最新main・CI

- 最新main（PR #185 Squash Merge後）: `c8ce1b0d11e20d1a349baaf4078ff7b504f8fa2f`
- main Run #1269 / run ID `48540273221`: Validate success（63? main時点のworkflow 62 steps）、Chromium E2E success（11 steps）、Package Extension success（6 steps）。
- Artifact `Mellojoy-Quick-Purchase-0.1.5` を生成。PR #186で拡張バージョンを0.1.6へ上げる予定。
- PR #181・#183・#184・#185はSquash Merge済み。PR #183/#184でP0-1のコード安全対策と実購入経路モックテストがmainへ反映された。
- 共有handoffの過去記録はmain SHAが古いまま残っていたため、本PRで現在状態へ同期している。

## P0の現在状態

### P0-1 A041 Variant ID不一致時の停止

- **コードと回帰テストはmain反映済み**（PR #183/#184）。
- 学習済み／登録済みVariant IDが公式Product JSONと不一致なら `variant-id-mismatch` で停止し、SKU・option・単一Variantへの再照合をしない。
- mocked `startBatchPurchase` 統合テストで、A041の不一致ケースが停止し `cart/add.js` POST 0件であることを確認済み。
- A041の公式商品ページは現在売り切れ。公式Product JSONのVariant配列全件を取得・照合できていないため、ページURLのvariant queryだけで登録IDを確定しない。
- **A041は `status: 未確認` / `enabledForPurchase: false` のまま。** カタログ・Variant ID・商品URL・画像は変更しない。再販時に公式JSONを取得できた場合のみ照合する。現時点でユーザーの作業は不要。

### P0-2 Checkout計測のnull / 0分離

- PR #186: [Checkout timing null/zero](https://github.com/v3n1l/Mellojoy-Quick-Purchase/pull/186)、Draft / Open / 未マージ。
- 実装内容: 共通 `checkout-timing-utils.js`、区間計測・Navigation Timingのnull/0保持、Popup表示、JSON/CSV出力、focused tests。
- extension / package / lockfileは `0.1.6` に同期。
- PR head `376dafc1923df639092f56ce9df618f5fa3ddcd1` より前のRun #1273（run ID `48542242129`）はValidate success（63/63）、Chromium E2E success（11/11）、Package Extension skipped。共有ドキュメント更新でheadが変わったため、**最新headに対するCI再確認が必要**。
- Run #1271/#1272の失敗は、それぞれテストハーネスのimportScripts whitelist不足、CSV parser assertionの期待値誤り。修正後のRun #1273は成功。

### P0-3 Checkout URL・セッション識別情報のログ保管

- 未着手。既存ログ・export・診断・backup経路を継続監査する。
- 予備監査で、`CHECKOUT_PROGRESS` の `pageUrl: location.href` はbackground側で保存されていないこと、navigation traceはhost/route classのみを記録することを確認。
- **要修正候補:** `background.js` の `checkoutProgressDiagnostics.senderRoute` が `origin + pathname` を保存する。Shopify checkoutのpathnameに識別子が含まれる可能性があるため、route class等に置き換える。過去のローカル診断・review-uploadファイルは保全確認前に削除・書換えしない。
- 生URL、query、fragment、パス中token、session IDが通常ログ・JSON/CSV export・バックアップ・Gitへ残らないことを確認し、モック回帰テストを追加する。

### P0-4 PR #174購入preflight分離

- PR #174はOpen / 非Draft / 未マージ。head `59fe07a2a7dad6cf68d31226a660c97ea98c2912`、base `938d5905caf28ab8739338890a08d950353fa65c` は古い。
- 最新mainとの差分・依存関係・テストを再確認し、必要なら専用ブランチで最新mainへ安全に再構成する。preflightが読み取り専用であること、購入session所有権・POST回数・キャンセル・generation guardを重点確認する。検証前にマージしない。

## その他のOpen PR（作業開始時に再確認）

- #179 roadmap ledger update: Open / non-Draft、base古い。
- #180 AUD-005 A5-1調査: Draft / Open、base古い。
- #182 batch manual cancellation regression: Draft / Open、base古い。
- #178 purchase/checkout diagnostics hardening: Draft / Open、base古い・過去CI失敗あり。
- #156 Variant mismatch E2E: Open / non-Draft、base古い・過去Chromium E2E失敗あり。P0-1完了根拠として扱わない。

## 次の作業順

1. PR #186の最新head CI・差分監査を完了し、問題なければSquash Merge。mainのValidate / Chromium E2E / Package ExtensionとZIP artifactを確認。
2. P0-3のログ保管経路を独立PRで監査・修正。既存ログとreview-uploadの保全は維持。
3. P0-4 PR #174を最新main基準で再検証。
4. AUD-002のPC別バックアップ・SHA-256・復元確認。
5. AUD-005残作業、HTML重複取得、キャッシュ計測、Product JSON画像欠落をロードマップ順に進める。
6. P2のObserver・監視通信・CPU最適化は変更前ベースラインを取得してから行う。

## ガードレール

- 商品台帳・Variant ID・画像・既存追跡データ・ローカルデータを保護する。明示的な作業範囲外の削除・上書き・再生成は禁止。
- Variant ID不一致・曖昧さ・在庫不明なら停止。類似度だけで商品を選ばない。
- 自動化はCheckout画面への遷移まで。注文確定・本人認証・決済は自動化しない。
- 購入テストはmock/fixtureのみ。実ショップのcart/add.js、Checkout、注文、決済への通信は禁止。
- force push・履歴書換えは禁止。PRは独立監査後にSquash Mergeし、ユーザーが明示的に許可した場合のみマージする。
- CIのsuccess / failure / skipped / not runを区別し、skipを成功扱いしない。
