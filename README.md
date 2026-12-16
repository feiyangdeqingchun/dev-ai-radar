# Dev & AI Radar

个人高频自用的开源趋势与 AI 行业情报看板，采用 **静态前端（Vite + React + TypeScript + Tailwind CSS）+ 离线定时数据流水线（Python + Gemini 3.8 Flash）** 架构，零服务器运维。

## 架构概览

1. **GitHub 四大榜单**：总榜 Top 20、日榜 Top 20、周榜 Top 20、飙升榜 Top 20（每个榜单均独立维护全领域 `all` 与 AI 专项 `ai` 各 20 条）。
2. **AI 行业动态**：聚合官方博客 RSS、Hugging Face Daily Papers 与 Hacker News 高分讨论，去重后保留近 72 小时最多 45 条动态。
3. **Gemini 批处理与缓存**：通过 `google-genai` SDK 调用 `gemini-3.8-flash`（Structured Outputs，支持通过 `GEMINI_MODEL` 环境变量切换如 `gemini-3.5-flash-lite`），并利用 `cache/llm_cache.json`（7 天有效期）大幅减少配额消耗。

## 本地开发

### 1. 启动前端看板
```bash
npm install
npm run dev
```

### 2. 运行数据采集流水线
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt

cp .env.example .env
# 在 .env 中填入 GEMINI_API_KEY（可选填 GITHUB_TOKEN）
python scripts/build_data.py
```

支持调试参数：
- `python scripts/build_data.py --skip-llm`：跳过 Gemini 调用，使用本地规则生成摘要。
- `python scripts/build_data.py --dry-run`：试运行，不覆盖 `public/data/latest.json` 与缓存。

## 自动化更新与静态部署

### GitHub Actions + GitHub Pages
仓库内已配置两个工作流：
- `.github/workflows/update_data.yml`：每 6 小时自动运行 `python scripts/build_data.py` 并提交更新后的 `public/data/latest.json` 与 `cache/llm_cache.json`（也支持在 Actions 页面手动触发）。
- `.github/workflows/deploy_pages.yml`：当 `main` 分支推送或数据更新工作流完成时，自动构建 `dist/` 并部署至 GitHub Pages。

启用步骤：
1. 在 GitHub 仓库 **Settings -> Secrets and variables -> Actions** 中添加 `GEMINI_API_KEY`。
2. 在 **Settings -> Actions -> General -> Workflow permissions** 中选择 **Read and write permissions**。
3. 在 **Settings -> Pages -> Build and deployment** 中将 Source 设为 **GitHub Actions**。

### Cloudflare Pages 托管（可选）
`vite.config.ts` 已配置 `base: './'`，可直接对接 Cloudflare Pages：
- **Build command**: `npm run build`
- **Build output directory**: `dist`
- 无需额外环境变量；每次 GitHub Actions 自动提交新数据后，Cloudflare Pages 会自动触发增量构建上线。
