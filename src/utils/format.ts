/**
 * 格式化 Star 数量，例如 28400 -> "28.4k"，152000 -> "152k"
 */
export function formatStars(stars: number): string {
  if (stars >= 100_000) {
    return `${Math.round(stars / 1000)}k`;
  }
  if (stars >= 1000) {
    return `${(stars / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  }
  return String(stars);
}

/**
 * 将 ISO 8601 时间转换为中文相对时间（如 "2 小时前"、"3 天前"）
 */
export function formatRelativeTime(isoString: string): string {
  const targetTime = new Date(isoString).getTime();
  if (Number.isNaN(targetTime)) {
    return '未知时间';
  }

  const diffSeconds = Math.floor((Date.now() - targetTime) / 1000);
  if (diffSeconds < 60) {
    return '刚刚';
  }

  const diffMinutes = Math.floor(diffSeconds / 60);
  if (diffMinutes < 60) {
    return `${diffMinutes} 分钟前`;
  }

  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) {
    return `${diffHours} 小时前`;
  }

  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 30) {
    return `${diffDays} 天前`;
  }

  const diffMonths = Math.floor(diffDays / 30);
  return `${diffMonths} 个月前`;
}

/** GitHub 主流编程语言对应圆点颜色映射表 */
const LANGUAGE_COLORS: Record<string, string> = {
  Python: '#3572A5',
  TypeScript: '#3178c6',
  JavaScript: '#f1e05a',
  Rust: '#dea584',
  Go: '#00ADD8',
  'C++': '#f34b7d',
  C: '#555555',
  Java: '#b07219',
  Swift: '#F05138',
  Zig: '#ec915c',
  Shell: '#89e051',
};

/**
 * 获取编程语言对应的 GitHub 风格徽章颜色
 */
export function getLanguageColor(language: string): string {
  return LANGUAGE_COLORS[language] ?? '#8b949e';
}
