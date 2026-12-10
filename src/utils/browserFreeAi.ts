import type { InquiryItem, Product } from '../types';
import { formatVnd } from './instagram';

const PII_EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;
const PII_PHONE_RE = /(?<!\d)(?:\+84|0)(?:[\s.-]?\d){8,9}(?!\d)/g;

function sanitizeUserText(text: string): string {
  return String(text || '')
    .replace(PII_EMAIL_RE, '[REDACTED_EMAIL]')
    .replace(PII_PHONE_RE, '[REDACTED_PHONE]')
    .trim();
}

function normalizeAscii(str: string): string {
  return String(str || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function extractMatchedProducts(replyText: string, products: Product[]): Product[] {
  const matched: Product[] = [];
  const bracketMatch = replyText.match(/\[PRODUCTS:\s*([^\]]+)\]/i);
  if (bracketMatch) {
    const tokens = bracketMatch[1]
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    for (const tok of tokens) {
      const exact = products.find((p) => p.id === tok);
      if (exact && !matched.some((m) => m.id === exact.id)) {
        matched.push(exact);
        continue;
      }
      const normTok = normalizeAscii(tok);
      const fuzzy = products.find(
        (p) =>
          normalizeAscii(p.id).includes(normTok) ||
          normalizeAscii(p.name).includes(normTok) ||
          normTok.includes(normalizeAscii(p.name)),
      );
      if (fuzzy && !matched.some((m) => m.id === fuzzy.id)) {
        matched.push(fuzzy);
      }
    }
  }

  const normReply = normalizeAscii(replyText);
  for (const p of products) {
    if (matched.length >= 3) break;
    if (normReply.includes(normalizeAscii(p.name)) && !matched.some((m) => m.id === p.id)) {
      matched.push(p);
    }
  }
  return matched;
}

function buildCatalogSnippet(products: Product[]): string {
  return products
    .map((p) => `- [${p.id}] ${p.name} | ${formatVnd(p.price)} / ${p.unit} | ${p.shortDesc}`)
    .join('\n');
}

export async function tryBrowserKeylessAiChat(params: {
  message: string;
  history: Array<{ role: string; text: string }>;
  products: Product[];
  cartItems?: InquiryItem[];
  shopName: string;
}): Promise<{ ok: true; reply: string; matchedProducts: Product[]; model: string } | null> {
  const { message, history, products, cartItems = [], shopName } = params;
  if (!products || products.length === 0) return null;

  const cleanMessage = sanitizeUserText(message);
  const historyLines = history
    .slice(-4)
    .map((m) => `${m.role === 'user' ? 'Khách' : 'AIN AI'}: ${sanitizeUserText(m.text).slice(0, 180)}`)
    .join('\n');

  const cartSummaryLines =
    cartItems.length > 0
      ? cartItems.map((i) => `- ${i.quantity}x ${i.product.name} (~${formatVnd(i.product.price * i.quantity)})`).join('\n')
      : 'Giỏ đang trống (0 món).';

  const systemPrompt = [
    `Bạn là trợ lý AI hóm hỉnh, dễ thương của shop "${shopName}" (@rookie_club26) — From Korea, with love.`,
    'Shop trưng bày đồ ăn vặt Hàn, mỹ phẩm, đồ trang trí, lưu niệm, quần áo và nhận pick đồ Hàn Quốc chính hãng 100% có bill store (về hàng 7–14 ngày từ Thứ 2).',
    'Quy tắc: 1) Nếu khách đùa hoặc hỏi món không bán (ví dụ nem, phở, xe máy...), hãy trả lời chéo hóm hỉnh, thật thà shop chỉ chuyên đồ Hàn và ghi [PRODUCTS: NONE]. 2) Biết nhìn GIỎ HÀNG để báo đúng món khách đang chọn & gợi ý phối thêm món chưa có. 3) Gợi ý đúng khoảng giá VND; trả lời 2-4 câu tiếng Việt tự nhiên; cuối câu thêm 1 dòng [PRODUCTS: id1, id2] hoặc [PRODUCTS: NONE].',
    '',
    'Giỏ hàng hiện tại của khách:',
    cartSummaryLines,
    '',
    'Danh mục sản phẩm:',
    buildCatalogSnippet(products),
  ].join('\n');

  const userPrompt = historyLines
    ? `Lịch sử gần đây:\n${historyLines}\n\nKhách hỏi: ${cleanMessage}`
    : cleanMessage;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const resp = await fetch('https://text.pollinations.ai/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: 'openai',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const rawText = String(data?.choices?.[0]?.message?.content || '').trim();
    if (rawText.length < 15) return null;

    const matchedProducts = extractMatchedProducts(rawText, products);
    const reply = rawText.replace(/\[PRODUCTS:\s*[^\]]*\]/gi, '').trim();
    const modelName = String(data?.model || 'pollinations/openai');
    return {
      ok: true,
      reply,
      matchedProducts,
      model: modelName,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function tryBrowserKeylessAiRecommend(params: {
  recipient: string;
  budget: string;
  style: string;
  categories?: string[];
  description?: string;
  note?: string;
  pickedProducts: Product[];
  totalPrice: number;
  shopName: string;
}): Promise<{ analysis: string; reply: string; giftNote: string; model: string } | null> {
  const {
    recipient,
    budget,
    style,
    categories = [],
    description = '',
    note = '',
    pickedProducts,
    totalPrice,
    shopName,
  } = params;
  if (!pickedProducts.length) return null;

  const userDesc = sanitizeUserText(description || note || '');
  const pickedText = pickedProducts
    .map((p) => `${p.name} (~${formatVnd(p.priceMin || p.price)}–${formatVnd(p.priceMax || p.price)})`)
    .join(' + ');

  const systemPrompt = [
    `Bạn là chuyên viên AI của shop "${shopName}" (@rookie_club26) — From Korea, with love.`,
    'Hãy phân tích ngắn gọn nhu cầu từ mô tả của khách và giải thích combo đã chọn bằng tiếng Việt dễ thương theo đúng 3 dòng:',
    'PHAN_TICH: <1-2 câu phân tích gu & ngân sách khách mô tả>',
    'GOI_Y: <2 câu giải thích vì sao các món hợp lý>',
    'LOI_CHUC: <1 câu chúc viết thiệp>',
  ].join('\n');

  const userPrompt = `Người nhận: ${sanitizeUserText(recipient)} | Ngân sách: ${budget} | Nhóm hàng: ${categories.join(', ') || 'Đa dạng'} | Phong cách: ${style} | Mô tả khách: ${userDesc || 'Không có'}\nCombo: ${pickedText} (Tổng tạm tính ${formatVnd(totalPrice)})`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const resp = await fetch('https://text.pollinations.ai/openai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        model: 'openai',
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPrompt },
        ],
      }),
    });
    if (!resp.ok) return null;
    const data = await resp.json();
    const text = String(data?.choices?.[0]?.message?.content || '').trim();
    if (text.length < 15) return null;

    const phanTichMatch = text.match(/PHAN_TICH:\s*([\s\S]*?)(?=GOI_Y:|LOI_CHUC:|$)/i);
    const goiYMatch = text.match(/GOI_Y:\s*([\s\S]*?)(?=LOI_CHUC:|$)/i);
    const loiChucMatch = text.match(/LOI_CHUC:\s*([\s\S]*)/i);
    if (!goiYMatch?.[1]?.trim()) return null;

    return {
      analysis:
        phanTichMatch?.[1]?.trim() ||
        (userDesc
          ? `Phân tích từ mô tả "${userDesc}": ưu tiên món đúng gu trong ngân sách ${budget}.`
          : `Phù hợp tặng ${recipient} theo gu "${style}" và ngân sách ${budget}.`),
      reply: goiYMatch[1].trim(),
      giftNote:
        loiChucMatch?.[1]?.trim() ||
        `Chúc ${recipient.toLowerCase()} một ngày thật ngọt ngào và ấm áp nhé!`,
      model: String(data?.model || 'pollinations/openai'),
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
