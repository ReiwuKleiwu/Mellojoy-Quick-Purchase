# review-upload 既存追跡ファイル棚卸し（2026-12-09）

## Checkout診断ログの追跡確認（2026-12-10）

- 現在の `review-upload/` データファイル9件を読み取り専用でパターンスキャンした。Checkout pathnameを含む値は、`mellojoy-full-backup-2026-12-10T03-25-36-871Z.json` の `data.checkoutProgressDiagnostics[1].senderRoute` と `[2].senderRoute` の2件だけで検出した。
- 旧値はCheckout pathnameを含むため、アクセスセッション識別情報である可能性がある。生値はこの文書にも転記していない。query、fragment、明示的なtoken/session queryは検出されなかった。
- 旧バックアップ・ログは削除・書換え・再出力していない。更新コードではCheckout診断にhost/route分類だけを保存し、pathnameを保持しない。
- このスキャンは現在の作業コピーの9ファイルだけが対象。Git履歴、Chrome Storageの稼働プロファイル、別PCコピーは確認していない。削除・追跡解除・履歴変更の可否は、PC別バックアップと復元確認後に判断する。

## 目的と保全方針

AUD-002に伴い、Gitで既に追跡されている `review-upload/` の現状を調査した記録。これは**ファイルの削除・追跡解除・Git履歴変更を許可するものではない**。

この調査からユーザーのPC上のローカルコピー、バックアップの別保管状況、Git cloneの数、アクセス権を確認することはできない。したがって既存ファイルは現時点でそのまま保持し、ユーザーがローカル保管を確認するまで `git rm` / force push / 履歴書き換えを行わない。

## 現在のGit追跡ファイル

Git tree上のblobサイズとSHAを記録。合計は10,099,980 bytes（約9.63 MiB、十進表記約10.10 MB）。

| ファイル | Git blob bytes | Blob SHA | 内容・用途 |
|---|---:|---|---|
| `review-upload/README.md` | 2,616 | `faf9fb1525ac4c9c60e709f9199d7957247f5b50` | ローカル一時領域と安全な共有手順 |
| `review-upload/mellojoy-full-backup-2026-12-09T04-43-44-738Z.json` | 4,003,989 | `3fc4e8670cb20af8ffdc57030a0f6453b6484c5e` | 拡張機能の全データバックアップ |
| `review-upload/mellojoy-performance-2026-12-09T03-20-19-261Z.json` | 3,669,551 | `b332527ffbefa6f10be91030e280f080032e98c1` | 性能計測イベントJSON |
| `review-upload/mellojoy-performance-2026-12-09T03-20-22-078Z.csv` | 2,343,211 | `9c13443e294429adc877c3ec71eae16fc6feba81` | 性能計測イベントCSV |
| `review-upload/mellojoy-product-json-snapshots-2026-12-09.json` | 80,613 | `be7107533961e462b58c3fc58e1c286215f801f8` | 商品Product JSONスナップショット |

## 内容の構造的な確認

### 全データバックアップ

- Backup format: `mellojoy-quick-purchase-backup`、schemaVersion 1。
- 商品候補112件、優先枠3件、商品シリーズ9件。
- performanceMetrics 2,664件、criticalPerformanceMetrics 1,073件。
- productJsonSnapshots 16件。
- このバックアップ内ではdiscoveredProducts 0件、communicationLogs 0件、imageLibrary 0件、variantMappings 0件。
- 購入セッションはstatusフィールドのみの状態。
- 商品候補、優先枠、検知・性能ログなど、利用者の拡張機能環境に結び付く状態を含む。公開用fixtureとして扱わない。

### 性能ログJSON / CSV

- JSON 3,737レコード、CSV 3,737データ行。
- 商品コード・商品名・商品URL・ページURL・在庫状態・検知時刻・処理時間・通信量・カート診断列などを含む。
- CSVは80列。ログは購入処理の診断に有用だが、商品名・商品URL・利用時刻等の行動情報を含むため、生データのまま公開・再commitしない。

### Product JSONスナップショット

- 16商品、26バージョン。
- 商品Handle / ID / タイトル、Variant ID・SKU・options・availability・価格・画像URL等を含む商品情報。
- 個人アカウント情報を目的としたデータではないが、サイト固有の取得データであり、恒久fixture化する場合は必要最小限に絞る。

## 限定的な秘密情報パターンスキャン

現行blob本文に対し、次の単純パターンを自動走査した。

- Discord Webhook URL形式
- Bearer token形式
- Cookie / session / auth token等の代表的なキー名と値形式
- メールアドレス形式
- authorization / password / secret / token / webhook等の列名・キー名

この走査では明白なWebhook URL・Bearer token・メールアドレス・認証情報フィールドは検出されなかった。

**これは機密情報が存在しないことの保証ではない。** 単純な正規表現では未知形式の秘密、エンコード済み値、自由記述内の個人情報、過去のGit履歴にのみ存在する情報を保証できない。人手での全値レビューやGit履歴全体のsecret scanも未実施。Private repositoryであっても、Git履歴・clone・権限を持つ利用者に複製され得る。

## 容量・運用上の評価

- review-uploadは現在10,099,980 bytesで、監査時点のリポジトリ約11.2 MBの約90%を占めていた。
- 大容量の主因はバックアップ内のperformanceMetrics系データと、同じイベント群を含む独立JSON / CSVログ。
- `.gitignore` は今後追加される未追跡ファイルを防ぐが、既存追跡ファイルは除外しない。PR #135では既存ファイルを維持している。
- 既存ファイルを追跡解除しても、過去コミットのGit objectは履歴書き換えをしない限り残る。したがって現在のcloneサイズを直ちに小さくする効果は限定的。
- Git履歴から完全除去する場合は、全clone・fork・バックアップへの影響、ユーザーのローカルファイル保全、秘密情報の失効／再発行、force push後の再clone手順を含む別計画が必要。

## 次の判断に必要な確認

ユーザーに、少なくとも次の2点を確認するまでは既存ファイルを変更しない。

1. 上記4つのデータファイル（全データバックアップ、性能JSON、性能CSV、Product JSON snapshots）がPC上の安全な場所に別途保存され、GitHub側を追跡解除しても困らないか。
2. 既存のGitHub履歴・cloneに残ることを許容するか。それとも履歴からの除去まで必要か。

ローカル保存が確認できた後も、まずは通常の追跡解除だけを別PRで提案する。履歴書き換えは必要性・影響を説明し、明示的な合意がある場合に限り別途扱う。

## Git履歴上の追跡状況

GitHubのpath別commit履歴を確認したところ、上記4データファイルはそれぞれ1回の追加commitで登録されており、同一pathの過去版は現時点で確認されなかった（全データバックアップは `e152cb9b684e`、性能JSON / CSV / Product JSON snapshotsは `2f155c362f82`）。ただし、これは各ファイルのpath履歴に関する結果であり、blobが他のpathや別commitに複製されていないこと、秘密情報が他のリポジトリ履歴に存在しないことを保証しない。現行ファイルを追跡解除しても、これらの追加commitのGit objectは履歴に残る。
