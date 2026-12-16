import { useMemo, useState } from 'react';
import { Flame, CalendarDays, Trophy, Zap, RotateCcw } from 'lucide-react';
import type { GitHubBoardData, GitHubBoardKey } from '../types/radar';
import { RepoCard } from './RepoCard';

interface GitHubPanelProps {
  /** 四个核心榜单数据 */
  github: Record<GitHubBoardKey, GitHubBoardData>;
  /** 是否开启“仅看 AI 领域” */
  aiOnly: boolean;
  /** 当前选中的 AI 细分标签 */
  selectedAiTag: string;
  /** 变更 AI 细分标签回调 */
  onSelectAiTag: (tag: string) => void;
  /** 全局搜索关键词 */
  searchQuery: string;
}

/** 主榜单 Tab 配置 */
const BOARD_TABS: Array<{
  key: GitHubBoardKey;
  label: string;
  icon: typeof Trophy;
}> = [
  { key: 'all_time', label: '总榜 Top 20', icon: Trophy },
  { key: 'daily', label: '日榜 Top 20', icon: Flame },
  { key: 'weekly', label: '周榜 Top 20', icon: CalendarDays },
  { key: 'surging', label: '飙升榜 Top 20', icon: Zap },
];

/** 编程语言快捷过滤选项 */
const LANGUAGE_OPTIONS = ['全部语言', 'Python', 'TypeScript', 'Rust', 'Go', 'C++'] as const;

/** AI 细分标签快捷过滤选项 */
const AI_TAG_OPTIONS = ['全部 AI', 'Agent', 'LLM', 'Infra', 'Multimodal', 'RAG'] as const;

/**
 * 左侧主栏 — GitHub 开源趋势榜单面板
 */
export function GitHubPanel({
  github,
  aiOnly,
  selectedAiTag,
  onSelectAiTag,
  searchQuery,
}: GitHubPanelProps) {
  const [activeBoard, setActiveBoard] = useState<GitHubBoardKey>('daily');
  const [selectedLanguage, setSelectedLanguage] = useState<string>('全部语言');

  const rawRepos = useMemo(() => {
    const board = github[activeBoard];
    return aiOnly ? board.ai : board.all;
  }, [github, activeBoard, aiOnly]);

  const filteredRepos = useMemo(() => {
    const keyword = searchQuery.trim().toLowerCase();

    return rawRepos.filter((repo) => {
      // 语言过滤
      if (selectedLanguage !== '全部语言' && repo.language !== selectedLanguage) {
        return false;
      }

      // AI 细分标签过滤（仅在开启 AI 模式时生效）
      if (aiOnly && selectedAiTag !== '全部 AI') {
        const lowerTags = repo.ai_tags.map((t) => t.toLowerCase());
        if (selectedAiTag === 'Infra') {
          if (!lowerTags.some((t) => t.includes('infra') || t.includes('inference'))) {
            return false;
          }
        } else if (!lowerTags.some((t) => t === selectedAiTag.toLowerCase())) {
          return false;
        }
      }

      // 全局搜索过滤
      if (keyword) {
        const haystack = [
          repo.full_name,
          repo.summary_zh,
          repo.description_en,
          repo.language,
          ...repo.ai_tags,
          ...repo.topics,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(keyword)) {
          return false;
        }
      }

      return true;
    });
  }, [rawRepos, selectedLanguage, aiOnly, selectedAiTag, searchQuery]);

  const handleResetFilters = () => {
    setSelectedLanguage('全部语言');
    onSelectAiTag('全部 AI');
  };

  return (
    <section aria-label="GitHub 开源趋势榜单" className="flex flex-col gap-3">
      {/* 4 个主榜单 Tab 栏 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-gh-border bg-gh-surface p-1.5">
        <div className="flex flex-wrap items-center gap-1">
          {BOARD_TABS.map(({ key, label, icon: Icon }) => {
            const isActive = activeBoard === key;
            return (
              <button
                key={key}
                type="button"
                onClick={() => setActiveBoard(key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-gh-accent/15 text-gh-accent'
                    : 'text-gh-muted hover:bg-gh-surface-hover hover:text-gh-text'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>

        <span className="px-2 font-mono text-xs text-gh-muted">
          显示 {filteredRepos.length} / {rawRepos.length}
        </span>
      </div>

      {/* 编程语言过滤条 + AI 细分标签过滤条 */}
      <div className="flex flex-col gap-2 rounded-xl border border-gh-border bg-gh-surface/60 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-xs text-gh-muted">语言:</span>
          {LANGUAGE_OPTIONS.map((lang) => {
            const active = selectedLanguage === lang;
            return (
              <button
                key={lang}
                type="button"
                onClick={() => setSelectedLanguage(lang)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-gh-accent text-gh-bg'
                    : 'bg-gh-bg text-gh-muted hover:text-gh-text'
                }`}
              >
                {lang}
              </button>
            );
          })}
        </div>

        {aiOnly && (
          <div className="flex flex-wrap items-center gap-1.5 border-t border-gh-border/60 pt-2">
            <span className="mr-1 text-xs text-gh-ai">AI 细分:</span>
            {AI_TAG_OPTIONS.map((tag) => {
              const active = selectedAiTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => onSelectAiTag(tag)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? 'bg-gh-ai text-gh-bg'
                      : 'border border-gh-ai/25 bg-gh-bg text-gh-ai/80 hover:text-gh-ai'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 仓库卡片列表或空状态 */}
      {filteredRepos.length > 0 ? (
        <div className="flex flex-col gap-2.5">
          {filteredRepos.map((repo) => (
            <RepoCard key={`${activeBoard}-${aiOnly ? 'ai' : 'all'}-${repo.full_name}`} repo={repo} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-gh-border bg-gh-surface/40 px-4 py-12 text-center">
          <p className="text-sm text-gh-muted">当前筛选条件下暂无匹配的开源仓库</p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-gh-border bg-gh-surface px-3 py-1.5 text-xs font-medium text-gh-text hover:border-gh-accent hover:text-gh-accent"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            重置语言与标签筛选
          </button>
        </div>
      )}
    </section>
  );
}
