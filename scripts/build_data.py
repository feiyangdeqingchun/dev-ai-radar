"""数据流水线主入口：采集 GitHub 榜单与 AI 动态，调用 Gemini 富化并输出 public/data/latest.json。"""

from __future__ import annotations

import argparse
import json
import logging
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

# 确保无论以 python scripts/build_data.py 还是 python -m scripts.build_data 运行均可正确导入
ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

from scripts.config import BOARD_LIMIT, OUTPUT_DATA_PATH
from scripts.fetch_github import fetch_all_boards
from scripts.fetch_news import fetch_all_news
from scripts.llm_enricher import LLMCache, enrich_news, enrich_repos, generate_radar_digest

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("build_data")

TZ_SHANGHAI = timezone(timedelta(hours=8))


def _format_repo_item(
    raw: dict[str, Any],
    enriched: dict[str, Any],
    rank: int,
    include_velocity: bool = False,
) -> dict[str, Any]:
    """按前后端数据契约组装单条 GitHubRepoItem。"""
    item: dict[str, Any] = {
        "rank": rank,
        "full_name": raw["full_name"],
        "url": raw["url"],
        "description_en": raw.get("description_en", ""),
        "summary_zh": enriched["summary_zh"],
        "language": raw.get("language") or "Unknown",
        "stars": int(raw.get("stars") or 0),
        "delta_text": raw.get("delta_text") or "",
        "is_ai": bool(enriched["is_ai"]),
        "ai_tags": list(enriched.get("ai_tags") or []),
        "topics": list(raw.get("topics") or []),
        "created_at": raw.get("created_at") or "",
        "updated_at": raw.get("updated_at") or "",
    }
    if include_velocity and raw.get("velocity_score") is not None:
        item["velocity_score"] = float(raw["velocity_score"])
    return item


def assemble_payload(
    boards: dict[str, dict[str, list[dict[str, Any]]]],
    repo_enrichments: dict[str, dict[str, Any]],
    news_items: list[dict[str, Any]],
    news_enrichments: dict[str, dict[str, Any]],
    updated_at: str | None = None,
    digest: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """将抓取结果与 LLM 富化结果组装为符合 SPEC.md 第 4 节的完整 JSON 契约。"""
    github_output: dict[str, dict[str, list[dict[str, Any]]]] = {}
    total_repos = 0
    ai_repos = 0

    for board_key in ("all_time", "daily", "weekly", "surging"):
        board = boards.get(board_key, {"all": [], "ai": []})
        is_surging = board_key == "surging"

        all_formatted: list[dict[str, Any]] = []
        for idx, raw in enumerate(board.get("all", [])[:BOARD_LIMIT], start=1):
            enr = repo_enrichments.get(raw["full_name"], {"is_ai": False, "ai_tags": [], "summary_zh": ""})
            all_formatted.append(_format_repo_item(raw, enr, rank=idx, include_velocity=is_surging))

        # AI 榜单优先从 ai 候选池筛选 is_ai=True，不足时从 all 中补充 is_ai=True 的项目
        ai_candidates: list[dict[str, Any]] = []
        seen_ai: set[str] = set()
        for raw in board.get("ai", []) + board.get("all", []):
            name = raw["full_name"]
            if name in seen_ai:
                continue
            enr = repo_enrichments.get(name, {"is_ai": False, "ai_tags": [], "summary_zh": ""})
            if enr.get("is_ai"):
                seen_ai.add(name)
                ai_candidates.append(raw)
            if len(ai_candidates) >= BOARD_LIMIT:
                break

        ai_formatted: list[dict[str, Any]] = []
        for idx, raw in enumerate(ai_candidates[:BOARD_LIMIT], start=1):
            enr = repo_enrichments[raw["full_name"]]
            ai_formatted.append(_format_repo_item(raw, enr, rank=idx, include_velocity=is_surging))

        github_output[board_key] = {
            "all": all_formatted,
            "ai": ai_formatted,
        }
        total_repos += len(all_formatted) + len(ai_formatted)
        ai_repos += len(ai_formatted)

    news_formatted: list[dict[str, Any]] = []
    for raw in news_items:
        enr = news_enrichments[raw["id"]]
        news_formatted.append(
            {
                "id": raw["id"],
                "category": enr["category"],
                "title_en": raw["title_en"],
                "title_zh": enr["title_zh"],
                "summary_zh": enr["summary_zh"],
                "source": raw["source"],
                "url": raw["url"],
                "published_at": raw["published_at"],
                "tags": list(enr.get("tags") or []),
            }
        )

    payload: dict[str, Any] = {
        "updated_at": updated_at or datetime.now(TZ_SHANGHAI).isoformat(timespec="seconds"),
        "stats": {
            "total_repos_tracked": total_repos,
            "ai_repos_count": ai_repos,
            "news_count": len(news_formatted),
        },
        "github": github_output,
        "ai_news": news_formatted,
    }
    if digest is not None:
        payload["digest"] = digest
    return payload


def run_pipeline(skip_llm: bool = False, dry_run: bool = False) -> dict[str, Any]:
    """执行完整采集、缓存富化与 JSON 输出流程。"""
    cache = LLMCache()

    boards = fetch_all_boards()
    unique_repos_map: dict[str, dict[str, Any]] = {}
    for board in boards.values():
        for bucket in ("all", "ai"):
            for repo in board.get(bucket, []):
                unique_repos_map.setdefault(repo["full_name"], repo)

    logger.info("去重后共需处理 GitHub 仓库 %d 个", len(unique_repos_map))
    repo_enrichments = enrich_repos(list(unique_repos_map.values()), cache=cache, skip_llm=skip_llm)

    news_items = fetch_all_news()
    logger.info("去重后共获取近 72 小时 AI 动态 %d 条", len(news_items))
    news_enrichments = enrich_news(news_items, cache=cache, skip_llm=skip_llm)

    payload = assemble_payload(boards, repo_enrichments, news_items, news_enrichments)
    payload["digest"] = generate_radar_digest(payload["github"], payload["ai_news"], skip_llm=skip_llm)

    if dry_run:
        logger.info("dry-run 模式：跳过写入 latest.json 与 llm_cache.json")
    else:
        OUTPUT_DATA_PATH.parent.mkdir(parents=True, exist_ok=True)
        OUTPUT_DATA_PATH.write_text(
            json.dumps(payload, ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        cache.save()
        logger.info("已更新数据文件: %s", OUTPUT_DATA_PATH)

    return payload


def main() -> None:
    parser = argparse.ArgumentParser(description="Dev & AI Radar 数据采集与生成流水线")
    parser.add_argument("--skip-llm", action="store_true", help="跳过 Gemini 调用，仅使用规则降级")
    parser.add_argument("--dry-run", action="store_true", help="试运行模式，不落盘写入数据与缓存文件")
    args = parser.parse_args()

    payload = run_pipeline(skip_llm=args.skip_llm, dry_run=args.dry_run)
    logger.info("流水线执行完成，统计信息: %s", payload["stats"])


if __name__ == "__main__":
    main()
