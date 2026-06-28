# Linux プロセス管理 体験シミュレータ

専門学生が Linux の「プロセス管理」を PDF 学習後に復習できる、静的なブラウザ版 CLI ラボです。実 OS のプロセスには触れず、ブラウザ内の仮想状態だけを変更します。

## 学べる内容

- `ps`、`ps aux`、`top` によるプロセス観察
- R/S/D/T/Z のプロセス状態
- `ps -l`、`nice`、`renice` による優先度と nice 値
- `jobs`、`fg`、`bg`、Ctrl+C、Ctrl+Z、`kill` によるジョブ管理とシグナル制御

## ローカル確認

```powershell
npm.cmd test
npm.cmd run check
npm.cmd run serve
```

表示確認は `http://127.0.0.1:4173/` を開きます。

## GitHub Pages

このリポジトリの `main` ブランチ直下を GitHub Pages の公開元にします。アプリは `index.html`、`styles.css`、`src/*.js` のみで動作します。
