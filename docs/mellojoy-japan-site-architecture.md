# Mellojoy Japan 公式サイト構成・技術調査

- 調査対象: https://www.mellojoyjapan.com/
- 調査基準日: 2026-12-17 (公開ページの取得時点)
- 対象範囲: 日本公式ストアの公開ページ、公開ナビゲーション、商品一覧・商品詳細・案内/規約ページ
- 用途: Mellojoy Quick Purchase のサイト連携、商品検知、商品識別、在庫確認、Cart read-back、Checkout到達の設計・監査
- 重要な制約: 本書は公開ページの構造調査であり、Shopify管理画面、テーマソース全体、非公開API、注文/決済内部、12時の実トラフィックを調査した完全な内部監査ではない。観測事実・プラットフォーム標準仕様・未検証事項を区別する。

## 1. 調査の読み方と証拠区分

本書では各情報を次の区分で扱う。

- **公開ページで確認**: 調査基準日にブラウザで取得できたページ本文・リンク・表示要素。
- **リポジトリ既存仕様**: 現行 README / docs/specification.md / docs/improvement-roadmap.md に記載された拡張機能側の方針。
- **Shopify一般仕様**: Shopifyで一般に利用される公開URL/API/データモデルの説明。Mellojoy側で実際に有効な設定・応答を確認したという意味ではない。
- **未検証**: DevToolsのNetwork、実レスポンス、許可された時間帯の実測、またはサイト管理側の情報が必要な事項。

公開ページの内容は更新される。ページ内の商品数・在庫・価格・表示文言・リンク先を恒久的な仕様として扱わず、観測日付きのスナップショットとして読むこと。

## 2. サイトの基本情報

- 正式な対象ドメイン: `www.mellojoyjapan.com`
- トップページ: `/`
- 公開フッターに `Powered by Shopify` と表示されている。
- サイト上部には「5000円以上配送無料」「毎日12時に商品在庫を更新します」という告知が表示される。
- 税関での留置を避けるため、本名・有効な電話番号・詳細な配送先住所を入力するよう案内がある。
- メインナビゲーションとして「商品」「HARAJUKU POP-UP SHOP」が表示される。
- アカウント導線、カート導線、検索UI、Newsletter登録、各種ポリシー/問い合わせ導線が公開ページに存在する。

### 2.1 トップレベルのサイトマップ

```text
/
├── 商品 (ナビゲーション)
│   └── /collections/... (商品コレクション)
│       └── /products/{handle} (商品詳細)
├── HARAJUKU POP-UP SHOP (ナビゲーション)
├── アカウント
│   ├── ログイン
│   ├── 注文
│   └── プロフィール
├── カート
│   └── Checkoutへの導線 (カート状態・ログイン状態等に依存)
├── about us
├── Contact
├── INTELLECTUAL PROPERTY RIGHTS
├── Privacy Policy
├── Refund Policy
├── Shipping Policy
├── Terms of Service
├── 特定商取引法に基づく表記
└── Newsletter / 検索
```

上記は公開ページ上で確認できる導線を整理したもの。リンク先の全機能・全サブページを網羅したサイト内部ルーティング一覧ではない。アカウント/Checkoutの認証後画面や注文履歴の内部構造は未調査。

## 3. 共通レイアウト

トップページ、コレクション、商品詳細、案内ページで共通して確認できる要素:

1. 上部告知バー
   - 5,000円以上の送料無料案内
   - 毎日12時の商品在庫更新案内
   - 税関向けの配送先情報入力案内
2. ヘッダー/ナビゲーション
   - 商品
   - HARAJUKU POP-UP SHOP
   - アカウント
   - カート
   - 画面幅/表示状態によって「さらに表示する」導線
3. アカウント領域
   - ログイン
   - 注文
   - プロフィール
   - ページ取得時にはアカウント領域が複数箇所に現れることがある。これは表示/アクセシビリティ用DOMや重複UIの可能性があり、実画面の重複操作と断定しない。
4. カートドロワー/カート表示
   - 空カート時は「カートの中身が空です」
   - ログインするとCheckoutが速くなる旨の案内
   - 買い物を続ける導線
5. ページ固有コンテンツ
6. Newsletter
   - 「Join our Newsletter — Get Updates, Offers and Invites.」
   - メールアドレス入力欄
7. フッター
   - Shop / Help / About / Stay Connected のグループ見出し
   - about us、Contact、知的財産権、プライバシー、返金、配送、利用規約、特商法
   - アフターサービス窓口とビジネス協力窓口のメールアドレス
   - © 2026 MellojoyJapan / Powered by Shopify
8. 検索UI
   - 公開ページ取得結果の末尾に検索入力/検索関連UIが現れる。
   - 検索候補・検索結果ページの全挙動は未検証。

## 4. トップページ (/)

### 4.1 コンテンツ順序 (調査時のDOM/ページ本文上の順)

1. 共通告知バー
2. 商品 / HARAJUKU POP-UP SHOP ナビゲーション
3. 注目商品/おすすめ商品のリンク群
4. アカウント・注文・プロフィールの導線
5. カートの空状態表示 (取得時のカート状態に依存)
6. メインビジュアル/スライド画像
   - 画像要素が複数存在
   - 1〜3のスライド切替ボタンが取得できた
7. 「お支払いシステムに関するお知らせ」
8. 「ブラインドボックスシリーズ」商品表示
9. ブランド紹介/Shop Now等の導線
10. 画像・動画等のビジュアル領域
11. Newsletter
12. 共通フッター

DOMテキスト抽出では、視覚上の順序やレスポンシブレイアウトと異なる場合がある。上記はページ取得結果から整理した構造で、ピクセル単位のデザイン仕様ではない。

### 4.2 お支払いシステムに関する告知

トップページには、短時間に注文が集中した場合に在庫数を超えて注文が確定することがあり、その注文はシステムにより自動キャンセル・返金となる可能性がある、という告知が表示される。注文に関する通知は登録メールアドレスへ送信される旨も案内されている。

拡張機能設計上の意味:

- 商品ページ/JSONで在庫ありと判定できても、注文成立・在庫確保を保証しない。
- Cart Add成功、Cart read-back一致、Checkout到達は、それぞれ別の状態として扱う。
- Checkout到達を購入成功・注文確定と記録しない。
- 注文確定・決済はユーザー本人が公式Checkoutで行う。
- 在庫超過キャンセルの可能性を、拡張機能の在庫判定ロジックで排除できると主張しない。

### 4.3 トップページの商品表示

調査時のトップページでは、少なくとも以下の商品リンクが上部の注目商品群またはブラインドボックスシリーズ内に確認できた:

- D002: Melloyaスターウィッシュツリー ぬいぐるみブリスターパック
- Z094: ムースクリーム-クリスマスジンジャーブレッドシリーズ
- B002: Melloya 誕生石ぬいぐるみマスコットシリーズ
- Z085: もちもちもち - プリンクリームわん
- A042: ドーパミン王国シリーズ第二弾
- A043: ムースクリーム - メロジョイの日
- A041: ムースクリーム - オー！ドーナツー (ページ内に商品名表示を確認)

これは調査時にトップページの本文抽出で確認できた例であり、全商品一覧・購入候補一覧・常時表示商品一覧ではない。トップページのおすすめ枠や特集枠は、全商品を網羅する保証がない。

## 5. コレクション/商品一覧

### 5.1 調査対象URL

`/collections/mellojoy-%E5%8D%95%E5%93%81`

ページタイトルは「Mellojoy热卖商品 – MellojoyJapan」。ページ本文には日本語・中国語のUIラベルが混在している。

### 5.2 フィルター

- 供货情况 / 在庫状況
  - 在庫切れ
  - 在庫あり
- 価格
  - 最低価格入力
  - 最高価格入力
  - 通貨表示はJPY
- すべてクリア
- 結果件数表示

### 5.3 並び替え

ページから取得できた選択肢:

- オススメ
- 関連性が最も高い
- ベストセラー
- アルファベット順 A-Z
- アルファベット順 Z-A
- 価格の安い順
- 価格の高い順
- 古い商品順
- 新着順

### 5.4 商品カード

カード/商品表示には次の要素が確認できる:

- 商品リンク
- 商品画像 (複数画像がリンク/画像要素として列挙される場合がある)
- 商品名
- 価格
- 売り切れ表示
- 商品詳細ページへのリンク
- 追加/追加済み等のカート操作関連UI
- 一部の商品では商品名・価格が複数箇所に現れる

取得時のコレクションでは6個のアイテムと表示され、ページ本文にD002、Z094、B002、Z085、A042、A043が並んでいた。これは2026-12-17の取得時点における当該コレクションの表示値であり、全ストアの商品総数、全ページの件数、恒久的なカタログ数ではない。

### 5.5 拡張機能との関係

- トップページだけでは掲載対象が限定されるため、コレクション一覧を独立した発見情報源として扱う価値がある。
- コレクションの表示件数やカード順序を商品マスターの正本にしない。
- フィルター/並び替えの状態によってDOM上のカード集合・順序が変化し得る。
- ページネーション/無限スクロール/追加読み込みの全挙動は未検証。1回のHTML取得で全商品が得られると仮定しない。
- 商品カード上の売り切れ表示や追加ボタンは候補発見のヒントであり、最終在庫根拠にしない。
- トップページとコレクションの同一商品リンクはHandle等で重複排除する。
- 商品一覧に商品が出現する時刻とProduct JSONが公開/更新される時刻が同一とは限らない。実機ログで比較する。

## 6. 商品詳細ページ (/products/{handle})

### 6.1 調査した実例

D002の商品ページを例として確認:

- 商品コード表示: D002
- 商品名: Melloyaスターウィッシュツリー ぬいぐるみブリスターパック
- ページタイトルに「12歳以上対象」等の追記が含まれる
- 商品画像ギャラリー
- 画像切替ボタン (例では1〜5)
- 商品名/価格
- バリエーション選択UI
- 数量/カート操作関連UI
- 在庫表示
- 商品説明
- Shipping & Returns
- Shop The Full Collection / 関連商品

### 6.2 商品ページの主な構成要素

1. 共通ヘッダー/告知/ナビゲーション
2. 商品画像ギャラリー
   - 複数の画像リンク/画像要素
   - 画像切替用ボタン
3. 商品情報
   - 商品名
   - 価格
   - 商品コードが商品名文字列中に含まれるケース
4. バリエーション/オプション
   - D002の取得例では「1*ボックス」と表示
   - UIのラベルに中国語が混在
5. 数量・カート操作
   - 入力/ボタン要素
   - 売り切れ/追加済み等の状態表示
6. 商品訴求/特徴
   - Made with care
   - Great value
   - Elegant design
   - Quality materials
7. ブラインドボックスの注意書き
   - 中身はランダムに選ばれる
   - 重複またはユニークな種類の到着を保証できない旨
8. Details
9. Shipping & Returns
10. Shop The Full Collection / 関連商品
11. 共通Newsletter/フッター

### 6.3 商品識別上の注意

- 商品コード/Handle/Product ID/Variant IDは別の識別子である。
- 商品名にコードが含まれる場合でも、文字列抽出だけで購入対象を確定しない。
- 同一シリーズの親商品と子バリエーションを混同しない。
- 同じ商品名の近似、シリーズ名の一致、画像の一致だけでVariantを決めない。
- Variant IDは完全一致で照合する。
- 選択Variant自身の `available === true` を最新の購入前Product JSONで確認する。
- 商品詳細ページの表示状態はHTML取得時点の表示にすぎず、購入時の最新在庫の代替にしない。
- 商品ページでVariantが一つに見えても、登録Variant IDとの不一致を許容する根拠にはしない。
- ブラインドボックス商品はランダム封入である旨の説明を確認し、商品シリーズを選ぶことと特定の中身を確約することを区別する。

## 7. 商品/Variantデータ構造: Shopify一般モデルと本サイトの未検証境界

### 7.1 Shopify一般モデル

Shopifyの商品データは概念上、次の階層で理解する:

```text
Product
├── id
├── title
├── handle
├── description / body_html
├── images[]
├── options[]
└── variants[]
    ├── id
    ├── title
    ├── sku
    ├── price
    ├── available
    ├── option values
    └── inventory-related fields (公開範囲/設定に依存)
```

カートの明細はVariant IDと数量を中心に識別される。Product IDとVariant IDは同じものではない。

### 7.2 公開商品JSON

Shopifyでは一般に、商品handleに対応する公開JSONとして `/products/{handle}.js` が利用される構成がある。本リポジトリの現行実装・仕様も公開Product JSONを購入前照合の第一候補としている。

ただし、本書のWeb閲覧ではD002を含む全商品について当該JSONの実レスポンス、HTTP status、Cache-Control、ETag、Content-Encoding、Variant配列、在庫フィールドの公開状況を直接取得・保存していない。よって以下は**実レスポンス未検証**:

- 実際に返るProduct ID/Variant IDの全件
- `available` の更新タイミングと在庫管理の意味
- `inventory_quantity` の公開/非公開
- SKU/option/titleの全商品での充足率
- Product JSONのETag/Last-Modified/Cache-Control
- 12時前後のHTTP statusとレスポンス時間
- 公開JSONとカート側の在庫判断の時間差

### 7.3 購入照合の安全原則

既存リポジトリの正本仕様に従い、次を守る:

- 日本公式サイトのみを購入・在庫確認・日本向けコード/Variant IDの確定情報源にする。
- USサイトは名称/シリーズ/画像の参考情報に限り、購入根拠にしない。
- 登録Product/Handle/公式商品名/商品コード/Variant IDの不一致・曖昧さはfail-closed。
- 登録済みVariant IDがある場合はProduct JSONのVariant IDと完全一致させる。
- Variant title/optionsの類似一致だけで選択しない。
- SKU/optionは取得できた場合に診断補助とするが、既存の明示された厳格条件を緩和する理由にしない。
- 商品識別と在庫可否は別判定とする。
- 検知後に開始・完了した最新Product JSONを使用し、検知前のmonitor snapshotを購入許可に再利用しない。
- 在庫なし、在庫不明、通信失敗、ID不一致はカート投入しない。
- CatalogやVariant mappingは公式根拠なしに推測補完しない。

## 8. カート/Checkout

### 8.1 公開ページで確認できたUI

- カートが空の場合の空状態表示
- ログインするとCheckoutが速くなる旨の案内
- 買い物を続ける導線
- 商品カード/商品詳細上の追加・追加済み表示
- Checkoutへ進む導線 (カート状態による)

本調査ではカートへ商品を追加する操作、Checkoutの開始、注文/決済操作を行っていない。Checkout内部のページ構造・待機列・本人認証・決済手段の動的UIは未検証。

### 8.2 Shopify Ajax Cart API: 一般仕様

Shopify Ajax Cart APIで一般に使われるパスには次がある:

| APIパス | 一般的な用途 | 本サイト実レスポンス |
|---|---|---|
| `/cart.js` | カート状態のJSON取得 | 未検証 |
| `/cart/add.js` | 商品追加 | 未検証 |
| `/cart/change.js` | 明細変更 | 未検証 |
| `/cart/update.js` | カート更新 | 未検証 |

これはShopifyの一般仕様であり、本サイトの全API利用・locale prefix・独自カスタマイズをNetwork traceで確認した一覧ではない。

### 8.3 拡張機能のCart/Checkout安全境界

既存ロードマップ/仕様を維持:

1. 購入対象はユーザーが明示登録した最大3候補に限定。
2. 購入前に空カートのbaselineを確認。
3. 選択Variantの厳密な商品/ID/available確認後に限り、1回のCart Add POSTを実行。
4. POST応答が不明なら再送しない。
5. 同一タブの公式Cart JSONを読み直す。
6. カート全体の商品/Variant ID/数量/行数等が期待値と一致することを確認。
7. 不一致・不明・所有権不一致時はCheckoutへ進まない。
8. 完全一致した場合のみCheckout画面へ遷移。
9. 注文内容の最終確認・本人認証・注文確定・決済はユーザー本人が行う。

Cart Add成功、Cart read-back一致、Checkout到達、Checkout UI準備完了、注文確定は別々の状態として記録する。Checkout到達は注文成功を意味しない。

## 9. アカウント/カートの表示領域

公開ページでは次の導線/文言を確認:

- アカウント
- ログイン / その他のログインオプション
- 注文
- プロフィール
- カート空状態
- ログインするとCheckoutが速くなる旨
- 買い物を続ける

ログイン方式の全種類、会員登録、注文履歴の詳細、アカウントページのルート、認証後のCookie/セッション挙動は未検証。拡張機能は認証情報や決済情報を読み取らず、Checkout内の本人操作を自動化しない。

## 10. ブランド/案内/サポートページ

公開フッターで確認できるページ:

| 表示名 | 公開URL/パス | 役割 |
|---|---|---|
| about us | `/pages/about-us` | ブランド/事業紹介 |
| Contact | 公開リンクあり | 問い合わせ (詳細な全項目は未調査) |
| INTELLECTUAL PROPERTY RIGHTS | 公開リンクあり | 知的財産権案内 |
| Privacy Policy | 公開リンクあり | プライバシー |
| Refund Policy | `/pages/refund-policy` | 返金/返品/キャンセル |
| Shipping Policy | `/pages/shipping-policy` | 配送 |
| Terms of Service | 公開リンクあり | 利用規約 |
| 特定商取引法に基づく表記 | 公開リンクあり | 日本向け販売者情報/取引条件 |

### 10.1 About Us

公開ページでは、自己表現を支援するというビジョン、サプライヤー/製造先との連携、高付加価値商品を提供するという一般的な紹介文が掲載されている。内容は汎用的な英語文面で、商品・物流・販売システムの技術仕様ではない。

### 10.2 Contact/問い合わせ

フッターに次の窓口が表示される:

- アフターサービス: `service@mellojoyofficial.com`
- ビジネス協力: `business@mellojoyofficial.com`

特商法ページ/返金ページにも問い合わせ情報がある。ページ間で連絡先の表示形式に差がある場合があるため、連絡時は公式ページを再確認する。

### 10.3 返金/キャンセルの記載差

調査時に確認できた公開記載:

- 商品名/商品ページのタイトルには「開封後のキャンセルができません」とする文言が含まれる商品がある。
- Refund Policyには注文後48時間以内のキャンセルに関する説明がある。
- Refund Policy本文には返品期間30日とする記載がある。
- 特商法ページには、申し込みキャンセル・返品交換は原則不可とする記載がある。
- 不良品/破損品は到着後72時間以内に連絡するよう案内する箇所がある。

これらの文面には対象条件・ページ間の整合性を確認すべき差がある。拡張機能の動作仕様や購入可否の判定には使わない。

### 10.4 配送条件の記載差

- 上部告知: 5,000円以上送料無料。
- 特商法ページ: 送料499円、5,000円以上で送料無料。
- Shipping Policy: worldwide free shipping、注文処理に平均3〜5営業日、発送後の配送目安7〜10営業日。
- 特商法ページ: 通常、注文日の翌日より通常7日で配送する旨。

ページ間の条件差は購入者向け案内の確認事項として記録する。Checkoutで表示される配送費/配送予定が最終的な取引条件であり、拡張機能は送料や配送条件を推測しない。

### 10.5 特商法ページで公開される情報

調査時のページには次の記載があった:

- 会社名: XINGTUO OVERSEAS TRADING LIMITED
- 運営責任者名
- 所在地: 香港・尖沙咀の住所
- カスタマーサービス営業時間: 東京時間10:00〜18:00
- 支払い方法: クレジットカード
- 送料: 499円、5,000円以上購入で送料無料
- 配送時期の案内
- キャンセル/返品交換に関する案内

個人名や住所など販売者情報の詳細は、本書の技術的な拡張機能連携に不要なため転載しない。最新情報は公式特商法ページを直接確認する。

## 11. 12時の在庫更新とアクセス集中

### 11.1 公開情報として確認できること

- サイト上部に「毎日12時に商品在庫を更新します」と表示される。
- トップページに、注文集中時に在庫数を超えた注文が確定する場合があり、該当注文が自動キャンセル/返金される可能性があると告知される。

### 11.2 まだ確認できていないこと

以下は公開告知からは断定できない:

- 在庫更新のバックエンド実行時刻/処理順序
- Product JSONの更新時刻
- Collection HTMLの更新時刻
- Homepage HTML/DOMの更新時刻
- CDNキャッシュの更新タイミング
- 12時直後の429/5xx/timeout発生率
- Shopify側の在庫引当・注文処理・キャンセル処理の詳細
- 待機列やアクセス制御の有無/発動条件
- 商品の公開と販売可能状態が同時に変化するか

### 11.3 拡張機能で記録すべき時間軸

同一session ID/Handleごとに次を別々に計測:

1. 最初のraw DOM/HTML検知時刻
2. 候補統合/dispatch時刻
3. 専用post-detection Product JSON GET開始時刻
4. Product JSON応答完了時刻
5. 商品/Variant/available照合完了時刻
6. Cart baseline取得開始/完了
7. Cart Add POST開始/応答
8. Cart read-back開始/完了
9. Cart全体検証完了
10. Checkout navigation dispatch
11. Checkout document到達
12. Checkout UI準備完了/待機列等の観測

特に「Checkout到達」と「Checkout UI準備完了」を混同しない。外部サーバー応答・正規の待機列・本人認証は拡張機能の内部処理時間と分離する。

## 12. 通信/キャッシュ/JavaScript/DOMの技術調査

### 12.1 本調査で確認できたこと

公開ページがShopifyで提供されていること、ページ上のDOM/リンク/表示構造、商品・コレクション・案内ページの公開導線。

### 12.2 本調査だけでは確認できないこと

- Shopifyテーマ名/テーマバージョン
- 実際にロードされる全JavaScript/CSSファイル
- アプリ埋め込み/Shopify Appの一覧
- Network requestの完全な一覧
- Product JSONのETag/Last-Modified/Cache-Control
- HTTP 304利用率
- Content-Length / Content-Encoding / 実wire bytes
- CDN cache status / age / vary
- 画像の遅延読み込み・最適化パラメータの全仕様
- MutationObserverで観測できる更新の発火タイミング
- Ajax検索/予測検索の有効性
- ページング/無限スクロールの全挙動
- Cart Addのredirect/response payloadの実値
- Checkoutへの実遷移・画面準備の状態遷移

これらは許可された範囲でDevToolsのNetwork/Performance/DOMを調査し、HAR/ログを保管して確認する。推測したエンドポイントや非公開APIを拡張機能に追加しない。

### 12.3 ETag/304の扱い

ETag/304は、監視HTML等の条件付き取得で本文転送/解析を削減できる可能性がある。ただし、304の利用可否・率・実効果はレスポンスヘッダーと実機ログで確認する必要がある。

- 通常監視の通信量削減と購入時の最新Product JSON取得を分離する。
- 購入時の最新在庫ゲートを、古いmonitor cacheや304の扱いで弱めない。
- 200応答時のDOM/HTML解析削減と、HTTP request/転送量削減を別の指標として記録する。

## 13. Mellojoy Quick Purchaseとの責務マッピング

| サイト側の要素 | 拡張機能の役割 | 購入根拠としての扱い |
|---|---|---|
| トップページの商品リンク/カード | raw candidate detection | 発見ヒントのみ |
| Collectionの商品カード | 商品発見/重複統合 | 発見ヒントのみ |
| 商品詳細HTML | Product JSON失敗時の限定fallback/診断 | 厳格な商品識別。Variant IDが取れない場合は停止 |
| 公開Product JSON | 商品・Variant・availability照合 | 検知後の最新取得のみ購入前根拠 |
| 商品画像 | Popupサムネイル/候補識別補助 | 購入可否の根拠にしない |
| 商品説明/ブラインドボックス注意 | 購入者向け情報 | 自動購入ロジックに使わない |
| Cart UI/API | カート追加後のread-back | カート全体が期待値と一致することを必須にする |
| Checkout | 公式画面へ遷移 | 画面到達で終了。注文/決済は本人 |
| 在庫更新告知 | 運用時刻の参考 | 時刻だけで在庫あり判定しない |
| 在庫超過キャンセル告知 | 結果分類の注意 | 在庫あり/Cart一致でも注文成立保証なし |

## 14. 既存リポジトリの設計と照合

現行README/仕様/ロードマップに記載される設計上の原則:

- 対象は日本公式サイトのみ。USサイトは参考情報に限定。
- 毎日の監視は当日ユーザーが「Bot作動を確定」した場合のみ有効。
- 監視時間は日本時間11:55から12:10未満。
- トップページと商品一覧HTMLを別々の発見ソースとして扱う。
- DOM MutationObserverと約1秒間隔のHTML監視を組み合わせる。
- 監視中の候補はBackgroundで統合・重複排除。
- 購入優先枠は最大3件、ユーザーが明示選択した対象だけ。
- 商品コード/Handle/公式商品名/Variant IDを厳密に照合。
- raw detection後に専用のno-store Product JSON GETを開始し、条件を満たす場合のみ購入preflightへhandoff。
- pending/completed/failedの先行GETを同じHandleの繰り返し観測で再起動しない。
- 先行取得が古い/無効ならhandoffせず、通常の購入preflightで最新GETを行う。
- 選択Variant自身の `available === true` を確認できなければカート追加しない。
- 既存カートが空であることを確認してから一括Cart Addを1回実行。
- POST不明時は再送せずCart read-back。
- 同一タブでカート全体を検証してからCheckoutへ。
- Checkout到達を自動処理の終点とし、注文確定・決済は行わない。
- Bot対策、待機列、CAPTCHA、購入制限、アクセス制御を回避しない。
- 実サイトの速度改善は許可された実機ログで検証し、mock値を本番値と混同しない。

関連する正本:
- `README.md`
- `docs/improvement-roadmap.md`
- `docs/ai-handoff.md`
- `docs/specification.md`
- `docs/test-plan.md`
- `docs/performance-measurement.md`
- `docs/same-session-checkout-kpi.md`
- `docs/product-catalog.md`

2026-12-17時点のロードマップでは、PR #355/#356はmain反映済みで、拡張機能0.1.16のmain/Windows CIとパッケージ生成成功が記録されている。これはコード/自動テストの根拠であり、実サイトの速度改善を証明するものではない。実サイト効果は許可監視窓のログで別途測定する。

## 15. 次に必要な追加調査 (未実施)

次の項目は本書を「完全な技術監査」に近づけるためのTODO。公開ページの閲覧だけで完了したと扱わない。

### A. 静的公開資産/DOM調査
- [ ] トップページHTMLの実体を保存し、商品リンク・カード・セクションのDOM階層を確認。
- [ ] Collection HTMLのページング/無限スクロール/フィルター後のDOMを確認。
- [ ] 商品詳細HTMLのJSON-LD、ShopifyAnalytics.meta.product、application/json埋め込みの有無と構造を確認。
- [ ] 画像src/srcset/loading属性と画像最適化形式を確認。
- [ ] テーマ名/テーマ資産/アプリ埋め込みの確認可能範囲を記録。

### B. 公開Product JSON
- [ ] 許可された読み取り調査で、実際に表示された商品Handleに対応する公開Product JSONのレスポンスを保存。
- [ ] Product ID、Handle、title、Variant ID、SKU、options、available、価格等のフィールド有無を商品別に棚卸し。
- [ ] 商品ページHTMLとJSONの識別子/Variant情報を比較。
- [ ] HTTP status、response headers、ETag、Last-Modified、Cache-Control、Content-Length、Content-Encodingを記録。
- [ ] 404/429/5xx/redirect/timeout時の挙動を記録。存在しない商品と一時的失敗を混同しない。

### C. 実サイト監視 (明示的なユーザー許可が必要)
- [ ] 監視日時・時間帯についてユーザーの明示許可を得る。
- [ ] 許可された時間内にのみ、通常の公開ページを低負荷で監視。
- [ ] 注文確定・決済・待機列/アクセス制御の回避は行わない。
- [ ] Homepage HTML/DOM、Collection HTML/DOM、Product JSONの最初の出現時刻を同一時刻軸で比較。
- [ ] 1秒poll、MutationObserver、request retry/backoffの実測を記録。
- [ ] 監視窓外は通信停止。

### D. Cart/Checkoutの観測
- [ ] 通常の手動操作または既存の安全なテスト環境で、Cart API request/responseを記録。
- [ ] カートbaseline、Cart Add、Cart read-back、Checkout navigationを区間別に記録。
- [ ] Checkout document到達とUI ready/queue待ちを分離。
- [ ] 注文確定・決済のリクエストを自動化/発行しない。

### E. 性能・負荷評価
- [ ] Product JSON GET総数
- [ ] post-detection prefetch再利用数/率
- [ ] prefetch failure/stale時のfallback回数
- [ ] raw detection→JSON GET開始時間
- [ ] detection→Checkout arrival p50/p95/max
- [ ] Checkout arrival→UI ready p50/p95/max
- [ ] HTML request数/decoded bytes/wire bytesの区別
- [ ] ETag送信数/304数/200数
- [ ] DOM parse/HTML body byte計算等の内部処理時間
- [ ] 1/2/3候補の同条件比較
- [ ] mock/fixtureと実サイト測定値を別系列にする

## 16. 運用・変更管理

- この文書は公開サイト構造の調査記録。サイト変更を検出したら調査日を更新し、観測事実を追記する。
- ページ構成、告知、商品表示件数、商品名、価格、在庫は変動情報。商品マスターの正本は `docs/product-catalog.md` とし、本書の例からcatalogを自動更新しない。
- 実装優先順位は `docs/improvement-roadmap.md` が正本。本書に優先順位を複製しない。
- 現在の進捗/次の作業は `docs/ai-handoff.md` が正本。本書は進捗管理に使わない。
- サイト側の表示変更を理由に、A041、未確定Variant ID、既存カタログ、購入設定を推測で変更しない。
- 新しいAPIや内部エンドポイントを推測して追加しない。
- 実サイトアクセスはユーザーが明示的に許可した時間帯だけ。
- 注文確定・決済の自動化は行わない。

## 17. 参照URL

### 公開ページ
- Homepage: https://www.mellojoyjapan.com/
- Collection example: https://www.mellojoyjapan.com/collections/mellojoy-%E5%8D%95%E5%93%81
- D002 product example: https://www.mellojoyjapan.com/products/mellojoy-melloya%E3%82%B9%E3%82%BF%E3%83%BC%E3%82%A6%E3%82%A3%E3%83%83%E3%82%B7%E3%83%A5%E3%83%84%E3%83%AA%E3%83%BC-%E3%81%AC%E3%81%84%E3%81%90%E3%82%8B%E3%81%BF%E3%83%96%E3%83%AA%E3%82%B9%E3%82%BF%E3%83%BC%E3%83%91%E3%83%83%E3%82%AF-d002-%E9%96%8B%E5%B0%81%E5%BE%8C%E3%81%AE%E3%82%AD%E3%83%A3%E3%83%B3%E3%82%BB%E3%83%AB%E3%81%8C%E3%81%A7%E3%81%8D%E3%81%BE%E3%81%9B%E3%82%93-%E3%83%96%E3%83%A9%E3%82%A4%E3%83%B3%E3%83%89%E3%83%9C%E3%83%83%E3%82%AF%E3%82%B9%E3%81%AE%E3%81%8A%E3%82%82%E3%81%A1%E3%82%83-12%E6%AD%B3%E4%BB%A5%E4%B8%8A%E5%AF%BE%E8%B1%A1
- About Us: https://www.mellojoyjapan.com/pages/about-us
- Refund Policy: https://www.mellojoyjapan.com/pages/refund-policy
- Shipping Policy: https://www.mellojoyjapan.com/pages/shipping-policy
- 特定商取引法: https://www.mellojoyjapan.com/pages/%E7%89%B9%E5%AE%9A%E5%95%86%E5%8F%96%E5%BC%95%E6%B3%95%E3%81%AB%E5%9F%BA%E3%81%A5%E3%81%8F%E8%A1%A8%E8%A8%98-1

### Shopify一般仕様
- Ajax API overview: https://shopify.dev/docs/api/ajax
- Ajax Cart API: https://shopify.dev/docs/api/ajax/reference/cart

### Repository documents
- README.md
- docs/README.md
- docs/improvement-roadmap.md
- docs/ai-handoff.md
- docs/specification.md
- docs/test-plan.md
- docs/performance-measurement.md
- docs/same-session-checkout-kpi.md
- docs/product-catalog.md
