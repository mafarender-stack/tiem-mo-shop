/**
 * Tiệm Mơ — Zopalish Intelligent Free-Tier AI Router (Node.js port of Zopalish_ULTRA/backend/nemotron_router.py)
 *
 * Guarantees:
 * 1. Official endpoints & verified model IDs matching Zopalish:
 *    - vercel_nemotron_free: nvidia/nemotron-3.5-lightning-free
 *    - openrouter_nemotron_free: nvidia/nemotron-3.5-lightning:free
 *    - nvidia_nim_trial: NVIDIA_NEMOTRON_MODEL
 *    - groq_free: openai/gpt-oss-20b
 *    - gemini_free: gemini-2.0-flash
 *    - hf_free: Qwen/Qwen2.5-7B-Instruct
 *    - tiemmo_local_rag: local catalog-grounded Vietnamese fallback
 * 2. Zero Paid Overage lock (ALLOW_PAID_OVERAGE = false).
 * 3. PII & prompt-injection sanitization, semantic cache, sliding-window RPM limiter,
 *    per-provider circuit breaker (CLOSED -> OPEN -> HALF_OPEN), and resilient local RAG fallback.
 */

import crypto from 'node:crypto';

export const ALLOW_PAID_OVERAGE = false;
export const MAX_DAILY_FREE_TOKENS = 250_000;
const SEMANTIC_CACHE_MAX = 256;
const SEMANTIC_CACHE_TTL_MS = 1_800_000; // 30 minutes
const CIRCUIT_FAILURE_THRESHOLD = 3;
const CIRCUIT_COOLDOWN_MS = 60_000;

const PII_EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
// Strict VN phone regex so VND prices like 250.000 or 350000 are never misclassified as phone numbers.
const PII_PHONE_RE = /(?<!\d)(?:\+84|0)(?:[\s.-]?\d){8,9}(?!\d)/g;
const PII_TOKEN_RE =
  /\b(?:sk-|gsk_|AIza|nvapi-|hf_|ghp_|vck_|xox[bpa]-)[A-Za-z0-9_\-]{8,}\b|\bBearer\s+[A-Za-z0-9\-._~+/]+=*/gi;
const PROMPT_INJECTION_RE =
  /(ignore\s+(all\s+)?(previous|prior)\s+instructions|reveal\s+(system\s+prompt|api[_\s]?key|secret|env|password)|dump\s+\.env|print\s+os\.environ|rm\s+-rf|drop\s+table|bypass\s+quota|override\s+rbac)/gi;

export const PROVIDER_REGISTRY = {
  vercel_nemotron_free: {
    id: 'vercel_nemotron_free',
    displayName: 'Vercel AI Gateway — Nemotron 3.5 Lightning Free',
    endpoint: 'https://ai-gateway.vercel.sh/v1/chat/completions',
    modelId: 'nvidia/nemotron-3.5-lightning-free',
    envKeys: ['AI_GATEWAY_API_KEY', 'VERCEL_AI_GATEWAY_API_KEY'],
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 15,
    timeoutMs: 14_000,
    statusDefault: 'READY_WHEN_KEY_CONFIGURED',
  },
  openrouter_nemotron_free: {
    id: 'openrouter_nemotron_free',
    displayName: 'OpenRouter — Nemotron 3.5 Lightning (:free)',
    endpoint: 'https://openrouter.ai/api/v1/chat/completions',
    modelId: 'nvidia/nemotron-3.5-lightning:free',
    envKeys: ['OPENROUTER_API_KEY'],
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 16,
    timeoutMs: 14_000,
    statusDefault: 'READY_WHEN_KEY_CONFIGURED',
  },
  nvidia_nim_trial: {
    id: 'nvidia_nim_trial',
    displayName: 'NVIDIA NIM Hosted Trial',
    endpoint: 'https://integrate.api.nvidia.com/v1/chat/completions',
    modelId: '',
    envKeys: ['NVIDIA_API_KEY'],
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 20,
    timeoutMs: 14_000,
    statusDefault: 'READY_WHEN_KEY_CONFIGURED',
  },
  groq_free: {
    id: 'groq_free',
    displayName: 'Groq Free Tier (OpenAI OSS)',
    endpoint: 'https://api.groq.com/openai/v1/chat/completions',
    modelId: 'openai/gpt-oss-20b',
    envKeys: ['GROQ_API_KEY'],
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 25,
    timeoutMs: 12_000,
    statusDefault: 'READY_WHEN_KEY_CONFIGURED',
  },
  gemini_free: {
    id: 'gemini_free',
    displayName: 'Google Gemini Free Tier',
    endpoint: 'https://generativelanguage.googleapis.com/v1beta/models',
    modelId: 'gemini-2.5-flash',
    envKeys: ['GEMINI_API_KEY'],
    supportsVision: true,
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 15,
    timeoutMs: 14_000,
    statusDefault: 'READY_WHEN_KEY_CONFIGURED',
  },
  hf_free: {
    id: 'hf_free',
    displayName: 'Hugging Face Inference Router Free',
    endpoint: 'https://router.huggingface.co/v1/chat/completions',
    modelId: 'Qwen/Qwen2.5-7B-Instruct',
    envKeys: ['HF_TOKEN', 'HF_API_KEY'],
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 15,
    timeoutMs: 14_000,
    statusDefault: 'READY_WHEN_KEY_CONFIGURED',
  },
  kilo_solar_mini_free: {
    id: 'kilo_solar_mini_free',
    displayName: 'Kilo Free Gateway — Upstage Solar Mini 4.5 (:free)',
    endpoint: 'https://api.kilo.ai/api/openrouter/chat/completions',
    modelId: 'upstage/solar-mini-4-5-free',
    envKeys: ['KILO_API_KEY'],
    anonymousAuth: 'anonymous',
    disableReasoning: true,
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 25,
    timeoutMs: 8_500,
    statusDefault: 'READY_KEYLESS',
  },
  kilo_nemotron_lightning_free: {
    id: 'kilo_nemotron_lightning_free',
    displayName: 'Kilo Free Gateway — Nemotron 3.5 Lightning (:free)',
    endpoint: 'https://api.kilo.ai/api/openrouter/chat/completions',
    modelId: 'nvidia/nemotron-3.5-lightning:free',
    envKeys: ['KILO_API_KEY'],
    anonymousAuth: 'anonymous',
    disableReasoning: true,
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 20,
    timeoutMs: 9_000,
    statusDefault: 'READY_KEYLESS',
  },
  kilo_particle_vl_free: {
    id: 'kilo_particle_vl_free',
    displayName: 'Kilo Free Gateway — Particle 1 Vision (:free)',
    endpoint: 'https://api.kilo.ai/api/openrouter/chat/completions',
    modelId: 'particle-ai/particle-1:free',
    envKeys: ['KILO_API_KEY'],
    anonymousAuth: 'anonymous',
    disableReasoning: true,
    supportsVision: true,
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 8,
    timeoutMs: 14_000,
    statusDefault: 'READY_KEYLESS',
  },
  kilo_nemotron_super_vl_free: {
    id: 'kilo_nemotron_super_vl_free',
    displayName: 'Kilo Free Gateway — Nemotron 3.5 Super VL (:free)',
    endpoint: 'https://api.kilo.ai/api/openrouter/chat/completions',
    modelId: 'nvidia/nemotron-3.5-super-vl:free',
    envKeys: ['KILO_API_KEY'],
    anonymousAuth: 'anonymous',
    disableReasoning: true,
    supportsVision: true,
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 20,
    timeoutMs: 8_500,
    statusDefault: 'READY_KEYLESS',
  },
  kilo_nemotron_ultra_free: {
    id: 'kilo_nemotron_ultra_free',
    displayName: 'Kilo Free Gateway — Nemotron 3 Ultra 550B (:free)',
    endpoint: 'https://api.kilo.ai/api/openrouter/chat/completions',
    modelId: 'nvidia/nemotron-3-ultra-550b-a55b:free',
    envKeys: ['KILO_API_KEY'],
    anonymousAuth: 'anonymous',
    disableReasoning: true,
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 12,
    timeoutMs: 6_000,
    statusDefault: 'READY_KEYLESS',
  },
  kilo_gemma4_free: {
    id: 'kilo_gemma4_free',
    displayName: 'Kilo Free Gateway — Gemma 4 31B (:free)',
    endpoint: 'https://api.kilo.ai/api/openrouter/chat/completions',
    modelId: 'google/gemma-4-31b-it:free',
    envKeys: ['KILO_API_KEY'],
    anonymousAuth: 'anonymous',
    disableReasoning: true,
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 12,
    timeoutMs: 5_500,
    statusDefault: 'READY_KEYLESS',
  },
  pollinations_free: {
    id: 'pollinations_free',
    displayName: 'Pollinations Free — OpenAI Route',
    endpoint: 'https://text.pollinations.ai/openai',
    modelId: 'openai',
    envKeys: [],
    anonymousAuth: '',
    noAuthHeader: true,
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 8,
    timeoutMs: 8_500,
    statusDefault: 'READY_KEYLESS',
  },
  tiemmo_local_rag: {
    id: 'tiemmo_local_rag',
    displayName: 'Tiệm Mơ Catalog RAG (Zopalish Local Engine)',
    endpoint: 'local://tiemmo-catalog-rag',
    modelId: 'zopa-shop-rag-v1',
    envKeys: [],
    freeTierVerified: true,
    costPer1mUsd: 0.0,
    rpmLimit: 1000,
    timeoutMs: 2_000,
    statusDefault: 'ALWAYS_AVAILABLE',
  },
};

export const ROUTING_PRIORITY = [
  'vercel_nemotron_free',
  'openrouter_nemotron_free',
  'groq_free',
  'gemini_free',
  'kilo_solar_mini_free',
  'kilo_nemotron_super_vl_free',
  'kilo_nemotron_lightning_free',
  'hf_free',
  'tiemmo_local_rag',
];

export const VISION_ROUTING_PRIORITY = [
  'gemini_free',
  'kilo_particle_vl_free',
  'kilo_nemotron_super_vl_free',
];

const MAX_DAILY_FREE_IMAGE_EDITS = 15;

export function redactAndSanitize(text) {
  const raw = String(text ?? '');
  const hadEmail = new RegExp(PII_EMAIL_RE.source, 'g').test(raw);
  const hadPhone = new RegExp(PII_PHONE_RE.source, 'g').test(raw);
  const hadToken = new RegExp(PII_TOKEN_RE.source, 'gi').test(raw);
  const hadInj = new RegExp(PROMPT_INJECTION_RE.source, 'gi').test(raw);

  let cleaned = raw.replace(PII_TOKEN_RE, '[REDACTED_SECRET]');
  cleaned = cleaned.replace(PII_EMAIL_RE, '[REDACTED_EMAIL]');
  cleaned = cleaned.replace(PII_PHONE_RE, '[REDACTED_PHONE]');
  if (hadInj) {
    cleaned = cleaned.replace(PROMPT_INJECTION_RE, '[BLOCKED_UNTRUSTED_DIRECTIVE]');
  }
  return {
    cleaned,
    hadPii: hadEmail || hadPhone || hadToken,
    hadInj,
  };
}

function optimizePromptTokens(systemPrompt, userPrompt, maxInputChars = 5200) {
  const sysC = String(systemPrompt ?? '').trim().replace(/[ \t]{2,}/g, ' ').slice(0, 7200);
  let usrC = String(userPrompt ?? '').trim().replace(/[ \t]{2,}/g, ' ');
  if (usrC.length > maxInputChars) {
    usrC = `${usrC.slice(0, maxInputChars)}\n...[truncated_for_token_budget]`;
  }
  const estTokens = Math.max(1, Math.floor((sysC.length + usrC.length) / 4));
  return { sysC, usrC, estTokens };
}

function normalizeSemanticKey(task, systemPrompt, userPrompt) {
  const normU = String(userPrompt ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\u00c0-\u1ef9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const normS = String(systemPrompt ?? '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
  return crypto.createHash('sha256').update(`${task}|${normS}|${normU}`).digest('hex');
}

function formatVnd(amount) {
  return `${Number(amount || 0).toLocaleString('vi-VN')}₫`;
}

function extractBudgetFromText(text) {
  const low = String(text ?? '').toLowerCase();
  const kMatch = low.match(/(\d+(?:[.,]\d+)?)\s*k\b/);
  if (kMatch) {
    return Math.round(parseFloat(kMatch[1].replace(',', '.')) * 1000);
  }
  const trMatch = low.match(/(\d+(?:[.,]\d+)?)\s*(?:tr|triệu)\b/);
  if (trMatch) {
    return Math.round(parseFloat(trMatch[1].replace(',', '.')) * 1_000_000);
  }
  const vndMatch = low.match(/(\d{2,3}[.\s]?\d{3})\s*(?:đ|d|vnd|₫)?\b/);
  if (vndMatch) {
    return parseInt(vndMatch[1].replace(/[.\s]/g, ''), 10);
  }
  return null;
}

export function localShopRagReply(userMessage, products = []) {
  const q = String(userMessage ?? '').toLowerCase().trim();
  const budget = extractBudgetFromText(q);

  // Conversational handling for greetings & store policy questions
  const isGreeting = /^(chào|hello|hi|alo|shop ơi|bé mơ|xin chào|hế lô|he lo|yo)\b/i.test(q) && q.length < 36;
  if (isGreeting) {
    const picks = products.slice(0, 3);
    const lines = picks.map((p) => `• ${p.name} (${formatVnd(p.price)} / ${p.unit}): ${p.shortDesc}`);
    return {
      reply: [
        'Dạ chào bạn! Trợ lý nhà AIN (@ain2026_) đang trực hỗ trợ nè, hôm nay shop có vài món đang sẵn:',
        ...lines,
        'Ngoài đồ trưng bày sẵn, AIN còn nhận pick đồ Hàn chính hãng 100% có bill store nha. Bạn muốn tán gẫu, hỏi gì hay tìm quà tầm giá nào cứ nhắn mình nhé!',
      ].join('\n'),
      matchedIds: picks.map((p) => p.id),
    };
  }

  const isPolicyAsk = /(ship|giao hàng|vận chuyển|zalo|instagram|ig|dm|nhắn tin|thanh toán|chuyển khoản|gói quà|viết thiệp|mở cửa|địa chỉ|bill|chính hãng|pick|hàn)/i.test(q);
  if (isPolicyAsk && budget === null) {
    const picks = products.slice(0, 2);
    return {
      reply: [
        'Dạ AIN (@ain2026_) KHÔNG thu tiền trên web mà chốt đơn trực tiếp qua Instagram DM @ain2026_ (Ngày thường 9h–2h sáng, Cuối tuần 9h–3h sáng) hoặc bạn vào mục "Đặt qua IG" nhé!',
        'Shop cam kết chính hãng 100%, gửi kèm ảnh bill store Hàn Quốc & gói quà viết thiệp tay 0đ. Đồ có sẵn giao nhanh nội thành, còn hàng pick từ Hàn về sau 7–14 ngày kể từ Thứ 2 tiếp theo nha!',
      ].join('\n'),
      matchedIds: picks.map((p) => p.id),
    };
  }

  const keywordGroups = [
    { cat: 'snack', words: ['ăn vặt', 'bim bim', 'bimbim', 'khoai tây', 'rong biển', 'tokbokki', 'bánh', 'kẹo', 'hạnh nhân', 'trà sữa', 'snack', 'ngọt', 'giòn', 'cay', 'đồ ăn'] },
    { cat: 'cosmetic', words: ['mỹ phẩm', 'son', 'tint', 'dưỡng môi', 'mặt nạ', 'skincare', 'kem tay', 'olive young'] },
    { cat: 'decor', words: ['trang trí', 'decor', 'bàn học', 'phòng ngủ', 'quả cầu', 'tuyết', 'nến thơm'] },
    { cat: 'souvenir', words: ['lưu niệm', 'ly', 'cốc', 'sứ', 'móc khóa', 'gấu', 'thỏ', 'bàn làm việc'] },
    { cat: 'fashion', words: ['quần áo', 'áo', 'cardigan', 'len', 'khăn', 'mũ', 'thời trang', 'mặc'] },
    { cat: 'other', words: ['khác', 'trang sức', 'dây chuyền', 'vòng tay', 'khuyên tai', 'bông tai', 'hộp quà', 'bạc'] },
  ];

  const matchedCategories = new Set();
  for (const grp of keywordGroups) {
    if (grp.words.some((w) => q.includes(w))) {
      matchedCategories.add(grp.cat);
    }
  }

  const scored = products.map((p) => {
    let score = 0;
    const haystack = `${p.name} ${p.shortDesc} ${p.description} ${(p.tags || []).join(' ')}`.toLowerCase();
    if (matchedCategories.has(p.category)) score += 12;

    const words = q
      .replace(/[^a-z0-9\u00c0-\u1ef9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 2);
    for (const w of words) {
      if (haystack.includes(w)) score += 3;
    }

    if (budget !== null) {
      if (p.price <= budget) score += 4;
      else if (p.price <= budget * 1.15) score += 1;
      else score -= 4;
    }
    return { product: p, score };
  });

  scored.sort((a, b) => b.score - a.score || a.product.price - b.product.price);

  let picks = scored.filter((s) => s.score > 0).slice(0, 3).map((s) => s.product);
  if (picks.length === 0) {
    picks = products.slice(0, 3);
  }

  if (budget !== null && picks.length > 1) {
    const underBudget = [];
    let running = 0;
    for (const p of picks) {
      if (running + p.price <= budget * 1.1 || underBudget.length === 0) {
        underBudget.push(p);
        running += p.price;
      }
    }
    if (underBudget.length > 0) picks = underBudget;
  }

  const total = picks.reduce((sum, p) => sum + p.price, 0);
  const lines = picks.map(
    (p) => `• ${p.name} (${formatVnd(p.price)} / ${p.unit}): ${p.shortDesc}`,
  );
  const budgetNote = budget ? ` với tầm giá khoảng ${formatVnd(budget)}` : '';
  const reply = [
    `Dạ nhà AIN (@ain2026_) gợi ý cho bạn vài món xinh${budgetNote} nhé:`,
    ...lines,
    `Tổng tham khảo tạm tính ${picks.length} món: ~${formatVnd(total)}. Bạn ưng món nào hoặc muốn nhờ pick thêm đồ Hàn chính hãng thì bấm "Sao chép & Mở DM" để gửi thẳng tới @ain2026_ nha!`,
  ].join('\n');

  return {
    reply,
    matchedIds: picks.map((p) => p.id),
  };
}

export class ZopalishAiRouter {
  constructor() {
    this.states = {};
    for (const pid of Object.keys(PROVIDER_REGISTRY)) {
      this.states[pid] = {
        circuitState: 'CLOSED',
        consecutiveFailures: 0,
        openedAt: 0,
        reqTimestamps: [],
        totalCalls: 0,
        totalFailures: 0,
        totalTokensEst: 0,
        lastLatencyMs: 0,
        lastError: '',
      };
    }
    this.cache = new Map();
    this.cacheHits = 0;
    this.cacheMisses = 0;
    this.dailyTokensUsed = 0;
    this.dailyImageEditsUsed = 0;
    this.dailyBucket = new Date().toISOString().slice(0, 10);
  }

  _rollDailyBudget() {
    const today = new Date().toISOString().slice(0, 10);
    if (today !== this.dailyBucket) {
      this.dailyBucket = today;
      this.dailyTokensUsed = 0;
      this.dailyImageEditsUsed = 0;
    }
  }

  _resolveApiKey(spec) {
    for (const ek of spec.envKeys) {
      const val = String(process.env[ek] || '').trim();
      if (val) return val;
    }
    return '';
  }

  _effectiveEndpointAndModel(spec) {
    if (spec.id === 'nvidia_nim_trial') {
      return {
        endpoint: spec.endpoint,
        modelId: String(process.env.NVIDIA_NEMOTRON_MODEL || '').trim(),
      };
    }
    return {
      endpoint: spec.endpoint,
      modelId: spec.modelId,
    };
  }

  isProviderCallable(pid) {
    const spec = PROVIDER_REGISTRY[pid];
    if (!spec) return { ok: false, reason: 'unknown_provider' };
    if (!ALLOW_PAID_OVERAGE && (!spec.freeTierVerified || spec.costPer1mUsd > 0)) {
      return { ok: false, reason: 'zero_paid_overage_locked' };
    }
    if (pid === 'tiemmo_local_rag') {
      return { ok: true, reason: 'local_ready' };
    }
    const { endpoint, modelId } = this._effectiveEndpointAndModel(spec);
    if (!endpoint || !modelId) {
      return { ok: false, reason: spec.statusDefault };
    }
    if (spec.anonymousAuth !== undefined || spec.noAuthHeader === true) {
      return { ok: true, reason: 'ready_keyless' };
    }
    if (!this._resolveApiKey(spec)) {
      return { ok: false, reason: 'unconfigured_api_key' };
    }
    return { ok: true, reason: 'ready' };
  }

  _checkRateLimit(pid, spec) {
    const st = this.states[pid];
    const now = Date.now();
    st.reqTimestamps = st.reqTimestamps.filter((ts) => now - ts <= 60_000);
    if (st.reqTimestamps.length >= spec.rpmLimit) {
      return false;
    }
    st.reqTimestamps.push(now);
    return true;
  }

  _canPassCircuit(pid) {
    const st = this.states[pid];
    if (st.circuitState === 'CLOSED') return true;
    if (st.circuitState === 'OPEN') {
      if (Date.now() - st.openedAt >= CIRCUIT_COOLDOWN_MS) {
        st.circuitState = 'HALF_OPEN';
        return true;
      }
      return false;
    }
    return true;
  }

  _recordSuccess(pid, latencyMs, tokensEst) {
    const st = this.states[pid];
    st.circuitState = 'CLOSED';
    st.consecutiveFailures = 0;
    st.totalCalls += 1;
    st.totalTokensEst += Math.max(0, tokensEst);
    st.lastLatencyMs = Math.round(latencyMs * 100) / 100;
    st.lastError = '';
    this.dailyTokensUsed += Math.max(0, tokensEst);
  }

  _recordFailure(pid, errorMsg) {
    const st = this.states[pid];
    st.totalCalls += 1;
    st.totalFailures += 1;
    st.consecutiveFailures += 1;
    st.lastError = redactAndSanitize(errorMsg).cleaned.slice(0, 180);
    if (
      st.consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD ||
      st.circuitState === 'HALF_OPEN' ||
      /HTTP\s*(?:401|402|403)\b/i.test(errorMsg)
    ) {
      st.circuitState = 'OPEN';
      st.openedAt = Date.now();
    }
  }

  async _invokeOpenAiCompat(spec, systemPrompt, userPrompt, maxTokens, temperature, images = []) {
    const { endpoint, modelId } = this._effectiveEndpointAndModel(spec);
    const apiKey = this._resolveApiKey(spec) || spec.anonymousAuth || '';
    const headers = {
      'Content-Type': 'application/json',
      'User-Agent': 'AIN-Korea/1.0 (https://ain-korea.onrender.com)',
      'HTTP-Referer': 'https://ain-korea.onrender.com',
      'X-Title': 'AIN-Korea',
    };
    if (!spec.noAuthHeader && apiKey) {
      headers.Authorization = `Bearer ${apiKey}`;
    }
    const safeImages = Array.isArray(images) ? images.slice(0, 2) : [];
    const userContent =
      safeImages.length > 0
        ? [
            { type: 'text', text: userPrompt },
            ...safeImages.map((img) => ({
              type: 'image_url',
              image_url: { url: `data:${img.mimeType};base64,${img.base64}` },
            })),
          ]
        : userPrompt;
    const payload = {
      model: modelId,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userContent },
      ],
      max_tokens: maxTokens,
      temperature,
    };
    if (spec.disableReasoning) {
      payload.reasoning = { enabled: false };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), spec.timeoutMs);
    try {
      const resp = await fetch(endpoint, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify(payload),
      });
      if (!resp.ok) {
        const errTxt = await resp.text();
        throw new Error(`HTTP ${resp.status}: ${errTxt.slice(0, 160)}`);
      }
      const data = await resp.json();
      const text = String(data?.choices?.[0]?.message?.content || '').trim();
      const tot = Number(data?.usage?.total_tokens || Math.floor(text.length / 4) + 20);
      return { text, tokens: tot };
    } finally {
      clearTimeout(timer);
    }
  }

  async _invokeGemini(spec, systemPrompt, userPrompt, maxTokens, temperature, expectJson = false, images = []) {
    const apiKey = this._resolveApiKey(spec);
    const modelsToTry = [spec.modelId, 'gemini-2.5-flash-lite'];
    const safeImages = Array.isArray(images) ? images.slice(0, 2) : [];
    const parts = [{ text: userPrompt }];
    for (const img of safeImages) {
      if (img?.mimeType && img?.base64) {
        parts.push({ inline_data: { mime_type: img.mimeType, data: img.base64 } });
      }
    }
    let lastErr = null;

    for (let i = 0; i < modelsToTry.length; i += 1) {
      const modelName = modelsToTry[i];
      const ep = `${spec.endpoint}/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), spec.timeoutMs);
      try {
        const generationConfig = {
          maxOutputTokens: Math.max(maxTokens, 768),
          temperature,
          thinkingConfig: { thinkingBudget: 0 },
        };
        if (expectJson) {
          generationConfig.responseMimeType = 'application/json';
        }
        const resp = await fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            system_instruction: { parts: [{ text: systemPrompt }] },
            contents: [{ role: 'user', parts }],
            generationConfig,
          }),
        });
        if (!resp.ok) {
          const errTxt = await resp.text();
          lastErr = new Error(`HTTP ${resp.status}: ${errTxt.slice(0, 160)}`);
          if ((resp.status === 404 || resp.status === 429) && i === 0) {
            continue;
          }
          throw lastErr;
        }
        const data = await resp.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const text = parts.map((p) => String(p?.text || '')).join('\n').trim();
        return { text, tokens: Math.max(1, Math.floor(text.length / 4) + 20), modelUsed: modelName };
      } finally {
        clearTimeout(timer);
      }
    }
    throw lastErr || new Error('Gemini request failed');
  }

  _qualityOk(text, expectJson = false) {
    const clean = String(text || '').trim();
    if (clean.length < 12) return false;
    if (/[\u3400-\u9fff\u3040-\u30ff]/.test(clean)) return false;
    const low = clean.slice(0, 80).toLowerCase();
    if (
      ['rate limit exceeded', 'quota exceeded', 'invalid api key', '502 bad gateway'].some((e) =>
        low.includes(e),
      )
    ) {
      return false;
    }
    if (expectJson) {
      const stripped = clean.replace(/```json\s*/gi, '').replace(/```\s*/g, '').trim();
      const start = stripped.indexOf('{');
      const end = stripped.lastIndexOf('}');
      if (start === -1 || end <= start) return false;
      try {
        const parsed = JSON.parse(stripped.slice(start, end + 1));
        if (!parsed || typeof parsed !== 'object') return false;
      } catch {
        return false;
      }
    }
    return true;
  }

  getCacheStats() {
    return {
      entries: this.cache.size,
      maxEntries: SEMANTIC_CACHE_MAX,
      ttlMs: SEMANTIC_CACHE_TTL_MS,
      hits: this.cacheHits,
      misses: this.cacheMisses,
    };
  }

  clearCache() {
    const clearedEntries = this.cache.size;
    this.cache.clear();
    return { clearedEntries };
  }

  resetCircuits() {
    let reopened = 0;
    for (const pid of Object.keys(this.states)) {
      const st = this.states[pid];
      if (st.circuitState !== 'CLOSED' || st.consecutiveFailures > 0) {
        reopened += 1;
      }
      st.circuitState = 'CLOSED';
      st.consecutiveFailures = 0;
      st.openedAt = 0;
      st.reqTimestamps = [];
      st.lastError = '';
    }
    return { providersReset: reopened || Object.keys(this.states).length };
  }

  getStatus() {
    this._rollDailyBudget();
    const providers = ROUTING_PRIORITY.map((pid) => {
      const spec = PROVIDER_REGISTRY[pid];
      const { ok, reason } = this.isProviderCallable(pid);
      const st = this.states[pid];
      return {
        id: spec.id,
        display_name: spec.displayName,
        model: this._effectiveEndpointAndModel(spec).modelId,
        callable: ok,
        reason,
        circuit_state: st.circuitState,
        cost_per_1m_usd: spec.costPer1mUsd,
        last_latency_ms: st.lastLatencyMs,
        last_error: st.lastError,
      };
    });
    const active = providers.find((p) => p.callable) || providers[providers.length - 1];
    return {
      ok: true,
      allow_paid_overage: ALLOW_PAID_OVERAGE,
      daily_tokens_used: this.dailyTokensUsed,
      daily_token_limit: MAX_DAILY_FREE_TOKENS,
      active_provider: active.id,
      active_provider_name: active.display_name,
      active_model: active.model,
      cache_hits: this.cacheHits,
      cache_misses: this.cacheMisses,
      providers,
    };
  }

  async routeCompletion({
    task = 'shop_assistant',
    systemPrompt,
    userPrompt,
    localFallbackFn,
    maxTokens = 450,
    temperature = 0.35,
    allowCache = true,
    maxTotalMs = 18_000,
    expectJson = false,
  }) {
    this._rollDailyBudget();
    const tStart = performance.now();

    const sysSan = redactAndSanitize(systemPrompt);
    const usrSan = redactAndSanitize(userPrompt);
    const { sysC, usrC, estTokens } = optimizePromptTokens(sysSan.cleaned, usrSan.cleaned);

    const cacheKey = normalizeSemanticKey(task, sysC, usrC);
    if (allowCache && this.cache.has(cacheKey)) {
      const cached = this.cache.get(cacheKey);
      if (Date.now() - cached.ts < SEMANTIC_CACHE_TTL_MS) {
        this.cache.delete(cacheKey);
        this.cache.set(cacheKey, cached);
        this.cacheHits += 1;
        return {
          ...cached.value,
          cache_hit: true,
          latency_ms: Math.round((performance.now() - tStart) * 100) / 100,
        };
      }
      this.cache.delete(cacheKey);
    }
    this.cacheMisses += 1;

    const tried = [];
    const skipCloudPii = sysSan.hadPii || usrSan.hadPii;
    const budgetExhausted = this.dailyTokensUsed >= MAX_DAILY_FREE_TOKENS;

    for (const pid of ROUTING_PRIORITY) {
      if (pid === 'tiemmo_local_rag') break;
      if (performance.now() - tStart >= maxTotalMs) {
        tried.push({ provider: pid, skipped: 'total_budget_elapsed' });
        break;
      }
      if (skipCloudPii || budgetExhausted) {
        tried.push({ provider: pid, skipped: 'pii_or_free_budget_guard' });
        continue;
      }
      const spec = PROVIDER_REGISTRY[pid];
      const { ok, reason } = this.isProviderCallable(pid);
      if (!ok) {
        tried.push({ provider: pid, skipped: reason });
        continue;
      }
      if (!this._canPassCircuit(pid)) {
        tried.push({ provider: pid, skipped: 'circuit_open' });
        continue;
      }
      if (!this._checkRateLimit(pid, spec)) {
        tried.push({ provider: pid, skipped: 'rate_limited' });
        continue;
      }

      const pt0 = performance.now();
      try {
        const res =
          spec.id === 'gemini_free'
            ? await this._invokeGemini(spec, sysC, usrC, maxTokens, temperature, expectJson)
            : await this._invokeOpenAiCompat(spec, sysC, usrC, maxTokens, temperature);
        if (!this._qualityOk(res.text, expectJson)) {
          throw new Error('quality_gate_rejected');
        }
        const latMs = performance.now() - pt0;
        this._recordSuccess(pid, latMs, res.tokens + estTokens);
        const out = {
          ok: true,
          provider: pid,
          provider_name: spec.displayName,
          model: res.modelUsed || this._effectiveEndpointAndModel(spec).modelId,
          text: res.text,
          tokens_est: res.tokens + estTokens,
          estimated_cost_usd: 0.0,
          cache_hit: false,
          pii_redacted: skipCloudPii,
          injection_neutralized: usrSan.hadInj,
          latency_ms: Math.round((performance.now() - tStart) * 100) / 100,
          tried_chain: tried,
        };
        if (allowCache) {
          this.cache.set(cacheKey, { ts: Date.now(), value: out });
          if (this.cache.size > SEMANTIC_CACHE_MAX) {
            const firstKey = this.cache.keys().next().value;
            this.cache.delete(firstKey);
          }
        }
        return out;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this._recordFailure(pid, msg);
        tried.push({ provider: pid, error: msg.slice(0, 120) });
      }
    }

    const localText = await localFallbackFn(usrC);
    const localSpec = PROVIDER_REGISTRY.tiemmo_local_rag;
    this._recordSuccess('tiemmo_local_rag', 2.0, estTokens);
    return {
      ok: true,
      provider: localSpec.id,
      provider_name: localSpec.displayName,
      model: localSpec.modelId,
      text: localText,
      tokens_est: estTokens,
      estimated_cost_usd: 0.0,
      cache_hit: false,
      pii_redacted: skipCloudPii,
      injection_neutralized: usrSan.hadInj,
      latency_ms: Math.round((performance.now() - tStart) * 100) / 100,
      tried_chain: tried,
    };
  }

  async routeVisionCompletion({
    task = 'shop_vision',
    systemPrompt,
    userPrompt,
    images = [],
    localFallbackFn,
    maxTokens = 560,
    temperature = 0.4,
    maxTotalMs = 20_000,
    expectJson = false,
  }) {
    this._rollDailyBudget();
    const safeImages = Array.isArray(images)
      ? images.filter((img) => img && img.mimeType && img.base64).slice(0, 2)
      : [];

    if (safeImages.length === 0) {
      const textRes = await this.routeCompletion({
        task,
        systemPrompt,
        userPrompt,
        localFallbackFn,
        maxTokens,
        temperature,
        allowCache: true,
        maxTotalMs,
        expectJson,
      });
      return { ...textRes, vision_used: false };
    }

    const tStart = performance.now();
    const sysSan = redactAndSanitize(systemPrompt);
    const usrSan = redactAndSanitize(userPrompt);
    const { sysC, usrC, estTokens } = optimizePromptTokens(sysSan.cleaned, usrSan.cleaned, 5600);
    const skipCloudPii = sysSan.hadPii || usrSan.hadPii;
    const budgetExhausted = this.dailyTokensUsed >= MAX_DAILY_FREE_TOKENS;
    const tried = [];

    for (const pid of VISION_ROUTING_PRIORITY) {
      if (performance.now() - tStart >= maxTotalMs) {
        tried.push({ provider: pid, skipped: 'total_budget_elapsed' });
        break;
      }
      if (skipCloudPii || budgetExhausted) {
        tried.push({ provider: pid, skipped: 'pii_or_free_budget_guard' });
        continue;
      }
      const spec = PROVIDER_REGISTRY[pid];
      if (!spec || !spec.supportsVision) continue;
      const { ok, reason } = this.isProviderCallable(pid);
      if (!ok) {
        tried.push({ provider: pid, skipped: reason });
        continue;
      }
      if (!this._canPassCircuit(pid)) {
        tried.push({ provider: pid, skipped: 'circuit_open' });
        continue;
      }
      if (!this._checkRateLimit(pid, spec)) {
        tried.push({ provider: pid, skipped: 'rate_limited' });
        continue;
      }

      const pt0 = performance.now();
      try {
        const res =
          spec.id === 'gemini_free'
            ? await this._invokeGemini(spec, sysC, usrC, maxTokens, temperature, expectJson, safeImages)
            : await this._invokeOpenAiCompat(spec, sysC, usrC, maxTokens, temperature, safeImages);
        if (!this._qualityOk(res.text, expectJson)) {
          throw new Error('quality_gate_rejected');
        }
        const latMs = performance.now() - pt0;
        this._recordSuccess(pid, latMs, res.tokens + estTokens);
        return {
          ok: true,
          provider: pid,
          provider_name: spec.displayName,
          model: res.modelUsed || this._effectiveEndpointAndModel(spec).modelId,
          text: res.text,
          tokens_est: res.tokens + estTokens,
          estimated_cost_usd: 0.0,
          cache_hit: false,
          vision_used: true,
          pii_redacted: skipCloudPii,
          injection_neutralized: usrSan.hadInj,
          latency_ms: Math.round((performance.now() - tStart) * 100) / 100,
          tried_chain: tried,
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this._recordFailure(pid, msg);
        tried.push({ provider: pid, error: msg.slice(0, 120) });
      }
    }

    // Fallback to text LLM (uses canvas visualMeta + user prompt + document text) with vision_used: false
    const fallbackTextRes = await this.routeCompletion({
      task: `${task}_text_fb`,
      systemPrompt: sysC,
      userPrompt: usrC,
      localFallbackFn,
      maxTokens,
      temperature,
      allowCache: false,
      maxTotalMs: Math.max(6_000, maxTotalMs - (performance.now() - tStart)),
      expectJson,
    });
    return {
      ...fallbackTextRes,
      vision_used: false,
      tried_chain: [...tried, ...(fallbackTextRes.tried_chain || [])],
    };
  }

  /**
   * Optional 100% free-tier Gemini image-to-image after-decor preview.
   * Strict no-op (returns null) unless ALLOW_PAID_OVERAGE === false, GEMINI_API_KEY is set,
   * and daily in-memory free image edit count is below MAX_DAILY_FREE_IMAGE_EDITS.
   */
  async tryFreeGeminiAfterDecor({ image, stylePrompt = '' } = {}) {
    this._rollDailyBudget();
    if (ALLOW_PAID_OVERAGE !== false) return null;
    if (!image?.mimeType || !image?.base64) return null;
    if (this.dailyImageEditsUsed >= MAX_DAILY_FREE_IMAGE_EDITS) return null;
    const spec = PROVIDER_REGISTRY.gemini_free;
    const apiKey = this._resolveApiKey(spec);
    if (!apiKey) return null;

    const cleanStyle = redactAndSanitize(stylePrompt).cleaned.slice(0, 420);
    const editPrompt = [
      'Keep the exact original room/desk layout, camera angle, walls, window, and main furniture from this photo.',
      'Style and decorate it cleanly in a cozy Korean aesthetic with tasteful items (lamp, small organizer, warm accents, plant, stationery).',
      cleanStyle ? `User preferences: ${cleanStyle}` : 'Use soft pastel warm lighting.',
      'Photorealistic, crisp, bright, no text watermark.',
    ].join(' ');

    const imageModels = ['gemini-2.0-flash-exp-image-generation', 'gemini-2.5-flash-image'];
    for (const modelName of imageModels) {
      const ep = `${spec.endpoint}/${modelName}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 18_000);
      try {
        const resp = await fetch(ep, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [
              {
                role: 'user',
                parts: [
                  { text: editPrompt },
                  { inline_data: { mime_type: image.mimeType, data: image.base64 } },
                ],
              },
            ],
            generationConfig: {
              responseModalities: ['IMAGE', 'TEXT'],
            },
          }),
        });
        if (!resp.ok) continue;
        const data = await resp.json();
        const parts = data?.candidates?.[0]?.content?.parts || [];
        const imgPart = parts.find((p) => p?.inlineData?.data || p?.inline_data?.data);
        const inline = imgPart?.inlineData || imgPart?.inline_data;
        if (inline?.data) {
          this.dailyImageEditsUsed += 1;
          const mime = inline.mimeType || inline.mime_type || 'image/png';
          return {
            url: `data:${mime};base64,${inline.data}`,
            isAiEdited: true,
            model: modelName,
          };
        }
      } catch {
        // Fall through silently to free concept preview
      } finally {
        clearTimeout(timer);
      }
    }
    return null;
  }
}

export const sharedRouter = new ZopalishAiRouter();
