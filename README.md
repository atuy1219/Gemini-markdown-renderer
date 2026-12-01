# Gemini Markdown Renderer

Gemini 公式 Web (`https://gemini.google.com/*`) で標準描画されない Markdown 拡張記法と Mermaid 図を、ローカル DOM 上で補完する Chrome 拡張機能です。

## 主な機能

- **Mermaid 図描画**: サンドボックス iframe 内の Mermaid 公式 API（`mermaid.detectType` / `mermaid.render`）で全組み込み図形式を自動判定・安全描画し、コードブロックヘッダーから図と元コードを切り替え可能
- **Markdown 拡張**: GFM（表・タスクリスト等）、GitHub Alerts、脚注、定義リスト（`<dl>`）、`++挿入++` / `^上付き^` / `~下付き~`
- **リンク整形**: Gemini が `google.com/search?q=https://...` に変換したリンクの直リンク復元、`[URL](URL)` やインラインコード内の自動リンク誤変換の復元
- **モバイル向け改善**: アプリへの誘導 UI（ダウンロードボタン・バナー）を非表示化し、モバイル環境のみ `gemini.google.com` 宛の UA / Client Hints を PC 版に偽装（モバイルのビューポート幅を維持したまま PC 版 UI の利用を狙う構成）
- **純正描画の維持**: 基本 Markdown、シンタックスハイライト、KaTeX 数式、`==ハイライト==` は Gemini 標準のまま保持
- **ローカル完結**: 外部 CDN・通信内容の取得・非公開 API は不使用（DOMPurify + CSP で保護）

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
npm run check          # 構文チェック + 単体テスト
npm run test:parser    # パーサー統合テスト
npm run test:browser   # Chromium 拡張スモークテスト
npm run test:diagrams  # 全 Mermaid 図形式の自動判定・描画テスト
```

## License

[MIT](LICENSE) © 2026 atuy1219
