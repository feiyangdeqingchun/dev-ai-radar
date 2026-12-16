import { useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  GitBranch,
  Newspaper,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { RadarData } from '../types/radar';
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

/** 赛道中文说明与进度条配色配置 */
const TRACK_META: Array<{
  key: string;
  labelZh: string;
  barColor: string;
}> = [
  { key: 'Agent', labelZh: '智能体', barColor: 'bg-gh-ai' },
  { key: 'LLM', labelZh: '大模型', barColor: 'bg-gh-accent' },
  { key: 'Infra', labelZh: '推理与基建', barColor: 'bg-cyan-400' },
  { key: 'Multimodal', labelZh: '多模态', barColor: 'bg-pink-400' },
  { key: 'RAG', labelZh: '检索增强', barColor: 'bg-gh-success' },
];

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
 * 右侧：AI 热门赛道分布横向可视化进度条（点击联动下方榜单）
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

  // 统计 daily.ai + surging.ai 的 AI 细分赛道分布
  const tracks = useMemo(() => {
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
    return TRACK_META.map((meta) => {
      const count = trackCounter[meta.key];
      const percent = Math.round((count / totalMentions) * 100);
      return {
        ...meta,
        count,
        percent,
      };
    }).sort((a, b) => b.count - a.count);
  }, [data.github]);

  const surgingTop = data.github.surging.all[0] ?? null;
  const dailyTop = data.github.daily.all[0] ?? null;

  // 当数据尚未包含后端 digest 字段时，前端提供优雅兜底文案
  const digest = data.digest ?? {
    headline: surgingTop
      ? `今日焦点：${surgingTop.full_name}（${surgingTop.delta_text}）领跑飙升榜`
      : '开源生态持续向 Agent 自动化与高性能推理基建聚焦',
    trends: [
      dailyTop
        ? `日榜领跑：${dailyTop.full_name}（${dailyTop.summary_zh}）`
        : 'GitHub 热门仓库与 AI 行业动态已同步更新。',
      data.ai_news[0]
        ? `行业焦点：${data.ai_news[0].title_zh}`
        : '可点击右侧赛道进度条快速联动筛选相关项目。',
    ],
    highlights: [
      ...(surgingTop
        ? [
            {
              title: surgingTop.full_name,
              kind: 'repo' as const,
              reason: surgingTop.delta_text,
              url: surgingTop.url,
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
        /* 展开态：左区文字洞察 + 右区赛道可视化进度条 */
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

          {/* 右区：AI 热门赛道分布横向可视化进度条 */}
          <div className="flex flex-col gap-2.5 bg-gh-bg/25 p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-gh-text">
                <TrendingUp className="h-3.5 w-3.5 text-gh-ai" />
                AI 热门赛道分布
              </span>
              <span className="text-[11px] text-gh-muted">
                {aiOnly && selectedAiTag !== '全部 AI'
                  ? `已筛选: ${selectedAiTag}（再次点击取消）`
                  : '点击赛道联动筛选'}
              </span>
            </div>

            <div className="flex flex-col gap-2">
              {tracks.map((track) => {
                const isActive = aiOnly && selectedAiTag === track.key;
                const barWidth = track.count > 0 ? Math.max(track.percent, 4) : 0;
                return (
                  <button
                    key={track.key}
                    type="button"
                    onClick={() => onSelectAiTrack(track.key)}
                    className={`group flex flex-col gap-1 rounded-lg border px-2.5 py-1.5 text-left transition-colors ${
                      isActive
                        ? 'border-gh-ai/60 bg-gh-ai/10'
                        : 'border-transparent bg-gh-surface/60 hover:border-gh-border hover:bg-gh-surface'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-1.5">
                        <span
                          className={`font-medium ${
                            isActive ? 'text-gh-ai' : 'text-gh-text group-hover:text-gh-accent'
                          }`}
                        >
                          {track.key}
                        </span>
                        <span className="text-[11px] text-gh-muted">({track.labelZh})</span>
                      </span>
                      <span className="font-mono text-[11px] text-gh-muted">
                        {track.count} 项 · {track.percent}%
                      </span>
                    </div>
                    <div className="h-1.5 w-full overflow-hidden rounded-full bg-gh-border/60">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${track.barColor}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
