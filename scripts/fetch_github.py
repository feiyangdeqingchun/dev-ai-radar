"""GitHub 四大榜单数据抓取与飙升榜速率计算模块。"""

from __future__ import annotations

import logging
import re
from datetime import datetime, timedelta, timezone
from typing import Any

import httpx
from bs4 import BeautifulSoup

from scripts.config import (
    AI_KEYWORDS,
    AI_TOPICS,
    DEFAULT_USER_AGENT,
    HTTP_TIMEOUT,
    get_github_headers,
)

logger = logging.getLogger(__name__)

GITHUB_SEARCH_API = "https://api.github.com/search/repositories"
GITHUB_REPO_API = "https://api.github.com/repos"
GITHUB_TRENDING_BASE = "https://github.com/trending"

# 补充抓取的 Trending 语言页，确保全量不足 20 条与 AI 专项均能补齐候选池
TRENDING_EXTRA_LANGUAGES: tuple[str, ...] = (
    "python",
    "typescript",
    "rust",
    "go",
    "jupyter-notebook",
)


def _parse_int(text: str) -> int:
    """从包含逗号或空白的数字文本中提取整数。"""
    digits = re.sub(r"[^\d]", "", text or "")
    return int(digits) if digits else 0


def _parse_iso_datetime(iso_str: str) -> datetime | None:
    """解析 ISO 8601 时间字符串为带 UTC 时区的 datetime。"""
    if not iso_str:
        return None
    try:
        normalized = iso_str.replace("Z", "+00:00")
        dt = datetime.fromisoformat(normalized)
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        return None


def calculate_velocity_score(
    stars: int,
    created_at: str,
    now: datetime | None = None,
) -> tuple[float, int]:
    """计算飙升榜日均获星速率：stars / max(days_since_created, 1)。

    返回 (velocity_score, days_since_created)。
    """
    current_time = now or datetime.now(timezone.utc)
    created_dt = _parse_iso_datetime(created_at)
    if created_dt is None:
        days_since_created = 1
    else:
        delta_days = (current_time - created_dt).days
        days_since_created = max(delta_days, 1)

    velocity = round(stars / days_since_created, 1)
    return velocity, days_since_created


def is_ai_candidate(full_name: str, description: str, topics: list[str] | None = None) -> bool:
    """基于仓库名、英文描述与 Topics 进行 AI 领域初筛。"""
    topic_set = {t.lower().strip() for t in (topics or [])}
    if topic_set & AI_TOPICS:
        return True

    haystack = f" {full_name} {description} {' '.join(topic_set)} ".lower()
    return any(keyword in haystack for keyword in AI_KEYWORDS)


def _normalize_search_repo(item: dict[str, Any], delta_text: str = "") -> dict[str, Any]:
    """将 GitHub Search/REST API 返回的仓库对象标准化为内部字典。"""
    full_name = item.get("full_name", "")
    stars = int(item.get("stargazers_count") or 0)
    description = (item.get("description") or "").strip()
    topics = [str(t) for t in (item.get("topics") or [])]
    language = item.get("language") or "Unknown"
    created_at = item.get("created_at") or datetime.now(timezone.utc).isoformat()
    updated_at = item.get("updated_at") or created_at

    return {
        "full_name": full_name,
        "url": item.get("html_url") or f"https://github.com/{full_name}",
        "description_en": description or "No description provided.",
        "language": language,
        "stars": stars,
        "delta_text": delta_text,
        "topics": topics,
        "created_at": created_at,
        "updated_at": updated_at,
        "is_ai_hint": is_ai_candidate(full_name, description, topics),
    }


def _search_github_repos(
    client: httpx.Client,
    query: str,
    per_page: int = 30,
    sort: str = "stars",
) -> list[dict[str, Any]]:
    """调用 GitHub Search Repositories API。"""
    params = {
        "q": query,
        "sort": sort,
        "order": "desc",
        "per_page": per_page,
    }
    try:
        resp = client.get(GITHUB_SEARCH_API, params=params, headers=get_github_headers())
        resp.raise_for_status()
        data = resp.json()
        return data.get("items", []) or []
    except Exception as exc:
        logger.warning("GitHub Search API 请求失败 (%s): %s", query, exc)
        return []


def _parse_trending_html(html: str, since: str) -> list[dict[str, Any]]:
    """解析 GitHub Trending 页面 HTML，提取仓库列表与周期 Star 增量。"""
    soup = BeautifulSoup(html, "html.parser")
    articles = soup.select("article.Box-row")
    results: list[dict[str, Any]] = []

    delta_suffix = "today" if since == "daily" else "this week"

    for article in articles:
        title_link = article.select_one("h2 a")
        if title_link is None:
            continue

        href = (title_link.get("href") or "").strip("/")
        parts = [p.strip() for p in href.split("/") if p.strip()]
        if len(parts) != 2:
            continue
        full_name = f"{parts[0]}/{parts[1]}"

        desc_el = article.select_one("p")
        description = desc_el.get_text(" ", strip=True) if desc_el else ""

        lang_el = article.select_one('[itemprop="programmingLanguage"]')
        language = lang_el.get_text(strip=True) if lang_el else "Unknown"

        stars_link = article.select_one(f'a[href="/{full_name}/stargazers"]')
        stars = _parse_int(stars_link.get_text(strip=True)) if stars_link else 0

        delta_el = article.select_one("span.d-inline-block.float-sm-right")
        delta_num = _parse_int(delta_el.get_text(strip=True)) if delta_el else 0
        delta_text = f"+{delta_num:,} {delta_suffix}" if delta_num > 0 else f"Trending {delta_suffix}"

        results.append(
            {
                "full_name": full_name,
                "url": f"https://github.com/{full_name}",
                "description_en": description or "No description provided.",
                "language": language,
                "stars": stars,
                "delta_text": delta_text,
                "topics": [],
                "created_at": "",
                "updated_at": "",
                "is_ai_hint": is_ai_candidate(full_name, description, []),
            }
        )

    return results


def _fetch_trending_page(client: httpx.Client, since: str, language: str = "") -> list[dict[str, Any]]:
    """抓取指定时间窗口与语言的 GitHub Trending 页面。"""
    url = f"{GITHUB_TRENDING_BASE}/{language}" if language else GITHUB_TRENDING_BASE
    headers = {
        "User-Agent": DEFAULT_USER_AGENT,
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "en-US,en;q=0.9",
    }
    try:
        resp = client.get(url, params={"since": since}, headers=headers)
        resp.raise_for_status()
        return _parse_trending_html(resp.text, since)
    except Exception as exc:
        logger.warning("抓取 GitHub Trending 失败 (%s, since=%s): %s", url, since, exc)
        return []


def _enrich_repo_metadata(
    client: httpx.Client,
    repos: list[dict[str, Any]],
    metadata_cache: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """通过 GitHub REST API 批量补全 Trending 仓库的缺失元数据。"""
    now_iso = datetime.now(timezone.utc).isoformat()
    enriched: list[dict[str, Any]] = []
    rate_limited = False

    for repo in repos:
        full_name = repo["full_name"]
        meta = metadata_cache.get(full_name)

        if meta is None and not rate_limited:
            try:
                resp = client.get(f"{GITHUB_REPO_API}/{full_name}", headers=get_github_headers())
                if resp.status_code in (403, 429):
                    logger.warning("GitHub REST API 触发速率限制，保留 HTML 抓取元数据")
                    rate_limited = True
                elif resp.status_code == 200:
                    meta = resp.json()
                    metadata_cache[full_name] = meta
            except Exception as exc:
                logger.debug("补全仓库元数据失败 (%s): %s", full_name, exc)

        merged = dict(repo)
        if meta:
            merged["description_en"] = (meta.get("description") or merged["description_en"]).strip()
            merged["language"] = meta.get("language") or merged["language"]
            merged["stars"] = int(meta.get("stargazers_count") or merged["stars"])
            merged["topics"] = [str(t) for t in (meta.get("topics") or [])]
            merged["created_at"] = meta.get("created_at") or now_iso
            merged["updated_at"] = meta.get("updated_at") or now_iso
            merged["is_ai_hint"] = is_ai_candidate(
                full_name,
                merged["description_en"],
                merged["topics"],
            )
        else:
            merged["created_at"] = merged["created_at"] or now_iso
            merged["updated_at"] = merged["updated_at"] or now_iso

        enriched.append(merged)

    return enriched


def _dedupe_repos(repos: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """按 full_name 去重，保留首次出现的顺序。"""
    seen: set[str] = set()
    unique: list[dict[str, Any]] = []
    for repo in repos:
        name = repo["full_name"].lower()
        if not name or name in seen:
            continue
        seen.add(name)
        unique.append(repo)
    return unique


def _fetch_trending_board(
    client: httpx.Client,
    since: str,
    metadata_cache: dict[str, dict[str, Any]],
) -> dict[str, list[dict[str, Any]]]:
    """抓取日榜或周榜，分离出全量候选池与充足的 AI 候选池。"""
    global_repos = _fetch_trending_page(client, since=since)

    # 补充主流 AI 语言 Trending 候选池
    extra_pool: list[dict[str, Any]] = []
    for lang in TRENDING_EXTRA_LANGUAGES:
        extra_pool.extend(_fetch_trending_page(client, since=since, language=lang))

    # 全量候选优先保留全局 Trending 主页顺序，不足时从各语言热门页去重补齐
    all_candidates = _dedupe_repos(global_repos + extra_pool)[:25]
    ai_candidates = _dedupe_repos(
        [r for r in global_repos if r.get("is_ai_hint")]
        + [r for r in extra_pool if r.get("is_ai_hint")]
    )

    # 若 Trending 页面 AI 候选仍不足 30 条，用 Search API 近期高星 AI 项目兜底
    if len(ai_candidates) < 30:
        days_back = 7 if since == "daily" else 30
        pushed_after = (datetime.now(timezone.utc) - timedelta(days=days_back)).strftime("%Y-%m-%d")
        fallback_items = _search_github_repos(
            client,
            query=f"(topic:ai OR topic:llm OR topic:agent) pushed:>={pushed_after} stars:>200",
            per_page=35,
        )
        suffix = "today" if since == "daily" else "this week"
        for item in fallback_items:
            normalized = _normalize_search_repo(item, delta_text=f"Hot {suffix}")
            normalized["is_ai_hint"] = True
            ai_candidates.append(normalized)
        ai_candidates = _dedupe_repos(ai_candidates)

    return {
        "all": _enrich_repo_metadata(client, all_candidates[:25], metadata_cache),
        "ai": _enrich_repo_metadata(client, ai_candidates[:35], metadata_cache),
    }


def _fetch_all_time_board(client: httpx.Client) -> dict[str, list[dict[str, Any]]]:
    """抓取总榜 Top 候选池（全量 + AI 专项）。"""
    all_raw = _search_github_repos(client, query="stars:>20000", per_page=30)
    ai_topic_raw = _search_github_repos(
        client,
        query="(topic:ai OR topic:llm OR topic:machine-learning OR topic:deep-learning OR topic:agent) stars:>5000",
        per_page=50,
    )
    ai_keyword_raw = _search_github_repos(
        client,
        query='(llm OR "large language model" OR "ai agent" OR transformers OR diffusion OR vllm) stars:>8000',
        per_page=30,
    )

    all_list = [_normalize_search_repo(item, delta_text="All-time Top") for item in all_raw]
    ai_list = []
    for item in ai_topic_raw + ai_keyword_raw:
        repo = _normalize_search_repo(item, delta_text="AI Top")
        repo["is_ai_hint"] = True
        ai_list.append(repo)

    ai_unique = _dedupe_repos(ai_list)
    ai_unique.sort(key=lambda r: r["stars"], reverse=True)

    return {
        "all": _dedupe_repos(all_list)[:25],
        "ai": ai_unique[:45],
    }


def _fetch_surging_board(client: httpx.Client) -> dict[str, list[dict[str, Any]]]:
    """抓取近 30 天内创建且快速增长的飙升榜候选池，按 velocity_score 降序排列。"""
    now = datetime.now(timezone.utc)
    thirty_days_ago = (now - timedelta(days=30)).strftime("%Y-%m-%d")

    all_raw = _search_github_repos(
        client,
        query=f"created:>={thirty_days_ago} stars:>150",
        per_page=60,
    )
    ai_raw = _search_github_repos(
        client,
        query=f"(topic:ai OR topic:llm OR topic:agent OR topic:rag OR topic:multimodal) created:>={thirty_days_ago} stars:>100",
        per_page=40,
    )

    def _with_velocity(raw_items: list[dict[str, Any]], force_ai: bool = False) -> list[dict[str, Any]]:
        scored: list[dict[str, Any]] = []
        for item in raw_items:
            repo = _normalize_search_repo(item)
            velocity, days_since = calculate_velocity_score(
                repo["stars"],
                repo["created_at"],
                now=now,
            )
            repo["velocity_score"] = velocity
            repo["delta_text"] = f"创建 {days_since} 天 · 日均 +{round(velocity)} ★"
            if force_ai:
                repo["is_ai_hint"] = True
            scored.append(repo)
        scored.sort(key=lambda r: (r.get("velocity_score") or 0.0, r["stars"]), reverse=True)
        return scored

    all_scored = _dedupe_repos(_with_velocity(all_raw))
    ai_from_all = [r for r in all_scored if r.get("is_ai_hint")]
    ai_scored = _dedupe_repos(ai_from_all + _with_velocity(ai_raw, force_ai=True))
    ai_scored.sort(key=lambda r: (r.get("velocity_score") or 0.0, r["stars"]), reverse=True)

    return {
        "all": all_scored[:25],
        "ai": ai_scored[:28],
    }


def fetch_all_boards() -> dict[str, dict[str, list[dict[str, Any]]]]:
    """抓取 GitHub 四大核心榜单候选池。"""
    metadata_cache: dict[str, dict[str, Any]] = {}
    with httpx.Client(timeout=HTTP_TIMEOUT, follow_redirects=True) as client:
        logger.info("开始抓取 GitHub 总榜...")
        all_time = _fetch_all_time_board(client)

        logger.info("开始抓取 GitHub 日榜...")
        daily = _fetch_trending_board(client, since="daily", metadata_cache=metadata_cache)

        logger.info("开始抓取 GitHub 周榜...")
        weekly = _fetch_trending_board(client, since="weekly", metadata_cache=metadata_cache)

        logger.info("开始抓取 GitHub 飙升榜...")
        surging = _fetch_surging_board(client)

    return {
        "all_time": all_time,
        "daily": daily,
        "weekly": weekly,
        "surging": surging,
    }
