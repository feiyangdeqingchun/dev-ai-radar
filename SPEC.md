# 项目技术规范书：Dev & AI Radar（个人开源趋势与 AI 行业情报看板）

> **开发模式**：AI 辅助结对开发（Antigravity）  
> **使用定位**：个人高频自用看板，追求零服务器运维、低维护成本、高信息密度  
> **AI 能力依托**：Google AI Studio 免费额度（`gemini-2.5-flash`）

---

## 1. 系统整体架构

系统采用**“静态前端看板 + 离线定时数据流水线（JSON 驱动）”**的解耦架构，无需常驻后端服务器或数据库集群：

```text
[外部数据源]                          [Python 定时处理流水线]               [前端展示层 (Static SPA)]
GitHub API / Trending ──┐
arXiv / HF Papers ──────┼──▶ Python 采集脚本 ──▶ Gemini Flash (免费额度) ──▶ public/data/latest.json ──▶ 网页看板
AI 厂商官方博客 RSS ────┘      (去重/快照/缓存)      (中文摘要/AI打标/分类)         (GitHub Actions)       (本地或静态托管)
```

### 1.1 目录结构规范
```text
dev-ai-radar/
├── SPEC.md                        # 本技术规范书（开发唯一事实来源）
├── requirements.txt               # Python 依赖列表
├── scripts/
│   ├── config.py                  # 数据源配置、AI 关键词规则、环境变量读取
│   ├── fetch_github.py            # GitHub 4 大榜单抓取与飙升算法计算
│   ├── fetch_news.py              # AI 行业动态多源聚合与去重
│   ├── llm_enricher.py            # 调用 Gemini Flash 批量中文摘要与分类打标（带缓存）
│   └── build_data.py              # 流水线主入口，合并输出 public/data/latest.json
├── cache/
│   └── llm_cache.json             # 已处理条目的 LLM 结果缓存（避免重复消耗配额）
├── .github/
│   └── workflows/
│       └── update_data.yml        # GitHub Actions 每 6 小时自动更新数据并提交
└── src/                           # 前端应用源码（Vite + React + TypeScript + Tailwind）
```

---

## 2. 数据采集与计算逻辑规范（Python Backend）

### 2.1 GitHub 四个核心榜单定义与取数策略
为确保用户在前端开启 **“仅看 AI 领域”** 开关时，每个榜单依然能展示**完整且高质量的 Top 20**（而不是从全量 Top 20 中过滤后仅剩寥寥几条），后端需为每个榜单分别生成 `all`（全领域 Top 20）和 `ai`（AI 领域 Top 20）两个数组。

1. **总榜 Top 20 (`all_time`)**
   * **全量总榜 (`all`)**：调用 GitHub Search API `q=stars:>20000&sort=stars&order=desc&per_page=30`，取前 20。
   * **AI 总榜 (`ai`)**：调用 GitHub Search API `q=(topic:ai OR topic:llm OR topic:machine-learning OR topic:deep-learning OR topic:agent) stars:>5000&sort=stars&order=desc&per_page=30`，经 Gemini 校验后取前 20。
2. **日榜 Top 20 (`daily`)**
   * **抓取方式**：解析 `https://github.com/trending?since=daily` 页面获取当日热门仓库列表与 `stars_today` 增量；同时额外抓取 `https://github.com/trending/python?since=daily` 等补充候选池，确保分离出完整的 `all`（前 20）和 `ai`（前 20）。
   * **数据补全**：通过 GitHub REST/GraphQL API 批量补全仓库的 `description`、`topics`、`language`、`stargazers_count`、`created_at` 与 `updated_at`。
3. **周榜 Top 20 (`weekly`)**
   * **抓取方式**：解析 `https://github.com/trending?since=weekly` 获取过去 7 天新增 Star 最多的项目，补全元数据并拆分 `all`（前 20）和 `ai`（前 20）。
4. **飙升榜 Top 20 (`surging`) — 捕捉新锐黑马与排名急升项目**
   * **核心指标（Star 日均增长斜率 `velocity_score`）**：
     $$\text{velocity\_score} = \frac{\text{stargazers\_count}}{\max(\text{days\_since\_created}, 1)}$$
   * **取数逻辑**：调用 GitHub Search API 查询最近 **30 天内创建**且累计 Star 大于 150 的仓库：`q=created:>={30_days_ago} stars:>150&sort=stars&order=desc&per_page=60`。
   * **排序与展示**：按 `velocity_score` 降序排列，分别截取全领域前 20（`all`）和 AI 领域前 20（`ai`），前端展示格式为 `创建 X 天 · 日均 +Y ★`。

### 2.2 AI 行业最新动态采集源 (`ai_news`)
使用 `httpx` + `feedparser` 聚合以下高信噪比来源，按规范化 URL 和标题相似度去重，保留最近 72 小时内最新 45 条动态：

1. **新模型与官方发布 (`model`)**：
   * OpenAI News RSS (`https://openai.com/news/rss.xml`)
   * Google DeepMind Blog RSS (`https://deepmind.google/blog/rss.xml`)
   * Hugging Face Blog RSS (`https://huggingface.co/blog/feed.xml`)
   * Anthropic / Qwen / DeepSeek 官方动态源
2. **技术突破与前沿论文 (`breakthrough`)**：
   * Hugging Face Daily Papers API (`https://huggingface.co/api/daily_papers`)，按点赞/热度取当日 Top 15。
3. **行业动态与社区热点 (`industry`)**：
   * Hacker News Algolia API (`https://hn.algolia.com/api/v1/search_by_date?query=AI+OR+LLM+OR+agent&tags=story&numericFilters=points>100`)。

---

## 3. Gemini Flash 批处理与缓存规范 (`scripts/llm_enricher.py`)

* **SDK 与模型**：使用官方最新 `google-genai` SDK，调用 `gemini-2.5-flash`，开启 Structured Outputs（JSON Schema 输出模式）以保证解析 100% 稳定。
* **本地持久化缓存 (`cache/llm_cache.json`)**：
  * 以 `repo:{full_name}` 或 `news:{url_hash}` 作为 Key 缓存已生成的结果（有效期 7 天）。
  * 每次运行脚本时，仅将**未命中缓存的新条目**按每批 15–20 条打包发送给 Gemini，极大节省免费额度，单日调用次数控制在 10 次以内。
* **LLM 输出字段要求**：
  * 针对 GitHub 项目：
    * `is_ai` (`boolean`): 是否属于 AI / 大模型 / 机器学习 / Agent / AI 基础设施范畴。
    * `ai_tags` (`string[]`): 最多 2 个细分标签（如 `["LLM", "Inference"]`、`["Agent", "Browser"]`、`["Multimodal"]`、`["RAG"]`）。
    * `summary_zh` (`string`): 45 字以内的中文技术亮点总结（保留核心英文专有名词）。
  * 针对 AI 行业资讯：
    * `category` (`"model" | "breakthrough" | "industry"`): 严格归入“新模型”、“技术突破”或“行业动态”。
    * `title_zh` (`string`): 准确、克制的中文技术新闻标题。
    * `summary_zh` (`string`): 65 字以内的核心摘要，说明“发布了什么 / 突破了什么指标 / 解决什么问题”。
    * `tags` (`string[]`): 1–3 个关键词标签。

---

## 4. 前后端数据契约 (`public/data/latest.json`)

前端与后端严格遵循以下 JSON 结构，便于前期使用 Mock 数据独立开发前端：

```json
{
  "updated_at": "2026-12-01T18:00:00+08:00",
  "stats": {
    "total_repos_tracked": 160,
    "ai_repos_count": 80,
    "news_count": 40
  },
  "github": {
    "all_time": {
      "all": [ /* 20 条 GitHubRepoItem */ ],
      "ai":  [ /* 20 条 GitHubRepoItem */ ]
    },
    "daily": {
      "all": [ /* 20 条 GitHubRepoItem */ ],
      "ai":  [ /* 20 条 GitHubRepoItem */ ]
    },
    "weekly": {
      "all": [ /* 20 条 GitHubRepoItem */ ],
      "ai":  [ /* 20 条 GitHubRepoItem */ ]
    },
    "surging": {
      "all": [ /* 20 条 GitHubRepoItem */ ],
      "ai":  [ /* 20 条 GitHubRepoItem */ ]
    }
  },
  "ai_news": [
    /* 40 条 AiNewsItem */
  ]
}
```

### 4.1 实体对象 Schema 定义

**`GitHubRepoItem`**：
```typescript
export interface GitHubRepoItem {
  rank: number;               // 1 - 20
  full_name: string;          // 例如 "browser-use/browser-use"
  url: string;                // "https://github.com/browser-use/browser-use"
  description_en: string;     // 仓库原始英文简介
  summary_zh: string;         // Gemini 生成的中文一句话技术摘要
  language: string;           // 主编程语言，如 "Python" | "TypeScript" | "Rust"
  stars: number;              // 累计 Star 精确数值，如 28400
  delta_text: string;         // 增量/增速展示文案，如 "+2,640 today" 或 "创建 12 天 · 日均 +540 ★"
  velocity_score?: number;    // 飙升榜专用日均获星速率
  is_ai: boolean;             // 是否为 AI 相关项目
  ai_tags: string[];          // AI 细分标签，如 ["Agent", "Automation"]
  topics: string[];           // GitHub Topics
  created_at: string;         // ISO 8601 时间字符串
  updated_at: string;         // ISO 8601 时间字符串
}
```

**`AiNewsItem`**：
```typescript
export type NewsCategory = "model" | "breakthrough" | "industry";

export interface AiNewsItem {
  id: string;                 // URL 的 SHA256 前 16 位
  category: NewsCategory;     // "model"(新模型) | "breakthrough"(技术突破) | "industry"(行业动态)
  title_en: string;           // 原始标题
  title_zh: string;           // 中文精炼标题
  summary_zh: string;         // 中文核心要点摘要
  source: string;             // 来源名称，如 "Hugging Face Daily Papers"
  url: string;                // 原文链接
  published_at: string;       // ISO 8601 发布时间
  tags: string[];             // 标签数组，如 ["LLM", "Reasoning"]
}
```

---

## 5. 前端 UI 与交互设计规范

### 5.1 技术选型与视觉风格
* **技术栈**：`Vite + React + TypeScript + Tailwind CSS` + `lucide-react` 图标库。
* **视觉主题**：极客暗黑风（GitHub Dark 调色板：背景 `#0d1117`，卡片表面 `#161b22`，边框 `#30363d`，主强调色 `#58a6ff`，AI 专属高亮色 `#bc8cff`）。
* **响应式布局**：桌面端采用 `1440px` 最大宽度的**双主栏布局**（左侧 GitHub 榜单占 `60%`，右侧 AI 动态占 `40%`）；移动端自动堆叠为单栏。

### 5.2 核心功能与交互细节
1. **顶部全局控制栏（Sticky Header）**：
   * **品牌与更新时间**：展示 `Dev & AI Radar` 标题及 `updated_at` 相对时间（如“更新于 2 小时前”）。
   * **全局搜索框**：支持按 `/` 键快速聚焦；实时检索仓库名、中英文简介、编程语言、AI 标签及资讯标题/摘要。
   * **“仅看 AI 领域”全局开关**：
     * 关闭状态：左侧 GitHub 榜单读取 `github[activeTab].all`（全领域 Top 20）。
     * 开启状态：左侧 GitHub 榜单无缝切换为 `github[activeTab].ai`（AI 专项 Top 20），同时显示 AI 细分标签过滤条（`全部 AI` / `Agent` / `LLM` / `Infra` / `Multimodal`）。
2. **左侧主栏 — GitHub 开源趋势榜单**：
   * **4 个主榜单 Tab**：`总榜 Top 20` | `日榜 Top 20` | `周榜 Top 20` | `飙升榜 Top 20`。
   * **语言快捷过滤条**：支持按 `全部语言`、`Python`、`TypeScript`、`Rust`、`Go`、`C++` 过滤当前榜单。
   * **项目卡片信息密度**：
     * 左侧排名徽章（`#1` 金色、`#2` 银色、`#3` 铜色、其他中性暗色）。
     * 仓库全名（新标签页打开 GitHub）、AI 紫色徽章及细分标签。
     * 中文摘要为主视觉，悬停或点击展开英文原简介。
     * 右侧数据区：累计 Star 数（格式化为 `28.4k`）+ 绿色高亮的周期增量/日均增速标签。
3. **右侧副栏 — AI 行业最新动态**：
   * **分类筛选 Tab**：`全部` | `新模型`（蓝色徽章） | `技术突破`（紫色徽章） | `行业动态`（琥珀色徽章）。
   * **资讯卡片设计**：
     * 顶部展示分类徽章、来源名称与相对发布时间（如 `3 小时前`）。
     * 中文标题（点击外链跳转原文）+ 中文核心摘要 + 底部关键词标签。

---

## 6. GitHub Actions 自动化更新配置 (`.github/workflows/update_data.yml`)

* **触发机制**：
  * 定时触发：`cron: '0 */6 * * *'`（每 6 小时自动抓取并更新一次）。
  * 手动触发：`workflow_dispatch`（支持随时在 GitHub 网页端一键刷新）。
* **环境变量与 Secrets**：
  * `GEMINI_API_KEY`：配置于仓库 Secrets 中的 Google AI Studio 密钥。
  * `GITHUB_TOKEN`：使用 Actions 内置 Token 提高 GitHub API 速率限制（5000 次/小时）并提交更新后的 `public/data/latest.json` 与 `cache/llm_cache.json`。

---

## 7. 给 Antigravity 的推荐开发顺序

请按以下 3 个阶段依次向 Antigravity 下达指令，确保每一步都可独立运行验证：

1. **阶段一：搭建前端骨架与完整 Mock 数据**
   > “请严格按照 `SPEC.md` 第 4、5 节，初始化 Vite + React + TypeScript + Tailwind CSS 前端项目。创建一份符合 Schema 规范的 `public/data/latest.json` 模拟数据（确保 4 个榜单的 `all` 和 `ai` 数组各有完整 20 条真实感强的模拟数据，且包含 25 条 AI 行业动态），完整实现顶部搜索、‘仅看 AI 领域’开关、榜单 Tab 切换、编程语言筛选及 AI 资讯分类筛选功能。”
2. **阶段二：实现 Python 数据采集与 Gemini 批处理流水线**
   > “请按照 `SPEC.md` 第 1、2、3 节，编写 `requirements.txt` 以及 `scripts/` 目录下的全部 Python 脚本（`config.py`、`fetch_github.py`、`fetch_news.py`、`llm_enricher.py`、`build_data.py`）。要求使用 `google-genai` SDK 调用 `gemini-2.5-flash` 的 Structured Outputs 生成中文摘要与分类，并实现 `cache/llm_cache.json` 本地缓存去重。”
3. **阶段三：配置自动化工作流与部署**
   > “请按照 `SPEC.md` 第 6 节生成 `.github/workflows/update_data.yml`，配置每 6 小时自动运行 `python scripts/build_data.py` 并自动提交更新后的 `public/data/latest.json` 和缓存文件，同时配置 Vite 适配 GitHub Pages / Cloudflare Pages 静态部署。”
