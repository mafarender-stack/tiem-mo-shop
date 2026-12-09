import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { localShopRagReply, sharedRouter } from './zopalishAiRouter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_PATH = path.join(ROOT_DIR, 'data', 'shop-data.json');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT || 3001);

function loadShopData() {
  const raw = fs.readFileSync(DATA_PATH, 'utf-8').replace(/^\uFEFF/, '');
  const data = JSON.parse(raw);
  if (process.env.SHOP_NAME && String(process.env.SHOP_NAME).trim()) {
    data.shop.name = String(process.env.SHOP_NAME).trim().slice(0, 60);
  }
  if (process.env.SHOP_INSTAGRAM_HANDLE && String(process.env.SHOP_INSTAGRAM_HANDLE).trim()) {
    const cleanIg = String(process.env.SHOP_INSTAGRAM_HANDLE)
      .trim()
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9._]/g, '');
    if (cleanIg.length >= 2) {
      data.shop.instagramHandle = cleanIg;
      data.shop.handle = `@${cleanIg}`;
      data.shop.instagramUrl = `https://www.instagram.com/${cleanIg}/`;
    }
  }
  if (process.env.SHOP_ZALO_PHONE && String(process.env.SHOP_ZALO_PHONE).trim()) {
    const clean = String(process.env.SHOP_ZALO_PHONE).replace(/\D/g, '');
    if (clean.length >= 9) {
      data.shop.zaloPhone = clean;
      data.shop.zaloDisplay = clean.replace(/(\d{4})(\d{3})(\d+)/, '$1 $2 $3');
    }
  }
  return data;
}

function saveShopData(data) {
  fs.writeFileSync(DATA_PATH, `${JSON.stringify(data, null, 2)}\n`, 'utf-8');
}

function formatVnd(amount) {
  return `${Number(amount || 0).toLocaleString('vi-VN')}₫`;
}

function buildCatalogPromptBlock(products) {
  return products
    .map(
      (p) =>
        `- [${p.id}] ${p.name} | Nhóm: ${p.category} | Giá: ${formatVnd(p.price)} / ${p.unit} | ${p.shortDesc}`,
    )
    .join('\n');
}

function normalizeAscii(str) {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

const INTENT_CATEGORY_KEYWORDS = {
  snack: [
    'bim bim',
    'bimbim',
    'snack',
    'an vat',
    'muon an',
    'thich an',
    'them an',
    'doi bung',
    'do an',
    'mon an',
    'an gi',
    'banh gao',
    'tokbokki',
    'khoai tay',
    'rong bien',
    'hai san',
    'keo',
    'banh quy',
    'hanh nhan',
    'tra sua',
    'dau tay say',
    'gion',
    'nham nhi',
  ],
  cosmetic: [
    'my pham',
    'son',
    'tint',
    'duong moi',
    'skincare',
    'mat na',
    'kem tay',
    'duong am',
    'phan ma',
    'ma hong',
    'makeup',
    'trang diem',
    'da nhay cam',
    'olive young',
  ],
  decor: [
    'trang tri',
    'decor',
    'nen thom',
    'nen',
    'den ngu',
    'tinh dau',
    'qua cau',
    'phong ngu',
    'ban hoc',
  ],
  souvenir: [
    'luu niem',
    'ly su',
    'coc',
    'moc khoa',
    'gau bong',
    'so tay',
    'sticker',
    'tui tote',
    'van phong pham',
  ],
  fashion: [
    'quan ao',
    'ao',
    'quan',
    'cardigan',
    'khan',
    'mu noi',
    'tat',
    'thoi trang',
    'mac',
    'size',
  ],
  other: [
    'trang suc',
    'day chuyen',
    'vong tay',
    'lac tay',
    'khuyen tai',
    'bong tai',
    'nhan',
    'bac s925',
    'hop qua',
  ],
};

function inferIntentCategories(rawText) {
  const norm = normalizeAscii(rawText);
  if (!norm) return [];
  const hits = [];
  for (const [cat, keywords] of Object.entries(INTENT_CATEGORY_KEYWORDS)) {
    if (keywords.some((kw) => norm.includes(kw))) {
      hits.push(cat);
    }
  }
  if (hits.length === 0 && /\ban\b/.test(norm)) {
    hits.push('snack');
  }
  return hits;
}

function classifyQueryScope(rawText) {
  const norm = normalizeAscii(rawText);
  if (!norm) return { type: 'normal', isSeafood: false };
  const padded = ` ${norm} `;

  const offTopicTerms = [
    ' xe may ',
    ' o to ',
    ' dien thoai ',
    ' iphone ',
    ' laptop ',
    ' may tinh ',
    ' tivi ',
    ' tu lanh ',
    ' may giat ',
    ' bat dong san ',
    ' nha dat ',
    ' thuoc tay ',
    ' ve may bay ',
    ' may anh ',
    ' pc gaming ',
    ' xe dap ',
  ];
  if (offTopicTerms.some((kw) => padded.includes(kw))) {
    return { type: 'off_topic', isSeafood: false };
  }

  const explicitPackagedSnack = [
    'bim bim',
    'bimbim',
    'snack',
    'an vat',
    'do an vat',
    'banh gao',
    'tokbokki',
    'keo',
    'hanh nhan',
    'tra sua',
    'dau tay say',
    'banh quy',
  ].some((kw) => norm.includes(kw));

  const freshFoodTerms = [
    ' ca ',
    ' ca tuoi ',
    ' ca hoi ',
    ' thit ',
    ' thit bo ',
    ' thit ga ',
    ' thit heo ',
    ' com ',
    ' pho ',
    ' bun ',
    ' lau ',
    ' nuong ',
    ' sushi ',
    ' banh mi ',
    ' chao ',
    ' hu tieu ',
    ' bia ',
    ' ruou ',
    ' rau cu ',
    ' trung ',
    ' hai san tuoi ',
    ' tom tuoi ',
    ' muc tuoi ',
  ];
  if (!explicitPackagedSnack && freshFoodTerms.some((kw) => padded.includes(kw))) {
    const isSeafood = /\b(ca|tom|muc|hai san|cua|rong bien)\b/.test(norm);
    return { type: 'fresh_food', isSeafood };
  }

  return { type: 'normal', isSeafood: false };
}

function extractProductIdsFromText(text, products) {
  const matched = [];
  const raw = String(text || '');

  const bracketMatch = raw.match(/\[PRODUCTS:\s*([^\]]+)\]/i);
  if (bracketMatch) {
    const tokens = bracketMatch[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const tok of tokens) {
      const exact = products.find((p) => p.id === tok);
      if (exact && !matched.includes(exact.id)) {
        matched.push(exact.id);
        continue;
      }
      const normTok = normalizeAscii(tok);
      const fuzzy = products.find(
        (p) =>
          normalizeAscii(p.id).includes(normTok) ||
          normTok.includes(normalizeAscii(p.name)) ||
          normalizeAscii(p.name).includes(normTok),
      );
      if (fuzzy && !matched.includes(fuzzy.id)) {
        matched.push(fuzzy.id);
      }
    }
  }

  const lower = raw.toLowerCase();
  const normRaw = normalizeAscii(raw);
  for (const p of products) {
    if (matched.length >= 4) break;
    if (
      lower.includes(p.id.toLowerCase()) ||
      lower.includes(p.name.toLowerCase()) ||
      normRaw.includes(normalizeAscii(p.name))
    ) {
      if (!matched.includes(p.id)) matched.push(p.id);
    }
  }
  return matched;
}

function stripProductTag(text) {
  return String(text || '')
    .replace(/\[PRODUCTS:\s*[^\]]*\]/gi, '')
    .trim();
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));

function healthPayload() {
  const aiStatus = sharedRouter.getStatus();
  return {
    ok: true,
    service: 'tiem-mo-shop',
    ai_provider: aiStatus.active_provider,
    ai_model: aiStatus.active_model,
  };
}

app.get('/api/health', (_req, res) => {
  res.json(healthPayload());
});

app.get('/health/ready', (_req, res) => {
  res.json(healthPayload());
});

app.get('/api/shop', (_req, res) => {
  try {
    const data = loadShopData();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Không đọc được dữ liệu cửa hàng.' });
  }
});

app.put('/api/shop/settings', (req, res) => {
  try {
    const data = loadShopData();
    const { name, tagline, instagramHandle, zaloPhone, zaloDisplay, hours, location } = req.body || {};

    if (typeof name === 'string' && name.trim()) {
      data.shop.name = name.trim().slice(0, 60);
    }
    if (typeof tagline === 'string' && tagline.trim()) {
      data.shop.tagline = tagline.trim().slice(0, 120);
    }
    if (typeof instagramHandle === 'string' && instagramHandle.trim()) {
      const cleanIg = instagramHandle
        .trim()
        .replace(/^@+/, '')
        .replace(/[^a-zA-Z0-9._]/g, '')
        .slice(0, 40);
      if (cleanIg.length < 2) {
        return res.status(400).json({ error: 'Instagram handle cần tối thiểu 2 ký tự hợp lệ.' });
      }
      data.shop.instagramHandle = cleanIg;
      data.shop.handle = `@${cleanIg}`;
      data.shop.instagramUrl = `https://www.instagram.com/${cleanIg}/`;
      data.shop.zaloDisplay = `@${cleanIg}`;
    }
    if (typeof zaloPhone === 'string' && zaloPhone.trim()) {
      const digits = zaloPhone.replace(/\D/g, '');
      if (digits.length < 9 || digits.length > 13) {
        return res.status(400).json({ error: 'Số Zalo cần có 9–13 chữ số hợp lệ.' });
      }
      data.shop.zaloPhone = digits;
      if (typeof zaloDisplay === 'string' && zaloDisplay.trim()) {
        data.shop.zaloDisplay = zaloDisplay.trim().slice(0, 30);
      } else {
        data.shop.zaloDisplay = digits.replace(/(\d{4})(\d{3})(\d+)/, '$1 $2 $3');
      }
    }
    if (typeof hours === 'string' && hours.trim()) {
      data.shop.hours = hours.trim().slice(0, 60);
    }
    if (typeof location === 'string' && location.trim()) {
      data.shop.location = location.trim().slice(0, 100);
    }

    saveShopData(data);
    res.json({ ok: true, shop: data.shop });
  } catch (err) {
    res.status(500).json({ error: 'Không lưu được cài đặt shop.' });
  }
});

app.get('/api/ai/status', (_req, res) => {
  res.json(sharedRouter.getStatus());
});

app.post('/api/ai/chat', async (req, res) => {
  try {
    const { message, history = [] } = req.body || {};
    const userMsg = String(message || '').trim();
    if (!userMsg) {
      return res.status(400).json({ error: 'Bạn hãy nhập câu hỏi cho bé Mơ nha.' });
    }

    const data = loadShopData();
    const catalogBlock = buildCatalogPromptBlock(data.products);
    const historySnippet = Array.isArray(history)
      ? history
          .slice(-4)
          .map((m) => `${m.role === 'user' ? 'Khách' : 'AIN AI'}: ${String(m.text || '').slice(0, 180)}`)
          .join('\n')
      : '';

    const systemPrompt = [
      `Bạn là trợ lý AI dễ thương, nhiệt tình của shop "${data.shop.name}" (${data.shop.handle || '@rookie_club26'}) — "From Korea, with love".`,
      'Shop chuyên trưng bày đồ lưu niệm, hoa quả tươi, trang sức, hộp quà và nhận pick đồ chính hãng 100% từ Hàn Quốc (mỹ phẩm, quần áo, đồ lưu niệm...), hỗ trợ liên tục (Ngày thường 9h–2h sáng, Cuối tuần 9h–3h sáng).',
      'Quy tắc bắt buộc:',
      '1. Chỉ tư vấn các sản phẩm có trong danh mục bên dưới với đúng khoảng giá tham khảo VND; nếu khách hỏi pick món Hàn riêng thì hướng dẫn bấm "Chuyển sang Instagram" để shop tìm mẫu, gửi ảnh bill store và báo giá.',
      '2. Shop KHÔNG thanh toán trên web mà đặt mua trực tiếp qua Instagram (@rookie_club26); hàng pick từ Hàn về sau 7–14 ngày kể từ Thứ 2 tiếp theo, hỗ trợ ảnh bill store gốc.',
      '3. Trả lời bằng tiếng Việt tự nhiên, nhẹ nhàng, dễ thương, tối đa 4-5 câu ngắn gọn.',
      '4. Cuối câu trả lời, thêm 1 dòng duy nhất dạng [PRODUCTS: id1, id2] liệt kê tối đa 3 mã sản phẩm phù hợp nhất.',
      '',
      'Danh mục sản phẩm hiện có:',
      catalogBlock,
    ].join('\n');

    const userPrompt = historySnippet
      ? `Lịch sử gần đây:\n${historySnippet}\n\nCâu hỏi hiện tại của khách: ${userMsg}`
      : userMsg;

    let fallbackMatchedIds = [];
    const result = await sharedRouter.routeCompletion({
      task: 'shop_assistant',
      systemPrompt,
      userPrompt,
      maxTokens: 420,
      temperature: 0.35,
      localFallbackFn: () => {
        const local = localShopRagReply(userMsg, data.products);
        fallbackMatchedIds = local.matchedIds;
        return local.reply;
      },
    });

    const parsedIds =
      fallbackMatchedIds.length > 0
        ? fallbackMatchedIds
        : extractProductIdsFromText(result.text, data.products);

    const matchedProducts = data.products.filter((p) => parsedIds.includes(p.id));
    const cleanReply = stripProductTag(result.text);

    res.json({
      ok: true,
      reply: cleanReply,
      matchedProducts,
      provider: result.provider,
      provider_name: result.provider_name,
      model: result.model,
      cache_hit: result.cache_hit,
      latency_ms: result.latency_ms,
    });
  } catch (err) {
    res.status(500).json({ error: 'Trợ lý AI đang bận một chút, bạn thử lại nhé.' });
  }
});

app.post('/api/ai/recommend', async (req, res) => {
  try {
    const {
      recipient = 'Bạn gái / Người yêu',
      budget = '200k – 400k',
      style = 'Ngọt ngào dễ thương',
      categories = [],
      description = '',
      note = '',
    } = req.body || {};
    const userDesc = String(description || note || '').trim();
    const selectedCats = Array.isArray(categories) ? categories.map(String) : [];
    const data = loadShopData();

    let maxBudget = 400000;
    if (budget.includes('Dưới 200k')) maxBudget = 200000;
    else if (budget.includes('200k – 400k')) maxBudget = 400000;
    else if (budget.includes('400k – 700k')) maxBudget = 700000;
    else if (budget.includes('Trên 700k')) maxBudget = 1500000;

    // Also inspect user free-form description for explicit budget mentions (e.g., "tầm 250k", "dưới 150k")
    const descLow = userDesc.toLowerCase();
    const kMatch = descLow.match(/(?:dưới|tầm|khoảng|ngân sách|budget)?\s*(\d+(?:[.,]\d+)?)\s*k\b/);
    if (kMatch) {
      const parsedK = Math.round(parseFloat(kMatch[1].replace(',', '.')) * 1000);
      if (parsedK >= 80000 && parsedK <= 2000000) {
        maxBudget = Math.min(maxBudget, parsedK);
      }
    }

    const scope = classifyQueryScope(userDesc);
    const igHandle = data.shop.handle || `@${data.shop.instagramHandle || 'rookie_club26'}`;

    if (scope.type === 'off_topic' && selectedCats.length === 0) {
      const analysis = `Bạn đang hỏi "${userDesc}", hiện mặt hàng này nằm ngoài danh mục của shop ${data.shop.name}.`;
      const reply = `${data.shop.name} (${igHandle}) chuyên đồ ăn vặt Hàn Quốc, mỹ phẩm, đồ trang trí, đồ lưu niệm, quần áo và trang sức chính hãng từ Hàn Quốc. Bạn thử chọn 1 trong 6 nhóm hàng phía trên hoặc nhắn trực tiếp Instagram ${igHandle} nếu cần hỏi pick riêng nhé!`;
      const igDraft = `Chào ${data.shop.name} (${igHandle}), mình muốn hỏi về: ${userDesc}`;
      return res.json({
        ok: true,
        products: [],
        productIds: [],
        totalPrice: 0,
        totalMin: 0,
        totalMax: 0,
        maxBudget,
        analysis,
        reply,
        giftNote: '',
        igDraft,
        zaloDraft: igDraft,
        provider: 'ain_scope_guard',
        provider_name: 'AIN Catalog Guard',
        model: 'ain-catalog-v1',
      });
    }

    const inferredCats = inferIntentCategories(userDesc);
    const strictCats =
      scope.type === 'fresh_food'
        ? ['snack']
        : selectedCats.length > 0
          ? selectedCats
          : inferredCats;

    let candidateProducts =
      strictCats.length > 0
        ? data.products.filter((p) => strictCats.includes(p.category))
        : data.products;
    if (candidateProducts.filter((p) => p.price <= maxBudget).length === 0) {
      candidateProducts = data.products;
    }

    const normDesc = normalizeAscii(userDesc);
    const descWords = normDesc.split(/\s+/).filter((x) => x.length >= 2);

    const scored = candidateProducts.map((p) => {
      let s = 0;
      if (p.price <= maxBudget) s += 12;
      else s -= 50;

      if (selectedCats.length > 0) {
        if (selectedCats.includes(p.category)) s += 14;
        else s -= 6;
      }
      if (inferredCats.includes(p.category) || strictCats.includes(p.category)) {
        s += 16;
      }
      if (scope.type === 'fresh_food' && scope.isSeafood && p.id === 'bim-bim-rong-bien-han-quoc') {
        s += 45;
      }

      if (style.includes('Ngọt ngào') && (p.category === 'snack' || p.category === 'souvenir' || p.category === 'decor')) s += 4;
      if (style.includes('Trendy') && (p.category === 'cosmetic' || p.category === 'fashion')) s += 5;
      if (style.includes('Tối giản') && (p.category === 'decor' || p.category === 'fashion' || p.category === 'other')) s += 4;
      if (style.includes('Thiết thực') && (p.category === 'cosmetic' || p.category === 'snack' || p.category === 'fashion')) s += 4;

      if (recipient.includes('Bạn gái') && (p.category === 'cosmetic' || p.category === 'fashion' || p.category === 'other')) s += 3;
      if (recipient.includes('Bạn thân') && (p.category === 'snack' || p.category === 'souvenir' || p.category === 'cosmetic')) s += 3;
      if (recipient.includes('Gia đình') && (p.category === 'snack' || p.category === 'decor')) s += 3;
      if (recipient.includes('Tự thưởng') && (p.category === 'cosmetic' || p.category === 'fashion' || p.category === 'decor')) s += 3;

      if (normDesc) {
        const nameNorm = normalizeAscii(p.name);
        const tagsNorm = normalizeAscii((p.tags || []).join(' '));
        const descNorm = normalizeAscii(`${p.shortDesc} ${p.description}`);
        const hay = `${nameNorm} ${tagsNorm} ${descNorm}`;
        if (hay.includes(normDesc)) s += 28;
        if (normDesc.includes('bim bim') && (nameNorm.includes('bim bim') || tagsNorm.includes('bim bim'))) s += 25;
        if (normDesc.includes('son') && (nameNorm.includes('son') || tagsNorm.includes('son'))) s += 20;
        for (const w of descWords) {
          if (nameNorm.includes(w)) s += 12;
          else if (tagsNorm.includes(w)) s += 10;
          else if (descNorm.includes(w)) s += 6;
        }
      }
      return { p, s };
    });

    scored.sort((a, b) => b.s - a.s || a.p.price - b.p.price);

    const affordable = scored.filter((item) => item.p.price <= maxBudget);
    const pool = affordable.length > 0 ? affordable : [...scored].sort((a, b) => a.p.price - b.p.price);

    const maxItems = scope.type === 'fresh_food' ? 1 : 2;
    const fallbackPicked = [];
    let running = 0;
    if (pool.length > 0) {
      fallbackPicked.push(pool[0].p);
      running += pool[0].p.price;
    }

    if (maxItems > 1) {
      const secondCandidate =
        (strictCats.length === 1
          ? pool.find((item) => item.p.id !== fallbackPicked[0]?.id && running + item.p.price <= maxBudget)
          : pool.find(
              (item) =>
                item.p.id !== fallbackPicked[0]?.id &&
                item.p.category !== fallbackPicked[0]?.category &&
                running + item.p.price <= maxBudget,
            ) ||
            pool.find((item) => item.p.id !== fallbackPicked[0]?.id && running + item.p.price <= maxBudget));

      if (secondCandidate) {
        fallbackPicked.push(secondCandidate.p);
        running += secondCandidate.p.price;
      }
    }

    const dbSlice = pool.slice(0, 8).map((item) => item.p);
    const dbPromptLines = dbSlice
      .map(
        (p) =>
          `- [${p.id}] ${p.name} | Nhóm: ${p.category} | Giá: ${formatVnd(p.price)} (~${formatVnd(p.priceMin || p.price)}–${formatVnd(p.priceMax || p.price)}) | ${p.shortDesc}`,
      )
      .join('\n');

    const catNames = {
      snack: 'Đồ ăn vặt',
      cosmetic: 'Mỹ phẩm',
      decor: 'Đồ trang trí',
      souvenir: 'Đồ lưu niệm',
      fashion: 'Quần áo',
      other: 'Khác',
    };
    const effectiveCatLabels = (strictCats.length ? strictCats : []).map((c) => catNames[c] || c);
    const catLabelsText = effectiveCatLabels.length ? effectiveCatLabels.join(', ') : 'Phù hợp nhất theo mô tả';

    const scopeNote =
      scope.type === 'fresh_food'
        ? `LƯU Ý QUAN TRỌNG: Khách đang nhắc món tươi sống/đồ ăn chính ("${userDesc}") mà shop AIN KHÔNG bán. Phải nói thẳng lịch sự ngay câu đầu rằng AIN không bán món tươi sống đó (chỉ chuyên đồ ăn vặt đóng gói & pick đồ Hàn Quốc), và chỉ gợi ý tối đa 1 món snack đóng gói Hàn gần gu nhất trong danh sách (hoặc IDS: NONE), kèm lời mời nhắn Instagram ${igHandle} nếu muốn nhờ pick đồ khô đóng gói Hàn. Viết tiếng Việt chuẩn, tự nhiên, tuyệt đối không dùng từ vô nghĩa và không gợi ý quần áo/trang trí.`
        : '';

    const systemPrompt = [
      `Bạn là trợ lý tư vấn AI của shop "${data.shop.name}" (${igHandle}) — From Korea, with love.`,
      'BẮT BUỘC: Chỉ chọn sản phẩm có sẵn trong DANH SÁCH CƠ SỞ DỮ LIỆU SHOP bên dưới sao cho ĐÚNG NHU CẦU khách mô tả và TỔNG GIÁ <= ngân sách tối đa. KHÔNG tự bịa món ngoài danh sách và KHÔNG chọn sai loại (nếu không có món phù hợp, trả về IDS: NONE).',
      ...(scopeNote ? [scopeNote] : []),
      'Trả về đúng định dạng 4 dòng sạch sẽ tiếng Việt (tuyệt đối không sai chính tả):',
      `IDS: ${scope.type === 'fresh_food' ? 'id1 (chỉ 1 mã hoặc NONE)' : 'id1, id2'}`,
      'PHAN_TICH: <1-2 câu phân tích đúng nhu cầu, nói rõ nếu shop không bán món đó>',
      `GOI_Y: <2 câu giải thích ngắn gọn lý do chọn món snack/đồ phù hợp & nhắc nhắn Instagram ${igHandle} nếu cần pick thêm>`,
      'LOI_CHUC: <1 câu lời nhắn dễ thương>',
    ].join('\n');

    const userPrompt = [
      `Người nhận: ${recipient} | Ngân sách tối đa: ${formatVnd(maxBudget)} (${budget}) | Nhóm hàng ưu tiên: ${catLabelsText} | Phong cách: ${style}`,
      `Mô tả nhu cầu của khách: ${userDesc || 'Không ghi thêm mô tả'}`,
      '',
      'CƠ SỞ DỮ LIỆU SẢN PHẨM PHÙ HỢP CỦA AIN:',
      dbPromptLines,
    ].join('\n');

    const aiRes = await sharedRouter.routeCompletion({
      task: 'gift_recommendation',
      systemPrompt,
      userPrompt,
      maxTokens: 380,
      temperature: 0.2,
      maxTotalMs: 9_000,
      localFallbackFn: () => {
        if (scope.type === 'fresh_food') {
          const snackAlt = fallbackPicked[0];
          return [
            `IDS: ${snackAlt ? snackAlt.id : 'NONE'}`,
            `PHAN_TICH: Hiện shop ${data.shop.name} không bán đồ tươi sống hay món chính ("${userDesc}"), mà chuyên đồ ăn vặt đóng gói & nhận pick hàng chính hãng Hàn Quốc.`,
            snackAlt
              ? `GOI_Y: Nếu bạn muốn nhâm nhi vị biển chuẩn Hàn, shop gợi ý "${snackAlt.name}" (~${formatVnd(snackAlt.priceMin || snackAlt.price)} – ${formatVnd(snackAlt.priceMax || snackAlt.price)}). Bạn cũng có thể nhắn Instagram ${igHandle} để nhờ pick đồ ăn vặt khô Hàn Quốc nhé!`
              : `GOI_Y: Bạn nhắn Instagram ${igHandle} để shop tư vấn các món snack đóng gói chuẩn Hàn nhé!`,
            'LOI_CHUC: Chúc bạn một ngày thật vui vẻ và ngon miệng nhé!',
          ].join('\n');
        }
        const fbNames = fallbackPicked.map((p) => p.name).join(' và ');
        const fbTotal = fallbackPicked.reduce((acc, p) => acc + p.price, 0);
        const descSummary = userDesc
          ? `Khách muốn tìm "${userDesc}" (${catLabelsText}) cho ${recipient} trong hạn mức ${budget}.`
          : `Với người nhận là ${recipient}, nhóm ${catLabelsText} theo gu "${style}" và mức ${budget}, trợ lý AIN ưu tiên món đúng gu và chuẩn giá.`;
        return [
          `IDS: ${fallbackPicked.map((p) => p.id).join(', ')}`,
          `PHAN_TICH: ${descSummary}`,
          `GOI_Y: Trợ lý AIN chọn ${fbNames} (tổng tham khảo ~${formatVnd(fbTotal)}, nằm gọn trong hạn mức ${budget}). Nếu muốn pick thêm vị hoặc mẫu Hàn riêng, bạn nhắn Instagram ${igHandle} để shop tìm kèm bill nhé!`,
          `LOI_CHUC: Chúc ${recipient.toLowerCase()} luôn thật vui và thưởng thức trọn vẹn món quà chuẩn Hàn từ AIN nhé!`,
        ].join('\n');
      },
    });

    // Resolve IDS chosen by AI strictly against candidateProducts and maxBudget
    const idsMatch = aiRes.text.match(/IDS:\s*([^\n]+)/i);
    let picked = [];
    let explicitNone = false;
    if (idsMatch?.[1]) {
      const rawIds = idsMatch[1].trim();
      if (/^NONE$/i.test(rawIds)) {
        explicitNone = true;
      } else {
        const candidateById = new Map(candidateProducts.map((p) => [p.id, p]));
        let sum = 0;
        for (const rawId of rawIds.split(',').map((s) => s.trim().replace(/[\[\]]/g, ''))) {
          const found = candidateById.get(rawId);
          if (found && !picked.some((x) => x.id === found.id) && sum + found.price <= maxBudget) {
            picked.push(found);
            sum += found.price;
            if (picked.length >= maxItems) break;
          }
        }
      }
    }
    if (picked.length === 0 && !explicitNone) {
      picked = fallbackPicked.slice(0, maxItems);
    }

    const totalPrice = picked.reduce((acc, p) => acc + p.price, 0);
    const totalMin = picked.reduce((acc, p) => acc + (p.priceMin || p.price), 0);
    const totalMax = picked.reduce((acc, p) => acc + (p.priceMax || p.price), 0);
    const pickedText = picked
      .map((p) => `${p.name} (~${formatVnd(p.priceMin || p.price)}–${formatVnd(p.priceMax || p.price)})`)
      .join(' + ');

    let analysis = '';
    let reason = '';
    let giftNote = picked.length > 0 ? `Chúc ${recipient.toLowerCase()} một ngày thật ngọt ngào và vui vẻ nhé!` : '';
    const phanTichMatch = aiRes.text.match(/PHAN_TICH:\s*([\s\S]*?)(?=GOI_Y:|LOI_CHUC:|$)/i);
    const goiYMatch = aiRes.text.match(/GOI_Y:\s*([\s\S]*?)(?=LOI_CHUC:|$)/i);
    const loiChucMatch = aiRes.text.match(/LOI_CHUC:\s*([\s\S]*)/i);
    if (phanTichMatch?.[1]?.trim()) analysis = phanTichMatch[1].trim();
    if (goiYMatch?.[1]?.trim()) reason = goiYMatch[1].trim();
    if (loiChucMatch?.[1]?.trim()) giftNote = loiChucMatch[1].trim();
    if (!analysis) {
      analysis =
        scope.type === 'fresh_food'
          ? `Hiện shop ${data.shop.name} không bán món tươi sống ("${userDesc}"), chỉ chuyên đồ ăn vặt đóng gói & pick đồ Hàn Quốc.`
          : userDesc
            ? `Phân tích từ mô tả "${userDesc}": ưu tiên ${catLabelsText} trong hạn mức ${budget}.`
            : `Phù hợp tặng ${recipient} theo gu "${style}" và ngân sách ${budget}.`;
    }
    if (!reason || reason.includes('IDS:')) {
      reason =
        picked.length > 0
          ? `Trợ lý AIN gợi ý ${pickedText} (tổng tham khảo ~${formatVnd(totalPrice)}, đúng nhóm ${catLabelsText} trong ngân sách ${budget}).`
          : `Bạn nhắn trực tiếp Instagram ${igHandle} để shop tư vấn món Hàn Quốc phù hợp nhất nhé!`;
    }

    const igDraft =
      picked.length > 0
        ? [
            `Chào ${data.shop.name} (${igHandle}), mình muốn hỏi đặt combo cho ${recipient} (${budget}):`,
            ...(userDesc ? [`Yêu cầu riêng: ${userDesc}`] : []),
            ...picked.map((p) => `- ${p.name} (~${formatVnd(p.priceMin || p.price)} – ${formatVnd(p.priceMax || p.price)})`),
            `Tổng tham khảo: ~${formatVnd(totalMin)} – ${formatVnd(totalMax)} (*Giá mang tính chất tham khảo)`,
            ...(giftNote ? [`Nhờ shop viết thiệp: "${giftNote}"`] : []),
          ].join('\n')
        : `Chào ${data.shop.name} (${igHandle}), mình muốn hỏi về: ${userDesc || 'nhờ shop tư vấn món Hàn phù hợp'}`;

    res.json({
      ok: true,
      products: picked,
      productIds: picked.map((p) => p.id),
      totalPrice,
      totalMin,
      totalMax,
      maxBudget,
      analysis,
      reply: reason,
      giftNote,
      igDraft,
      zaloDraft: igDraft,
      provider: aiRes.provider,
      provider_name: aiRes.provider_name,
      model: aiRes.model,
    });
  } catch (err) {
    res.status(500).json({ error: 'Không tạo được gợi ý quà lúc này.' });
  }
});

if (fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  app.use(
    express.static(DIST_DIR, {
      setHeaders: (res, filePath) => {
        if (/\.(html|js|css|mp3)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      },
    }),
  );
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Tiem Mo Shop listening on http://0.0.0.0:${PORT}`);
});
