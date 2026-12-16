"""Gemini Flash 批处理中文摘要、分类打标与本地缓存模块。"""

from __future__ import annotations

import json
import logging
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Literal

from pydantic import BaseModel, Field

from scripts.config import (
    AI_KEYWORDS,
    AI_TAG_RULES,
    AI_TOPICS,
    CACHE_TTL_DAYS,
    GEMINI_API_KEY,
    GEMINI_MODEL,
    LLM_BATCH_SIZE,
    LLM_CACHE_PATH,
)

logger = logging.getLogger(__name__)


# ============================================================
# Pydantic Structured Outputs Schema 定义
# ============================================================

class RepoEnrichResult(BaseModel):
    """单个 GitHub 仓库的 LLM 富化输出结构。"""

    full_name: str = Field(description="仓库全名，与输入完全一致")
    is_ai: bool = Field(description="是否属于 AI / 大模型 / 机器学习 / Agent / AI 基础设施范畴")
    ai_tags: list[str] = Field(
        default_factory=list,
        description="最多 2 个英文 AI 细分标签，如 ['LLM', 'Inference']、['Agent', 'Browser']",
    )
    summary_zh: str = Field(description="45 字以内的中文技术亮点总结，保留核心英文专有名词")


class RepoEnrichBatch(BaseModel):
    """GitHub 仓库批处理响应包装结构。"""

    items: list[RepoEnrichResult]


class NewsEnrichResult(BaseModel):
    """单条 AI 行业资讯的 LLM 富化输出结构。"""

    id: str = Field(description="资讯 ID，与输入完全一致")
    category: Literal["model", "breakthrough", "industry"] = Field(
        description="严格归入 model(新模型) / breakthrough(技术突破) / industry(行业动态)"
    )
    title_zh: str = Field(description="准确、克制的中文技术新闻标题")
    summary_zh: str = Field(description="65 字以内的中文核心摘要，说明发布了什么/突破了什么/解决什么问题")
    tags: list[str] = Field(
        default_factory=list,
        description="1 到 3 个关键词标签",
    )


class NewsEnrichBatch(BaseModel):
    """AI 行业资讯批处理响应包装结构。"""

    items: list[NewsEnrichResult]


class DigestHighlightSchema(BaseModel):
    """今日雷达研判中的单条必看推荐。"""

    title: str = Field(description="仓库 full_name 或精炼资讯标题")
    kind: Literal["repo", "news"] = Field(description="推荐类型：repo 或 news")
    reason: str = Field(description="20 字以内的全栈/AI 落地推荐理由")
    url: str = Field(description="严格来自输入数据的原始链接")


class RadarDigestSchema(BaseModel):
    """顶部今日雷达研判结构化输出。"""

    headline: str = Field(description="35 字以内的今日核心趋势一句话总览")
    trends: list[str] = Field(description="2 到 3 条跨源趋势洞察，每条 55 字以内")
    highlights: list[DigestHighlightSchema] = Field(description="2 到 3 个最值得关注或试用的项目/动态")


# ============================================================
# 本地持久化缓存（7 天有效期）
# ============================================================

class LLMCache:
    """管理 cache/llm_cache.json，避免重复调用 Gemini 消耗免费额度。"""

    def __init__(self, path: Path = LLM_CACHE_PATH, ttl_days: int = CACHE_TTL_DAYS) -> None:
        self.path = path
        self.ttl = timedelta(days=ttl_days)
        self._data: dict[str, dict[str, Any]] = {}
        self.load()

    def _is_expired(self, cached_at: str, now: datetime) -> bool:
        try:
            dt = datetime.fromisoformat(cached_at.replace("Z", "+00:00"))
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return (now - dt) > self.ttl
        except (ValueError, AttributeError):
            return True

    def load(self) -> None:
        """从磁盘加载缓存并自动淘汰过期条目。"""
        if not self.path.exists():
            self._data = {}
            return
        try:
            raw = json.loads(self.path.read_text(encoding="utf-8"))
            if not isinstance(raw, dict):
                self._data = {}
                return
            now = datetime.now(timezone.utc)
            self._data = {
                k: v
                for k, v in raw.items()
                if isinstance(v, dict) and not self._is_expired(str(v.get("cached_at", "")), now)
            }
        except Exception as exc:
            logger.warning("读取 LLM 缓存失败，将重置缓存: %s", exc)
            self._data = {}

    def get(self, key: str) -> dict[str, Any] | None:
        """获取未过期的缓存条目。"""
        entry = self._data.get(key)
        if not entry:
            return None
        if self._is_expired(str(entry.get("cached_at", "")), datetime.now(timezone.utc)):
            self._data.pop(key, None)
            return None
        return entry.get("data")

    def set(self, key: str, payload: dict[str, Any]) -> None:
        """写入一条带当前 UTC 时间戳的缓存记录。"""
        self._data[key] = {
            "cached_at": datetime.now(timezone.utc).isoformat(),
            "data": payload,
        }

    def save(self) -> None:
        """将当前有效缓存持久化到磁盘。"""
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self.path.write_text(
            json.dumps(self._data, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )


# ============================================================
# 本地规则降级（无 API Key 或接口异常时兜底，不写入持久化缓存）
# ============================================================

def fallback_enrich_repo(repo: dict[str, Any]) -> dict[str, Any]:
    """基于关键词规则生成 GitHub 仓库的兜底 AI 判定与中文摘要。"""
    full_name = repo.get("full_name", "")
    description = repo.get("description_en", "") or ""
    topics = [str(t).lower() for t in (repo.get("topics") or [])]
    haystack = f" {full_name} {description} {' '.join(topics)} ".lower()

    is_ai = bool(repo.get("is_ai_hint")) or bool(set(topics) & AI_TOPICS) or any(
        kw in haystack for kw in AI_KEYWORDS
    )

    ai_tags: list[str] = []
    if is_ai:
        for tag_name, keywords in AI_TAG_RULES.items():
            if any(kw in haystack for kw in keywords):
                ai_tags.append(tag_name)
            if len(ai_tags) >= 2:
                break
        if not ai_tags:
            ai_tags = ["LLM"]

    language = repo.get("language") or "开源"
    short_desc = description[:90].rstrip(".")
    summary_zh = f"{language} 开源项目：{short_desc}" if short_desc else f"{language} 热门开源仓库 {full_name}"
    if len(summary_zh) > 45:
        summary_zh = summary_zh[:44] + "…"

    return {
        "is_ai": is_ai,
        "ai_tags": ai_tags[:2],
        "summary_zh": summary_zh,
    }


def fallback_enrich_news(item: dict[str, Any]) -> dict[str, Any]:
    """基于来源提示生成 AI 资讯的兜底分类与摘要。"""
    category = item.get("category_hint") or "industry"
    if category not in ("model", "breakthrough", "industry"):
        category = "industry"

    title_en = (item.get("title_en") or "").strip()
    raw_summary = (item.get("raw_summary") or title_en).strip()

    title_zh = title_en[:60] + ("…" if len(title_en) > 60 else "")
    summary_zh = raw_summary[:64] + ("…" if len(raw_summary) > 64 else "")

    haystack = f" {title_en} {raw_summary} ".lower()
    tags: list[str] = []
    for tag_name, keywords in AI_TAG_RULES.items():
        if any(kw in haystack for kw in keywords):
            tags.append(tag_name)
        if len(tags) >= 3:
            break
    if not tags:
        tags = ["AI"]

    return {
        "category": category,
        "title_zh": title_zh,
        "summary_zh": summary_zh,
        "tags": tags[:3],
    }


# ============================================================
# Gemini Structured Outputs 批处理调用
# ============================================================

def _create_gemini_client() -> Any:
    """按需初始化 google-genai 客户端。"""
    from google import genai

    return genai.Client(api_key=GEMINI_API_KEY)


def _call_gemini_structured(
    client: Any,
    prompt: str,
    response_schema: type[BaseModel],
    max_retries: int = 2,
) -> BaseModel | None:
    """调用 Gemini Flash Structured Outputs 接口，支持简单退避重试。"""
    from google.genai import types

    for attempt in range(max_retries + 1):
        try:
            response = client.models.generate_content(
                model=GEMINI_MODEL,
                contents=prompt,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=response_schema,
                    temperature=0.2,
                ),
            )
            text = (response.text or "").strip()
            if not text:
                raise ValueError("Gemini 返回空响应")
            return response_schema.model_validate_json(text)
        except Exception as exc:
            logger.warning("Gemini 调用失败 (第 %d 次尝试): %s", attempt + 1, exc)
            if attempt < max_retries:
                time.sleep(2 * (attempt + 1))
    return None


def _chunk_list(items: list[Any], size: int) -> list[list[Any]]:
    return [items[i : i + size] for i in range(0, len(items), size)]


def enrich_repos(
    repos: list[dict[str, Any]],
    cache: LLMCache,
    skip_llm: bool = False,
) -> dict[str, dict[str, Any]]:
    """批量富化 GitHub 仓库列表，返回 full_name -> {is_ai, ai_tags, summary_zh} 映射。"""
    results: dict[str, dict[str, Any]] = {}
    pending: list[dict[str, Any]] = []

    for repo in repos:
        full_name = repo["full_name"]
        cache_key = f"repo:{full_name}"
        cached = cache.get(cache_key)
        if cached is not None:
            results[full_name] = cached
        else:
            pending.append(repo)

    logger.info("GitHub 仓库命中缓存 %d 条，待处理 %d 条", len(results), len(pending))

    if not pending:
        return results

    if skip_llm or not GEMINI_API_KEY:
        if not GEMINI_API_KEY and not skip_llm:
            logger.info("未检测到 GEMINI_API_KEY，使用本地规则降级生成仓库摘要（不写入持久化缓存）")
        for repo in pending:
            results[repo["full_name"]] = fallback_enrich_repo(repo)
        return results

    client = _create_gemini_client()
    for batch in _chunk_list(pending, LLM_BATCH_SIZE):
        payload = [
            {
                "full_name": r["full_name"],
                "language": r.get("language", ""),
                "topics": r.get("topics", [])[:8],
                "description_en": r.get("description_en", "")[:300],
            }
            for r in batch
        ]
        prompt = (
            "你是一位资深全栈与 AI 技术编辑。请对以下 GitHub 仓库进行分类与中文技术摘要总结：\n"
            "要求：\n"
            "1. is_ai: 是否属于 AI / 大模型 / 机器学习 / Agent / RAG / AI 基础设施范畴。\n"
            "2. ai_tags: 若 is_ai 为 true，给出最多 2 个英文标签（优先从 Agent, LLM, Inference, Multimodal, RAG, Infra 中选取）；非 AI 返回空数组。\n"
            "3. summary_zh: 45 字以内的简体中文一句话技术亮点总结，保留核心英文专有名词（如 MCP、RAG、vLLM、Rust）。\n\n"
            f"待处理仓库 JSON：\n{json.dumps(payload, ensure_ascii=False)}"
        )

        parsed = _call_gemini_structured(client, prompt, RepoEnrichBatch)
        parsed_map: dict[str, RepoEnrichResult] = {}
        if isinstance(parsed, RepoEnrichBatch):
            parsed_map = {item.full_name: item for item in parsed.items}

        for repo in batch:
            full_name = repo["full_name"]
            item = parsed_map.get(full_name)
            if item is not None:
                enriched = {
                    "is_ai": bool(item.is_ai),
                    "ai_tags": [str(t) for t in item.ai_tags[:2]] if item.is_ai else [],
                    "summary_zh": item.summary_zh.strip()[:60],
                }
                cache.set(f"repo:{full_name}", enriched)
                results[full_name] = enriched
            else:
                results[full_name] = fallback_enrich_repo(repo)

    return results


def enrich_news(
    news_items: list[dict[str, Any]],
    cache: LLMCache,
    skip_llm: bool = False,
) -> dict[str, dict[str, Any]]:
    """批量富化 AI 行业资讯列表，返回 id -> {category, title_zh, summary_zh, tags} 映射。"""
    results: dict[str, dict[str, Any]] = {}
    pending: list[dict[str, Any]] = []

    for item in news_items:
        item_id = item["id"]
        cache_key = f"news:{item_id}"
        cached = cache.get(cache_key)
        if cached is not None:
            results[item_id] = cached
        else:
            pending.append(item)

    logger.info("AI 资讯命中缓存 %d 条，待处理 %d 条", len(results), len(pending))

    if not pending:
        return results

    if skip_llm or not GEMINI_API_KEY:
        if not GEMINI_API_KEY and not skip_llm:
            logger.info("未检测到 GEMINI_API_KEY，使用本地规则降级生成资讯摘要（不写入持久化缓存）")
        for item in pending:
            results[item["id"]] = fallback_enrich_news(item)
        return results

    client = _create_gemini_client()
    for batch in _chunk_list(pending, LLM_BATCH_SIZE):
        payload = [
            {
                "id": n["id"],
                "source": n.get("source", ""),
                "category_hint": n.get("category_hint", "industry"),
                "title_en": n.get("title_en", ""),
                "raw_summary": n.get("raw_summary", "")[:320],
            }
            for n in batch
        ]
        prompt = (
            "你是一位专业的 AI 行业技术情报编辑。请对以下英文 AI 资讯生成中文标题、核心摘要与分类：\n"
            "要求：\n"
            "1. category: 严格从 'model'（新模型/官方发布）、'breakthrough'（技术突破/前沿论文）、'industry'（行业动态/社区热点）中选择其一。\n"
            "2. title_zh: 准确、克制的简体中文技术新闻标题，保留专有名词。\n"
            "3. summary_zh: 65 字以内的核心摘要，明确说明发布了什么、突破了什么指标或解决了什么问题。\n"
            "4. tags: 1 到 3 个简短英文或中文关键词标签。\n\n"
            f"待处理资讯 JSON：\n{json.dumps(payload, ensure_ascii=False)}"
        )

        parsed = _call_gemini_structured(client, prompt, NewsEnrichBatch)
        parsed_map: dict[str, NewsEnrichResult] = {}
        if isinstance(parsed, NewsEnrichBatch):
            parsed_map = {item.id: item for item in parsed.items}

        for item in batch:
            item_id = item["id"]
            res = parsed_map.get(item_id)
            if res is not None:
                enriched = {
                    "category": res.category,
                    "title_zh": res.title_zh.strip(),
                    "summary_zh": res.summary_zh.strip()[:90],
                    "tags": [str(t) for t in res.tags[:3]] or ["AI"],
                }
                cache.set(f"news:{item_id}", enriched)
                results[item_id] = enriched
            else:
                results[item_id] = fallback_enrich_news(item)

    return results


# ============================================================
# 顶部“今日雷达研判（Radar Digest）”跨源综合分析
# ============================================================

def fallback_radar_digest(
    github_output: dict[str, dict[str, list[dict[str, Any]]]],
    news_formatted: list[dict[str, Any]],
) -> dict[str, Any]:
    """当跳过 LLM 或调用异常时，基于当日榜单与资讯生成结构化兜底研判。"""
    daily_top = (github_output.get("daily") or {}).get("all") or []
    surging_top = (github_output.get("surging") or {}).get("all") or []

    trends: list[str] = []
    if surging_top:
        top_surging = surging_top[0]
        trends.append(
            f"飙升榜黑马 {top_surging['full_name']} 增速领先（{top_surging['delta_text']}），值得评估接入。"
        )
    if daily_top:
        top_daily = daily_top[0]
        trends.append(
            f"日榜领跑项目 {top_daily['full_name']} 聚焦 {top_daily.get('language', '开源')} 生态，社区关注度持续走高。"
        )
    if news_formatted:
        top_news = news_formatted[0]
        trends.append(f"行业侧重点关注：{top_news['title_zh']}。")

    highlights: list[dict[str, str]] = []
    if surging_top:
        r = surging_top[0]
        highlights.append(
            {
                "title": r["full_name"],
                "kind": "repo",
                "reason": r.get("delta_text") or "飙升榜热度第一",
                "url": r["url"],
            }
        )
    if daily_top and (not surging_top or daily_top[0]["full_name"] != surging_top[0]["full_name"]):
        r = daily_top[0]
        highlights.append(
            {
                "title": r["full_name"],
                "kind": "repo",
                "reason": r.get("delta_text") or "今日趋势榜首",
                "url": r["url"],
            }
        )
    if news_formatted:
        n = news_formatted[0]
        highlights.append(
            {
                "title": n["title_zh"],
                "kind": "news",
                "reason": f"来自 {n.get('source', 'AI 动态')}",
                "url": n["url"],
            }
        )

    return {
        "headline": "今日开源生态持续向 Agent 自动化与高性能推理基建聚焦。",
        "trends": trends[:3] or ["今日榜单与行业动态已更新，可按赛道标签快速筛选查看。"],
        "highlights": highlights[:3],
        "generated_by": "fallback",
    }


def generate_radar_digest(
    github_output: dict[str, dict[str, list[dict[str, Any]]]],
    news_formatted: list[dict[str, Any]],
    skip_llm: bool = False,
) -> dict[str, Any]:
    """调用一次 Gemini 3.8 Flash，从全栈与 AI 落地视角综合研判当日趋势。"""
    if skip_llm or not GEMINI_API_KEY:
        return fallback_radar_digest(github_output, news_formatted)

    daily_sample = [
        {
            "full_name": r["full_name"],
            "language": r.get("language", ""),
            "delta_text": r.get("delta_text", ""),
            "ai_tags": r.get("ai_tags", []),
            "summary_zh": r.get("summary_zh", ""),
            "url": r["url"],
        }
        for r in ((github_output.get("daily") or {}).get("all") or [])[:10]
    ]
    surging_sample = [
        {
            "full_name": r["full_name"],
            "language": r.get("language", ""),
            "delta_text": r.get("delta_text", ""),
            "ai_tags": r.get("ai_tags", []),
            "summary_zh": r.get("summary_zh", ""),
            "url": r["url"],
        }
        for r in ((github_output.get("surging") or {}).get("all") or [])[:10]
    ]
    news_sample = [
        {
            "category": n["category"],
            "source": n["source"],
            "title_zh": n["title_zh"],
            "summary_zh": n["summary_zh"],
            "url": n["url"],
        }
        for n in news_formatted[:15]
    ]

    valid_urls = {
        item["url"]
        for item in daily_sample + surging_sample + news_sample
        if item.get("url")
    }

    prompt = (
        "你是一位拥有 10 年以上经验的高级全栈工程师与 AI 架构师。"
        "请站在「全栈工程与 AI 应用落地」视角，结合以下今日 GitHub 日榜、飙升榜黑马以及 AI 行业最新动态，"
        "提炼一份高信息密度的中文跨源情报研判：\n"
        "要求：\n"
        "1. headline: 35 字以内的一句话总览，点明今日最值得关注的技术风向或工程落地主线。\n"
        "2. trends: 2 到 3 条跨源洞察（每条 55 字以内），尽量把开源工具趋势与模型/行业动态串联起来。\n"
        "3. highlights: 精选 2 到 3 个最值得试用或跟进的仓库/资讯，reason 控制在 20 字以内，url 必须原样复制输入中的对应 url。\n\n"
        f"数据输入 JSON：\n{json.dumps({'daily': daily_sample, 'surging': surging_sample, 'news': news_sample}, ensure_ascii=False)}"
    )

    try:
        client = _create_gemini_client()
        parsed = _call_gemini_structured(client, prompt, RadarDigestSchema)
        if isinstance(parsed, RadarDigestSchema):
            highlights = [
                {
                    "title": h.title.strip(),
                    "kind": h.kind,
                    "reason": h.reason.strip()[:30],
                    "url": h.url.strip(),
                }
                for h in parsed.highlights
                if h.url.strip() in valid_urls
            ][:3]
            if not highlights:
                highlights = fallback_radar_digest(github_output, news_formatted)["highlights"]

            return {
                "headline": parsed.headline.strip()[:60],
                "trends": [t.strip()[:80] for t in parsed.trends if t.strip()][:3],
                "highlights": highlights,
                "generated_by": "gemini",
            }
    except Exception as exc:
        logger.warning("生成今日雷达研判失败，已降级为本地汇总: %s", exc)

    return fallback_radar_digest(github_output, news_formatted)
