import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { DigestPanel } from './components/DigestPanel';
import { GitHubPanel } from './components/GitHubPanel';
import { Header } from './components/Header';
import { NewsPanel } from './components/NewsPanel';
import type { RadarData } from './types/radar';

/**
 * Dev & AI Radar 主应用组件
 * 桌面端采用 60% / 40% 双主栏布局，移动端自动堆叠为单栏
 */
export default function App() {
  const [data, setData] = useState<RadarData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [aiOnly, setAiOnly] = useState(false);
  const [selectedAiTag, setSelectedAiTag] = useState('全部 AI');

  const handleSelectAiTrack = useCallback((tag: string) => {
    setAiOnly(true);
    setSelectedAiTag((prev) => (prev === tag ? '全部 AI' : tag));
  }, []);

  const loadRadarData = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      // 附加时间戳并禁用缓存，避免 GitHub Pages 静态 JSON 命中旧缓存
      const response = await fetch(`${import.meta.env.BASE_URL}data/latest.json?t=${Date.now()}`, {
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${response.statusText}`);
      }
      const json = (await response.json()) as RadarData;
      setData(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载数据失败');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void loadRadarData();
  }, [loadRadarData]);

  return (
    <div className="min-h-screen bg-gh-bg text-gh-text">
      <Header
        updatedAt={data?.updated_at ?? ''}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        aiOnly={aiOnly}
        onToggleAiOnly={() => setAiOnly((prev) => !prev)}
        onRefresh={() => void loadRadarData(true)}
        refreshing={refreshing}
      />

      <main className="mx-auto max-w-[1440px] px-4 py-5 sm:px-6">
        {loading && (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <div className="space-y-3">
              {Array.from({ length: 6 }).map((_, index) => (
                <div
                  key={index}
                  className="h-28 animate-pulse rounded-xl border border-gh-border bg-gh-surface"
                />
              ))}
            </div>
            <div className="space-y-3">
              {Array.from({ length: 5 }).map((_, index) => (
                <div
                  key={index}
                  className="h-28 animate-pulse rounded-xl border border-gh-border bg-gh-surface"
                />
              ))}
            </div>
          </div>
        )}

        {!loading && error && (
          <div className="mx-auto mt-12 flex max-w-md flex-col items-center rounded-xl border border-gh-border bg-gh-surface p-6 text-center">
            <AlertCircle className="h-8 w-8 text-rose-400" />
            <h2 className="mt-3 text-base font-semibold text-gh-text">数据加载失败</h2>
            <p className="mt-1 text-xs text-gh-muted">{error}</p>
            <button
              type="button"
              onClick={() => void loadRadarData()}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-gh-accent px-4 py-1.5 text-sm font-medium text-gh-bg hover:opacity-90"
            >
              <RefreshCw className="h-4 w-4" />
              重新加载
            </button>
          </div>
        )}

        {!loading && !error && data && (
          <>
            {/* 顶部综合分析区：今日雷达研判 */}
            <DigestPanel
              data={data}
              aiOnly={aiOnly}
              selectedAiTag={selectedAiTag}
              onSelectAiTrack={handleSelectAiTrack}
            />

            <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
              {/* 左侧主栏：GitHub 开源趋势榜单（约 60%） */}
              <GitHubPanel
                github={data.github}
                aiOnly={aiOnly}
                selectedAiTag={selectedAiTag}
                onSelectAiTag={setSelectedAiTag}
                searchQuery={searchQuery}
              />

              {/* 右侧副栏：AI 行业最新动态（约 40%） */}
              <NewsPanel news={data.ai_news} searchQuery={searchQuery} />
            </div>
          </>
        )}
      </main>
    </div>
  );
}
