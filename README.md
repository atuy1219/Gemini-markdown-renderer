# Gemini Markdown Renderer

Gemini 公式 Web (`https://gemini.google.com/*`) で標準描画されない Markdown 拡張記法と Mermaid 図を、ローカル DOM 上で補完する Chrome 拡張機能です。

## 主な機能

- **Mermaid 図描画**: サンドボックス iframe で安全に描画し、コードブロックヘッダーから図と元コードを切り替え可能
- **Markdown 拡張**: GFM（表・タスクリスト等）、GitHub Alerts、脚注、定義リスト（`<dl>`）、`++挿入++` / `^上付き^` / `~下付き~`
- **リンク整形**: Gemini が `google.com/search?q=https://...` に変換したリンクの直リンク復元、`[URL](URL)` の重複リンク統合
- **純正描画の維持**: 基本 Markdown、シンタックスハイライト、KaTeX 数式、`==ハイライト==` は Gemini 標準のまま保持
- **ローカル完結**: 外部 CDN・通信フック・非公開 API は不使用（DOMPurify + CSP で保護）

## インストール

1. Releases または GitHub Actions の Artifact からビルド済み ZIP をダウンロードして展開
2. `chrome://extensions` を開き、右上の **デベロッパーモード** をオン
3. **パッケージ化されていない拡張機能を読み込む** から展開したフォルダを選択

## ビルド・テスト

Node.js 22 以上が必要です。

```sh
npm ci
npm run build
```

ビルド成果物は `dist/` に生成されます。

```sh
npm run check         # 構文チェック + 単体テスト
npm run test:parser   # パーサー統合テスト
npm run test:browser  # Chromium 拡張スモークテスト
```

## License

[MIT](LICENSE) © 2026 atuy1219
