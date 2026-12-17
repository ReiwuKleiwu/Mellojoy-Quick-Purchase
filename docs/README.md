# ドキュメント案内

このページは文書の入口。優先順位や現在状態を複製せず、正本へ誘導する。

## 現在の正本

| 目的 | 正本 |
|---|---|
| 実装優先順位・依存関係 | [統合改善ロードマップ](improvement-roadmap.md) |
| 現在状態・次の引き継ぎ | [AI shared handoff](ai-handoff.md) |
| 作業履歴（追記専用） | [AI progress log](ai-progress-log.md) |
| 開発仕様 | [開発仕様メモ](specification.md) |
| テスト範囲・実機受け入れ | [テスト計画](test-plan.md) |
| canonical商品台帳 | [商品カタログ](product-catalog.md) |

## Security\n\n- [Security Policy](../SECURITY.md)\n\n## 実装・運用ガイド

- [同一セッション Checkout到達KPI](same-session-checkout-kpi.md)
- [性能計測ガイド](performance-measurement.md)
- [AUD-005責務マップ](aud005-responsibility-map.md)
- [AI共同作業プロトコル](ai-collaboration-protocol.md)
- [Mellojoy Japan公式サイト構造・技術調査](mellojoy-japan-site-architecture.md)

## 監査・実行記録

- [最新リポジトリ総合監査（2026-12-17）](repository-audit-2026-12-17.md)
- [review-uploadデータ棚卸し（2026-12-17）](review-upload-inventory-2026-12-17.md)
- [過去のリポジトリ総合監査（2026-12-13）](repository-audit-2026-12-13.md)
- [過去のリポジトリ監査（2026-12-09）](repository-audit-2026-12-09.md) — 当時点の履歴。現在状態の正本ではない。
- [2026-12-17実機ログ分析](runtime-log-analysis-2026-12-17.md)
- [2026-12-13実機ログ分析](runtime-log-analysis-2026-12-13.md)
- [過去Product JSON統合監査](historical-product-json-integration-audit-2026-12-13.md)
- [Product JSONカバレッジ監査（2026-12-13）](product-json-coverage-audit-2026-12-13.md)
- [113件仮想Checkout検証](full-catalog-113-checkout-verification.md)

## 文書の読み方

- 現在状態・優先順位が古い個別監査レポートと異なる場合は、最新mainのロードマップを優先する。
- 日付付きレポートは、その時点の証拠を保存する履歴資料。過去の件数・在庫・PR状態を現在値として扱わない。
- AI progress logは追記専用。古い記録を削除せず、新しい結果や訂正を後続エントリーで記録する。
