/* TokenLedger — Client-Side LLM Cost, Multi-Turn, Routing, RAG, Optimizer & Break-Even Workbench */

(() => {
  'use strict';

  const WORKLOAD_PRESETS = {
    'side-project': { requests: 500, inTokens: 1500, outTokens: 400, cacheRate: 20, batch: false, multiTurn: false },
    'rag-app': { requests: 5000, inTokens: 3500, outTokens: 600, cacheRate: 40, batch: false, multiTurn: false },
    'coding-agent': { requests: 2500, inTokens: 12000, outTokens: 1400, cacheRate: 65, batch: false, multiTurn: true, turns: 8, turnGrowth: 1200 },
    support: { requests: 50000, inTokens: 2000, outTokens: 350, cacheRate: 50, batch: false, multiTurn: false },
  };

  const SAMPLE_RAG_DOC = `# Retrieval Architecture Overview

Modern production RAG systems split source documents into overlapping semantic chunks before computing vector embeddings. Choosing chunk size involves a clear trade-off: small chunks improve retrieval precision for fact lookups, while larger chunks preserve reasoning context and cross-sentence references.

## Embedding & Storage Economics

Every token in the corpus must be embedded during initial indexing and re-embedded whenever content changes. Switching from float32 (4 bytes per dimension) to int8 scalar quantization (1 byte per dimension) cuts vector RAM by 75% with minimal recall loss for most enterprise knowledge bases.

## Prompt Caching & Reranking

At query time, injecting the top-K retrieved chunks drives input token spend. Putting stable system instructions and shared domain context at the start of the prompt allows prompt caching to discount repeated tokens by 75% to 95% across providers. Adding a lightweight reranker lets you fetch 20 candidates cheaply and send only the best 4–6 chunks to your flagship LLM.`;

  const SAMPLE_JSON_PAYLOAD = JSON.stringify(
    {
      request_id: 'req_90218',
      records: [
        { order_id: 'ORD-1041', customer_tier: 'enterprise', region: 'us-east', status: 'delayed', amount_usd: 1420.5, carrier: 'ups_ground' },
        { order_id: 'ORD-1042', customer_tier: 'growth', region: 'eu-west', status: 'shipped', amount_usd: 389.0, carrier: 'dhl_express' },
        { order_id: 'ORD-1043', customer_tier: 'starter', region: 'ap-south', status: 'processing', amount_usd: 112.75, carrier: 'fedex_priority' },
        { order_id: 'ORD-1044', customer_tier: 'enterprise', region: 'us-west', status: 'delivered', amount_usd: 2890.0, carrier: 'ups_next_day' },
        { order_id: 'ORD-1045', customer_tier: 'growth', region: 'us-east', status: 'delayed', amount_usd: 645.2, carrier: 'fedex_ground' },
        { order_id: 'ORD-1046', customer_tier: 'enterprise', region: 'eu-central', status: 'shipped', amount_usd: 1940.0, carrier: 'dhl_express' },
      ],
    },
    null,
    2
  );

  const SAMPLE_VERBOSE_PROMPT = `#   System Instructions   


You are a senior customer support triage assistant.



Please follow ALL of the rules below carefully:

-   Always respond in a clear, concise, polite tone.   
-   Never invent refund policies or shipping timelines.   
-   When the ticket references an order ID, extract it exactly.   


##   Output Format   


Return strictly valid JSON with keys: "priority", "category", "summary", and "needs_human".



Do not wrap output in extra commentary or markdown fences.`;

  const CURRENCY_META = {
    USD: { symbol: '$', code: 'USD' },
    INR: { symbol: '₹', code: 'INR' },
    EUR: { symbol: '€', code: 'EUR' },
    GBP: { symbol: '£', code: 'GBP' },
  };

  const state = {
    modelsData: null,
    monetization: null,
    currency: 'USD',
    fxRates: { USD: 1, INR: 86.5, EUR: 0.92, GBP: 0.79 },
    activeTab: 'calculator',
    workload: {
      requests: 5000,
      inTokens: 3500,
      outTokens: 600,
      cacheRate: 40,
      batch: false,
      multiTurn: false,
      turns: 8,
      turnGrowth: 450,
    },
    routePct: 80,
    modelA: '',
    modelB: '',
    search: '',
    providerFilter: 'all',
    tierFilter: 'all',
    sortBy: 'monthly',
    sortDir: 'asc',
    rag: {
      text: SAMPLE_RAG_DOC,
      strategy: 'recursive',
      chunkSize: 110,
      overlap: 20,
      embedModel: '',
      corpusDocs: 10000,
      topK: 6,
      queries: 5000,
      quant: 'float32',
    },
    opt: {
      input: SAMPLE_JSON_PAYLOAD,
      minifyJson: true,
      jsonTsv: true,
      trimWs: true,
      dedupLines: true,
    },
    selfhost: {
      gpuId: 'l40s-48',
      gpuCount: 1,
      hoursPerDay: 24,
      hourlyRate: 0.89,
    },
    sub: {
      planId: 'chatgpt-plus',
      monthlyUsd: 20,
    },
  };

  const $ = (id) => document.getElementById(id);

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function safeExternalUrl(raw) {
    if (!raw || typeof raw !== 'string') return '#';
    try {
      const parsed = new URL(raw, window.location.href);
      return parsed.protocol === 'https:' ? parsed.toString() : '#';
    } catch {
      return '#';
    }
  }

  function showToast(msg) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('visible');
    clearTimeout(showToast._timer);
    showToast._timer = setTimeout(() => el.classList.remove('visible'), 2200);
  }

  function fxRate() {
    return state.fxRates[state.currency] || 1;
  }

  function formatMoney(usd, opts = {}) {
    const { decimals = null, compact = false } = opts;
    const val = usd * fxRate();
    const sym = CURRENCY_META[state.currency]?.symbol || '$';
    const abs = Math.abs(val);
    const sign = val < 0 ? '-' : '';

    if (compact && abs >= 100000) return `${sign}${sym}${(abs / 1000).toFixed(0)}k`;
    if (compact && abs >= 10000) return `${sign}${sym}${(abs / 1000).toFixed(1)}k`;

    let frac = decimals;
    if (frac === null) {
      if (abs === 0) frac = 2;
      else if (abs < 0.01) frac = 4;
      else if (abs < 1000) frac = 2;
      else frac = 0;
    }
    return `${sign}${sym}${abs.toLocaleString('en-US', {
      minimumFractionDigits: frac,
      maximumFractionDigits: frac,
    })}`;
  }

  function formatUnitPrice(usdPerM) {
    if (usdPerM === null || usdPerM === undefined) return '—';
    const val = usdPerM * fxRate();
    const sym = CURRENCY_META[state.currency]?.symbol || '$';
    if (val >= 0.01) {
      const s = val.toFixed(4).replace(/0+$/, '');
      const dec = s.includes('.') ? s.split('.')[1].length : 0;
      return `${sym}${dec < 2 ? val.toFixed(2) : s}`;
    }
    return `${sym}${val.toFixed(4).replace(/0+$/, '')}`;
  }

  function formatContext(ctx) {
    if (!ctx) return '—';
    if (ctx >= 1000000) return `${(ctx / 1000000).toFixed(ctx % 1000000 === 0 ? 0 : 1)}M`;
    if (ctx >= 1000) return `${Math.round(ctx / 1000)}k`;
    return String(ctx);
  }

  function formatInt(n) {
    return Math.round(n).toLocaleString('en-US');
  }

  function getModel(slug) {
    return state.modelsData.chat_models.find((m) => m.slug === slug) || state.modelsData.chat_models[0];
  }

  function getEmbedModel(slug) {
    return (
      state.modelsData.embedding_models.find((m) => m.slug === slug) ||
      state.modelsData.embedding_models[0]
    );
  }

  function effectiveRatesForInput(model, turnInputTokens) {
    const thr = model.long_ctx_threshold;
    const isLong = thr !== null && thr !== undefined && turnInputTokens > thr;
    const inRate = isLong && model.long_ctx_input_per_m ? model.long_ctx_input_per_m : model.input_per_m;
    const outRate = isLong && model.long_ctx_output_per_m ? model.long_ctx_output_per_m : model.output_per_m;
    const cacheReadRate =
      isLong && model.long_ctx_cache_read_per_m !== null && model.long_ctx_cache_read_per_m !== undefined
        ? model.long_ctx_cache_read_per_m
        : model.cache_read_per_m !== null && model.cache_read_per_m !== undefined
          ? model.cache_read_per_m
          : inRate;
    const cacheWriteRate =
      model.cache_write_per_m !== null && model.cache_write_per_m !== undefined
        ? isLong && model.long_ctx_input_per_m
          ? model.long_ctx_input_per_m * 1.25
          : model.cache_write_per_m
        : inRate;
    return { inRate, outRate, cacheReadRate, cacheWriteRate, isLong };
  }

  function calcMonthlyCost(model, workloadOverride = null) {
    const w = workloadOverride || state.workload;
    const sessionsPerMonth = Math.max(0, w.requests) * 30;
    const baseIn = Math.max(0, w.inTokens);
    const outTok = Math.max(0, w.outTokens);
    const hitFrac = Math.min(0.95, Math.max(0, w.cacheRate / 100));
    const batchMult = w.batch ? 0.5 : 1.0;

    if (!w.multiTurn) {
      const r = effectiveRatesForInput(model, baseIn);
      const inM = (sessionsPerMonth * baseIn) / 1_000_000;
      const outM = (sessionsPerMonth * outTok) / 1_000_000;

      // In single-turn steady state, assume 10% of the cached prefix refreshes (cache write) per window
      const hasCacheRead = model.cache_read_per_m !== null && model.cache_read_per_m !== undefined;
      const writeFrac = model.cache_write_per_m !== null && model.cache_write_per_m !== undefined ? hitFrac * 0.1 : 0;
      const readFrac = Math.max(0, hitFrac - writeFrac);
      const uncachedFrac = Math.max(0, 1 - readFrac - writeFrac);

      const inputCost =
        inM * (uncachedFrac * r.inRate + readFrac * r.cacheReadRate + writeFrac * r.cacheWriteRate);
      const outputCost = outM * r.outRate;
      const noCacheTotal = (inM * r.inRate + outputCost) * batchMult;
      const total = (inputCost + outputCost) * batchMult;

      return {
        inputCost: inputCost * batchMult,
        outputCost: outputCost * batchMult,
        total,
        annual: total * 12,
        cacheSavings: Math.max(0, noCacheTotal - total),
        hasCacheDiscount: hasCacheRead && r.cacheReadRate < r.inRate,
        longCtxActive: r.isLong,
        longCtxThreshold: model.long_ctx_threshold,
        peakContext: baseIn,
        sessionTokens: baseIn + outTok,
        singleTurnTokens: baseIn + outTok,
      };
    }

    // Multi-turn agent / chat loop: exact turn-by-turn quadratic history growth
    const turns = Math.max(2, Math.min(50, Math.round(w.turns || 8)));
    const turnGrowth = Math.max(0, w.turnGrowth || 450);

    let sessionInputUsd = 0;
    let sessionOutputUsd = 0;
    let sessionNoCacheUsd = 0;
    let longCtxActive = false;
    let totalSessionTokens = 0;
    let peakContext = baseIn;

    for (let t = 1; t <= turns; t++) {
      if (t === 1) {
        const r = effectiveRatesForInput(model, baseIn);
        if (r.isLong) longCtxActive = true;
        const writeTok = hitFrac > 0 ? baseIn * hitFrac : 0;
        const uncachedTok = baseIn - writeTok;
        sessionInputUsd += (uncachedTok * r.inRate + writeTok * r.cacheWriteRate) / 1_000_000;
        sessionOutputUsd += (outTok * r.outRate) / 1_000_000;
        sessionNoCacheUsd += (baseIn * r.inRate + outTok * r.outRate) / 1_000_000;
        totalSessionTokens += baseIn + outTok;
      } else {
        const histTok = baseIn + (t - 1) * (turnGrowth + outTok);
        const totalIn = histTok + turnGrowth;
        peakContext = Math.max(peakContext, totalIn);
        const r = effectiveRatesForInput(model, totalIn);
        if (r.isLong) longCtxActive = true;
        const cachedHist = histTok * hitFrac;
        const uncachedHist = histTok - cachedHist;
        sessionInputUsd +=
          (cachedHist * r.cacheReadRate + (uncachedHist + turnGrowth) * r.inRate) / 1_000_000;
        sessionOutputUsd += (outTok * r.outRate) / 1_000_000;
        sessionNoCacheUsd += (totalIn * r.inRate + outTok * r.outRate) / 1_000_000;
        totalSessionTokens += totalIn + outTok;
      }
    }

    const inputCost = sessionInputUsd * sessionsPerMonth * batchMult;
    const outputCost = sessionOutputUsd * sessionsPerMonth * batchMult;
    const total = inputCost + outputCost;
    const noCacheTotal = sessionNoCacheUsd * sessionsPerMonth * batchMult;

    return {
      inputCost,
      outputCost,
      total,
      annual: total * 12,
      cacheSavings: Math.max(0, noCacheTotal - total),
      hasCacheDiscount: model.cache_read_per_m !== null && model.cache_read_per_m < model.input_per_m,
      longCtxActive,
      longCtxThreshold: model.long_ctx_threshold,
      peakContext,
      sessionTokens: totalSessionTokens,
      singleTurnTokens: baseIn + outTok,
    };
  }

  /* Heuristic BPE-style token estimator (~chars/4 adjusted for JSON/punctuation/repeated whitespace) */
  function estimateTokens(text) {
    if (!text) return 0;
    const trimmed = text.trim();
    if (!trimmed) return 0;
    const words = trimmed.split(/\s+/);
    let total = 0;
    for (const w of words) {
      const punct = (w.match(/[{}\[\]":,.;()=<>+\-*/\\|@#$%^&!~`]/g) || []).length;
      const alnum = w.length - punct;
      const wordTokens = alnum > 0 ? Math.max(1, Math.ceil(alnum / 4.2)) : 0;
      const punctTokens = punct > 0 ? Math.ceil(punct * 0.65) : 0;
      total += wordTokens + punctTokens;
    }
    const extraSpaceRuns = trimmed.match(/[ \t]{2,}/g) || [];
    for (const run of extraSpaceRuns) total += Math.max(1, Math.floor(run.length / 2));
    const extraNewlineRuns = trimmed.match(/\n{2,}/g) || [];
    for (const run of extraNewlineRuns) total += run.length - 1;
    return total;
  }

  /* RAG chunking */
  function tokenizeSlices(text) {
    const tokens = [];
    const re = /\S+\s*/g;
    let match;
    while ((match = re.exec(text)) !== null) {
      tokens.push({ text: match[0], est: Math.max(1, Math.ceil(match[0].trim().length / 4.2)) });
    }
    return tokens;
  }

  function joinWithTokenWindow(units, chunkSize, overlap) {
    const chunks = [];
    let current = [];
    let currentToks = 0;
    let prevOverlapText = '';

    for (let i = 0; i < units.length; i++) {
      const u = units[i];
      const uToks = Math.max(1, estimateTokens(u));
      if (current.length > 0 && currentToks + uToks > chunkSize) {
        const body = current.join('').trim();
        chunks.push({ text: body, tokens: estimateTokens(body), overlapText: prevOverlapText });
        const tail = [];
        let tailToks = 0;
        for (let j = current.length - 1; j >= 0; j--) {
          const piece = current[j];
          const pToks = Math.max(1, estimateTokens(piece));
          if (tailToks + pToks > overlap && tail.length > 0) break;
          if (tailToks + pToks > chunkSize * 0.5 && tail.length > 0) break;
          tail.unshift(piece);
          tailToks += pToks;
        }
        prevOverlapText = overlap > 0 ? tail.join('').trim() : '';
        current = overlap > 0 ? tail.slice() : [];
        currentToks = overlap > 0 ? tailToks : 0;
      }
      current.push(u);
      currentToks += uToks;
    }
    if (current.length > 0) {
      const body = current.join('').trim();
      if (body) chunks.push({ text: body, tokens: estimateTokens(body), overlapText: prevOverlapText });
    }
    return chunks;
  }

  function splitIntoChunks(text, strategy, chunkSize, overlap) {
    const src = (text || '').trim();
    if (!src) return [];
    const safeChunk = Math.max(20, chunkSize);
    const safeOverlap = Math.min(overlap, Math.floor(safeChunk * 0.5));
    let units = [];
    if (strategy === 'markdown') {
      const blocks = src.split(/(?=\n#{1,6}\s)|\n{2,}/g).filter(Boolean);
      for (const block of blocks) {
        if (estimateTokens(block) > safeChunk) {
          units.push(...(block.match(/[^.!?]+[.!?]+\s*|\S+\s*/g) || [block]));
        } else {
          units.push(block + '\n\n');
        }
      }
    } else if (strategy === 'sentence') {
      units = src.match(/[^.!?\n]+[.!?]+\s*|\n+|[^.!?\n]+/g) || [src];
    } else {
      const paras = src.split(/(\n{2,})/);
      for (const p of paras) {
        if (!p) continue;
        if (estimateTokens(p) <= safeChunk) units.push(p);
        else {
          const lines = p.split(/(\n)/);
          for (const line of lines) {
            if (!line) continue;
            if (estimateTokens(line) <= safeChunk) units.push(line);
            else units.push(...tokenizeSlices(line).map((t) => t.text));
          }
        }
      }
    }
    return joinWithTokenWindow(units, safeChunk, safeOverlap);
  }

  /* JSON compaction */
  function isUniformObjectArray(arr) {
    if (!Array.isArray(arr) || arr.length < 2) return false;
    if (!arr.every((item) => item && typeof item === 'object' && !Array.isArray(item))) return false;
    const keys = Object.keys(arr[0]);
    if (keys.length === 0) return false;
    const keySet = new Set(keys);
    return arr.every((item) => {
      const itemKeys = Object.keys(item);
      if (itemKeys.length !== keys.length) return false;
      return itemKeys.every((k) => keySet.has(k) && (item[k] === null || typeof item[k] !== 'object'));
    });
  }

  function escapeCell(val) {
    if (val === null || val === undefined) return '';
    return String(val).replace(/\t/g, '\\t').replace(/\n/g, '\\n').replace(/\r/g, '');
  }

  function jsonArrayToTsv(arr) {
    const headers = Object.keys(arr[0]);
    const rows = [headers.join('\t')];
    for (const item of arr) rows.push(headers.map((h) => escapeCell(item[h])).join('\t'));
    return rows.join('\n');
  }

  function convertNestedArraysToTsv(value) {
    if (isUniformObjectArray(value)) return `TSV(${value.length} rows):\n${jsonArrayToTsv(value)}`;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const sections = [];
      for (const [k, v] of Object.entries(value)) {
        if (isUniformObjectArray(v)) sections.push(`${k}:\n${jsonArrayToTsv(v)}`);
        else sections.push(`${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`);
      }
      return sections.join('\n\n');
    }
    return null;
  }

  function optimizeText(raw, opts) {
    if (!raw) return '';
    let result = raw;
    const trimmed = raw.trim();
    let parsedJson = null;
    if ((trimmed.startsWith('{') && trimmed.endsWith('}')) || (trimmed.startsWith('[') && trimmed.endsWith(']'))) {
      try { parsedJson = JSON.parse(trimmed); } catch { parsedJson = null; }
    }
    if (parsedJson !== null) {
      if (opts.jsonTsv) {
        const tsv = convertNestedArraysToTsv(parsedJson);
        if (tsv !== null) return tsv;
      }
      return opts.minifyJson ? JSON.stringify(parsedJson) : JSON.stringify(parsedJson, null, 2);
    }
    if (opts.trimWs) {
      result = result
        .split('\n')
        .map((line) => line.replace(/[ \t]+$/g, '').replace(/^(#{1,6})\s{2,}/, '$1 ').replace(/^([-*])\s{2,}/, '$1 '))
        .join('\n')
        .replace(/[ \t]{2,}/g, ' ');
    }
    if (opts.dedupLines) result = result.replace(/\n{3,}/g, '\n\n');
    return result.trim();
  }

  /* Rendering */
  function renderHeaderSync() {
    const el = $('sync-status');
    const d = state.modelsData;
    if (!el || !d) return;
    const date = new Date(d.updated_at);
    const label = Number.isNaN(date.getTime())
      ? d.updated_at
      : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const fxLabel = d.fx_live ? 'live FX' : 'fallback FX';
    el.innerHTML = `<span class="sync-dot" aria-hidden="true"></span><span>Synced ${escapeHtml(label)} · ${d.chat_count} models · ${fxLabel}</span>`;
  }

  function populateSelects() {
    const models = state.modelsData.chat_models;
    const optionsHtml = models
      .map(
        (m) =>
          `<option value="${escapeHtml(m.slug)}">${escapeHtml(m.display_name)} (${escapeHtml(m.provider_label)}) — ${formatUnitPrice(m.input_per_m)} / ${formatUnitPrice(m.output_per_m)}</option>`
      )
      .join('');

    for (const id of ['select-model-a', 'select-model-b', 'sh-model', 'sub-model']) {
      $(id).innerHTML = optionsHtml;
    }
    $('select-model-a').value = state.modelA;
    $('select-model-b').value = state.modelB;
    $('sh-model').value = state.modelA;
    $('sub-model').value = state.modelA;

    const embedSel = $('rag-embed-model');
    embedSel.innerHTML = state.modelsData.embedding_models
      .map(
        (e) =>
          `<option value="${escapeHtml(e.slug)}">${escapeHtml(e.display_name)} (${escapeHtml(e.provider_label)}) — ${formatUnitPrice(e.input_per_m)}/1M</option>`
      )
      .join('');
    embedSel.value = state.rag.embedModel;

    const gpuSel = $('sh-gpu');
    gpuSel.innerHTML = state.modelsData.gpu_profiles
      .map(
        (g) =>
          `<option value="${escapeHtml(g.id)}">${escapeHtml(g.name)} — ${formatMoney(g.hourly_usd, { decimals: 2 })}/hr (${escapeHtml(g.typical_models)})</option>`
      )
      .join('');
    gpuSel.value = state.selfhost.gpuId;

    const plans = state.modelsData.subscription_plans || [];
    const subSel = $('sub-plan');
    if (plans.length > 0) {
      subSel.innerHTML = plans
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}">${escapeHtml(p.name)} — ${formatMoney(p.monthly_usd, { decimals: 0 })}/mo</option>`
        )
        .join('');
      subSel.value = state.sub.planId;
    }
  }

  function renderProviderPills() {
    const providers = Array.from(
      new Map(state.modelsData.chat_models.map((m) => [m.provider, m.provider_label])).entries()
    ).sort((a, b) => a[1].localeCompare(b[1]));
    const pills = [{ id: 'all', label: 'All' }, ...providers.map(([id, label]) => ({ id, label }))];
    $('provider-pills').innerHTML = pills
      .map(
        (p) =>
          `<button type="button" class="filter-pill${state.providerFilter === p.id ? ' active' : ''}" data-provider="${escapeHtml(p.id)}">${escapeHtml(p.label)}</button>`
      )
      .join('');
  }

  function renderMultiTurnSummary() {
    const drawer = $('multiturn-drawer');
    const lbl = $('input-requests-label');
    drawer.hidden = !state.workload.multiTurn;
    lbl.textContent = state.workload.multiTurn ? 'Daily Sessions' : 'Daily Requests';

    if (!state.workload.multiTurn) return;
    const sample = calcMonthlyCost(getModel(state.modelA));
    const mult = sample.singleTurnTokens > 0 ? sample.sessionTokens / sample.singleTurnTokens : 1;
    $('multiturn-summary').textContent =
      `Avg session: ${formatInt(sample.sessionTokens)} tokens (${mult.toFixed(1)}× single-turn) · Turn ${state.workload.turns} peak context: ${formatContext(sample.peakContext)}`;
  }

  function renderCompareCards() {
    const mA = getModel(state.modelA);
    const mB = getModel(state.modelB);
    const cA = calcMonthlyCost(mA);
    const cB = calcMonthlyCost(mB);
    const maxTotal = Math.max(cA.total, cB.total, 0.0001);
    const aWins = cA.total <= cB.total;

    const buildCard = (model, cost, isWinner, barClass, badgeLabel) => {
      const longBadge = cost.longCtxActive
        ? `<span class="tag tag-warn">Long-ctx tier (&gt;${formatContext(cost.longCtxThreshold)})</span>`
        : '';
      const cacheWriteBadge =
        model.cache_write_per_m !== null && model.cache_write_per_m !== undefined
          ? `<span class="tag">Cache write ${formatUnitPrice(model.cache_write_per_m)}</span>`
          : '';
      return `
        <div class="model-stat-top">
          <div>
            <div class="model-stat-name">${escapeHtml(model.display_name)}</div>
            <div class="model-stat-provider">${escapeHtml(model.provider_label)} · ${formatContext(model.context_window)} ctx</div>
            ${longBadge || cacheWriteBadge ? `<div class="ctx-badge-row">${longBadge}${cacheWriteBadge}</div>` : ''}
          </div>
          <span class="tag tag-${escapeHtml(model.tier)}">${isWinner ? 'Lower Cost' : badgeLabel}</span>
        </div>
        <div class="cost-big">${formatMoney(cost.total)}<span class="cost-period">/ month</span></div>
        <div class="cost-bar-track" aria-hidden="true">
          <div class="cost-bar-fill ${barClass}" style="width:${Math.max(4, (cost.total / maxTotal) * 100).toFixed(1)}%"></div>
        </div>
        <div class="stat-breakdown">
          <div class="stat-kv"><span>Input / mo</span><strong>${formatMoney(cost.inputCost)}</strong></div>
          <div class="stat-kv"><span>Output / mo</span><strong>${formatMoney(cost.outputCost)}</strong></div>
          <div class="stat-kv"><span>Annual</span><strong>${formatMoney(cost.annual)}</strong></div>
        </div>
        <div class="stat-breakdown" style="margin-top:8px; padding-top:8px;">
          <div class="stat-kv"><span>Cache saves</span><strong>${formatMoney(cost.cacheSavings)}/mo</strong></div>
          <div class="stat-kv"><span>${cost.longCtxActive ? 'In / 1M (long)' : 'In / 1M'}</span><strong>${formatUnitPrice(cost.longCtxActive && model.long_ctx_input_per_m ? model.long_ctx_input_per_m : model.input_per_m)}</strong></div>
          <div class="stat-kv"><span>${cost.longCtxActive ? 'Out / 1M (long)' : 'Out / 1M'}</span><strong>${formatUnitPrice(cost.longCtxActive && model.long_ctx_output_per_m ? model.long_ctx_output_per_m : model.output_per_m)}</strong></div>
        </div>
      `;
    };

    const cardA = $('card-model-a');
    const cardB = $('card-model-b');
    cardA.className = `model-stat-col${aWins ? ' winner' : ''}`;
    cardB.className = `model-stat-col${!aWins ? ' winner' : ''}`;
    cardA.innerHTML = buildCard(mA, cA, aWins, 'a', 'Model A');
    cardB.innerHTML = buildCard(mB, cB, !aWins, 'b', 'Model B');

    const banner = $('savings-banner');
    const diff = Math.abs(cA.total - cB.total);
    if (diff < 0.005) {
      banner.className = 'savings-banner';
      banner.innerHTML = `<span><strong>${escapeHtml(mA.display_name)}</strong> and <strong>${escapeHtml(mB.display_name)}</strong> cost virtually the same for this workload.</span>`;
    } else {
      const winner = aWins ? mA : mB;
      const loser = aWins ? mB : mA;
      const pct = ((diff / Math.max(cA.total, cB.total)) * 100).toFixed(1);
      banner.className = aWins ? 'savings-banner' : 'savings-banner amber';
      banner.innerHTML = `
        <span><strong>${escapeHtml(winner.display_name)}</strong> saves <strong>${formatMoney(diff)}/mo</strong> (${pct}%) vs ${escapeHtml(loser.display_name)} &mdash; <strong>${formatMoney(diff * 12)}/yr</strong>.</span>
        <a class="btn btn-sm" href="./compare/index.html">View all matchups</a>
      `;
    }

    renderRouting(mA, mB, cA, cB);
  }

  function renderRouting(mA, mB, cA, cB) {
    const cheapM = cA.total <= cB.total ? mA : mB;
    const priceyM = cA.total <= cB.total ? mB : mA;
    const cheapCost = Math.min(cA.total, cB.total);
    const priceyCost = Math.max(cA.total, cB.total);

    const frac = Math.max(0, Math.min(0.95, state.routePct / 100));
    const blended = frac * cheapCost + (1 - frac) * priceyCost;
    const savingsMo = Math.max(0, priceyCost - blended);
    const savingsPct = priceyCost > 0 ? (savingsMo / priceyCost) * 100 : 0;

    $('route-pct-label').textContent = `${state.routePct}%`;
    $('route-slider-title').textContent = `Traffic routed to ${cheapM.display_name}`;
    $('route-desc').textContent = `Send ${state.routePct}% of traffic to ${cheapM.display_name} and escalate ${100 - state.routePct}% to ${priceyM.display_name}.`;

    $('routing-stats').innerHTML = `
      <div class="metric-box accent">
        <div class="metric-label">Blended Monthly</div>
        <div class="metric-value">${formatMoney(blended)}</div>
        <div class="metric-note">vs ${formatMoney(priceyCost)} 100% ${escapeHtml(priceyM.display_name)}</div>
      </div>
      <div class="metric-box">
        <div class="metric-label">Savings vs Higher Tier</div>
        <div class="metric-value">${savingsPct.toFixed(1)}%</div>
        <div class="metric-note">${formatMoney(savingsMo)}/mo saved</div>
      </div>
      <div class="metric-box">
        <div class="metric-label">Annual Routing Savings</div>
        <div class="metric-value">${formatMoney(savingsMo * 12)}</div>
        <div class="metric-note">Zero quality drop on escalated calls</div>
      </div>
    `;
  }

  function getFilteredSortedModels() {
    const q = state.search.trim().toLowerCase();
    const rows = state.modelsData.chat_models
      .filter((m) => {
        if (state.providerFilter !== 'all' && m.provider !== state.providerFilter) return false;
        if (state.tierFilter !== 'all' && m.tier !== state.tierFilter) return false;
        if (q && !`${m.display_name} ${m.id} ${m.provider_label}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .map((m) => {
        const res = calcMonthlyCost(m);
        return { ...m, monthly: res.total, longCtxActive: res.longCtxActive };
      });

    const dir = state.sortDir === 'asc' ? 1 : -1;
    rows.sort((a, b) => {
      const key = state.sortBy;
      const av = a[key] === null || a[key] === undefined ? Infinity : a[key];
      const bv = b[key] === null || b[key] === undefined ? Infinity : b[key];
      if (typeof av === 'string') return av.localeCompare(bv) * dir;
      if (av === bv) return a.display_name.localeCompare(b.display_name);
      return (av - bv) * dir;
    });
    return rows;
  }

  function renderMatrix() {
    const rows = getFilteredSortedModels();
    $('matrix-count').textContent = `Showing ${rows.length} of ${state.modelsData.chat_count} models across 10 providers · sorted by ${state.sortBy.replace('_', ' ')} (${state.sortDir})`;

    document.querySelectorAll('#models-table .sort-btn').forEach((btn) => {
      const isActive = btn.dataset.sort === state.sortBy;
      btn.classList.toggle('active', isActive);
      const base = btn.textContent.replace(/\s*[↑↓]$/, '');
      btn.textContent = isActive ? `${base} ${state.sortDir === 'asc' ? '↑' : '↓'}` : base;
    });

    if (rows.length === 0) {
      $('models-tbody').innerHTML = `<tr><td colspan="8" style="text-align:center; padding:24px; color:var(--muted);">No models match your current filter.</td></tr>`;
      return;
    }

    $('models-tbody').innerHTML = rows
      .map((m) => {
        const isA = m.slug === state.modelA;
        const isB = m.slug === state.modelB;
        const trClass = isA ? 'selected-a' : isB ? 'selected-b' : '';
        const cacheCell =
          m.cache_write_per_m !== null && m.cache_write_per_m !== undefined
            ? `${formatUnitPrice(m.cache_read_per_m)} / ${formatUnitPrice(m.cache_write_per_m)}`
            : formatUnitPrice(m.cache_read_per_m);
        return `
          <tr class="${trClass}">
            <td>
              <div class="model-cell-name">
                <a href="./pricing/${escapeHtml(m.slug)}.html" style="color:var(--ink);">${escapeHtml(m.display_name)}</a>
                ${m.longCtxActive ? `<span class="tag tag-warn">&gt;${formatContext(m.long_ctx_threshold)}</span>` : ''}
              </div>
              <div class="model-cell-sub">${escapeHtml(m.provider_label)} · ${escapeHtml(m.id)}</div>
            </td>
            <td><span class="tag tag-${escapeHtml(m.tier)}">${escapeHtml(m.tier)}</span></td>
            <td class="num">${formatUnitPrice(m.input_per_m)}</td>
            <td class="num">${formatUnitPrice(m.output_per_m)}</td>
            <td class="num">${cacheCell}</td>
            <td class="num">${formatContext(m.context_window)}</td>
            <td class="num"><strong>${formatMoney(m.monthly)}</strong></td>
            <td>
              <div class="row-actions">
                <button type="button" class="row-pick-btn${isA ? ' active-a' : ''}" data-pick="a" data-slug="${escapeHtml(m.slug)}" title="Set as Model A">A</button>
                <button type="button" class="row-pick-btn${isB ? ' active-b' : ''}" data-pick="b" data-slug="${escapeHtml(m.slug)}" title="Set as Model B">B</button>
              </div>
            </td>
          </tr>
        `;
      })
      .join('');
  }

  function renderRag() {
    $('rag-chunk-size-val').textContent = state.rag.chunkSize;
    $('rag-overlap-val').textContent = state.rag.overlap;
    const chunks = splitIntoChunks(state.rag.text, state.rag.strategy, state.rag.chunkSize, state.rag.overlap);
    const embed = getEmbedModel(state.rag.embedModel);
    const sampleRawTokens = estimateTokens(state.rag.text);
    const totalChunkTokens = chunks.reduce((acc, c) => acc + c.tokens, 0);
    const avgChunkTokens = chunks.length ? Math.round(totalChunkTokens / chunks.length) : 0;
    const overlapPct = sampleRawTokens > 0 ? Math.max(0, ((totalChunkTokens - sampleRawTokens) / sampleRawTokens) * 100) : 0;

    const chunksPerDoc = Math.max(1, chunks.length || 1);
    const totalVectors = Math.max(0, state.rag.corpusDocs) * chunksPerDoc;
    const corpusTokens = Math.max(0, state.rag.corpusDocs) * Math.max(1, totalChunkTokens || 1);
    const indexCost = (corpusTokens / 1_000_000) * embed.input_per_m;

    const bytesPerDim = state.rag.quant === 'int8' ? 1 : 4;
    const vectorMb = (totalVectors * embed.default_dims * bytesPerDim * 1.15) / (1024 * 1024);
    const memLabel = vectorMb >= 1024 ? `${(vectorMb / 1024).toFixed(2)} GB` : `${vectorMb.toFixed(1)} MB`;

    const llm = getModel(state.modelA);
    const queryTokensPerReq = Math.max(1, state.rag.topK) * Math.max(1, avgChunkTokens || state.rag.chunkSize);
    const monthlyRetrievalLlmUsd = ((Math.max(0, state.rag.queries) * 30 * queryTokensPerReq) / 1_000_000) * llm.input_per_m;
    const monthlyQueryEmbedUsd = ((Math.max(0, state.rag.queries) * 30 * 40) / 1_000_000) * embed.input_per_m;

    $('rag-metrics').innerHTML = `
      <div class="metric-box"><div class="metric-label">Sample Chunks</div><div class="metric-value">${chunks.length}</div><div class="metric-note">Avg ${avgChunkTokens} tok / chunk</div></div>
      <div class="metric-box"><div class="metric-label">Overlap Overhead</div><div class="metric-value">${overlapPct.toFixed(1)}%</div><div class="metric-note">${totalChunkTokens} vs ${sampleRawTokens} raw tok</div></div>
      <div class="metric-box accent"><div class="metric-label">One-Time Index Cost</div><div class="metric-value">${formatMoney(indexCost)}</div><div class="metric-note">${formatInt(totalVectors)} vectors total</div></div>
      <div class="metric-box"><div class="metric-label">Est. Vector RAM</div><div class="metric-value">${memLabel}</div><div class="metric-note">${embed.default_dims}d · ${state.rag.quant} (+HNSW)</div></div>
      <div class="metric-box"><div class="metric-label">Monthly Retrieval LLM</div><div class="metric-value">${formatMoney(monthlyRetrievalLlmUsd)}</div><div class="metric-note">${escapeHtml(llm.display_name)} · +${formatMoney(monthlyQueryEmbedUsd)} embed</div></div>
    `;

    const previewEl = $('rag-chunks-preview');
    if (chunks.length === 0) {
      previewEl.innerHTML = `<div class="chunk-block alt-a" style="color:var(--muted);">Paste text above or click "Load Sample Doc" to inspect chunk boundaries.</div>`;
      return;
    }
    previewEl.innerHTML = chunks
      .slice(0, 18)
      .map((chunk, idx) => {
        let htmlText = escapeHtml(chunk.text);
        if (chunk.overlapText && chunk.overlapText.length >= 6) {
          const escOverlap = escapeHtml(chunk.overlapText);
          if (htmlText.startsWith(escOverlap)) {
            htmlText = `<mark class="overlap-mark">${escOverlap}</mark>${htmlText.slice(escOverlap.length)}`;
          }
        }
        return `<div class="chunk-block ${idx % 2 === 0 ? 'alt-a' : 'alt-b'}"><div class="chunk-head"><span>Chunk #${idx + 1}</span><span>~${chunk.tokens} tokens · ${chunk.text.length} chars</span></div><div class="chunk-text">${htmlText}</div></div>`;
      })
      .join('');
  }

  function renderOptimizer() {
    const raw = state.opt.input;
    const optimized = optimizeText(raw, state.opt);
    const inTok = estimateTokens(raw);
    const outTok = estimateTokens(optimized);
    const savedTok = Math.max(0, inTok - outTok);
    const pctSaved = inTok > 0 ? (savedTok / inTok) * 100 : 0;

    const modelA = getModel(state.modelA);
    const annualSavingsUsd = ((savedTok * Math.max(0, state.workload.requests) * 365) / 1_000_000) * modelA.input_per_m;

    $('opt-output').value = optimized;
    $('opt-in-count').textContent = `${formatInt(inTok)} tokens`;
    $('opt-out-count').textContent = `${formatInt(outTok)} tokens`;

    $('opt-metrics').innerHTML = `
      <div class="metric-box"><div class="metric-label">Tokens Before</div><div class="metric-value">${formatInt(inTok)}</div><div class="metric-note">${raw.length.toLocaleString('en-US')} chars</div></div>
      <div class="metric-box"><div class="metric-label">Tokens After</div><div class="metric-value">${formatInt(outTok)}</div><div class="metric-note">${optimized.length.toLocaleString('en-US')} chars</div></div>
      <div class="metric-box accent"><div class="metric-label">Token Reduction</div><div class="metric-value">${pctSaved.toFixed(1)}%</div><div class="metric-note">${formatInt(savedTok)} tokens saved / req</div></div>
      <div class="metric-box accent"><div class="metric-label">Annual Savings Est.</div><div class="metric-value">${formatMoney(annualSavingsUsd)}</div><div class="metric-note">On ${escapeHtml(modelA.display_name)} input</div></div>
    `;
  }

  function renderSelfHostChart(apiCostAtReq, gpuMonthlyUsd, currentReqs, breakEvenReqs, modelName, gpuName) {
    const W = 760;
    const H = 290;
    const padL = 74;
    const padR = 26;
    const padT = 20;
    const padB = 46;
    const plotW = W - padL - padR;
    const plotH = H - padT - padB;

    const maxX = Math.max(
      currentReqs * 2.2,
      breakEvenReqs > 0 && Number.isFinite(breakEvenReqs) ? breakEvenReqs * 1.65 : 10000,
      1000
    );
    const maxY = Math.max(apiCostAtReq(maxX), gpuMonthlyUsd * 1.45, 50) * 1.08;
    const sx = (x) => padL + (x / maxX) * plotW;
    const sy = (y) => padT + plotH - (y / maxY) * plotH;

    let gridHtml = '';
    for (let i = 0; i <= 4; i++) {
      const yVal = (maxY * i) / 4;
      const yPos = sy(yVal);
      gridHtml += `<line x1="${padL}" y1="${yPos.toFixed(1)}" x2="${W - padR}" y2="${yPos.toFixed(1)}" stroke="#e5e3dc" stroke-dasharray="${i === 0 ? 'none' : '4 4'}" />`;
      gridHtml += `<text x="${padL - 10}" y="${(yPos + 4).toFixed(1)}" text-anchor="end" fill="#585f6b" font-size="11" font-family="JetBrains Mono, monospace">${escapeHtml(formatMoney(yVal, { compact: true, decimals: yVal < 100 ? 0 : null }))}</text>`;
    }
    for (let i = 0; i <= 4; i++) {
      const xVal = (maxX * i) / 4;
      const xPos = sx(xVal);
      const lbl = xVal >= 1000 ? `${(xVal / 1000).toFixed(xVal >= 10000 ? 0 : 1)}k` : String(Math.round(xVal));
      gridHtml += `<line x1="${xPos.toFixed(1)}" y1="${padT}" x2="${xPos.toFixed(1)}" y2="${padT + plotH}" stroke="#eceae4" />`;
      gridHtml += `<text x="${xPos.toFixed(1)}" y="${padT + plotH + 20}" text-anchor="middle" fill="#585f6b" font-size="11" font-family="JetBrains Mono, monospace">${lbl}</text>`;
    }

    const apiPath = `M ${sx(0).toFixed(1)} ${sy(apiCostAtReq(0)).toFixed(1)} L ${sx(maxX).toFixed(1)} ${sy(apiCostAtReq(maxX)).toFixed(1)}`;
    const gpuPath = `M ${sx(0).toFixed(1)} ${sy(gpuMonthlyUsd).toFixed(1)} L ${sx(maxX).toFixed(1)} ${sy(gpuMonthlyUsd).toFixed(1)}`;

    let breakEvenSvg = '';
    if (breakEvenReqs > 0 && breakEvenReqs <= maxX) {
      const bx = sx(breakEvenReqs);
      const by = sy(gpuMonthlyUsd);
      const beText = `Break-even ~${formatInt(breakEvenReqs)}/day`;
      const pillW = Math.max(134, beText.length * 6.9 + 16);
      const placeLeft = bx + pillW + 10 > W - padR;
      const pillX = placeLeft ? bx - pillW - 8 : bx + 8;
      const pillY = by + 10 > padT + plotH - 26 ? Math.max(padT + 4, by - 28) : by + 10;
      breakEvenSvg = `
        <line x1="${bx.toFixed(1)}" y1="${by.toFixed(1)}" x2="${bx.toFixed(1)}" y2="${padT + plotH}" stroke="#b45309" stroke-width="1" stroke-dasharray="3 3" opacity="0.65" />
        <circle cx="${bx.toFixed(1)}" cy="${by.toFixed(1)}" r="5" fill="#ffffff" stroke="#b45309" stroke-width="2.5" />
        <rect x="${pillX.toFixed(1)}" y="${pillY.toFixed(1)}" width="${pillW.toFixed(1)}" height="22" rx="5" fill="#ffffff" stroke="#f0d4a8" stroke-width="1" />
        <text x="${(pillX + pillW / 2).toFixed(1)}" y="${(pillY + 14.5).toFixed(1)}" fill="#b45309" font-size="11" font-weight="600" font-family="JetBrains Mono, monospace" text-anchor="middle">${beText}</text>
      `;
    }

    const cx = sx(Math.min(currentReqs, maxX));
    const cyApi = sy(apiCostAtReq(Math.min(currentReqs, maxX)));

    $('sh-chart-meta').textContent = `${modelName} vs ${gpuName}`;
    $('sh-chart-container').innerHTML = `
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Monthly cost break-even chart comparing API spend and self-hosted GPU cost">
        ${gridHtml}
        <path d="${gpuPath}" fill="none" stroke="#b45309" stroke-width="2.5" />
        <path d="${apiPath}" fill="none" stroke="#0f766e" stroke-width="2.5" />
        ${breakEvenSvg}
        <line x1="${cx.toFixed(1)}" y1="${padT}" x2="${cx.toFixed(1)}" y2="${padT + plotH}" stroke="#141517" stroke-width="1" stroke-dasharray="2 3" opacity="0.4" />
        <circle cx="${cx.toFixed(1)}" cy="${cyApi.toFixed(1)}" r="4.5" fill="#141517" />
        <text x="${(padL + plotW / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle" fill="#3c424d" font-size="12" font-weight="600">${state.workload.multiTurn ? 'Daily Sessions' : 'Daily Requests'}</text>
      </svg>
    `;
  }

  function renderSelfHost() {
    const model = getModel(state.modelA);
    const gpu = state.modelsData.gpu_profiles.find((g) => g.id === state.selfhost.gpuId) || state.modelsData.gpu_profiles[0];
    $('sh-hours-val').textContent = `${state.selfhost.hoursPerDay}h`;
    const gpuMonthlyUsd = state.selfhost.gpuCount * state.selfhost.hoursPerDay * 30 * state.selfhost.hourlyRate;
    const apiCurrent = calcMonthlyCost(model).total;
    const apiPerReq = state.workload.requests > 0 ? apiCurrent / (state.workload.requests * 30) : 0;
    const breakEvenReqs = apiPerReq > 0 ? gpuMonthlyUsd / (apiPerReq * 30) : Infinity;

    const unitLbl = state.workload.multiTurn ? 'sessions/day' : 'requests/day';
    const capacityPerSec = gpu.tokens_per_sec * state.selfhost.gpuCount;
    const dailyOutCapacity = capacityPerSec * (state.selfhost.hoursPerDay * 3600) * 0.55;
    const outMultiplier = state.workload.multiTurn ? state.workload.turns : 1;
    const dailyOutNeeded = state.workload.requests * state.workload.outTokens * outMultiplier;
    const utilPct = dailyOutCapacity > 0 ? (dailyOutNeeded / dailyOutCapacity) * 100 : 999;

    $('sh-metrics').innerHTML = `
      <div class="metric-box"><div class="metric-label">API Monthly Cost</div><div class="metric-value">${formatMoney(apiCurrent)}</div><div class="metric-note">${escapeHtml(model.display_name)}</div></div>
      <div class="metric-box"><div class="metric-label">GPU Monthly Cost</div><div class="metric-value">${formatMoney(gpuMonthlyUsd)}</div><div class="metric-note">${state.selfhost.gpuCount}× ${escapeHtml(gpu.name)}</div></div>
      <div class="metric-box accent"><div class="metric-label">Break-Even Volume</div><div class="metric-value">${Number.isFinite(breakEvenReqs) ? formatInt(breakEvenReqs) : '—'}</div><div class="metric-note">${unitLbl}</div></div>
      <div class="metric-box"><div class="metric-label">Est. GPU Utilization</div><div class="metric-value">${utilPct > 999 ? '>999%' : `${utilPct.toFixed(1)}%`}</div><div class="metric-note">~${formatInt(capacityPerSec)} tok/s peak · 55% eff.</div></div>
    `;

    const verdict = $('sh-verdict');
    const diff = Math.abs(apiCurrent - gpuMonthlyUsd);
    if (apiCurrent < gpuMonthlyUsd) {
      verdict.className = 'savings-banner';
      verdict.innerHTML = `<span>At <strong>${formatInt(state.workload.requests)} ${unitLbl}</strong>, the <strong>${escapeHtml(model.display_name)} API</strong> saves <strong>${formatMoney(diff)}/mo</strong> vs renting ${state.selfhost.gpuCount}× ${escapeHtml(gpu.name)}. Self-hosting breaks even at ~<strong>${formatInt(breakEvenReqs)} ${unitLbl}</strong> (excluding DevOps overhead).</span>`;
    } else if (utilPct > 100) {
      verdict.className = 'savings-banner amber';
      verdict.innerHTML = `<span>Self-hosting looks <strong>${formatMoney(diff)}/mo</strong> cheaper on raw compute, but current output volume exceeds one node's estimated throughput (<strong>${utilPct.toFixed(0)}%</strong>). Increase GPU count before switching.</span>`;
    } else {
      verdict.className = 'savings-banner amber';
      verdict.innerHTML = `<span>At <strong>${formatInt(state.workload.requests)} ${unitLbl}</strong>, self-hosting <strong>${state.selfhost.gpuCount}× ${escapeHtml(gpu.name)}</strong> saves <strong>${formatMoney(diff)}/mo</strong> (${formatMoney(diff * 12)}/yr) on raw compute at ~${utilPct.toFixed(1)}% utilization.</span>`;
    }

    renderSelfHostChart((dailyReqs) => apiPerReq * dailyReqs * 30, gpuMonthlyUsd, state.workload.requests, breakEvenReqs, model.display_name, gpu.name);
    renderSubscriptionBreakEven(model, apiCurrent, apiPerReq, unitLbl);
  }

  function renderSubscriptionBreakEven(model, apiCurrent, apiPerReq, unitLbl) {
    const planCostUsd = Math.max(0.01, state.sub.monthlyUsd);
    const planObj = (state.modelsData.subscription_plans || []).find((p) => p.id === state.sub.planId);
    const planName = planObj ? planObj.name : 'Flat Plan';
    const breakEvenDaily = apiPerReq > 0 ? planCostUsd / (apiPerReq * 30) : Infinity;
    const costPerUnit = apiPerReq;

    $('sub-metrics').innerHTML = `
      <div class="metric-box"><div class="metric-label">API Monthly Equivalent</div><div class="metric-value">${formatMoney(apiCurrent)}</div><div class="metric-note">${escapeHtml(model.display_name)}</div></div>
      <div class="metric-box"><div class="metric-label">Flat Subscription Cost</div><div class="metric-value">${formatMoney(planCostUsd)}</div><div class="metric-note">${escapeHtml(planName)}</div></div>
      <div class="metric-box accent"><div class="metric-label">Break-Even Usage</div><div class="metric-value">${Number.isFinite(breakEvenDaily) ? (breakEvenDaily >= 10 ? formatInt(breakEvenDaily) : breakEvenDaily.toFixed(1)) : '—'}</div><div class="metric-note">${unitLbl}</div></div>
      <div class="metric-box"><div class="metric-label">Unit API Cost</div><div class="metric-value">${formatMoney(costPerUnit, { decimals: 4 })}</div><div class="metric-note">per ${state.workload.multiTurn ? 'session' : 'request'}</div></div>
    `;

    const verdict = $('sub-verdict');
    const diff = Math.abs(apiCurrent - planCostUsd);
    if (apiCurrent < planCostUsd) {
      verdict.className = 'savings-banner';
      verdict.innerHTML = `<span>Pay-as-you-go <strong>${escapeHtml(model.display_name)} API</strong> saves <strong>${formatMoney(diff)}/mo</strong> vs a ${formatMoney(planCostUsd)}/mo flat plan. You need ~<strong>${Number.isFinite(breakEvenDaily) ? (breakEvenDaily >= 10 ? formatInt(breakEvenDaily) : breakEvenDaily.toFixed(1)) : '—'} ${unitLbl}</strong> for the flat plan to pay for itself.</span>`;
    } else {
      verdict.className = 'savings-banner amber';
      verdict.innerHTML = `<span>At this volume, a <strong>${formatMoney(planCostUsd)}/mo flat subscription</strong> beats metered API billing by <strong>${formatMoney(diff)}/mo</strong> (subject to the provider's rate limits and fair-use caps).</span>`;
    }
  }

  function renderPartners(groupKey, containerId, title) {
    const el = $(containerId);
    const items = state.monetization?.affiliates?.[groupKey] || [];
    if (!el || items.length === 0) return;
    el.innerHTML = `
      <div class="partner-strip-head">
        <span>${escapeHtml(title)}</span>
        <span>Partner links · disclosures below</span>
      </div>
      <div class="partner-grid">
        ${items
          .map(
            (item) => `
              <a class="partner-item" href="${escapeHtml(safeExternalUrl(item.url))}" target="_blank" rel="noopener noreferrer sponsored">
                <div class="partner-item-top">
                  <strong>${escapeHtml(item.name)}</strong>
                  <span class="tag">${escapeHtml(item.tag || 'Partner')}</span>
                </div>
                <span>${escapeHtml(item.summary)}</span>
              </a>
            `
          )
          .join('')}
      </div>
    `;
  }

  function buildUpiUri(vpa, payeeName, amount, note) {
    if (!vpa || !/^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(vpa)) return '#';
    const params = [
      `pa=${vpa}`,
      `pn=${encodeURIComponent(payeeName || 'Akshit Gupta')}`,
    ];
    if (amount !== null && amount !== undefined && Number(amount) > 0) {
      params.push(`am=${Math.round(Number(amount))}`);
    }
    params.push('cu=INR');
    params.push(`tn=${encodeURIComponent(note || 'Support TokenLedger')}`);
    return `upi://pay?${params.join('&')}`;
  }

  function applySupportUpiPreset(amountKey) {
    const upi = state.monetization?.upi;
    if (!upi || !upi.enabled) return;
    const isAny = amountKey === 'any';
    const amtNum = isAny ? null : Number(amountKey);
    const svgFile = isAny ? './assets/upi-qr-any.svg' : `./assets/upi-qr-${amtNum}.svg`;
    const img = $('upi-qr-img');
    const link = $('upi-pay-link');
    if (img) {
      img.src = svgFile;
      img.alt = `UPI QR code for ${upi.vpa}${amtNum ? ` (₹${amtNum})` : ''}`;
    }
    if (link) {
      link.href = buildUpiUri(upi.vpa, upi.payee_name, amtNum, 'Support TokenLedger');
      link.textContent = amtNum ? `Open in UPI App (₹${amtNum})` : 'Open in UPI App';
    }
    document.querySelectorAll('#upi-amount-presets .preset-btn').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.upiAmount === String(amountKey));
    });
  }

  function renderMonetization() {
    const mon = state.monetization;
    if (!mon) return;
    const p = mon.product;
    const upi = mon.upi;
    $('product-title').textContent = p.title;
    $('product-desc').textContent = p.tagline;
    $('product-price').textContent = p.price;
    $('product-billing').textContent = p.billing_note;
    $('product-features').innerHTML = p.features
      .slice(0, 3)
      .map((f) => {
        const parts = f.split(' — ');
        return `<li>${escapeHtml(parts[0])} — ${escapeHtml(parts[1] || '')}</li>`;
      })
      .join('');

    const cta = $('product-cta');
    const safeCheckout = safeExternalUrl(p.checkout_url);
    const kitUpiBox = $('kit-upi-box');
    if (p.configured && safeCheckout !== '#') {
      cta.textContent = p.cta_label || `Buy — ${p.price}`;
      cta.href = safeCheckout;
      cta.target = '_blank';
      cta.rel = 'noopener noreferrer';
      if (kitUpiBox) kitUpiBox.hidden = true;
      $('kit-modal-status').innerHTML = `<span>Ready for instant download on <a href="${escapeHtml(safeCheckout)}" target="_blank" rel="noopener noreferrer">${escapeHtml(safeCheckout)}</a>.</span>`;
      $('kit-modal-primary').textContent = p.cta_label || `Get Kit (${p.price})`;
      $('kit-modal-primary').href = safeCheckout;
      $('kit-modal-primary').target = '_blank';
      $('kit-modal-primary').rel = 'noopener noreferrer';
    } else if (upi && upi.enabled && /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(upi.vpa || '')) {
      const kitAmt = Number(upi.kit_price_inr || 299);
      cta.textContent = p.unconfigured_label || `Get Kit via UPI — ₹${kitAmt}`;
      cta.href = '#buy-kit';
      cta.addEventListener('click', (e) => {
        e.preventDefault();
        $('kit-modal').showModal();
      });
      if (kitUpiBox) {
        kitUpiBox.hidden = false;
        $('kit-upi-qr-img').src = `./assets/upi-qr-${kitAmt}.svg`;
        $('kit-upi-qr-img').alt = `UPI QR code to pay ₹${kitAmt} for the TokenLedger Python Kit`;
        $('kit-upi-vpa').textContent = upi.vpa;
        const payLink = $('kit-upi-pay-link');
        payLink.href = buildUpiUri(upi.vpa, upi.payee_name, kitAmt, 'TokenLedger Python Kit');
        payLink.textContent = `Pay ₹${kitAmt} in UPI App`;
        if (upi.fulfillment_note) {
          $('kit-upi-note').innerHTML = `<strong>Step 1:</strong> Pay ₹${kitAmt} via any UPI app (GPay, PhonePe, Paytm, BHIM). <strong>Step 2:</strong> ${escapeHtml(upi.fulfillment_note)}`;
        }
      }
      $('kit-modal-status').innerHTML = `<span>All core calculators, RAG chunker, optimizer, and pricing pages on this site remain free.</span>`;
    } else {
      cta.textContent = p.unconfigured_label || 'Preview Included Modules';
      cta.href = '#kit-preview';
      cta.addEventListener('click', (e) => {
        e.preventDefault();
        $('kit-modal').showModal();
      });
    }

    if (upi && upi.enabled && /^[a-zA-Z0-9._-]+@[a-zA-Z0-9.-]+$/.test(upi.vpa || '')) {
      $('support-upi-vpa').textContent = upi.vpa;
      applySupportUpiPreset('99');
    } else {
      const hdrBtn = $('btn-open-upi-modal');
      const ftrBtn = $('btn-footer-upi');
      if (hdrBtn) hdrBtn.hidden = true;
      if (ftrBtn) ftrBtn.hidden = true;
    }

    $('kit-modal-title').textContent = p.title;
    $('kit-modal-desc').textContent = p.tagline;
    $('kit-modal-features').innerHTML = p.features.map((f) => `<li>${escapeHtml(f)}</li>`).join('');

    renderPartners('gateway', 'partner-gateway', 'Recommended API Gateways');
    renderPartners('rag', 'partner-rag', 'Recommended Vector Databases');
    renderPartners('selfhost', 'partner-selfhost', 'Recommended GPU Cloud Providers');

    if (mon.disclosure) $('footer-disclosure').textContent = mon.disclosure;

    const ads = mon.ads;
    if (ads && ads.provider === 'ethicalads' && /^[a-z0-9-]+$/i.test(ads.ethicalads_publisher || '')) {
      const slot = $('ad-slot');
      slot.style.display = 'block';
      slot.innerHTML = `<div data-ea-publisher="${escapeHtml(ads.ethicalads_publisher)}" data-ea-type="text" class="flat adaptive"></div>`;
      const s = document.createElement('script');
      s.src = 'https://media.ethicalads.io/media/client/ethicalads.min.js';
      s.async = true;
      document.head.appendChild(s);
    }
  }

  function renderAll() {
    renderMultiTurnSummary();
    renderCompareCards();
    renderMatrix();
    renderRag();
    renderOptimizer();
    renderSelfHost();
  }

  function switchTab(tabId, updateHash = true) {
    if (!['calculator', 'rag', 'optimizer', 'selfhost'].includes(tabId)) return;
    state.activeTab = tabId;
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.setAttribute('aria-selected', btn.dataset.tab === tabId ? 'true' : 'false');
    });
    document.querySelectorAll('.tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.id === `panel-${tabId}`);
    });
    if (updateHash) history.replaceState(null, '', `${window.location.search}#${tabId}`);
  }

  function pickDefaultModels() {
    const params = new URLSearchParams(window.location.search);
    const models = state.modelsData.chat_models;
    const findSlug = (preferred) => {
      for (const candidate of preferred) {
        const exact = models.find((m) => m.slug === candidate);
        if (exact) return exact.slug;
      }
      for (const candidate of preferred) {
        const partial = models.find((m) => m.slug.includes(candidate));
        if (partial) return partial.slug;
      }
      return models[0].slug;
    };

    const m1 = params.get('m1');
    const m2 = params.get('m2');
    state.modelA = models.some((m) => m.slug === m1)
      ? m1
      : findSlug(['gpt-5', 'gpt-4o', 'claude-sonnet-5', 'claude-sonnet-4-6']);
    state.modelB = models.some((m) => m.slug === m2)
      ? m2
      : findSlug(['gemini-3-8-flash', 'gemini-2-5-flash', 'deepseek-v4-flash', 'gpt-5-mini']);
    if (state.modelA === state.modelB && models.length > 1) {
      state.modelB = models.find((m) => m.slug !== state.modelA).slug;
    }

    const r = Number(params.get('req'));
    const inp = Number(params.get('in'));
    const out = Number(params.get('out'));
    const cache = Number(params.get('cache'));
    if (r > 0) state.workload.requests = r;
    if (inp > 0) state.workload.inTokens = inp;
    if (out > 0) state.workload.outTokens = out;
    if (Number.isFinite(cache) && cache >= 0 && cache <= 95 && params.has('cache')) state.workload.cacheRate = cache;
    if (params.get('batch') === '1') state.workload.batch = true;
    if (params.get('mt') === '1') state.workload.multiTurn = true;
    const turns = Number(params.get('turns'));
    if (turns >= 2 && turns <= 50) state.workload.turns = Math.round(turns);

    const embedModels = state.modelsData.embedding_models;
    state.rag.embedModel = (embedModels.find((e) => e.slug === 'text-embedding-3-small') || embedModels[0]).slug;

    const gpu = state.modelsData.gpu_profiles.find((g) => g.id === state.selfhost.gpuId) || state.modelsData.gpu_profiles[0];
    state.selfhost.gpuId = gpu.id;
    state.selfhost.hourlyRate = gpu.hourly_usd;

    const plans = state.modelsData.subscription_plans || [];
    if (plans.length > 0) {
      state.sub.planId = plans[0].id;
      state.sub.monthlyUsd = plans[0].monthly_usd;
    }
  }

  function syncWorkloadInputs() {
    $('input-requests').value = state.workload.requests;
    $('input-in-tokens').value = state.workload.inTokens;
    $('input-out-tokens').value = state.workload.outTokens;
    $('input-cache-rate').value = state.workload.cacheRate;
    $('cache-rate-label').textContent = `${state.workload.cacheRate}%`;
    $('input-batch-toggle').checked = state.workload.batch;
    $('input-multiturn-toggle').checked = state.workload.multiTurn;
    $('input-turns').value = state.workload.turns;
    $('input-turn-growth').value = state.workload.turnGrowth;
    $('sub-monthly-usd').value = state.sub.monthlyUsd;
  }

  function syncModelASelects() {
    $('select-model-a').value = state.modelA;
    $('sh-model').value = state.modelA;
    $('sub-model').value = state.modelA;
  }

  function bindEvents() {
    document.querySelectorAll('.tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.querySelectorAll('.currency-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.currency = btn.dataset.currency;
        document.querySelectorAll('.currency-btn').forEach((b) =>
          b.setAttribute('aria-pressed', b === btn ? 'true' : 'false')
        );
        populateSelects();
        renderAll();
      });
    });

    document.querySelectorAll('#workload-presets .preset-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = WORKLOAD_PRESETS[btn.dataset.preset];
        if (!p) return;
        state.workload = { ...state.workload, ...p };
        document.querySelectorAll('#workload-presets .preset-btn').forEach((b) => b.classList.toggle('active', b === btn));
        syncWorkloadInputs();
        renderAll();
      });
    });

    const clearPresetActive = () => {
      document.querySelectorAll('#workload-presets .preset-btn').forEach((b) => b.classList.remove('active'));
    };

    $('input-requests').addEventListener('input', (e) => {
      state.workload.requests = Math.max(0, Number(e.target.value) || 0);
      clearPresetActive();
      renderAll();
    });
    $('input-in-tokens').addEventListener('input', (e) => {
      state.workload.inTokens = Math.max(0, Number(e.target.value) || 0);
      clearPresetActive();
      renderAll();
    });
    $('input-out-tokens').addEventListener('input', (e) => {
      state.workload.outTokens = Math.max(0, Number(e.target.value) || 0);
      clearPresetActive();
      renderAll();
    });
    $('input-cache-rate').addEventListener('input', (e) => {
      state.workload.cacheRate = Number(e.target.value) || 0;
      $('cache-rate-label').textContent = `${state.workload.cacheRate}%`;
      clearPresetActive();
      renderAll();
    });
    $('input-batch-toggle').addEventListener('change', (e) => {
      state.workload.batch = e.target.checked;
      clearPresetActive();
      renderAll();
    });
    $('input-multiturn-toggle').addEventListener('change', (e) => {
      state.workload.multiTurn = e.target.checked;
      clearPresetActive();
      renderAll();
    });
    $('input-turns').addEventListener('input', (e) => {
      state.workload.turns = Math.max(2, Math.min(50, Number(e.target.value) || 8));
      renderAll();
    });
    $('input-turn-growth').addEventListener('input', (e) => {
      state.workload.turnGrowth = Math.max(0, Number(e.target.value) || 0);
      renderAll();
    });
    $('input-route-pct').addEventListener('input', (e) => {
      state.routePct = Math.max(0, Math.min(95, Number(e.target.value) || 0));
      renderCompareCards();
    });

    for (const id of ['select-model-a', 'sh-model', 'sub-model']) {
      $(id).addEventListener('change', (e) => {
        state.modelA = e.target.value;
        syncModelASelects();
        renderAll();
      });
    }
    $('select-model-b').addEventListener('change', (e) => {
      state.modelB = e.target.value;
      renderAll();
    });
    $('btn-swap-models').addEventListener('click', () => {
      const tmp = state.modelA;
      state.modelA = state.modelB;
      state.modelB = tmp;
      syncModelASelects();
      $('select-model-b').value = state.modelB;
      renderAll();
    });

    $('btn-share-link').addEventListener('click', async () => {
      const params = new URLSearchParams({
        m1: state.modelA,
        m2: state.modelB,
        req: String(state.workload.requests),
        in: String(state.workload.inTokens),
        out: String(state.workload.outTokens),
        cache: String(state.workload.cacheRate),
        batch: state.workload.batch ? '1' : '0',
      });
      if (state.workload.multiTurn) {
        params.set('mt', '1');
        params.set('turns', String(state.workload.turns));
      }
      const url = `${window.location.origin}${window.location.pathname}?${params.toString()}#${state.activeTab}`;
      try {
        await navigator.clipboard.writeText(url);
        showToast('Shareable comparison link copied');
      } catch {
        prompt('Copy comparison URL:', url);
      }
    });

    $('btn-export-md').addEventListener('click', () => {
      const mA = getModel(state.modelA);
      const mB = getModel(state.modelB);
      const cA = calcMonthlyCost(mA);
      const cB = calcMonthlyCost(mB);
      const modeLbl = state.workload.multiTurn ? `${state.workload.turns}-turn sessions/day` : 'req/day';
      const md = [
        `### TokenLedger Comparison (${state.workload.requests.toLocaleString()} ${modeLbl} · ${state.workload.inTokens} in / ${state.workload.outTokens} out · ${state.workload.cacheRate}% cache)`,
        '',
        `| Model | Input / 1M | Output / 1M | Monthly (${state.currency}) | Annual (${state.currency}) |`,
        `| --- | ---: | ---: | ---: | ---: |`,
        `| ${mA.display_name} | ${formatUnitPrice(mA.input_per_m)} | ${formatUnitPrice(mA.output_per_m)} | ${formatMoney(cA.total)} | ${formatMoney(cA.annual)} |`,
        `| ${mB.display_name} | ${formatUnitPrice(mB.input_per_m)} | ${formatUnitPrice(mB.output_per_m)} | ${formatMoney(cB.total)} | ${formatMoney(cB.annual)} |`,
      ].join('\n');
      navigator.clipboard?.writeText(md).then(
        () => showToast('Markdown table copied to clipboard'),
        () => downloadBlob(md, 'tokenledger-comparison.md', 'text/markdown')
      );
    });

    $('btn-export-csv').addEventListener('click', () => {
      const rows = getFilteredSortedModels();
      const header = ['model_id', 'display_name', 'provider', 'tier', 'input_per_m_usd', 'output_per_m_usd', 'cache_read_per_m_usd', 'cache_write_per_m_usd', 'long_ctx_threshold', 'context_window', 'monthly_est_usd'];
      const lines = [header.join(',')];
      for (const r of rows) {
        lines.push([r.id, `"${r.display_name.replace(/"/g, '""')}"`, r.provider_label, r.tier, r.input_per_m, r.output_per_m, r.cache_read_per_m ?? '', r.cache_write_per_m ?? '', r.long_ctx_threshold ?? '', r.context_window, r.monthly.toFixed(2)].join(','));
      }
      downloadBlob(lines.join('\n') + '\n', 'tokenledger-pricing.csv', 'text/csv');
      showToast('CSV exported');
    });

    $('search-models').addEventListener('input', (e) => { state.search = e.target.value; renderMatrix(); });
    $('filter-tier').addEventListener('change', (e) => { state.tierFilter = e.target.value; renderMatrix(); });
    $('provider-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-provider]');
      if (!btn) return;
      state.providerFilter = btn.dataset.provider;
      renderProviderPills();
      renderMatrix();
    });
    document.querySelectorAll('#models-table .sort-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.sort;
        if (state.sortBy === key) state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        else { state.sortBy = key; state.sortDir = key === 'context_window' ? 'desc' : 'asc'; }
        renderMatrix();
      });
    });
    $('models-tbody').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-pick]');
      if (!btn) return;
      if (btn.dataset.pick === 'a') { state.modelA = btn.dataset.slug; syncModelASelects(); }
      else { state.modelB = btn.dataset.slug; $('select-model-b').value = state.modelB; }
      renderAll();
    });

    // RAG
    $('rag-text').value = state.rag.text;
    $('rag-text').addEventListener('input', (e) => { state.rag.text = e.target.value; renderRag(); });
    $('btn-rag-sample').addEventListener('click', () => { state.rag.text = SAMPLE_RAG_DOC; $('rag-text').value = SAMPLE_RAG_DOC; renderRag(); });
    $('btn-rag-clear').addEventListener('click', () => { state.rag.text = ''; $('rag-text').value = ''; renderRag(); });
    $('rag-strategy').addEventListener('change', (e) => { state.rag.strategy = e.target.value; renderRag(); });
    $('rag-chunk-size').addEventListener('input', (e) => { state.rag.chunkSize = Number(e.target.value) || 110; renderRag(); });
    $('rag-overlap').addEventListener('input', (e) => { state.rag.overlap = Number(e.target.value) || 0; renderRag(); });
    $('rag-embed-model').addEventListener('change', (e) => { state.rag.embedModel = e.target.value; renderRag(); });
    $('rag-corpus-docs').addEventListener('input', (e) => { state.rag.corpusDocs = Math.max(0, Number(e.target.value) || 0); renderRag(); });
    $('rag-topk').addEventListener('input', (e) => { state.rag.topK = Math.max(1, Number(e.target.value) || 1); renderRag(); });
    $('rag-queries').addEventListener('input', (e) => { state.rag.queries = Math.max(0, Number(e.target.value) || 0); renderRag(); });
    $('rag-quant').addEventListener('change', (e) => { state.rag.quant = e.target.value; renderRag(); });

    // Optimizer
    $('opt-input').value = state.opt.input;
    $('opt-input').addEventListener('input', (e) => { state.opt.input = e.target.value; renderOptimizer(); });
    $('btn-opt-json').addEventListener('click', () => { state.opt.input = SAMPLE_JSON_PAYLOAD; $('opt-input').value = SAMPLE_JSON_PAYLOAD; renderOptimizer(); });
    $('btn-opt-prompt').addEventListener('click', () => { state.opt.input = SAMPLE_VERBOSE_PROMPT; $('opt-input').value = SAMPLE_VERBOSE_PROMPT; renderOptimizer(); });
    $('btn-opt-clear').addEventListener('click', () => { state.opt.input = ''; $('opt-input').value = ''; renderOptimizer(); });
    ['opt-minify-json', 'opt-json-tsv', 'opt-trim-ws', 'opt-dedup-lines'].forEach((id) => {
      $(id).addEventListener('change', () => {
        state.opt.minifyJson = $('opt-minify-json').checked;
        state.opt.jsonTsv = $('opt-json-tsv').checked;
        state.opt.trimWs = $('opt-trim-ws').checked;
        state.opt.dedupLines = $('opt-dedup-lines').checked;
        renderOptimizer();
      });
    });
    $('btn-opt-copy').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText($('opt-output').value); showToast('Optimized text copied'); }
      catch { $('opt-output').select(); }
    });
    $('btn-opt-to-calc').addEventListener('click', () => {
      const optTok = estimateTokens($('opt-output').value);
      if (optTok <= 0) { showToast('Paste a payload first to optimize'); return; }
      state.workload.inTokens = optTok;
      clearPresetActive();
      syncWorkloadInputs();
      renderAll();
      switchTab('calculator');
      showToast(`Applied ${formatInt(optTok)} optimized input tokens to calculator`);
    });

    // Self-host & subscription
    $('sh-gpu').addEventListener('change', (e) => {
      state.selfhost.gpuId = e.target.value;
      const g = state.modelsData.gpu_profiles.find((x) => x.id === state.selfhost.gpuId);
      if (g) { state.selfhost.hourlyRate = g.hourly_usd; $('sh-hourly-rate').value = g.hourly_usd; }
      renderSelfHost();
    });
    $('sh-gpu-count').addEventListener('input', (e) => { state.selfhost.gpuCount = Math.max(1, Number(e.target.value) || 1); renderSelfHost(); });
    $('sh-hours').addEventListener('input', (e) => { state.selfhost.hoursPerDay = Math.max(1, Math.min(24, Number(e.target.value) || 24)); renderSelfHost(); });
    $('sh-hourly-rate').addEventListener('input', (e) => { state.selfhost.hourlyRate = Math.max(0.01, Number(e.target.value) || 0.01); renderSelfHost(); });

    $('sub-plan').addEventListener('change', (e) => {
      state.sub.planId = e.target.value;
      const p = (state.modelsData.subscription_plans || []).find((x) => x.id === state.sub.planId);
      if (p) { state.sub.monthlyUsd = p.monthly_usd; $('sub-monthly-usd').value = p.monthly_usd; }
      renderSelfHost();
    });
    $('sub-monthly-usd').addEventListener('input', (e) => {
      state.sub.monthlyUsd = Math.max(1, Number(e.target.value) || 1);
      renderSelfHost();
    });

    const modal = $('kit-modal');
    $('btn-open-kit-modal').addEventListener('click', () => modal.showModal());
    $('btn-close-kit-modal').addEventListener('click', () => modal.close());
    $('btn-close-kit-modal-2').addEventListener('click', () => modal.close());
    modal.addEventListener('click', (e) => { if (e.target === modal) modal.close(); });

    const upiModal = $('upi-modal');
    const openUpi = () => {
      if (state.monetization?.upi?.enabled) upiModal.showModal();
    };
    $('btn-open-upi-modal').addEventListener('click', openUpi);
    $('btn-footer-upi').addEventListener('click', openUpi);
    $('btn-close-upi-modal').addEventListener('click', () => upiModal.close());
    $('btn-close-upi-modal-2').addEventListener('click', () => upiModal.close());
    upiModal.addEventListener('click', (e) => { if (e.target === upiModal) upiModal.close(); });

    $('upi-amount-presets').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-upi-amount]');
      if (!btn) return;
      applySupportUpiPreset(btn.dataset.upiAmount);
    });

    const copyVpa = async () => {
      const vpa = state.monetization?.upi?.vpa || 'akshitgupta8377@okaxis';
      try {
        await navigator.clipboard.writeText(vpa);
        showToast(`Copied UPI ID: ${vpa}`);
      } catch {
        prompt('Copy UPI ID:', vpa);
      }
    };
    $('btn-copy-vpa').addEventListener('click', copyVpa);
    $('btn-copy-kit-vpa').addEventListener('click', copyVpa);
  }

  function downloadBlob(content, filename, mime) {
    const blob = new Blob([content], { type: mime });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }

  async function init() {
    try {
      const [modelsRes, monRes] = await Promise.all([
        fetch('./data/models.json'),
        fetch('./data/monetization.json'),
      ]);
      if (!modelsRes.ok) throw new Error(`HTTP ${modelsRes.status} loading models.json`);
      state.modelsData = await modelsRes.json();
      if (monRes.ok) state.monetization = await monRes.json();
      if (state.modelsData.fx_rates) state.fxRates = { ...state.fxRates, ...state.modelsData.fx_rates };

      pickDefaultModels();
      syncWorkloadInputs();
      renderHeaderSync();
      populateSelects();
      renderProviderPills();
      renderMonetization();
      bindEvents();
      renderAll();

      const applyHash = () => {
        const hash = window.location.hash.replace('#', '');
        if (['calculator', 'rag', 'optimizer', 'selfhost'].includes(hash)) {
          switchTab(hash, false);
        } else if (hash === 'support-upi' && state.monetization?.upi?.enabled) {
          if (!$('upi-modal').open) $('upi-modal').showModal();
        } else if (hash === 'buy-kit') {
          if (!$('kit-modal').open) $('kit-modal').showModal();
        }
      };
      applyHash();
      window.addEventListener('hashchange', applyHash);
    } catch (err) {
      $('sync-status').textContent = 'Failed to load pricing data';
      $('matrix-count').textContent = `Error: ${err.message}`;
      console.error('[TokenLedger]', err);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
