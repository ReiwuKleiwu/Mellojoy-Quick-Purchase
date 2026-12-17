# Mellojoy Quick Purchase

Mellojoy日本公式ショップ向けの商品出現検知・購入手続き補助拡張機能です。Google ChromeとMicrosoft Edge（Chromium版）を対象にしたManifest V3拡張機能です。

## 対象
- 購入・在庫確認: https://www.mellojoyjapan.com/
- 対応ブラウザー：Google Chrome / Microsoft Edge（Chromium版）/ Manifest V3
- 購入・在庫・商品識別の確定情報源は日本公式サイトのみとする。
- USサイトは商品名・シリーズ・画像などの参考調査に限って利用できる。購入、在庫確認、日本向け商品コード・Variant IDの確定には使用しない。

## 基本方針

- 毎日の監視はユーザーが当日の「Bot作動を確定」を押した場合だけ有効にし、日本時間11:55から12:10未満まで監視する。監視窓内の手動開始は即時開始する
- 「検知のみモード」がONの場合、バックグラウンドとContent Scriptの両側で商品JSON照合・カート追加・チェックアウト遷移を遮断し、希望商品候補の検知・統合結果だけを記録する（実補充タイミングの検知統合テスト用）
- 日本公式サイトのトップページをDOMのMutationObserverと約1秒間隔のHTMLポーリングで監視し、ページ内の商品データは候補発見のヒントとして扱う。購入時は候補商品の公開Shopify Product JSONを並列確認し、.js取得に失敗した商品だけ通常の商品ページHTML（JSON-LD / ShopifyAnalytics.meta.product / application/json埋め込みデータ）を代替取得する。商品名・商品CD・Handle・Variant IDを厳密に確認した後、選択Variant自身のavailableがtrueの場合だけShopify Cart APIで1回一括追加する。在庫なし・在庫不明・取得失敗は追加対象から除外し、他の独立した在庫あり候補の処理は継続する。
- variant ID未登録の商品は、公式Product JSONまたはHTML代替データでHandle・商品名を確認する。SKU完全一致または単一Variantなど既存の厳格ルールで一意に特定できない商品、HTMLからVariant IDを確認できない商品はカート追加しない
- 動的照合したvariant IDは、公式カートでもvariant ID・商品名・数量が一致した後に限り、ブラウザーのローカル保存領域にある学習済みマッピングへ記録。次回も毎回公式商品JSONで再検証し、保存IDを購入可否の単独根拠にしない
- 商品情報収集と購入処理は独立させ、購入処理を最優先する。購入優先枠に登録した商品は、事前の「公式確認済み」「購入ON」状態を待たずに検知・商品データ照合へ進む
- 購入処理中は画像・長文説明など、購入判定に不要な情報を収集しない
- 「コード不一致」と明示された商品は候補から除外する。希望枠の商品は、一覧名が登録商品名の5文字以上の連続部分を含む／含まれる場合に検知候補にできる。購入時は公開商品データで商品名・商品CD・Handle・Variant IDを再照合し、選択Variant自身のavailable=trueを確認できなければカートへ進まない
- 第1〜第3希望は商品単体ではなくシリーズ単位で登録し、各枠で購入するバリエーションを選択する
- シリーズ枠を選んでもバリエーションが未選択なら、その枠からは購入処理を開始しない
- 商品サムネイルは日本公式ショップの一覧・商品ページから取得し、取得できない場合は画像なしで表示する
- 複数の商品が同時に検知された場合は、第1〜第3希望順に照合し、購入可能と確認できた商品を1回の一括カート追加リクエストで投入する
- 拡張機能は追加の注文確認画面を挟まず、カート照合後は公式チェックアウトへ進む。注文内容・配送条件・合計金額の最終表示と注文確定・決済は、公式チェックアウト上でユーザー本人が確認・実行する

## 商品識別とVariant ID照合
- 購入対象は日本公式サイトの公開商品データで、商品コード・商品名・商品Handleの対応を確認する。登録名・親シリーズ名・登録済み別名との厳密な対応を確認し、コードの矛盾や曖昧な候補は購入対象から除外する。
- Variant IDがカタログまたは日本公式商品URLに登録されている場合は、Product JSON内のVariant IDとの完全一致を確認する。
- 登録Variant IDまたは日本公式商品URLのVariant IDがある場合は、Product JSON内の同じIDを優先する。SKU・variant title/optionsの欠落や不一致だけでは停止しないが、公式商品コードや別の強い識別情報との矛盾は停止する。
- Variant IDが未登録の場合は、公式商品データで商品名・Handle・商品コードを確認したうえで、Variantタイトル/options内の子商品コード一致、商品コードと完全一致するSKU、登録済みの完全なオプション組の一意一致、Product JSONにVariantが1件だけある場合の順に、一意に特定できる根拠を使う。SKUとオプション組など複数の根拠が別Variantを示す場合や、候補が複数残る場合は停止する。
- variant title/optionsの単なる類似一致だけでは選択しない。選択Variant自身の在庫確認は商品識別と別に行い、available=trueかつ最新の在庫確認済みの場合だけ購入可能とする。
- HTML代替取得はProduct JSON取得失敗時だけ行う。HTMLからVariant IDを確認できない場合はカートへ進まない。
- 商品識別に成功しても購入可否は別判定とする。在庫ありを検知した商品だけ、検知後に新規取得した公式Product JSONで選択Variantの`available === true`を確認し、商品名・Variant ID照合も成功した場合だけカートへ進む。先読みcacheや検知前のin-flight応答は購入判断に再利用しない。

## 現在の実装状況（2026-12-17時点）

拡張機能の現在版は **v0.1.18**。Manifest V3、商品候補の検知・統合、公式Product JSON／HTMLによる厳格な商品・Variant照合、在庫確認、カート追加後の公式カート全体照合、Checkout画面への遷移、バックアップ・復元、商品画像管理、性能ログ出力を実装している。

### 直近の改善・検証

- 旧式の単品DOM購入経路（START_PURCHASE / startPurchase）を削除し、購入開始は厳格な一括購入経路に統一。旧バージョンのopening-productセッションは安全停止する。
- 未使用のactiveTab permissionを削除し、Manifestの権限を最小化。
- Backgroundの監視・購入キャンセル・全Storage読取・Webhook設定等の特権メッセージをPopup送信元だけに限定。
- 商品URLはHTTPSの日本公式商品ページだけ、画像URLはHTTPSの公式ショップ / Shopify CDNだけを表示対象とし、Discovery・優先枠・画像ライブラリの外部URLを遮断。Background保存前にも検知URL・画像URLを再検証。
- GitHub Actionsのcheckout credentials永続化を無効化し、Playwright cache keyを依存バージョン1.66.0へ同期。
- CodeQL JavaScript/TypeScript、npm audit（high threshold）、週次DependabotをCIへ追加。Validate / Chromium E2E / Package Extension / Windows E2E / CodeQLはmain反映後も成功。
- 2026-12-17の実機ログ監査で特定したP0-D（検知後Product JSON handoffのセッション遷移競合）、P0-E（公開直後404の限定再取得・候補別失敗分離）、P0-F（Cart Add前の後続優先候補再評価）はmainへ統合済み。
- 商品コード・公式Handle・商品名・登録Variant ID・最新Product JSON・選択Variantのavailable=true、空Cart baseline、Cart Add一回、Cart全体read-backの安全条件は維持している。
- main CIではValidate / Chromium E2E / Package ExtensionとWindows Chrome for Testing E2Eを確認済み。Official Product JSON auditは条件によりskipされており、実サイトでの効果確認とは別。
- 仮想カタログCheckout検証はmock / fixture上の結果であり、実店舗の在庫・購入成立・応答速度を示すものではない。
- 実サイトでのpost-detection prefetch再利用率、404回復率、検知→Checkout到達p50/p95/maxは未測定。1,000ms目標の達成は確認されていない。

### 実PCで残る確認

- Chromeでv0.1.17を読み込み、実機での拡張機能ロードと次回販売時の監視・ログ取得を確認する。
- 実サイトの監視はユーザーが明示的に許可した時間帯だけ実施する。商品数1・2・3件の同条件セッションを複数回採取し、中央値・p95・最大値を比較する。
- Product JSON先行取得の再利用・404回復・追加GET数と、検知→Checkout画面到達を同一sessionで計測する。
- Discord通知の実Webhook到達と、注文結果の手動記録はmock検証と分けて確認する。
- 注文確定・決済は自動化しない。最終的な注文内容確認と注文確定はユーザー本人が行う。

## バックアップ・新PCへの移行

1. 旧PCで拡張機能の監視を停止し、購入処理が「待機中」であることを確認する。
2. ポップアップの「全データをバックアップ」を押し、JSONファイルを保存する。
3. JSONファイルをUSBメモリ等で新PCへ移す（ファイルには商品候補・画像URL・ログ・希望枠などが含まれるため、取り扱いに注意）。
4. 新PCへ最新版拡張機能を読み込み、「バックアップを復元」からJSONを選ぶ。
5. 復元後、候補・画像ライブラリ・希望枠・学習済みIDの件数と内容を確認し、必要な商品を再確認してから監視を手動で確定する。

復元は既存データとの統合方式で、同一レコードはバックアップ側の値を復元し、現在PCにしかないレコードは保持する。監視ON・購入途中の状態は復元しない。バックアップJSONはローカルで生成され、GitHubや外部サーバーへ送信されない。

## Gitカタログの更新

ポップアップの「カタログJSONを出力」「カタログMarkdownを出力」からGit反映候補を生成できる。正式カタログの既存コード・名称・親子関係を維持し、現在のローカル候補にある未登録コードを重複排除・コード順で追加する。候補には `enabledForPurchase: false` を設定し、希望枠や個人の購入設定は含めない。出力ファイルは差分確認後にGitへ反映する。拡張機能からGitHubへ自動pushする機能ではない。

## インストール（開発版）
拡張機能の読み込み自体にnpmは不要です。テスト・CIをローカルで再現する場合のみ、Node.js 24を用意してリポジトリ直下で以下を実行します。

```bash
npm ci
npm run validate
npm run test:batch
npm run test:e2e
```

Chromium E2Eでは事前に `npx playwright install chromium` が必要です。Linux CIでは `xvfb-run` を使って実行します。

1. このリポジトリをPCにダウンロード、またはGitでクローンする。
2. 使用するブラウザーに応じて拡張機能管理画面を開く。
   - Chrome：`chrome://extensions`
   - Microsoft Edge：`edge://extensions`
3. 右上の「デベロッパーモード」をONにする。
4. 「パッケージ化されていない拡張機能を読み込む」を選ぶ。
5. リポジトリ内の `extension` フォルダを選ぶ。
6. 商品優先枠を設定し、監視当日にポップアップの「Bot作動を確定」を押す。確定した日の11:55に監視が開始される。

EdgeはChromium版を対象とする。CIのブラウザーE2EはChromiumで実行しており、Microsoft Edge固有の実機E2Eは別途確認していない。

## テスト
[テスト計画](docs/test-plan.md)を参照。実補充時の複数ページ検知統合を確認するときは、監視を確定する前にポップアップの「検知のみモード」をONにしてください。ON中はバックグラウンド側で購入開始メッセージを送らず、content.js側でも購入開始・カート処理・チェックアウト遷移を拒否して、統合候補と検知元ページだけを記録します。OFFに戻すのは監視停止中かつ購入セッション待機中に限られます。実購入運用では「検知のみモード」をOFFにし、購入優先枠に登録した商品のみを対象にします。カート照合後は公式チェックアウトへ直接進みますが、注文確定・決済は公式画面で内容を確認したうえでユーザー本人が行います。

## 安全上の制約
- 公式サイトの通常画面と正規の操作だけを利用する
- Bot対策、待機列、購入制限、CAPTCHA、アクセス制限を回避しない
- 非公開APIや未確認エンドポイントを推測で利用しない。Shopify公式の公開Ajax Product JSONを優先し、取得失敗時のみ同一Handleの通常商品ページHTMLを読み取り専用で解析する。商品名・商品CD・handle・variant IDを確認し、在庫・SKU・オプションは取得状況を診断ログへ残す。公式Ajax Cart APIの複数商品追加を利用する
- 過度な高頻度アクセスを避ける
- カート投入だけでは商品確保・購入完了とみなさない
- カート投入前に、商品名・商品CD・handle・variant IDを日本公式の公開商品データで再確認する。選択Variant自身のavailable=trueを必須とし、在庫なし・在庫不明は追加しない。SKU・オプションは取得状況を記録する
- 親シリーズ商品は公開商品データ上で希望SKU・バリエーションを一意に特定できない限りカートへ進まない
- 一括カート追加の応答が不明な場合は再送せず、公式カートを読み直して全商品を検証する
- 購入ロックを解除する前に、カート・チェックアウト状態を公式サイトで確認する
- サーバー応答、在庫ロック、決済、待機列に依存するため、購入完了時間は保証しない

## ドキュメント
- [商品管理メモ](docs/product-catalog.md)
- [開発仕様](docs/specification.md)
- [テスト計画](docs/test-plan.md)
- [HTML / Ajax性能計測ガイド](docs/performance-measurement.md)
- [同一セッションCheckout到達KPI](docs/same-session-checkout-kpi.md)
- [ドキュメント案内](docs/README.md)
- [Mellojoy Japan公式サイト構造・技術調査](docs/mellojoy-japan-site-architecture.md)
- [Security Policy](SECURITY.md)
- [リポジトリ全体監査](docs/repository-audit-2026-12-17.md)
- [review-uploadデータ棚卸し](docs/review-upload-inventory-2026-12-17.md)

## リポジトリ総合監査

2026-12-17時点の全リポジトリ監査・セキュリティ境界・公開データ棚卸しは[リポジトリ総合監査](docs/repository-audit-2026-12-17.md)と[review-upload棚卸し](docs/review-upload-inventory-2026-12-17.md)を参照してください。セキュリティ報告とデータ取扱いは[SECURITY.md](SECURITY.md)に記載しています。過去の監査記録は履歴として保持します。
