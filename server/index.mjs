import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createProduct,
  deleteProduct,
  getDbStatus,
  getShopBundle,
  initDb,
  listInquiries,
  logAiRecommendation,
  logInquiry,
  updateProduct,
  updateShopSettings,
} from './db.mjs';
import { localShopRagReply, sharedRouter } from './zopalishAiRouter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT || 3001);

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

const VN_FILLER_WORDS = new Set([
  'toi',
  'minh',
  'ban',
  'muon',
  'can',
  'tim',
  'mua',
  'cho',
  'cua',
  'mot',
  'cai',
  'loai',
  'nao',
  'gi',
  'voi',
  'nha',
  'nhe',
  'em',
  'anh',
  'chi',
  'co',
  'khong',
  'de',
  'lam',
  'qua',
  'tang',
  'tu',
  'duoi',
  'tam',
  'khoang',
  'ho',
  'giup',
  'xem',
  'nua',
  'them',
  'va',
  'hay',
  'hoac',
  'la',
  'thi',
  'nhung',
  'trong',
  'ngoai',
  'tren',
  'cac',
  'nhieu',
  'it',
  'chut',
  // Generic descriptors & action verbs that must NOT cause false catalog matches for unrelated custom pick nouns
  'thuong',
  'xinh',
  'xan',
  'dep',
  'cute',
  'ngot',
  'ngao',
  'han',
  'quoc',
  'korea',
  'korean',
  'nhat',
  'gian',
  'trendy',
  'sang',
  'xin',
  'am',
  'ap',
  'nhe',
  'nhang',
  'tuoi',
  'ngon',
  'tot',
  're',
  'mac',
  'cao',
  'cap',
  'chinh',
  'hang',
  'bill',
  'store',
  'an',
  'uong',
  'deo',
  'bo',
  'set',
  'combo',
  'mon',
  'do',
  'nguoi',
  'yeu',
  'gia',
  'dinh',
  'tu',
  'banh',
  'phu',
  'kien',
  // Relationship & occasion words so vibe queries stay in curated boutique picks instead of literal custom picks
  'gai',
  'trai',
  'tan',
  'crush',
  'cam',
  'to',
  'tinh',
  'hen',
  'ho',
  'sinh',
  'nhat',
  'ky',
  'niem',
  'noel',
  'giang',
  'tet',
  'valentine',
  'lang',
  'man',
  'nang',
]);

function detectOccasionIntent(rawText) {
  const norm = normalizeAscii(rawText);
  if (!norm) return null;
  if (/\b(tan gai|cua gai|cua cam|crush|to tinh|hen ho|lang man|lam quen|ghi diem)\b/.test(norm)) {
    return 'romantic_crush';
  }
  if (/\b(sinh nhat|snvv|birthday)\b/.test(norm)) {
    return 'birthday';
  }
  if (/\b(noel|giang sinh|christmas|mua dong)\b/.test(norm)) {
    return 'christmas';
  }
  return null;
}

function friendlyRecipient(recipient) {
  const r = String(recipient || '').toLowerCase();
  if (r.includes('bạn gái') || r.includes('người yêu')) return 'nàng';
  if (r.includes('bạn thân')) return 'cô bạn thân';
  if (r.includes('gia đình')) return 'gia đình';
  if (r.includes('tự thưởng')) return 'chính bạn';
  return 'người thương';
}

function extractContentTokens(rawText) {
  const norm = normalizeAscii(rawText);
  const rawLow = String(rawText || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .trim();
  const normTokens = norm
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !VN_FILLER_WORDS.has(w));
  const rawTokens = rawLow
    .split(/\s+/)
    .filter((w) => {
      if (w.length < 2) return false;
      const ascii = normalizeAscii(w);
      return Boolean(ascii && !VN_FILLER_WORDS.has(ascii));
    });
  return { norm, rawLow, normTokens, rawTokens };
}

function hasVietnameseDiacritics(str) {
  return /[\u00C0-\u1EF9]/.test(String(str || ''));
}

function computeDirectRelevance(product, userDesc) {
  if (!userDesc || !userDesc.trim()) return 0;
  const { normTokens, rawTokens } = extractContentTokens(userDesc);
  if (normTokens.length === 0) return 0;

  const nameNorm = normalizeAscii(product.name);
  const tagsNorm = normalizeAscii((product.tags || []).join(' '));
  const paddedName = ` ${nameNorm} `;
  const paddedTags = ` ${tagsNorm} `;

  const rawName = String(product.name || '').toLowerCase();
  const rawTags = (product.tags || []).join(' ').toLowerCase();
  const paddedRawName = ` ${rawName.replace(/[^\p{L}\p{N}\s]/gu, ' ')} `;
  const paddedRawTags = ` ${rawTags.replace(/[^\p{L}\p{N}\s]/gu, ' ')} `;

  let score = 0;
  const cleanPhrase = normTokens.join(' ');
  if (cleanPhrase.length >= 4) {
    if (nameNorm.includes(cleanPhrase) || tagsNorm.includes(cleanPhrase)) score += 40;
  }

  for (const rtok of rawTokens) {
    const ascii = normalizeAscii(rtok);
    const usesDiacritics = hasVietnameseDiacritics(rtok);
    if (usesDiacritics) {
      // Exact accented match prevents Vietnamese homographs (e.g., "cá" vs "cả", "nho" vs "nhỏ")
      if (paddedRawName.includes(` ${rtok} `)) score += 35;
      else if (paddedRawTags.includes(` ${rtok} `)) score += 28;
    } else {
      // For unaccented tokens (like "nho" grape), only match paddedRawName/Tags where raw token ALSO has no conflicting tone when ambiguous
      if (ascii === 'nho' || ascii === 'ca' || ascii === 'ma' || ascii === 'da') {
        if (paddedRawName.includes(` ${rtok} `)) score += 30;
        else if (paddedRawTags.includes(` ${rtok} `)) score += 24;
      } else {
        if (paddedName.includes(` ${ascii} `)) score += 25;
        else if (paddedTags.includes(` ${ascii} `)) score += 20;
      }
    }
  }

  return score;
}

function pickCategoryFallbackImage(category, normDesc) {
  const n = normDesc || '';
  if (/\b(nho|muscat)\b/.test(n)) return '/images/prod-muscat.jpg';
  if (/\b(dau|strawberry)\b/.test(n)) return '/images/prod-strawberry.jpg';
  if (/\b(cherry|tao|hoa qua|trai cay)\b/.test(n)) return '/images/prod-cherry.jpg';
  if (/\b(ca|tom|muc|hai san|rong bien|bungeoppang)\b/.test(n)) return '/images/prod-seaweed-snack.jpg';
  if (/\b(tokbokki|banh gao|cay)\b/.test(n)) return '/images/prod-tteokbokki-snack.jpg';
  if (/\b(bim bim|khoai tay|chip)\b/.test(n)) return '/images/prod-honey-chips.jpg';
  if (/\b(op lung|dien thoai|iphone|samsung|case)\b/.test(n)) return '/images/prod-plush-keychain.jpg';
  if (/\b(giay|sneaker|mlb|mu|ao|vay|quan)\b/.test(n)) return '/images/prod-knit-cardigan.jpg';

  switch (category) {
    case 'snack':
      return '/images/prod-hbaf-snacks.jpg';
    case 'cosmetic':
      return '/images/prod-korean-liptint.jpg';
    case 'decor':
      return '/images/prod-snowglobe.jpg';
    case 'souvenir':
      return '/images/prod-plush-keychain.jpg';
    case 'fashion':
      return '/images/prod-knit-cardigan.jpg';
    default:
      return '/images/prod-gift-box.jpg';
  }
}

function parseCustomPickLine(rawLine, index, maxBudget, userDesc) {
  if (!rawLine || /^NONE$/i.test(rawLine.trim())) return null;
  const parts = rawLine.split('|').map((s) => s.trim());
  const name = parts[0]?.replace(/^["']|["']$/g, '').trim();
  if (!name || name.length < 3 || /^none$/i.test(name) || /^không có$/i.test(name)) return null;

  const parseNum = (val, fallback) => {
    const digits = String(val || '').replace(/\D/g, '');
    const n = digits ? parseInt(digits, 10) : fallback;
    return n >= 15000 && n <= 5000000 ? n : fallback;
  };

  let priceMin = parseNum(parts[1], Math.min(180000, Math.round(maxBudget * 0.55)));
  let priceMax = parseNum(parts[2], Math.min(260000, Math.round(maxBudget * 0.85)));
  if (priceMin > priceMax) [priceMin, priceMax] = [priceMax, priceMin];
  const price = Math.round((priceMin + priceMax) / 2);

  const customStoreName = (parts[3] || 'Store chính hãng Hàn Quốc').slice(0, 60);
  const unit = (parts[4] || 'món').slice(0, 24);
  const rawCat = String(parts[5] || '').toLowerCase().trim();
  const validCats = ['snack', 'cosmetic', 'decor', 'souvenir', 'fashion', 'other'];
  const category = validCats.includes(rawCat) ? rawCat : 'other';

  const norm = normalizeAscii(`${name} ${userDesc}`);
  return {
    id: `custom-pick-${index}`,
    name,
    category,
    price,
    priceMin,
    priceMax,
    stores: category === 'cosmetic' ? ['oliveyoung'] : category === 'snack' ? ['lottemart', 'emart'] : ['artbox', 'butter'],
    unit,
    badge: 'Pick theo yêu cầu',
    shortDesc: `Pick chính hãng từ ${customStoreName} theo đúng yêu cầu "${userDesc}".`,
    description: `${name} được AIN nhận pick trực tiếp theo yêu cầu tại ${customStoreName} (Hàn Quốc), cam kết chính hãng 100% và có ảnh bill store gửi bạn kiểm tra.`,
    details: [
      `Pick trực tiếp tại ${customStoreName} (Hàn Quốc)`,
      'Cam kết hàng chính hãng 100% có ảnh bill xác nhận',
      'Hàng về Việt Nam sau 7–14 ngày kể từ Thứ 2 tiếp theo',
    ],
    tags: ['pick theo yêu cầu', category, name.toLowerCase()],
    image: pickCategoryFallbackImage(category, norm),
    isCustomPick: true,
    customStoreName,
  };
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

async function healthPayload() {
  const aiStatus = sharedRouter.getStatus();
  let dbInfo = { connected: false, engine: 'unknown', counts: { products: 0 } };
  try {
    dbInfo = await getDbStatus();
  } catch {
    // non-fatal
  }
  return {
    ok: true,
    service: 'ain-korea',
    ai_provider: aiStatus.active_provider,
    ai_model: aiStatus.active_model,
    db_engine: dbInfo.engine,
    db_connected: dbInfo.connected,
    products_count: dbInfo.counts?.products || 0,
  };
}

app.get('/api/health', async (_req, res) => {
  res.json(await healthPayload());
});

app.get('/health/ready', async (_req, res) => {
  res.json(await healthPayload());
});

app.get('/api/db/status', async (_req, res) => {
  try {
    res.json(await getDbStatus());
  } catch (err) {
    res.status(500).json({ ok: false, connected: false, error: err instanceof Error ? err.message : 'DB error' });
  }
});

app.get('/api/shop', async (_req, res) => {
  try {
    const data = await getShopBundle();
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: 'Không đọc được dữ liệu cửa hàng.' });
  }
});

app.put('/api/shop/settings', async (req, res) => {
  try {
    const updatedShop = await updateShopSettings(req.body || {});
    res.json({ ok: true, shop: updatedShop });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không lưu được cài đặt shop.';
    res.status(msg.includes('ký tự') ? 400 : 500).json({ error: msg });
  }
});

app.post('/api/products', async (req, res) => {
  try {
    const product = await createProduct(req.body || {});
    res.status(201).json({ ok: true, product });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không thêm được sản phẩm.';
    res.status(400).json({ error: msg });
  }
});

app.put('/api/products/:id', async (req, res) => {
  try {
    const product = await updateProduct(req.params.id, req.body || {});
    res.json({ ok: true, product });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không cập nhật được sản phẩm.';
    res.status(msg.includes('Không tìm thấy') ? 404 : 400).json({ error: msg });
  }
});

app.delete('/api/products/:id', async (req, res) => {
  try {
    await deleteProduct(req.params.id);
    res.json({ ok: true, id: req.params.id });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không xóa được sản phẩm.';
    res.status(msg.includes('Không tìm thấy') ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/inquiries', async (req, res) => {
  try {
    const saved = await logInquiry(req.body || {});
    res.status(201).json({ ok: true, inquiry: saved });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Không lưu được yêu cầu.' });
  }
});

app.get('/api/inquiries', async (_req, res) => {
  try {
    const inquiries = await listInquiries(40);
    res.json({ ok: true, inquiries });
  } catch (err) {
    res.status(500).json({ error: 'Không tải được lịch sử đơn hỏi.' });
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

    const data = await getShopBundle();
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
    const data = await getShopBundle();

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

    const igHandle = data.shop.handle || `@${data.shop.instagramHandle || 'rookie_club26'}`;
    const inferredCats = inferIntentCategories(userDesc);
    const normDesc = normalizeAscii(userDesc);
    const remainingTokens = extractContentTokens(userDesc).normTokens;
    const hasUserDesc = remainingTokens.length > 0;
    const occasion = detectOccasionIntent(userDesc);
    const friendlyTarget = friendlyRecipient(recipient);

    // Compute direct relevance against every product in the catalog
    const directScoredAll = data.products.map((p) => ({
      p,
      directScore: computeDirectRelevance(p, userDesc),
    }));
    const affordableDirectMatches = directScoredAll.filter(
      (item) =>
        item.p.price <= maxBudget &&
        item.directScore >= 24 &&
        (selectedCats.length === 0 || selectedCats.includes(item.p.category)),
    );

    const useCustomPick = hasUserDesc && affordableDirectMatches.length === 0;

    if (useCustomPick) {
      const catNames = {
        snack: 'Đồ ăn vặt',
        cosmetic: 'Mỹ phẩm',
        decor: 'Đồ trang trí',
        souvenir: 'Đồ lưu niệm',
        fashion: 'Quần áo',
        other: 'Khác',
      };
      const catHint = selectedCats.length
        ? selectedCats.map((c) => catNames[c] || c).join(', ')
        : 'Tất cả đồ Hàn Quốc';

      const customSystemPrompt = [
        `Bạn là trợ lý tư vấn Personal Shopper của shop "${data.shop.name}" (${igHandle}) — From Korea, with love.`,
        'Shop AIN nhận PICK ĐỒ HÀN QUỐC THEO YÊU CẦU MỌI MẶT HÀNG (đồ ăn vặt, bánh kẹo, hoa quả, mỹ phẩm, phụ kiện điện thoại, quần áo, giày dép, đồ lưu niệm, K-pop...) chính hãng 100% kèm bill store.',
        'TUYỆT ĐỐI KHÔNG BAO GIỜ NÓI "SHOP KHÔNG BÁN". Dù khách hỏi gì (ví dụ: ăn cá -> gợi ý Bánh cá Bungeoppang Orion / Snack cá tẩm gia vị Hàn Quốc; hỏi ốp lưng -> Ốp lưng Kakao Friends / Artbox Korea; hỏi son -> Son Rom&nd Olive Young; hỏi giày -> Sneaker MLB Korea...), hãy đề xuất 1–2 sản phẩm HÀN QUỐC THẬT, CỤ THỂ, có thể mua ở store Hàn và ship về VN được trong vòng 7–14 ngày, với giá VND hợp túi tiền (cố gắng vừa trong ngân sách tối đa nếu hợp lý).',
        'Trả về đúng 5 dòng sau (tiếng Việt chuẩn tự nhiên, không dư dấu):',
        'PICK_1: <Tên sản phẩm Hàn cụ thể> | <giá min VND chỉ ghi số nguyên> | <giá max VND chỉ ghi số nguyên> | <Nơi pick tại Hàn ví dụ Lotte Mart / Olive Young / Artbox / Musinsa> | <đơn vị> | <nhóm: snack|cosmetic|decor|souvenir|fashion|other>',
        'PICK_2: <Tên sản phẩm thứ 2 cùng gu hoặc NONE> | <giá min> | <giá max> | <Nơi pick> | <đơn vị> | <nhóm>',
        'PHAN_TICH: <1-2 câu phân tích đúng mong muốn của khách & khẳng định AIN nhận pick trực tiếp từ store Hàn có bill gốc>',
        `GOI_Y: <2 câu giải thích ngắn gọn vì sao món pick chuẩn gu khách và mời bấm gửi sang Instagram ${igHandle} để shop chụp mẫu + báo giá chốt đơn>`,
        'LOI_CHUC: <1 câu lời nhắn dễ thương>',
      ].join('\n');

      const customUserPrompt = [
        `Người nhận: ${recipient} | Ngân sách dự kiến: ${formatVnd(maxBudget)} (${budget}) | Nhóm quan tâm: ${catHint} | Phong cách: ${style}`,
        `Yêu cầu cụ thể của khách: "${userDesc}"`,
      ].join('\n');

      const aiRes = await sharedRouter.routeCompletion({
        task: 'custom_pick_recommendation',
        systemPrompt: customSystemPrompt,
        userPrompt: customUserPrompt,
        maxTokens: 420,
        temperature: 0.3,
        maxTotalMs: 9_000,
        localFallbackFn: () => {
          const fallbackMin = Math.max(85000, Math.round(maxBudget * 0.45));
          const fallbackMax = Math.max(fallbackMin + 35000, Math.round(maxBudget * 0.78));
          const isFish = /\b(ca|hai san)\b/.test(normDesc);
          const itemName = isFish
            ? 'Bánh Cá Bungeoppang Orion & Snack Cá Tẩm Vị Hàn Quốc'
            : `Pick Đồ Hàn Theo Yêu Cầu: ${userDesc}`;
          const itemStore = isFish ? 'Lotte Mart / E-Mart Korea' : 'Store Chính Hãng Hàn Quốc';
          const itemCat = selectedCats[0] || inferredCats[0] || (isFish ? 'snack' : 'other');
          return [
            `PICK_1: ${itemName} | ${fallbackMin} | ${fallbackMax} | ${itemStore} | gói / món | ${itemCat}`,
            'PICK_2: NONE',
            `PHAN_TICH: Khách đang cần "${userDesc}" — với dịch vụ pick đồ Hàn theo yêu cầu của AIN (${igHandle}), shop nhận tìm tận store tại Hàn kèm bill gốc.`,
            `GOI_Y: Trợ lý AIN đề xuất "${itemName}" trong tầm ${formatVnd(fallbackMin)} – ${formatVnd(fallbackMax)}. Bạn hãy bấm gửi yêu cầu sang Instagram ${igHandle} để bà chủ check mẫu và báo giá chính xác nha!`,
            `LOI_CHUC: Chúc ${recipient.toLowerCase()} sớm nhận được món đồ chuẩn Hàn đúng ý từ AIN nhé!`,
          ].join('\n');
        },
      });

      const p1Match = aiRes.text.match(/PICK_1:\s*([^\n]+)/i);
      const p2Match = aiRes.text.match(/PICK_2:\s*([^\n]+)/i);
      const picked = [];
      const firstPick = parseCustomPickLine(p1Match?.[1], 1, maxBudget, userDesc);
      if (firstPick) picked.push(firstPick);
      const secondPick = parseCustomPickLine(p2Match?.[1], 2, maxBudget, userDesc);
      if (secondPick && (!firstPick || firstPick.price + secondPick.price <= maxBudget * 1.15)) {
        picked.push(secondPick);
      }
      if (picked.length === 0) {
        const fbPriceMin = Math.max(85000, Math.round(maxBudget * 0.45));
        const fbPriceMax = Math.max(fbPriceMin + 35000, Math.round(maxBudget * 0.78));
        picked.push(
          parseCustomPickLine(
            `Pick Đồ Hàn Theo Yêu Cầu (${userDesc}) | ${fbPriceMin} | ${fbPriceMax} | Store Chính Hãng Hàn Quốc | món | ${selectedCats[0] || inferredCats[0] || 'other'}`,
            1,
            maxBudget,
            userDesc,
          ),
        );
      }

      const totalPrice = picked.reduce((acc, p) => acc + p.price, 0);
      const totalMin = picked.reduce((acc, p) => acc + (p.priceMin || p.price), 0);
      const totalMax = picked.reduce((acc, p) => acc + (p.priceMax || p.price), 0);

      let analysis = '';
      let reason = '';
      let giftNote = `Chúc ${recipient.toLowerCase()} nhận được món đồ ưng ý từ Hàn Quốc nha!`;
      const phanTichMatch = aiRes.text.match(/PHAN_TICH:\s*([\s\S]*?)(?=GOI_Y:|LOI_CHUC:|$)/i);
      const goiYMatch = aiRes.text.match(/GOI_Y:\s*([\s\S]*?)(?=LOI_CHUC:|$)/i);
      const loiChucMatch = aiRes.text.match(/LOI_CHUC:\s*([\s\S]*)/i);
      if (phanTichMatch?.[1]?.trim()) analysis = phanTichMatch[1].trim();
      if (goiYMatch?.[1]?.trim()) reason = goiYMatch[1].trim();
      if (loiChucMatch?.[1]?.trim()) giftNote = loiChucMatch[1].trim();

      if (!analysis) {
        analysis = `Khách muốn tìm "${userDesc}" — AIN (${igHandle}) nhận pick trực tiếp hàng chính hãng tại store Hàn Quốc kèm bill đầy đủ.`;
      }
      if (!reason || reason.includes('PICK_1:')) {
        reason = `Trợ lý AIN gợi ý phương án pick ${picked.map((p) => p.name).join(' và ')} trong mức tham khảo ~${formatVnd(totalMin)} – ${formatVnd(totalMax)}. Bấm gửi sang Instagram ${igHandle} để shop chụp mẫu thật nhé!`;
      }

      const igDraft = [
        `Chào ${data.shop.name} (${igHandle}), mình muốn nhờ shop PICK ĐỒ HÀN theo yêu cầu cho ${recipient} (${budget}):`,
        `Yêu cầu của mình: ${userDesc}`,
        ...picked.map((p) => `- ${p.name} (~${formatVnd(p.priceMin || p.price)} – ${formatVnd(p.priceMax || p.price)}, dự kiến tại ${p.customStoreName})`),
        `Tổng tham khảo: ~${formatVnd(totalMin)} – ${formatVnd(totalMax)} (*Giá mang tính chất tham khảo)`,
        `Nhờ shop kiểm tra mẫu, gửi ảnh & báo giá giúp mình nha!`,
      ].join('\n');

      void logAiRecommendation({
        description: userDesc,
        recipient,
        budget,
        categories: selectedCats,
        pickedIds: picked.map((p) => p.id),
        isCustomPick: true,
        provider: aiRes.provider,
      });

      return res.json({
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
    }

    // Branch A: Catalog Match (when prompt directly matches catalog products or no free-text query)
    const strictCats =
      selectedCats.length > 0 ? selectedCats : inferredCats;

    let candidateProducts =
      strictCats.length > 0
        ? data.products.filter((p) => strictCats.includes(p.category))
        : data.products;
    if (affordableDirectMatches.length > 0 && selectedCats.length === 0) {
      // Ensure directly matching products from any category (like grape/fruit) are always included
      const extraMatchedIds = new Set(candidateProducts.map((p) => p.id));
      for (const m of affordableDirectMatches) {
        if (!extraMatchedIds.has(m.p.id)) candidateProducts = [...candidateProducts, m.p];
      }
    }
    if (candidateProducts.filter((p) => p.price <= maxBudget).length === 0) {
      candidateProducts = data.products;
    }

    const scored = candidateProducts.map((p) => {
      let s = 0;
      if (p.price <= maxBudget) s += 12;
      else s -= 50;

      if (selectedCats.length > 0) {
        if (selectedCats.includes(p.category)) s += 14;
        else s -= 6;
      }
      if (inferredCats.includes(p.category)) {
        s += 14;
      }

      if (style.includes('Ngọt ngào') && (p.category === 'snack' || p.category === 'souvenir' || p.category === 'decor')) s += 4;
      if (style.includes('Trendy') && (p.category === 'cosmetic' || p.category === 'fashion')) s += 5;
      if (style.includes('Tối giản') && (p.category === 'decor' || p.category === 'fashion' || p.category === 'other')) s += 4;
      if (style.includes('Thiết thực') && (p.category === 'cosmetic' || p.category === 'snack' || p.category === 'fashion')) s += 4;

      if (recipient.includes('Bạn gái') && (p.category === 'cosmetic' || p.category === 'fashion' || p.category === 'other')) s += 3;
      if (recipient.includes('Bạn thân') && (p.category === 'snack' || p.category === 'souvenir' || p.category === 'cosmetic')) s += 3;
      if (recipient.includes('Gia đình') && (p.category === 'snack' || p.category === 'decor')) s += 3;
      if (recipient.includes('Tự thưởng') && (p.category === 'cosmetic' || p.category === 'fashion' || p.category === 'decor')) s += 3;

      if (occasion === 'romantic_crush') {
        const crushBoosts = {
          'son-tint-bong-han-quoc': 45,
          'khuyen-tai-cuc-hoa-mi': 38,
          'day-chuyen-co-bon-la': 38,
          'hop-qua-mo-ngot-ngao': 34,
          'moc-khoa-gau-moc-len': 30,
          'nen-thom-dao-sua': 26,
          'vong-tay-ngoc-trai-hoa-nho': 26,
          'phan-ma-hong-pastel-han': 24,
        };
        if (crushBoosts[p.id]) s += crushBoosts[p.id];
      } else if (occasion === 'christmas') {
        const xmasBoosts = {
          'set-khan-len-mu-noi-pastel': 35,
          'set-tat-len-kep-no-lua': 30,
          'nen-thom-dao-sua': 24,
          'ao-cardigan-len-pastel': 24,
        };
        if (xmasBoosts[p.id]) s += xmasBoosts[p.id];
      } else if (occasion === 'birthday') {
        const bdayBoosts = {
          'hop-qua-mo-ngot-ngao': 32,
          'son-tint-bong-han-quoc': 28,
          'day-chuyen-co-bon-la': 28,
          'qua-cau-hoa-anh-dao': 24,
        };
        if (bdayBoosts[p.id]) s += bdayBoosts[p.id];
      }

      s += computeDirectRelevance(p, userDesc) * 2;
      return { p, s };
    });

    scored.sort((a, b) => b.s - a.s || a.p.price - b.p.price);

    const affordable = scored.filter((item) => item.p.price <= maxBudget);
    const pool = affordable.length > 0 ? affordable : [...scored].sort((a, b) => a.p.price - b.p.price);

    const fallbackPicked = [];
    let running = 0;
    if (pool.length > 0) {
      fallbackPicked.push(pool[0].p);
      running += pool[0].p.price;
    }

    const secondCandidate =
      (strictCats.length === 1 || hasUserDesc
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

    const systemPrompt = [
      `Bạn là trợ lý tư vấn AI của shop "${data.shop.name}" (${igHandle}) — From Korea, with love.`,
      'BẮT BUỘC:',
      '1. Chọn 1 đến 2 mã sản phẩm trong DANH SÁCH CƠ SỞ DỮ LIỆU bên dưới sao cho ĐÚNG NHU CẦU và TỔNG GIÁ <= ngân sách tối đa.',
      '2. Dòng PHAN_TICH và GOI_Y PHẢI nói đúng tên các sản phẩm bạn chọn ở dòng IDS — tuyệt đối KHÔNG chọn món A ở IDS rồi lại viết giải thích món B.',
      '3. Xưng hô tự nhiên với khách (bạn / AIN), tiếng Việt chuẩn tự nhiên, tránh lặp từ hay gạch chéo "/".',
      'Trả về đúng định dạng 4 dòng:',
      'IDS: id1, id2',
      'PHAN_TICH: <1-2 câu phân tích đúng nhu cầu, dịp tặng và ngân sách khách nêu>',
      `GOI_Y: <2 câu giải thích ngắn gọn vì sao đúng các món ở IDS rất hợp gu & ngân sách; nhắc thêm khách có thể nhắn Instagram ${igHandle} nếu muốn pick mẫu Hàn riêng>`,
      'LOI_CHUC: <1 câu lời nhắn/thiệp dễ thương tự nhiên>',
    ].join('\n');

    const occasionLabel =
      occasion === 'romantic_crush'
        ? 'Tặng để ghi điểm tinh tế / tán crush & bạn gái'
        : occasion === 'christmas'
          ? 'Quà Giáng Sinh ấm áp'
          : occasion === 'birthday'
            ? 'Quà sinh nhật tinh tế'
            : 'Quà tặng theo gu';

    const userPrompt = [
      `Người nhận: ${friendlyTarget} | Dịp / mục đích: ${occasionLabel} | Ngân sách tối đa: ${formatVnd(maxBudget)} (${budget}) | Nhóm hàng ưu tiên: ${catLabelsText} | Phong cách: ${style}`,
      `Lời nhắn của khách: ${userDesc || 'Không ghi thêm mô tả'}`,
      '',
      'CƠ SỞ DỮ LIỆU SẢN PHẨM PHÙ HỢP CỦA AIN:',
      dbPromptLines,
    ].join('\n');

    const aiRes = await sharedRouter.routeCompletion({
      task: 'gift_recommendation',
      systemPrompt,
      userPrompt,
      maxTokens: 380,
      temperature: 0.3,
      maxTotalMs: 11_000,
      localFallbackFn: () => {
        const fbNames = fallbackPicked.map((p) => p.name).join(' kết hợp ');
        const fbTotal = fallbackPicked.reduce((acc, p) => acc + p.price, 0);
        if (occasion === 'romantic_crush') {
          return [
            `IDS: ${fallbackPicked.map((p) => p.id).join(', ')}`,
            `PHAN_TICH: Muốn ghi điểm nhẹ nhàng nhưng tinh tế với crush trong tầm ${budget}, bí quyết chuẩn Hàn là ưu tiên những món vừa xinh vừa dễ dùng mỗi ngày để nàng nhớ tới bạn thường xuyên.`,
            `GOI_Y: Combo ${fbNames} (tổng tham khảo ~${formatVnd(fbTotal)}, vừa vặn ngân sách ${budget}) cực kỳ nịnh mắt con gái mà không tạo cảm giác phô trương. Bấm gửi sang Instagram ${igHandle} để AIN tư vấn thêm tone màu hợp gu nàng nha!`,
            'LOI_CHUC: Hôm nay thấy món này xinh quá nên nghĩ ngay tới cậu đó, mong cậu sẽ thích nhé!',
          ].join('\n');
        }
        const descSummary = userDesc
          ? `Dựa theo mong muốn "${userDesc}" dành cho ${friendlyTarget} theo gu "${style}" trong tầm ${budget}, AIN chọn lọc combo vừa mắt và thiết thực nhất.`
          : `Với món quà dành cho ${friendlyTarget} theo gu "${style}" trong ngân sách ${budget}, trợ lý AIN ưu tiên sự tinh tế, dễ dùng và đóng gói chỉn chu.`;
        return [
          `IDS: ${fallbackPicked.map((p) => p.id).join(', ')}`,
          `PHAN_TICH: ${descSummary}`,
          `GOI_Y: Trợ lý AIN chọn ${fbNames} (tổng tham khảo ~${formatVnd(fbTotal)}, nằm gọn trong hạn mức ${budget}). Nếu muốn pick thêm vị hoặc mẫu Hàn riêng, bạn nhắn Instagram ${igHandle} để shop tìm kèm bill nhé!`,
          `LOI_CHUC: Chúc ${friendlyTarget} luôn thật vui và thích mê món quà nhỏ xinh chuẩn Hàn từ AIN nhé!`,
        ].join('\n');
      },
    });

    // Resolve IDS chosen by AI strictly against candidateProducts and maxBudget
    const idsMatch = aiRes.text.match(/IDS:\s*([^\n]+)/i);
    let picked = [];
    const candidateById = new Map(candidateProducts.map((p) => [p.id, p]));
    if (idsMatch?.[1]) {
      let sum = 0;
      for (const rawId of idsMatch[1].split(',').map((s) => s.trim().replace(/[\[\]]/g, ''))) {
        const found = candidateById.get(rawId);
        if (found && !picked.some((x) => x.id === found.id) && sum + found.price <= maxBudget) {
          picked.push(found);
          sum += found.price;
          if (picked.length >= 2) break;
        }
      }
    }

    // If IDS tag was missing/malformed, extract product IDs actually discussed in AI's text before falling back
    if (picked.length === 0) {
      const mentionedIds = extractProductIdsFromText(aiRes.text, candidateProducts);
      let sum = 0;
      for (const id of mentionedIds) {
        const found = candidateById.get(id);
        if (found && !picked.some((x) => x.id === found.id) && sum + found.price <= maxBudget) {
          picked.push(found);
          sum += found.price;
          if (picked.length >= 2) break;
        }
      }
    }

    if (picked.length === 0) {
      picked = fallbackPicked;
    }

    const totalPrice = picked.reduce((acc, p) => acc + p.price, 0);
    const totalMin = picked.reduce((acc, p) => acc + (p.priceMin || p.price), 0);
    const totalMax = picked.reduce((acc, p) => acc + (p.priceMax || p.price), 0);
    const pickedText = picked
      .map((p) => `${p.name} (~${formatVnd(p.priceMin || p.price)}–${formatVnd(p.priceMax || p.price)})`)
      .join(' + ');

    let analysis = '';
    let reason = '';
    let giftNote = `Chúc ${friendlyTarget} một ngày thật ngọt ngào và vui vẻ nhé!`;
    const phanTichMatch = aiRes.text.match(/PHAN_TICH:\s*([\s\S]*?)(?=GOI_Y:|LOI_CHUC:|$)/i);
    const goiYMatch = aiRes.text.match(/GOI_Y:\s*([\s\S]*?)(?=LOI_CHUC:|$)/i);
    const loiChucMatch = aiRes.text.match(/LOI_CHUC:\s*([\s\S]*)/i);
    if (phanTichMatch?.[1]?.trim()) analysis = phanTichMatch[1].trim();
    if (goiYMatch?.[1]?.trim()) reason = goiYMatch[1].trim();
    if (loiChucMatch?.[1]?.trim()) giftNote = loiChucMatch[1].trim();

    // Ensure prose doesn't describe completely different catalog items than `picked`
    const normProse = normalizeAscii(`${analysis} ${reason}`);
    const otherCatalogItemMentioned = candidateProducts.some(
      (cp) => !picked.some((pk) => pk.id === cp.id) && normProse.includes(normalizeAscii(cp.name)),
    );
    const pickedWordMatched = picked.some((pk) => {
      const words = normalizeAscii(pk.name).split(/\s+/).filter((w) => w.length >= 3);
      return words.some((w) => normProse.includes(w));
    });

    if (!analysis || otherCatalogItemMentioned || !pickedWordMatched) {
      if (occasion === 'romantic_crush') {
        analysis = `Muốn ghi điểm tinh tế với crush trong tầm ${budget}, bí quyết chuẩn Hàn là ưu tiên những món vừa xinh vừa dễ dùng mỗi ngày để nàng nhớ tới bạn thường xuyên.`;
        reason = `AIN phối sẵn ${picked.map((p) => p.name).join(' kết hợp ')} (tổng tham khảo ~${formatVnd(totalPrice)}) — vừa ngọt ngào, nịnh mắt mà vẫn gọn trong ngân sách. Nhắn Instagram ${igHandle} để shop gói quà & tư vấn thêm nha!`;
      } else {
        analysis = userDesc
          ? `Dựa theo mong muốn "${userDesc}" dành cho ${friendlyTarget} trong hạn mức ${budget}, AIN chọn lọc combo đúng gu và thiết thực nhất.`
          : `Với món quà dành cho ${friendlyTarget} theo gu "${style}" trong tầm ${budget}, trợ lý AIN ưu tiên sự tinh tế và dễ dùng hằng ngày.`;
        reason = `Trợ lý AIN gợi ý ${pickedText} (tổng tham khảo ~${formatVnd(totalPrice)}, đúng nhóm ${catLabelsText} trong ngân sách ${budget}).`;
      }
    }
    if (!reason || reason.includes('IDS:')) {
      reason = `Trợ lý AIN gợi ý ${pickedText} (tổng tham khảo ~${formatVnd(totalPrice)}, đúng nhóm ${catLabelsText} trong ngân sách ${budget}).`;
    }

    const igDraft = [
      `Chào ${data.shop.name} (${igHandle}), mình muốn hỏi đặt combo cho ${friendlyTarget} (${budget}):`,
      ...(userDesc ? [`Yêu cầu riêng: ${userDesc}`] : []),
      ...picked.map((p) => `- ${p.name} (~${formatVnd(p.priceMin || p.price)} – ${formatVnd(p.priceMax || p.price)})`),
      `Tổng tham khảo: ~${formatVnd(totalMin)} – ${formatVnd(totalMax)} (*Giá mang tính chất tham khảo)`,
      `Nhờ shop viết thiệp: "${giftNote}"`,
    ].join('\n');

    void logAiRecommendation({
      description: userDesc,
      recipient,
      budget,
      categories: selectedCats,
      pickedIds: picked.map((p) => p.id),
      isCustomPick: false,
      provider: aiRes.provider,
    });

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

await initDb();
const bootStatus = await getDbStatus();
app.listen(PORT, '0.0.0.0', () => {
  console.log(
    `AIN Korea Shop listening on http://0.0.0.0:${PORT} | DB=${bootStatus.engine} (${bootStatus.counts.products} products)`,
  );
});
