"""全局配置、数据源定义与环境变量管理。"""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

# 项目根目录与关键文件路径
ROOT_DIR = Path(__file__).resolve().parent.parent
OUTPUT_DATA_PATH = ROOT_DIR / "public" / "data" / "latest.json"
LLM_CACHE_PATH = ROOT_DIR / "cache" / "llm_cache.json"

# 优先加载项目根目录下的 .env（本地调试用）
load_dotenv(ROOT_DIR / ".env")

# 环境变量读取
GEMINI_API_KEY: str = os.getenv("GEMINI_API_KEY", "").strip()
GITHUB_TOKEN: str = os.getenv("GITHUB_TOKEN", "").strip()
GEMINI_MODEL: str = os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip() or "gemini-2.5-flash"

# 榜单与流水线核心参数
BOARD_LIMIT: int = 20
NEWS_HOURS_WINDOW: int = 72
NEWS_MAX_ITEMS: int = 45
CACHE_TTL_DAYS: int = 7
LLM_BATCH_SIZE: int = 18
HTTP_TIMEOUT: float = 20.0

# 通用 HTTP 请求头
DEFAULT_USER_AGENT: str = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
)

# GitHub AI 主题集合与关键词规则（用于本地初筛与无 Key 时的降级判定）
AI_TOPICS: set[str] = {
    "ai",
    "artificial-intelligence",
    "llm",
    "llms",
    "large-language-models",
    "machine-learning",
    "deep-learning",
    "agent",
    "agents",
    "ai-agent",
    "ai-agents",
    "rag",
    "multimodal",
    "inference",
    "diffusion",
    "generative-ai",
    "vlm",
    "mcp",
    "transformer",
    "transformers",
}

AI_KEYWORDS: tuple[str, ...] = (
    "llm",
    "large language model",
    "gpt",
    "claude",
    "gemini",
    "deepseek",
    "qwen",
    "llama",
    "agent",
    "multi-agent",
    "rag",
    "retrieval-augmented",
    "vector database",
    "embedding",
    "diffusion",
    "stable diffusion",
    "multimodal",
    "vision-language",
    "vlm",
    "inference",
    "vllm",
    "sglang",
    "ollama",
    "mcp",
    "model context protocol",
    "pytorch",
    "transformer",
    "neural network",
    "machine learning",
    "deep learning",
    "fine-tuning",
    "quantization",
    "gguf",
    "cuda",
    "ai ",
    " ai",
)

# AI 细分标签规则映射（降级打标与规范化使用）
AI_TAG_RULES: dict[str, tuple[str, ...]] = {
    "Agent": ("agent", "multi-agent", "mcp", "browser-use", "workflow", "automation", "autonomous"),
    "LLM": ("llm", "language model", "gpt", "claude", "gemini", "deepseek", "qwen", "llama", "chat"),
    "Inference": ("inference", "vllm", "sglang", "llama.cpp", "quantization", "gguf", "tensorrt", "serving"),
    "Multimodal": ("multimodal", "vision", "vlm", "diffusion", "image", "video", "audio", "speech", "whisper"),
    "RAG": ("rag", "retrieval", "vector", "embedding", "qdrant", "milvus", "knowledge graph"),
    "Infra": ("infra", "runtime", "kernel", "cuda", "gpu", "distributed", "gateway", "sdk"),
}

# AI 行业官方博客 RSS 数据源
RSS_FEEDS: list[dict[str, str]] = [
    {
        "name": "OpenAI News",
        "url": "https://openai.com/news/rss.xml",
        "default_category": "model",
    },
    {
        "name": "Google DeepMind Blog",
        "url": "https://deepmind.google/blog/rss.xml",
        "default_category": "model",
    },
    {
        "name": "Hugging Face Blog",
        "url": "https://huggingface.co/blog/feed.xml",
        "default_category": "model",
    },
    {
        "name": "Anthropic News",
        "url": "https://www.anthropic.com/news/rss.xml",
        "default_category": "model",
    },
    {
        "name": "Qwen Blog",
        "url": "https://qwenlm.github.io/blog/index.xml",
        "default_category": "model",
    },
    {
        "name": "DeepSeek Releases",
        "url": "https://github.com/deepseek-ai/DeepSeek-V3/releases.atom",
        "default_category": "model",
    },
]

# Hugging Face Daily Papers 与 Hacker News API 地址
HF_DAILY_PAPERS_URL: str = "https://huggingface.co/api/daily_papers"
HN_ALGOLIA_URL: str = (
    "https://hn.algolia.com/api/v1/search_by_date"
    "?query=AI+OR+LLM+OR+agent&tags=story&numericFilters=points>100"
)


def get_github_headers() -> dict[str, str]:
    """构造 GitHub API 请求头，自动附带 GITHUB_TOKEN（如有）。"""
    headers = {
        "Accept": "application/vnd.github+json",
        "User-Agent": DEFAULT_USER_AGENT,
        "X-GitHub-Api-Version": "2022-11-28",
    }
    if GITHUB_TOKEN:
        headers["Authorization"] = f"Bearer {GITHUB_TOKEN}"
    return headers
