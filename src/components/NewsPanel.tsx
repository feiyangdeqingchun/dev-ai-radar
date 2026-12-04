import { useMemo, useState } from 'react';
import { Newspaper } from 'lucide-react';
import type { AiNewsItem, NewsCategory } from '../types/radar';
import { NewsCard } from './NewsCard';

interface NewsPanelProps {
  /** AI 行业动态列表 */
  news: AiNewsItem[];
  /** 全局搜索关键词 */
  searchQuery: string;
}

type CategoryFilter = 'all' | NewsCategory;

const CATEGORY_TABS: Array<{ key: CategoryFilter; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'model', label: '新模型' },
  { key: 'breakthrough', label: '技术突破' },
  { key: 'industry', label: '行业动态' },
];

/**
 * 右侧副栏 — AI 行业最新动态面板
 */
export function NewsPanel({ news, searchQuery }: NewsPanelProps) {
  const [activeCategory, setActiveCategory] = useState<CategoryFilter>('all');

  // 先按全局搜索关键词过滤，再计算各分类计数
  const searchedNews = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();
    if (!keyword) {
      return news;
    }
    return news.filter((item) => {
      const haystack = [
        item.title_zh,
        item.title_en,
        item.summary_zh,
        item.source,
        ...item.tags,
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(keyword);
    });
  }, [news, searchQuery]);

  const counts = useMemo(() => {
    return {
      all: searchedNews.length,
      model: searchedNews.filter((item) => item.category === 'model').length,
      breakthrough: searchedNews.filter((item) => item.category === 'breakthrough').length,
      industry: searchedNews.filter((item) => item.category === 'industry').length,
    };
  }, [searchedNews]);

  const visibleNews = useMemo(() => {
    if (activeCategory === 'all') {
      return searchedNews;
    }
    return searchedNews.filter((item) => item.category === activeCategory);
  }, [searchedNews, activeCategory]);

  return (
    <section aria-label="AI 行业最新动态" className="flex flex-col gap-3">
      {/* 标题与分类筛选 Tab */}
      <div className="flex flex-col gap-2.5 rounded-xl border border-gh-border bg-gh-surface p-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Newspaper className="h-4 w-4 text-gh-ai" />
            <h2 className="text-sm font-semibold text-gh-text">AI 行业最新动态</h2>
          </div>
          <span className="font-mono text-xs text-gh-muted">近 72 小时 · {visibleNews.length} 条</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORY_TABS.map(({ key, label }) => {
            const isActive = activeCategory === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveCategory(key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                  isActive
                    ? 'bg-gh-accent/15 text-gh-accent'
                    : 'bg-gh-bg text-gh-muted hover:text-gh-text'
                }`}
              >
                <span>{label}</span>
                <span className="font-mono text-[11px] opacity-80">{counts[key]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 资讯卡片列表 */}
      {visibleNews.length > 0 ? (
        <div className="flex flex-col gap-2.5">
          {visibleNews.map((item) => (
            <NewsCard key={item.id} item={item} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-gh-border bg-gh-surface/40 px-4 py-12 text-center">
          <p className="text-sm text-gh-muted">当前分类或搜索词下暂无匹配的 AI 动态</p>
        </div>
      )}
    </section>
  );
}
