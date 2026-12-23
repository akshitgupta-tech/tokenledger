#!/usr/bin/env python3
"""Generate hardened static SEO comparison pages, per-model pricing pages, directories, sitemap, and robots.txt.

Stdlib-only. Emits CSP-protected HTML with zero inline executable scripts, safe JSON-LD
escaping (`</` -> `<\\/`), and relative links so GitHub Pages subpath hosting works seamlessly.
"""

from __future__ import annotations

import datetime as dt
import html
import json
import urllib.parse
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
MODELS_PATH = ROOT / "site" / "data" / "models.json"
MONETIZATION_PATH = ROOT / "config" / "monetization.json"
COMPARE_DIR = ROOT / "site" / "compare"
PRICING_DIR = ROOT / "site" / "pricing"
SITEMAP_PATH = ROOT / "site" / "sitemap.xml"
ROBOTS_PATH = ROOT / "site" / "robots.txt"

CSP_META = (
    "default-src 'self'; "
    "script-src 'self' https://media.ethicalads.io; "
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; "
    "font-src 'self' https://fonts.gstatic.com; "
    "img-src 'self' data: https://media.ethicalads.io; "
    "connect-src 'self'; "
    "base-uri 'self'; "
    "form-action 'self'; "
    "object-src 'none';"
)

FAVICON_DATA_URI = (
    "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E"
    "%3Crect width='32' height='32' rx='7' fill='%23141517'/%3E"
    "%3Crect x='6' y='8' width='20' height='3.5' rx='1.75' fill='%23ffffff'/%3E"
    "%3Crect x='6' y='14.25' width='14' height='3.5' rx='1.75' fill='%235eead4'/%3E"
    "%3Crect x='6' y='20.5' width='17' height='3.5' rx='1.75' fill='%23ffffff'/%3E%3C/svg%3E"
)

DESIRED_MATCHUPS: list[tuple[list[str], list[str], str]] = [
    (["gpt-5-4", "gpt-5", "gpt-4o"], ["claude-sonnet-5-5", "claude-sonnet-5", "claude-sonnet-4-6"], "Flagship coding & agentic API showdown"),
    (["gpt-5", "gpt-4-1", "gpt-4o"], ["gemini-4-neon", "gemini-3-1-pro-preview", "gemini-2-5-pro"], "General-purpose flagship vs 1M-context Gemini"),
    (["claude-sonnet-5-5", "claude-sonnet-4-6"], ["gemini-4-neon", "gemini-2-5-pro"], "Long-context coding and analysis workloads"),
    (["claude-opus-5-6", "claude-opus-5", "claude-opus-4-6"], ["gpt-6-3-astra", "gpt-5-6", "gpt-5-5"], "Top-tier frontier reasoning & complex synthesis"),
    (["claude-opus-5-6", "claude-opus-4-6"], ["gemini-4-carbon", "gemini-4-neon"], "Frontier model cost comparison with caching"),
    (["gpt-5-mini", "gpt-4o"], ["gemini-3-8-flash", "gemini-2-5-flash"], "High-volume balanced production APIs"),
    (["gpt-5-nano", "gpt-4o-mini"], ["gemini-3-1-flash-lite", "gemini-2-5-flash"], "Ultra-low-cost classification and extraction"),
    (["deepseek-v4-flash", "deepseek-chat"], ["gpt-5-mini", "gpt-5"], "Budget open-weight API vs OpenAI balanced tier"),
    (["deepseek-v4-pro", "deepseek-r1"], ["claude-sonnet-5-5", "claude-sonnet-4-6"], "DeepSeek flagship economics vs Claude Sonnet"),
    (["deepseek-v4-pro", "deepseek-chat"], ["o4-mini", "o3-mini"], "Reasoning-heavy throughput cost analysis"),
    (["claude-haiku-5-5", "claude-haiku-4-5"], ["gpt-5-nano", "gpt-5-mini"], "Fastest low-latency tiers for tool calling"),
    (["grok-4-7", "grok-4-5", "grok-4-3"], ["gpt-5-4", "gpt-5"], "xAI Grok pricing vs OpenAI flagship line"),
    (["grok-4-3", "grok-4-20"], ["gemini-4-hydrogen", "gemini-3-8-flash"], "1M-context mid-tier API efficiency"),
    (["mistral-large-3", "mistral-medium-3-5", "mistral-medium-3"], ["deepseek-v4-pro", "deepseek-v4-flash"], "European enterprise API vs DeepSeek pricing"),
    (["mistral-5-flash", "codestral-latest"], ["claude-haiku-5-5", "claude-haiku-4-5"], "Fast coding autocomplete & batch triage"),
    (["devstral-latest", "codestral-latest"], ["gpt-oss-120b", "gpt-oss-20b"], "Coding specialist vs Groq LPU inference"),
    (["qwen3-8-max", "qwen3-7-max"], ["gpt-5-4", "gpt-5"], "Alibaba Qwen flagship vs OpenAI frontier API"),
    (["kimi-k3-1-pro", "kimi-k3"], ["claude-sonnet-5-5", "claude-sonnet-4-6"], "Moonshot Kimi long-context vs Claude Sonnet"),
    (["glm-5-3", "glm-5-2"], ["deepseek-v4-pro", "deepseek-v4-flash"], "Z.ai GLM-5 series vs DeepSeek V4"),
    (["qwen3-8-flash", "qwen3-5-flash"], ["gemini-3-8-flash", "gemini-2-5-flash"], "Fast 1M-context budget inference comparison"),
]


def safe_json_ld(obj: dict[str, Any]) -> str:
    """Serialize JSON-LD safely for embedding inside <script type='application/ld+json'>."""
    return (
        json.dumps(obj, ensure_ascii=False)
        .replace("</", "<\\/")
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("\u2028", "\\u2028")
        .replace("\u2029", "\\u2029")
    )


def safe_https_url(url: str, fallback: str = "#") -> str:
    if not isinstance(url, str):
        return fallback
    parsed = urllib.parse.urlparse(url.strip())
    if parsed.scheme == "https" and parsed.netloc:
        return url.strip()
    return fallback


def resolve_model(models_by_slug: dict[str, dict[str, Any]], candidates: list[str]) -> dict[str, Any] | None:
    for slug in candidates:
        if slug in models_by_slug:
            return models_by_slug[slug]
    for slug in candidates:
        for existing, model in models_by_slug.items():
            if existing.startswith(slug) or slug in existing:
                return model
    return None


def fmt_usd(val: float) -> str:
    if val >= 1000:
        return f"${val:,.0f}"
    if val >= 10:
        return f"${val:,.2f}"
    if val >= 0.01:
        return f"${val:.2f}"
    return f"${val:.4f}"


def fmt_unit(val: float | None) -> str:
    if val is None:
        return "—"
    if val >= 0.01:
        s = f"{val:.4f}".rstrip("0")
        if "." in s and len(s.split(".")[1]) < 2:
            return f"${val:.2f}"
        return f"${s}" if "." in s else f"${val:.2f}"
    return f"${val:.4f}".rstrip("0")


def fmt_ctx(ctx: int) -> str:
    if ctx >= 1_000_000:
        val = ctx / 1_000_000
        return f"{int(val)}M" if val.is_integer() else f"{val:.1f}M"
    if ctx >= 1_000:
        return f"{round(ctx / 1000)}k"
    return str(ctx)


def monthly_cost(
    model: dict[str, Any],
    req_per_day: int,
    in_tok: int = 2000,
    out_tok: int = 500,
    cache_pct: float = 0.0,
) -> float:
    req_mo = req_per_day * 30
    in_m = (req_mo * in_tok) / 1_000_000
    out_m = (req_mo * out_tok) / 1_000_000
    cache_rate = model["cache_read_per_m"] if model.get("cache_read_per_m") is not None else model["input_per_m"]
    write_rate = model.get("cache_write_per_m") if model.get("cache_write_per_m") is not None else model["input_per_m"]
    write_pct = cache_pct * 0.1 if model.get("cache_write_per_m") is not None else 0.0
    read_pct = max(0.0, cache_pct - write_pct)
    uncached_pct = max(0.0, 1.0 - read_pct - write_pct)
    input_cost = in_m * (uncached_pct * model["input_per_m"] + read_pct * cache_rate + write_pct * write_rate)
    output_cost = out_m * model["output_per_m"]
    return input_cost + output_cost


def multiturn_session_monthly(
    model: dict[str, Any],
    sessions_per_day: int = 1000,
    base_in: int = 2500,
    turn_growth: int = 450,
    out_tok: int = 400,
    turns: int = 8,
    cache_pct: float = 0.6,
) -> float:
    cache_read = model["cache_read_per_m"] if model.get("cache_read_per_m") is not None else model["input_per_m"]
    cache_write = model.get("cache_write_per_m") if model.get("cache_write_per_m") is not None else model["input_per_m"]
    per_session = 0.0
    for t in range(1, turns + 1):
        if t == 1:
            wt = base_in * cache_pct
            per_session += ((base_in - wt) * model["input_per_m"] + wt * cache_write + out_tok * model["output_per_m"]) / 1_000_000
        else:
            hist = base_in + (t - 1) * (turn_growth + out_tok)
            ch = hist * cache_pct
            per_session += (ch * cache_read + (hist - ch + turn_growth) * model["input_per_m"] + out_tok * model["output_per_m"]) / 1_000_000
    return per_session * sessions_per_day * 30


def brand_svg() -> str:
    return (
        '<svg width="16" height="16" viewBox="0 0 16 16" fill="none">'
        '<rect x="2" y="3" width="12" height="2" rx="1" fill="currentColor" />'
        '<rect x="2" y="7" width="8" height="2" rx="1" fill="#5eead4" />'
        '<rect x="2" y="11" width="10" height="2" rx="1" fill="currentColor" /></svg>'
    )


def head_block(title: str, desc: str, canonical: str, og_type: str, json_ld_obj: dict[str, Any] | None = None) -> str:
    ld_tag = f'\n  <script type="application/ld+json">{safe_json_ld(json_ld_obj)}</script>' if json_ld_obj else ""
    safe_canon = safe_https_url(canonical, canonical)
    return f"""<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="{CSP_META}" />
  <title>{html.escape(title)}</title>
  <meta name="description" content="{html.escape(desc)}" />
  <link rel="canonical" href="{html.escape(safe_canon)}" />
  <meta property="og:title" content="{html.escape(title)}" />
  <meta property="og:description" content="{html.escape(desc)}" />
  <meta property="og:type" content="{html.escape(og_type)}" />
  <link rel="icon" href="{FAVICON_DATA_URI}" />
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;600;700&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap" rel="stylesheet" />
  <link rel="stylesheet" href="../styles.css" />{ld_tag}
</head>"""


def kit_strip_html(product: dict[str, Any]) -> str:
    checkout = safe_https_url(product.get("checkout_url", ""), "")
    if product.get("configured") and checkout:
        cta = f'<a class="btn btn-primary" href="{html.escape(checkout)}" target="_blank" rel="noopener noreferrer">{html.escape(product.get("cta_label", "Get Python Kit"))}</a>'
    else:
        cta_label = product.get("unconfigured_label", f"Get Kit via UPI — {product['price']}")
        cta = f'<a class="btn btn-primary" href="../index.html#buy-kit">{html.escape(cta_label)}</a>'
    return f"""    <section class="product-strip">
      <div>
        <div class="product-kicker">Python Toolkit · Zero Dependencies</div>
        <h2 class="product-title">{html.escape(product['title'])}</h2>
        <p class="product-desc">{html.escape(product['tagline'])}</p>
      </div>
      <div class="product-action">
        <div class="product-price">{html.escape(product['price'])}</div>
        <div class="product-billing">{html.escape(product['billing_note'])}</div>
        {cta}
      </div>
    </section>"""


def render_comparison_page(
    a: dict[str, Any],
    b: dict[str, Any],
    angle: str,
    related: list[tuple[str, str]],
    updated_label: str,
    site_url: str,
    product: dict[str, Any],
    disclosure: str,
) -> str:
    slug_pair = f"{a['slug']}-vs-{b['slug']}"
    canonical = f"{site_url.rstrip('/')}/compare/{slug_pair}.html"
    title = f"{a['display_name']} vs {b['display_name']} API Pricing & Cost Comparison — TokenLedger"
    desc = (
        f"Compare live API pricing for {a['display_name']} ({fmt_unit(a['input_per_m'])}/{fmt_unit(a['output_per_m'])} per 1M tokens) "
        f"vs {b['display_name']} ({fmt_unit(b['input_per_m'])}/{fmt_unit(b['output_per_m'])} per 1M tokens). "
        f"Includes cache reads/writes, context limits, and monthly spend estimates."
    )

    a_10k = monthly_cost(a, 10_000)
    b_10k = monthly_cost(b, 10_000)
    diff_10k = abs(a_10k - b_10k)
    cheaper = a if a_10k <= b_10k else b
    pricier = b if a_10k <= b_10k else a
    pct_10k = (diff_10k / max(a_10k, b_10k) * 100) if max(a_10k, b_10k) > 0 else 0.0

    scenarios = [
        ("Startup (1,000 req/day · no cache)", 1_000, 0.0),
        ("Growth (10,000 req/day · no cache)", 10_000, 0.0),
        ("Growth + 50% Prompt Cache", 10_000, 0.5),
        ("Scale (100,000 req/day · 50% cache)", 100_000, 0.5),
    ]
    scenario_rows = []
    for label, reqs, cache in scenarios:
        ca = monthly_cost(a, reqs, cache_pct=cache)
        cb = monthly_cost(b, reqs, cache_pct=cache)
        if abs(ca - cb) < 0.01:
            lower_cell = "<strong>Tie</strong> ($0)"
        else:
            win = a["display_name"] if ca < cb else b["display_name"]
            lower_cell = f"<strong>{html.escape(win)}</strong> (−{fmt_usd(abs(ca - cb))})"
        scenario_rows.append(
            f"""
            <tr>
              <td>{html.escape(label)}</td>
              <td class="num">{fmt_usd(ca)}</td>
              <td class="num">{fmt_usd(cb)}</td>
              <td class="num">{lower_cell}</td>
            </tr>"""
        )

    faq_items = [
        (
            f"Which is cheaper: {a['display_name']} or {b['display_name']}?",
            (
                f"For 10,000 requests/day (2,000 input and 500 output tokens each, no caching), {a['display_name']} and {b['display_name']} tie at {fmt_usd(a_10k)}/month."
                if diff_10k < 0.01
                else f"For a balanced workload of 10,000 requests/day (2,000 input and 500 output tokens each, without caching), {cheaper['display_name']} costs {fmt_usd(min(a_10k, b_10k))}/month compared to {fmt_usd(max(a_10k, b_10k))}/month for {pricier['display_name']} — saving {fmt_usd(diff_10k)}/month ({pct_10k:.1f}%)."
            ),
        ),
        (
            f"How do {a['display_name']} and {b['display_name']} compare on context window?",
            f"{a['display_name']} supports up to {fmt_ctx(a['context_window'])} input tokens (max output {fmt_ctx(a['max_output_tokens'])}), while {b['display_name']} supports up to {fmt_ctx(b['context_window'])} input tokens (max output {fmt_ctx(b['max_output_tokens'])}).",
        ),
        (
            "Does prompt caching change the cost gap?",
            f"Yes. {a['display_name']} lists cache reads at {fmt_unit(a['cache_read_per_m'])}/1M tokens (write: {fmt_unit(a.get('cache_write_per_m'))}) and {b['display_name']} lists {fmt_unit(b['cache_read_per_m'])}/1M tokens (write: {fmt_unit(b.get('cache_write_per_m'))}).",
        ),
    ]
    faq_schema = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": ans}}
            for q, ans in faq_items
        ],
    }
    faq_html = "\n".join(
        f'<div class="faq-item"><h3>{html.escape(q)}</h3><p>{html.escape(ans)}</p></div>'
        for q, ans in faq_items
    )
    related_html = "\n".join(
        f'<a class="compare-dir-card" href="./{html.escape(href)}"><strong>{html.escape(label)}</strong><span>View live cost breakdown →</span></a>'
        for href, label in related[:6]
    )
    calc_href = f"../index.html?m1={a['slug']}&m2={b['slug']}#calculator"
    banner_text = (
        f"At 10k req/day (2k in / 500 out), <strong>{html.escape(a['display_name'])}</strong> and <strong>{html.escape(b['display_name'])}</strong> tie at <strong>{fmt_usd(a_10k)}/mo</strong>."
        if diff_10k < 0.01
        else f"At 10k req/day (2k in / 500 out), <strong>{html.escape(cheaper['display_name'])}</strong> saves <strong>{fmt_usd(diff_10k)}/mo</strong> ({pct_10k:.1f}%) over {html.escape(pricier['display_name'])}."
    )

    return f"""<!DOCTYPE html>
<html lang="en">
{head_block(title, desc, canonical, "article", faq_schema)}
<body>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="../index.html"><span class="brand-mark" aria-hidden="true">{brand_svg()}</span><span>TokenLedger</span></a>
      <div class="header-meta">
        <span class="sync-meta"><span class="sync-dot" aria-hidden="true"></span><span>Synced {html.escape(updated_label)}</span></span>
        <a class="nav-link" href="../pricing/index.html">Model Pricing</a>
        <a class="nav-link" href="./index.html">All Comparisons</a>
        <a class="btn btn-primary btn-sm" href="{html.escape(calc_href)}">Interactive Calculator</a>
      </div>
    </div>
  </header>

  <main class="container">
    <section class="compare-hero">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a href="../index.html">TokenLedger</a><span>/</span>
        <a href="./index.html">Comparisons</a><span>/</span>
        <span>{html.escape(a['display_name'])} vs {html.escape(b['display_name'])}</span>
      </nav>
      <h1 class="hero-title">{html.escape(a['display_name'])} vs {html.escape(b['display_name'])}: API Pricing &amp; Cost Comparison</h1>
      <p class="hero-subtitle">{html.escape(angle)}. Data refreshed automatically from BerriAI/litellm's open cost map.</p>
    </section>

    <div class="surface">
      <div class="savings-banner{' amber' if (diff_10k >= 0.01 and cheaper is b) else ''}" style="margin-bottom:18px;">
        <span>{banner_text}</span>
        <a class="btn btn-primary btn-sm" href="{html.escape(calc_href)}">Open in Interactive Calculator</a>
      </div>

      <h2 class="section-title" style="margin-bottom:12px;">Unit Pricing &amp; Context Limits</h2>
      <div class="table-scroll">
        <table class="data-table" style="min-width:560px;">
          <thead>
            <tr>
              <th>Metric</th>
              <th class="num"><a href="../pricing/{html.escape(a['slug'])}.html" style="color:inherit;">{html.escape(a['display_name'])}</a> ({html.escape(a['provider_label'])})</th>
              <th class="num"><a href="../pricing/{html.escape(b['slug'])}.html" style="color:inherit;">{html.escape(b['display_name'])}</a> ({html.escape(b['provider_label'])})</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>Input tokens / 1M</td><td class="num"><strong>{fmt_unit(a['input_per_m'])}</strong></td><td class="num"><strong>{fmt_unit(b['input_per_m'])}</strong></td></tr>
            <tr><td>Output tokens / 1M</td><td class="num"><strong>{fmt_unit(a['output_per_m'])}</strong></td><td class="num"><strong>{fmt_unit(b['output_per_m'])}</strong></td></tr>
            <tr><td>Cached input read / 1M</td><td class="num">{fmt_unit(a['cache_read_per_m'])}</td><td class="num">{fmt_unit(b['cache_read_per_m'])}</td></tr>
            <tr><td>Cache write / 1M</td><td class="num">{fmt_unit(a.get('cache_write_per_m'))}</td><td class="num">{fmt_unit(b.get('cache_write_per_m'))}</td></tr>
            <tr><td>Long-context surcharge</td><td class="num">{('&gt;' + fmt_ctx(a['long_ctx_threshold']) + ' → ' + fmt_unit(a['long_ctx_input_per_m'])) if a.get('long_ctx_threshold') else '—'}</td><td class="num">{('&gt;' + fmt_ctx(b['long_ctx_threshold']) + ' → ' + fmt_unit(b['long_ctx_input_per_m'])) if b.get('long_ctx_threshold') else '—'}</td></tr>
            <tr><td>Max context window</td><td class="num">{fmt_ctx(a['context_window'])} tokens</td><td class="num">{fmt_ctx(b['context_window'])} tokens</td></tr>
            <tr><td>Max output tokens</td><td class="num">{fmt_ctx(a['max_output_tokens'])} tokens</td><td class="num">{fmt_ctx(b['max_output_tokens'])} tokens</td></tr>
            <tr><td>Pricing tier</td><td class="num"><span class="tag tag-{html.escape(a['tier'])}">{html.escape(a['tier'])}</span></td><td class="num"><span class="tag tag-{html.escape(b['tier'])}">{html.escape(b['tier'])}</span></td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="surface">
      <h2 class="section-title" style="margin-bottom:4px;">Monthly Spend Scenarios</h2>
      <p class="section-desc" style="margin-bottom:14px;">Standardized at 2,000 input tokens and 500 output tokens per request (30 days/month, USD).</p>
      <div class="table-scroll">
        <table class="data-table" style="min-width:580px;">
          <thead>
            <tr>
              <th>Workload Scenario</th>
              <th class="num">{html.escape(a['display_name'])}</th>
              <th class="num">{html.escape(b['display_name'])}</th>
              <th class="num">Lower Cost</th>
            </tr>
          </thead>
          <tbody>{''.join(scenario_rows)}</tbody>
        </table>
      </div>
      <div style="margin-top:16px; display:flex; gap:10px; flex-wrap:wrap;">
        <a class="btn btn-primary" href="{html.escape(calc_href)}">Customize Multi-Turn &amp; Routing</a>
        <a class="btn" href="../index.html#selfhost">GPU &amp; Plan Break-Even</a>
      </div>
    </div>

    <div class="surface">
      <h2 class="section-title" style="margin-bottom:12px;">Frequently Asked Questions</h2>
      <div class="faq-list">{faq_html}</div>
    </div>

    <div class="surface">
      <h2 class="section-title" style="margin-bottom:12px;">More Model Comparisons</h2>
      <div class="compare-cards-grid">{related_html}</div>
    </div>

{kit_strip_html(product)}
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <div class="footer-links">
        <a href="../index.html">TokenLedger Home</a>
        <a href="../pricing/index.html">Model Pricing Index</a>
        <a href="./index.html">Comparison Directory</a>
        <a href="../index.html#support-upi">Support (UPI)</a>
        <a href="https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json" target="_blank" rel="noopener noreferrer">LiteLLM Pricing Source</a>
      </div>
      <div>{html.escape(disclosure)}</div>
    </div>
  </footer>
</body>
</html>
"""


def render_model_pricing_page(
    m: dict[str, Any],
    alternatives: list[dict[str, Any]],
    updated_label: str,
    site_url: str,
    product: dict[str, Any],
    disclosure: str,
) -> str:
    canonical = f"{site_url.rstrip('/')}/pricing/{m['slug']}.html"
    title = f"{m['display_name']} API Pricing ({m['provider_label']}) — TokenLedger"
    desc = (
        f"Live API pricing for {m['display_name']} ({m['id']}): {fmt_unit(m['input_per_m'])} input / "
        f"{fmt_unit(m['output_per_m'])} output per 1M tokens, {fmt_ctx(m['context_window'])} context window, "
        f"cache read/write rates, multi-turn session costs, and cheaper alternatives."
    )
    m_1k = monthly_cost(m, 1_000)
    m_10k = monthly_cost(m, 10_000)
    m_10k_c = monthly_cost(m, 10_000, cache_pct=0.5)
    m_100k_c = monthly_cost(m, 100_000, cache_pct=0.5)
    m_agent = multiturn_session_monthly(m, sessions_per_day=1_000, turns=8, cache_pct=0.6)

    faq_items = [
        (
            f"How much does {m['display_name']} cost per 1M tokens?",
            f"{m['display_name']} costs {fmt_unit(m['input_per_m'])} per 1M input tokens and {fmt_unit(m['output_per_m'])} per 1M output tokens. Cached input reads are {fmt_unit(m['cache_read_per_m'])}/1M tokens"
            + (f" (cache write: {fmt_unit(m['cache_write_per_m'])}/1M)." if m.get("cache_write_per_m") is not None else "."),
        ),
        (
            f"What is the context window of {m['display_name']}?",
            f"{m['display_name']} supports up to {fmt_ctx(m['context_window'])} input tokens and {fmt_ctx(m['max_output_tokens'])} maximum output tokens."
            + (
                f" Requests above {fmt_ctx(m['long_ctx_threshold'])} input tokens bill at the long-context tier ({fmt_unit(m['long_ctx_input_per_m'])} in / {fmt_unit(m['long_ctx_output_per_m'])} out per 1M)."
                if m.get("long_ctx_threshold")
                else ""
            ),
        ),
        (
            f"How much does {m['display_name']} cost per month in production?",
            f"At 10,000 requests/day (2k input / 500 output tokens, no cache), {m['display_name']} costs roughly {fmt_usd(m_10k)}/month, dropping to {fmt_usd(m_10k_c)}/month with a 50% prompt cache hit rate.",
        ),
    ]
    faq_schema = {
        "@context": "https://schema.org",
        "@type": "FAQPage",
        "mainEntity": [
            {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": ans}}
            for q, ans in faq_items
        ],
    }

    alt_cards = "\n".join(
        f"""
        <a class="compare-dir-card" href="./{html.escape(alt['slug'])}.html">
          <strong>{html.escape(alt['display_name'])} ({html.escape(alt['provider_label'])})</strong>
          <span>{fmt_unit(alt['input_per_m'])} in / {fmt_unit(alt['output_per_m'])} out per 1M · {fmt_ctx(alt['context_window'])} ctx</span>
          <span class="mono" style="color:var(--accent); font-weight:600; margin-top:4px;">{fmt_usd(monthly_cost(alt, 10_000))}/mo @ 10k/d →</span>
        </a>"""
        for alt in alternatives[:4]
    )
    calc_alt_slug = alternatives[0]["slug"] if alternatives else m["slug"]
    calc_href = f"../index.html?m1={m['slug']}&m2={calc_alt_slug}#calculator"

    return f"""<!DOCTYPE html>
<html lang="en">
{head_block(title, desc, canonical, "article", faq_schema)}
<body>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="../index.html"><span class="brand-mark" aria-hidden="true">{brand_svg()}</span><span>TokenLedger</span></a>
      <div class="header-meta">
        <span class="sync-meta"><span class="sync-dot" aria-hidden="true"></span><span>Synced {html.escape(updated_label)}</span></span>
        <a class="nav-link" href="./index.html">All Models</a>
        <a class="nav-link" href="../compare/index.html">Comparisons</a>
        <a class="btn btn-primary btn-sm" href="{html.escape(calc_href)}">Interactive Calculator</a>
      </div>
    </div>
  </header>

  <main class="container">
    <section class="compare-hero">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a href="../index.html">TokenLedger</a><span>/</span>
        <a href="./index.html">Model Pricing</a><span>/</span>
        <span>{html.escape(m['display_name'])}</span>
      </nav>
      <h1 class="hero-title">{html.escape(m['display_name'])} API Pricing</h1>
      <p class="hero-subtitle">{html.escape(m['provider_label'])} · Model ID <code>{html.escape(m['id'])}</code> · Tier: <span class="tag tag-{html.escape(m['tier'])}">{html.escape(m['tier'])}</span></p>
    </section>

    <div class="surface">
      <div class="metrics-strip" style="margin-top:0;">
        <div class="metric-box accent"><div class="metric-label">Input / 1M Tokens</div><div class="metric-value">{fmt_unit(m['input_per_m'])}</div><div class="metric-note">Batch 50%: {fmt_unit(m['input_per_m'] * 0.5)}</div></div>
        <div class="metric-box accent"><div class="metric-label">Output / 1M Tokens</div><div class="metric-value">{fmt_unit(m['output_per_m'])}</div><div class="metric-note">Batch 50%: {fmt_unit(m['output_per_m'] * 0.5)}</div></div>
        <div class="metric-box"><div class="metric-label">Cache Read / 1M</div><div class="metric-value">{fmt_unit(m['cache_read_per_m'])}</div><div class="metric-note">Cache write: {fmt_unit(m.get('cache_write_per_m'))}</div></div>
        <div class="metric-box"><div class="metric-label">Context Window</div><div class="metric-value">{fmt_ctx(m['context_window'])}</div><div class="metric-note">Max out: {fmt_ctx(m['max_output_tokens'])}</div></div>
      </div>

      <div class="savings-banner" style="margin-bottom:18px;">
        <span>Estimate custom prompts, RAG retrieval, or compare <strong>{html.escape(m['display_name'])}</strong> against 60+ models live.</span>
        <a class="btn btn-primary btn-sm" href="{html.escape(calc_href)}">Open in Interactive Calculator</a>
      </div>

      <h2 class="section-title" style="margin-bottom:12px;">Full Rate Sheet &amp; Tiers</h2>
      <div class="table-scroll">
        <table class="data-table" style="min-width:520px;">
          <thead><tr><th>Rate Component</th><th class="num">USD / 1M Tokens</th></tr></thead>
          <tbody>
            <tr><td>Standard input tokens</td><td class="num"><strong>{fmt_unit(m['input_per_m'])}</strong></td></tr>
            <tr><td>Standard output tokens</td><td class="num"><strong>{fmt_unit(m['output_per_m'])}</strong></td></tr>
            <tr><td>Prompt cache read</td><td class="num">{fmt_unit(m['cache_read_per_m'])}</td></tr>
            <tr><td>Prompt cache creation / write</td><td class="num">{fmt_unit(m.get('cache_write_per_m'))}</td></tr>
            <tr><td>Batch API discount (50% indicative)</td><td class="num">{fmt_unit(m['input_per_m'] * 0.5)} in / {fmt_unit(m['output_per_m'] * 0.5)} out</td></tr>
            <tr><td>Long-context tier ({('&gt;' + fmt_ctx(m['long_ctx_threshold']) + ' input') if m.get('long_ctx_threshold') else 'N/A'})</td><td class="num">{(fmt_unit(m['long_ctx_input_per_m']) + ' in / ' + fmt_unit(m['long_ctx_output_per_m']) + ' out') if m.get('long_ctx_threshold') else 'No surcharge listed'}</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="surface">
      <h2 class="section-title" style="margin-bottom:4px;">Estimated Monthly Production Spend</h2>
      <p class="section-desc" style="margin-bottom:14px;">Standard requests use 2,000 input / 500 output tokens (30 days/mo). Agent loop simulates 8 turns with 60% caching.</p>
      <div class="table-scroll">
        <table class="data-table" style="min-width:520px;">
          <thead><tr><th>Workload Scenario</th><th class="num">Est. Monthly (USD)</th><th class="num">Est. Annual (USD)</th></tr></thead>
          <tbody>
            <tr><td>Startup (1,000 req/day · no cache)</td><td class="num">{fmt_usd(m_1k)}</td><td class="num">{fmt_usd(m_1k * 12)}</td></tr>
            <tr><td>Growth (10,000 req/day · no cache)</td><td class="num">{fmt_usd(m_10k)}</td><td class="num">{fmt_usd(m_10k * 12)}</td></tr>
            <tr><td>Growth + 50% Prompt Cache</td><td class="num"><strong>{fmt_usd(m_10k_c)}</strong></td><td class="num">{fmt_usd(m_10k_c * 12)}</td></tr>
            <tr><td>Scale (100,000 req/day · 50% cache)</td><td class="num">{fmt_usd(m_100k_c)}</td><td class="num">{fmt_usd(m_100k_c * 12)}</td></tr>
            <tr><td>8-Turn Agent Loop (1,000 sessions/day · 60% cache)</td><td class="num">{fmt_usd(m_agent)}</td><td class="num">{fmt_usd(m_agent * 12)}</td></tr>
          </tbody>
        </table>
      </div>
    </div>

    <div class="surface">
      <h2 class="section-title" style="margin-bottom:12px;">Cheaper &amp; Comparable Alternatives</h2>
      <div class="compare-cards-grid">{alt_cards}</div>
    </div>

    <div class="surface">
      <h2 class="section-title" style="margin-bottom:12px;">Frequently Asked Questions</h2>
      <div class="faq-list">{''.join(f'<div class="faq-item"><h3>{html.escape(q)}</h3><p>{html.escape(ans)}</p></div>' for q, ans in faq_items)}</div>
    </div>

{kit_strip_html(product)}
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <div class="footer-links">
        <a href="../index.html">TokenLedger Home</a>
        <a href="./index.html">All Model Pricing</a>
        <a href="../compare/index.html">Model Comparisons</a>
        <a href="../index.html#support-upi">Support (UPI)</a>
        <a href="https://github.com/BerriAI/litellm/blob/main/model_prices_and_context_window.json" target="_blank" rel="noopener noreferrer">LiteLLM Pricing Source</a>
      </div>
      <div>{html.escape(disclosure)}</div>
    </div>
  </footer>
</body>
</html>
"""


def render_directory_page(
    heading: str,
    subtitle: str,
    title: str,
    desc: str,
    canonical: str,
    breadcrumb_label: str,
    entries: list[dict[str, str]],
    unit_label: str,
    updated_label: str,
    disclosure: str,
    extra_nav_href: str,
    extra_nav_label: str,
) -> str:
    cards_html = "\n".join(
        f"""
        <a class="compare-dir-card" href="./{html.escape(e['filename'])}" data-search="{html.escape(e['search'])}">
          <strong>{html.escape(e['label'])}</strong>
          <span>{html.escape(e['sub'])}</span>
          <span class="mono" style="color:var(--accent); font-weight:600; margin-top:4px;">{html.escape(e['summary'])}</span>
        </a>"""
        for e in entries
    )

    return f"""<!DOCTYPE html>
<html lang="en">
{head_block(title, desc, canonical, "website")}
<body>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="../index.html"><span class="brand-mark" aria-hidden="true">{brand_svg()}</span><span>TokenLedger</span></a>
      <div class="header-meta">
        <span class="sync-meta"><span class="sync-dot" aria-hidden="true"></span><span>Synced {html.escape(updated_label)}</span></span>
        <a class="nav-link" href="{html.escape(extra_nav_href)}">{html.escape(extra_nav_label)}</a>
        <a class="btn btn-primary btn-sm" href="../index.html">Open Full Workbench</a>
      </div>
    </div>
  </header>

  <main class="container">
    <section class="compare-hero">
      <nav class="breadcrumb" aria-label="Breadcrumb">
        <a href="../index.html">TokenLedger</a><span>/</span>
        <span>{html.escape(breadcrumb_label)}</span>
      </nav>
      <h1 class="hero-title">{html.escape(heading)}</h1>
      <p class="hero-subtitle">{html.escape(subtitle)}</p>
    </section>

    <div class="surface">
      <div class="surface-header" style="margin-bottom:16px;">
        <div class="search-wrap" style="max-width:420px;">
          <label class="sr-only" for="dir-search">Filter {html.escape(unit_label)}</label>
          <input class="input" type="search" id="dir-search" placeholder="Filter by model or provider…" />
        </div>
        <span class="section-desc" id="dir-count" data-unit="{html.escape(unit_label)}">{len(entries)} {html.escape(unit_label)}</span>
      </div>
      <div class="compare-cards-grid" id="dir-grid">{cards_html}</div>
    </div>
  </main>

  <footer class="site-footer">
    <div class="container footer-inner">
      <div class="footer-links">
        <a href="../index.html">TokenLedger Home</a>
        <a href="../index.html#rag">RAG Estimator</a>
        <a href="../index.html#optimizer">Token Optimizer</a>
        <a href="../index.html#selfhost">GPU &amp; Plan Break-Even</a>
      </div>
      <div>{html.escape(disclosure)}</div>
    </div>
  </footer>
  <script src="../compare-dir.js" defer></script>
</body>
</html>
"""


def write_sitemap_and_robots(site_url: str, pages: list[tuple[str, str]], lastmod: str) -> None:
    base = site_url.rstrip("/")
    urlset = ET.Element("urlset", xmlns="http://www.sitemaps.org/schemas/sitemap/0.9")
    for rel, priority in pages:
        url_el = ET.SubElement(urlset, "url")
        ET.SubElement(url_el, "loc").text = f"{base}/{rel}"
        ET.SubElement(url_el, "lastmod").text = lastmod
        ET.SubElement(url_el, "changefreq").text = "weekly"
        ET.SubElement(url_el, "priority").text = priority
    ET.indent(urlset, space="  ")
    SITEMAP_PATH.write_bytes(ET.tostring(urlset, encoding="utf-8", xml_declaration=True) + b"\n")
    ROBOTS_PATH.write_text(f"User-agent: *\nAllow: /\n\nSitemap: {base}/sitemap.xml\n", encoding="utf-8")


def main() -> int:
    data = json.loads(MODELS_PATH.read_text(encoding="utf-8"))
    mon = json.loads(MONETIZATION_PATH.read_text(encoding="utf-8"))
    site_url = mon.get("site_url", "https://akshitgupta-tech.github.io/tokenledger")
    product = mon["product"]
    disclosure = mon.get("disclosure", "")

    updated_raw = data.get("updated_at", dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"))
    lastmod = updated_raw[:10]
    try:
        updated_label = dt.datetime.strptime(updated_raw, "%Y-%m-%dT%H:%M:%SZ").strftime("%b %d, %Y")
    except ValueError:
        updated_label = lastmod

    models: list[dict[str, Any]] = data["chat_models"]
    models_by_slug = {m["slug"]: m for m in models}

    COMPARE_DIR.mkdir(parents=True, exist_ok=True)
    PRICING_DIR.mkdir(parents=True, exist_ok=True)
    for old_file in COMPARE_DIR.glob("*.html"):
        old_file.unlink()
    for old_file in PRICING_DIR.glob("*.html"):
        old_file.unlink()

    sitemap_pages: list[tuple[str, str]] = [
        ("", "1.0"),
        ("compare/index.html", "0.9"),
        ("pricing/index.html", "0.9"),
    ]

    # 1. Head-to-head comparison pages
    resolved_pairs: list[tuple[dict[str, Any], dict[str, Any], str, str]] = []
    seen_filenames: set[str] = set()
    for cand_a, cand_b, angle in DESIRED_MATCHUPS:
        a = resolve_model(models_by_slug, cand_a)
        b = resolve_model(models_by_slug, cand_b)
        if not a or not b or a["slug"] == b["slug"]:
            continue
        fn = f"{a['slug']}-vs-{b['slug']}.html"
        rev = f"{b['slug']}-vs-{a['slug']}.html"
        if fn in seen_filenames or rev in seen_filenames:
            continue
        seen_filenames.add(fn)
        resolved_pairs.append((a, b, angle, fn))

    cmp_entries: list[dict[str, str]] = []
    for idx, (a, b, angle, filename) in enumerate(resolved_pairs):
        related = [(fn, f"{ra['display_name']} vs {rb['display_name']}") for j, (ra, rb, _ang, fn) in enumerate(resolved_pairs) if j != idx]
        (COMPARE_DIR / filename).write_text(
            render_comparison_page(a, b, angle, related, updated_label, site_url, product, disclosure),
            encoding="utf-8",
        )
        a_10k = monthly_cost(a, 10_000)
        b_10k = monthly_cost(b, 10_000)
        summary = (
            f"{fmt_usd(a_10k)} vs {fmt_usd(b_10k)}/mo @ 10k/d · Tie"
            if abs(a_10k - b_10k) < 0.01
            else f"{fmt_usd(a_10k)} vs {fmt_usd(b_10k)}/mo @ 10k/d · {(a['display_name'] if a_10k < b_10k else b['display_name'])} lower"
        )
        cmp_entries.append({
            "filename": filename,
            "label": f"{a['display_name']} vs {b['display_name']}",
            "sub": angle,
            "search": f"{a['display_name']} {b['display_name']} {angle} {a['provider_label']} {b['provider_label']}".lower(),
            "summary": summary,
        })
        sitemap_pages.append((f"compare/{filename}", "0.8"))

    (COMPARE_DIR / "index.html").write_text(
        render_directory_page(
            heading="LLM API Model Comparisons",
            subtitle=f"{len(cmp_entries)} auto-updated head-to-head pricing guides covering cache reads/writes, context limits, and workload tables.",
            title="LLM API Model Comparisons Directory — TokenLedger",
            desc="Side-by-side API pricing, prompt caching, context window, and monthly cost breakdowns across 10 LLM providers.",
            canonical=f"{site_url.rstrip('/')}/compare/index.html",
            breadcrumb_label="Model Comparisons",
            entries=cmp_entries,
            unit_label="matchups",
            updated_label=updated_label,
            disclosure=disclosure,
            extra_nav_href="../pricing/index.html",
            extra_nav_label="Model Pricing",
        ),
        encoding="utf-8",
    )

    # 2. Per-model pricing pages
    price_entries: list[dict[str, str]] = []
    sorted_by_cost = sorted(models, key=lambda x: monthly_cost(x, 10_000))
    for m in models:
        my_cost = monthly_cost(m, 10_000)
        # Pick 4 comparable or cheaper alternatives (preferring different providers)
        others = [x for x in sorted_by_cost if x["slug"] != m["slug"]]
        cheaper_cross = [x for x in others if x["provider"] != m["provider"] and monthly_cost(x, 10_000) <= my_cost * 1.15]
        cheaper_cross.sort(key=lambda x: abs(monthly_cost(x, 10_000) - my_cost * 0.7))
        alts = cheaper_cross[:4]
        if len(alts) < 4:
            for x in others:
                if x not in alts:
                    alts.append(x)
                if len(alts) == 4:
                    break

        filename = f"{m['slug']}.html"
        (PRICING_DIR / filename).write_text(
            render_model_pricing_page(m, alts, updated_label, site_url, product, disclosure),
            encoding="utf-8",
        )
        price_entries.append({
            "filename": filename,
            "label": f"{m['display_name']}",
            "sub": f"{m['provider_label']} · {fmt_ctx(m['context_window'])} ctx · {m['tier'].capitalize()}",
            "search": f"{m['display_name']} {m['id']} {m['provider_label']} {m['tier']}".lower(),
            "summary": f"{fmt_unit(m['input_per_m'])} in / {fmt_unit(m['output_per_m'])} out · {fmt_usd(my_cost)}/mo @ 10k/d",
        })
        sitemap_pages.append((f"pricing/{filename}", "0.75"))

    (PRICING_DIR / "index.html").write_text(
        render_directory_page(
            heading="LLM Model API Pricing Directory",
            subtitle=f"{len(price_entries)} live model rate sheets across 10 providers with cache read/write fees, long-context tiers, and multi-turn agent estimates.",
            title="LLM Model API Pricing Index (10 Providers) — TokenLedger",
            desc="Browse live per-1M-token API pricing, prompt cache rates, context windows, and monthly production costs for 60+ LLM models.",
            canonical=f"{site_url.rstrip('/')}/pricing/index.html",
            breadcrumb_label="Model Pricing",
            entries=price_entries,
            unit_label="models",
            updated_label=updated_label,
            disclosure=disclosure,
            extra_nav_href="../compare/index.html",
            extra_nav_label="Comparisons",
        ),
        encoding="utf-8",
    )

    write_sitemap_and_robots(site_url, sitemap_pages, lastmod)
    print(
        f"[generate_seo] Generated {len(resolved_pairs)} comparison pages, "
        f"{len(price_entries)} per-model pricing pages, 2 directories, sitemap.xml ({len(sitemap_pages)} URLs), and robots.txt."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
