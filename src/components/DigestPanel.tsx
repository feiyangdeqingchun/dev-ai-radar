import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flame,
  GitBranch,
  Newspaper,
  Sparkles,
  TrendingUp,
  Zap,
} from 'lucide-react';
import type { GitHubRepoItem, RadarData } from '../types/radar';
import { formatRelativeTime } from '../utils/format';

interface DigestPanelProps {
  /** 全量看板数据 */
  data: RadarData;
  /** 是否已开启“仅看 AI 领域” */
  aiOnly: boolean;
  /** 当前选中的 AI 细分标签 */
  selectedAiTag: string;
  /** 点击赛道标签后联动下方筛选 */
  onSelectAiTrack: (tag: string) => void;
}

const COLLAPSE_STORAGE_KEY = 'radar_digest_collapsed';
const TRACK_KEYS = ['Agent', 'LLM', 'Infra', 'Multimodal', 'RAG'] as const;

/**
 * 规范化标签名称以统计赛道分布（将 Inference 归入 Infra）
 */
function normalizeTrackTag(tag: string): string {
  const lower = tag.toLowerCase();
  if (lower.includes('infra') || lower.includes('inference')) {
    return 'Infra';
  }
  if (lower === 'agent' || lower === 'browser') {
    return 'Agent';
  }
  if (lower === 'llm') {
    return 'LLM';
  }
  if (lower === 'multimodal') {
    return 'Multimodal';
  }
  if (lower === 'rag') {
    return 'RAG';
  }
  return '';
}

/**
 * 顶部“今日雷达研判（Radar Digest）”紧凑双区组件
 * 左侧：Gemini 跨源综合洞察 + 今日必看推荐
 * 右侧：异动信号（增速王 / 跨榜共振）+ 可联动 AI 赛道风向标
 */
export function DigestPanel({
  data,
  aiOnly,
  selectedAiTag,
  onSelectAiTrack,
}: DigestPanelProps) {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(COLLAPSE_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(COLLAPSE_STORAGE_KEY, String(next));
      } catch {
        // 忽略隐私模式下的存储异常
      }
      return next;
    });
  };

  // 计算右区纯前端实时异动信号与赛道分布
  const signals = useMemo(() => {
    const surgingTop = data.github.surging.all[0] ?? null;
    const dailyTop = data.github.daily.all[0] ?? null;

    // 统计出现在 daily / weekly / surging 至少两个榜单中的共振项目
    const boardPresence = new Map<string, { repo: GitHubRepoItem; count: number }>();
    for (const boardKey of ['daily', 'weekly', 'surging'] as const) {
      const seenInBoard = new Set<string>();
      for (const repo of data.github[boardKey].all) {
        if (seenInBoard.has(repo.full_name)) {
          continue;
        }
        seenInBoard.add(repo.full_name);
        const current = boardPresence.get(repo.full_name);
        if (current) {
          current.count += 1;
        } else {
          boardPresence.set(repo.full_name, { repo, count: 1 });
        }
      }
    }

    const resonantRepos = Array.from(boardPresence.values())
      .filter((entry) => entry.count >= 2)
      .sort((a, b) => b.count - a.count || b.repo.stars - a.repo.stars)
      .slice(0, 3);

    // 统计 daily.ai + surging.ai 的 AI 细分赛道分布
    const trackCounter: Record<string, number> = {
      Agent: 0,
      LLM: 0,
      Infra: 0,
      Multimodal: 0,
      RAG: 0,
    };
    const seenTrackRepo = new Set<string>();
    for (const repo of [...data.github.daily.ai, ...data.github.surging.ai]) {
      if (seenTrackRepo.has(repo.full_name)) {
        continue;
      }
      seenTrackRepo.add(repo.full_name);
      const mappedSet = new Set(repo.ai_tags.map(normalizeTrackTag).filter(Boolean));
      for (const t of mappedSet) {
        if (t in trackCounter) {
          trackCounter[t] += 1;
        }
      }
    }

    const totalMentions = Object.values(trackCounter).reduce((sum, n) => sum + n, 0) || 1;
    const tracks = TRACK_KEYS.map((key) => ({
      name: key,
      count: trackCounter[key],
      percent: Math.round((trackCounter[key] / totalMentions) * 100),
    })).sort((a, b) => b.count - a.count);

    return { surgingTop, dailyTop, resonantRepos, tracks };
  }, [data.github]);

  // 当数据尚未包含后端 digest 字段时，前端提供优雅兜底文案
  const digest = data.digest ?? {
    headline: signals.surgingTop
      ? `今日焦点：${signals.surgingTop.full_name}（${signals.surgingTop.delta_text}）领跑飙升榜`
      : '开源生态持续向 Agent 自动化与高性能推理基建聚焦',
    trends: [
      signals.dailyTop
        ? `日榜领跑：${signals.dailyTop.full_name}（${signals.dailyTop.summary_zh}）`
        : 'GitHub 热门仓库与 AI 行业动态已同步更新。',
      data.ai_news[0]
        ? `行业焦点：${data.ai_news[0].title_zh}`
        : '可点击下方赛道标签快速联动筛选相关项目。',
    ],
    highlights: [
      ...(signals.surgingTop
        ? [
            {
              title: signals.surgingTop.full_name,
              kind: 'repo' as const,
              reason: signals.surgingTop.delta_text,
              url: signals.surgingTop.url,
            },
          ]
        : []),
      ...(data.ai_news[0]
        ? [
            {
              title: data.ai_news[0].title_zh,
              kind: 'news' as const,
              reason: data.ai_news[0].source,
              url: data.ai_news[0].url,
            },
          ]
        : []),
    ],
    generated_by: 'fallback' as const,
  };

  return (
    <section
      aria-label="今日雷达研判"
      className="mb-5 overflow-hidden rounded-xl border border-gh-border bg-gh-surface shadow-sm"
    >
      {/* 顶部标题栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gh-border/70 bg-gh-bg/40 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <Sparkles className="h-4 w-4 shrink-0 text-gh-ai" />
          <h2 className="text-sm font-semibold text-gh-text">今日雷达研判</h2>
          {digest.generated_by === 'gemini' && (
            <span className="rounded-full border border-gh-ai/40 bg-gh-ai/15 px-2 py-0.5 text-[11px] font-medium text-gh-ai">
              Gemini 3.8 Flash
            </span>
          )}
          <span className="hidden text-xs text-gh-muted sm:inline">
            · {formatRelativeTime(data.updated_at)}
          </span>
        </div>

        <button
          type="button"
          onClick={toggleCollapsed}
          className="inline-flex items-center gap-1 rounded-md border border-gh-border bg-gh-surface px-2.5 py-1 text-xs font-medium text-gh-muted transition-colors hover:border-gh-muted/70 hover:text-gh-text"
        >
          {collapsed ? (
            <>
              <span>展开研判</span>
              <ChevronDown className="h-3.5 w-3.5" />
            </>
          ) : (
            <>
              <span>收起</span>
              <ChevronUp className="h-3.5 w-3.5" />
            </>
          )}
        </button>
      </div>

      {/* 收起态：单行一句话总结 */}
      {collapsed ? (
        <div className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs">
          <p className="truncate text-gh-text">
            <span className="mr-2 font-semibold text-gh-accent">一句话总结:</span>
            {digest.headline}
          </p>
        </div>
      ) : (
        /* 展开态：混合紧凑双栏 */
        <div className="grid grid-cols-1 divide-y divide-gh-border/70 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:divide-x lg:divide-y-0">
          {/* 左区：AI 跨源洞察 + 今日必看 */}
          <div className="flex flex-col justify-between gap-3 p-4">
            <div>
              <p className="text-sm font-semibold leading-snug text-gh-text">{digest.headline}</p>
              <ul className="mt-2.5 space-y-1.5">
                {digest.trends.map((trend, idx) => (
                  <li key={idx} className="flex items-start gap-2 text-xs leading-relaxed text-gh-muted">
                    <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-gh-accent" />
                    <span>{trend}</span>
                  </li>
                ))}
              </ul>
            </div>

            {digest.highlights.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 border-t border-gh-border/50 pt-2.5">
                <span className="text-[11px] font-medium text-gh-muted">今日必看:</span>
                {digest.highlights.map((item) => (
                  <a
                    key={item.url}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={item.reason}
                    className="inline-flex max-w-full items-center gap-1.5 rounded-md border border-gh-border bg-gh-bg px-2 py-1 text-xs transition-colors hover:border-gh-accent/60 hover:text-gh-accent"
                  >
                    {item.kind === 'repo' ? (
                      <GitBranch className="h-3 w-3 shrink-0 text-gh-accent" />
                    ) : (
                      <Newspaper className="h-3 w-3 shrink-0 text-gh-ai" />
                    )}
                    <span className="max-w-[180px] truncate font-medium text-gh-text">
                      {item.title}
                    </span>
                    <span className="hidden text-[11px] text-gh-muted sm:inline">
                      · {item.reason}
                    </span>
                    <ExternalLink className="h-3 w-3 shrink-0 text-gh-muted" />
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* 右区：异动信号 & 可联动赛道风向标 */}
          <div className="flex flex-col justify-between gap-3 bg-gh-bg/25 p-4">
            <div className="space-y-2.5">
              {/* 增速王 */}
              {signals.surgingTop && (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex shrink-0 items-center gap-1 font-medium text-gh-muted">
                    <Zap className="h-3.5 w-3.5 text-gh-success" />
                    增速王:
                  </span>
                  <div className="flex min-w-0 items-center gap-2">
                    <a
                      href={signals.surgingTop.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="truncate font-mono font-medium text-gh-accent hover:underline"
                    >
                      {signals.surgingTop.full_name}
                    </a>
                    <span className="shrink-0 rounded border border-gh-success/30 bg-gh-success/10 px-1.5 py-0.5 font-mono text-[11px] text-gh-success">
                      {signals.surgingTop.delta_text}
                    </span>
                  </div>
                </div>
              )}

              {/* 跨榜共振 */}
              <div className="flex items-start justify-between gap-2 text-xs">
                <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 font-medium text-gh-muted">
                  <Flame className="h-3.5 w-3.5 text-amber-400" />
                  跨榜共振:
                </span>
                <div className="flex flex-wrap justify-end gap-1.5">
                  {signals.resonantRepos.length > 0 ? (
                    signals.resonantRepos.map(({ repo, count }) => (
                      <a
                        key={repo.full_name}
                        href={repo.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded border border-gh-border bg-gh-surface px-1.5 py-0.5 font-mono text-[11px] text-gh-text hover:border-gh-accent hover:text-gh-accent"
                      >
                        <span className="max-w-[130px] truncate">{repo.full_name}</span>
                        <span className="text-[10px] text-amber-300">{count}榜</span>
                      </a>
                    ))
                  ) : (
                    <span className="text-gh-muted">今日暂无跨榜重合项目</span>
                  )}
                </div>
              </div>
            </div>

            {/* AI 赛道风向标（点击可联动下方榜单） */}
            <div className="border-t border-gh-border/50 pt-2.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px] text-gh-muted">
                <span className="inline-flex items-center gap-1 font-medium">
                  <TrendingUp className="h-3 w-3 text-gh-ai" />
                  AI 赛道风向（点击联动筛选）
                </span>
                <span>样本 {data.github.daily.ai.length + data.github.surging.ai.length} 项</span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {signals.tracks.map((track) => {
                  const isActive = aiOnly && selectedAiTag === track.name;
                  return (
                    <button
                      key={track.name}
                      type="button"
                      onClick={() => onSelectAiTrack(track.name)}
                      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors ${
                        isActive
                          ? 'border-gh-ai bg-gh-ai text-gh-bg'
                          : 'border-gh-border bg-gh-surface text-gh-text hover:border-gh-ai/60 hover:text-gh-ai'
                      }`}
                    >
                      <span>{track.name}</span>
                      <span className={`font-mono ${isActive ? 'text-gh-bg/80' : 'text-gh-muted'}`}>
                        {track.percent}%
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
