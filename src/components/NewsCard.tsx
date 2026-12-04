import { ExternalLink } from 'lucide-react';
import type { AiNewsItem, NewsCategory } from '../types/radar';
import { formatRelativeTime } from '../utils/format';

interface NewsCardProps {
  /** AI 行业动态条目 */
  item: AiNewsItem;
}

/** 资讯分类对应的徽章文案与样式 */
const CATEGORY_BADGE_MAP: Record<NewsCategory, { label: string; className: string }> = {
  model: {
    label: '新模型',
    className: 'border-gh-accent/40 bg-gh-accent/15 text-gh-accent',
  },
  breakthrough: {
    label: '技术突破',
    className: 'border-gh-ai/40 bg-gh-ai/15 text-gh-ai',
  },
  industry: {
    label: '行业动态',
    className: 'border-gh-warning/40 bg-gh-warning/15 text-gh-warning',
  },
};

/**
 * AI 行业最新动态卡片
 */
export function NewsCard({ item }: NewsCardProps) {
  const badge = CATEGORY_BADGE_MAP[item.category];

  return (
    <article className="rounded-xl border border-gh-border bg-gh-surface p-4 transition-colors hover:border-gh-muted/60 hover:bg-gh-surface-hover">
      {/* 顶部：分类徽章 + 来源 + 相对时间 */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center rounded-md border px-2 py-0.5 font-medium ${badge.className}`}
          >
            {badge.label}
          </span>
          <span className="font-medium text-gh-muted">{item.source}</span>
        </div>
        <span className="text-gh-muted">{formatRelativeTime(item.published_at)}</span>
      </div>

      {/* 中文标题（外链跳转原文） */}
      <h3 className="mt-2.5 text-sm font-semibold leading-snug text-gh-text">
        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-start gap-1.5 hover:text-gh-accent hover:underline"
        >
          <span>{item.title_zh}</span>
          <ExternalLink className="mt-0.5 h-3.5 w-3.5 shrink-0 opacity-70" />
        </a>
      </h3>

      {/* 中文核心要点摘要 */}
      <p className="mt-1.5 text-xs leading-relaxed text-gh-muted">{item.summary_zh}</p>

      {/* 底部：关键词标签 */}
      {item.tags.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          {item.tags.map((tag) => (
            <span
              key={tag}
              className="rounded border border-gh-border bg-gh-bg px-2 py-0.5 font-mono text-[11px] text-gh-muted"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}
    </article>
  );
}
