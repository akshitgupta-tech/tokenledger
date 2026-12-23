# Zero-Outreach Launch Playbook — India (No PayPal, \$0 Upfront)

Your TokenLedger site is already **live and auto-updating weekly** at:
`https://akshitgupta-tech.github.io/tokenledger/`

Everything below costs **\$0 upfront** and **does not require PayPal**.

---

## Step 1: List the Paid Kit Without PayPal (~5 min)

Your upload-ready zip (`llm-cost-guardrail-kit-v1.0.zip`) is available in two places:
- Directly from your **TokenLedger** project sidebar (attached file)
- From your private GitHub repo: `https://github.com/akshitgupta-tech/tokenledger-kit` (under **Releases → v1.0.0** or `dist/llm-cost-guardrail-kit-v1.0.zip`)

Copy-pasteable title, description, tags, and license text are ready in `LISTING_COPY.md` inside the private `tokenledger-kit` repo.

Recommended price: **\$19** one-time (test **\$29** after your first 5–10 sales).

### Option A (Recommended for India): Dodo Payments (`dodopayments.com`)
- **No PayPal required** — pays out to Indian bank accounts (confirm bank/FX settlement details during onboarding).
- **\$0 upfront / \$0 monthly fee** — **4% + 40¢** base per transaction (plus international card surcharges).
- Full **Merchant of Record** — calculates and remits global VAT, GST, and sales tax automatically.
- Accepts global cards + **UPI** and emails buyers the digital download link automatically after purchase.
- Create a **Digital Product**, upload `llm-cost-guardrail-kit-v1.0.zip`, paste copy from `LISTING_COPY.md`, and copy the checkout link.

### Option B (Alternative): Polar.sh (`polar.sh`)
- **No PayPal required** — pays to local bank accounts via Stripe Connect Express (verify India payout eligibility during onboarding).
- **\$0 monthly Starter plan** — **5% + 50¢** per sale (+ international card/payout fees).
- Full **Merchant of Record** with automated digital file delivery and GitHub-native developer UX.

### Option C (India-only fallback): Razorpay Payment Pages / Topmate / SuperProfile
- **No PayPal required** — instant UPI & INR bank payouts if you prefer selling mainly to Indian developers.

---

## Step 2: Verify & Submit Sitemap in Google Search Console (~3 min)

1. Open [Google Search Console](https://search.google.com/search-console) and click **Add property**.
2. Choose **URL prefix** and enter:
   `https://akshitgupta-tech.github.io/tokenledger/`
3. Under **Verify ownership**, pick **HTML tag** and copy the `<meta name="google-site-verification" content="...">` line.
4. **Paste that meta tag back in chat** — I will add it to `site/index.html` and push it live automatically.
5. Click **Verify**, then go to **Sitemaps** and submit:
   `https://akshitgupta-tech.github.io/tokenledger/sitemap.xml`
   *(Indexes your main workbench, 20 comparison pages, and 63 per-model pricing pages — 86 URLs total.)*

*(Optional: Repeat in Bing Webmaster Tools — it can import directly from Google Search Console in 1 click.)*

---

## Step 3: Add 2–3 Affiliate Links (Optional, ~5 min)

If you sign up for referral/affiliate programs (check each portal's payout method — many offer Wise, bank transfer, or platform credits instead of PayPal):
- **GPU Cloud (Self-Host tab):** RunPod, Vast.ai, DigitalOcean
- **Vector DB (RAG tab):** Qdrant Cloud, Supabase, Cloudflare
- **API Gateways (Matrix tab):** OpenRouter, Groq

---

## Step 4: Wire Everything Live in One Message (~10 sec)

Paste back here:
1. Your **Dodo Payments / Polar.sh checkout URL**
2. Your **Google Search Console `<meta name="google-site-verification" ...>` tag**
3. Any **affiliate URLs** you got approved for

I'll update `config/monetization.json` and `site/index.html`, rebuild all 86 pages, verify zero CSP/console errors, and push to GitHub Pages automatically.
