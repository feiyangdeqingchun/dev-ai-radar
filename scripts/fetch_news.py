"""AI 行业动态多源聚合、去重与时间窗口过滤模块。"""

from __future__ import annotations

import hashlib
import logging
import re
from datetime import datetime, timedelta, timezone
from difflib import SequenceMatcher
from email.utils import parsedate_to_datetime
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlparse, urlunparse

import feedparser
import httpx

from scripts.config import (
    DEFAULT_USER_AGENT,
    HF_DAILY_PAPERS_URL,
    HN_ALGOLIA_URL,
    HTTP_TIMEOUT,
    NEWS_HOURS_WINDOW,
    NEWS_MAX_ITEMS,
    RSS_FEEDS,
)

logger = logging.getLogger(__name__)

# 需要剔除的常见 URL 跟踪参数
TRACKING_QUERY_KEYS: set[str] = {
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "ref",
    "source",
    "fbclid",
    "gclid",
}


def normalize_url(url: str) -> str:
    """规范化 URL：统一主机名小写、移除跟踪查询参数与末尾斜杠。"""
    raw = (url or "").strip()
    if not raw:
        return ""

    parsed = urlparse(raw)
    clean_query = [
        (k, v)
        for k, v in parse_qsl(parsed.query, keep_blank_values=False)
        if k.lower() not in TRACKING_QUERY_KEYS
    ]
    clean_path = parsed.path.rstrip("/") or "/"
    normalized = urlunparse(
        (
            parsed.scheme.lower() or "https",
            parsed.netloc.lower(),
            clean_path,
            "",
            urlencode(clean_query),
            "",
        )
    )
    return normalized


def make_news_id(url: str) -> str:
    """生成规范化 URL 的 SHA256 前 16 位十六进制标识。"""
    canonical = normalize_url(url)
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()[:16]


def _clean_html_summary(text: str) -> str:
    """清理 RSS 摘要中的 HTML 标签并压缩多余空白。"""
    no_tags = re.sub(r"<[^>]+>", " ", text or "")
    return re.sub(r"\s+", " ", no_tags).strip()[:400]


def _parse_datetime(value: str | None) -> datetime | None:
    """兼容解析 ISO 8601 与 RFC 2822 日期格式为 UTC datetime。"""
    if not value:
        return None
    text = value.strip()
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
    except ValueError:
        pass

    try:
        dt = parsedate_to_datetime(text)
        return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)
    except (TypeError, ValueError):
        return None


def _title_similarity(a: str, b: str) -> float:
    """计算两条英文标题的相似度（0.0 - 1.0）。"""
    return SequenceMatcher(None, a.lower().strip(), b.lower().strip()).ratio()


def _fetch_rss_news(client: httpx.Client) -> list[dict[str, Any]]:
    """抓取官方博客 RSS/Atom 订阅源。"""
    items: list[dict[str, Any]] = []
    headers = {"User-Agent": DEFAULT_USER_AGENT}

    for feed_cfg in RSS_FEEDS:
        name = feed_cfg["name"]
        url = feed_cfg["url"]
        default_category = feed_cfg.get("default_category", "model")
        try:
            resp = client.get(url, headers=headers)
            resp.raise_for_status()
            parsed = feedparser.parse(resp.text)
            for entry in parsed.entries[:15]:
                link = normalize_url(entry.get("link", ""))
                title = (entry.get("title") or "").strip()
                if not link or not title:
                    continue

                raw_date = entry.get("published") or entry.get("updated") or ""
                dt = _parse_datetime(raw_date)
                if dt is None and entry.get("published_parsed"):
                    dt = datetime(*entry.published_parsed[:6], tzinfo=timezone.utc)
                if dt is None:
                    dt = datetime.now(timezone.utc)

                raw_summary = entry.get("summary") or entry.get("description") or title
                items.append(
                    {
                        "id": make_news_id(link),
                        "category_hint": default_category,
                        "title_en": title,
                        "raw_summary": _clean_html_summary(raw_summary),
                        "source": name,
                        "url": link,
                        "published_at": dt.isoformat(),
                    }
                )
        except Exception as exc:
            logger.warning("抓取 RSS 源失败 (%s): %s", name, exc)

    return items


def _fetch_hf_daily_papers(client: httpx.Client) -> list[dict[str, Any]]:
    """抓取 Hugging Face Daily Papers API，按热度取当日 Top 15。"""
    items: list[dict[str, Any]] = []
    try:
        resp = client.get(HF_DAILY_PAPERS_URL, headers={"User-Agent": DEFAULT_USER_AGENT})
        resp.raise_for_status()
        payload = resp.json()
        if not isinstance(payload, list):
            return []

        # 按 paper.upvotes 降序取前 15
        sorted_papers = sorted(
            payload,
            key=lambda x: int((x.get("paper") or {}).get("upvotes") or 0),
            reverse=True,
        )[:15]

        for entry in sorted_papers:
            paper = entry.get("paper") or {}
            paper_id = paper.get("id") or ""
            title = (paper.get("title") or entry.get("title") or "").strip()
            if not paper_id or not title:
                continue

            link = normalize_url(f"https://huggingface.co/papers/{paper_id}")
            published = _parse_datetime(entry.get("publishedAt") or paper.get("publishedAt"))
            published_dt = published or datetime.now(timezone.utc)
            summary = (paper.get("summary") or title).strip()

            items.append(
                {
                    "id": make_news_id(link),
                    "category_hint": "breakthrough",
                    "title_en": title,
                    "raw_summary": _clean_html_summary(summary),
                    "source": "Hugging Face Daily Papers",
                    "url": link,
                    "published_at": published_dt.isoformat(),
                }
            )
    except Exception as exc:
        logger.warning("抓取 Hugging Face Daily Papers 失败: %s", exc)

    return items


def _fetch_hn_ai_news(client: httpx.Client) -> list[dict[str, Any]]:
    """抓取 Hacker News Algolia 高分 AI 讨论。"""
    items: list[dict[str, Any]] = []
    try:
        resp = client.get(HN_ALGOLIA_URL, headers={"User-Agent": DEFAULT_USER_AGENT})
        resp.raise_for_status()
        hits = (resp.json() or {}).get("hits") or []

        for hit in hits[:25]:
            title = (hit.get("title") or "").strip()
            object_id = hit.get("objectID") or ""
            raw_url = hit.get("url") or (
                f"https://news.ycombinator.com/item?id={object_id}" if object_id else ""
            )
            link = normalize_url(raw_url)
            if not title or not link:
                continue

            dt = _parse_datetime(hit.get("created_at")) or datetime.now(timezone.utc)
            points = hit.get("points") or 0
            comments = hit.get("num_comments") or 0
            raw_summary = f"{title} (HN {points} points, {comments} comments)"

            items.append(
                {
                    "id": make_news_id(link),
                    "category_hint": "industry",
                    "title_en": title,
                    "raw_summary": raw_summary,
                    "source": "Hacker News",
                    "url": link,
                    "published_at": dt.isoformat(),
                }
            )
    except Exception as exc:
        logger.warning("抓取 Hacker News 失败: %s", exc)

    return items


def deduplicate_and_filter_news(
    raw_items: list[dict[str, Any]],
    now: datetime | None = None,
    hours_window: int = NEWS_HOURS_WINDOW,
    max_items: int = NEWS_MAX_ITEMS,
    similarity_threshold: float = 0.85,
) -> list[dict[str, Any]]:
    """按时间窗口过滤、规范化 URL 精确去重与标题相似度去重。"""
    current_time = now or datetime.now(timezone.utc)
    cutoff = current_time - timedelta(hours=hours_window)

    # 先按发布时间降序排序，保证重复条目优先保留最新发布或高优先级来源
    dated_items: list[tuple[datetime, dict[str, Any]]] = []
    for item in raw_items:
        dt = _parse_datetime(item.get("published_at"))
        if dt is None:
            continue
        if dt >= cutoff:
            dated_items.append((dt, item))

    dated_items.sort(key=lambda pair: pair[0], reverse=True)

    seen_urls: set[str] = set()
    kept_titles: list[str] = []
    result: list[dict[str, Any]] = []

    for _, item in dated_items:
        canonical_url = normalize_url(item.get("url", ""))
        title = (item.get("title_en") or "").strip()
        if not canonical_url or not title:
            continue

        if canonical_url in seen_urls:
            continue

        if any(_title_similarity(title, existing) >= similarity_threshold for existing in kept_titles):
            continue

        seen_urls.add(canonical_url)
        kept_titles.append(title)
        normalized_item = dict(item)
        normalized_item["url"] = canonical_url
        normalized_item["id"] = make_news_id(canonical_url)
        result.append(normalized_item)

        if len(result) >= max_items:
            break

    return result


def fetch_all_news() -> list[dict[str, Any]]:
    """聚合全量 AI 行业最新动态并完成去重过滤。"""
    raw_items: list[dict[str, Any]] = []
    with httpx.Client(timeout=HTTP_TIMEOUT, follow_redirects=True) as client:
        raw_items.extend(_fetch_rss_news(client))
        raw_items.extend(_fetch_hf_daily_papers(client))
        raw_items.extend(_fetch_hn_ai_news(client))

    return deduplicate_and_filter_news(raw_items)
