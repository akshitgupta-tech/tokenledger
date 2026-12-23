#!/usr/bin/env python3
"""Sync live LLM chat, embedding, FX, and subscription data into site/data/models.json.

Stdlib-only. Uses urllib first (for GitHub Actions and direct egress), and falls
back to `gh api` when raw.githubusercontent.com is blocked in restricted environments.
Strictly sanitizes upstream keys, names, and numeric bounds before writing output.
"""

from __future__ import annotations

import datetime as dt
import json
import math
import re
import shutil
import subprocess
import sys
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
CONFIG_MONETIZATION = ROOT / "config" / "monetization.json"
OUT_DIR = ROOT / "site" / "data"
OUT_MODELS = OUT_DIR / "models.json"
OUT_MONETIZATION = OUT_DIR / "monetization.json"

LITELLM_RAW_URL = (
    "https://raw.githubusercontent.com/BerriAI/litellm/main/model_prices_and_context_window.json"
)
LITELLM_GH_PATH = "repos/BerriAI/litellm/contents/model_prices_and_context_window.json"
FX_API_URL = "https://open.er-api.com/v6/latest/USD"

SAFE_KEY_RE = re.compile(r"^[A-Za-z0-9._:/-]{1,90}$")
UNSAFE_NAME_CHARS_RE = re.compile(r"[\x00-\x1f\x7f<>\"'`]")

PROVIDERS = {
    "openai": "OpenAI",
    "anthropic": "Anthropic",
    "gemini": "Google Gemini",
    "deepseek": "DeepSeek",
    "xai": "xAI",
    "mistral": "Mistral",
    "groq": "Groq",
    "qwen": "Qwen (Alibaba)",
    "moonshot": "Moonshot (Kimi)",
    "zai": "Z.ai (GLM)",
}

EMBED_PROVIDERS = {
    "openai": "OpenAI",
    "gemini": "Google Gemini",
    "cohere": "Cohere",
    "mistral": "Mistral",
}

EXCLUDED_SUBSTRINGS = (
    "audio",
    "realtime",
    "search",
    "transcribe",
    "tts",
    "image",
    "guard",
    "safeguard",
    "robotics",
    "computer-use",
    "customtools",
    "vision-exp",
    "experimental",
    "cyber",
    "rosalind",
    "daybreak",
    "chat-latest",
    "gv2",
    "non-reasoning",
    "-reasoning",
    "-beta",
    "-preview",
    "deep-research",
    "mamba",
    "fim",
    "code-agent",
    "voxtral",
    "latest",
    "1106",
    "16k",
    "3.5-turbo",
)

ALLOWLIST_FRAGMENTS = (
    "codestral-latest",
    "devstral-latest",
    "devstral-small-latest",
    "gemini-3.1-pro-preview",
    "gemini-3-flash-preview",
)

DATED_SUFFIX_RE = re.compile(r"-(202\d{5}|202\d-\d{2}-\d{2}|\d{4})$")
BAD_OPENAI_NAMES = {"gpt-4", "gpt-4-turbo", "chat-latest"}
NOISY_MISTRAL_NAMES = {
    "mistral-5-0-flash",
    "mistral-5-0-nano",
    "mistral-code-latest",
    "devstral-medium-latest",
    "magistral-medium-latest",
    "magistral-small-latest",
    "glm-5-latest",
    "ministral-3b-latest",
}

PROVIDER_CAPS = {
    "openai": 12,
    "anthropic": 9,
    "gemini": 10,
    "deepseek": 7,
    "xai": 5,
    "mistral": 7,
    "groq": 4,
    "qwen": 4,
    "moonshot": 3,
    "zai": 3,
}

PRIORITY_KEYWORDS = (
    "gpt-6.3",
    "gpt-6.2",
    "gpt-6.1",
    "gpt-6-",
    "gpt-5.6",
    "gpt-5.5",
    "gpt-5.4",
    "gpt-5-mini",
    "gpt-5-nano",
    "gpt-5",
    "gpt-4.1",
    "gpt-4o",
    "o4-mini",
    "o3-mini",
    "o3",
    "claude-sonnet-5-5",
    "claude-opus-5-6",
    "claude-haiku-5-5",
    "claude-fable-5-2",
    "claude-sonnet-5",
    "claude-opus-5",
    "claude-sonnet-4-6",
    "claude-opus-4-6",
    "claude-haiku-4-5",
    "gemini-4-neon",
    "gemini-4-carbon",
    "gemini-4-hydrogen",
    "gemini-4-argon",
    "gemini-3.8-flash",
    "gemini-3.5-flash",
    "gemini-3.1-pro-preview",
    "gemini-3.1-flash-lite",
    "gemini-2.5-pro",
    "gemini-2.5-flash",
    "deepseek-v4-pro",
    "deepseek-v4-flash",
    "deepseek-v3.2",
    "deepseek-r1",
    "deepseek-reasoner",
    "deepseek-chat",
    "deepseek-coder",
    "grok-4.7",
    "grok-4.6",
    "grok-4.5",
    "grok-4.3",
    "grok-4.20",
    "mistral-large-3",
    "mistral-medium-3",
    "mistral-5-flash",
    "mistral-5-nano",
    "devstral-latest",
    "codestral-latest",
    "ministral-8b",
    "gpt-oss-120b",
    "gpt-oss-20b",
    "qwen3.8-27b",
    "qwen3.8-max",
    "qwen3.8-flash",
    "qwen3.7-max",
    "qwen3.5-flash",
    "kimi-k3.1-pro",
    "kimi-k3",
    "kimi-k2.7-code",
    "glm-5.3",
    "glm-5.2",
    "glm-5.1",
)

GPU_PROFILES = [
    {
        "id": "rtx-4090",
        "name": "RTX 4090 (24 GB)",
        "hourly_usd": 0.44,
        "vram_gb": 24,
        "typical_models": "8B–14B (Q4/Q8)",
        "tokens_per_sec": 75,
        "notes": "Low-cost single-card baseline for small open-weight models and lightweight extraction.",
    },
    {
        "id": "l40s-48",
        "name": "L40S (48 GB)",
        "hourly_usd": 0.89,
        "vram_gb": 48,
        "typical_models": "24B–32B (Q4/FP8)",
        "tokens_per_sec": 95,
        "notes": "Sweet spot for mid-sized coding and RAG generation models with vLLM batching.",
    },
    {
        "id": "a100-80",
        "name": "A100 SXM (80 GB)",
        "hourly_usd": 1.69,
        "vram_gb": 80,
        "typical_models": "32B–70B (Q4/FP8)",
        "tokens_per_sec": 115,
        "notes": "Reliable high-VRAM workhorse for 70B quantized serving and large KV caches.",
    },
    {
        "id": "h100-80",
        "name": "H100 SXM (80 GB)",
        "hourly_usd": 2.69,
        "vram_gb": 80,
        "typical_models": "70B+ FP8 / high QPS",
        "tokens_per_sec": 240,
        "notes": "High-throughput flagship GPU for latency-sensitive production traffic.",
    },
]

DEFAULT_FX_RATES = {
    "USD": 1.0,
    "INR": 86.5,
    "EUR": 0.92,
    "GBP": 0.79,
}

SUBSCRIPTION_PLANS = [
    {"id": "chatgpt-plus", "name": "ChatGPT Plus", "monthly_usd": 20, "provider": "OpenAI", "notes": "Individual flat plan for everyday chat and coding."},
    {"id": "claude-pro", "name": "Claude Pro", "monthly_usd": 20, "provider": "Anthropic", "notes": "Individual flat plan with standard usage limits."},
    {"id": "google-ai-pro", "name": "Google AI Pro", "monthly_usd": 20, "provider": "Google Gemini", "notes": "Flat consumer tier with Gemini reasoning access."},
    {"id": "claude-max-5x", "name": "Claude Max 5x", "monthly_usd": 100, "provider": "Anthropic", "notes": "Heavy individual agentic and coding tier."},
    {"id": "pro-max-200", "name": "ChatGPT Pro / Claude Max 20x", "monthly_usd": 200, "provider": "OpenAI / Anthropic", "notes": "Power-user flat tier for continuous coding agents."},
    {"id": "google-ai-ultra", "name": "Google AI Ultra", "monthly_usd": 250, "provider": "Google Gemini", "notes": "Highest consumer flat-rate tier."},
]


def is_finite_pos(val: Any, upper: float) -> bool:
    return (
        isinstance(val, (int, float))
        and not isinstance(val, bool)
        and math.isfinite(val)
        and 0 < val <= upper
    )


def sanitize_display_name(name: str) -> str:
    cleaned = UNSAFE_NAME_CHARS_RE.sub("", name).strip()
    cleaned = re.sub(r"\s+", " ", cleaned)
    return cleaned[:64]


def fetch_litellm_pricing() -> dict[str, Any]:
    """Fetch raw pricing JSON via urllib, falling back to `gh api`."""
    req = urllib.request.Request(
        LITELLM_RAW_URL,
        headers={"User-Agent": "TokenLedger-PricingSync/1.1"},
    )
    try:
        with urllib.request.urlopen(req, timeout=15) as resp:
            if resp.status == 200:
                return json.loads(resp.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
        print(f"[sync_pricing] urllib fetch failed ({exc}); trying gh api fallback...", file=sys.stderr)

    try:
        proc = subprocess.run(
            [
                "gh",
                "api",
                LITELLM_GH_PATH,
                "-H",
                "Accept: application/vnd.github.raw",
            ],
            check=True,
            capture_output=True,
            text=True,
            timeout=30,
        )
        return json.loads(proc.stdout)
    except (FileNotFoundError, subprocess.SubprocessError, json.JSONDecodeError) as exc:
        raise RuntimeError(f"Failed to fetch LiteLLM pricing via urllib and gh api: {exc}") from exc


def fetch_fx_rates() -> tuple[dict[str, float], bool]:
    """Fetch live USD FX rates from open.er-api.com with bounds validation and fallback."""
    req = urllib.request.Request(
        FX_API_URL,
        headers={"User-Agent": "TokenLedger-FXSync/1.1"},
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            if resp.status == 200:
                data = json.loads(resp.read().decode("utf-8"))
                rates = data.get("rates") if isinstance(data, dict) else None
                if isinstance(rates, dict):
                    inr = rates.get("INR")
                    eur = rates.get("EUR")
                    gbp = rates.get("GBP")
                    if (
                        isinstance(inr, (int, float)) and 50 < inr < 150
                        and isinstance(eur, (int, float)) and 0.5 < eur < 1.5
                        and isinstance(gbp, (int, float)) and 0.4 < gbp < 1.3
                    ):
                        return (
                            {
                                "USD": 1.0,
                                "INR": round(float(inr), 2),
                                "EUR": round(float(eur), 4),
                                "GBP": round(float(gbp), 4),
                            },
                            True,
                        )
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError, OSError) as exc:
        print(f"[sync_pricing] Live FX fetch skipped ({exc}); using default FX rates.", file=sys.stderr)
    return dict(DEFAULT_FX_RATES), False


def normalize_model_id(raw_key: str, provider: str) -> str:
    key = raw_key.strip()
    if key.startswith(f"{provider}/"):
        key = key[len(provider) + 1 :]
    if key.startswith("dashscope/"):
        key = key[len("dashscope/") :]
    if "/" in key:
        key = key.split("/")[-1]
    return key


def slugify(text: str) -> str:
    slug = re.sub(r"[^a-z0-9.]+", "-", text.lower()).strip("-")
    slug = slug.replace(".", "-")
    return re.sub(r"-+", "-", slug)


def pretty_display_name(model_id: str, provider: str) -> str:
    exact = {
        "o1": "o1",
        "o3": "o3",
        "o3-mini": "o3-mini",
        "o4-mini": "o4-mini",
        "gpt-oss-120b": "GPT-OSS 120B",
        "gpt-oss-20b": "GPT-OSS 20B",
        "qwen3.8-27b": "Qwen 3.8 27B",
        "qwen3.8-max": "Qwen 3.8 Max",
        "qwen3.8-flash": "Qwen 3.8 Flash",
        "qwen3.7-max": "Qwen 3.7 Max",
        "qwen3.5-flash": "Qwen 3.5 Flash",
        "kimi-k3.1-pro": "Kimi K3.1 Pro",
        "kimi-k3": "Kimi K3",
        "kimi-k2.7-code": "Kimi K2.7 Code",
        "glm-5.3": "GLM 5.3",
        "glm-5.2": "GLM 5.2",
        "glm-5.1": "GLM 5.1",
        "deepseek-r1": "DeepSeek R1",
        "deepseek-chat": "DeepSeek Chat",
        "deepseek-coder": "DeepSeek Coder",
        "deepseek-reasoner": "DeepSeek Reasoner",
        "codestral-latest": "Codestral",
        "devstral-latest": "Devstral",
        "devstral-small-latest": "Devstral Small",
        "gemini-3.1-pro-preview": "Gemini 3.1 Pro",
        "gemini-3-flash-preview": "Gemini 3 Flash",
    }
    if model_id in exact:
        return sanitize_display_name(exact[model_id])

    cleaned = model_id.replace("-latest", "")
    tokens = cleaned.split("-")
    out: list[str] = []
    for tok in tokens:
        tl = tok.lower()
        if tl == "gpt":
            out.append("GPT")
        elif tl == "deepseek":
            out.append("DeepSeek")
        elif tl == "glm":
            out.append("GLM")
        elif tl == "kimi":
            out.append("Kimi")
        elif tl == "qwen":
            out.append("Qwen")
        elif tl == "oss":
            out.append("OSS")
        elif re.fullmatch(r"v\d+(?:\.\d+)?", tl):
            out.append(tl.upper())
        elif re.fullmatch(r"\d+[bm]", tl):
            out.append(tl.upper())
        elif re.fullmatch(r"k\d+(?:\.\d+)?", tl):
            out.append(tl.upper())
        elif tl in {"4o", "3.5"}:
            out.append(tl)
        else:
            out.append(tok.capitalize())

    name = " ".join(out)
    if provider in {"anthropic", "mistral"}:
        name = re.sub(r"\b([345])\s+([0-9])\b", r"\1.\2", name)
    name = re.sub(r"\bGPT\s+(\d+(?:\.\d+)?)", r"GPT-\1", name)
    name = name.replace("GPT- 4o", "GPT-4o")
    return sanitize_display_name(name)


def infer_tier(output_per_m: float) -> str:
    if output_per_m <= 1.5:
        return "fast"
    if output_per_m <= 10.0:
        return "balanced"
    return "frontier"


def resolve_dashscope_provider(model_id: str) -> str | None:
    low = model_id.lower()
    if any(x in low for x in ("-vl-", "-thinking", "-instruct", "preview", "fast-preview")):
        return None
    if low.startswith("qwen"):
        return "qwen"
    if low.startswith("kimi"):
        return "moonshot"
    if low.startswith("glm"):
        return "zai"
    return None


def is_excluded_chat_model(raw_key: str, model_id: str, provider: str) -> bool:
    if not SAFE_KEY_RE.fullmatch(raw_key):
        return True
    if raw_key.startswith("ft:") or ":" in model_id:
        return True
    if model_id in BAD_OPENAI_NAMES:
        return True
    if provider == "mistral" and model_id in NOISY_MISTRAL_NAMES:
        return True
    if DATED_SUFFIX_RE.search(model_id):
        return True

    low = model_id.lower()
    if low in ALLOWLIST_FRAGMENTS:
        return False

    for frag in EXCLUDED_SUBSTRINGS:
        if frag in low:
            return True

    if provider == "anthropic" and "mythos" in low:
        return True
    if provider == "gemini" and ("latest" in low or "preview" in low):
        return True
    return False


def priority_score(model_id: str) -> tuple[int, str]:
    low = model_id.lower()
    for idx, kw in enumerate(PRIORITY_KEYWORDS):
        if low == kw:
            return (idx, model_id)
    for idx, kw in enumerate(PRIORITY_KEYWORDS):
        if low.startswith(kw):
            return (idx + 100, model_id)
    return (1000, model_id)


def default_embedding_dims(model_id: str) -> int:
    low = model_id.lower()
    if "3-large" in low:
        return 3072
    if "3-small" in low or "ada-002" in low or "gemini-embedding" in low:
        return 1536
    if "light" in low:
        return 384
    if "embed" in low:
        return 1024
    return 1024


def extract_long_ctx(info: dict[str, Any]) -> dict[str, Any]:
    for threshold, suffix in ((200_000, "200k_tokens"), (272_000, "272k_tokens")):
        li = info.get(f"input_cost_per_token_above_{suffix}")
        if is_finite_pos(li, 500e-6):
            lo = info.get(f"output_cost_per_token_above_{suffix}")
            lc = info.get(f"cache_read_input_token_cost_above_{suffix}")
            return {
                "long_ctx_threshold": threshold,
                "long_ctx_input_per_m": round(float(li) * 1_000_000, 4),
                "long_ctx_output_per_m": round(float(lo) * 1_000_000, 4) if is_finite_pos(lo, 500e-6) else None,
                "long_ctx_cache_read_per_m": round(float(lc) * 1_000_000, 4) if is_finite_pos(lc, 500e-6) else None,
            }
    return {
        "long_ctx_threshold": None,
        "long_ctx_input_per_m": None,
        "long_ctx_output_per_m": None,
        "long_ctx_cache_read_per_m": None,
    }


def extract_chat_models(raw: dict[str, Any]) -> list[dict[str, Any]]:
    dedup: dict[tuple[str, str], dict[str, Any]] = {}
    base_providers = {"openai", "anthropic", "gemini", "deepseek", "xai", "mistral", "groq"}

    for raw_key, info in raw.items():
        if not isinstance(raw_key, str) or not SAFE_KEY_RE.fullmatch(raw_key):
            continue
        if not isinstance(info, dict):
            continue
        if info.get("mode") != "chat":
            continue

        lit_provider = info.get("litellm_provider")
        model_id = normalize_model_id(raw_key, str(lit_provider or ""))
        if lit_provider in base_providers:
            provider = str(lit_provider)
        elif lit_provider == "dashscope":
            mapped = resolve_dashscope_provider(model_id)
            if not mapped:
                continue
            provider = mapped
        else:
            continue

        ic = info.get("input_cost_per_token")
        oc = info.get("output_cost_per_token")
        if not is_finite_pos(ic, 500e-6) or not is_finite_pos(oc, 500e-6):
            continue

        if is_excluded_chat_model(raw_key, model_id, provider):
            continue

        key = (provider, model_id)
        if key in dedup and raw_key.startswith(f"{lit_provider}/"):
            continue

        input_per_m = round(float(ic) * 1_000_000, 4)
        output_per_m = round(float(oc) * 1_000_000, 4)
        if not (0 < input_per_m <= 500 and 0 < output_per_m <= 500):
            continue

        cache_raw = info.get("cache_read_input_token_cost")
        cache_per_m = (
            round(float(cache_raw) * 1_000_000, 4)
            if is_finite_pos(cache_raw, 500e-6)
            else None
        )
        cache_write_raw = info.get("cache_creation_input_token_cost")
        cache_write_per_m = (
            round(float(cache_write_raw) * 1_000_000, 4)
            if is_finite_pos(cache_write_raw, 500e-6)
            else None
        )

        long_ctx = extract_long_ctx(info)
        ctx = info.get("max_input_tokens") or info.get("max_tokens") or 128000
        if not isinstance(ctx, (int, float)) or ctx <= 0:
            ctx = 128000
        max_out = info.get("max_output_tokens") or min(int(ctx), 16384)
        if not isinstance(max_out, (int, float)) or max_out <= 0:
            max_out = min(int(ctx), 16384)

        display_name = pretty_display_name(model_id, provider)
        if not display_name:
            continue

        dedup[key] = {
            "slug": slugify(model_id),
            "id": model_id,
            "litellm_key": raw_key,
            "display_name": display_name,
            "provider": provider,
            "provider_label": PROVIDERS[provider],
            "input_per_m": input_per_m,
            "output_per_m": output_per_m,
            "cache_read_per_m": cache_per_m,
            "cache_write_per_m": cache_write_per_m,
            "long_ctx_threshold": long_ctx["long_ctx_threshold"],
            "long_ctx_input_per_m": long_ctx["long_ctx_input_per_m"],
            "long_ctx_output_per_m": long_ctx["long_ctx_output_per_m"],
            "long_ctx_cache_read_per_m": long_ctx["long_ctx_cache_read_per_m"],
            "context_window": int(ctx),
            "max_output_tokens": int(max_out),
            "tier": infer_tier(output_per_m),
        }

    seen_slugs: set[str] = set()
    by_provider: dict[str, list[dict[str, Any]]] = {p: [] for p in PROVIDERS}
    for item in dedup.values():
        by_provider[item["provider"]].append(item)

    selected: list[dict[str, Any]] = []
    for provider, items in by_provider.items():
        items.sort(key=lambda m: (priority_score(m["id"])[0], -m["output_per_m"], m["id"]))
        cap = PROVIDER_CAPS.get(provider, 8)
        for item in items[:cap]:
            slug = item["slug"]
            if slug in seen_slugs:
                slug = f"{provider}-{slug}"
                item["slug"] = slug
            seen_slugs.add(slug)
            selected.append(item)

    selected.sort(key=lambda m: (m["provider_label"], m["output_per_m"], m["input_per_m"]))
    return selected


def extract_embedding_models(raw: dict[str, Any]) -> list[dict[str, Any]]:
    dedup: dict[tuple[str, str], dict[str, Any]] = {}
    for raw_key, info in raw.items():
        if not isinstance(raw_key, str) or not SAFE_KEY_RE.fullmatch(raw_key):
            continue
        if not isinstance(info, dict):
            continue
        provider = info.get("litellm_provider")
        if provider not in EMBED_PROVIDERS:
            continue
        if info.get("mode") != "embedding":
            continue

        ic = info.get("input_cost_per_token")
        if not is_finite_pos(ic, 1e-5):
            continue

        model_id = normalize_model_id(raw_key, provider)
        low = model_id.lower()
        if "preview" in low or "2312" in low or "2505" in low or "english-light" in low:
            continue
        if DATED_SUFFIX_RE.search(model_id) and "001" not in model_id and "002" not in model_id:
            continue

        key = (provider, model_id)
        if key in dedup and raw_key.startswith(f"{provider}/"):
            continue

        max_in = info.get("max_input_tokens") or info.get("max_tokens") or 8192
        name = model_id.replace("-", " ").title()
        name = name.replace("V3.0", "v3.0").replace("V4.0", "v4.0").replace("V5.0", "v5.0")
        name = sanitize_display_name(name)

        dedup[key] = {
            "slug": slugify(model_id),
            "id": model_id,
            "display_name": name,
            "provider": provider,
            "provider_label": EMBED_PROVIDERS[provider],
            "input_per_m": round(float(ic) * 1_000_000, 4),
            "max_input_tokens": int(max_in),
            "default_dims": default_embedding_dims(model_id),
        }

    models = list(dedup.values())
    models.sort(key=lambda m: (m["input_per_m"], m["provider_label"], m["id"]))
    return models[:14]


def main() -> int:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    try:
        raw = fetch_litellm_pricing()
    except RuntimeError as exc:
        if OUT_MODELS.exists():
            print(f"[sync_pricing] Warning: {exc}. Keeping existing {OUT_MODELS}.", file=sys.stderr)
            return 0
        print(f"[sync_pricing] Error: {exc}", file=sys.stderr)
        return 1

    fx_rates, fx_live = fetch_fx_rates()
    chat_models = extract_chat_models(raw)
    embedding_models = extract_embedding_models(raw)

    if len(chat_models) < 20 or len(embedding_models) < 4:
        print(
            f"[sync_pricing] Error: Unexpectedly low model counts "
            f"(chat={len(chat_models)}, embedding={len(embedding_models)})",
            file=sys.stderr,
        )
        return 1

    payload = {
        "schema_version": 2,
        "source": "BerriAI/litellm (model_prices_and_context_window.json)",
        "source_url": "https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json",
        "updated_at": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "chat_count": len(chat_models),
        "embedding_count": len(embedding_models),
        "chat_models": chat_models,
        "embedding_models": embedding_models,
        "gpu_profiles": GPU_PROFILES,
        "subscription_plans": SUBSCRIPTION_PLANS,
        "fx_rates": fx_rates,
        "fx_live": fx_live,
        "fx_note": (
            "Live FX rates synced from open.er-api.com; billing from API providers is settled in USD."
            if fx_live
            else "Indicative fallback FX rates (live FX feed unreachable); billing from API providers is settled in USD."
        ),
    }

    OUT_MODELS.write_text(json.dumps(payload, indent=2) + "\n", encoding="utf-8")

    if CONFIG_MONETIZATION.exists():
        shutil.copyfile(CONFIG_MONETIZATION, OUT_MONETIZATION)

    providers_present = sorted({m["provider"] for m in chat_models})
    cache_write_count = sum(1 for m in chat_models if m["cache_write_per_m"] is not None)
    long_ctx_count = sum(1 for m in chat_models if m["long_ctx_threshold"] is not None)
    print(
        f"[sync_pricing] Wrote {OUT_MODELS}: "
        f"{len(chat_models)} chat models across {len(providers_present)} providers ({', '.join(providers_present)}), "
        f"{len(embedding_models)} embeddings, {cache_write_count} w/ cache-write, {long_ctx_count} w/ long-ctx tier, "
        f"fx_live={fx_live}."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
