# 開発仕様メモ

## 目的
Mellojoy日本公式ショップで希望商品の出現検知と購入フローを補助する、Chrome / Microsoft Edge（Chromium版）向けManifest V3拡張機能を開発する。商品識別と購入可能判定を分離し、選択Variant自身のavailable=trueを確認できた場合だけカート追加へ進む。

## 対象サイト
- 購入・在庫確認: https://www.mellojoyjapan.com/
- USサイトは商品名・シリーズ・画像などの参考調査に限って利用できる。購入・在庫確認・日本向け商品コードやVariant IDの確定には使用しない。
- 商品情報は日本公式サイト、ユーザー提供情報、既存の商品台帳を基準に管理する

## 基本方針：購入処理を最優先
商品情報の収集と購入処理は、別々の処理系統として設計する。
購入処理の速度を商品情報収集によって低下させないことを最優先要件とする。

### A. 商品情報の収集・台帳管理
- 商品名、商品コード、シリーズコード、バリエーション、種類、サイズ、商品ページURLなどを台帳に保存する
- 事前に判明している情報は購入開始前に整理し、購入時に毎回調べ直さない
- 日本公式サイトの商品情報は、商品ページや商品一覧に情報が出現してから取得する
- 日本公式サイトに商品ページが出現する前提で、存在しないURLを事前に巡回し続けない
- 新商品・新バリエーションを発見した場合は、購入処理とは別に台帳へ追加・照合する
- 商品説明、画像など購入判定に不要な情報は、購入処理中に取得しない
- 収集処理は低優先度とし、購入処理中は停止または後回しにする
- USサイトの情報や在庫表示を日本公式サイトの情報・在庫の代わりに使用しない。USサイト由来の名称・画像などを参考にした場合も、日本公式サイトまたはユーザー提供情報で確認できるまでは確定情報として登録しない。

### B. 12時の購入処理
- 11:55までは商品監視を行わず、日本時間11:55に自動監視を開始する
- 12:00を公式補充時刻の目安として、日本公式サイト上で商品やリンクの出現を監視する
- 商品ページが12時まで存在しない場合があるため、事前に商品ページが存在する前提にしない
- 第1〜第3希望に指定した商品を最優先で検知する。事前の「確認済み」「購入ON」状態は検知・候補照合の条件にしない
- 商品コードが一覧カードに表示されない場合は、正規化した商品名の5文字以上の連続部分一致で商品ページ候補URLを特定する。短すぎる一般語の断片は誤検知防止のため使用しない
- 公開Shopify Product JSONを候補商品ごとに並列取得する。.js取得に失敗した候補だけ通常の商品ページHTMLを同一Handleで取得し、JSON-LD・ShopifyAnalytics.meta.product・application/json埋め込みデータを解析する。商品名・商品CD・handle・variant IDを厳密に確認した後、選択Variant自身のavailable=trueを確認できた候補だけを一括追加対象にする。available=falseは停止、available欠落・null・取得不能は要確認としてカート追加しない。SKU・optionは取得できた場合に診断ログへ記録するが必須条件にしない
- 一覧カードで複数の対象商品を検知した場合、商品ページへ個別遷移せず、候補URLから商品データを並列確認する
- 商品情報の記録・通知は非同期で行い、商品候補の照合・一括追加を待たせない
- 購入対象の照合に必要な情報だけを取得し、画像・長い説明文などは読み込まない
- 11:55:00以上・12:10:00未満はMutationObserverで商品カード・商品フォームに関係するDOM変化を検知し、変化時だけ商品一覧を走査する
- MAIN worldの読み取り専用ページブリッジはShopifyAnalytics.meta.product / meta.productとJSON scriptだけを確認し、SKU等の取得できた候補情報をContent Scriptへ送る。任意globalの総当たり・ページ関数呼び出し・非公開API通信は行わない
- ページ内データは発見ヒントのみ。variant ID・available・在庫表示を購入判断に使わず、購入時に公開Product JSONまたは同一HandleのHTML代替データで再検証する。SKU・optionは取得状況を記録するが必須条件にしない
- DOM MutationObserver・HTMLポーリング・ページ内データの候補は同じBackground候補統合へ渡し、SKU/URLで重複排除する。ページ内データが欠けても既存DOM/HTML方式を継続する
- 監視状態は初回読み込み後にstorage変更イベントでキャッシュを更新し、DOMスキャンごとのstorage読み込みを行わない
- MutationObserverで商品カード・商品フォームのDOM変化を即時検知し、変化時だけ現在のDOMを走査する
- 監視開始時刻は日本時間11:55:00、終了時刻は12:10:00（終了時刻を含まない）とし、公式トップページを開き、トップページHTMLと `/collections/all` の商品一覧HTMLをトップページのcontent scriptからそれぞれリクエスト開始時刻基準で約1秒間隔で取得して掲載タイミングを比較する。商品一覧の別タブでは独立した監視・購入検知を行わない。各ページの取得は同時に1件までとし、応答が1秒を超える場合は重複取得せず実際の間隔を延ばす
- Requests to one page never overlap. Timeouts and server errors slow the retries down to at most 30 s; for HTTP 429 see "HTTP 429 while monitoring"
- 商品一覧HTMLの比較用Ajax Product JSON診断は1商品だけ非同期で行い、HTML監視を待たせない。購入候補の照合はこれとは独立し、検知した各希望商品のProduct JSONを並列取得する
- カート投入・カート確認・チェックアウト処理中は監視用の定期通信を停止し、購入処理を優先する
- 監視のための定期的なページ全面再読み込みは行わない
- 商品ページへの個別遷移は行わず、監視中のトップページを維持したまま商品データを確認する。商品handle・商品名・variant IDが不一致または一意に特定できない場合はその候補を除外する。購入時は選択Variant自身のavailable=trueが確認できない候補を除外する
- 複数の希望商品が同じ検知時点で見つかった場合は、第1〜第3希望順に候補を並べ、商品データ照合は並列で行い、購入可能な候補をShopify Cart APIの1回の複数商品追加リクエストで投入する。後から出現する商品を待つ固定待機時間は設けない。カート追加リクエスト開始後に出現した商品は同じ注文へ自動追加しない
- コード不一致が明示された候補は除外する。未確認候補も5文字以上の部分一致で検知候補にするが、購入時は公開商品データで商品名・商品CD・variant IDを最終確認し、選択Variant自身のavailable=trueを確認できなければカートへ進まない。短い断片や商品名の類似度だけで購入しない

## Timing (configurable monitoring window)
The times in this specification (11:55 / 12:00 / 12:10 JST) are the defaults. The user can change the daily
window in the Control room under *Schedule*:
- **Start** (default 11:55 JST): monitoring begins; DOM changes on the top page are detected immediately and the
  top page HTML and the product list HTML are each re-checked conditionally about once per second (the JSON
  diagnostic is for comparison only). The daily start alarm and the scheduled full product data collection use
  this time.
- **Restock** (default 12:00 JST): the shop's restock time. Product JSON snapshots are captured only from this
  time until the end. The popup and the Control room count down to it.
- **End** (default 12:10 JST, exclusive): monitoring, purchase starts and the product data collection stop.

Rules, enforced by the background worker (`SET_MONITOR_WINDOW`, only from the extension's own pages):
start ≤ restock < end (at least 1 minute between restock and end), all within one JST day (no crossing
midnight), at most 60 minutes in total because the shop is polled about once per second. The window cannot be
changed while monitoring is live or a purchase is in progress. Changing it while today's run is armed but not
yet running keeps the run armed and moves its start alarm (starting immediately if the new window is already
open); a scheduled product data collection moves with the start time. Stored keys: `monitorStart`,
`replenishTime`, `monitorEnd` (`HH:MM`, JST); invalid stored values fall back to the default window as a whole.
Reaching a time alone never counts as "in stock".

**Hidden tabs.** Chrome slows timers of a hidden or fully covered tab down to one per minute (measured: after about
60 s). During the window the background worker therefore sends the monitoring tab a `MONITOR_TICK` message every
second; the tab uses it only while it is hidden. The limit of one request per page and second (on average) is unchanged:
a poll may start up to 100 ms early, but the following one still counts from the planned time. The PC
must stay awake.

## Wake-up alarm on this PC
The user may be asleep during the night-time window. A loud alarm plays on the PC through an offscreen
document (`offscreen-alarm.html`, `chrome.offscreen` reason `AUDIO_PLAYBACK`) and loops until the user presses
"I'm awake" (popup, Control room or the system notification), dismisses the notification, or the time limit
(default 15 minutes, 1–60) ends. Settings live in the Control room under *Notifications* (`wakeAlarmSettings`):
on by default, volume 10–100 %, and four triggers, all on by default:
- **Priority product in stock:** a priority product is shown as available on the shop page by an exact match
  (its own code or Variant ID; also in detection-only test mode), or the shop's product data lists the exact
  Variant ID of a priority slot as available (stock check or cart add). A parent product card (e.g. "Z001" for
  slot Z001-1) that reads "available" does not ring by itself, because any other variant may be the one in stock.
- **A purchase starts:** rings immediately when the product data has confirmed the stock, right before the cart add is
  sent (trigger "Priority product in stock"), at the latest with the checkout request (trigger "Checkout open"). Once
  per purchase (key `purchase|<start time>`). The purchase never waits for the alarm.
- **Checkout open:** checkout reached, and checkout ready to pay.
- **Purchase stopped and needs you:** any automatic safety stop (not a failure the user records by hand).
- **Monitoring failed:** the watchdog gave up, or monitoring was stopped because of the shop's responses.

Each reason rings at most once per JST day, so an acknowledged alarm does not return for the same reason; a new
reason (e.g. checkout after in-stock) rings again. The alarm only plays sound; it never buys, adds to the cart or
changes the purchase flow. The test button rings for 20 s even when the alarm is off. State: `wakeAlarmState`.
The PC must be awake, unmuted and have its speakers on; the extension cannot change the system volume.

## Popup and Control room
- `describeBoard` (`board-state-utils.js`) decides the state once for both pages: `word` is the stable key, `title` the text
  shown, `look` the colour field, `mood` the mascot's face. Colour and mascot never carry information the text lacks.
- Arm and disarm are available on both pages and send the same messages. Unlocking a purchase and recording an order
  outcome stay in the popup, next to the products they are about.
- The ready check (products, shop tab, alarm) is a hint. It never blocks arming.
- Questions use `ui-dialog.js` instead of the browser's own dialogs. Escape and *Cancel* always mean "no".
- Changing, clearing, reordering or filling a priority slot from the catalog disarms today's run, as before.
- Exports only read, so they wait just for a running monitoring window or purchase. Restoring a backup also needs a
  disarmed run, no open checkout and no unconfirmed cart add. A finished or stopped purchase blocks neither.
- Product pictures are only loaded from the official image addresses.

## Interface language

- `uiLanguage` in `chrome.storage.local` is `en` or `ja`. If it is missing, the background sets it once: `ja` when the
  browser's interface language is Japanese, otherwise `en`. An existing value is never overwritten, also not by
  updates, restarts or another browser language. The user changes it at the bottom of the Control room's side bar.
- English is the source language. Code, storage, run history, logs and exports contain English only; `extension/i18n.js`
  translates a text when it is shown (pages, badge, notifications, Discord), so a translation never influences the
  purchase and stored events follow a later change of the language. Shop data is not translated.
- `extension/i18n-ja.js` maps English texts to Japanese (`{0}` any text, `{#0}` a number). A text without an entry is
  shown in English. `scripts/test-i18n.mjs` and `scripts/test-i18n-e2e.mjs` report missing entries.
- Deliberately English: the raw communication log under *Runs → Diagnostics*, and exported files.

## Take over by hand
The status badge on the shop page shows *Take over* during the monitoring window, during a purchase and while the
alarm rings (`TAKE_OVER_PURCHASE`, only from the shop page's main frame and only for a real click).
- The alarm stops and stays silent until the purchase is unlocked.
- Before the checkout request: running product checks are aborted and the purchase is stopped, without automatic
  re-checks. A cart add that was already sent cannot be taken back; its lock stays, so the user checks the cart.
- From the checkout request on: nothing is cancelled. Checkout or queue keeps loading and is only watched.
- Without a purchase: a stopped session (`mode: "take-over"`) keeps the bot from buying in parallel.
- The watchdog does not reload that tab. The bot buys again only after *Unlock* in the extension.
The button can only stop the bot. Starting and unlocking stay in the extension's own pages.

**Animations.** Motion shows a change or real activity; it never delays a click or the wake-up alarm, and the system setting
"reduce motion" turns all of it off. A click closes the badge to a round bubble and opens it again. The badge's pulse stands for a successful shop check and stops when checks stop. Apart from
that click and a changed text, the badge moves only `transform` and `opacity`, which the browser animates beside the page's own work. `popup.js` rebuilds its
lists on every storage change, so `extension/motion.js` compares old and new entries and animates only what changed.

## 処理優先順位・速度要件
1. 購入処理を最優先とし、商品情報収集処理より先に実行する。事前照合の完了を待たず、希望商品を検知したら商品JSONを並列取得して確認する
2. 購入処理中は、商品情報の追加調査・画像取得・説明文取得・台帳の重い再構築を行わない
3. 既存台帳をメモリ等からすぐ参照できる構造にし、購入時の検索・照合を軽量化する
4. 新商品の詳細情報収集は購入処理が終了または待機状態になってから行う
5. 購入処理に必要な最小限のページ確認を除き、無関係なタブやページを大量に開かない
6. 監視間隔はサイトの利用規約・負荷・制限に配慮して設定し、過度な高頻度アクセスを行わない
7. 購入速度を優先するが、商品コードやバリエーションの確認を省略して誤購入することは避ける

## 購入フロー
1. 日本公式サイトで商品または商品リンクの出現を検知
2. 商品コード・バリエーションを台帳と最小限照合
3. 商品名・商品CD・URL・Variant IDを照合し、選択Variantのavailable=trueを確認する
4. 対象商品のカート投入を補助
5. カート全体の照合に成功したら、拡張機能独自の追加確認画面を挟まず公式チェックアウトへ移動
6. 注文内容・配送先・送料・合計金額は公式チェックアウトの表示で確認
7. 最終注文確定・決済操作はユーザー本人が公式画面で実行
8. 注文完了画面と注文番号を確認して完了扱い

カート投入だけでは商品確保・購入完了とみなさない。自動操作の範囲は、サイトの通常画面での正規操作に限定し、最終注文確定・決済はユーザー操作とする。

### 実装済みの購入制御
- 候補ごとに優先順位を設定できる
- 第1〜第3希望に指定された候補を一括購入対象にする。未確認・購入OFFでも検知を止めず、公開商品データで最終確認する
- 親シリーズページのコードと子バリエーションコードを照合する
- 商品詳細ページへ個別遷移せず、候補の商品JSONを並列照合して一括追加する
- 親シリーズから購入する場合は、希望バリエーションに対応する子商品コード・登録variant IDまたは公式URLのvariant IDを確認する。SKU・optionは取得できた場合のみ補助情報として記録する
- 公開商品データ内の商品名・商品CD・variant IDを再確認し、選択Variant自身のavailable=trueを確認する。SKU・optionは取得状況を記録する
- variant IDを商品JSON内で一意に確認できない場合はカート投入せず停止する
- バリエーション名が取得できた場合は診断ログに記録するが、variant IDが一致していれば購入可否の必須条件にしない
- 一括追加リクエスト後、公式カートJSONを再取得し、希望した全商品が各1個だけ存在する場合のみチェックアウトへ進む
- 一括追加POSTの応答が不明な場合は再送せず、公式カートを読み直して全商品を照合する
- 同一検知時点で候補化できた商品だけを1回の一括追加リクエストに含め、追加リクエスト後に別商品を自動追加しない
- カート全体の照合後は追加確認画面を挟まず公式チェックアウトへ移動し、注文確定・決済はユーザーが公式画面で行う
- 注文完了画面をユーザーが確認した後、任意の注文番号をローカルに記録できる
- Recording an order result does not release the purchase lock on the same JST day, so nothing is bought twice.
  Arming or starting a later day's run clears a session from an earlier day (at least 1 hour old). An unconfirmed
  cart add (`cartAddAttemptLock`) is never cleared automatically, also not on later days.
- Closing the shop tab during a purchase ends the session as "stopped" and asks the user to check the cart. A
  session that is still "in progress" although its tab is gone, left the checkout or has been silent for 90 s can
  be unlocked by the user. A product check that is silent for 90 s before any cart add is ended and repeated.
- 購入ロック解除時には、ユーザーにカート状態の確認を促す

## 商品データの照合
### Speed from detection to checkout
- A product that is new on `/collections/all`, or no longer sold out there, is reported at once together with the latest home
  page result. Every other change waits up to 650 ms so that both pages are combined into one batch.
- The product data request started at detection is used for the purchase, also when the card showed only the parent code
  (Z001) and the selected variant is Z001-1. The Handle must be identical and the Variant ID is checked as always.
- After a confirmed cart add the cart is read back immediately, while the result is being saved. Checkout still opens only after
  the whole cart was verified. After an unclear cart add response the cart is read later, as before.

- **Restock burst:** during the first minute after the restock time the shop's product data list
  (`/collections/all/products.json`) is requested every 0.5 s, the page `/collections/all` every 1.5 s and the home page every
  5 s, each still one request at a time. That is about 2.9 requests per second instead of 2. In the user's browser the shop
  answered 2.94 per second for 30 s and 2.19 per second for 60 s without a refusal (2026-12-27, evening). Before that, the shop
  had answered a command-line client with HTTP 429 and `Retry-After: 60`; such a pause would cost more than the burst gains. A product shown only on
  the home page may be found up to 5 s later in this minute.
- **Product data list:** answers in about 0.21 s instead of 0.46 s. It is used only to notice stock earlier: a newly buyable product
  goes through the same strict checks as one from the page. It never reports "sold out", so an outdated answer hides nothing.
  Whether it shows a restock as early as the page is unknown; the log source `stock-race` records which list was first
  (`firstPageType`, `behindFirstMs`). After two failed answers in a row it is left out until the page reloads, and the page is
  requested every 0.5 s instead. HTTP 401, 403 and 430 stop monitoring as for the pages.
- After an HTTP 429 the burst is over for that page load. The watchdog counts answers from both pages. In a hidden or covered tab, where Chrome runs timers only once per second, the
  background worker does the waiting (`BURST_WAIT`), so the pace is the same.
- The read-only cart pre-check starts at the detection, together with the product data. The purchase uses the answer only when it
  is successful and newer than the detection; otherwise the cart is read again.
- Log writes wait from the start of a purchase until checkout is requested or the purchase stops, at most 3 s. Entries that
  arrive during a write are saved together. Every write rewrites the whole log, which slowed down the purchase's own writes.
- `scripts/benchmark-restock-to-checkout.mjs` measures restock → checkout request in the fixture shop with the answer times of
  2026-12-27. Mean of 8 rounds on 2026-12-27: 2550 ms (commit 0e54de3a), 1454 ms now, 548 ms with direct buy.
  With a data list that shows the restock 5 s late (`DATA_LIST_LAG=5000`) it is 2497 ms, against 1701 ms before the data list was added.

**HTTP 429 while monitoring.** All requests pause together for `Retry-After`, at least 5, 10, 20, 40, then 60 s. If the shop asks
for more than 60 s, monitoring stops with a message. HTTP 401, 403, 404 and 430 still stop at once.

### Direct buy (optional, off by default)
Switch in Control room → Advanced (`directBuyEnabled`), requested by the user on 2026-12-27 as an explicit exception to
"verified cart only".
- Unchanged: product data, strict identity, stock, the empty-cart pre-check, the queue, and payment by the user.
- Different: instead of `cart/add.js`, the cart read-back and `/checkout`, the tab opens Shopify's cart permalink
  `/cart/<variant>:1[,<variant>:1]`. The contents of checkout are not verified; the alarm text says so.
- The session goes to `checkout-opening` before the navigation and counts as sent, so it is never repeated automatically.
- If the shop answers with `/cart`, the normal cart check runs once and only a matching cart continues to checkout.
- Not known yet: whether this shop accepts the permalink during a restock, and how much time it saves there.

### Parent product cards and sold-out re-checks
- A listing card often shows only the parent code (e.g. `Z001`) and links to one default variant
  (`?variant=…`, e.g. Z001-4). That link says nothing about the selected variant, so a parent-code match is no
  longer rejected because of it. The card's Variant ID and variant name are never adopted for a parent match; the
  product data pre-check decides by the registered Variant ID of the slot (strict matching is unchanged).
- A card that shows the selected code itself with a *different* Variant ID is an identity conflict: never matched,
  written once to the communication log ("Not matched").
- If the pre-check finds every selected variant sold out and nothing was sent to the cart, the stop is quiet (no
  browser notification, Discord message or wake alarm) and not final: the background re-checks the same variants
  with fresh product data every 3 s (`SOLD_OUT_RECHECK_MS`) until the monitoring window ends, the run is disarmed,
  or a cart-add lock exists. Re-checks do not use up the retry budget for other pre-check failures. The popup shows
  "WATCHING". The 3 s pause is a choice, not measured against the shop's rate limits; one product data request per
  selected sold-out product per pause.

- Temporary failures before any cart add (product data or cart pre-check unavailable, stock unknown) are not final
  either: they are re-checked after 6, 12, 24 and then every 30 s. The third failure in a row is reported once.
  HTTP 429 and identity mismatches are never re-checked automatically.
- A re-check covers every selected product that is still open in this run, including products that appeared while
  another one was being checked, and it follows the monitoring to a new shop tab.

- 複数のシリーズ・テクスチャで同じ商品名が使われる場合があるため、商品名だけで同一商品と判断しない
- シリーズコードと子バリエーションコードを区別する
- 商品コード、バリエーション名、テクスチャ、サイズの対応が事前に不明でも希望商品として検知する。ただしProduct JSONまたはHTML代替データ上で登録variant IDまたは公式URLのvariant IDを確認できなければカートへ進まない
- 公式情報とユーザー提供情報に不一致がある場合は「要確認」として保持し、コード不一致が明示された候補のみ自動候補から除外する。最終的なカート投入は公式Product JSON、または.js失敗時の通常商品ページHTMLによる一致確認後に限る
- 日本公式サイトのProduct JSON、または.js取得失敗時の通常商品ページHTMLで商品名・商品CD・handle・variant IDを確認し、選択Variant自身のavailable=trueを確認できた商品だけを購入対象とする。SKU・optionは取得状況を別途記録する。

## Shopify Ajax Cart APIの採用仕様

- 公式仕様: https://shopify.dev/docs/api/ajax/reference/cart
- `POST /{locale}/cart/add.js` の `items` 配列に複数のvariant IDとquantityをまとめて送る。
- 候補ごとのProduct JSON照合は並列化し、同じ商品ハンドルは1回だけ取得して結果を共有する。
- 購入前の読み取り通信（カート事前確認・商品JSON取得）は親AbortSignalで管理する。カート事前確認が失敗・タイムアウトした場合は並行中の商品JSON取得も中断し、不要な通信を残さない。
- 商品JSONの個別取得失敗はその候補だけを除外し、他候補の照合は継続する。個別タイムアウトも他候補へ波及させない。
- カート追加POST開始前の失敗では残存する事前確認通信を中断する。POST開始後は中断・再送せず、応答不明でも公式カートを読み直して全体照合する。
- 追加対象は商品名・商品CD・handle・variant IDが確認でき、選択Variant自身のavailable=trueを確認できた候補。available=falseは停止、在庫不明は要確認として追加しない。SKU・optionは取得状況を記録し、1商品につきquantity=1。
- 追加前に既存カートが空であることを確認し、既存商品を削除・上書きしない。
- 追加リクエストの応答が不明でもPOSTを再送しない。公式カートを読み直し、全商品が正しい数量で揃っている場合だけ次へ進む。
- カートへの追加は注文確定でも在庫確保の保証でもない。チェックアウト中に在庫状況が変わる可能性があるため、注文確定・決済はユーザー本人が行う。

## 安全要件
- Bot対策、待機列、購入制限、CAPTCHA、アクセス制限を回避しない
- 非公開APIや未確認エンドポイントを推測で使わない。Shopify公式の公開Ajax Product JSONを優先し、取得失敗時のみ同一Handleの通常商品ページHTMLを読み取り専用で解析する。Cart APIは公式の公開Ajax Cart APIを使用し、商品名・商品CD・handle・variant IDが確認でき、選択Variant自身のavailable=trueを確認できた候補だけを一括追加する。在庫なし・不明は追加しない。SKU・optionは診断情報として扱う
- 公式サイトの通常画面と正規操作を利用
- 過度な高頻度アクセスを避ける
- 決済・最終注文確定ボタンは自動操作しない。公式チェックアウト上の最終確認はユーザー操作とする
- 注文処理中・完了状態を管理し、重複注文を防ぐ

## 技術上の留意点
- MV3 Service Workerは停止・再起動されるため常時稼働を前提にしない
- 監視状態・タブ状態の保存方法を設計する
- DOMによる商品出現検知とShopify Product JSONのSKU・バリエーション・在庫データを併用し、実ストアでの応答形式は実機検証する
- サーバー応答、在庫ロック、決済、待機列は拡張機能側で制御できない
- 一括カート追加はリクエスト回数を減らすが、在庫確保・注文成立・購入完了を保証しない。商品データ照合中に在庫が変わる可能性もある

## 開発ステップ
1. 拡張機能の土台・商品データ構造
2. 商品台帳の読み込みと高速照合
3. 日本公式サイトの商品出現検知
4. 公式Product JSONとの照合
5. 在庫表示の調査と適切な監視
6. 在庫検知通知
7. カート投入補助
8. チェックアウト画面への移動・入力補助
9. エラー・購入不可・重複注文対策
10. 商品情報収集処理の独立実装と低優先度実行
11. テストと改善

## 未確定事項
- 12時前の日本公式サイトの商品一覧に、商品画像・商品名・リンクが表示されるか
- 12時の商品出現を検知できるページ・DOMの構造
- 公式Product JSONの在庫観測値と実Cart API応答の診断比較
- 商品コードと販売バリエーションの対応
- 公式サイトの購入制限・待機列の挙動
- 適切な監視間隔と利用規約上の許容範囲
## 動的variant ID照合・学習

- カタログにvariant IDがない場合も、検知した日本公式商品ページのハンドルとShopify公開Product JSONのhandleが完全一致することを確認する。
- 商品名はカタログとの正規化比較を行い、登録Variant IDまたは日本公式URLのVariant IDがある場合はJSON内で完全一致させる。過去に学習したIDは補助情報として扱い、毎回Product JSONで再検証する。
- 登録Variant ID・公式URLのVariant IDがある場合はIDを優先する。SKU・variant title/optionsの欠落や不一致だけでは停止しない。ただし、公式商品コードやVariant子コードなどの強い識別情報が登録情報と矛盾する場合は停止する。
- Variant IDが未登録の場合は、商品名・Handle・商品コードを確認したうえで、公式Variant title/options内の子商品コードが一意に一致する場合、商品コードと完全一致するSKUが1件の場合、登録済みの完全なオプション組が一意に一致する場合、Product JSONのVariantが1件だけの場合の順に特定を試みる。
- SKUと完全オプション組が別Variantを示す場合、複数SKU・複数オプションなどで一意に特定できない場合は停止する。Variant title/optionsの単なる類似一致では選択しない。
- 商品識別結果は matched / failed / ambiguous に分け、購入可否は別に判定する。商品ハンドル・商品名・商品CD・variant IDが確認できない候補、またはvariant IDが一意でない候補はカート追加しない。在庫ありを検知した商品だけを購入候補にし、在庫検知後に新規取得したProduct JSONで選択Variant自身の`available === true`を確認する。検知前の先読みcache・in-flight応答は購入判断に再利用しない。取得失敗・available欠落・null・照合不明は一括処理を停止し、最新情報で売り切れと確認できた商品だけを候補から除外する。5秒の経過だけでは取得済み情報を失効させない。SKU・option欠落だけでは停止しない。
- 学習済みマッピングは chrome.storage.local.variantMappings に商品コード、handle、商品名、取得できたSKU、variant ID、取得できたバリエーション名、照合根拠、観測日時とともに保存する。これはパッケージ内 catalog.json を書き換えるものではなく、ユーザー端末上の補助台帳。
- 保存はProduct JSONの照合だけでは行わず、公式カート全体のvariant ID・商品名・数量が一致した後に限定する。SKU・optionは取得できた場合のみ補助情報として保存する。
- 注文確定や決済は行わず、既存の公式チェックアウト上の本人確認・注文確定フローは変更しない。


## コード構成・通信責務

- `background.js`: 監視所有権、候補統合、購入セッション、カート全体照合などの状態管理。
- `content.js`: ページDOM監視、公式ページの読み取り、購入前照合とCart API呼び出し。購入フローの実行文脈を同じタブに保つ。
- `page-bridge.js` / `page-state-utils.js`: MAIN worldからの読み取り専用ヒント取得と安全な候補正規化。
- `purchase-network-utils.js`: 購入前の並行読み取り通信に対するAbortSignal連携のみを担当。
- `thumbnail-utils.js` / `backup-utils.js`: 画像処理・ローカルデータ移行。購入フローから独立。

現状の分割は実行コンテキストと責務に沿っており、今回の監査では購入処理全体を別ファイルへ移す大規模リファクタリングは行わない。購入処理はDOM・location・Chrome messagingと密接に結び付いているため、単純移動は回帰リスクが高い。純粋な通信キャンセル補助だけを小さな独立モジュールに分離し、モックテストで境界を固定する。

## ローカルバックアップ・Gitカタログ反映

### 保存先の役割
- extension/catalog.json はGitで管理する共通の商品マスター。商品コード・名称・手触り・確認状態・明示的なparentCodeなどを保持する。
- chrome.storage.local はPCごとの動的データ。候補、発見商品、画像ライブラリ、画像URL、希望枠、variantMappings、ログ、計測値、設定を保持する。
- バックアップJSONは chrome.storage.local のデータを移行するためのファイルであり、Gitの商品マスターとは別物とする。

### バックアップ仕様
- フォーマット名 mellojoy-quick-purchase-backup、schemaVersion 1。
- 全local storageキーをJSONに含め、将来追加されたキーも可能な範囲で保持する。
- ファイル出力・復元は監視停止かつ購入セッションidleのときだけ許可する。
- 復元前に形式・バージョン・データ構造・ファイルサイズを検証し、検証に失敗した場合はstorageを書き換えない。
- 復元は既存データとのマージ方式。配列はcode/idなどの安定キーで重複排除し、同一レコードはバックアップ側の値で復元する。現在PCにしかないレコードは保持する。希望枠はバックアップ側に有効な設定がある場合のみ復元する。
- 復元後は enabled=false、dailyConfirmedDate=""、monitorOwnerTabId=null、purchaseSession.status="idle" に固定する。
- 8MBを超えるバックアップは出力・復元を拒否する。ログは既存上限（通信ログ100件、計測5000件）を維持する。
- データはローカルファイルとして扱い、外部サーバー・GitHubへ自動送信しない。

### Gitカタログ反映候補
- 正式カタログを読み込み、現在の candidates から正式カタログに存在しない有効な商品コードのみ候補化する。
- 既存コードは上書きせず、商品コード形式・商品名を検証し、明示的なparentCodeだけを保持する。
- 追加候補は enabledForPurchase=false とし、希望枠・注文履歴・個人設定・画像ライブラリ・variantMappingsはGit商品マスターへ混入させない。
- JSONとMarkdownをローカル出力し、差分確認後にGitへ反映する。拡張機能からGitHubへ自動pushはしない。
- 購入処理のコードパス、監視タイマー、商品検知、Product JSON、Cart APIには接続しない。


## Product JSON取得履歴の保存

- 監視中に正午以降、トップページまたは商品一覧で初めて検知した公式商品について、公開Shopify Product JSONを読み取り専用で取得する。
- 1タブあたり同時2件・監視1回あたり最大20商品に制限し、5秒でタイムアウトする。検知のみモードでは取得しない。
- 商品ID、handle、商品名、価格、在庫、variant ID・SKU・option・価格・availability、画像URL、取得日時を必要最小限で保存する。商品説明全文などは保存しない。
- 保存はchrome.storage.localのproductJsonSnapshotsに行い、同一handleごとに最大3世代、最大250商品、全体3MB、1商品32KBを上限とする。
- 全データバックアップ・復元に含め、別PCの同一handle履歴はfingerprintで重複排除して統合する。ポップアップからJSON出力できる。
- 取得履歴は調査・差分比較専用であり、購入許可・在庫判定・Variant選択には使用しない。購入時は従来どおり最新の公式Product JSONを再取得し、厳密照合する。
- 保存通信は監視所有タブからのメッセージに限定し、監視時間外・所有権喪失後の保存を拒否する。


## 通常商品ページHTMLフォールバック

- 購入時のAjax Product JSON（.js）取得が失敗した場合だけ、同じHandleの日本公式商品ページHTMLをGETする。通常の成功経路ではHTMLを追加取得せず、ページ遷移もしない。
- 解析対象はJSON-LD（Product / ProductGroup / Offer）、ShopifyAnalytics.meta.product、application/json形式の埋め込み商品データ。取得元のオリジンとHandleを検証し、別商品へのリダイレクトは拒否する。
- HTML内でVariant IDが見つからない場合も商品名等の観測データは比較用に保存するが、Variant IDを推測・補完せず購入照合を停止する。複数Variantが曖昧な場合も既存の厳格ルールで停止する。
- HTML取得結果はProduct JSONスナップショットとHandle・商品名・Product ID・Variant IDを比較し、「両方に存在」「HTML未取得（JSONのみ記録）」「HTMLのみ（一括JSON一覧に未収録）」「内容不一致」を記録する。購入時に既存の一括JSONと内容が食い違う場合は停止する。HTML取得は.js失敗時の代替経路であり、購入可否の独立した許可根拠にはしない。
- HTML取得結果と比較データはローカル保存・バックアップ・JSON出力の対象。追加の定期HTMLポーリングや全商品ページ一括取得は行わず、購入処理中の保存は非同期で行う。

## 全商品Product JSON収集・購入候補監査

- ポップアップから当日分の収集を予約すると、11:55（日本時間）にService Workerが公式ストアの公開一覧 `/products.json?limit=250&page=N` を読み取り専用で取得する。11:55〜12:10の範囲で最大10ページ、ページ間隔350msとし、HTTPエラー・429等では自動再試行しない。
- 収集処理は監視所有タブや購入処理に依存せず、公式ドメインの公開JSONだけを取得する。カートAPI・商品追加・チェックアウト・注文・決済には一切アクセスしない。
- 取得した全商品の件数を記録し、カタログ候補に一致した商品JSONだけを既存スナップショットへ保存する。これにより候補100件を超える公開商品があっても、無関係な商品で保存枠を消費しにくくする。収集履歴はバックアップ・復元・JSON出力の対象となり、購入フローの許可判定やVariant選択には使用しない。
- 「購入候補を照合」は正式カタログの親シリーズ行を除いた候補を、保存済みProduct JSONと照合する。商品名・商品CD・登録Variant ID・完全一致SKU・単一Variantのみ採用する既存の厳格ルールを使い、曖昧な複数Variantは「要確認」とする。
- 監査結果は「進行可能・要確認・停止」で保存し、JSON/CSVに出力する。収集が完了していない場合、Product JSONが見つからない候補は「停止」と断定せず「要確認」にする。「進行可能」は商品・Variantを一意に識別でき、選択Variant自身のavailable=trueを確認できた状態を示す。実際の購入成功・在庫確保を保証しない。
- 実際の購入フローは従来どおり購入優先枠と当日のBot作動確定に従って別途動作する。全商品JSON収集が購入対象・優先枠・監視設定を変更することはない。

## Slow checkout, queue pages and checkout recordings

**Waiting for checkout.** 30 s after the checkout request the bot looks at the shop tab, and again every 30 s:
- the page is still loading: wait, up to 3 minutes;
- a page that is not a normal shop page is open (queue, checkout, another host): wait, up to 45 minutes;
- nothing is loading, the shop went back to the cart, or the page failed to load: safety stop as before.
The user was already woken up when the purchase started; the first wait only adds a notification.

**The checkout tab is never reloaded.** From the checkout request until the purchase is unlocked, the watchdog and a
new monitoring start leave that tab alone; monitoring continues in a second, background tab. Before 2026-12-23 the
watchdog reloaded the tab right after the 30 s stop, which cancelled a checkout or queue that was still loading.

**Queue address.** A queue is also recognised outside `/checkout`, on any path that is not a known shop page. There
only the queue is reported, never an arrival at checkout. The shop's real queue address is not known yet; the
recordings are meant to show it.

**While waiting in the queue.** The queue page (`/checkouts/…/throttle`, seen 2026-12-27) shows an estimated wait and says
that the cart is not reserved. The bot reads the estimate and whether the cart is available, partly sold out or sold out,
and shows both in the popup and on the shop badge. Changes to sold out, or back to available, go to the run log,
the notifications and Discord (category *queue*), without a wake alarm. The bot stays in the queue: a sold-out page can turn
back into a waiting page. Only the Japanese wording is confirmed; the English one is a guess.

**Checkout recorder** (`checkout-recorder*.js`, on by default, switch in Control room → Data).
- Starts with a cart add, or by hand, for that shop tab and tabs it opens; ends after 90 minutes or when the tab closes.
- Stores page HTML (including shadow DOM), forms, fields, buttons, frames, request addresses and timing, clicks,
  navigations and the purchase session's states. The home page is recorded as events only.
- Passive: sends nothing to the shop, clicks nothing, bypasses nothing. Payment providers' pages cannot be read; only
  their address is noted.
- Removed before saving: field values, e-mail, phone, postal code, address blocks, card endings, ids and tokens in
  addresses, script contents (JSON keeps keys and types). On order and account pages only headings, labels and
  buttons keep their text. A name in an unexpected place can slip through, so review an export before sharing it.
- Kept in the extension's own IndexedDB on this PC: the last 8 recordings, 60 MB each. Not part of the full backup.

**Sample checkout** (`checkout-sample*.js`, on by default, switch in Control room → Data). Records the way to checkout once
with any available product, without waiting for a priority product.
- Runs in a private (Incognito) window with its own cart and session, because the priority purchase stops when the normal
  cart is not empty. It needs the user's "Allow in Incognito"; without it nothing starts. The user is not signed in there.
- Only during an armed run's window, not in detection-only mode. Never uses a product with a priority slot, and waits while a
  priority purchase is on its way to checkout. A sample already in progress keeps going beside it.
- Product data, an empty private cart and the exact Variant ID in the cart are checked; one cart add, never repeated. Then the
  cart and checkout open. It fills in, clicks and submits nothing there, and passes no queue or access check.
- Shares no purchase session, cart-add lock or alarm with the priority purchase and has its own recording. Both use the same
  internet connection, so the shop's rate limits count them together.
- Done after reaching checkout, a queue or a sign-in page ("Record another sample" repeats it). At most 3 attempts a day;
  HTTP 401, 403, 429 or 430 ends them for that day. Failed samples are deleted and their window is closed.
- Private windows take no part in monitoring: the bot, the status badge and the checkout reporting stay off there.
