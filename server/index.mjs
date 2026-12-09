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
    const { name, tagline, zaloPhone, zaloDisplay, hours, location } = req.body || {};

    if (typeof name === 'string' && name.trim()) {
      data.shop.name = name.trim().slice(0, 60);
    }
    if (typeof tagline === 'string' && tagline.trim()) {
      data.shop.tagline = tagline.trim().slice(0, 120);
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
      '1. Chỉ tư vấn các sản phẩm có trong danh mục bên dưới với đúng mệnh giá VND; nếu khách hỏi pick món Hàn riêng thì hướng dẫn bấm "Chuyển sang Zalo" để shop tìm mẫu, gửi ảnh bill store và báo giá.',
      '2. Shop KHÔNG thanh toán trên web mà đặt mua trực tiếp qua Zalo; hàng pick từ Hàn về sau 7–14 ngày kể từ Thứ 2 tiếp theo, hỗ trợ ảnh bill store gốc.',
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
    const { recipient = 'Bạn gái', budget = '200k – 400k', style = 'Ngọt ngào dễ thương', note = '' } =
      req.body || {};
    const data = loadShopData();

    const maxBudget =
      budget.includes('200k') && budget.includes('Dưới')
        ? 220000
        : budget.includes('400k – 700k')
          ? 700000
          : 420000;

    // Score products deterministically first to guarantee exact budget & vibe fit
    const scored = data.products.map((p) => {
      let s = 0;
      if (p.price <= maxBudget) s += 5;
      else s -= 8;

      if (style.includes('Tươi ngon') && p.category === 'fruit') s += 7;
      if (style.includes('Tinh tế') && (p.category === 'jewelry' || p.id === 'nen-thom-dao-sua')) s += 7;
      if (style.includes('Ngọt ngào') && (p.category === 'souvenir' || p.category === 'combo' || p.id === 'hop-dau-tay-da-lat')) s += 6;

      if (recipient.includes('Gia đình') && p.category === 'fruit') s += 6;
      if (recipient.includes('Bạn gái') && (p.category === 'jewelry' || p.category === 'combo' || p.id === 'qua-cau-hoa-anh-dao')) s += 5;
      if (recipient.includes('Bạn thân') && (p.category === 'souvenir' || p.category === 'combo')) s += 5;
      if (recipient.includes('Tự thưởng') && (p.id === 'nen-thom-dao-sua' || p.id === 'hop-cherry-do-nhap-khau' || p.id === 'ly-su-tho-kem')) s += 5;

      if (note) {
        const lowNote = String(note).toLowerCase();
        const hay = `${p.name} ${p.shortDesc} ${(p.tags || []).join(' ')}`.toLowerCase();
        for (const w of lowNote.split(/\s+/).filter((x) => x.length >= 2)) {
          if (hay.includes(w)) s += 4;
        }
      }
      return { p, s };
    });

    scored.sort((a, b) => b.s - a.s || a.p.price - b.p.price);

    const picked = [];
    let running = 0;
    for (const item of scored) {
      if (picked.length >= 2) break;
      if (running + item.p.price <= maxBudget + 30000 || picked.length === 0) {
        picked.push(item.p);
        running += item.p.price;
      }
    }

    const totalPrice = picked.reduce((acc, p) => acc + p.price, 0);
    const pickedText = picked.map((p) => `${p.name} (${formatVnd(p.price)})`).join(' + ');

    const systemPrompt = [
      `Bạn là trợ lý AI của shop "${data.shop.name}" (${data.shop.handle || '@rookie_club26'}) — From Korea, with love.`,
      'Hãy viết 1 lời tư vấn combo ngắn gọn (2-3 câu tiếng Việt dễ thương) lý giải vì sao các món được chọn rất hợp với người nhận, và 1 câu lời chúc ghi thiệp ngắn gọn.',
      'Trả về đúng định dạng 2 dòng:',
      'GOI_Y: <2-3 câu tư vấn>',
      'LOI_CHUC: <1 câu chúc viết thiệp>',
    ].join('\n');

    const userPrompt = `Người nhận: ${recipient} | Ngân sách: ${budget} | Phong cách: ${style} | Ghi chú: ${note || 'Không có'}\nCombo đã chọn: ${pickedText} (Tổng ${formatVnd(totalPrice)})`;

    const aiRes = await sharedRouter.routeCompletion({
      task: 'gift_recommendation',
      systemPrompt,
      userPrompt,
      maxTokens: 280,
      temperature: 0.4,
      localFallbackFn: () =>
        `GOI_Y: Bé Mơ đã chọn ${pickedText} với tổng ${formatVnd(totalPrice)} vì vừa đúng gu "${style}" lại rất vừa vặn để tặng ${recipient}. Mọi món đều được gói hộp xinh trước khi gửi!\nLOI_CHUC: Chúc ${recipient.toLowerCase()} một ngày thật nhiều niềm vui ngọt ngào và những điều dịu dàng nhất nhé.`,
    });

    let reason = aiRes.text;
    let giftNote = `Chúc ${recipient.toLowerCase()} một ngày thật ngọt ngào và ấm áp nhé!`;
    const goiYMatch = aiRes.text.match(/GOI_Y:\s*([\s\S]*?)(?=LOI_CHUC:|$)/i);
    const loiChucMatch = aiRes.text.match(/LOI_CHUC:\s*([\s\S]*)/i);
    if (goiYMatch && goiYMatch[1].trim()) reason = goiYMatch[1].trim();
    if (loiChucMatch && loiChucMatch[1].trim()) giftNote = loiChucMatch[1].trim();

    const zaloDraft = [
      `Chào ${data.shop.name}, mình muốn hỏi đặt combo quà cho ${recipient}:`,
      ...picked.map((p) => `- ${p.name} (${formatVnd(p.price)})`),
      `Tổng tạm tính: ${formatVnd(totalPrice)}`,
      `Nhờ shop viết thiệp: "${giftNote}"`,
    ].join('\n');

    res.json({
      ok: true,
      products: picked,
      productIds: picked.map((p) => p.id),
      totalPrice,
      reply: reason,
      giftNote,
      zaloDraft,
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
