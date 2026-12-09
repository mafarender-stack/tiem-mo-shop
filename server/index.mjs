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

    const scored = data.products.map((p) => {
      let s = 0;
      if (p.price <= maxBudget) s += 8;
      else s -= 20;

      if (selectedCats.length > 0) {
        if (selectedCats.includes(p.category)) s += 10;
        else s -= 4;
      }

      if (style.includes('Ngọt ngào') && (p.category === 'snack' || p.category === 'souvenir' || p.category === 'decor')) s += 5;
      if (style.includes('Trendy') && (p.category === 'cosmetic' || p.category === 'fashion')) s += 6;
      if (style.includes('Tối giản') && (p.category === 'decor' || p.category === 'fashion' || p.category === 'other')) s += 5;
      if (style.includes('Thiết thực') && (p.category === 'cosmetic' || p.category === 'snack' || p.category === 'fashion')) s += 5;

      if (recipient.includes('Bạn gái') && (p.category === 'cosmetic' || p.category === 'fashion' || p.category === 'other')) s += 4;
      if (recipient.includes('Bạn thân') && (p.category === 'snack' || p.category === 'souvenir' || p.category === 'cosmetic')) s += 4;
      if (recipient.includes('Gia đình') && (p.category === 'snack' || p.category === 'decor')) s += 4;
      if (recipient.includes('Tự thưởng') && (p.category === 'cosmetic' || p.category === 'fashion' || p.category === 'decor')) s += 4;

      if (userDesc) {
        const normDesc = normalizeAscii(userDesc);
        const hay = normalizeAscii(`${p.name} ${p.shortDesc} ${p.description} ${(p.tags || []).join(' ')}`);
        for (const w of normDesc.split(/\s+/).filter((x) => x.length >= 2)) {
          if (hay.includes(w)) s += 5;
        }
      }
      return { p, s };
    });

    scored.sort((a, b) => b.s - a.s || b.p.price - a.p.price);

    const affordable = scored.filter((item) => item.p.price <= maxBudget);
    const pool = affordable.length > 0 ? affordable : [...scored].sort((a, b) => a.p.price - b.p.price);

    const picked = [];
    let running = 0;
    if (pool.length > 0) {
      picked.push(pool[0].p);
      running += pool[0].p.price;
    }

    // Try adding a second complementary item that fits strictly inside maxBudget
    const secondCandidate =
      pool.find(
        (item) =>
          item.p.id !== picked[0]?.id &&
          item.p.category !== picked[0]?.category &&
          running + item.p.price <= maxBudget,
      ) ||
      pool.find(
        (item) => item.p.id !== picked[0]?.id && running + item.p.price <= maxBudget,
      );

    if (secondCandidate) {
      picked.push(secondCandidate.p);
      running += secondCandidate.p.price;
    }

    const totalPrice = picked.reduce((acc, p) => acc + p.price, 0);
    const totalMin = picked.reduce((acc, p) => acc + (p.priceMin || p.price), 0);
    const totalMax = picked.reduce((acc, p) => acc + (p.priceMax || p.price), 0);
    const pickedText = picked.map((p) => `${p.name} (~${formatVnd(p.priceMin || p.price)}–${formatVnd(p.priceMax || p.price)})`).join(' + ');
    const catNames = {
      snack: 'Đồ ăn vặt',
      cosmetic: 'Mỹ phẩm',
      decor: 'Đồ trang trí',
      souvenir: 'Đồ lưu niệm',
      fashion: 'Quần áo',
      other: 'Khác',
    };
    const catLabelsText = selectedCats.length ? selectedCats.map((c) => catNames[c] || c).join(', ') : 'Tất cả nhóm hàng';

    const systemPrompt = [
      `Bạn là chuyên viên AI của shop "${data.shop.name}" (${data.shop.handle || '@rookie_club26'}) — From Korea, with love.`,
      'Nhiệm vụ: Phân tích yêu cầu của khách (đối tượng, ngân sách, mặt hàng quan tâm, mô tả riêng) rồi giải thích combo đã chọn.',
      'Trả về đúng 3 dòng:',
      'PHAN_TICH: <1-2 câu phân tích ngắn gọn gu, nhu cầu và ngân sách khách đã mô tả>',
      'GOI_Y: <2 câu giải thích vì sao các món được chọn rất hợp lý và đúng ngân sách>',
      'LOI_CHUC: <1 câu chúc viết thiệp dễ thương>',
    ].join('\n');

    const userPrompt = [
      `Người nhận: ${recipient} | Ngân sách tối đa: ${formatVnd(maxBudget)} (${budget}) | Mặt hàng: ${catLabelsText} | Phong cách: ${style}`,
      `Mô tả của khách: ${userDesc || 'Không ghi thêm mô tả'}`,
      `Combo phù hợp ngân sách đã chọn: ${pickedText} (Tổng ước tính: ${formatVnd(totalPrice)})`,
    ].join('\n');

    const aiRes = await sharedRouter.routeCompletion({
      task: 'gift_recommendation',
      systemPrompt,
      userPrompt,
      maxTokens: 360,
      temperature: 0.4,
      localFallbackFn: () => {
        const descSummary = userDesc
          ? `Dựa theo mô tả "${userDesc}" và nhóm ${catLabelsText} trong tầm ${budget} (tối đa ${formatVnd(maxBudget)}), AI ưu tiên món đúng gu và chuẩn giá.`
          : `Với người nhận là ${recipient}, nhóm ${catLabelsText} theo gu "${style}" và mức ${budget}, AI ưu tiên món dễ dùng, gói đẹp và vừa túi tiền.`;
        return [
          `PHAN_TICH: ${descSummary}`,
          `GOI_Y: AIN đã lọc chọn ${pickedText} (tổng tạm tính ${formatVnd(totalPrice)}, hoàn toàn nằm gọn trong ngân sách ${budget}). Toàn bộ hàng cam kết chính hãng 100% và kèm ảnh bill store khi giao!`,
          `LOI_CHUC: Chúc ${recipient.toLowerCase()} luôn rạng rỡ, vui vẻ và thích mê món quà nhỏ xinh chuẩn Hàn này nhé!`,
        ].join('\n');
      },
    });

    let analysis = '';
    let reason = aiRes.text;
    let giftNote = `Chúc ${recipient.toLowerCase()} một ngày thật ngọt ngào và ấm áp nhé!`;
    const phanTichMatch = aiRes.text.match(/PHAN_TICH:\s*([\s\S]*?)(?=GOI_Y:|LOI_CHUC:|$)/i);
    const goiYMatch = aiRes.text.match(/GOI_Y:\s*([\s\S]*?)(?=LOI_CHUC:|$)/i);
    const loiChucMatch = aiRes.text.match(/LOI_CHUC:\s*([\s\S]*)/i);
    if (phanTichMatch?.[1]?.trim()) analysis = phanTichMatch[1].trim();
    if (goiYMatch?.[1]?.trim()) reason = goiYMatch[1].trim();
    if (loiChucMatch?.[1]?.trim()) giftNote = loiChucMatch[1].trim();
    if (!analysis) {
      analysis = userDesc
        ? `Phân tích từ mô tả "${userDesc}": ưu tiên ${catLabelsText} trong hạn mức ${budget}.`
        : `Phù hợp tặng ${recipient} theo gu "${style}" và ngân sách ${budget}.`;
    }

    const igHandle = data.shop.handle || `@${data.shop.instagramHandle || 'rookie_club26'}`;
    const igDraft = [
      `Chào ${data.shop.name} (${igHandle}), mình muốn hỏi đặt combo quà cho ${recipient} (${budget}):`,
      ...(userDesc ? [`Yêu cầu riêng: ${userDesc}`] : []),
      ...picked.map((p) => `- ${p.name} (~${formatVnd(p.priceMin || p.price)} – ${formatVnd(p.priceMax || p.price)})`),
      `Tổng tham khảo: ~${formatVnd(totalMin)} – ${formatVnd(totalMax)} (*Giá mang tính chất tham khảo)`,
      `Nhờ shop viết thiệp: "${giftNote}"`,
    ].join('\n');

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
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Tiem Mo Shop listening on http://0.0.0.0:${PORT}`);
});
