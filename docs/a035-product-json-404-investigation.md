# A035 Product JSON HTTP 404 調査メモ

## 調査基準

- GitHub `main`: `7382652fbef98ca080899c2af25b441a41cf9bd5`
- 対象SKU: A035
- カタログvariant ID: `49705257763056`（ユーザー観測値として登録）
- 対象ログ: 2026-12-05 の監視ログ

## ログから確認できたこと

- A035は商品カードから検知され、公式商品ページURLを取得している。
- A035の検知記録は約12:00:13 JSTに確認できる。
- 画面上のエラーは `商品情報APIの取得に失敗しました（HTTP 404）`。
- 提供されたJSON/CSVには、Product JSONの実際の要求URL・レスポンス本文・Content-Typeが記録されていない。
- したがって、ログだけでは404を返した正確なURLやサーバー側の理由は確定できない。

## main の実装経路

1. `parseOfficialProductHandle(candidate.url)` が `/products/{handle}` を解析し、パスの1セグメントをデコードする。
2. `loadProductJson(handle)` が `shopifyAjaxPath("products/" + encodeURIComponent(handle) + ".js")` をGETする。
3. HTTP応答が `ok` でない場合、ステータス番号を含むエラーを生成する。
4. Product JSON取得後に初めて、商品ハンドル・商品名・SKU・variant ID・variant名・在庫状態を照合する。

A035のvariant IDはProduct JSON取得後のバリエーション照合で使われる。Product JSONの要求URLは商品ハンドルから生成されるため、variant IDそのものは今回のHTTP 404の直接的な要求先要因ではない。

## 再現テスト

`scripts/test-a035-product-json-404.mjs` は、本番Content Scriptから商品ハンドル解析関数とShopify Ajaxパス生成関数を抽出して実行する。実測ログのA035商品URLから要求パスを組み立て、モックfetchがHTTP 404を返す状況を再現する。

このテストが確認するのは、A035 URLから本番コードがどのProduct JSON URLを作るか、およびHTTP 404時の経路である。実ストアの応答を再現・検証するものではなく、実ショップへの通信、カート追加、チェックアウト、注文、決済は行わない。

## 未確定事項

- 実行時の `Shopify.routes.root` の値
- ブラウザが実際に送信した最終URL（リダイレクト前後）
- 404レスポンスの本文とContent-Type
- 商品ハンドルが現在も公式ストアで有効か、公開状態か
- Shopify側が該当Ajax Product JSONを返さない理由

## 次の切り分けに必要な情報

購入処理の挙動を変えず、Product JSON GETの診断情報として、要求URL・解析済みhandle・HTTP status・response.url・Content-Type・短く制限したレスポンス本文を記録する。これにより、ハンドル解析、URL生成、ストア応答のどの段階で問題が起きたかを次回のログで区別できる。
