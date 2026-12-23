# Zero-Outreach Launch Playbook (15 Minutes, \$0 Upfront)

Everything runs on free tiers (GitHub Pages + GitHub Actions) with no cold emails, no servers, and no upfront fees.

---

## Step 1: Publish on GitHub Pages (\$0)

1. Push this repository to `https://github.com/akshitgupta-tech/tokenledger` (public repo so GitHub Pages and Actions minutes are completely free).
2. On GitHub, go to **Settings → Pages → Build and deployment → Source** and select **GitHub Actions**.
3. Go to **Actions → Sync Pricing, Rebuild SEO & Deploy Pages → Run workflow**.
4. Your live site will appear at:
   `https://akshitgupta-tech.github.io/tokenledger/`
5. Every Monday at 06:00 UTC, the workflow automatically pulls fresh pricing from `BerriAI/litellm`, rebuilds all comparison pages + `sitemap.xml`, commits changes, and redeploys.

> If you pick a different repository name, update `site_url` inside `config/monetization.json` so canonical URLs and `sitemap.xml` match.

---

## Step 2: List the Paid Digital Product (\$0 Upfront, Revenue-Share Only)

Your packaged product zip is ready at:
`dist/llm-cost-guardrail-kit-v1.0.zip`

Recommended price: **\$19** (test **\$29** after your first 5–10 sales).

### Option A: Polar.sh (Recommended for developer tools)
- Acts as Merchant of Record (handles global VAT/sales tax automatically).
- Free Starter tier: **5% + 50¢** per sale (plus small payout fees).
- Create a digital product → upload `dist/llm-cost-guardrail-kit-v1.0.zip` → copy the product description from `product/llm-cost-guardrail-kit/README.md`.
- Note for **India payouts**: verify your bank/payout support directly in Polar's onboarding dashboard before listing (Stripe Express payouts in supported regions; complete KYC once you make sales).

### Option B: Gumroad (Fallback / Marketplace Discovery)
- Pays out to Indian bank accounts in local currency (higher per-sale fee: ~10% + processing, or 30% on Discover organic sales).
- Zero upfront cost; built-in Discover catalog brings passive buyers without outreach.

### Connect checkout link to TokenLedger
1. Edit `config/monetization.json`:
   ```json
   "checkout_url": "https://buy.polar.sh/YOUR_LINK",
   "configured": true
   ```
2. Run `python3 scripts/sync_pricing.py && python3 scripts/generate_seo.py` and push to `main`.

---

## Step 3: Activate Contextual Partner Links (\$0 Upfront)

Replace the default official links in `config/monetization.json` (`affiliates.selfhost`, `affiliates.rag`, `affiliates.gateway`) as you join partner/referral programs:
- **GPU Cloud (Self-Host tab):** RunPod, Vast.ai, DigitalOcean referral/affiliate programs
- **RAG / Vector DB (RAG tab):** Qdrant Cloud, Supabase, Cloudflare
- **API Gateways (Matrix tab):** OpenRouter, Groq

The footer already carries a transparent referral disclosure.

---

## Step 4: Turn On Passive Search & Discovery (One-Time Setup)

No cold DMs or sales outreach needed:
1. **Google Search Console (free):**
   - Add property `https://akshitgupta-tech.github.io/tokenledger/` (HTML meta verification or file).
   - Submit sitemap: `https://akshitgupta-tech.github.io/tokenledger/sitemap.xml` (indexes home page, directory, and all 16+ head-to-head comparison pages).
2. **GitHub Repository SEO:**
   - Set repo description and topics: `llm`, `llm-pricing`, `token-calculator`, `rag`, `prompt-caching`, `openai`, `anthropic`, `gemini`, `deepseek`, `developer-tools`.
3. **Passive directory submissions (optional, one-time):**
   - Submit the live URL to free developer tool indexes (e.g., AlternativeTo, Awesome-LLM PRs, Show HN when ready — purely inbound).
4. **Future Ads (Once traffic grows):**
   - Once you reach consistent monthly developer traffic, apply to **EthicalAds** or **Carbon Ads** and paste your publisher ID into `config/monetization.json` under `"ads"`.

---

## Ongoing Maintenance

Almost zero: GitHub Actions keeps pricing and SEO pages updated every week automatically. Whenever you want to release a v1.1 update of the Python kit, edit `product/llm-cost-guardrail-kit/`, run tests, re-run `python3 scripts/package_product.py`, and re-upload the zip to Polar/Gumroad.
