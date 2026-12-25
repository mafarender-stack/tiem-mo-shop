import QRCode from 'qrcode';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  authenticateAdmin,
  bulkUpdateProducts,
  changeAdminPassword,
  createCombo,
  createConfirmedSale,
  createProduct,
  createStaffUser,
  deleteCombo,
  deleteConfirmedSale,
  deleteProduct,
  deleteStaffUser,
  getAdminSession,
  getAdminShopSecrets,
  getDataHealthSummary,
  getDbStatus,
  getEmailAlertConfig,
  getShopBundle,
  getTopViewedProducts,
  getUploadedImage,
  incrementProductView,
  initDb,
  listAdminAuditLogs,
  listAdminUsers,
  listAllProductsAdmin,
  listCombosAdmin,
  listConfirmedSales,
  recordAdminAudit,
  resetProductViewCounts,
  restoreBackupSnapshot,
  revokeAdminSession,
  saveUploadedImage,
  updateCombo,
  updateProduct,
  updateProductStock,
  updateProofGallery,
  updateShopSettings,
} from './db.mjs';
import { getEmailNotifierStats, sendZeroPiiAlertEmail } from './emailNotifier.mjs';
import {
  clearAllRooms,
  deleteRoom,
  ensureProactiveRoom,
  getBuyerRoom,
  getLiveChatStats,
  listAdminRooms,
  markRoomReadByAdmin,
  postAdminReply,
  postBuyerMessage,
} from './liveChatStore.mjs';
import {
  getCachedShopBundle,
  getShopCacheStats,
  getTrafficMetrics,
  invalidateShopCache,
  laneMiddleware,
} from './trafficRouter.mjs';
import { extractDocumentText } from './documentParser.mjs';
import { localShopRagReply, redactAndSanitize, sharedRouter } from './zopalishAiRouter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT || 3001);

// ── Zero-PII RAM-only Ephemeral Shop Signal Engine ────────────────────────────
const EPHEMERAL_ALERT_TTL_MS = 60 * 60 * 1000;
const EPHEMERAL_ALERT_MAX = 30;
let ephemeralAlertSeq = 1;
const ephemeralAlerts = [];
const pingRateMap = new Map();
const chatRateMap = new Map();
const emailRateMap = new Map();
const EMAIL_ALERT_COOLDOWN_MS = 15_000;

const KEEP_ALIVE_INTERVAL_MS = 8 * 60 * 1000;
const keepAliveState = {
  enabled: false,
  targetUrl: '',
  intervalMinutes: 8,
  pingsOk: 0,
  pingsFail: 0,
  lastPingAt: '',
  lastStatus: 0,
  lastLatencyMs: null,
};

async function runKeepAlivePing(targetUrl) {
  const startedAt = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const resp = await fetch(`${targetUrl.replace(/\/+$/, '')}/api/health?src=self-ping`, {
      method: 'GET',
      signal: controller.signal,
    });
    keepAliveState.lastPingAt = new Date().toISOString();
    keepAliveState.lastStatus = resp.status;
    keepAliveState.lastLatencyMs = Date.now() - startedAt;
    if (resp.ok) keepAliveState.pingsOk += 1;
    else keepAliveState.pingsFail += 1;
  } catch {
    keepAliveState.lastPingAt = new Date().toISOString();
    keepAliveState.lastStatus = 0;
    keepAliveState.lastLatencyMs = Date.now() - startedAt;
    keepAliveState.pingsFail += 1;
  } finally {
    clearTimeout(timer);
  }
}

function startKeepAliveHeartbeat() {
  const rawUrl = String(process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL || '').trim();
  if (!/^https?:\/\//i.test(rawUrl)) return;
  keepAliveState.enabled = true;
  keepAliveState.targetUrl = rawUrl.replace(/\/+$/, '');
  const timer = setInterval(() => {
    void runKeepAlivePing(keepAliveState.targetUrl);
  }, KEEP_ALIVE_INTERVAL_MS);
  if (typeof timer.unref === 'function') timer.unref();
}

function pruneEphemeralAlerts() {
  const cutoff = Date.now() - EPHEMERAL_ALERT_TTL_MS;
  while (ephemeralAlerts.length > 0) {
    const tail = ephemeralAlerts[ephemeralAlerts.length - 1];
    if (tail.createdAtMs < cutoff) ephemeralAlerts.pop();
    else break;
  }
}

function sanitizeAlertLabel(raw) {
  return String(raw || '')
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[ẩn]')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/@[a-zA-Z0-9._]+/g, '')
    .replace(/(?:\+?\d[\d\s.\-()]{5,}\d)/g, '[số ẩn]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function pushEphemeralAlert({ source, itemSummary, itemCount, roomId = '' }) {
  pruneEphemeralAlerts();
  const safeCount = Math.max(0, Math.min(99, Number(itemCount) || 0));
  const cleanSummary = sanitizeAlertLabel(itemSummary) || 'Hỏi tư vấn / pick đồ Hàn';
  const rawRoom = String(roomId || '').trim();
  const safeRoomId = /^[a-zA-Z0-9_-]{8,48}$/.test(rawRoom) ? rawRoom : '';

  let title = 'Tín hiệu khách bấm IG';
  if (source === 'quick_order') title = 'Khách vừa bấm đặt qua IG';
  else if (source === 'cart_drawer') title = 'Khách vừa thao tác Giỏ hàng / gửi IG';
  else if (source === 'chat_ig') title = 'Khách vừa mở chat gửi IG';
  else if (source === 'live_chat') title = 'Khách nhắn trực tiếp trên web';
  else if (source === 'product_card') title = 'Khách vừa bấm Mua qua IG';
  else if (source === 'test') title = 'Thử chuông báo tín hiệu AIN';

  const body =
    safeCount > 0
      ? `${cleanSummary} (${safeCount} món · không lưu danh tính)`
      : `${cleanSummary} · không lưu danh tính`;

  const entry = {
    id: ephemeralAlertSeq++,
    source: String(source || 'chat_ig'),
    roomId: safeRoomId,
    title,
    body,
    createdAt: new Date().toISOString(),
    createdAtMs: Date.now(),
    isRead: false,
  };
  ephemeralAlerts.unshift(entry);
  if (ephemeralAlerts.length > EPHEMERAL_ALERT_MAX) {
    ephemeralAlerts.length = EPHEMERAL_ALERT_MAX;
  }
  return entry;
}

function getUnreadAlertSnapshot() {
  pruneEphemeralAlerts();
  const unread = ephemeralAlerts.filter((a) => !a.isRead);
  return {
    unreadCount: unread.length,
    recentUnread: unread.slice(0, 5).map((a) => ({
      id: a.id,
      title: a.title,
      body: a.body,
    })),
  };
}

function formatVnd(amount) {
  return `${Number(amount || 0).toLocaleString('vi-VN')}₫`;
}

function isServerFixedPrice(price, priceMin, priceMax) {
  const min = Number(priceMin) > 0 ? Number(priceMin) : Number(price || 0);
  const max = Number(priceMax) > 0 ? Number(priceMax) : min;
  return min === max;
}

function formatServerPriceRangeOrFixed(price, priceMin, priceMax) {
  const min = Number(priceMin) > 0 ? Number(priceMin) : Number(price || 0);
  const max = Number(priceMax) > 0 ? Number(priceMax) : min;
  const lo = Math.min(min, max);
  const hi = Math.max(min, max);
  return lo === hi ? formatVnd(lo) : `~${formatVnd(lo)}–${formatVnd(hi)}`;
}

function cleanAiProse(text) {
  return String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\*{2,3}([^*\n]+)\*{2,3}/g, '$1')
    .replace(/__([^_\n]+)__/g, '$1')
    .replace(/`([^`\n]+)`/g, '$1')
    .replace(/^#{1,4}\s+/gm, '')
    .replace(/\*{2,3}/g, '')
    .replace(/[ \t]+\*(?=\s|$)/g, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function matchCatalogProductsInProse(proseText, products, maxItems = 3) {
  const normProse = normalizeAscii(proseText);
  if (!normProse) return [];
  const hits = [];

  for (const p of products) {
    const idNorm = normalizeAscii(p.id);
    const nameNorm = normalizeAscii(p.name);
    const words = nameNorm.split(/\s+/).filter(Boolean);
    const prefix4 = words.length >= 4 ? words.slice(0, 4).join(' ') : '';
    const prefix3 = words.length >= 3 ? words.slice(0, 3).join(' ') : '';

    const candidates = [idNorm, nameNorm];
    if (prefix4.length >= 12) candidates.push(prefix4);
    if (prefix3.length >= 10) candidates.push(prefix3);

    let bestIdx = -1;
    for (const cand of candidates) {
      if (!cand) continue;
      const idx = normProse.indexOf(cand);
      if (idx !== -1 && (bestIdx === -1 || idx < bestIdx)) {
        bestIdx = idx;
      }
    }
    if (bestIdx !== -1) {
      hits.push({ product: p, pos: bestIdx });
    }
  }

  hits.sort((a, b) => a.pos - b.pos);
  const picked = [];
  for (const h of hits) {
    if (!picked.some((x) => x.id === h.product.id)) {
      picked.push(h.product);
      if (picked.length >= maxItems) break;
    }
  }
  return picked;
}

function buildCompactCatalogBlock(products) {
  return products
    .map((p) => {
      const priceStr = formatServerPriceRangeOrFixed(p.price, p.priceMin, p.priceMax);
      const isFixed = isServerFixedPrice(p.price, p.priceMin, p.priceMax);
      const qty = Number(p.stockQuantity);
      const stockStr =
        p.stockStatus === 'out' || p.stockStatus === 'out_of_stock'
          ? 'hết hàng'
          : p.stockStatus === 'in_stock'
            ? Number.isFinite(qty) && qty > 0
              ? `còn hàng (SL ${qty})`
              : 'còn hàng sẵn'
            : 'nhận pick';
      const storesStr = Array.isArray(p.stores) && p.stores.length > 0 ? p.stores.join(', ') : 'Hàn Quốc';
      const shortStr = String(p.shortDesc || '').replace(/\s+/g, ' ').trim().slice(0, 90);
      const extras = [];
      if (p.dimensions) extras.push(`size: ${String(p.dimensions).slice(0, 28)}`);
      if (p.shelfLife) extras.push(`HSD: ${String(p.shelfLife).slice(0, 24)}`);
      if (Array.isArray(p.variants) && p.variants.length > 0) {
        extras.push(
          `loại: ${p.variants
            .slice(0, 3)
            .map((v) => String(v?.label || '').trim())
            .filter(Boolean)
            .join('/')}`,
        );
      }
      return `- [${p.id}] ${p.name} | ${p.category} | ${priceStr}${isFixed ? ' (cố định)' : ' (tham khảo)'} | kho: ${stockStr} | store: ${storesStr}${shortStr ? ` | ${shortStr}` : ''}${extras.length ? ` | ${extras.join(', ')}` : ''}`;
    })
    .join('\n');
}

function formatCartBlock(rawCart, catalogProducts) {
  if (!Array.isArray(rawCart) || rawCart.length === 0) {
    return {
      items: [],
      totalQty: 0,
      totalVnd: 0,
      cartIds: new Set(),
      promptText: 'GIỎ HÀNG HIỆN TẠI CỦA KHÁCH: Đang trống (0 món).',
    };
  }

  const catalogById = new Map((catalogProducts || []).map((p) => [p.id, p]));
  const items = [];
  const cartIds = new Set();

  for (const raw of rawCart.slice(0, 12)) {
    const id = String(raw?.id || '').trim();
    const qty = Math.max(1, Math.min(20, Number(raw?.quantity) || 1));
    const found = id ? catalogById.get(id) : null;
    const name = found ? found.name : String(raw?.name || '').trim().slice(0, 80);
    if (!name) continue;
    const price = found ? Number(found.price) : Math.max(0, Number(raw?.price) || 0);
    const category = found ? found.category : String(raw?.category || 'other');
    if (found) cartIds.add(found.id);
    else if (id) cartIds.add(id);
    items.push({ id: found ? found.id : id, name, quantity: qty, price, category });
  }

  if (items.length === 0) {
    return {
      items: [],
      totalQty: 0,
      totalVnd: 0,
      cartIds: new Set(),
      promptText: 'GIỎ HÀNG HIỆN TẠI CỦA KHÁCH: Đang trống (0 món).',
    };
  }

  const totalQty = items.reduce((s, it) => s + it.quantity, 0);
  const totalVnd = items.reduce((s, it) => s + it.price * it.quantity, 0);
  const lines = items.map(
    (it) => `- ${it.quantity}x ${it.name} (~${formatVnd(it.price * it.quantity)})`,
  );

  return {
    items,
    totalQty,
    totalVnd,
    cartIds,
    promptText: `GIỎ HÀNG HIỆN TẠI CỦA KHÁCH (${totalQty} món · tạm tính ~${formatVnd(totalVnd)}):\n${lines.join('\n')}`,
  };
}

function detectCartIntent(normText) {
  if (!normText) return false;
  return /\b(gio hang|trong gio|gio cua|gio minh|nhin gio|xem gio|dang chon|da chon|phoi them|them mon|bo bot|tong gio|tong don|check gio)\b/.test(
    normText,
  );
}

const OFF_TOPIC_NON_SHOP_RE =
  /\b(kem tuoi|kem que|kem oc que|lkem|nem|nem chua|nem ran|nem nuong|pho|pho bo|bun|bun bo|bun cha|bun dau|com tam|com suon|banh mi|hu tieu|chao long|xoi|tra da|vit lon|hot vit|ca vien|goi cuon|banh xeo|banh cuon|bo kho|mi quang|cao lau|chao ech|oc luoc|lau|nuong than|che|sinh to|nuoc mia|ca phe|cafe|bia|ruou|ga ran|pizza|hamburger|sushi|mi cay|banh trang tron|xe may|o to|oto|iphone|ipad|laptop|macbook|tu lanh|may giat|ti vi|tivi|nha dat|chung cu|ve so|ca do|tien ao|bitcoin)\b/;

function detectOffTopicOrNonShop(normText, products) {
  if (!normText) return false;
  const shopContext = /\b(han|korea|seoul|pick|olive young|daiso|musinsa|my pham|son|skincare|kem tay|kem duong|kem chong nang|kem nen|kem mat|tho kem|trang tri|decor|luu niem|quan ao|cardigan|trang suc|vong tay|hoa qua|dau tay|gio hang)\b/.test(
    normText,
  );
  if (shopContext) return false;

  const touchesCatalog = (products || []).some((p) => {
    const pName = normalizeAscii(p.name);
    const keyTokens = pName.split(/\s+/).filter((w) => w.length >= 4 && w !== 'han' && w !== 'quoc');
    return keyTokens.some((tok) => normText.includes(tok));
  });
  if (touchesCatalog) return false;

  if (OFF_TOPIC_NON_SHOP_RE.test(normText)) return true;

  // Bare food/eat queries ("tôi muốn ăn kem", "tôi muốn ăn lkem", "thèm ăn cá") without matching any Korean snack keyword
  const asksToEat = /\b(muon an|them an|an)\b/.test(normText);
  if (asksToEat) {
    const hasSnackMatch = INTENT_CATEGORY_KEYWORDS.snack.some(
      (kw) => !['an', 'muon an', 'them an', 'thich an', 'do an', 'an vat', 'mon an', 'an gi'].includes(kw) && normText.includes(kw),
    );
    if (!hasSnackMatch && !/\b(an vat|do an|mon an)\b/.test(normText)) {
      return true;
    }
  }

  return false;
}

function buildWittyOffTopicReply(userText, igHandle) {
  const snippet = String(userText || '').trim().slice(0, 60);
  const norm = normalizeAscii(userText);
  if (/\b(hoang sa|truong sa)\b/.test(norm)) {
    return 'Hoàng Sa và Trường Sa là của Việt Nam bạn nhé! 🇻🇳 Khi nào cần mình hỗ trợ chọn quà hay pick đồ Hàn Quốc chính hãng từ Seoul thì cứ ới mình nha.';
  }
  if (/\b(nem|pho|bun|com tam|banh mi|hu tieu|chao|xoi|goi cuon|banh xeo|lau|oc|kem|lkem|che|sinh to|ca phe|cafe|pizza|ga ran|sushi|mi cay)\b/.test(norm) || /\b(muon an|them an)\b/.test(norm)) {
    return `Haha nghe "${snippet}" là thấy thèm ngang luôn á, nhưng mà AIN nhà mình chuyên pick đồ ăn vặt đóng gói, mỹ phẩm, decor, lưu niệm, quần áo chính hãng từ Hàn Quốc chứ không bán món tươi/lạnh hay đồ ăn hàng quán đó đâu nè! Nếu bạn muốn nhâm nhi đồ giòn ngọt chuẩn vị Seoul hay nhờ pick món Hàn có bill store thì cứ ới mình, còn "${snippet}" chắc phải nhờ bạn ghé quán quen gần nhà cho đúng điệu rồi nha ^^`;
  }
  return `Ui cái này thì hơi "lệch tủ" nhà AIN mất rồi nè — shop (${igHandle}) chuyên pick & bán đồ Hàn Quốc (đồ ăn vặt Hàn, mỹ phẩm, decor, lưu niệm, phụ kiện thời trang) có bill store chứ không kinh doanh "${snippet}" ạ! Nếu bạn đang tìm quà tặng hoặc món Hàn nào hay ho thì nói gu để mình gợi ý chuẩn bài ngay nha.`;
}

function mapAiCategory(rawCat, textHint = '') {
  const c = normalizeAscii(`${rawCat} ${textHint}`);
  if (/\b(snack|food|banh|keo|do an|tra sua|hoa qua|trai cay|nho|dau|cherry)\b/.test(c)) return 'snack';
  if (/\b(cosmetic|skincare|beauty|son|my pham|kem|sua rua mat|mat na|serum|toner|makeup)\b/.test(c)) return 'cosmetic';
  if (/\b(decor|den|nen|tinh dau|qua cau|trang tri)\b/.test(c)) return 'decor';
  if (/\b(souvenir|luu niem|coc|ly|gau|moc khoa|so tay|sticker|tote)\b/.test(c)) return 'souvenir';
  if (/\b(fashion|clothing|shoes|ao|quan|giay|sneaker|vay|cardigan|khan|mu|tat)\b/.test(c)) return 'fashion';
  const valid = ['snack', 'cosmetic', 'decor', 'souvenir', 'fashion', 'other'];
  const exact = String(rawCat || '').toLowerCase().trim();
  return valid.includes(exact) ? exact : 'other';
}

function extractJsonObject(rawText) {
  const cleaned = String(rawText || '')
    .replace(/```json\s*/gi, '')
    .replace(/```\s*/g, '')
    .trim();
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

function buildCustomPickFromObj(obj, index, maxBudget, userDesc) {
  const name = String(obj?.name || '').trim().replace(/^["']|["']$/g, '');
  if (!name || name.length < 3 || /^(none|không có)$/i.test(name)) return null;
  const parsePrice = (val, fallback) => {
    const num = Number(val);
    if (Number.isFinite(num) && num >= 15000 && num <= 5000000) return Math.round(num);
    const digits = String(val || '').replace(/\D/g, '');
    const parsed = digits ? parseInt(digits, 10) : fallback;
    return parsed >= 15000 && parsed <= 5000000 ? parsed : fallback;
  };
  let priceMin = parsePrice(obj?.priceMin, Math.max(85000, Math.round(maxBudget * 0.45)));
  let priceMax = parsePrice(obj?.priceMax, Math.max(priceMin + 40000, Math.round(maxBudget * 0.8)));
  if (priceMin > priceMax) [priceMin, priceMax] = [priceMax, priceMin];
  const price = Math.round((priceMin + priceMax) / 2);
  const customStoreName = String(obj?.store || 'Store chính hãng Hàn Quốc').trim().slice(0, 60);
  const unit = String(obj?.unit || 'món').trim().slice(0, 24) || 'món';
  const category = mapAiCategory(obj?.category, `${name} ${userDesc}`);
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
    shortDesc: `Pick chính hãng từ ${customStoreName} theo nhu cầu "${userDesc || name}".`,
    description: `${name} được AIN nhận pick trực tiếp tại ${customStoreName} (Hàn Quốc), cam kết chính hãng 100% và gửi ảnh bill store để bạn kiểm tra.`,
    details: [
      `Pick trực tiếp tại ${customStoreName} (Hàn Quốc)`,
      'Cam kết hàng chính hãng 100% kèm ảnh bill xác nhận',
      'Hàng về Việt Nam sau 7–14 ngày kể từ Thứ 2 tiếp theo',
    ],
    tags: ['pick theo yêu cầu', category, name.toLowerCase()],
    image: pickCategoryFallbackImage(category, norm),
    isCustomPick: true,
    customStoreName,
  };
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
    'da dau',
    'mun',
    'tri mun',
    'sua rua mat',
    'serum',
    'toner',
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
    'giay',
    'sneaker',
    'mlb',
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

function inferIntentCategories(rawText, products = []) {
  const norm = normalizeAscii(rawText);
  if (!norm) return [];
  const hits = [];
  const offTopic = detectOffTopicOrNonShop(norm, products);
  for (const [cat, keywords] of Object.entries(INTENT_CATEGORY_KEYWORDS)) {
    if (keywords.some((kw) => norm.includes(kw))) {
      hits.push(cat);
    }
  }
  if (!offTopic && hits.length === 0 && /\ban\b/.test(norm)) {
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
    const inner = bracketMatch[1].trim();
    if (/^(none|empty|khong|không)$/i.test(inner)) {
      return [];
    }
    const tokens = inner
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

function extractImageQueryTag(text) {
  const m = String(text || '').match(/\[IMAGE_QUERY:\s*([^\]]+)\]/i);
  if (!m) return '';
  const q = String(m[1] || '').trim().replace(/^["']|["']$/g, '').slice(0, 120);
  if (!q || /^(none|empty|khong|không)$/i.test(q)) return '';
  return q;
}

function stripImageQueryTag(text) {
  return String(text || '')
    .replace(/\[IMAGE_QUERY:\s*[^\]]*\]/gi, '')
    .trim();
}

const visualSearchCache = new Map();
const VISUAL_CACHE_MAX = 120;
const VISUAL_CACHE_TTL_MS = 30 * 60 * 1000;

function detectImageRequest(normText) {
  if (!normText) return false;
  return /\b(hinh anh|xem anh|cho anh|gui anh|tim anh|tao anh|ve anh|anh mau|anh decor|anh goi y|anh tham khao|anh minh hoa|xem hinh|cho hinh|gui hinh|hinh mau|hinh decor|coi anh|coi hinh|show anh|moodboard|swatch|outfit|lookbook|kieu toc|thiet ke|sau decor|phoi goc|phoi phong|bai tri|sap xep)\b/.test(
    normText,
  );
}

function detectDecorIntent(normText) {
  if (!normText) return false;
  return /\b(decor|thiet ke|trang tri|ban hoc|goc hoc|phong ngu|phong khach|ke sach|ban lam viec|goc lam viec|ke my pham|bai tri|phoi mau|phoi goc|sau decor|makeover|desk|room)\b/.test(
    normText,
  );
}

const MAX_AI_IMAGES = 2;
const MAX_AI_IMAGE_BYTES = 650 * 1024;
const ALLOWED_AI_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

async function parseAiAttachments(body = {}) {
  const rawImages = Array.isArray(body?.images) ? body.images.slice(0, MAX_AI_IMAGES) : [];
  const images = [];
  const notices = [];
  const metaParts = [];

  for (let idx = 0; idx < rawImages.length; idx += 1) {
    const item = rawImages[idx];
    const dataUrl = String(item?.dataUrl || '').trim();
    if (!dataUrl) continue;
    const match = dataUrl.match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/i);
    if (!match) {
      notices.push(`Ảnh #${idx + 1} sai định dạng (chỉ hỗ trợ JPG/PNG/WebP).`);
      continue;
    }
    const mimeType = match[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : match[1].toLowerCase();
    const base64 = match[2].replace(/\s+/g, '');
    const decodedBytes = Math.round((base64.length * 3) / 4);
    if (decodedBytes === 0 || decodedBytes > MAX_AI_IMAGE_BYTES) {
      notices.push(`Ảnh #${idx + 1} quá lớn (tối đa 650KB sau nén).`);
      continue;
    }
    const name = String(item?.name || `anh-${idx + 1}.jpg`).replace(/[\\/:*?"<>|]/g, '_').slice(0, 60);
    const visualMeta = sanitizeVietnameseAiText(String(item?.visualMeta || '')).slice(0, 160);
    images.push({ name, mimeType, base64, visualMeta, decodedBytes });
    metaParts.push(
      `Ảnh #${images.length} (${name})${visualMeta ? `: ${visualMeta}` : ''}`,
    );
  }

  let docResult = null;
  if (body?.document && typeof body.document === 'object') {
    const rawDoc = body.document;
    const extracted = await extractDocumentText({
      name: rawDoc.name || 'tai-lieu',
      mimeType: rawDoc.mimeType || '',
      textContent: typeof rawDoc.textContent === 'string' ? rawDoc.textContent : '',
      base64Data: typeof rawDoc.base64Data === 'string' ? rawDoc.base64Data : '',
    });
    if (extracted.ok) {
      const sanitized = redactAndSanitize(extracted.text);
      docResult = {
        ...extracted,
        text: sanitized.cleaned.slice(0, 3500),
      };
      notices.push(
        `Đã đọc tài liệu "${docResult.fileName}" (${docResult.charCount} ký tự${docResult.truncated ? ', rút gọn' : ''})`,
      );
    } else if (extracted.warning) {
      notices.push(extracted.warning);
    }
  }

  const promptSections = [];
  if (images.length > 0) {
    promptSections.push(
      `ẢNH ĐÍNH KÈM CỦA NGƯỜI DÙNG (${images.length} ảnh — đã xử lý tạm trong RAM, KHÔNG lưu trữ):\n${metaParts.map((m) => `- ${m}`).join('\n')}`,
    );
  }
  if (docResult) {
    promptSections.push(
      `NỘI DUNG TÀI LIỆU ĐÍNH KÈM ("${docResult.fileName}"):\n${docResult.text}`,
    );
  }

  return {
    images,
    document: docResult,
    notices,
    visualMetaSummary: images.map((i) => i.visualMeta).filter(Boolean).join('; '),
    attachmentPromptBlock: promptSections.join('\n\n'),
  };
}

function sanitizeDecorSteps(rawSteps) {
  if (!Array.isArray(rawSteps)) return [];
  return rawSteps
    .map((s) => sanitizeVietnameseAiText(String(s || '')))
    .filter((s) => s.length >= 6 && s.length <= 240)
    .slice(0, 4);
}

function buildVisualQueryFromVietnamese(rawText, style = '', categories = []) {
  const norm = normalizeAscii(`${rawText} ${style} ${(Array.isArray(categories) ? categories : []).join(' ')}`);
  if (/\b(decor|ban hoc|goc hoc|phong ngu|desk)\b/.test(norm)) {
    const tone = /\b(pastel|hong|pink|mint|kem|cream)\b/.test(norm) ? 'pastel pink aesthetic' : 'cozy aesthetic';
    return `korean study desk decor ${tone} cute`;
  }
  if (/\b(den|lamp|tulip)\b/.test(norm)) return 'korean tulip lamp aesthetic desk decor';
  if (/\b(nen|candle|diffuser|tinh dau)\b/.test(norm)) return 'korean aesthetic scented candle room decor';
  if (/\b(son|lip|tint|romand|peripera|fwee)\b/.test(norm)) return 'korean glossy lip tint swatch aesthetic';
  if (/\b(ma hong|blush|phan)\b/.test(norm)) return 'korean pastel blush makeup aesthetic';
  if (/\b(mat na|mask|skincare|duong da|kem duong|serum|toner)\b/.test(norm)) return 'korean skincare aesthetic flatlay olive young';
  if (/\b(cardigan|ao len|sweater)\b/.test(norm)) return 'korean pastel knit cardigan outfit lookbook';
  if (/\b(khan|scarf)\b/.test(norm)) return 'korean aesthetic knit scarf winter outfit';
  if (/\b(quan ao|outfit|phoi do|vay|ao)\b/.test(norm)) return 'korean cute casual outfit lookbook aesthetic';
  if (/\b(tui|tote|bag)\b/.test(norm)) return 'korean cute canvas tote bag aesthetic';
  if (/\b(moc khoa|keychain|gau|tho|plush)\b/.test(norm)) return 'korean cute plush keychain bag charm aesthetic';
  if (/\b(ly|coc|mug)\b/.test(norm)) return 'korean cute ceramic mug aesthetic cafe';
  if (/\b(an vat|snack|banh|keo)\b/.test(norm)) return 'korean snacks cute packaging aesthetic';
  if (/\b(qua|gift|hop qua)\b/.test(norm)) return 'korean aesthetic cute gift box wrapping ribbon';
  if (/\b(meo|cat|kitten)\b/.test(norm)) return 'cute cat wearing hat aesthetic photo';
  if (/\b(cho|dog|puppy)\b/.test(norm)) return 'cute puppy aesthetic photo';

  const cleaned = String(rawText || '')
    .replace(/\b(cho\s+(toi|minh|em|ban)|xem\s+(nao|thu|di)|1\s*so|mot\s*so|vai|hinh\s*anh|anh\s*mau|xem\s*anh|gui\s*anh|tim\s*anh|tao\s*anh)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return cleaned || 'korean aesthetic cute gift decor';
}

function getLocalVisualFallback(normText, categoryHint = '') {
  const n = normalizeAscii(`${normText} ${categoryHint}`);
  const studioSets = {
    decor: [
      { url: '/images/prod-tulip-lamp.jpg', caption: 'Gợi ý đèn hoa tulip decor góc bàn' },
      { url: '/images/prod-candle.jpg', caption: 'Nến thơm dịu nhẹ tạo góc chill' },
      { url: '/images/prod-reed-diffuser.jpg', caption: 'Tinh dầu khuếch tán phòng học' },
      { url: '/images/prod-snowglobe.jpg', caption: 'Quả cầu tuyết xinh trang trí kệ' },
    ],
    cosmetic: [
      { url: '/images/prod-korean-liptint.jpg', caption: 'Son tint bóng chuẩn Hàn' },
      { url: '/images/prod-pastel-blush.jpg', caption: 'Má hồng tông pastel trong trẻo' },
      { url: '/images/prod-skincare-mask.jpg', caption: 'Mặt nạ dưỡng ẩm Olive Young' },
      { url: '/images/prod-cica-toner-cream.jpg', caption: 'Chăm sóc da dịu nhẹ Hàn Quốc' },
    ],
    fashion: [
      { url: '/images/prod-knit-cardigan.jpg', caption: 'Áo cardigan len mềm chuẩn Hàn' },
      { url: '/images/prod-pastel-scarf.jpg', caption: 'Khăn choàng pastel ấm áp' },
      { url: '/images/prod-seoul-tshirt.jpg', caption: 'Áo thun phong cách Seoul' },
      { url: '/images/prod-socks-ribbon.jpg', caption: 'Tất nơ xinh xắn phối outfit' },
    ],
    snack: [
      { url: '/images/prod-hbaf-snacks.jpg', caption: 'Hạnh nhân bơ mật ong HBAF Hàn' },
      { url: '/images/prod-peach-jelly.jpg', caption: 'Kẹo dẻo đào thơm ngọt' },
      { url: '/images/prod-freeze-dried-strawberry.jpg', caption: 'Dâu sấy giòn phủ sữa chua' },
      { url: '/images/prod-honey-chips.jpg', caption: 'Snack khoai tây bơ mật ong' },
    ],
    gift: [
      { url: '/images/prod-ceramic-mug.jpg', caption: 'Ly sứ thỏ kem xinh để bàn' },
      { url: '/images/prod-plush-keychain.jpg', caption: 'Móc khóa bông dễ thương' },
      { url: '/images/prod-bear-totebag.jpg', caption: 'Túi tote gấu canvas Hàn Quốc' },
      { url: '/images/prod-gift-box.jpg', caption: 'Hộp quà thắt nơ pastel 0đ' },
    ],
  };

  let bucket = studioSets.gift;
  if (/\b(decor|ban hoc|desk|phong|lamp|den|nen|candle|qua cau|tinh dau)\b/.test(n)) bucket = studioSets.decor;
  else if (/\b(cosmetic|my pham|son|lip|blush|skincare|mask|mat na|kem|serum|toner)\b/.test(n)) bucket = studioSets.cosmetic;
  else if (/\b(fashion|quan ao|ao|cardigan|khan|scarf|outfit|vay|tat|giay)\b/.test(n)) bucket = studioSets.fashion;
  else if (/\b(snack|an vat|banh|keo|dau|dao|hanh nhan)\b/.test(n)) bucket = studioSets.snack;

  return bucket.map((it) => ({ ...it, source: 'shop_studio' }));
}

async function searchVisualInspirationImages(rawQuery, maxCount = 4, fallbackHint = '') {
  const cleanQuery = String(rawQuery || '').replace(/\s+/g, ' ').trim().slice(0, 100);
  const safeMax = Math.max(1, Math.min(4, Number(maxCount) || 4));
  if (!cleanQuery) {
    return getLocalVisualFallback(fallbackHint).slice(0, safeMax);
  }

  const cacheKey = `${cleanQuery.toLowerCase()}|${safeMax}`;
  const cached = visualSearchCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < VISUAL_CACHE_TTL_MS) {
    return cached.items;
  }

  let items = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_500);
  try {
    const searchUrl = `https://www.bing.com/images/async?q=${encodeURIComponent(cleanQuery)}&first=1&count=12&mmasync=1&adlt=strict`;
    const resp = await fetch(searchUrl, {
      signal: controller.signal,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9,vi;q=0.8',
      },
    });
    if (resp.ok) {
      const html = await resp.text();
      const matches = html.match(/https:\/\/tse[1-4]\.mm\.bing\.net\/th\/id\/OIP\.[A-Za-z0-9_-]+/g) || [];
      const uniqueBases = Array.from(new Set(matches)).slice(0, safeMax);
      items = uniqueBases.map((baseUrl, idx) => ({
        url: `${baseUrl}?w=480&h=480&c=7&rs=1&p=0`,
        caption: `Gợi ý tham khảo #${idx + 1}`,
        source: 'web_ref',
      }));
    }
  } catch {
    // Fallback to curated local studio photos
  } finally {
    clearTimeout(timer);
  }

  if (items.length < Math.min(2, safeMax)) {
    const fallback = getLocalVisualFallback(`${fallbackHint} ${cleanQuery}`);
    for (const fb of fallback) {
      if (items.length >= safeMax) break;
      if (!items.some((x) => x.url === fb.url)) items.push(fb);
    }
  }

  const finalItems = items.slice(0, safeMax);
  visualSearchCache.set(cacheKey, { ts: Date.now(), items: finalItems });
  if (visualSearchCache.size > VISUAL_CACHE_MAX) {
    const firstKey = visualSearchCache.keys().next().value;
    visualSearchCache.delete(firstKey);
  }
  return finalItems;
}

const app = express();
app.use((req, res, next) => {
  const host = String(req.headers.host || '').toLowerCase().split(':')[0];
  if (
    host === 'tiem-mo-shop.onrender.com' &&
    req.path !== '/health/ready' &&
    req.path !== '/api/health'
  ) {
    return res.redirect(301, `https://ain-korea.onrender.com${req.originalUrl}`);
  }
  next();
});
app.use(cors());
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', "frame-ancestors 'none'");
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  next();
});
app.use(express.json({ limit: '6mb' }));

const ADMIN_COOKIE_NAME = 'ain_admin_session';
const imageMemoryCache = new Map();

function parseCookies(req) {
  const header = String(req.headers.cookie || '');
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function extractAdminToken(req) {
  const authHeader = String(req.headers.authorization || '');
  if (/^Bearer\s+/i.test(authHeader)) {
    return authHeader.replace(/^Bearer\s+/i, '').trim();
  }
  const cookies = parseCookies(req);
  return String(cookies[ADMIN_COOKIE_NAME] || '').trim();
}

function setAdminSessionCookie(req, res, token) {
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  const attrs = [
    `${ADMIN_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'HttpOnly',
    'Path=/',
    'SameSite=Lax',
    'Max-Age=1209600',
  ];
  if (isHttps) attrs.push('Secure');
  res.setHeader('Set-Cookie', attrs.join('; '));
}

function clearAdminSessionCookie(res) {
  res.setHeader(
    'Set-Cookie',
    `${ADMIN_COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`,
  );
}

async function requireAdmin(req, res, next) {
  try {
    const token = extractAdminToken(req);
    const session = await getAdminSession(token);
    if (!session) {
      return res.status(401).json({
        ok: false,
        requireAuth: true,
        error: 'Vui lòng đăng nhập tài khoản Quản trị (Admin).',
      });
    }
    req.adminUser = session;
    next();
  } catch {
    res.status(401).json({ ok: false, requireAuth: true, error: 'Phiên đăng nhập không hợp lệ.' });
  }
}

function requireOwner(req, res, next) {
  return requireAdmin(req, res, () => {
    if (String(req.adminUser?.role || 'owner') !== 'owner') {
      return res.status(403).json({
        ok: false,
        error: 'Chỉ tài khoản Chủ shop (Owner) mới có quyền thực hiện thao tác này.',
      });
    }
    return next();
  });
}

const aiLane = laneMiddleware('ai');
const catalogAdminLane = laneMiddleware('catalog_admin');

app.use('/api/ai', (req, res, next) =>
  req.path === '/status' ? catalogAdminLane(req, res, next) : aiLane(req, res, next),
);
app.use(['/api/shop', '/api/products', '/api/system', '/api/admin', '/api/images'], catalogAdminLane);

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
    keepAlive: {
      enabled: keepAliveState.enabled,
      intervalMinutes: keepAliveState.intervalMinutes,
      pingsOk: keepAliveState.pingsOk,
      pingsFail: keepAliveState.pingsFail,
      lastPingAt: keepAliveState.lastPingAt,
      lastStatus: keepAliveState.lastStatus,
      lastLatencyMs: keepAliveState.lastLatencyMs,
    },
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

const KR_STORE_ALLOWLIST = [
  { domains: ['global.oliveyoung.com', 'oliveyoung.co.kr'], name: 'Olive Young' },
  { domains: ['daisomall.co.kr', 'daiso.co.kr'], name: 'Daiso Korea' },
  { domains: ['musinsa.com'], name: 'Musinsa' },
  { domains: ['lottemart.com'], name: 'Lotte Mart' },
  { domains: ['lotteon.com'], name: 'Lotte ON' },
  { domains: ['artbox.co.kr', 'poom.co.kr'], name: 'ARTBOX' },
  { domains: ['tamburins.com'], name: 'Tamburins' },
  { domains: ['gentlemonster.com'], name: 'Gentle Monster' },
  { domains: ['brand.naver.com', 'smartstore.naver.com'], name: 'Naver Store' },
  { domains: ['coupang.com'], name: 'Coupang' },
  { domains: ['29cm.co.kr'], name: '29CM' },
  { domains: ['wconcept.co.kr'], name: 'W Concept' },
  { domains: ['gmarket.co.kr'], name: 'Gmarket' },
  { domains: ['kream.co.kr'], name: 'KREAM' },
  { domains: ['weverseshop.io'], name: 'Weverse Shop' },
  { domains: ['ktown4u.com'], name: 'Ktown4u' },
  { domains: ['chicor.com'], name: 'CHICOR' },
  { domains: ['innisfree.com'], name: 'Innisfree' },
  { domains: ['laneige.com'], name: 'Laneige' },
  { domains: ['romand.co.kr'], name: 'Rom&nd' },
  { domains: ['spao.com'], name: 'SPAO Korea' },
  { domains: ['amoremall.com'], name: 'Amore Mall' },
  { domains: ['ssg.com'], name: 'SSG.COM' },
  { domains: ['11st.co.kr'], name: '11st Korea' },
  { domains: ['kurly.com'], name: 'Market Kurly' },
  { domains: ['stylekorean.com'], name: 'StyleKorean' },
  { domains: ['kakaofriends.com'], name: 'Kakao Friends' },
  { domains: ['linefriends.com'], name: 'LINE Friends' },
  { domains: ['mardimercredi.com'], name: 'Mardi Mercredi' },
  { domains: ['matinkim.com'], name: 'Matin Kim' },
  { domains: ['emis.kr'], name: 'EMIS Korea' },
  { domains: ['fwee.kr'], name: 'fwee Korea' },
  { domains: ['hince.co.kr'], name: 'hince' },
  { domains: ['dasique.co.kr'], name: 'dasique' },
  { domains: ['anua.kr'], name: 'Anua Korea' },
  { domains: ['roundlab.co.kr'], name: 'Round Lab' },
  { domains: ['torriden.com'], name: 'Torriden' },
  { domains: ['clio.co.kr', 'clubclio.co.kr'], name: 'CLIO' },
  { domains: ['etude.com'], name: 'Etude' },
  { domains: ['espoir.com'], name: 'espoir' },
  { domains: ['hera.com'], name: 'HERA' },
  { domains: ['sulwhasoo.com'], name: 'Sulwhasoo' },
  { domains: ['mlb-korea.com'], name: 'MLB Korea' },
  { domains: ['anua.us', 'anua.com'], name: 'Anua' },
  { domains: ['roundlab.com'], name: 'Round Lab' },
  { domains: ['beautyofjoseon.com'], name: 'Beauty of Joseon' },
  { domains: ['skin1004.com', 'skin1004korea.com'], name: 'SKIN1004' },
  { domains: ['cosrx.com'], name: 'COSRX' },
  { domains: ['romand.us'], name: 'Rom&nd' },
  { domains: ['torriden.us'], name: 'Torriden' },
  { domains: ['tirtir.us'], name: 'TIRTIR' },
  { domains: ['mixsoon.us'], name: 'mixsoon' },
  { domains: ['numbuzin.com'], name: 'numbuzin' },
  { domains: ['medicube.us', 'medicube.kr'], name: 'medicube' },
  { domains: ['biodance.com'], name: 'Biodance' },
  { domains: ['standoil.kr'], name: 'Stand Oil' },
  { domains: ['marithe-francois-girbaud.kr'], name: 'Marithé' },
  { domains: ['carlynbag.com'], name: 'CARLYN' },
  { domains: ['covernat.net'], name: 'Covernat' },
  { domains: ['thisisneverthat.com'], name: 'thisisneverthat' },
  { domains: ['adererror.com'], name: 'ADER ERROR' },
  { domains: ['medihealus.com'], name: 'Mediheal' },
];

function isPrivateOrReservedIpv4(ip) {
  const parts = String(ip || '').split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateOrReservedIp(ip) {
  const clean = String(ip || '').trim().toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const ver = net.isIP(clean);
  if (ver === 4) return isPrivateOrReservedIpv4(clean);
  if (ver === 6) {
    if (clean === '::1' || clean === '::') return true;
    if (clean.startsWith('::ffff:')) {
      return isPrivateOrReservedIpv4(clean.slice(7));
    }
    const firstHextet = clean.split(':')[0] || '0';
    const v = parseInt(firstHextet, 16);
    if (!Number.isNaN(v)) {
      if ((v & 0xfe00) === 0xfc00) return true; // fc00::/7 ULA
      if ((v & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
      if ((v & 0xff00) === 0xff00) return true; // ff00::/8 multicast
    }
    return false;
  }
  return true;
}

async function assertSafePublicUrl(urlObj) {
  if (!urlObj || urlObj.protocol !== 'https:') {
    throw new Error('Chỉ hỗ trợ link HTTPS công khai (https://...).');
  }
  if (urlObj.port && urlObj.port !== '443') {
    throw new Error('Không hỗ trợ cổng kết nối tùy chỉnh.');
  }
  const host = String(urlObj.hostname || '').toLowerCase().replace(/\.$/, '');
  if (
    !host ||
    !host.includes('.') ||
    net.isIP(host) !== 0 ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.lan') ||
    host.endsWith('.home')
  ) {
    throw new Error('Tên miền không hợp lệ hoặc thuộc mạng nội bộ.');
  }
  let records = [];
  try {
    records = await dns.lookup(host, { all: true });
  } catch {
    throw new Error('Không tìm thấy tên miền trang web này.');
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('Không phân giải được địa chỉ trang web này.');
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new Error('Không cho phép truy cập địa chỉ nội bộ.');
    }
  }
}

async function safeFetchPublic(urlStr, opts = {}, maxRedirects = 3) {
  let current = new URL(urlStr);
  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    await assertSafePublicUrl(current);
    const resp = await fetch(current.toString(), {
      ...opts,
      redirect: 'manual',
    });
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) return resp;
      current = new URL(loc, current);
      continue;
    }
    return resp;
  }
  throw new Error('Link chuyển hướng quá nhiều lần.');
}

function formatFallbackStoreName(hostname) {
  const clean = String(hostname || '').toLowerCase().replace(/^(?:www|m|global|shop)\./, '');
  const base = clean.split('.')[0] || clean;
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : 'Shop Hàn';
}

function matchAllowedKoreanStore(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^www\./, '');
  if (!host || /^(\d+\.){3}\d+$/.test(host) || host === 'localhost' || host.endsWith('.local')) {
    return null;
  }
  for (const entry of KR_STORE_ALLOWLIST) {
    for (const d of entry.domains) {
      if (host === d || host.endsWith(`.${d}`)) return entry.name;
    }
  }
  return null;
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, dec) => String.fromCharCode(Number(dec)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function isGarbagePageTitle(t) {
  const clean = String(t || '').trim();
  if (clean.length < 3) return true;
  return /^(?:카페24|cafe24|한국어 쇼핑몰|쇼핑몰|just a moment|access denied|attention required|robot|captcha|blocked|403|404|error)/i.test(
    clean,
  );
}

function extractReadableSlugTitle(parsedUrl) {
  const ignore = new Set(['product', 'products', 'detail', 'item', 'items', 'goods', 'kr', 'en', 'vn', 'us', 'jp', 'shop']);
  const segs = parsedUrl.pathname.split('/').filter(Boolean);
  for (let i = segs.length - 1; i >= 0; i--) {
    let raw = '';
    try {
      raw = decodeURIComponent(segs[i]);
    } catch {
      raw = segs[i];
    }
    const low = raw.toLowerCase();
    if (ignore.has(low) || /^\d+$/.test(raw) || raw.length < 5) continue;
    const words = raw
      .replace(/\.html?$/i, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (/[a-zA-Z가-힣]{3,}/.test(words)) {
      return words
        .split(' ')
        .map((w) => (/^[a-z]/.test(w) ? w.charAt(0).toUpperCase() + w.slice(1) : w))
        .join(' ')
        .slice(0, 140);
    }
  }
  return '';
}

function extractProductCodeAndSlug(parsedUrl) {
  let code = '';
  const candidateKeys = ['prdtNo', 'goodsNo', 'pdNo', 'itemId', 'productNo', 'goodsCode', 'goods_no', 'product_no'];
  const searchList = [parsedUrl.searchParams];
  const nestedUrlRaw = parsedUrl.searchParams.get('url');
  if (nestedUrlRaw) {
    try {
      const nested = new URL(nestedUrlRaw, parsedUrl.origin);
      searchList.push(nested.searchParams);
    } catch {
      // ignore malformed nested query
    }
  }
  for (const sp of searchList) {
    for (const key of candidateKeys) {
      const val = sp.get(key);
      if (val && /^[A-Za-z0-9_-]{4,40}$/.test(val.trim())) {
        code = val.trim();
        break;
      }
    }
    if (code) break;
  }
  if (!code) {
    const segs = parsedUrl.pathname.split('/').filter(Boolean);
    const tail = segs[segs.length - 1] || '';
    if (/^[A-Za-z0-9_-]{5,30}$/.test(tail) && /\d/.test(tail)) {
      code = tail;
    }
  }
  return code;
}

const DEFAULT_KRW_RATES = {
  KRW: 1,
  VND: 18.8,
  USD: 0.00072,
  JPY: 0.11,
  EUR: 0.00068,
  GBP: 0.00057,
  SGD: 0.00097,
  AUD: 0.00112,
  CAD: 0.00102,
  TWD: 0.0235,
  HKD: 0.0056,
  CNY: 0.0052,
};

const krwExchangeCache = {
  rates: { ...DEFAULT_KRW_RATES },
  expiresAt: 0,
};

async function getCachedKrwExchangeRates() {
  const now = Date.now();
  if (krwExchangeCache.expiresAt > now) {
    return krwExchangeCache.rates;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const resp = await fetch('https://open.er-api.com/v6/latest/KRW', { signal: controller.signal });
    if (resp.ok) {
      const json = await resp.json();
      const apiRates = json?.rates;
      if (apiRates && typeof apiRates === 'object') {
        const merged = { ...DEFAULT_KRW_RATES };
        for (const k of Object.keys(DEFAULT_KRW_RATES)) {
          const val = Number(apiRates[k]);
          if (Number.isFinite(val) && val > 0) merged[k] = val;
        }
        krwExchangeCache.rates = merged;
        krwExchangeCache.expiresAt = now + 6 * 60 * 60 * 1000;
      }
    }
  } catch {
    // keep cached fallback rates
  } finally {
    clearTimeout(timer);
  }
  return krwExchangeCache.rates;
}

function isSupportedCurrency(curr) {
  return Object.prototype.hasOwnProperty.call(DEFAULT_KRW_RATES, String(curr || '').toUpperCase());
}

function extractJsonLdProduct(html) {
  const out = { name: '', image: '', priceAmount: 0, priceCurrency: '' };
  const scripts = [...String(html || '').matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)];
  const visitNode = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach(visitNode);
      return;
    }
    if (Array.isArray(node['@graph'])) visitNode(node['@graph']);
    const t = String(node['@type'] || '');
    if (t === 'Product' || (Array.isArray(node['@type']) && node['@type'].includes('Product'))) {
      if (!out.name && node.name) out.name = decodeHtmlEntities(String(node.name)).slice(0, 140);
      if (!out.image && node.image) {
        const imgVal = Array.isArray(node.image) ? node.image[0] : node.image;
        const imgStr = typeof imgVal === 'string' ? imgVal : imgVal?.url;
        if (imgStr && /^https?:\/\//i.test(imgStr)) out.image = String(imgStr);
      }
      const offerList = Array.isArray(node.offers) ? node.offers : node.offers ? [node.offers] : [];
      for (const offerRaw of offerList) {
        if (!offerRaw || typeof offerRaw !== 'object') continue;
        const curr = String(offerRaw.priceCurrency || '').trim().toUpperCase();
        const rawP = Number(String(offerRaw.price ?? offerRaw.lowPrice ?? offerRaw.highPrice ?? '').replace(/,/g, ''));
        if (Number.isFinite(rawP) && rawP > 0 && isSupportedCurrency(curr)) {
          out.priceAmount = curr === 'KRW' || curr === 'VND' || curr === 'JPY' ? Math.round(rawP) : Number(rawP.toFixed(2));
          out.priceCurrency = curr;
          break;
        }
      }
    }
  };
  for (const m of scripts) {
    try {
      visitNode(JSON.parse(m[1].trim()));
    } catch {
      // ignore invalid JSON-LD block
    }
  }
  return out;
}

async function fetchOliveYoungGlobalDetail(prdtNo) {
  if (!prdtNo) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch('https://global.oliveyoung.com/product/detail-data', {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        Referer: `https://global.oliveyoung.com/product/detail?prdtNo=${encodeURIComponent(prdtNo)}`,
      },
      body: JSON.stringify({ prdtNo }),
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const p = json?.product;
    if (!p || typeof p !== 'object') return null;
    const sale = Number(p.saleAmt || p.minOptnSaleAmt || p.nrmlAmt || 0);
    const nrml = Number(p.nrmlAmt || p.minOptnNrmlAmt || 0);
    const disc = Number(p.discountRate || 0);
    return {
      title: decodeHtmlEntities(p.prdtName || p.prdtNameEn || p.korPrdtName || '').slice(0, 140),
      priceUsd: Number.isFinite(sale) && sale > 0 && sale < 10_000 ? Number(sale.toFixed(2)) : 0,
      originalPriceUsd: Number.isFinite(nrml) && nrml > 0 && nrml < 10_000 ? Number(nrml.toFixed(2)) : 0,
      discountRate: Number.isFinite(disc) && disc > 0 && disc < 100 ? Math.round(disc) : 0,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchDaisoMallDetail(pdNo) {
  if (!pdNo) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const resp = await fetch(
      `https://prdm.daisomall.co.kr/ssn/search/SearchGoods?searchTerm=${encodeURIComponent(pdNo)}&cntPerPage=1&pageNum=1`,
      {
        signal: controller.signal,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/126.0.0.0' },
      },
    );
    if (!resp.ok) return null;
    const json = await resp.json();
    const groups = json?.resultSet?.result;
    let docs = [];
    if (Array.isArray(groups)) {
      for (const g of groups) {
        if (Array.isArray(g?.resultDocuments) && g.resultDocuments.length > 0) {
          docs = g.resultDocuments;
          break;
        }
      }
    }
    const doc = docs.find((d) => String(d.pdNo || '') === String(pdNo)) || docs[0];
    if (!doc) return null;
    const priceKrw = Math.round(Number(String(doc.pdPrc || '').replace(/,/g, '')));
    const imgPath = String(doc.pdImgUrl || '').trim();
    return {
      title: decodeHtmlEntities(doc.exhPdNm || doc.pdNm || '').slice(0, 140),
      priceKrw: Number.isFinite(priceKrw) && priceKrw > 0 ? priceKrw : 0,
      imageUrl: imgPath ? (imgPath.startsWith('http') ? imgPath : `https://cdn.daisomall.co.kr${imgPath}`) : '',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchShopifyProductJson(parsedUrl) {
  const cleanPath = parsedUrl.pathname.replace(/\/$/, '');
  if (!/\/products\/[^/]+$/i.test(cleanPath)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const resp = await safeFetchPublic(`${parsedUrl.origin}${cleanPath}.json`, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
      },
    });
    if (!resp.ok) return null;
    const json = await resp.json();
    const prod = json?.product;
    if (!prod || typeof prod !== 'object') return null;
    const rawPrice = Number(prod.variants?.[0]?.price || 0);
    const img = String(prod.image?.src || prod.images?.[0]?.src || '').trim();
    const hostLow = parsedUrl.hostname.toLowerCase();
    return {
      title: decodeHtmlEntities(prod.title || '').slice(0, 140),
      vendor: decodeHtmlEntities(prod.vendor || '').slice(0, 60),
      imageUrl: /^https?:\/\//i.test(img) ? img : '',
      priceAmount: Number.isFinite(rawPrice) && rawPrice > 0 ? Number(rawPrice.toFixed(2)) : 0,
      priceCurrency: hostLow.endsWith('.kr') ? 'KRW' : 'USD',
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

app.post('/api/krw/inspect-url', async (req, res) => {
  const rawUrl = String(req.body?.url || '').trim();
  if (!rawUrl || rawUrl.length > 800) {
    return res.status(400).json({ ok: false, error: 'Link không hợp lệ hoặc quá dài.' });
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return res.status(400).json({ ok: false, error: 'Định dạng URL chưa đúng (cần bắt đầu bằng https://).' });
  }
  try {
    await assertSafePublicUrl(parsedUrl);
  } catch (err) {
    return res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Chỉ hỗ trợ link HTTPS công khai hợp lệ.',
    });
  }
  const knownStoreName = matchAllowedKoreanStore(parsedUrl.hostname);
  let storeName = knownStoreName || formatFallbackStoreName(parsedUrl.hostname);

  const productCode = extractProductCodeAndSlug(parsedUrl);
  let title = '';
  let imageUrl = '';
  let priceKrw = 0;
  let originalPrice = 0;
  let originalCurrency = '';
  let priceUsd = 0;
  let originalPriceUsd = 0;
  let discountRate = 0;
  let priceConverted = false;
  let priceConvertedFromUsd = false;
  let usdToKrwRate = 0;
  let fetchedMeta = false;

  const isGlobalOy = parsedUrl.hostname.toLowerCase().includes('global.oliveyoung.com');
  const isDaisoMall = parsedUrl.hostname.toLowerCase().includes('daisomall.co.kr');
  const looksShopifyProd = /\/products\/[^/]+\/?$/i.test(parsedUrl.pathname);

  const htmlFetchPromise = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const resp = await safeFetchPublic(parsedUrl.toString(), {
        signal: controller.signal,
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126.0.0.0 Safari/537.36',
          'Accept-Language': 'ko-KR,ko;q=0.9',
        },
      });
      if (!resp.ok) return null;
      const ct = String(resp.headers.get('content-type') || '');
      if (!ct.includes('text/html')) return null;
      return (await resp.text()).slice(0, 650_000);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  })();

  const [oyDetail, daisoDetail, shopifyDetail, html] = await Promise.all([
    isGlobalOy && productCode ? fetchOliveYoungGlobalDetail(productCode) : Promise.resolve(null),
    isDaisoMall && productCode ? fetchDaisoMallDetail(productCode) : Promise.resolve(null),
    looksShopifyProd && !isGlobalOy ? fetchShopifyProductJson(parsedUrl) : Promise.resolve(null),
    htmlFetchPromise,
  ]);

  if (oyDetail) {
    if (oyDetail.title) {
      title = oyDetail.title;
      fetchedMeta = true;
    }
    if (oyDetail.priceUsd > 0) {
      originalPrice = oyDetail.priceUsd;
      originalCurrency = 'USD';
      priceUsd = oyDetail.priceUsd;
    }
    if (oyDetail.originalPriceUsd > 0) originalPriceUsd = oyDetail.originalPriceUsd;
    if (oyDetail.discountRate > 0) discountRate = oyDetail.discountRate;
  }

  if (daisoDetail) {
    if (!title && daisoDetail.title) {
      title = daisoDetail.title;
      fetchedMeta = true;
    }
    if (!imageUrl && daisoDetail.imageUrl) imageUrl = daisoDetail.imageUrl;
    if (!originalPrice && daisoDetail.priceKrw > 0) {
      originalPrice = daisoDetail.priceKrw;
      originalCurrency = 'KRW';
    }
  }

  if (shopifyDetail) {
    if (!knownStoreName && shopifyDetail.vendor) {
      storeName = shopifyDetail.vendor;
    }
    if (!title && shopifyDetail.title) {
      title = shopifyDetail.title;
      fetchedMeta = true;
    }
    if (!imageUrl && shopifyDetail.imageUrl) imageUrl = shopifyDetail.imageUrl;
    if (!originalPrice && shopifyDetail.priceAmount > 0) {
      originalPrice = shopifyDetail.priceAmount;
      originalCurrency = shopifyDetail.priceCurrency || 'USD';
    }
  }

  if (html) {
    if (!knownStoreName) {
      const siteNameMatch =
        html.match(/<meta[^>]+property=["']og:site_name["'][^>]+content=["']([^"']{2,60})["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']{2,60})["'][^>]+property=["']og:site_name["']/i);
      const parsedSite = siteNameMatch ? decodeHtmlEntities(siteNameMatch[1]) : '';
      if (parsedSite && !isGarbagePageTitle(parsedSite)) storeName = parsedSite;
    }
    const ldProd = extractJsonLdProduct(html);
    if (!title && ldProd.name) {
      title = ldProd.name;
      fetchedMeta = true;
    }
    if (!imageUrl && ldProd.image) imageUrl = ldProd.image;
    if (!originalPrice && ldProd.priceAmount > 0 && ldProd.priceCurrency) {
      originalPrice = ldProd.priceAmount;
      originalCurrency = ldProd.priceCurrency;
    }

    if (!title) {
      const ogTitleMatch =
        html.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']{2,200})["']/i) ||
        html.match(/<meta[^>]+content=["']([^"']{2,200})["'][^>]+property=["']og:title["']/i) ||
        html.match(/<title[^>]*>([^<]{2,200})<\/title>/i);
      if (ogTitleMatch) {
        const cleanTitle = decodeHtmlEntities(ogTitleMatch[1]);
        if (!isGarbagePageTitle(cleanTitle)) {
          title = cleanTitle.slice(0, 140);
          fetchedMeta = true;
        }
      }
    }
    if (!title) {
      const cafe24NameMatch = html.match(/product_name\s*=\s*['"]([^'"]{3,160})['"]/i);
      if (cafe24NameMatch) {
        const cleanName = decodeHtmlEntities(cafe24NameMatch[1]);
        if (!isGarbagePageTitle(cleanName)) {
          title = cleanName.slice(0, 140);
          fetchedMeta = true;
        }
      }
    }
    if (!imageUrl) {
      const allOgImgs = [
        ...html.matchAll(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']{5,400})["']/gi),
        ...html.matchAll(/<meta[^>]+content=["']([^"']{5,400})["'][^>]+property=["']og:image["']/gi),
      ]
        .map((m) => decodeHtmlEntities(m[1]))
        .filter((u) => /^https?:\/\//i.test(u));
      if (allOgImgs.length > 0) {
        imageUrl = allOgImgs.find((u) => !/meta_logo|\/logo\.png/i.test(u)) || allOgImgs[0];
      }
    }
    if (!originalPrice) {
      const metaSaleAmt =
        html.match(/<meta[^>]+property=["']product:sale_price:amount["'][^>]+content=["']([\d,.]+)["']/i) ||
        html.match(/<meta[^>]+content=["']([\d,.]+)["'][^>]+property=["']product:sale_price:amount["']/i);
      const metaSaleCurr =
        html.match(/<meta[^>]+property=["']product:sale_price:currency["'][^>]+content=["']([A-Za-z]{3})["']/i) ||
        html.match(/<meta[^>]+content=["']([A-Za-z]{3})["'][^>]+property=["']product:sale_price:currency["']/i);
      const metaAmount =
        metaSaleAmt ||
        html.match(/<meta[^>]+property=["'](?:product|og):price:amount["'][^>]+content=["']([\d,.]+)["']/i) ||
        html.match(/<meta[^>]+content=["']([\d,.]+)["'][^>]+property=["'](?:product|og):price:amount["']/i);
      const metaCurr = metaSaleAmt
        ? metaSaleCurr
        : html.match(/<meta[^>]+property=["'](?:product|og):price:currency["'][^>]+content=["']([A-Za-z]{3})["']/i) ||
          html.match(/<meta[^>]+content=["']([A-Za-z]{3})["'][^>]+property=["'](?:product|og):price:currency["']/i);
      if (metaAmount) {
        const num = Number(String(metaAmount[1]).replace(/,/g, ''));
        const curr = String(metaCurr?.[1] || 'KRW').toUpperCase();
        if (Number.isFinite(num) && num > 0 && isSupportedCurrency(curr)) {
          originalPrice = num;
          originalCurrency = curr;
        }
      }
    }
    if (!originalPrice) {
      const cafe24PriceMatch = html.match(/product_(?:sale_)?price\s*=\s*['"]?([\d,]{3,12})['"]?/i);
      if (cafe24PriceMatch) {
        const num = Math.round(Number(cafe24PriceMatch[1].replace(/,/g, '')));
        if (Number.isFinite(num) && num >= 500 && num <= 50_000_000) {
          originalPrice = num;
          originalCurrency = 'KRW';
        }
      }
    }
    if (!originalPrice) {
      const itemPropAmt =
        html.match(/itemprop=["']price["'][^>]+content=["']([\d,.]+)["']/i) ||
        html.match(/content=["']([\d,.]+)["'][^>]+itemprop=["']price["']/i);
      const itemPropCurr =
        html.match(/itemprop=["']priceCurrency["'][^>]+content=["']([A-Za-z]{3})["']/i) ||
        html.match(/content=["']([A-Za-z]{3})["'][^>]+itemprop=["']priceCurrency["']/i);
      if (itemPropAmt) {
        const num = Number(String(itemPropAmt[1]).replace(/,/g, ''));
        const curr = String(itemPropCurr?.[1] || 'KRW').toUpperCase();
        if (Number.isFinite(num) && num > 0 && isSupportedCurrency(curr)) {
          originalPrice = num;
          originalCurrency = curr;
        }
      }
    }
    if (!originalPrice) {
      const inlineCurrMatch = html.match(/["']currencyCode["']\s*:\s*["']([A-Z]{3})["']/);
      const inlinePriceMatch = html.match(
        /["'](?:maxBenefitPrice|salePrice|finalPrice|goodsPrice|dispPrice|prdtSaleAmt)["']\s*:\s*["']?([\d,.]{2,14})["']?/i,
      );
      if (inlinePriceMatch) {
        const num = Number(String(inlinePriceMatch[1]).replace(/,/g, ''));
        const curr = String(inlineCurrMatch?.[1] || 'KRW').toUpperCase();
        if (Number.isFinite(num) && num > 0 && isSupportedCurrency(curr)) {
          originalPrice = num;
          originalCurrency = curr;
        }
      }
    }
    if (!originalPrice) {
      const textWonMatch = html.match(/(\d{1,3}(?:,\d{3})+)\s*원/);
      if (textWonMatch) {
        const num = Math.round(Number(textWonMatch[1].replace(/,/g, '')));
        if (Number.isFinite(num) && num >= 500 && num <= 50_000_000) {
          originalPrice = num;
          originalCurrency = 'KRW';
        }
      }
    }
  }

  if (!title) {
    title = extractReadableSlugTitle(parsedUrl);
  }

  if (originalPrice > 0) {
    if (originalCurrency === 'KRW') {
      priceKrw = Math.round(originalPrice);
    } else if (isSupportedCurrency(originalCurrency)) {
      const rates = await getCachedKrwExchangeRates();
      const ratePerKrw = Number(rates[originalCurrency] || 0);
      if (ratePerKrw > 0) {
        priceKrw = Math.max(1000, Math.round(originalPrice / ratePerKrw / 500) * 500);
        priceConverted = true;
        if (originalCurrency === 'USD') {
          priceUsd = originalPrice;
          priceConvertedFromUsd = true;
          usdToKrwRate = Number((1 / ratePerKrw).toFixed(2));
        }
      }
    }
  }

  const formatOrigPrice = (amt, curr) => {
    if (curr === 'VND') return `${Math.round(amt).toLocaleString('vi-VN')}₫`;
    if (curr === 'USD') return `US$${amt.toFixed(2)}`;
    if (curr === 'KRW') return `₩${Math.round(amt).toLocaleString('en-US')} KRW`;
    return `${amt.toLocaleString('en-US')} ${curr}`;
  };

  let note = `Đã nhận diện store ${storeName}`;
  if (productCode) note += ` (mã ${productCode})`;
  if (priceKrw > 0 && priceConverted) {
    note += ` · Đã lấy giá ${formatOrigPrice(originalPrice, originalCurrency)}${discountRate > 0 ? ` (giảm ${discountRate}%)` : ''} quy đổi ≈ ₩${priceKrw.toLocaleString('en-US')} KRW và tự điền vào máy tính!`;
  } else if (priceKrw > 0) {
    note += ` · Đã lấy giá ₩${priceKrw.toLocaleString('en-US')} KRW và tự điền vào máy tính!`;
  } else if (title) {
    note += ' · Đã lấy tên sản phẩm — trang web không công khai giá tĩnh, bạn nhập giá Won trên web vào ô trên để tính nhé.';
  } else {
    note += ' — web Hàn chặn đọc giá/tên tự động từ máy chủ, bạn nhập tên ngắn & giá Won trên web vào ô trên để tính ngay nhé!';
  }

  return res.json({
    ok: true,
    storeName,
    title,
    productCode,
    priceKrw,
    originalPrice,
    originalCurrency,
    priceConverted,
    priceUsd,
    originalPriceUsd,
    discountRate,
    priceConvertedFromUsd,
    usdToKrwRate,
    imageUrl,
    fetchedMeta,
    note,
  });
});

app.get('/api/shop', async (_req, res) => {
  try {
    const { bundle, cacheStatus } = await getCachedShopBundle(getShopBundle);
    res.setHeader('X-AIN-Cache', cacheStatus);
    res.json(bundle);
  } catch (err) {
    res.status(500).json({ error: 'Không đọc được dữ liệu cửa hàng.' });
  }
});

function escapeHtmlText(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

app.get('/api/instagram-qr.svg', async (req, res) => {
  try {
    const { bundle } = await getCachedShopBundle(getShopBundle);
    const defaultIgUrl =
      bundle?.shop?.instagramUrl && /^https:\/\//i.test(bundle.shop.instagramUrl)
        ? bundle.shop.instagramUrl
        : 'https://www.instagram.com/ain2026_?avpt=MWVmbTF2bjAzdGV4eA%3D%3D';
    const rawMsg = String(req.query.m || '').trim().slice(0, 900);
    let targetUrl = defaultIgUrl;
    if (rawMsg) {
      const proto = String(req.get('x-forwarded-proto') || req.protocol || 'http')
        .split(',')[0]
        .trim();
      const host = String(req.get('host') || 'localhost:3099').trim();
      targetUrl = `${proto}://${host}/qr-order?m=${encodeURIComponent(rawMsg)}`;
    }
    const svg = await QRCode.toString(targetUrl, {
      type: 'svg',
      errorCorrectionLevel: rawMsg ? 'L' : 'M',
      margin: 2,
      width: 280,
      color: { dark: '#9A142B', light: '#ffffff' },
    });
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(svg);
  } catch {
    res.status(500).send('QR error');
  }
});

app.get('/qr-order', async (req, res) => {
  try {
    const { bundle } = await getCachedShopBundle(getShopBundle);
    const shop = bundle?.shop || {};
    const shopName = String(shop.name || 'AIN').trim();
    const igHandle = String(shop.handle || '@ain2026_').trim();
    const igUrl =
      shop.instagramUrl && /^https:\/\//i.test(shop.instagramUrl)
        ? shop.instagramUrl.trim()
        : 'https://www.instagram.com/ain2026_?avpt=MWVmbTF2bjAzdGV4eA%3D%3D';
    const logoSrc = String(shop.logoImage || '/images/ain-logo.jpg?v=da4').trim();
    const orderMsg = String(req.query.m || '').trim().slice(0, 900);
    const previewOnly = String(req.query.preview || '') === '1';

    const safeShopName = escapeHtmlText(shopName);
    const safeIgHandle = escapeHtmlText(igHandle);
    const safeIgUrlAttr = escapeHtmlText(igUrl);
    const safeLogoSrc = escapeHtmlText(logoSrc);
    const safeOrderMsgHtml = escapeHtmlText(
      orderMsg || `Chào ${shopName} (${igHandle}), mình muốn hỏi mua / nhờ pick đồ Hàn nhé!`,
    );

    const jsOrderMsg = JSON.stringify(orderMsg).replace(/</g, '\\u003c');
    const jsIgUrl = JSON.stringify(igUrl).replace(/</g, '\\u003c');
    const jsPreview = previewOnly ? 'true' : 'false';

    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.send(`<!doctype html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeShopName} (${safeIgHandle}) — Chuyển nhanh tới Instagram</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,SOFT,wght@9..144,80,600&family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet" />
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      padding: 20px 14px;
      display: flex;
      align-items: center;
      justify-content: center;
      font-family: 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif;
      background-color: #FFFFFF;
      background-image:
        radial-gradient(rgba(196, 30, 58, 0.05) 1px, transparent 1px),
        radial-gradient(circle at 12% 10%, rgba(255, 229, 235, 0.8) 0%, transparent 45%),
        radial-gradient(circle at 88% 90%, rgba(196, 30, 58, 0.06) 0%, transparent 45%);
      background-size: 20px 20px, 100% 100%, 100% 100%;
      color: #1E0F12;
    }
    .card {
      width: min(460px, 100%);
      background: #FFFFFF;
      border: 1px solid rgba(196, 30, 58, 0.18);
      border-radius: 22px;
      padding: 22px 20px;
      box-shadow: 0 24px 48px -20px rgba(196, 30, 58, 0.25);
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .head {
      display: flex;
      align-items: center;
      gap: 12px;
    }
    .logo {
      width: 46px;
      height: 46px;
      border-radius: 12px;
      object-fit: cover;
      border: 1px solid rgba(196, 30, 58, 0.24);
      flex-shrink: 0;
    }
    h1 {
      margin: 0;
      font-family: 'Fraunces', Georgia, serif;
      font-size: 21px;
      color: #C41E3A;
      line-height: 1.2;
    }
    .sub {
      font-size: 12.5px;
      color: #594247;
      margin-top: 2px;
    }
    .status {
      padding: 10px 13px;
      border-radius: 14px;
      background: #FFF0F3;
      border: 1px solid rgba(196, 30, 58, 0.22);
      color: #9A142B;
      font-size: 13px;
      font-weight: 600;
      line-height: 1.45;
    }
    .status.ok {
      background: #EEF9F2;
      border-color: rgba(25, 130, 78, 0.3);
      color: #13613C;
    }
    .msg-label {
      font-size: 12px;
      font-weight: 600;
      color: #594247;
    }
    pre {
      margin: 0;
      padding: 12px 13px;
      border-radius: 14px;
      background: #FDF5F7;
      border: 1px solid rgba(196, 30, 58, 0.14);
      font-family: inherit;
      font-size: 12.8px;
      line-height: 1.5;
      white-space: pre-wrap;
      word-break: break-word;
      color: #1E0F12;
      max-height: 220px;
      overflow-y: auto;
    }
    .btn-main {
      width: 100%;
      border: none;
      border-radius: 999px;
      padding: 13px 18px;
      background: linear-gradient(135deg, #D42240 0%, #B01530 100%);
      color: #FFFFFF;
      font-family: inherit;
      font-size: 14px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 12px 24px -10px rgba(196, 30, 58, 0.62);
    }
    .btn-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .btn-sec {
      border-radius: 999px;
      padding: 10px 12px;
      border: 1px solid rgba(196, 30, 58, 0.24);
      background: #FFFFFF;
      color: #1E0F12;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      text-decoration: none;
      text-align: center;
    }
    .zero-pii {
      font-size: 11.5px;
      color: #876D73;
      text-align: center;
      line-height: 1.4;
    }
  </style>
</head>
<body>
  <main class="card">
    <div class="head">
      <img class="logo" src="${safeLogoSrc}" alt="${safeShopName}" />
      <div>
        <h1>${safeShopName} · ${safeIgHandle}</h1>
        <div class="sub">Quét QR đặt món · Chuyển thẳng sang Instagram shop</div>
      </div>
    </div>

    <div id="statusBox" class="status">
      Đang chuẩn bị tin nhắn đặt hàng và mở Instagram ${safeIgHandle}...
    </div>

    <div>
      <div class="msg-label">Nội dung đơn hàng sẵn sàng để Dán (Paste):</div>
      <pre id="msgPre">${safeOrderMsgHtml}</pre>
    </div>

    <button id="goBtn" type="button" class="btn-main">
      Sao chép tin nhắn &amp; Mở Instagram ${safeIgHandle} →
    </button>

    <div class="btn-row">
      <button id="copyBtn" type="button" class="btn-sec">Chỉ sao chép tin nhắn</button>
      <a id="stayLink" class="btn-sec" href="${safeIgUrlAttr}" rel="noopener noreferrer">Mở Instagram ngay</a>
    </div>

    <div class="zero-pii">
      Website không lưu thông tin đơn hàng hay dữ liệu cá nhân lên máy chủ.
    </div>
  </main>

  <script>
    (function () {
      var ORDER_MSG = ${jsOrderMsg};
      var IG_URL = ${jsIgUrl};
      var PREVIEW_ONLY = ${jsPreview};
      var statusBox = document.getElementById('statusBox');
      var goBtn = document.getElementById('goBtn');
      var copyBtn = document.getElementById('copyBtn');
      var redirectTimer = null;

      async function copyText(text) {
        if (!text) return false;
        try {
          if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(text);
            return true;
          }
        } catch (e) {}
        try {
          var ta = document.createElement('textarea');
          ta.value = text;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.focus();
          ta.select();
          var ok = document.execCommand('copy');
          document.body.removeChild(ta);
          return !!ok;
        } catch (e2) {
          return false;
        }
      }

      function setStatus(text, isOk) {
        statusBox.textContent = text;
        if (isOk) statusBox.classList.add('ok');
        else statusBox.classList.remove('ok');
      }

      goBtn.addEventListener('click', async function () {
        if (redirectTimer) {
          clearTimeout(redirectTimer);
          redirectTimer = null;
        }
        var textToCopy = ORDER_MSG || (document.getElementById('msgPre').textContent || '');
        var ok = await copyText(textToCopy);
        if (ok) {
          setStatus('✓ Đã sao chép tin nhắn! Đang mở Instagram...', true);
        }
        window.location.href = IG_URL;
      });

      copyBtn.addEventListener('click', async function () {
        if (redirectTimer) {
          clearTimeout(redirectTimer);
          redirectTimer = null;
        }
        var textToCopy = ORDER_MSG || (document.getElementById('msgPre').textContent || '');
        var ok = await copyText(textToCopy);
        setStatus(
          ok
            ? '✓ Đã sao chép tin nhắn! Bấm "Mở Instagram ngay" và Dán (Paste) gửi shop nhé.'
            : 'Trình duyệt chặn tự động chép — bạn nhấn giữ khung chữ trên để chép rồi mở Instagram nhé.',
          ok
        );
      });

      window.addEventListener('DOMContentLoaded', async function () {
        if (PREVIEW_ONLY) {
          setStatus('Chế độ xem trước trang quét QR: khi quét bằng điện thoại thật, trang sẽ tự chép tin nhắn & chuyển sang Instagram.', false);
          return;
        }
        if (!ORDER_MSG) {
          setStatus('Đang chuyển hướng thẳng sang Instagram của shop...', true);
          redirectTimer = setTimeout(function () {
            window.location.href = IG_URL;
          }, 800);
          return;
        }
        var copied = await copyText(ORDER_MSG);
        if (copied) {
          setStatus('✓ Đã tự động sao chép tin nhắn đặt hàng! Đang mở Instagram — chỉ cần Dán (Paste) gửi shop nha.', true);
          redirectTimer = setTimeout(function () {
            window.location.href = IG_URL;
          }, 1100);
        } else {
          setStatus('Chạm 1 nút hồng bên dưới để tự động sao chép tin nhắn & mở thẳng Instagram nhé (do iOS/trình duyệt yêu cầu chạm xác nhận).', false);
        }
      });
    })();
  </script>
</body>
</html>`);
  } catch {
    res.status(500).send('QR handoff error');
  }
});

app.get('/api/images/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (imageMemoryCache.has(id)) {
      const cached = imageMemoryCache.get(id);
      res.setHeader('Content-Type', cached.mimeType);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return res.send(cached.buffer);
    }
    const img = await getUploadedImage(id);
    if (!img) {
      return res.status(404).send('Not found');
    }
    if (imageMemoryCache.size > 60) {
      const firstKey = imageMemoryCache.keys().next().value;
      imageMemoryCache.delete(firstKey);
    }
    imageMemoryCache.set(id, img);
    res.setHeader('Content-Type', img.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(img.buffer);
  } catch {
    res.status(500).send('Image read error');
  }
});

app.post('/api/admin/login', async (req, res) => {
  try {
    const { username, password } = req.body || {};
    const auth = await authenticateAdmin(username, password);
    const secrets = await getAdminShopSecrets();
    setAdminSessionCookie(req, res, auth.token);
    res.json({
      ok: true,
      user: auth.user,
      expiresAt: auth.expiresAt,
      secrets,
    });
  } catch (err) {
    res.status(401).json({ ok: false, error: err instanceof Error ? err.message : 'Đăng nhập thất bại.' });
  }
});

app.post('/api/admin/logout', async (req, res) => {
  try {
    const token = extractAdminToken(req);
    await revokeAdminSession(token);
  } catch {
    // ignore
  }
  clearAdminSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/admin/me', async (req, res) => {
  try {
    const token = extractAdminToken(req);
    const session = await getAdminSession(token);
    if (!session) {
      return res.json({ ok: true, authenticated: false });
    }
    const secrets = await getAdminShopSecrets();
    const alertSnap = getUnreadAlertSnapshot();
    const liveStats = getLiveChatStats();
    res.json({
      ok: true,
      authenticated: true,
      user: {
        id: session.userId,
        username: session.username,
        displayName: session.displayName,
        role: session.role || 'owner',
      },
      secrets,
      liveChatUnreadCount: liveStats.unreadForAdmin,
      unreadAlertsCount: alertSnap.unreadCount + liveStats.unreadForAdmin,
      unreadTickerItems: alertSnap.recentUnread,
    });
  } catch {
    res.json({ ok: true, authenticated: false });
  }
});

app.post('/api/admin/change-password', requireAdmin, async (req, res) => {
  try {
    const { currentPassword, newPassword, newUsername } = req.body || {};
    const out = await changeAdminPassword(
      req.adminUser.userId,
      currentPassword,
      newPassword,
      newUsername,
    );
    res.json({ ok: true, username: out.username });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Không cập nhật được tài khoản.' });
  }
});

function verifyImageMagicBytes(mimeType, buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 12) return false;
  if (mimeType === 'image/jpeg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mimeType === 'image/png') {
    return (
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    );
  }
  if (mimeType === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

app.post('/api/admin/upload-image', requireAdmin, async (req, res) => {
  try {
    const dataUrl = String(req.body?.dataUrl || '').trim();
    const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      return res.status(400).json({ ok: false, error: 'Định dạng ảnh không hợp lệ (chỉ hỗ trợ JPG, JPEG, PNG, WebP).' });
    }
    const mimeType = match[1].toLowerCase();
    const rawBuf = Buffer.from(match[2], 'base64');
    if (rawBuf.length === 0 || rawBuf.length > 2_500_000) {
      return res.status(400).json({ ok: false, error: 'Dung lượng ảnh sau tối ưu vượt quá 2.5 MB.' });
    }
    if (!verifyImageMagicBytes(mimeType, rawBuf)) {
      return res.status(400).json({
        ok: false,
        error: 'Nội dung tệp không khớp chữ ký ảnh JPG/PNG/WebP hợp lệ (bị từ chối vì lý do bảo mật).',
      });
    }
    const saved = await saveUploadedImage({
      mimeType,
      dataBase64: rawBuf.toString('base64'),
    });
    res.status(201).json({ ok: true, ...saved });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Không tải được ảnh lên.' });
  }
});

app.get('/api/admin/products', requireAdmin, async (_req, res) => {
  try {
    const products = await listAllProductsAdmin();
    res.json({ ok: true, products });
  } catch {
    res.status(500).json({ ok: false, error: 'Không tải được danh sách kho hàng.' });
  }
});

app.put('/api/shop/settings', requireOwner, async (req, res) => {
  try {
    const updatedShop = await updateShopSettings(req.body || {});
    const secrets = await getAdminShopSecrets();
    invalidateShopCache();
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'UPDATE_SETTINGS',
      target: updatedShop.handle || '@ain2026_',
      detail: 'Cập nhật cài đặt shop / tỷ giá / banner',
    });
    res.json({ ok: true, shop: updatedShop, secrets });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không lưu được cài đặt shop.';
    res
      .status(msg.includes('ký tự') || msg.includes('https://') ? 400 : 500)
      .json({ error: msg });
  }
});

app.post('/api/products', requireAdmin, async (req, res) => {
  try {
    const product = await createProduct(req.body || {});
    invalidateShopCache();
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'CREATE_PRODUCT',
      target: product.name,
      detail: `${product.id} · ${formatServerPriceRangeOrFixed(product.price, product.priceMin, product.priceMax)}`,
    });
    res.status(201).json({ ok: true, product });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không thêm được sản phẩm.';
    res.status(400).json({ error: msg });
  }
});

app.put('/api/products/:id', requireAdmin, async (req, res) => {
  try {
    const product = await updateProduct(req.params.id, req.body || {});
    invalidateShopCache();
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'UPDATE_PRODUCT',
      target: product.name,
      detail: `${product.id} · ${product.isActive === false ? 'Ẩn' : 'Hiển thị'}`,
    });
    res.json({ ok: true, product });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không cập nhật được sản phẩm.';
    res.status(msg.includes('Không tìm thấy') ? 404 : 400).json({ error: msg });
  }
});

app.patch('/api/products/:id/stock', requireAdmin, async (req, res) => {
  try {
    const product = await updateProductStock(req.params.id, req.body || {});
    invalidateShopCache();
    const statusLabel =
      product.stockStatus === 'out_of_stock'
        ? 'Hết hàng'
        : product.stockStatus === 'in_stock'
          ? 'Còn hàng'
          : 'Nhận pick Hàn';
    const qtyLabel = product.stockQty === null || product.stockQty === undefined ? '∞' : String(product.stockQty);
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'UPDATE_STOCK',
      target: product.name,
      detail: `${statusLabel} · SL kho: ${qtyLabel}`,
    });
    res.json({ ok: true, product });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không cập nhật được tồn kho.';
    res.status(msg.includes('Không tìm thấy') ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/products/:id/view', async (req, res) => {
  try {
    const token = extractAdminToken(req);
    if (token) {
      const adminSession = await getAdminSession(token).catch(() => null);
      if (adminSession) {
        return res.json({ ok: true, counted: false, reason: 'admin_skipped' });
      }
    }
    const result = await incrementProductView(req.params.id);
    if (!result) {
      return res.status(404).json({ ok: false, error: 'Không tìm thấy sản phẩm.' });
    }
    return res.json({
      ok: true,
      counted: true,
      productId: String(req.params.id),
      viewCount: result.viewCount,
    });
  } catch {
    return res.status(500).json({ ok: false, error: 'Không ghi nhận được lượt xem.' });
  }
});

app.delete('/api/products/:id', requireOwner, async (req, res) => {
  try {
    await deleteProduct(req.params.id);
    invalidateShopCache();
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'DELETE_PRODUCT',
      target: req.params.id,
      detail: 'Xoá sản phẩm khỏi kho',
    });
    res.json({ ok: true, id: req.params.id });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không xóa được sản phẩm.';
    res.status(msg.includes('Không tìm thấy') ? 404 : 400).json({ error: msg });
  }
});

app.get('/api/admin/combos', requireAdmin, async (_req, res) => {
  try {
    const combos = await listCombosAdmin();
    res.json({ ok: true, combos });
  } catch {
    res.status(500).json({ ok: false, error: 'Không tải được danh sách Combo.' });
  }
});

app.post('/api/admin/combos', requireAdmin, async (req, res) => {
  try {
    const combo = await createCombo(req.body || {});
    invalidateShopCache();
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'CREATE_COMBO',
      target: combo.name,
      detail: `${combo.products.length} món`,
    });
    res.status(201).json({ ok: true, combo });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Không tạo được Combo.',
    });
  }
});

app.put('/api/admin/combos/:id', requireAdmin, async (req, res) => {
  try {
    const combo = await updateCombo(req.params.id, req.body || {});
    invalidateShopCache();
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'UPDATE_COMBO',
      target: combo.name,
      detail: combo.isActive ? 'Hiển thị' : 'Ẩn',
    });
    res.json({ ok: true, combo });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không cập nhật được Combo.';
    res.status(msg.includes('Không tìm thấy') ? 404 : 400).json({ ok: false, error: msg });
  }
});

app.delete('/api/admin/combos/:id', requireOwner, async (req, res) => {
  try {
    await deleteCombo(req.params.id);
    invalidateShopCache();
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'DELETE_COMBO',
      target: req.params.id,
      detail: 'Xoá Combo',
    });
    res.json({ ok: true, id: req.params.id });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không xoá được Combo.';
    res.status(msg.includes('Không tìm thấy') ? 404 : 400).json({ ok: false, error: msg });
  }
});

function resolvePublicOrigin(req) {
  const configured = String(process.env.KEEP_ALIVE_URL || process.env.RENDER_EXTERNAL_URL || '').trim();
  if (/^https?:\/\//i.test(configured)) return configured.replace(/\/+$/, '');
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'ain-korea.onrender.com').split(',')[0].trim();
  return `${proto}://${host}`;
}

function scheduleAsyncZeroPiiEmail({ ip, source, itemSummary, itemCount, shop, replyUrl = '' }) {
  const now = Date.now();
  if (ip) {
    const prevEmailTs = emailRateMap.get(ip) || 0;
    if (now - prevEmailTs < EMAIL_ALERT_COOLDOWN_MS) return;
    emailRateMap.set(ip, now);
    if (emailRateMap.size > 500) {
      for (const [k, ts] of emailRateMap.entries()) {
        if (now - ts > 120_000) emailRateMap.delete(k);
      }
    }
  }
  void (async () => {
    try {
      const emailCfg = await getEmailAlertConfig();
      if (!emailCfg.enabled || emailCfg.activeChannel === 'none') {
        if (!process.env.EMAIL_WEBHOOK_TEST_URL) return;
      }
      await sendZeroPiiAlertEmail({
        config: emailCfg,
        shop,
        source,
        itemSummary,
        itemCount,
        isTest: false,
        replyUrl,
      });
    } catch {
      // Non-fatal: web alert already delivered
    }
  })();
}

app.post('/api/live-chat/message', async (req, res) => {
  try {
    const adminToken = extractAdminToken(req);
    const adminSession = adminToken ? await getAdminSession(adminToken).catch(() => null) : null;
    if (adminSession) {
      return res.status(403).json({
        ok: false,
        isAdmin: true,
        error:
          'Bạn đang đăng nhập tài khoản Chủ shop — hãy trả lời khách qua khung Chủ shop (hoặc mở cửa sổ Ẩn danh để thử đóng vai khách).',
      });
    }

    const ip =
      String(req.headers['x-forwarded-for'] || req.ip || 'anon')
        .split(',')[0]
        .trim() || 'anon';
    const now = Date.now();
    const prevChat = chatRateMap.get(ip) || 0;
    if (now - prevChat < 1200) {
      return res.status(429).json({ ok: false, error: 'Bạn nhắn hơi nhanh, chờ 1 giây nhé.' });
    }
    chatRateMap.set(ip, now);

    const { bundle } = await getCachedShopBundle(getShopBundle);
    const productNames = Array.isArray(req.body?.productNames)
      ? req.body.productNames.slice(0, 3).map((v) => sanitizeAlertLabel(v)).filter(Boolean)
      : [];

    const result = postBuyerMessage({
      roomId: req.body?.roomId,
      text: req.body?.text,
      productNames,
    });

    const preview = result.message.text.slice(0, 72);
    pushEphemeralAlert({
      source: 'live_chat',
      itemSummary: `${result.room.label}: ${preview}`,
      itemCount: productNames.length,
      roomId: result.room.roomId,
    });
    if (result.shouldEmailNotify) {
      const replyUrl = `${resolvePublicOrigin(req)}/?adminTab=chat`;
      scheduleAsyncZeroPiiEmail({
        ip: '',
        source: 'live_chat',
        itemSummary: `${result.room.label}: "${result.message.text.slice(0, 140)}"`,
        itemCount: productNames.length,
        shop: bundle?.shop,
        replyUrl,
      });
    }

    res.json({
      ok: true,
      roomId: result.room.roomId,
      label: result.room.label,
      message: result.message,
      hadPii: result.hadPii,
    });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Không gửi được tin nhắn.',
    });
  }
});

app.get('/api/live-chat/messages', (req, res) => {
  const roomId = String(req.query.roomId || '').trim();
  const markRead = String(req.query.markRead || '') === '1';
  if (!roomId) {
    return res.json({ ok: true, exists: false, messages: [], unreadForBuyer: 0 });
  }
  const snap = getBuyerRoom(roomId, markRead);
  res.json({ ok: true, ...snap });
});

app.get('/api/admin/live-chat/rooms', requireAdmin, (_req, res) => {
  const data = listAdminRooms();
  res.json({ ok: true, ephemeral: true, ttlMinutes: 120, ...data });
});

app.post('/api/admin/live-chat/rooms/:roomId/reply', requireAdmin, (req, res) => {
  try {
    const out = postAdminReply({
      roomId: req.params.roomId,
      text: req.body?.text,
    });
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Không gửi được trả lời.',
    });
  }
});

app.post('/api/admin/live-chat/rooms/:roomId/read', requireAdmin, (req, res) => {
  const found = markRoomReadByAdmin(req.params.roomId);
  res.json({ ok: true, found, ...listAdminRooms() });
});

app.delete('/api/admin/live-chat/rooms/:roomId', requireAdmin, (req, res) => {
  const deleted = deleteRoom(req.params.roomId);
  res.json({ ok: true, deleted, ...listAdminRooms() });
});

app.delete('/api/admin/live-chat/rooms', requireAdmin, (_req, res) => {
  const cleared = clearAllRooms();
  res.json({ ok: true, cleared, rooms: [], totalUnreadForAdmin: 0 });
});

app.post('/api/ping-alert', async (req, res) => {
  try {
    // Distinguish logged-in Shop Admin actions from real Customer inquiries
    const adminToken = extractAdminToken(req);
    if (adminToken) {
      const adminSession = await getAdminSession(adminToken).catch(() => null);
      if (adminSession) {
        return res.json({ ok: true, skipped: 'admin_session', ephemeral: true });
      }
    }

    const ip =
      String(req.headers['x-forwarded-for'] || req.ip || 'anon')
        .split(',')[0]
        .trim() || 'anon';
    const now = Date.now();
    const prevTs = pingRateMap.get(ip) || 0;
    if (now - prevTs < 2500) {
      return res.json({ ok: true, throttled: true, ephemeral: true });
    }
    pingRateMap.set(ip, now);
    if (pingRateMap.size > 500) {
      for (const [k, ts] of pingRateMap.entries()) {
        if (now - ts > 60000) pingRateMap.delete(k);
      }
    }

    const rawSource = String(req.body?.source || '').trim();
    const source = ['quick_order', 'chat_ig', 'product_card', 'cart_drawer'].includes(rawSource)
      ? rawSource
      : 'chat_ig';

    const rawRoomId = String(req.body?.roomId || '').trim();
    const safeRoomId = /^[a-zA-Z0-9_-]{8,48}$/.test(rawRoomId) ? rawRoomId : '';

    const rawIds = Array.isArray(req.body?.productIds)
      ? req.body.productIds.slice(0, 5).map((v) => String(v || '').trim()).filter(Boolean)
      : [];
    const rawNames = Array.isArray(req.body?.productNames)
      ? req.body.productNames.slice(0, 5).map((v) => sanitizeAlertLabel(v)).filter(Boolean)
      : [];

    const { bundle } = await getCachedShopBundle(getShopBundle);
    const catalogMap = new Map((bundle?.products || []).map((p) => [p.id, p.name]));

    let resolvedNames = rawIds.map((id) => catalogMap.get(id)).filter(Boolean);
    if (resolvedNames.length === 0 && rawNames.length > 0) {
      resolvedNames = rawNames;
    }

    const itemSummary =
      resolvedNames.length > 0
        ? resolvedNames.slice(0, 3).join(', ')
        : 'Hỏi tư vấn / nhờ pick đồ Hàn';

    const itemCount = Math.max(
      resolvedNames.length,
      Math.min(99, Number(req.body?.itemCount) || 0),
    );

    if (safeRoomId) {
      ensureProactiveRoom({
        roomId: safeRoomId,
        summaryText: itemSummary,
        productNames: resolvedNames,
      });
    }
    pushEphemeralAlert({ source, itemSummary, itemCount, roomId: safeRoomId });
    res.json({ ok: true, ephemeral: true, roomId: safeRoomId });

    scheduleAsyncZeroPiiEmail({
      ip,
      source,
      itemSummary,
      itemCount,
      shop: bundle?.shop,
      replyUrl: `${resolvePublicOrigin(req)}/?adminTab=notifications`,
    });
  } catch {
    res.json({ ok: true, ephemeral: true });
  }
});

app.post('/api/admin/email/test', requireAdmin, async (_req, res) => {
  try {
    const [emailCfg, { bundle }] = await Promise.all([
      getEmailAlertConfig(),
      getCachedShopBundle(getShopBundle),
    ]);
    const result = await sendZeroPiiAlertEmail({
      config: emailCfg,
      shop: bundle?.shop,
      source: 'test',
      itemSummary: 'Kiểm tra kết nối gửi Email tức thì (0% dữ liệu cá nhân)',
      itemCount: 1,
      isTest: true,
    });
    res.status(result.ok ? 200 : 400).json({
      ...result,
      activeChannel: emailCfg.activeChannel,
      stats: getEmailNotifierStats(),
    });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Không kiểm tra được gửi Email.',
    });
  }
});

app.get('/api/admin/alerts', requireAdmin, (_req, res) => {
  const snap = getUnreadAlertSnapshot();
  const liveStats = getLiveChatStats();
  res.json({
    ok: true,
    ephemeral: true,
    ttlMinutes: 60,
    liveChatUnreadCount: liveStats.unreadForAdmin,
    unreadCount: snap.unreadCount + liveStats.unreadForAdmin,
    tickerItems: snap.recentUnread,
    alerts: ephemeralAlerts.map(({ id, source, roomId, title, body, createdAt, isRead }) => ({
      id,
      source,
      roomId: roomId || '',
      title,
      body,
      createdAt,
      isRead,
    })),
  });
});

app.post('/api/admin/alerts/test', requireAdmin, (_req, res) => {
  const alert = pushEphemeralAlert({
    source: 'test',
    itemSummary: 'Tín hiệu mẫu kiểm tra chuông & chữ chạy (RAM tạm thời)',
    itemCount: 1,
  });
  const snap = getUnreadAlertSnapshot();
  res.json({
    ok: true,
    ephemeral: true,
    alert: {
      id: alert.id,
      source: alert.source,
      title: alert.title,
      body: alert.body,
      createdAt: alert.createdAt,
      isRead: alert.isRead,
    },
    unreadCount: snap.unreadCount,
    tickerItems: snap.recentUnread,
  });
});

app.post('/api/admin/alerts/read-all', requireAdmin, (_req, res) => {
  pruneEphemeralAlerts();
  for (const a of ephemeralAlerts) {
    a.isRead = true;
  }
  res.json({ ok: true, unreadCount: 0, tickerItems: [] });
});

app.post('/api/admin/alerts/:id/read', requireAdmin, (req, res) => {
  pruneEphemeralAlerts();
  const targetId = Number(req.params.id);
  const found = ephemeralAlerts.find((a) => a.id === targetId);
  if (found) found.isRead = true;
  const snap = getUnreadAlertSnapshot();
  res.json({ ok: true, unreadCount: snap.unreadCount, tickerItems: snap.recentUnread });
});

app.delete('/api/admin/alerts', requireAdmin, (_req, res) => {
  ephemeralAlerts.length = 0;
  res.json({ ok: true, unreadCount: 0, tickerItems: [] });
});

app.get('/api/admin/sales', requireAdmin, async (_req, res) => {
  try {
    const data = await listConfirmedSales();
    res.json({ ok: true, anonymousOnly: true, ...data });
  } catch {
    res.status(500).json({ ok: false, error: 'Không tải được thống kê đơn đã mua.' });
  }
});

app.post('/api/admin/sales', requireAdmin, async (req, res) => {
  try {
    const sale = await createConfirmedSale(req.body || {}, req.adminUser?.username || 'admin');
    res.status(201).json({ ok: true, sale });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Không lưu được bản ghi xác nhận đã mua.',
    });
  }
});

app.delete('/api/admin/sales/:id', requireAdmin, async (req, res) => {
  try {
    await deleteConfirmedSale(req.params.id);
    res.json({ ok: true, id: Number(req.params.id) });
  } catch (err) {
    res.status(404).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Không xoá được bản ghi thống kê.',
    });
  }
});

app.get('/api/admin/sales/analytics', requireAdmin, async (_req, res) => {
  try {
    const [{ sales, summary }, viewStats] = await Promise.all([
      listConfirmedSales(),
      getTopViewedProducts(10),
    ]);
    const totalOrders = summary.totalOrders;
    const totalRevenue = summary.totalRevenue;
    const avgOrderValue = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;

    const dateMap = new Map();
    const deliveryMap = new Map();
    const itemMap = new Map();

    for (const s of sales) {
      const dateKey = String(s.confirmedAt || '').slice(0, 10) || 'unknown';
      const dEntry = dateMap.get(dateKey) || { date: dateKey, count: 0, revenue: 0 };
      dEntry.count += 1;
      dEntry.revenue += Number(s.totalAmount || 0);
      dateMap.set(dateKey, dEntry);

      const method = String(s.deliveryMethod || '').trim() || 'Chưa phân loại';
      const mEntry = deliveryMap.get(method) || { method, count: 0 };
      mEntry.count += 1;
      deliveryMap.set(method, mEntry);

      const parts = String(s.productSummary || '')
        .split(/\s*[+,|]\s*/)
        .map((x) => x.replace(/^\d+\s*x\s+/i, '').trim())
        .filter(Boolean);
      for (const itemName of parts) {
        const prev = itemMap.get(itemName) || { name: itemName, count: 0 };
        prev.count += 1;
        itemMap.set(itemName, prev);
      }
    }

    const byDate = Array.from(dateMap.values())
      .filter((x) => x.date !== 'unknown')
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-14);

    const byDelivery = Array.from(deliveryMap.values()).sort((a, b) => b.count - a.count);
    const topItems = Array.from(itemMap.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    res.json({
      ok: true,
      anonymousOnly: true,
      totalOrders,
      totalItems: summary.totalItems,
      totalRevenue,
      avgOrderValue,
      byDate,
      byProvince: (summary.byProvince || []).slice(0, 8),
      byDelivery,
      topItems,
      totalViews: viewStats.totalViews,
      topViewed: viewStats.items,
    });
  } catch {
    res.status(500).json({ ok: false, error: 'Không tính được thống kê phân tích.' });
  }
});

app.post('/api/admin/views/reset', requireOwner, async (req, res) => {
  try {
    await resetProductViewCounts();
    invalidateShopCache();
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'reset_view_counts',
      target: 'products',
      detail: 'Đặt lại bộ đếm lượt xem sản phẩm ẩn danh về 0',
    });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ ok: false, error: 'Không đặt lại được bộ đếm lượt xem.' });
  }
});

app.get('/api/admin/backup-export', requireAdmin, async (_req, res) => {
  try {
    const [bundle, products, combos, salesRes, dbStatus] = await Promise.all([
      getShopBundle(),
      listAllProductsAdmin(),
      listCombosAdmin(),
      listConfirmedSales(),
      getDbStatus(),
    ]);
    const s = bundle.shop || {};
    const safeShop = {
      name: s.name,
      handle: s.handle,
      instagramHandle: s.instagramHandle,
      instagramUrl: s.instagramUrl,
      logoImage: s.logoImage,
      avatarImage: s.avatarImage,
      heroImage: s.heroImage,
      heroImagePosition: s.heroImagePosition,
      tagline: s.tagline,
      zaloDisplay: s.zaloDisplay,
      hours: s.hours,
      hoursWeekday: s.hoursWeekday,
      hoursWeekend: s.hoursWeekend,
      location: s.location,
      contactNote: s.contactNote,
      greeting: s.greeting,
      krwRate: s.krwRate,
      pickFeePercent: s.pickFeePercent,
      pickFixedFee: s.pickFixedFee,
      promoBannerEnabled: s.promoBannerEnabled,
      promoBannerText: s.promoBannerText,
      cutoffEnabled: s.cutoffEnabled,
      cutoffWeekday: s.cutoffWeekday,
      cutoffHour: s.cutoffHour,
      cutoffLabel: s.cutoffLabel,
      quickReplies: s.quickReplies,
      vacationEnabled: s.vacationEnabled,
      vacationMessage: s.vacationMessage,
      krwMargin: s.krwMargin,
      proofGallery: s.proofGallery,
    };

    const dateTag = new Date().toISOString().slice(0, 10);
    const payload = {
      exportedAt: new Date().toISOString(),
      version: '2.0',
      dbEngine: dbStatus.engine,
      zeroUserDataCompliant: true,
      shop: safeShop,
      categories: bundle.categories,
      products,
      combos,
      statsSummary: {
        confirmedSalesCount: salesRes.summary.totalOrders,
        totalRevenue: salesRes.summary.totalRevenue,
      },
    };

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="ain-korea-backup-${dateTag}.json"`);
    res.setHeader('Cache-Control', 'no-store');
    res.send(JSON.stringify(payload, null, 2));
  } catch {
    res.status(500).json({ ok: false, error: 'Không xuất được bản sao lưu JSON.' });
  }
});

app.post('/api/admin/backup-restore', requireOwner, async (req, res) => {
  try {
    const mode = req.body?.mode === 'overwrite' ? 'overwrite' : 'merge';
    const backupObj = req.body?.backup && typeof req.body.backup === 'object' ? req.body.backup : req.body;
    const summary = await restoreBackupSnapshot(backupObj, mode);
    invalidateShopCache();
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'RESTORE_BACKUP',
      target: mode,
      detail: `+${summary.restoredProducts} SP, +${summary.restoredCombos} Combo`,
    });
    res.json({ ok: true, ...summary });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Không khôi phục được dữ liệu sao lưu.',
    });
  }
});

app.post('/api/admin/products/bulk-update', requireOwner, async (req, res) => {
  try {
    const result = await bulkUpdateProducts(req.body || {});
    invalidateShopCache();
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'BULK_UPDATE_PRODUCTS',
      target: String(req.body?.category || 'all'),
      detail: `${result.mode}=${result.value} (${result.updatedCount} mẫu)`,
    });
    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Không cập nhật hàng loạt được.',
    });
  }
});

app.put('/api/admin/proof-gallery', requireAdmin, async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const saved = await updateProofGallery(items);
    invalidateShopCache();
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'UPDATE_PROOF_GALLERY',
      target: `${saved.length} ảnh`,
      detail: 'Cập nhật album ảnh đi pick & bill thật',
    });
    res.json({ ok: true, proofGallery: saved });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Lỗi lưu gallery.' });
  }
});

app.get('/api/admin/krw-rate/live', requireAdmin, async (_req, res) => {
  let marketRate = 19.2;
  let source = 'fallback_reference';
  let updatedAt = new Date().toISOString();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const resp = await fetch('https://open.er-api.com/v6/latest/KRW', { signal: controller.signal });
    if (resp.ok) {
      const json = await resp.json();
      const vnd = Number(json?.rates?.VND);
      if (Number.isFinite(vnd) && vnd > 5 && vnd < 100) {
        marketRate = Number(vnd.toFixed(2));
        source = 'open.er-api.com';
        if (json.time_last_update_utc) updatedAt = String(json.time_last_update_utc);
      }
    }
  } catch {
    // fallback quietly
  } finally {
    clearTimeout(timer);
  }
  const { bundle } = await getCachedShopBundle(getShopBundle).catch(() => ({ bundle: { shop: {} } }));
  const margin = Number(bundle?.shop?.krwMargin ?? 0.5);
  const suggestedRate = Number((marketRate + margin).toFixed(2));
  res.json({ ok: true, marketRate, margin, suggestedRate, source, updatedAt });
});

app.post('/api/admin/ai/autofill-product', requireAdmin, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim().slice(0, 120);
    if (!name) return res.status(400).json({ ok: false, error: 'Vui lòng nhập tên sản phẩm trước.' });
    const category = String(req.body?.category || 'other').trim();
    const stores = Array.isArray(req.body?.stores) ? req.body.stores.map(String) : [];
    const storeText = stores.length > 0 ? stores.join(', ') : 'store chính hãng Hàn Quốc';

    const buildLocalAutofill = () => {
      const words = name
        .toLowerCase()
        .split(/\s+/)
        .map((w) => w.replace(/[^a-z0-9à-ỹ]/gi, ''))
        .filter((w) => w.length >= 2)
        .slice(0, 6);
      return JSON.stringify({
        badge: category === 'cosmetic' ? 'Hot Olive Young' : category === 'snack' ? 'Bán chạy Hàn' : 'Mẫu tuyển chọn',
        shortDesc: `${name} — tuyển chọn mua hộ trực tiếp tại ${storeText}, kèm ảnh bill store gốc.`,
        description: `${name} là lựa chọn được ưa chuộng tại Hàn Quốc (${storeText}). Dịch vụ mua hộ AIN kiểm tra kỹ hạn sử dụng, chụp ảnh sản phẩm thực tế và gửi kèm bill gốc khi giao hàng về Việt Nam.`,
        details: [
          `Mua hộ trực tiếp tại ${storeText}, có ảnh bill store đối chiếu`,
          'Kiểm tra kỹ mẫu mã, màu sắc & đóng gói chống sốc trước khi gửi',
          'Nhắn Instagram @ain2026_ để kiểm tra tồn kho và chi phí vận chuyển',
        ],
        tags: Array.from(new Set([category, ...words])).slice(0, 8),
      });
    };

    const prompt = [
      'Bạn là trợ lý soạn mô tả sản phẩm cho shop dịch vụ mua hộ hàng Hàn Quốc AIN.',
      'Hãy trả về ĐÚNG 1 JSON object tiếng Việt tự nhiên, súc tích, không bịa công dụng y tế, nhấn mạnh dịch vụ mua hộ kèm bill store:',
      '{"badge":"nhãn ngắn <=20 ký tự","shortDesc":"1 câu mô tả ngắn <=110 ký tự","description":"2 câu mô tả hấp dẫn","details":["ý 1","ý 2","ý 3"],"tags":["tag1","tag2","tag3","tag4"]}',
    ].join('\n');

    const aiRes = await sharedRouter.routeCompletion({
      task: 'ain_admin_autofill_v1',
      systemPrompt: prompt,
      userPrompt: `Tên sản phẩm: "${name}" | Nhóm: "${category}" | Nơi mua hộ: ${storeText}`,
      maxTokens: 420,
      temperature: 0.4,
      maxTotalMs: 12_000,
      expectJson: true,
      localFallbackFn: buildLocalAutofill,
    });

    const parsed = extractJsonObject(aiRes.text) || JSON.parse(buildLocalAutofill());
    res.json({
      ok: true,
      badge: sanitizeVietnameseAiText(parsed.badge).slice(0, 32),
      shortDesc: sanitizeVietnameseAiText(parsed.shortDesc).slice(0, 180),
      description: sanitizeVietnameseAiText(parsed.description).slice(0, 600),
      details: Array.isArray(parsed.details)
        ? parsed.details.map((x) => sanitizeVietnameseAiText(x)).filter(Boolean).slice(0, 6)
        : [],
      tags: Array.isArray(parsed.tags)
        ? parsed.tags.map((x) => String(x || '').trim()).filter(Boolean).slice(0, 8)
        : [],
    });
  } catch {
    res.status(500).json({ ok: false, error: 'Chưa tạo được mô tả tự động lúc này.' });
  }
});

app.get('/api/admin/staff', requireOwner, async (_req, res) => {
  try {
    const users = await listAdminUsers();
    res.json({ ok: true, users });
  } catch {
    res.status(500).json({ ok: false, error: 'Không tải được danh sách tài khoản.' });
  }
});

app.post('/api/admin/staff', requireOwner, async (req, res) => {
  try {
    const user = await createStaffUser(req.body || {});
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'CREATE_STAFF',
      target: user.username,
      detail: `Tạo tài khoản nhân viên (${user.displayName})`,
    });
    res.status(201).json({ ok: true, user });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Không tạo được tài khoản.' });
  }
});

app.delete('/api/admin/staff/:id', requireOwner, async (req, res) => {
  try {
    const out = await deleteStaffUser(req.params.id);
    void recordAdminAudit({
      actor: req.adminUser?.username,
      role: req.adminUser?.role,
      action: 'DELETE_STAFF',
      target: out.username,
      detail: 'Thu hồi quyền tài khoản nhân viên',
    });
    res.json({ ok: true, ...out });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Không xoá được tài khoản.' });
  }
});

app.get('/api/admin/audit-logs', requireOwner, async (req, res) => {
  try {
    const logs = await listAdminAuditLogs(Number(req.query?.limit || 60));
    res.json({ ok: true, logs });
  } catch {
    res.status(500).json({ ok: false, error: 'Không tải được nhật ký hoạt động.' });
  }
});

app.get('/api/system/status', requireAdmin, async (_req, res) => {
  try {
    const [dataHealth, aiStatus] = await Promise.all([
      getDataHealthSummary(),
      Promise.resolve(sharedRouter.getStatus()),
    ]);
    const alertSnap = getUnreadAlertSnapshot();
    res.json({
      ok: true,
      zeroUserDataMode: true,
      customerDataStored: false,
      traffic: getTrafficMetrics(),
      caches: {
        catalog: getShopCacheStats(),
        ai: sharedRouter.getCacheStats(),
        ephemeralAlerts: {
          count: ephemeralAlerts.length,
          unreadCount: alertSnap.unreadCount,
          ttlMinutes: 60,
        },
        liveChat: getLiveChatStats(),
        providersActiveCount: aiStatus.providers.filter((p) => p.callable && p.circuit_state === 'CLOSED').length,
        providersOpenCircuits: aiStatus.providers.filter((p) => p.circuit_state !== 'CLOSED').map((p) => p.id),
      },
      keepAlive: { ...keepAliveState },
      emailNotifier: getEmailNotifierStats(),
      dataHealth,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Không kiểm tra được trạng thái hệ thống.' });
  }
});

app.post('/api/system/cache/clear', requireAdmin, async (req, res) => {
  try {
    const scope = ['all', 'ai', 'catalog', 'circuits', 'alerts'].includes(String(req.body?.scope || ''))
      ? String(req.body.scope)
      : 'all';

    await getDbStatus();
    const cleared = { catalogEntries: 0, aiEntries: 0, circuitsReset: 0, ephemeralAlertsCleared: 0, liveChatRoomsCleared: 0 };

    if (scope === 'all' || scope === 'catalog') {
      cleared.catalogEntries = invalidateShopCache().cleared;
    }
    if (scope === 'all' || scope === 'ai') {
      cleared.aiEntries = sharedRouter.clearCache().clearedEntries;
    }
    if (scope === 'all' || scope === 'circuits') {
      cleared.circuitsReset = sharedRouter.resetCircuits().providersReset;
    }
    if (scope === 'all' || scope === 'alerts') {
      cleared.ephemeralAlertsCleared = ephemeralAlerts.length;
      ephemeralAlerts.length = 0;
      cleared.liveChatRoomsCleared = clearAllRooms();
    }

    const afterStatus = await getDbStatus();
    res.json({
      ok: true,
      scope,
      cleared,
      zeroUserDataMode: true,
      protectedCounts: afterStatus.counts,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Không xoá được bộ đệm RAM.' });
  }
});

app.get('/api/ai/status', (_req, res) => {
  res.json(sharedRouter.getStatus());
});

async function resolveOptionalAdminSession(req) {
  const token = extractAdminToken(req);
  if (!token) return null;
  try {
    return await getAdminSession(token);
  } catch {
    return null;
  }
}

function isCasualGreeting(normMsg) {
  const clean = String(normMsg || '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || clean.length > 32) return false;
  return /^(he+\s*lo+|hello+|hi+|hey+|alo+|xin\s*chao|chao(\s+(shop|ban|ain|tro\s*ly|em|ad|admin|cau|chi|anh|ba\s*chu))?|good\s*(morning|afternoon|evening)|chao\s*buoi\s*(sang|trua|chieu|toi))$/.test(clean);
}

function buildAdminOpsSnapshot(data) {
  pruneEphemeralAlerts();
  const unreadAlerts = ephemeralAlerts.filter((a) => !a.isRead).length;
  const chatStats = getLiveChatStats();
  const catCounts = {
    snack: 0,
    cosmetic: 0,
    decor: 0,
    souvenir: 0,
    fashion: 0,
    other: 0,
  };
  for (const p of data.products || []) {
    const key = Object.prototype.hasOwnProperty.call(catCounts, p.category) ? p.category : 'other';
    catCounts[key] += 1;
  }
  const byCategoryText = [
    `Đồ ăn vặt: ${catCounts.snack}`,
    `Mỹ phẩm: ${catCounts.cosmetic}`,
    `Đồ trang trí: ${catCounts.decor}`,
    `Đồ lưu niệm: ${catCounts.souvenir}`,
    `Quần áo: ${catCounts.fashion}`,
    ...(catCounts.other > 0 ? [`Khác: ${catCounts.other}`] : []),
  ].join(', ');
  return {
    totalProducts: (data.products || []).length,
    byCategoryText,
    activeRooms: chatStats.activeRooms || 0,
    unreadChats: chatStats.totalUnreadForAdmin || 0,
    unreadAlerts,
  };
}

function sanitizeVietnameseAiText(text) {
  return cleanAiProse(text)
    .replace(/\bongoing\b/gi, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function hasCustomerLeakForAdmin(text) {
  const norm = normalizeAscii(text);
  if (!norm) return true;
  return (
    /khach gui|khach dang tim|nguoi yeu cua ban|chao ban,\s*minh la|de shop chot don|soan don gui ig.*chot don|nhan.*instagram.*de.*(dat|chot|mua)/.test(norm)
  );
}

app.post('/api/ai/chat', async (req, res) => {
  try {
    const { message, history = [], cartItems = [] } = req.body || {};
    const attachments = await parseAiAttachments(req.body);
    const hasAttachments = attachments.images.length > 0 || Boolean(attachments.document);
    const rawUserMsg = String(message || '').trim();
    const userMsg =
      rawUserMsg ||
      (attachments.images.length > 0 && attachments.document
        ? 'Hãy xem ảnh mình đính kèm kết hợp tài liệu này và tư vấn decor / gợi ý món phù hợp giúp mình nhé.'
        : attachments.images.length > 0
          ? 'Hãy xem ảnh mình chụp này, nhận xét và gợi ý cách decor hoặc tìm mẫu tương tự giúp mình nhé.'
          : attachments.document
            ? 'Hãy đọc tài liệu đính kèm này và tóm tắt, tư vấn gợi ý phù hợp giúp mình nhé.'
            : '');
    if (!userMsg) {
      return res.status(400).json({ error: 'Bạn hãy nhập câu hỏi hoặc đính kèm ảnh/tài liệu cho trợ lý AIN nha.' });
    }

    const adminSession = await resolveOptionalAdminSession(req);
    const callerRole = adminSession ? 'admin' : 'user';
    const callerLabel = adminSession ? 'Chủ shop (Admin)' : 'Khách hàng';
    const adminName = adminSession
      ? adminSession.displayName || adminSession.username || 'Chủ shop'
      : '';

    const { bundle: data, cacheStatus } = await getCachedShopBundle(getShopBundle);
    res.setHeader('X-AIN-Cache', cacheStatus);
    const igHandle = data.shop.handle || `@${data.shop.instagramHandle || 'ain2026_'}`;
    const catalogBlock = buildCompactCatalogBlock(data.products);
    const normMsg = normalizeAscii(userMsg);
    const isGreeting = isCasualGreeting(normMsg);

    if (callerRole === 'admin') {
      const ops = buildAdminOpsSnapshot(data);
      const historySnippet = Array.isArray(history)
        ? history
            .slice(-8)
            .map((m) => `${m.role === 'user' ? 'Chủ shop' : 'Trợ lý AIN'}: ${String(m.text || '').slice(0, 260)}`)
            .join('\n')
        : '';

      const adminSystemPrompt = [
        `Bạn là Trợ lý AI thông minh, lanh lợi và chuyên nghiệp của shop "${data.shop.name}" (${igHandle}) — đang trò chuyện trực tiếp với CHỦ SHOP / ADMIN (${adminName}, @${adminSession.username}), KHÔNG PHẢI KHÁCH MUA HÀNG.`,
        `TRẠNG THÁI SHOP HIỆN TẠI:`,
        `- Kho hàng trưng bày: ${ops.totalProducts} mẫu (${ops.byCategoryText}).`,
        `- Kênh chat trực tiếp với khách: ${ops.activeRooms} phòng chat đang mở, ${ops.unreadChats} tin nhắn khách chưa đọc.`,
        `- Chuông thông báo mới: ${ops.unreadAlerts} thông báo chưa xem.`,
        `- Giờ hỗ trợ hiển thị: ${data.shop.hours || '09:00 – 02:00 (Ngày thường), 09:00 – 03:00 (Cuối tuần)'}. Hàng pick Hàn về 7–14 ngày kể từ Thứ 2.`,
        'QUY TẮC BẮT BUỘC:',
        '1. Luôn xưng "Trợ lý AIN" / "em" và gọi người dùng là "Chủ shop" (hoặc "Admin"). TUYỆT ĐỐI KHÔNG gọi là "Khách", KHÔNG chào bán sản phẩm của chính shop cho Chủ shop, KHÔNG bảo Chủ shop nhắn Instagram để đặt hàng.',
        '2. Có thể trả lời nhanh nhạy MỌI câu hỏi: kiến thức phổ thông, lịch sử/địa lý/chủ quyền Việt Nam (Hoàng Sa và Trường Sa là của Việt Nam), toán, đùa vui, lẫn chuyên môn bán hàng, định giá Won→VND, marketing, viết caption Instagram, soạn mẫu rep khách, báo cáo kho.',
        '3. CHỈ dùng 100% tiếng Việt chuẩn tự nhiên, súc tích 2–4 câu. TUYỆT ĐỐI không chêm chữ Trung/Nhật hay markdown dấu **/***.',
        '4. Nếu Chủ shop chỉ chào ngắn (vd: "hế lô", "hello", "chào"), hãy chào lại lễ phép với tư cách Trợ lý dành cho Chủ shop, điểm nhanh tình trạng kho/tin nhắn chờ và hỏi Chủ shop cần hỗ trợ việc gì, kết thúc bằng `[PRODUCTS: NONE]`.',
        '5. Chỉ ghi `[PRODUCTS: id1, id2]` nếu Chủ shop yêu cầu xem hoặc lấy mẫu trong kho để đăng bài; còn lại ghi `[PRODUCTS: NONE]`.',
        '',
        'KHO SẢN PHẨM HIỆN CÓ CỦA SHOP:',
        catalogBlock,
      ].join('\n');

      const adminUserPrompt = [
        historySnippet ? `Lịch sử gần đây:\n${historySnippet}` : '',
        attachments.attachmentPromptBlock,
        `Tin nhắn hiện tại của Chủ shop (@${adminSession.username}): ${userMsg}`,
      ].filter(Boolean).join('\n\n');

      let adminFallbackIds = [];
      const buildAdminChatFallback = () => {
        if (isGreeting && !hasAttachments) {
          adminFallbackIds = [];
          return `Chào Chủ shop (${adminName})! Trợ lý AIN đang ở chế độ hỗ trợ Chủ shop — kho hiện có ${ops.totalProducts} mẫu sẵn (${ops.byCategoryText}), ${ops.unreadChats} tin nhắn khách chờ trả lời và ${ops.unreadAlerts} thông báo mới. Chủ shop muốn em viết caption Instagram, soạn mẫu trả lời khách hay gợi ý combo đăng bài hôm nay ạ?`;
        }
        if (hasAttachments) {
          adminFallbackIds = [];
          const attachHint = [
            attachments.images.length > 0 ? `${attachments.images.length} ảnh (${attachments.visualMetaSummary || 'đã tiếp nhận'})` : '',
            attachments.document ? `file "${attachments.document.fileName}" (${attachments.document.charCount} ký tự)` : '',
          ].filter(Boolean).join(' và ');
          return `Trợ lý AIN đã nhận ${attachHint} của Chủ shop (${adminName}). Hiện cổng AI xem ảnh miễn phí tạm quá tải nhẹ, Chủ shop gửi lại sau vài giây hoặc mô tả thêm ý tưởng để em hỗ trợ viết bài / phối combo đăng ${igHandle} ngay ạ!`;
        }
        if (/(tinh trang|bao cao|tom tat|kho|tin nhan|thong bao|hom nay|so lieu|phong chat)/.test(normMsg)) {
          adminFallbackIds = [];
          return `Báo cáo nhanh cho Chủ shop (${adminName}): Kho web hiện có ${ops.totalProducts} mẫu sẵn (${ops.byCategoryText}). Kênh Chat Shop đang có ${ops.activeRooms} cuộc trò chuyện (${ops.unreadChats} tin chưa đọc) và ${ops.unreadAlerts} chuông thông báo mới.`;
        }
        if (/(caption|bai dang|instagram|ig |viet bai|mau tra loi|rep khach|tu van khach|tra loi khach)/.test(normMsg)) {
          const highlight = data.products.slice(0, 2);
          adminFallbackIds = [];
          return `Gợi ý mẫu nội dung cho Chủ shop (${adminName}) dùng đăng ${igHandle} hoặc trả lời khách: "Nhà AIN vẫn nhận pick đồ Hàn chính hãng kèm ảnh bill store (Olive Young, Musinsa, Daiso Korea...), hàng về 7–14 ngày kể từ Thứ 2 tới. Nổi bật tuần này có ${highlight.map((p) => `${p.name} (~${formatVnd(p.price)})`).join(' và ')} — bạn nhắn gu & ngân sách để AIN tư vấn kỹ nhé!"`;
        }
        const local = localShopRagReply(userMsg, data.products);
        if (local.matchedIds.length > 0 && /(combo|goi y|mau|san pham|dang ban|snack|my pham|decor|luu niem|quan ao)/.test(normMsg)) {
          adminFallbackIds = local.matchedIds.slice(0, 2);
          const pickedNames = data.products
            .filter((p) => adminFallbackIds.includes(p.id))
            .map((p) => `${p.name} (~${formatVnd(p.price)})`)
            .join(' và ');
          return `Em đã lọc giúp Chủ shop (${adminName}) ${adminFallbackIds.length} mẫu phù hợp trong kho (${ops.totalProducts} mẫu): ${pickedNames}. Chủ shop có thể dùng cặp này làm combo giới thiệu cho khách hoặc đăng story ${igHandle} nha!`;
        }
        adminFallbackIds = [];
        return `Trợ lý AIN đã ghi nhận yêu cầu của Chủ shop (${adminName}): "${userMsg}". Hiện hệ thống đang bật chế độ Chủ shop — anh/chị có thể nhờ em tóm tắt kho/tin nhắn chờ, viết caption Instagram, soạn câu trả lời khách hoặc ghép combo đăng bán nhé!`;
      };

      const result =
        attachments.images.length > 0
          ? await sharedRouter.routeVisionCompletion({
              task: 'ain_admin_chat_v3_vision',
              systemPrompt: `${adminSystemPrompt}\n6. Khi Chủ shop đính kèm ảnh/tài liệu, hãy phân tích trực tiếp nội dung nhìn thấy (màu sắc, sản phẩm, chữ trong file) để hỗ trợ định giá, viết caption IG hoặc tư vấn decor.`,
              userPrompt: adminUserPrompt,
              images: attachments.images,
              maxTokens: 520,
              temperature: 0.45,
              maxTotalMs: 20_000,
              localFallbackFn: buildAdminChatFallback,
            })
          : await sharedRouter.routeCompletion({
              task: 'ain_admin_chat_v3',
              systemPrompt: adminSystemPrompt,
              userPrompt: adminUserPrompt,
              maxTokens: 480,
              temperature: 0.45,
              maxTotalMs: 14_000,
              allowCache: !hasAttachments,
              localFallbackFn: buildAdminChatFallback,
            });

      const llmImgQ = extractImageQueryTag(result.text);
      let replyText = sanitizeVietnameseAiText(
        stripImageQueryTag(stripProductTag(result.text))
          .replace(/ZaloPay/gi, 'chuyển khoản ngân hàng')
          .replace(/\bZalo\b/gi, `Instagram ${igHandle}`),
      );
      let parsedIds = isGreeting && !hasAttachments
        ? []
        : adminFallbackIds.length > 0
          ? adminFallbackIds
          : extractProductIdsFromText(result.text, data.products);

      if ((isGreeting && !hasAttachments && parsedIds.length > 0) || hasCustomerLeakForAdmin(replyText) || !replyText) {
        replyText = sanitizeVietnameseAiText(buildAdminChatFallback());
        parsedIds = isGreeting && !hasAttachments ? [] : adminFallbackIds;
      }

      const matchedProducts = data.products.filter((p) => parsedIds.includes(p.id));
      const adminVisualWants = Boolean(llmImgQ) || detectImageRequest(normMsg) || (attachments.images.length > 0 && detectDecorIntent(normMsg));
      const adminVisualImages = adminVisualWants
        ? await searchVisualInspirationImages(
            llmImgQ || buildVisualQueryFromVietnamese(`${userMsg} ${attachments.visualMetaSummary}`),
            4,
            userMsg,
          )
        : [];
      const adminNotices = [...attachments.notices];
      if (attachments.images.length > 0) {
        adminNotices.unshift(
          result.vision_used
            ? `AI Vision đã nhìn trực tiếp ${attachments.images.length} ảnh`
            : 'Phân tích nhanh theo mô tả màu sắc/ánh sáng ảnh (cổng Vision free đang bận)',
        );
      }

      return res.json({
        ok: true,
        role: callerRole,
        roleLabel: callerLabel,
        reply: replyText,
        matchedProducts,
        visualImages: adminVisualImages,
        visionUsed: Boolean(result.vision_used),
        attachmentNotices: adminNotices,
        provider: result.provider,
        provider_name: result.provider_name,
        model: result.model,
        cache_hit: result.cache_hit,
        latency_ms: result.latency_ms,
      });
    }

    const cartInfo = formatCartBlock(cartItems, data.products);
    const isCartAsk = !isGreeting && detectCartIntent(normMsg);
    const isOffTopic = !isGreeting && !isCartAsk && !hasAttachments && detectOffTopicOrNonShop(normMsg, data.products);

    const historySnippet = Array.isArray(history)
      ? history
          .slice(-8)
          .map((m) => `${m.role === 'user' ? 'Khách' : 'AIN AI'}: ${String(m.text || '').slice(0, 260)}`)
          .join('\n')
      : '';

    const systemPrompt = [
      `VAI TRÒ NGƯỜI DÙNG: KHÁCH HÀNG (USER) đang tham quan & trò chuyện.`,
      `Bạn là AIN — trợ lý AI siêu lanh lợi, thông minh, hóm hỉnh kiểu Gen Z ấm áp VÀ là chuyên gia bán hàng/mua hộ đồ Hàn của shop "${data.shop.name}" (${igHandle}) — "From Korea, with love".`,
      `KIẾN THỨC SHOP: Trưng bày các món tuyển chọn trong KHO SẢN PHẨM SẴN bên dưới VÀ nhận PICK MỌI ĐỒ HÀN QUỐC THEO YÊU CẦU chính hãng 100% có ảnh bill store gốc (Olive Young, Musinsa, Daiso Korea, Lotte Mart, E-Mart, SPAO, ARTBOX, Tamburins, MLB...).`,
      `Dịch vụ: Gói quà nơ & thiệp tay 0đ. Giờ trực: Ngày thường 9h–2h sáng, Cuối tuần 9h–3h sáng. Hàng pick Hàn về sau 7–14 ngày kể từ Thứ 2 tiếp theo. Khách chốt đơn qua Instagram ${igHandle} hoặc mục "Đặt qua IG" / "Soạn đơn gửi IG" trên web (không thanh toán online, không lưu thông tin cá nhân trên web). Có công cụ tính giá Won→VND tự động trong mục "Tính giá Won".`,
      'QUY TẮC VÀNG:',
      '1. HỎI GÌ CŨNG ĐÁP THÔNG MINH, KHÔNG TỪ CHỐI MÁY MÓC: Với mọi câu hỏi ngoài lề, đố vui, tán gẫu, thả thính, toán học, code, tâm sự, kiến thức đời sống hay lịch sử/địa lý/chủ quyền Việt Nam (vd: Hoàng Sa và Trường Sa là của Việt Nam), hãy TRẢ LỜI TRỰC TIẾP, CHÍNH XÁC, DUYÊN DÁNG, HÀI HƯỚC trong 1–3 câu gọn. TUYỆT ĐỐI KHÔNG nói câu máy móc như "AIN chỉ chuyên bán đồ Hàn nên không trả lời câu này...". Có thể rủ nhẹ về shop nếu thật sự tự nhiên, còn không thì cứ trò chuyện duyên dáng bình thường và ghi `[PRODUCTS: NONE]`.',
      '2. TƯ VẤN BÁN HÀNG TRUNG THỰC, SẮC SẢO: Luôn đọc kỹ giá, tình trạng kho (còn hàng/SL/nhận pick/hết hàng), store, size, HSD và phân loại trong KHO SẢN PHẨM SẴN bên dưới. Nếu khách hỏi món/tầm giá KHÔNG CÓ sẵn trong kho (vd: hỏi son hay đồ ăn vặt dưới 200k nhưng kho chỉ có mặt nạ 265k–599k), hãy NÓI THẬT là kho hiện chưa đăng mẫu đó, tuyệt đối KHÔNG gượng ép liệt kê mặt nạ sai nhu cầu — thay vào đó gợi ý 1–2 món Hàn thật nổi tiếng AIN có thể nhận pick riêng kèm giá VND tham khảo và ghi `[PRODUCTS: NONE]`.',
      '3. BIẾT NHÌN GIỎ HÀNG: Luôn đọc mục `GIỎ HÀNG HIỆN TẠI CỦA KHÁCH`. Khi khách hỏi trong giỏ có gì / nhờ phối thêm món / tính tổng, nêu chính xác tên & tổng tạm tính các món đang có rồi gợi ý món bổ sung KHÔNG trùng.',
      '4. Nếu khách chỉ chào ngắn ("hế lô", "hi", "chào"), chào lại vui vẻ trong 1–2 câu, hỏi nhẹ khách muốn tán gẫu hay tìm món gì, ghi `[PRODUCTS: NONE]`.',
      '5. CHỈ dùng 100% tiếng Việt chuẩn tự nhiên (KHÔNG chêm chữ Trung/Nhật, KHÔNG dùng dấu ** hay *** markdown). Súc tích 2–4 câu. Nếu có món trong kho THẬT SỰ khớp nhu cầu, ghi `[PRODUCTS: id1, id2]` (tối đa 3 ID thật) ở dòng cuối; còn lại ghi `[PRODUCTS: NONE]`.',
      '6. HIỂN THỊ ẢNH THAM KHẢO TRỰC QUAN: Nếu khách muốn xem hình ảnh, ảnh mẫu, decor, outfit, swatch son, kiểu tóc, ảnh sau decor hoặc gửi ảnh phòng/bàn nhờ thiết kế, hãy trả lời tự nhiên VÀ thêm 1 dòng cuối `[IMAGE_QUERY: <từ khóa tiếng Anh ngắn gọn đẹp mắt, vd: pastel korean study desk decor aesthetic>]`. Nếu khách không cần ảnh thì bỏ qua dòng này.',
      '7. PHÂN TÍCH ẢNH & TÀI LIỆU ĐÍNH KÈM: Nếu khách gửi ảnh chụp góc bàn/phòng/món đồ, hãy nêu cụ thể bạn thấy gì trong ảnh (màu sắc, ánh sáng, vật dụng), tư vấn 2–3 gợi ý bài trí vị trí (trái/giữa/phải/tường/đèn) hoặc nhận diện hãng/món đồ Hàn cần pick hộ. Nếu khách gửi tài liệu (brief, danh sách quà, ngân sách), hãy đọc kỹ và bám sát nội dung trong file để tư vấn. Nếu khách xin gợi ý decor/phối góc, luôn thêm dòng `[IMAGE_QUERY: ...]` cuối câu để hiện 4 ảnh mẫu concept sau decor cùng tông.',
      '',
      cartInfo.promptText,
      '',
      'KHO SẢN PHẨM SẴN CỦA AIN:',
      catalogBlock,
    ].join('\n');

    const userPrompt = [
      historySnippet ? `Lịch sử gần đây:\n${historySnippet}` : '',
      cartInfo.promptText,
      attachments.attachmentPromptBlock,
      `Câu hỏi hiện tại của khách: ${userMsg}`,
    ].filter(Boolean).join('\n\n');

    let fallbackMatchedIds = [];
    const buildChatLocalFallback = () => {
      if (isGreeting && !hasAttachments) {
        fallbackMatchedIds = [];
        return `Hế lô bạn ơi! Mình là trợ lý AI của ${data.shop.name} (${igHandle}) nè. Bạn đang muốn tìm đồ ăn vặt, mỹ phẩm, phụ kiện xinh hay nhờ pick món Hàn Quốc theo yêu cầu thì cứ nhắn mình gợi ý nha!`;
      }
      if (attachments.images.length > 0) {
        fallbackMatchedIds = [];
        const metaNote = attachments.visualMetaSummary ? ` (${attachments.visualMetaSummary})` : '';
        return `AIN đã nhận ảnh bạn gửi${metaNote}! Gợi ý nhanh để góc chụp trông xinh kiểu Hàn hơn: giữ nền gọn theo 1–2 tông chủ đạo, đặt đèn ấm hoặc cây mini ở góc trái phía sau để tạo chiều sâu, thêm khay đựng gọn đồ nhỏ phía phải. Mình đính kèm 4 ảnh concept cùng tông bên dưới để bạn tham khảo, hoặc bấm "Nhờ AIN tìm & pick mẫu giống ảnh này" gửi sang ${igHandle} nha!`;
      }
      if (attachments.document) {
        fallbackMatchedIds = [];
        return `AIN đã đọc file "${attachments.document.fileName}" (${attachments.document.charCount} ký tự) nhưng cổng AI đang hơi bận nhẹ. Bạn nhắn thêm câu hỏi cụ thể hoặc gửi trực tiếp yêu cầu sang ${igHandle} để shop tư vấn chi tiết giúp bạn nhé!`;
      }
      if (isOffTopic) {
        fallbackMatchedIds = [];
        return buildWittyOffTopicReply(userMsg, igHandle);
      }
      if (isCartAsk) {
        if (cartInfo.items.length === 0) {
          const suggest = data.products.slice(0, 2);
          fallbackMatchedIds = suggest.map((p) => p.id);
          return `Mình vừa ngó giỏ của bạn thì hiện vẫn đang trống (0 món) nè! Bạn có thể bấm "+ Chọn hỏi" ở thẻ món như ${suggest.map((p) => p.name).join(' hoặc ')} rồi nhắn mình kiểm tra & phối combo cho chuẩn bài nhé.`;
        }
        const summary = cartInfo.items.map((it) => `${it.quantity}x ${it.name}`).join(', ');
        const extra = data.products.filter((p) => !cartInfo.cartIds.has(p.id)).slice(0, 2);
        fallbackMatchedIds = extra.map((p) => p.id);
        return `Mình thấy trong giỏ của bạn đang có ${cartInfo.totalQty} món (${summary}) với tổng tham khảo ~${formatVnd(cartInfo.totalVnd)}. ${
          extra.length > 0
            ? `Nếu muốn phối thêm cho tròn set quà, bạn cân nhắc thêm ${extra.map((p) => `${p.name} (~${formatVnd(p.price)})`).join(' hoặc ')} nha!`
            : `Combo này đã khá đầy đủ rồi, bạn bấm "Nhắn qua IG" để gửi sang ${igHandle} nha!`
        }`;
      }
      const local = localShopRagReply(userMsg, data.products);
      fallbackMatchedIds = local.matchedIds;
      return local.reply;
    };

    const result =
      attachments.images.length > 0
        ? await sharedRouter.routeVisionCompletion({
            task: 'ain_smart_chat_v7_vision',
            systemPrompt,
            userPrompt,
            images: attachments.images,
            maxTokens: 520,
            temperature: 0.5,
            maxTotalMs: 20_000,
            localFallbackFn: buildChatLocalFallback,
          })
        : await sharedRouter.routeCompletion({
            task: 'ain_smart_chat_v7',
            systemPrompt,
            userPrompt,
            maxTokens: 460,
            temperature: 0.55,
            maxTotalMs: 14_000,
            allowCache: !hasAttachments,
            localFallbackFn: buildChatLocalFallback,
          });

    const llmImageQuery = extractImageQueryTag(result.text);
    let parsedIds = (isOffTopic || (isGreeting && !hasAttachments))
      ? []
      : fallbackMatchedIds.length > 0
        ? fallbackMatchedIds
        : extractProductIdsFromText(result.text, data.products);

    if (isOffTopic || (isGreeting && !hasAttachments)) parsedIds = [];

    let cleanReply = sanitizeVietnameseAiText(
      stripImageQueryTag(stripProductTag(result.text))
        .replace(/ZaloPay/gi, 'chuyển khoản ngân hàng')
        .replace(/\bZalo\b/gi, `Instagram ${igHandle}`)
        .replace(/Form đặt hàng nhanh/gi, 'mục "Soạn đơn gửi IG"'),
    );

    if (isGreeting && !hasAttachments && (cleanReply.length > 260 || /chu shop|admin/i.test(normalizeAscii(cleanReply)))) {
      cleanReply = sanitizeVietnameseAiText(buildChatLocalFallback());
      parsedIds = [];
    }

    const matchedProducts = data.products.filter((p) => parsedIds.includes(p.id));
    const wantsVisualImages =
      Boolean(llmImageQuery) ||
      detectImageRequest(normMsg) ||
      (attachments.images.length > 0 && (detectDecorIntent(normMsg) || !rawUserMsg));
    const visualImages = wantsVisualImages
      ? await searchVisualInspirationImages(
          llmImageQuery || buildVisualQueryFromVietnamese(`${userMsg} ${attachments.visualMetaSummary}`),
          4,
          userMsg,
        )
      : [];

    const attachmentNotices = [...attachments.notices];
    if (attachments.images.length > 0) {
      attachmentNotices.unshift(
        result.vision_used
          ? `AI Vision đã đọc ${attachments.images.length} ảnh trực tiếp`
          : 'Phân tích theo tông màu & ánh sáng ảnh (cổng Vision free đang bận)',
      );
    }

    res.json({
      ok: true,
      role: callerRole,
      roleLabel: callerLabel,
      reply: cleanReply,
      matchedProducts,
      visualImages,
      visionUsed: Boolean(result.vision_used),
      attachmentNotices,
      provider: result.provider,
      provider_name: result.provider_name,
      model: result.model,
      cache_hit: result.cache_hit,
      latency_ms: result.latency_ms,
    });
  } catch (err) {
    res.status(500).json({ error: 'Trợ lý AIN đang bận một chút, bạn thử lại nhé.' });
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
      cartItems = [],
    } = req.body || {};
    const attachments = await parseAiAttachments(req.body);
    const hasAttachments = attachments.images.length > 0 || Boolean(attachments.document);
    const rawUserDesc = String(description || note || '').trim();
    const userDesc =
      rawUserDesc ||
      (attachments.images.length > 0
        ? 'Phân tích ảnh mình đính kèm và đề xuất cách decor / phối đồ kiểu Hàn hợp gu nhé.'
        : attachments.document
          ? 'Đọc nội dung tài liệu mình đính kèm và gợi ý combo / phương án phù hợp nhất nhé.'
          : '');
    const selectedCats = Array.isArray(categories) ? categories.map(String) : [];

    const adminSession = await resolveOptionalAdminSession(req);
    const callerRole = adminSession ? 'admin' : 'user';
    const callerLabel = adminSession ? 'Chủ shop (Admin)' : 'Khách hàng';
    const adminName = adminSession
      ? adminSession.displayName || adminSession.username || 'Chủ shop'
      : '';

    const { bundle: data, cacheStatus } = await getCachedShopBundle(getShopBundle);
    res.setHeader('X-AIN-Cache', cacheStatus);

    const cartInfo = formatCartBlock(cartItems, data.products);

    let maxBudget = 400000;
    if (budget.includes('Dưới 200k')) maxBudget = 200000;
    else if (budget.includes('200k – 400k')) maxBudget = 400000;
    else if (budget.includes('400k – 700k')) maxBudget = 700000;
    else if (budget.includes('Trên 700k')) maxBudget = 1500000;

    const descLow = userDesc.toLowerCase();
    const kMatch = descLow.match(/(?:dưới|tầm|khoảng|ngân sách|budget)?\s*(\d+(?:[.,]\d+)?)\s*k\b/);
    if (kMatch) {
      const parsedK = Math.round(parseFloat(kMatch[1].replace(',', '.')) * 1000);
      if (parsedK >= 80000 && parsedK <= 2000000) {
        maxBudget = Math.min(maxBudget, parsedK);
      }
    }

    const igHandle = data.shop.handle || `@${data.shop.instagramHandle || 'ain2026_'}`;
    const catNames = {
      snack: 'Đồ ăn vặt',
      cosmetic: 'Mỹ phẩm',
      decor: 'Đồ trang trí',
      souvenir: 'Đồ lưu niệm',
      fashion: 'Quần áo',
      other: 'Khác',
    };
    const selectedCatText = selectedCats.length
      ? selectedCats.map((c) => catNames[c] || c).join(', ')
      : 'Linh hoạt theo ngữ cảnh';

    const fullCatalogBlock = buildCompactCatalogBlock(data.products);
    const inferredCats = inferIntentCategories(userDesc, data.products);
    const occasion = detectOccasionIntent(userDesc);
    const friendlyTarget = friendlyRecipient(recipient);
    const normDesc = normalizeAscii(userDesc);
    const isGreeting = Boolean(rawUserDesc) && !hasAttachments && isCasualGreeting(normDesc) && selectedCats.length === 0;
    const isCartAsk = !isGreeting && detectCartIntent(normDesc);
    const isOffTopic = !isGreeting && !isCartAsk && !hasAttachments && detectOffTopicOrNonShop(normDesc, data.products);

    if (callerRole === 'admin') {
      const ops = buildAdminOpsSnapshot(data);
      const adminJsonSystemPrompt = [
        `Bạn là Trợ lý AI thông minh, lanh lợi vận hành & nội dung riêng của CHỦ SHOP / ADMIN (${adminName}, @${adminSession.username}) tại shop "${data.shop.name}" (${igHandle}).`,
        `TUYỆT ĐỐI NHỚ: Người đang gửi tin nhắn LÀ CHỦ SHOP (ADMIN) — KHÔNG PHẢI KHÁCH MUA HÀNG!`,
        `SỐ LIỆU SHOP HIỆN TẠI: ${ops.totalProducts} sản phẩm (${ops.byCategoryText}) | ${ops.activeRooms} phòng chat khách (${ops.unreadChats} tin chưa đọc) | ${ops.unreadAlerts} thông báo mới.`,
        'NGUYÊN TẮC BẮT BUỘC:',
        '1. Trong `analysis`: BẮT ĐẦU từ góc nhìn Trợ lý hỗ trợ Chủ shop (vd: "Chế độ Trợ lý Chủ shop (@admin): ..."). TUYỆT ĐỐI KHÔNG viết "Khách gửi..." hay "Khách đang tìm...".',
        '2. Trong `reply`: Xưng "Trợ lý AIN" / "em" – gọi "Chủ shop". Trả lời nhanh nhạy mọi câu hỏi từ kiến thức đời sống/chủ quyền (Hoàng Sa và Trường Sa là của Việt Nam), đùa vui, đến chuyên môn định giá, marketing, viết caption Instagram, mẫu rep khách, báo cáo kho hoặc gợi ý combo đăng bán.',
        '3. CHỈ dùng 100% tiếng Việt chuẩn tự nhiên, KHÔNG chêm chữ Trung/Nhật, KHÔNG dùng dấu ** hay *** markdown.',
        '4. Chọn `mode` chính xác:',
        '   - Nếu Chủ shop chào ngắn, hỏi chuyện chung/ngoài lề, hỏi tình trạng shop, viết caption hay soạn mẫu rep khách: đặt `mode: "advice_only"`, `catalogIds: []`, `customPicks: []`.',
        '   - Nếu Chủ shop muốn phối/lọc combo mẫu để bán hoặc đã chọn nhóm mặt hàng & ngân sách: đặt `mode: "catalog"` và chọn 1–3 ID thật trong KHO SẴN vào `catalogIds`.',
        '5. Trả về ĐÚNG 1 JSON object hợp lệ duy nhất:',
        '{"mode":"catalog|advice_only","analysis":"1-2 câu tóm tắt góc nhìn hỗ trợ Chủ shop","reply":"2-4 câu trả lời rõ ràng cho Chủ shop","giftNote":"1 câu caption / gợi ý lời nhắn kèm sản phẩm nếu hữu ích hoặc chuỗi rỗng","catalogIds":[],"customPicks":[]}',
        '',
        'KHO SẴN CỦA SHOP:',
        fullCatalogBlock,
      ].join('\n');

      const adminJsonUserPrompt = [
        `Vai trò: CHỦ SHOP / ADMIN (${adminName}, @${adminSession.username})`,
        `Thông số form tham chiếu (nếu Chủ shop cần dựng combo bán): Đối tượng="${recipient}" | Ngân sách="${budget}" (tối đa ${formatVnd(maxBudget)}) | Nhóm="${selectedCatText}" | Phong cách="${style}"`,
        attachments.attachmentPromptBlock,
        `Nội dung Chủ shop nhập: ${userDesc || 'Chủ shop cần lọc gợi ý combo mẫu từ kho theo các tiêu chí form để tư vấn khách / đăng bài.'}`,
      ].filter(Boolean).join('\n\n');

      const buildAdminFallbackJsonString = () => {
        if (isGreeting) {
          return JSON.stringify({
            mode: 'advice_only',
            analysis: `Chế độ Trợ lý Chủ shop (@${adminSession.username}): Chủ shop vừa gửi lời chào mở đầu (${userDesc}).`,
            reply: `Chào Chủ shop (${adminName})! Trợ lý AIN đã nhận diện tài khoản quản trị — kho hiện có ${ops.totalProducts} mẫu sẵn (${ops.byCategoryText}), ${ops.unreadChats} tin nhắn khách chờ trả lời và ${ops.unreadAlerts} thông báo mới. Chủ shop cần em viết caption IG, soạn câu trả lời khách hay dựng combo mẫu để bán ạ?`,
            giftNote: '',
            catalogIds: [],
            customPicks: [],
          });
        }
        if (userDesc && /(tinh trang|bao cao|tom tat|tin nhan|thong bao|phong chat|so lieu|kiem tra kho)/.test(normDesc)) {
          return JSON.stringify({
            mode: 'advice_only',
            analysis: `Chế độ Trợ lý Chủ shop (@${adminSession.username}): Tổng hợp nhanh tình trạng kho hàng và kênh tương tác khách hàng.`,
            reply: `Báo cáo nhanh cho Chủ shop (${adminName}): Web đang trưng bày ${ops.totalProducts} sản phẩm (${ops.byCategoryText}). Kênh Chat Shop hiện có ${ops.activeRooms} phòng chat (${ops.unreadChats} tin chưa đọc) và ${ops.unreadAlerts} chuông thông báo mới.`,
            giftNote: '',
            catalogIds: [],
            customPicks: [],
          });
        }
        if (userDesc && /(mau tra loi|rep khach|tra loi khach|caption|dang bai|viet bai)/.test(normDesc) && selectedCats.length === 0) {
          const sample = data.products.filter((p) => p.price <= maxBudget).slice(0, 2);
          return JSON.stringify({
            mode: 'advice_only',
            analysis: `Chế độ Trợ lý Chủ shop (@${adminSession.username}): Soạn sẵn mẫu nội dung / phản hồi khách hàng theo yêu cầu.`,
            reply: `Gợi ý mẫu nội dung cho Chủ shop (${adminName}): "Nhà AIN (${igHandle}) vẫn nhận pick hàng Hàn chính hãng kèm bill store từ Olive Young, Musinsa, Daiso Korea — hàng về sau 7–14 ngày kể từ Thứ 2. Gợi ý nổi bật hôm nay: ${sample.map((p) => `${p.name} (~${formatVnd(p.price)})`).join(' & ')} nè bạn ơi!"`,
            giftNote: 'Hàng chuẩn Hàn có ảnh bill store — inbox IG @ain2026_ để shop chốt lịch pick sớm nha!',
            catalogIds: [],
            customPicks: [],
          });
        }

        const strictCats = selectedCats.length > 0 ? selectedCats : inferredCats;
        let pool = strictCats.length > 0
          ? data.products.filter((p) => strictCats.includes(p.category) && p.price <= maxBudget)
          : data.products.filter((p) => p.price <= maxBudget);
        if (pool.length === 0) pool = [...data.products].sort((a, b) => a.price - b.price);
        const picks = [];
        let sum = 0;
        for (const item of pool) {
          if (picks.length === 0 || (picks.length < 2 && sum + item.price <= maxBudget)) {
            picks.push(item);
            sum += item.price;
          }
        }
        const pickNames = picks.map((p) => p.name).join(' và ');
        return JSON.stringify({
          mode: 'catalog',
          analysis: `Chế độ Trợ lý Chủ shop (@${adminSession.username}): Dựng combo gợi ý bán hàng nhóm ${selectedCatText} tầm ${budget} cho đối tượng ${friendlyTarget}.`,
          reply: `Em đã chọn giúp Chủ shop cặp sản phẩm để giới thiệu khách / đăng ${igHandle}: ${pickNames} (tổng tham khảo ~${formatVnd(sum)}, đúng tầm ${budget}). Chủ shop có thể sao chép gợi ý lời chúc bên dưới để gắn kèm bài đăng nha!`,
          giftNote: `Set quà chuẩn Hàn ${style.toLowerCase()} dành cho ${friendlyTarget} — có ảnh bill store chính hãng từ nhà AIN!`,
          catalogIds: picks.map((p) => p.id),
          customPicks: [],
        });
      };

      const aiRes =
        attachments.images.length > 0
          ? await sharedRouter.routeVisionCompletion({
              task: 'ain_admin_recommend_v3_vision',
              systemPrompt: `${adminJsonSystemPrompt}\nNếu Chủ shop đính kèm ảnh/tài liệu, đọc kỹ nội dung đó và bổ sung "visionSummary", "decorSteps" (nếu là ảnh decor/không gian), "imageQuery" (tiếng Anh ngắn) vào JSON trả về.`,
              userPrompt: adminJsonUserPrompt,
              images: attachments.images,
              maxTokens: 700,
              temperature: 0.45,
              maxTotalMs: 20_000,
              expectJson: true,
              localFallbackFn: buildAdminFallbackJsonString,
            })
          : await sharedRouter.routeCompletion({
              task: 'ain_admin_recommend_v3',
              systemPrompt: adminJsonSystemPrompt,
              userPrompt: adminJsonUserPrompt,
              maxTokens: 640,
              temperature: 0.45,
              maxTotalMs: 14_000,
              allowCache: !hasAttachments,
              expectJson: true,
              localFallbackFn: buildAdminFallbackJsonString,
            });

      let parsed = extractJsonObject(aiRes.text);
      const parsedJoined = parsed ? `${parsed.analysis || ''} ${parsed.reply || ''}` : '';
      if (
        !parsed ||
        hasCustomerLeakForAdmin(parsedJoined) ||
        (isGreeting && String(parsed.mode || '').toLowerCase() !== 'advice_only')
      ) {
        parsed = JSON.parse(buildAdminFallbackJsonString());
      }

      const rawMode = String(parsed.mode || '').toLowerCase();
      const productById = new Map(data.products.map((p) => [p.id, p]));
      let picked = [];

      if (!isGreeting && rawMode !== 'advice_only') {
        let running = 0;
        for (const rawId of parsed.catalogIds || []) {
          const cleanId = String(rawId || '').trim().replace(/[\[\]]/g, '');
          const found = productById.get(cleanId);
          if (found && !picked.some((x) => x.id === found.id)) {
            if (picked.length === 0 || running + found.price <= maxBudget * 1.08) {
              picked.push(found);
              running += found.price;
              if (picked.length >= 3) break;
            }
          }
        }
        if (picked.length === 0) {
          const recovered = matchCatalogProductsInProse(`${parsed.analysis || ''} ${parsed.reply || ''}`, data.products, 3);
          if (recovered.length > 0) picked = recovered;
        }
      }

      const effectiveMode = picked.length === 0 ? 'advice_only' : 'catalog';
      const analysis =
        sanitizeVietnameseAiText(parsed.analysis) ||
        `Chế độ Trợ lý Chủ shop (@${adminSession.username}): Sẵn sàng hỗ trợ vận hành & nội dung cho ${data.shop.name}.`;
      const reply =
        sanitizeVietnameseAiText(parsed.reply) ||
        `Chào Chủ shop (${adminName})! Trợ lý AIN luôn sẵn sàng hỗ trợ kiểm tra kho, viết bài IG hoặc gợi ý combo bán hàng.`;
      const giftNote = typeof parsed.giftNote === 'string' ? sanitizeVietnameseAiText(parsed.giftNote) : '';
      const totalPrice = picked.reduce((acc, p) => acc + p.price, 0);
      const totalMin = picked.reduce((acc, p) => acc + (p.priceMin || p.price), 0);
      const totalMax = picked.reduce((acc, p) => acc + (p.priceMax || p.price), 0);

      const adminCopyDraft = picked.length > 0
        ? [
            `✨ Gợi ý combo nhà ${data.shop.name} (${igHandle}) cho ${friendlyTarget} (${budget}):`,
            ...picked.map((p) => `- ${p.name} (${formatServerPriceRangeOrFixed(p.price, p.priceMin, p.priceMax)})`),
            totalMin === totalMax
              ? `Tổng tiền hàng: ${formatVnd(totalMin)} (Giá cố định)`
              : `Tổng tham khảo: ~${formatVnd(totalMin)} – ${formatVnd(totalMax)} (*Giá mang tính chất tham khảo)`,
            ...(giftNote ? [`💬 ${giftNote}`] : []),
          ].join('\n')
        : reply;

      const adminVisualQuery = typeof parsed.imageQuery === 'string' ? parsed.imageQuery.trim() : '';
      const adminWantsVisual = Boolean(adminVisualQuery) || detectImageRequest(normDesc) || attachments.images.length > 0;
      const adminVisualImages = adminWantsVisual
        ? await searchVisualInspirationImages(
            adminVisualQuery || buildVisualQueryFromVietnamese(`${userDesc} ${attachments.visualMetaSummary}`, style, selectedCats),
            4,
            userDesc,
          )
        : [];
      const adminVisionSummary = sanitizeVietnameseAiText(String(parsed.visionSummary || ''));
      const adminDecorSteps = sanitizeDecorSteps(parsed.decorSteps);
      const adminNotices = [...attachments.notices];
      if (attachments.images.length > 0) {
        adminNotices.unshift(
          aiRes.vision_used
            ? `AI Vision đã đọc ${attachments.images.length} ảnh trực tiếp`
            : 'Phân tích theo tông màu & ánh sáng ảnh (cổng Vision free đang bận)',
        );
      }

      return res.json({
        ok: true,
        role: callerRole,
        roleLabel: callerLabel,
        mode: effectiveMode,
        products: picked,
        productIds: picked.map((p) => p.id),
        totalPrice,
        totalMin,
        totalMax,
        maxBudget,
        analysis,
        reply,
        giftNote,
        visionSummary: adminVisionSummary,
        decorSteps: adminDecorSteps,
        visualImages: adminVisualImages,
        afterPreviewImage:
          attachments.images.length > 0 && adminVisualImages[0]?.url
            ? { url: adminVisualImages[0].url, caption: adminVisualImages[0].caption || 'Concept sau decor gợi ý', isAiEdited: false }
            : null,
        visionUsed: Boolean(aiRes.vision_used),
        attachmentNotices: adminNotices,
        igDraft: adminCopyDraft,
        zaloDraft: adminCopyDraft,
        provider: aiRes.provider,
        provider_name: aiRes.provider_name,
        model: aiRes.model,
      });
    }

    const jsonSystemPrompt = [
      `VAI TRÒ NGƯỜI DÙNG: KHÁCH HÀNG (USER) đang tham quan & trò chuyện.`,
      `Bạn là AIN — trợ lý AI siêu thông minh, lanh lợi, hài hước tự nhiên VÀ chuyên gia Personal Shopper mua hộ đồ Hàn của shop "${data.shop.name}" (${igHandle}) — From Korea, with love.`,
      `Thông tin shop: AIN trưng bày các món tuyển chọn tại KHO SẴN bên dưới VÀ nhận PICK MỌI ĐỒ HÀN QUỐC THEO YÊU CẦU chính hãng 100% có ảnh bill store gốc (Olive Young, Musinsa, Daiso Korea, Lotte Mart, ARTBOX, Tamburins, Sulwhasoo, MLB...). Gói quà & thiệp tay 0đ. Giờ trực: Ngày thường 9h–2h sáng, Cuối tuần 9h–3h sáng. Hàng pick Hàn về sau 7–14 ngày kể từ Thứ 2 tiếp theo. Chốt qua Instagram ${igHandle} hoặc mục "Soạn đơn gửi IG" (không thu tiền / không lưu thông tin khách trên web).`,
      'NGUYÊN TẮC CỐT LÕI:',
      '1. ĐỌC KỸ câu hỏi/mô tả tự do của khách và `GIỎ HÀNG HIỆN TẠI`. Ưu tiên HIỂU ĐÚNG Ý KHÁCH thay vì áp đặt rập khuôn các nút chip khi khách đang hỏi chuyện khác hoặc đùa vui.',
      '2. Chọn CHÍNH XÁC 1 trong 3 mode:',
      '   - "advice_only": Dùng khi khách gửi lời chào ngắn HOẶC hỏi chuyện ngoài lề / tán gẫu / thả thính / đố vui / toán / kiến thức đời sống / lịch sử-địa lý-chủ quyền Việt Nam (vd: Hoàng Sa và Trường Sa là của Việt Nam) / hỏi chính sách shop / xin ảnh ý tưởng decor/outfit. TRẢ LỜI TRỰC TIẾP, THÔNG MINH, DUYÊN DÁNG, TỰ NHIÊN trong `reply`; trong `analysis` chỉ tóm tắt ấm áp, tự nhiên 1 câu ngắn (TUYỆT ĐỐI KHÔNG viết giọng điệu máy móc/quan liêu như "giọng điệu có thể đang thử nghiệm... giữ vững phong thái trung lập về chính trị"). Nếu khách xin hình ảnh/mẫu tham khảo (decor, outfit, swatch...), BẮT BUỘC điền `"imageQuery"` tiếng Anh ngắn gọn đẹp mắt để hệ thống trả ảnh thật ngay.',
      '   - "catalog": Khi 1–3 món trong KHO SẴN thật sự khớp nhu cầu & ngân sách (hoặc khi khách nhờ xem `GIỎ HÀNG HIỆN TẠI` để phối thêm món không trùng lặp). BẮT BUỘC điền ID thật từ KHO SẴN vào "catalogIds".',
      '   - "custom_pick": Khi khách cần sản phẩm/thương hiệu/size/loại da Hàn Quốc cụ thể CHƯA CÓ trong kho (vd: son, đồ ăn vặt, đèn/decor bàn học pastel tại ARTBOX/Butter Shop/Daiso Korea, da dầu mụn cần COSRX/Skin1004, Tamburins, giày MLB...). Đề xuất 1–2 sản phẩm Hàn THẬT vừa tầm giá vào "customPicks" VÀ có thể điền thêm `"imageQuery"` nếu khách muốn xem ảnh ý tưởng/moodboard.',
      '3. BIẾT NHÌN GIỎ HÀNG: Nếu `GIỎ HÀNG HIỆN TẠI CỦA KHÁCH` có sản phẩm và khách hỏi về giỏ hàng hoặc cần phối thêm, nhắc đúng tên & tổng giá món đang có trong giỏ, tính phần ngân sách còn lại, chỉ gợi ý thêm món CHƯA CÓ trong giỏ.',
      '4. CHỈ dùng 100% tiếng Việt chuẩn tự nhiên (KHÔNG chêm chữ Trung/Nhật, KHÔNG dùng dấu ** hay *** markdown). Xưng hô "AIN" / "mình" – "bạn" (tuyệt đối không xưng "tôi").',
      '5. PHÂN TÍCH ẢNH & TÀI LIỆU KHÁCH TẢI LÊN: Khi khách gửi ảnh phòng/bàn/kệ/món đồ, hãy mô tả ngắn bạn thấy gì trong `visionSummary`, viết 3–4 bước bài trí cực cụ thể theo từng vị trí (góc trái, góc phải, giữa bàn, ánh sáng, tường) vào mảng `decorSteps`, và điền `imageQuery` tiếng Anh thật khớp (vd: "cozy pastel korean desk makeover after decor") để hệ thống trả 4 ảnh concept "Sau decor". Nếu khách gửi file tài liệu (danh sách quà, brief, ngân sách), hãy đọc kỹ và bám sát từng ý trong file.',
      '6. Trả về ĐÚNG 1 JSON object hợp lệ duy nhất:',
      '{"mode":"catalog|custom_pick|advice_only","analysis":"1 câu ngắn gọn, ấm áp đúng ý khách","visionSummary":"1-2 câu mô tả điều nhìn thấy trong ảnh hoặc tóm tắt nhanh file đính kèm (để trống nếu không có file)","reply":"2-4 câu trả lời thông minh, lanh lợi hoặc tư vấn sắc sảo","giftNote":"1 câu lời chúc/nhắn dễ thương nếu chọn quà, còn lại chuỗi rỗng","imageQuery":"từ khóa tiếng Anh ngắn để tìm ảnh tham khảo/concept sau decor nếu khách xin ảnh hoặc gửi ảnh decor, còn lại chuỗi rỗng","decorSteps":["bước bố trí cụ thể 1","bước bố trí cụ thể 2","bước bố trí cụ thể 3"],"catalogIds":[],"customPicks":[{"name":"...","priceMin":150000,"priceMax":220000,"store":"Olive Young","unit":"món","category":"snack|cosmetic|decor|souvenir|fashion|other"}]}',
      '',
      cartInfo.promptText,
      '',
      'KHO SẴN CỦA AIN:',
      fullCatalogBlock,
    ].join('\n');

    const jsonUserPrompt = [
      `Form: Người nhận="${recipient}" | Ngân sách tối đa=${formatVnd(maxBudget)} (${budget}) | Nhóm chip=${selectedCatText} | Gu="${style}"`,
      cartInfo.promptText,
      attachments.attachmentPromptBlock,
      `Mô tả / câu hỏi của khách: ${userDesc || 'Khách muốn AI chọn combo quà chuẩn gu theo các mục đã chọn (hoặc phối tiếp theo giỏ hiện tại).'}`,
    ].filter(Boolean).join('\n\n');

    const buildFallbackJsonString = () => {
      if (isGreeting && !hasAttachments) {
        return JSON.stringify({
          mode: 'advice_only',
          analysis: `Khách vừa gửi lời chào mở đầu ("${userDesc}") để trò chuyện với trợ lý AIN.`,
          reply: `Hế lô bạn ơi! Trợ lý AIN rất vui được đón bạn ghé shop. Bạn muốn tìm đồ ăn vặt, mỹ phẩm, đồ trang trí, lưu niệm, quần áo hay nhờ pick món Hàn Quốc theo yêu cầu thì cứ chọn nhóm hoặc nhắn gu cho mình tư vấn nhé!`,
          giftNote: '',
          catalogIds: [],
          customPicks: [],
        });
      }

      if (attachments.images.length > 0 && (detectDecorIntent(normDesc) || !rawUserDesc)) {
        const metaNote = attachments.visualMetaSummary ? ` (${attachments.visualMetaSummary})` : '';
        return JSON.stringify({
          mode: 'custom_pick',
          analysis: `Thiết kế lại không gian theo ảnh bạn chụp${metaNote} với phong cách ${style} trong tầm ${budget}.`,
          visionSummary: `AIN đã tiếp nhận ${attachments.images.length} ảnh của bạn${metaNote}. Mình đề xuất phương án phối màu & bài trí để góc chụp hài hòa, ấm cúng kiểu Hàn hơn.`,
          reply: `Dựa trên tông ảnh và phong cách ${style}, bạn nên giữ nền sạch theo 1 tông sáng chủ đạo, tạo điểm nhấn bằng ánh đèn vàng ấm và 2–3 phụ kiện nhỏ xinh cùng hệ màu. Mình đã ghép sẵn 4 ảnh concept "Sau decor" để bạn kéo thanh so sánh Trước / Sau trực tiếp ở dưới nha!`,
          giftNote: '',
          imageQuery: buildVisualQueryFromVietnamese(`${userDesc} ${attachments.visualMetaSummary}`, style, selectedCats),
          decorSteps: [
            'Góc trái phía sau: Đặt 1 đèn bàn/đèn hoa tulip ánh vàng ấm để tạo chiều sâu và làm dịu khung hình.',
            'Trung tâm: Giữ mặt bàn trống thoáng, thêm tấm lót vải/da tông pastel hoặc kem để gom vùng làm việc.',
            'Góc phải: Gom đồ nhỏ vào khay acrylic/hộp bút gỗ gọn gàng kèm 1 lọ nến thơm hoặc cây mini.',
            'Mảng tường phía sau: Dán 2–3 tấm postcard/lưới treo ảnh đơn sắc để liên kết tổng thể.',
          ],
          catalogIds: [],
          customPicks: [
            { name: 'Đèn ngủ hoa tulip pastel decor Hàn', priceMin: 120000, priceMax: 195000, store: 'ARTBOX', unit: 'cái', category: 'decor' },
            { name: 'Khay đựng đồ bàn học tối giản', priceMin: 65000, priceMax: 130000, store: 'Daiso Korea', unit: 'cái', category: 'decor' },
          ],
        });
      }

      if (attachments.document && !rawUserDesc) {
        return JSON.stringify({
          mode: 'advice_only',
          analysis: `Đã đọc file tài liệu "${attachments.document.fileName}" (${attachments.document.charCount} ký tự) để hỗ trợ bạn.`,
          visionSummary: `Tài liệu "${attachments.document.fileName}" đã được đọc tạm thời trong RAM (${attachments.document.charCount} ký tự).`,
          reply: `Mình đã tiếp nhận nội dung file "${attachments.document.fileName}". Hiện cổng AI miễn phí đang hơi bận nhẹ nên bạn bấm thử lại sau vài giây hoặc nhắn thêm 1 câu tóm tắt điều bạn ưu tiên để AIN phối đúng ý nhất nha!`,
          giftNote: '',
          decorSteps: [],
          catalogIds: [],
          customPicks: [],
        });
      }

      if (userDesc && /(mo cua|may gio|ship|bao lau|bill|dia chi|o dau|cach mua)/.test(normDesc)) {
        return JSON.stringify({
          mode: 'advice_only',
          analysis: 'Khách đang hỏi về thông tin vận hành, chính sách bill và thời gian giao hàng của AIN.',
          reply: `AIN (${igHandle}) hỗ trợ ${data.shop.hours || 'Ngày thường 9h–2h sáng, Cuối tuần 9h–3h sáng'}. Shop cam kết hàng chính hãng 100% có ảnh bill store Hàn; đơn pick về sau 7–14 ngày kể từ Thứ 2 tiếp theo, chốt trực tiếp qua Instagram ${igHandle} hoặc mục "Soạn đơn gửi IG" ở dưới nhé!`,
          giftNote: '',
          catalogIds: [],
          customPicks: [],
        });
      }

      if (isOffTopic) {
        return JSON.stringify({
          mode: 'advice_only',
          analysis: `Khách đang nhắc "${userDesc}" — đây không phải mặt hàng hay đồ Hàn trong danh mục trưng bày của AIN.`,
          reply: buildWittyOffTopicReply(userDesc, igHandle),
          giftNote: '',
          catalogIds: [],
          customPicks: [],
        });
      }

      if (isCartAsk) {
        if (cartInfo.items.length === 0) {
          const starter = data.products.filter((p) => p.price <= maxBudget).slice(0, 2);
          return JSON.stringify({
            mode: 'catalog',
            analysis: `Khách nhờ xem giỏ hàng (hiện 0 món) và gợi ý chọn món trong tầm ${budget}.`,
            reply: `Mình vừa kiểm tra giỏ của bạn thì hiện vẫn đang trống (0 món) nè! Trong tầm ngân sách ${budget}, bạn thử mở màn bằng ${starter.map((p) => p.name).join(' và ')} rồi bấm "+ Chọn hỏi" để mình tiếp tục phối thêm cho chuẩn gu nha!`,
            giftNote: `Chúc ${friendlyTarget} thật vui và ưng ý món quà chuẩn Hàn từ AIN nha!`,
            catalogIds: starter.map((p) => p.id),
            customPicks: [],
          });
        }

        const remainingBudget = Math.max(80000, maxBudget - cartInfo.totalVnd);
        let pool = (selectedCats.length > 0 ? data.products.filter((p) => selectedCats.includes(p.category)) : data.products)
          .filter((p) => !cartInfo.cartIds.has(p.id) && p.price <= remainingBudget);
        if (pool.length === 0) {
          pool = data.products.filter((p) => !cartInfo.cartIds.has(p.id) && p.price <= maxBudget);
        }
        const addOns = pool.slice(0, 2);
        const cartSummary = cartInfo.items.map((it) => `${it.quantity}x ${it.name}`).join(', ');
        return JSON.stringify({
          mode: addOns.length > 0 ? 'catalog' : 'advice_only',
          analysis: `Trong giỏ của bạn hiện đã có ${cartInfo.totalQty} món (${cartSummary}) tạm tính ~${formatVnd(cartInfo.totalVnd)} trên hạn mức ${budget}.`,
          reply: addOns.length > 0
            ? `Nhìn vào giỏ hiện có (${cartSummary} · ~${formatVnd(cartInfo.totalVnd)}), để set quà thêm hài hoà mà không bị trùng, AIN gợi ý ghép thêm ${addOns.map((p) => `${p.name} (~${formatVnd(p.price)})`).join(' hoặc ')} nhé!`
            : `Giỏ của bạn đang có ${cartSummary} (~${formatVnd(cartInfo.totalVnd)}), khá vừa vặn với tầm ${budget} rồi — bạn có thể bấm "Nhắn thẳng IG" để chốt ngay với ${igHandle} nha!`,
          giftNote: `Chúc ${friendlyTarget} thật vui với set quà tự tay bạn chọn lọc từ AIN nha!`,
          catalogIds: addOns.map((p) => p.id),
          customPicks: [],
        });
      }

      const strictCats = selectedCats.length > 0 ? selectedCats : inferredCats;
      let pool = strictCats.length > 0
        ? data.products.filter((p) => strictCats.includes(p.category) && p.price <= maxBudget && !cartInfo.cartIds.has(p.id))
        : data.products.filter((p) => p.price <= maxBudget && !cartInfo.cartIds.has(p.id));
      if (pool.length === 0) pool = data.products.filter((p) => p.price <= maxBudget);
      if (pool.length === 0) pool = [...data.products].sort((a, b) => a.price - b.price);

      const picks = [];
      let sum = 0;
      for (const item of pool) {
        if (picks.length === 0 || (picks.length < 2 && sum + item.price <= maxBudget)) {
          picks.push(item);
          sum += item.price;
        }
      }

      const fallbackNames = picks.map((p) => p.name).join(' và ');
      const fallbackNote =
        occasion === 'romantic_crush'
          ? 'Hôm nay thấy món này xinh quá nên nghĩ ngay tới cậu đó!'
          : `Chúc ${friendlyTarget} thật vui và ưng ý món quà chuẩn Hàn từ AIN nha!`;

      return JSON.stringify({
        mode: 'catalog',
        analysis: userDesc
          ? `Khách đang tìm "${userDesc}" trong tầm ngân sách ${budget} dành cho ${friendlyTarget}.`
          : cartInfo.items.length > 0
            ? `Gợi ý thêm món từ kho sẵn phù hợp ${friendlyTarget} (bên cạnh ${cartInfo.totalQty} món đã chọn trong giỏ).`
            : `Lọc từ kho sẵn của AIN theo nhóm ${selectedCatText} trong hạn mức ${budget}.`,
        reply: `AIN gợi ý ${fallbackNames} (tổng tham khảo ~${formatVnd(sum)}, vừa gọn ngân sách ${budget}). Bạn bấm "Soạn đơn gửi IG" hoặc nhắn thẳng Instagram ${igHandle} để shop chốt đơn nha!`,
        giftNote: fallbackNote,
        catalogIds: picks.map((p) => p.id),
        customPicks: [],
      });
    };

    const aiRes =
      attachments.images.length > 0
        ? await sharedRouter.routeVisionCompletion({
            task: 'ain_smart_recommend_v8_vision',
            systemPrompt: jsonSystemPrompt,
            userPrompt: jsonUserPrompt,
            images: attachments.images,
            maxTokens: 760,
            temperature: 0.45,
            maxTotalMs: 20_000,
            expectJson: true,
            localFallbackFn: buildFallbackJsonString,
          })
        : await sharedRouter.routeCompletion({
            task: 'ain_smart_recommend_v8',
            systemPrompt: jsonSystemPrompt,
            userPrompt: jsonUserPrompt,
            maxTokens: 680,
            temperature: 0.5,
            maxTotalMs: 15_000,
            allowCache: !hasAttachments,
            expectJson: true,
            localFallbackFn: buildFallbackJsonString,
          });

    let parsed = extractJsonObject(aiRes.text);
    if (!parsed) {
      parsed = JSON.parse(buildFallbackJsonString());
    }
    if (isGreeting && (String(parsed.mode || '').toLowerCase() !== 'advice_only' || /chu shop|admin/i.test(normalizeAscii(`${parsed.analysis || ''} ${parsed.reply || ''}`)))) {
      parsed = JSON.parse(buildFallbackJsonString());
    }

    const rawMode = String(parsed.mode || '').toLowerCase();
    const productById = new Map(data.products.map((p) => [p.id, p]));
    let picked = [];
    let isCustomPick = false;

    if (!isOffTopic && !isGreeting) {
      if (rawMode === 'catalog' || (Array.isArray(parsed.catalogIds) && parsed.catalogIds.length > 0 && rawMode !== 'advice_only' && rawMode !== 'custom_pick')) {
        let running = 0;
        for (const rawId of parsed.catalogIds || []) {
          const cleanId = String(rawId || '').trim().replace(/[\[\]]/g, '');
          const found = productById.get(cleanId);
          if (found && !picked.some((x) => x.id === found.id)) {
            if (picked.length === 0 || running + found.price <= maxBudget * 1.08) {
              picked.push(found);
              running += found.price;
              if (picked.length >= 3) break;
            }
          }
        }
      }

      if (picked.length === 0 && (rawMode === 'custom_pick' || (Array.isArray(parsed.customPicks) && parsed.customPicks.length > 0 && rawMode !== 'advice_only'))) {
        const rawCustom = Array.isArray(parsed.customPicks) ? parsed.customPicks.slice(0, 2) : [];
        for (let idx = 0; idx < rawCustom.length; idx += 1) {
          const customNameNorm = normalizeAscii(rawCustom[idx]?.name || '');
          const catalogMatch = customNameNorm.length >= 6
            ? data.products.find((p) => {
                const pNorm = normalizeAscii(p.name);
                return pNorm === customNameNorm || pNorm.includes(customNameNorm) || customNameNorm.includes(pNorm);
              })
            : null;
          if (catalogMatch && !picked.some((x) => x.id === catalogMatch.id)) {
            picked.push(catalogMatch);
            continue;
          }
          const built = buildCustomPickFromObj(rawCustom[idx], idx + 1, maxBudget, userDesc);
          if (built) picked.push(built);
        }
        isCustomPick = picked.some((p) => Boolean(p.isCustomPick));
      }

      if (picked.length === 0 && rawMode !== 'advice_only') {
        const proseCombined = `${parsed.analysis || ''} ${parsed.reply || ''}`;
        const recovered = matchCatalogProductsInProse(proseCombined, data.products, 3);
        if (recovered.length > 0) {
          picked = recovered;
        }
      }

      if (picked.length === 0 && !userDesc) {
        const fallbackParsed = JSON.parse(buildFallbackJsonString());
        for (const rawId of fallbackParsed.catalogIds || []) {
          const found = productById.get(String(rawId).trim());
          if (found && !picked.some((x) => x.id === found.id)) picked.push(found);
        }
        parsed = fallbackParsed;
      }
    }

    const effectiveMode =
      picked.length === 0
        ? 'advice_only'
        : isCustomPick
          ? 'custom_pick'
          : 'catalog';

    const analysis = sanitizeVietnameseAiText(parsed.analysis) ||
      (userDesc ? `Phân tích yêu cầu "${userDesc}" dành cho ${friendlyTarget}.` : `Gợi ý chọn lọc từ AIN cho ${friendlyTarget}.`);
    const reply = sanitizeVietnameseAiText(
      String(parsed.reply || '')
        .replace(/Form đặt hàng nhanh/gi, 'mục "Soạn đơn gửi IG"'),
    ) || `AIN sẵn sàng hỗ trợ chốt đơn qua Instagram ${igHandle} hoặc bấm "Soạn đơn gửi IG" ngay bên dưới nha!`;
    const giftNote = typeof parsed.giftNote === 'string' ? sanitizeVietnameseAiText(parsed.giftNote) : '';

    const totalPrice = picked.reduce((acc, p) => acc + p.price, 0);
    const totalMin = picked.reduce((acc, p) => acc + (p.priceMin || p.price), 0);
    const totalMax = picked.reduce((acc, p) => acc + (p.priceMax || p.price), 0);

    const igDraft = picked.length > 0
      ? [
          `Chào ${data.shop.name} (${igHandle}), mình muốn hỏi đặt ${isCustomPick ? 'pick đồ Hàn ' : ''}cho ${friendlyTarget} (${budget}):`,
          ...(userDesc ? [`Yêu cầu riêng: ${userDesc}`] : []),
          ...picked.map((p) => `- ${p.name} (${formatServerPriceRangeOrFixed(p.price, p.priceMin, p.priceMax)}${p.customStoreName ? `, tại ${p.customStoreName}` : ''})`),
          totalMin === totalMax
            ? `Tổng tiền hàng: ${formatVnd(totalMin)} (Giá cố định)`
            : `Tổng tham khảo: ~${formatVnd(totalMin)} – ${formatVnd(totalMax)} (*Giá mang tính chất tham khảo)`,
          ...(giftNote ? [`Lời nhắn / thiệp: "${giftNote}"`] : []),
        ].join('\n')
      : [
          `Chào ${data.shop.name} (${igHandle}), mình cần tư vấn thêm:`,
          userDesc || reply,
        ].join('\n');

    const rawImageQuery = typeof parsed.imageQuery === 'string' ? parsed.imageQuery.trim() : '';
    const isDecorFlow = detectDecorIntent(normDesc) || selectedCats.includes('decor') || (attachments.images.length > 0 && !rawUserDesc);
    const wantsVisualImages = Boolean(rawImageQuery) || detectImageRequest(normDesc) || attachments.images.length > 0;
    const visualPromise = wantsVisualImages
      ? searchVisualInspirationImages(
          rawImageQuery || buildVisualQueryFromVietnamese(`${userDesc} ${attachments.visualMetaSummary}`, style, selectedCats),
          4,
          `${userDesc} ${selectedCats.join(' ')}`,
        )
      : Promise.resolve([]);

    const geminiAfterPromise =
      attachments.images.length > 0 && isDecorFlow
        ? sharedRouter.tryFreeGeminiAfterDecor({
            image: attachments.images[0],
            stylePrompt: `${style} · ${userDesc}`,
          })
        : Promise.resolve(null);

    const customPickPhotoPromises = picked.map(async (p) => {
      if (!p.isCustomPick) return p;
      const imgs = await searchVisualInspirationImages(
        `${p.name} ${p.customStoreName || 'korea'}`,
        1,
        `${p.category} ${p.name}`,
      );
      if (imgs[0]?.url) {
        return { ...p, image: imgs[0].url };
      }
      return p;
    });

    const [visualImages, geminiAfter, hydratedPicked] = await Promise.all([
      visualPromise,
      geminiAfterPromise,
      Promise.all(customPickPhotoPromises),
    ]);
    picked = hydratedPicked;

    const visionSummary = sanitizeVietnameseAiText(String(parsed.visionSummary || ''));
    const decorSteps = sanitizeDecorSteps(parsed.decorSteps);
    const afterPreviewImage =
      geminiAfter && geminiAfter.url
        ? { url: geminiAfter.url, caption: 'Ảnh AI dựng thử sau decor', isAiEdited: true }
        : attachments.images.length > 0 && visualImages[0]?.url
          ? {
              url: visualImages[0].url,
              caption: visualImages[0].caption || 'Concept sau decor cùng tông',
              isAiEdited: false,
            }
          : null;

    const attachmentNotices = [...attachments.notices];
    if (attachments.images.length > 0) {
      attachmentNotices.unshift(
        aiRes.vision_used
          ? `AI Vision đã đọc ${attachments.images.length} ảnh trực tiếp`
          : 'Phân tích theo tông màu & ánh sáng ảnh (cổng Vision free đang bận)',
      );
    }

    res.json({
      ok: true,
      role: callerRole,
      roleLabel: callerLabel,
      mode: effectiveMode,
      products: picked,
      productIds: picked.map((p) => p.id),
      totalPrice,
      totalMin,
      totalMax,
      maxBudget,
      analysis,
      visionSummary,
      decorSteps,
      reply,
      giftNote,
      visualImages,
      afterPreviewImage,
      visionUsed: Boolean(aiRes.vision_used),
      attachmentNotices,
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

function escapeHtmlAttr(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function toAbsolutePublicUrl(rawPath, origin) {
  const clean = String(rawPath || '').trim();
  if (!clean) return `${origin}/images/ain-logo.jpg?v=da4`;
  if (/^https?:\/\//i.test(clean)) return clean;
  return `${origin}${clean.startsWith('/') ? '' : '/'}${clean}`;
}

function renderHtmlWithOg(rawHtml, req, bundle) {
  const origin = resolvePublicOrigin(req);
  const shop = bundle?.shop || {};
  const shopName = shop.name || 'AIN';
  const igHandle = shop.handle || `@${shop.instagramHandle || 'ain2026_'}`;

  const queryProdId = String(req.query?.sp || req.query?.product || '').trim();
  const matchedProduct = queryProdId
    ? (bundle?.products || []).find((p) => p.id === queryProdId)
    : null;

  const matchedPriceLabel = matchedProduct
    ? formatServerPriceRangeOrFixed(matchedProduct.price, matchedProduct.priceMin, matchedProduct.priceMax)
    : '';
  const matchedIsFixed = matchedProduct
    ? isServerFixedPrice(matchedProduct.price, matchedProduct.priceMin, matchedProduct.priceMax)
    : false;

  const pageTitle = matchedProduct
    ? `${matchedProduct.name} (${matchedPriceLabel}) · ${shopName} (${igHandle})`
    : `${shopName} (${igHandle}) — Gói Trọn Yêu Thương Từ Seoul`;

  const pageDesc = matchedProduct
    ? `${matchedProduct.shortDesc || matchedProduct.description || matchedProduct.name} · ${matchedIsFixed ? 'Giá cố định' : 'Giá tham khảo'}: ${matchedPriceLabel}. Website chỉ cung cấp dịch vụ mua hộ, vận chuyển trung gian qua Instagram ${igHandle}.`
    : `${shopName} (${igHandle}) — Dịch vụ mua hộ & vận chuyển trung gian đồ Hàn Quốc theo yêu cầu (không phải cửa hàng phân phối chính thức của thương hiệu). ${shop.tagline || ''}`;

  const rawImg = matchedProduct ? matchedProduct.image : (shop.heroImage || shop.logoImage || '/images/hero-boutique.jpg');
  const ogImage = toAbsolutePublicUrl(rawImg, origin);
  const ogUrl = matchedProduct
    ? `${origin}/?sp=${encodeURIComponent(matchedProduct.id)}`
    : `${origin}/`;

  const safeTitle = escapeHtmlAttr(pageTitle);
  const safeDesc = escapeHtmlAttr(pageDesc);
  const safeImg = escapeHtmlAttr(ogImage);
  const safeUrl = escapeHtmlAttr(ogUrl);

  let html = String(rawHtml || '');
  html = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`);
  html = html.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${safeDesc}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${safeTitle}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${safeDesc}" />`,
  );
  html = html.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${safeImg}" />`,
  );

  const ldPayload = matchedProduct
    ? {
        '@context': 'https://schema.org',
        '@type': 'Product',
        name: matchedProduct.name,
        description: pageDesc,
        image: ogImage,
        offers: {
          '@type': 'Offer',
          priceCurrency: 'VND',
          price: String(matchedProduct.priceMin || matchedProduct.price || 0),
          availability:
            matchedProduct.stockStatus === 'out_of_stock'
              ? 'https://schema.org/OutOfStock'
              : 'https://schema.org/InStock',
          url: ogUrl,
        },
      }
    : {
        '@context': 'https://schema.org',
        '@type': 'Organization',
        name: shopName,
        url: origin,
        logo: toAbsolutePublicUrl(shop.logoImage || '/images/ain-logo.jpg?v=da4', origin),
        description: pageDesc,
      };
  const safeJsonLd = JSON.stringify(ldPayload).replace(/<\/script/gi, '<\\/script');

  const extraMeta = [
    `<meta property="og:url" content="${safeUrl}" />`,
    `<meta name="twitter:title" content="${safeTitle}" />`,
    `<meta name="twitter:description" content="${safeDesc}" />`,
    `<meta name="twitter:image" content="${safeImg}" />`,
    `<script type="application/ld+json">${safeJsonLd}</script>`,
  ].join('\n    ');

  if (!/property="og:url"/i.test(html)) {
    html = html.replace('</head>', `  ${extraMeta}\n  </head>`);
  }
  return html;
}

app.get('/robots.txt', (req, res) => {
  const origin = resolvePublicOrigin(req);
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send(`User-agent: *\nAllow: /\nDisallow: /api/\nSitemap: ${origin}/sitemap.xml\n`);
});

app.get('/sitemap.xml', async (req, res) => {
  try {
    const origin = resolvePublicOrigin(req);
    const { bundle } = await getCachedShopBundle(getShopBundle);
    const urls = [`${origin}/`].concat(
      (bundle?.products || []).map((p) => `${origin}/?sp=${encodeURIComponent(p.id)}`),
    );
    const xml = [
      '<?xml version="1.0" encoding="UTF-8"?>',
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
      ...urls.map((u) => `  <url><loc>${escapeHtmlAttr(u)}</loc><changefreq>daily</changefreq></url>`),
      '</urlset>',
    ].join('\n');
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(xml);
  } catch {
    res.status(500).end();
  }
});

if (fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  // Block known offline site-cloners & cross-domain asset hotlinking from rival shops
  const CLONER_UA_RE = /HTTrack|WebCopy|SiteSucker|Cyotek|Offline Explorer|Teleport Pro|WebZIP|Scrapy/i;
  const ALLOWED_BOT_RE = /facebookexternalhit|instagram|twitterbot|googlebot|zalo|bingbot/i;
  app.use((req, res, next) => {
    if (req.path === '/api/health' || req.path === '/health/ready') return next();
    const ua = String(req.headers['user-agent'] || '');
    if (CLONER_UA_RE.test(ua)) {
      return res.status(403).type('text/plain').send('Forbidden');
    }
    if (/^\/(assets|images)\//i.test(req.path)) {
      if (/^\/assets\//i.test(req.path)) {
        res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      }
      const referer = String(req.headers.referer || '').trim();
      if (referer && !ALLOWED_BOT_RE.test(ua)) {
        try {
          const refHost = new URL(referer).hostname.toLowerCase();
          const curHost = String(req.headers.host || '').toLowerCase().split(':')[0];
          if (refHost && curHost && refHost !== curHost) {
            return res.status(403).type('text/plain').send('Hotlinking forbidden');
          }
        } catch {
          // malformed referer ignored
        }
      }
    }
    return next();
  });

  const sendRenderedHtml = async (req, res) => {
    try {
      const [{ bundle }, rawHtml] = await Promise.all([
        getCachedShopBundle(getShopBundle),
        fs.promises.readFile(path.join(DIST_DIR, 'index.html'), 'utf-8'),
      ]);
      const rendered = renderHtmlWithOg(rawHtml, req, bundle);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.send(rendered);
    } catch {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    }
  };

  app.get(['/', '/index.html'], sendRenderedHtml);

  app.get('/manifest.webmanifest', (_req, res) => {
    const manifestPath = fs.existsSync(path.join(DIST_DIR, 'manifest.webmanifest'))
      ? path.join(DIST_DIR, 'manifest.webmanifest')
      : path.join(DIST_DIR, 'manifest.json');
    if (fs.existsSync(manifestPath)) {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      return res.sendFile(manifestPath);
    }
    res.status(404).end();
  });

  app.use(
    express.static(DIST_DIR, {
      maxAge: '7d',
      setHeaders: (res, filePath) => {
        if (/\.(html|js|css|mp3|json|webmanifest)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
        }
      },
    }),
  );

  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    return sendRenderedHtml(req, res);
  });
}

await initDb();
const bootStatus = await getDbStatus();
app.listen(PORT, '0.0.0.0', () => {
  startKeepAliveHeartbeat();
  console.log(
    `AIN Korea Shop listening on http://0.0.0.0:${PORT} | DB=${bootStatus.engine} (${bootStatus.counts.products} products)`,
  );
});
