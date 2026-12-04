import { useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Sparkles, Star, TrendingUp } from 'lucide-react';
import type { GitHubRepoItem } from '../types/radar';
import { formatStars, getLanguageColor } from '../utils/format';

interface RepoCardProps {
  /** 仓库条目数据 */
  repo: GitHubRepoItem;
}

/**
 * 获取前三名金/银/铜排名徽章样式
 */
function getRankBadgeClass(rank: number): string {
  if (rank === 1) {
    return 'border-amber-400/50 bg-amber-400/15 text-amber-300';
  }
  if (rank === 2) {
    return 'border-slate-300/40 bg-slate-300/15 text-slate-200';
  }
  if (rank === 3) {
    return 'border-orange-400/40 bg-orange-400/15 text-orange-300';
  }
  return 'border-gh-border bg-gh-bg text-gh-muted';
}

/**
 * GitHub 仓库高密度展示卡片
 * 中文摘要为主视觉，支持点击展开英文原简介
 */
export function RepoCard({ repo }: RepoCardProps) {
  const [expanded, setExpanded] = useState(false);

  return (
    <article className="group rounded-xl border border-gh-border bg-gh-surface p-4 transition-colors hover:border-gh-muted/60 hover:bg-gh-surface-hover">
      <div className="flex items-start justify-between gap-3">
        {/* 左侧：排名徽章 + 仓库核心信息 */}
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <span
            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border font-mono text-xs font-bold ${getRankBadgeClass(
              repo.rank,
            )}`}
          >
            #{repo.rank}
          </span>

          <div className="min-w-0 flex-1">
            {/* 仓库全名与 AI 标签 */}
            <div className="flex flex-wrap items-center gap-2">
              <a
                href={repo.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex max-w-full items-center gap-1.5 truncate font-mono text-sm font-semibold text-gh-accent hover:underline"
              >
                <span className="truncate">{repo.full_name}</span>
                <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-70" />
              </a>

              {repo.is_ai && (
                <span className="inline-flex items-center gap-1 rounded-full border border-gh-ai/40 bg-gh-ai/15 px-2 py-0.5 text-[11px] font-medium text-gh-ai">
                  <Sparkles className="h-2.5 w-2.5" />
                  AI
                </span>
              )}

              {repo.ai_tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-md border border-gh-ai/25 bg-gh-ai/10 px-1.5 py-0.5 text-[11px] text-gh-ai/90"
                >
                  {tag}
                </span>
              ))}
            </div>

            {/* 中文技术亮点摘要 */}
            <p className="mt-1.5 text-sm leading-relaxed text-gh-text">{repo.summary_zh}</p>

            {/* 可展开的英文原简介 */}
            {expanded && (
              <p className="mt-2 rounded-lg border border-gh-border/70 bg-gh-bg/70 px-3 py-2 text-xs leading-relaxed text-gh-muted">
                {repo.description_en}
              </p>
            )}

            {/* 底部元信息：编程语言 + 展开原简介按钮 */}
            <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs text-gh-muted">
              <span className="inline-flex items-center gap-1.5">
                <span
                  className="h-2.5 w-2.5 rounded-full"
                  style={{ backgroundColor: getLanguageColor(repo.language) }}
                />
                {repo.language}
              </span>

              <button
                type="button"
                onClick={() => setExpanded((prev) => !prev)}
                className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs text-gh-muted transition-colors hover:bg-gh-border/40 hover:text-gh-text"
              >
                {expanded ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" />
                    收起英文原简介
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" />
                    英文原简介
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* 右侧：累计 Star 数与周期增量/增速 */}
        <div className="flex shrink-0 flex-col items-end gap-1.5 text-right">
          <div className="inline-flex items-center gap-1 font-mono text-sm font-semibold text-gh-text">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />
            <span>{formatStars(repo.stars)}</span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-md border border-gh-success/30 bg-gh-success/10 px-2 py-0.5 font-mono text-[11px] font-medium text-gh-success">
            <TrendingUp className="h-3 w-3" />
            {repo.delta_text}
          </span>
        </div>
      </div>
    </article>
  );
}
