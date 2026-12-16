/**
 * GitHub 仓库榜单条目接口定义
 */
export interface GitHubRepoItem {
  /** 榜单排名（1 - 20） */
  rank: number;
  /** 仓库全名，例如 "browser-use/browser-use" */
  full_name: string;
  /** 仓库 GitHub 链接 */
  url: string;
  /** 仓库原始英文简介 */
  description_en: string;
  /** Gemini 生成的中文一句话技术摘要 */
  summary_zh: string;
  /** 主编程语言，如 "Python" | "TypeScript" | "Rust" */
  language: string;
  /** 累计 Star 精确数值 */
  stars: number;
  /** 增量/增速展示文案 */
  delta_text: string;
  /** 飙升榜专用日均获星速率 */
  velocity_score?: number;
  /** 是否为 AI 相关项目 */
  is_ai: boolean;
  /** AI 细分标签，如 ["Agent", "Automation"] */
  ai_tags: string[];
  /** GitHub Topics */
  topics: string[];
  /** 创建时间（ISO 8601） */
  created_at: string;
  /** 更新时间（ISO 8601） */
  updated_at: string;
}

/** AI 行业动态分类 */
export type NewsCategory = 'model' | 'breakthrough' | 'industry';

/**
 * AI 行业最新动态条目接口定义
 */
export interface AiNewsItem {
  /** URL 的 SHA256 前 16 位 */
  id: string;
  /** 资讯分类：新模型 / 技术突破 / 行业动态 */
  category: NewsCategory;
  /** 原始英文标题 */
  title_en: string;
  /** 中文精炼标题 */
  title_zh: string;
  /** 中文核心要点摘要 */
  summary_zh: string;
  /** 来源名称 */
  source: string;
  /** 原文链接 */
  url: string;
  /** 发布时间（ISO 8601） */
  published_at: string;
  /** 关键词标签数组 */
  tags: string[];
}

/** GitHub 四个核心榜单标识 */
export type GitHubBoardKey = 'all_time' | 'daily' | 'weekly' | 'surging';

/** 单个榜单下全量与 AI 专项数据结构 */
export interface GitHubBoardData {
  all: GitHubRepoItem[];
  ai: GitHubRepoItem[];
}

/** 看板顶部统计数据 */
export interface RadarStats {
  total_repos_tracked: number;
  ai_repos_count: number;
  news_count: number;
}

/** 顶部“今日雷达研判”必看推荐条目 */
export interface DigestHighlight {
  title: string;
  kind: 'repo' | 'news';
  reason: string;
  url: string;
}

/** 顶部“今日雷达研判”跨源综合分析结构 */
export interface RadarDigest {
  headline: string;
  trends: string[];
  highlights: DigestHighlight[];
  generated_by: 'gemini' | 'fallback';
}

/** 前后端数据契约（public/data/latest.json） */
export interface RadarData {
  updated_at: string;
  stats: RadarStats;
  github: Record<GitHubBoardKey, GitHubBoardData>;
  ai_news: AiNewsItem[];
  digest?: RadarDigest;
}
