import { useEffect, useRef } from 'react';
import { Radar, Search, Sparkles, X, Clock, RefreshCw } from 'lucide-react';
import { formatRelativeTime } from '../utils/format';

interface HeaderProps {
  /** 数据最后更新时间 */
  updatedAt: string;
  /** 全局搜索关键词 */
  searchQuery: string;
  /** 搜索关键词变更回调 */
  onSearchChange: (value: string) => void;
  /** 是否仅看 AI 领域 */
  aiOnly: boolean;
  /** 切换“仅看 AI 领域”回调 */
  onToggleAiOnly: () => void;
  /** 手动刷新最新数据回调 */
  onRefresh: () => void;
  /** 是否正在手动刷新中 */
  refreshing: boolean;
}

/**
 * 顶部全局控制栏（Sticky Header）
 * 支持 "/" 快捷键聚焦搜索框与一键切换 AI 专项视角
 */
export function Header({
  updatedAt,
  searchQuery,
  onSearchChange,
  aiOnly,
  onToggleAiOnly,
  onRefresh,
  refreshing,
}: HeaderProps) {
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isEditing =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.isContentEditable;

      // 按 "/" 且当前焦点不在输入框时聚焦搜索框
      if (event.key === '/' && !isEditing) {
        event.preventDefault();
        searchInputRef.current?.focus();
      } else if (event.key === 'Escape' && document.activeElement === searchInputRef.current) {
        onSearchChange('');
        searchInputRef.current?.blur();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onSearchChange]);

  return (
    <header className="sticky top-0 z-30 border-b border-gh-border bg-gh-bg/90 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        {/* 左侧：品牌标识与相对更新时间 */}
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-gh-border bg-gh-surface text-gh-accent shadow-sm">
            <Radar className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-base font-semibold tracking-tight text-gh-text sm:text-lg">
                Dev &amp; AI Radar
              </h1>
              <span className="hidden items-center gap-1 rounded-full border border-gh-border bg-gh-surface px-2.5 py-0.5 text-xs text-gh-muted sm:inline-flex">
                <Clock className="h-3 w-3 text-gh-accent" />
                更新于 {formatRelativeTime(updatedAt)}
              </span>
            </div>
            <p className="text-xs text-gh-muted sm:hidden">
              更新于 {formatRelativeTime(updatedAt)}
            </p>
          </div>
        </div>

        {/* 中间：全局实时搜索框 */}
        <div className="order-3 w-full sm:order-2 sm:max-w-md sm:flex-1">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-gh-muted" />
            <input
              ref={searchInputRef}
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder="搜索仓库、技术栈、AI 标签或行业动态..."
              className="w-full rounded-lg border border-gh-border bg-gh-surface py-1.5 pl-9 pr-14 text-sm text-gh-text placeholder:text-gh-muted focus:border-gh-accent focus:outline-none focus:ring-1 focus:ring-gh-accent"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                aria-label="清空搜索"
                className="absolute right-2.5 rounded p-0.5 text-gh-muted transition-colors hover:bg-gh-border/50 hover:text-gh-text"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            ) : (
              <kbd className="pointer-events-none absolute right-2.5 hidden rounded border border-gh-border bg-gh-bg px-1.5 py-0.5 font-mono text-[11px] text-gh-muted sm:inline-block">
                /
              </kbd>
            )}
          </div>
        </div>

        {/* 右侧：刷新按钮 + “仅看 AI 领域”全局开关 */}
        <div className="order-2 flex items-center gap-2 sm:order-3">
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing}
            title="拉取最新数据"
            aria-label="拉取最新数据"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-gh-border bg-gh-surface text-gh-muted transition-colors hover:border-gh-accent/60 hover:text-gh-accent disabled:cursor-not-allowed disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${refreshing ? 'animate-spin text-gh-accent' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onToggleAiOnly}
            aria-pressed={aiOnly}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm font-medium transition-all ${
              aiOnly
                ? 'border-gh-ai/60 bg-gh-ai/15 text-gh-ai shadow-[0_0_16px_rgba(188,140,255,0.18)]'
                : 'border-gh-border bg-gh-surface text-gh-muted hover:border-gh-muted/60 hover:text-gh-text'
            }`}
          >
            <Sparkles className={`h-4 w-4 ${aiOnly ? 'text-gh-ai' : 'text-gh-muted'}`} />
            <span>仅看 AI 领域</span>
            <span
              className={`ml-0.5 inline-flex h-4 w-7 items-center rounded-full p-0.5 transition-colors ${
                aiOnly ? 'bg-gh-ai' : 'bg-gh-border'
              }`}
            >
              <span
                className={`h-3 w-3 rounded-full bg-gh-bg transition-transform ${
                  aiOnly ? 'translate-x-3' : 'translate-x-0'
                }`}
              />
            </span>
          </button>
        </div>
      </div>
    </header>
  );
}
