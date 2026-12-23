# TokenLedger

**TokenLedger** is a zero-upfront-cost, self-updating static web app and monetization stack built for developers shipping LLM applications.

It combines:
1. **Free Traffic Magnet (`site/`)** — A fast, strict-CSP, 100% browser-local workbench (HTML + Vanilla CSS + Vanilla JS) covering:
   - Live LLM API pricing across **10 providers** (`OpenAI`, `Anthropic`, `Google Gemini`, `DeepSeek`, `xAI`, `Mistral`, `Groq`, `Qwen`, `Moonshot Kimi`, `Z.ai GLM`) with live FX rates (`USD`, `INR`, `EUR`, `GBP`)
   - **Cache read + cache write** surcharges and automatic **>200k / >272k long-context** pricing tier switches
   - **Multi-Turn Agent / Chat Loop Simulator** (quadratic history growth with Turn-1 cache write & Turn-N cache reads)
   - **Hybrid Model Routing Estimator** (blend a primary + cheaper model to quantify savings)
   - Visual **RAG Chunking & Embedding Cost Estimator** (`float32` vs `int8` RAM footprint)
   - Browser-local **Prompt & JSON Token Optimizer** (minifier + uniform array → TSV table + 1-click bridge to calculator)
   - **API vs. Self-Hosted GPU Break-Even** (interactive SVG curve) and **Flat Subscription vs. API Break-Even**
2. **Automated Pricing & Programmatic SEO Pipeline (`scripts/` + `.github/workflows/`)** — Weekly GitHub Actions workflow (SHA-pinned, least-privilege job scopes) that syncs live pricing from `BerriAI/litellm` and live FX rates, regenerates **20 head-to-head comparison pages** (`site/compare/*.html`) plus **60+ per-model pricing pages** (`site/pricing/*.html`), updates `sitemap.xml` / `robots.txt`, runs unit tests, and deploys straight to GitHub Pages for \$0.
3. **Optional Companion Python Kit** — Zero-dependency Python 3.10+ toolkit (`cost_guard.py`, `rag_chunker.py`, `json_compactor.py`, `sync_prices.py`) maintained in a separate private repository (`tokenledger-kit`) and distributed separately.

## Quick Commands

```bash
# 1. Refresh live LLM, embedding, and FX pricing
python3 scripts/sync_pricing.py

# 2. Regenerate comparison pages, per-model pricing pages, sitemap.xml, robots.txt
python3 scripts/generate_seo.py
```

## Security Posture

- 100% static frontend — zero backend, zero stored API keys, zero prompt uploads.
- Strict `<meta http-equiv="Content-Security-Policy">` (`script-src 'self' https://media.ethicalads.io`, no `'unsafe-inline'`), zero inline executable `<script>` tags (`compare-dir.js` handles directory filtering).
- `safe_json_ld()` escapes `</`, `<`, `>`, `\u2028`, `\u2029` inside `application/ld+json`.
- `safeExternalUrl()` / `safe_https_url()` enforce `https:` on affiliate & checkout links, with `rel="noopener noreferrer"`.
- Upstream pricing sync validates key regexes, strips unsafe characters from display names, and bounds all numeric prices.
- GitHub Actions workflow uses `permissions: {}` globally with minimal per-job scopes and SHA-pinned actions.

## Monetization Configuration

Edit `config/monetization.json` to set `product.checkout_url` (`product.configured: true`), approved affiliate links, and optional EthicalAds/Carbon Ads IDs. Re-run `python3 scripts/sync_pricing.py && python3 scripts/generate_seo.py` and push to `main`. See [LAUNCH_PLAYBOOK.md](LAUNCH_PLAYBOOK.md) for the full \$0 setup guide.
