import crypto from 'node:crypto';
import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import nodemailer from 'nodemailer';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as webpush from 'web-push';
import {
  authenticateAdmin,
  changeAdminPassword,
  createAdminNotification,
  createOrder,
  createProduct,
  deleteOrder,
  deleteProduct,
  deletePushSubscription,
  exportFullBackupSnapshot,
  getAdminSession,
  getAdminShopSecrets,
  getDataHealthSummary,
  getDbStatus,
  getOrInitVapidKeys,
  getShopBundle,
  getUploadedImage,
  initDb,
  listAdminNotifications,
  listAllProductsAdmin,
  listInquiries,
  listOrders,
  listPushSubscriptions,
  logAiRecommendation,
  logInquiry,
  markNotificationsRead,
  markOrderSheetSync,
  normalizeCustomerRecords,
  pruneOldAiLogs,
  revokeAdminSession,
  savePushSubscription,
  saveUploadedImage,
  trackOrdersPublic,
  updateOrderStatus,
  updateProduct,
  updateShopSettings,
} from './db.mjs';
import {
  getCachedShopBundle,
  getShopCacheStats,
  getTrafficMetrics,
  invalidateShopCache,
  laneMiddleware,
} from './trafficRouter.mjs';
import { localShopRagReply, sharedRouter } from './zopalishAiRouter.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const PORT = Number(process.env.PORT || 3001);

function formatVnd(amount) {
  return `${Number(amount || 0).toLocaleString('vi-VN')}₫`;
}

function formatOrderTimeVn(isoStr) {
  try {
    return new Date(isoStr || Date.now()).toLocaleString('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour12: false,
    });
  } catch {
    return String(isoStr || '');
  }
}

function csvCell(val) {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return `"${s.replace(/"/g, '""')}"`;
}

function xmlEscape(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function buildOrdersSpreadsheetXml(orders) {
  const headers = [
    'Mã đơn',
    'Thời gian',
    'Tên khách hàng',
    'Địa chỉ',
    'Số điện thoại',
    'Instagram khách',
    'Tên sản phẩm muốn mua',
    'Ghi chú',
    'Trạng thái',
  ];
  const widths = [110, 125, 145, 220, 110, 125, 260, 160, 95];
  const colsXml = widths.map((w) => `<Column ss:Width="${w}"/>`).join('');
  const headerCells = headers
    .map((h) => `<Cell ss:StyleID="hdr"><Data ss:Type="String">${xmlEscape(h)}</Data></Cell>`)
    .join('');

  const dataRows = orders
    .map((o) => {
      const cells = [
        o.orderCode,
        formatOrderTimeVn(o.createdAt),
        o.customerName,
        o.address,
        o.phone,
        o.customerIg,
        o.productName,
        o.note || '',
        o.status || 'Mới',
      ]
        .map((v) => `<Cell ss:StyleID="body"><Data ss:Type="String">${xmlEscape(v)}</Data></Cell>`)
        .join('');
      return `<Row>${cells}</Row>`;
    })
    .join('');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<?mso-application progid="Excel.Sheet"?>',
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"',
    ' xmlns:o="urn:schemas-microsoft-com:office:office"',
    ' xmlns:x="urn:schemas-microsoft-com:office:excel"',
    ' xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">',
    '<Styles>',
    '<Style ss:ID="hdr"><Font ss:Bold="1" ss:Color="#FFFFFF" ss:Size="11"/><Interior ss:Color="#8F1526" ss:Pattern="Solid"/><Alignment ss:Vertical="Center" ss:WrapText="1"/></Style>',
    '<Style ss:ID="body"><Alignment ss:Vertical="Center" ss:WrapText="1"/></Style>',
    '</Styles>',
    '<Worksheet ss:Name="DonHang_AIN">',
    `<Table>${colsXml}<Row ss:Height="24">${headerCells}</Row>${dataRows}</Table>`,
    '</Worksheet>',
    '</Workbook>',
  ].join('');
}

async function pushOrderToGoogleSheets(order, webhookUrl, options = {}) {
  const cleanUrl = String(webhookUrl || '').trim();
  if (!cleanUrl || !/^https:\/\//i.test(cleanUrl)) {
    return { attempted: false, ok: false, error: 'Chưa cấu hình Webhook URL.' };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_500);
  try {
    const resp = await fetch(cleanUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      redirect: 'follow',
      signal: controller.signal,
      body: JSON.stringify({
        test: Boolean(options.isTest),
        orderCode: order.orderCode,
        createdAt: formatOrderTimeVn(order.createdAt),
        customerName: order.customerName,
        address: order.address,
        phone: order.phone,
        customerIg: order.customerIg,
        productName: order.productName,
        note: order.note || '',
        status: order.status || 'Mới',
        notifyEmail: options.notifyEmail || '',
      }),
    });
    const ok = resp.ok;
    const errMsg = ok ? '' : `HTTP ${resp.status}`;
    if (!options.isTest && order.id) {
      await markOrderSheetSync(order.id, ok, errMsg);
    }
    return { attempted: true, ok, status: resp.status, error: errMsg };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Lỗi kết nối Google Sheets';
    if (!options.isTest && order.id) {
      await markOrderSheetSync(order.id, false, msg);
    }
    return { attempted: true, ok: false, error: msg };
  } finally {
    clearTimeout(timer);
  }
}

const FORMSUBMIT_ACTIVATED_ALIAS = '3def2b75537ea20fbb343052703531e0';

function resolveFormSubmitTarget(email) {
  const clean = String(email || '').trim().toLowerCase();
  if (!clean) return '';
  if (clean === 'mafarender@gmail.com') return FORMSUBMIT_ACTIVATED_ALIAS;
  return clean;
}

function buildFormSubmitClientRelay({ toEmail, subject, fields = {} }) {
  const target = resolveFormSubmitTarget(toEmail);
  if (!target) return null;
  return {
    endpoint: `https://formsubmit.co/ajax/${encodeURIComponent(target)}`,
    payload: {
      _subject: subject,
      _template: 'table',
      _captcha: 'false',
      ...fields,
    },
  };
}

function maskAdminSecrets(secrets) {
  const hasSmtpPass = Boolean(secrets?.hasSmtpPass || secrets?.smtpPass || process.env.SMTP_PASS);
  const hasResendKey = Boolean(secrets?.hasResendKey || secrets?.resendApiKey || process.env.RESEND_API_KEY);
  const hasSheetsHook = Boolean(String(secrets?.sheetsWebhookUrl || '').trim());
  const emailMode = hasSmtpPass
    ? 'gmail_smtp'
    : hasResendKey
      ? 'resend'
      : hasSheetsHook
        ? 'apps_script'
        : 'formsubmit';
  return {
    exportToken: String(secrets?.exportToken || ''),
    sheetsWebhookUrl: String(secrets?.sheetsWebhookUrl || ''),
    notifyEmail: String(secrets?.notifyEmail || ''),
    smtpUser: String(secrets?.smtpUser || secrets?.notifyEmail || ''),
    hasSmtpPass,
    hasResendKey,
    emailMode,
  };
}

function escapeHtmlBasic(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildEmailBodies(subject, fields = {}, customerIg = '') {
  const rows = Object.entries(fields);
  const cleanIg = String(customerIg || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._]/g, '');
  const igLink = cleanIg ? `https://www.instagram.com/${cleanIg}/` : '';
  const textLines = rows.map(([k, v]) => `${k}: ${String(v ?? '')}`);
  if (igLink) {
    textLines.push(`Mở nhanh Instagram khách (@${cleanIg}): ${igLink}`);
  }
  const rowsHtml = rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:8px 12px;border:1px solid #ecd6da;background:#fff8f9;font-weight:600;color:#5b101b;width:165px;">${escapeHtmlBasic(k)}</td><td style="padding:8px 12px;border:1px solid #ecd6da;color:#222;">${escapeHtmlBasic(v)}</td></tr>`,
    )
    .join('');
  const igCtaHtml = igLink
    ? `<p style="margin-top:16px;"><a href="${escapeHtmlBasic(igLink)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#72101e;color:#ffffff;text-decoration:none;font-weight:600;">Nhắn trực tiếp Instagram @${escapeHtmlBasic(cleanIg)}</a></p>`
    : '';
  const html = `<div style="font-family:Arial,sans-serif;max-width:600px;color:#222;"><h2 style="margin:0 0 12px;color:#72101e;">${escapeHtmlBasic(subject)}</h2><table style="border-collapse:collapse;width:100%;font-size:14px;">${rowsHtml}</table>${igCtaHtml}<p style="margin-top:14px;font-size:12px;color:#777;">Gửi tự động từ AIN Seoul Studio Select Shop.</p></div>`;
  return { text: textLines.join('\n'), html };
}

async function sendOwnerEmailNotification({ toEmail, subject, fields = {}, secrets = null, customerIg = '' }) {
  const cleanEmail = String(toEmail || '').trim();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { attempted: false, ok: false, error: 'Chưa cấu hình email nhận thông báo.', clientRelay: null };
  }

  const clientRelay = buildFormSubmitClientRelay({ toEmail: cleanEmail, subject, fields });
  const { text: plainText, html: htmlBody } = buildEmailBodies(subject, fields, customerIg);

  // 1. Direct Gmail SMTP (App Password via nodemailer) - ~1s, zero third-party WAF
  const smtpPass = String(secrets?.smtpPass || process.env.SMTP_PASS || '').trim();
  const smtpUser = String(secrets?.smtpUser || process.env.SMTP_USER || cleanEmail).trim();
  if (smtpPass && smtpUser) {
    try {
      const transporter = nodemailer.createTransport({
        host: 'smtp.gmail.com',
        port: 465,
        secure: true,
        auth: { user: smtpUser, pass: smtpPass },
        connectionTimeout: 8_000,
        greetingTimeout: 8_000,
        socketTimeout: 10_000,
      });
      await transporter.sendMail({
        from: `"AIN Seoul Studio" <${smtpUser}>`,
        to: cleanEmail,
        subject,
        text: plainText,
        html: htmlBody,
      });
      return {
        attempted: true,
        ok: true,
        provider: 'gmail_smtp',
        info: 'Đã gửi tức thì qua Gmail SMTP',
        error: '',
        clientRelay: null,
      };
    } catch (smtpErr) {
      // Log and fall through to next configured provider
      const errMsg = smtpErr instanceof Error ? smtpErr.message : 'Gmail SMTP error';
      console.warn('Gmail SMTP send failed, falling back:', errMsg);
    }
  }

  // 2. Resend API (free 3,000/month)
  const resendKey = String(secrets?.resendApiKey || process.env.RESEND_API_KEY || '').trim();
  if (resendKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7_000);
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${resendKey}`,
        },
        signal: controller.signal,
        body: JSON.stringify({
          from: process.env.RESEND_FROM || 'AIN Korea Shop <onboarding@resend.dev>',
          to: [cleanEmail],
          subject,
          text: plainText,
          html: htmlBody,
        }),
      });
      const ok = resp.ok;
      if (ok) {
        return {
          attempted: true,
          ok: true,
          provider: 'resend',
          info: 'Đã gửi qua Resend API',
          error: '',
          clientRelay: null,
        };
      }
    } catch {
      // fall through
    } finally {
      clearTimeout(timer);
    }
  }

  // 3. Google Apps Script MailApp Relay (zero password via owner's Google Sheet Web App)
  const sheetsHook = String(secrets?.sheetsWebhookUrl || process.env.GOOGLE_SHEETS_WEBHOOK_URL || '').trim();
  if (sheetsHook && /^https:\/\//i.test(sheetsHook)) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 7_000);
    try {
      const resp = await fetch(sheetsHook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        redirect: 'follow',
        signal: controller.signal,
        body: JSON.stringify({
          action: 'notify_email',
          notifyEmail: cleanEmail,
          subject,
          fields,
          customerIg,
          text: plainText,
        }),
      });
      const bodyTxt = await resp.text();
      let parsed = null;
      try {
        parsed = JSON.parse(bodyTxt);
      } catch {
        // non-json
      }
      if (resp.ok && (parsed?.emailed === true || parsed?.ok === true)) {
        return {
          attempted: true,
          ok: true,
          provider: 'apps_script',
          info: 'Đã gửi qua Google Apps Script MailApp',
          error: '',
          clientRelay: null,
        };
      }
    } catch {
      // fall through to FormSubmit
    } finally {
      clearTimeout(timer);
    }
  }

  // 4. FormSubmit server attempt + browser fallback relay
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4_000);
  try {
    const resp = await fetch(clientRelay.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Referer: 'https://ain-korea.onrender.com',
        Origin: 'https://ain-korea.onrender.com',
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
      signal: controller.signal,
      body: JSON.stringify(clientRelay.payload),
    });
    const text = await resp.text();
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      // non-json
    }
    const ok = resp.ok && (parsed?.success === 'true' || parsed?.success === true || !parsed);
    const msg = parsed?.message ? String(parsed.message) : '';
    return {
      attempted: true,
      ok,
      provider: 'formsubmit',
      info: msg,
      error: ok ? '' : msg || `HTTP ${resp.status}`,
      clientRelay: ok ? null : clientRelay,
    };
  } catch (err) {
    return {
      attempted: true,
      ok: false,
      error: err instanceof Error ? err.message : 'Lỗi gửi email thông báo',
      clientRelay,
    };
  } finally {
    clearTimeout(timer);
  }
}

function cleanAiProse(text) {
  return String(text || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+\*/g, ' ')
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
    .map(
      (p) =>
        `- [${p.id}] ${p.name} | ${p.category} | ~${formatVnd(p.priceMin || p.price)}–${formatVnd(p.priceMax || p.price)} (TB: ${formatVnd(p.price)}/${p.unit}) | ${p.shortDesc}`,
    )
    .join('\n');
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
app.use(express.json({ limit: '3mb' }));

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

async function requireAdminOrExportKey(req, res, next) {
  try {
    const token = extractAdminToken(req);
    const session = await getAdminSession(token);
    if (session) {
      req.adminUser = session;
      return next();
    }
    const providedKey = String(req.query?.key || '').trim();
    const secrets = await getAdminShopSecrets();
    if (
      providedKey &&
      secrets.exportToken &&
      providedKey.length === secrets.exportToken.length &&
      crypto.timingSafeEqual(Buffer.from(providedKey), Buffer.from(secrets.exportToken))
    ) {
      return next();
    }
    return res.status(401).json({
      ok: false,
      requireAuth: true,
      error: 'Cần đăng nhập Admin hoặc dùng link có mã bảo mật ?key=...',
    });
  } catch {
    return res.status(401).json({ ok: false, requireAuth: true, error: 'Chưa xác thực quyền xuất Excel.' });
  }
}

const ordersLane = laneMiddleware('orders');
const aiLane = laneMiddleware('ai');
const catalogAdminLane = laneMiddleware('catalog_admin');

app.use('/api/orders', (req, res, next) =>
  req.path.startsWith('/export.') ? catalogAdminLane(req, res, next) : ordersLane(req, res, next),
);
app.use('/api/inquiries', ordersLane);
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
    const { bundle, cacheStatus } = await getCachedShopBundle(getShopBundle);
    res.setHeader('X-AIN-Cache', cacheStatus);
    res.json(bundle);
  } catch (err) {
    res.status(500).json({ error: 'Không đọc được dữ liệu cửa hàng.' });
  }
});

app.get('/api/images/:id', async (req, res) => {
  try {
    const id = String(req.params.id || '').trim();
    if (imageMemoryCache.has(id)) {
      const cached = imageMemoryCache.get(id);
      res.setHeader('Content-Type', cached.mimeType);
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
    const [secrets, notifData] = await Promise.all([
      getAdminShopSecrets(),
      listAdminNotifications(1),
    ]);
    setAdminSessionCookie(req, res, auth.token);
    res.json({
      ok: true,
      user: auth.user,
      expiresAt: auth.expiresAt,
      secrets: maskAdminSecrets(secrets),
      unreadNotifications: notifData.unreadCount,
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
    const [secrets, notifData] = await Promise.all([
      getAdminShopSecrets(),
      listAdminNotifications(1),
    ]);
    res.json({
      ok: true,
      authenticated: true,
      user: {
        id: session.userId,
        username: session.username,
        displayName: session.displayName,
      },
      secrets: maskAdminSecrets(secrets),
      unreadNotifications: notifData.unreadCount,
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

app.get('/api/admin/notifications', requireAdmin, async (_req, res) => {
  try {
    const data = await listAdminNotifications(50);
    res.json({ ok: true, ...data });
  } catch {
    res.status(500).json({ ok: false, error: 'Không tải được hộp thư thông báo.' });
  }
});

app.post('/api/admin/notifications/read', requireAdmin, async (req, res) => {
  try {
    const result = await markNotificationsRead({
      id: req.body?.id ?? null,
      all: req.body?.all === true,
    });
    res.json({ ok: true, ...result });
  } catch {
    res.status(500).json({ ok: false, error: 'Không cập nhật được trạng thái thông báo.' });
  }
});

let vapidInitPromise = null;
async function ensureWebPushConfigured() {
  if (!vapidInitPromise) {
    vapidInitPromise = (async () => {
      const keys = await getOrInitVapidKeys(() => webpush.generateVAPIDKeys());
      webpush.setVapidDetails('mailto:mafarender@gmail.com', keys.publicKey, keys.privateKey);
      return keys;
    })().catch((err) => {
      vapidInitPromise = null;
      throw err;
    });
  }
  return vapidInitPromise;
}

async function sendAdminWebPush({ title, body, tag = 'ain-order-alert', url = '/?admin=notifications' }) {
  try {
    await ensureWebPushConfigured();
    const subs = await listPushSubscriptions();
    if (!subs.length) return { total: 0, sent: 0, failed: 0 };
    const payload = JSON.stringify({ title, body, tag, url });
    const results = await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(sub, payload, { TTL: 86_400, urgency: 'high' });
          return true;
        } catch (err) {
          const code = Number(err?.statusCode || 0);
          if (code === 404 || code === 410) {
            await deletePushSubscription(sub.endpoint).catch(() => {});
          }
          throw err;
        }
      }),
    );
    const sent = results.filter((r) => r.status === 'fulfilled').length;
    return { total: subs.length, sent, failed: subs.length - sent };
  } catch (err) {
    console.warn('sendAdminWebPush failed:', err instanceof Error ? err.message : err);
    return { total: 0, sent: 0, failed: 0 };
  }
}

app.get('/api/admin/push/vapid', requireAdmin, async (_req, res) => {
  try {
    const [keys, subs] = await Promise.all([ensureWebPushConfigured(), listPushSubscriptions()]);
    res.json({ ok: true, publicKey: keys.publicKey, subscribedCount: subs.length });
  } catch {
    res.status(500).json({ ok: false, error: 'Không khởi tạo được khóa thông báo nền.' });
  }
});

app.post('/api/admin/push/subscribe', requireAdmin, async (req, res) => {
  try {
    const sub = req.body?.subscription || req.body || {};
    const endpoint = String(sub.endpoint || '').trim();
    const p256dh = String(sub.keys?.p256dh || '').trim();
    const auth = String(sub.keys?.auth || '').trim();
    if (!endpoint || !p256dh || !auth) {
      return res.status(400).json({ ok: false, error: 'Thiếu dữ liệu subscription Web Push.' });
    }
    const subscribedCount = await savePushSubscription({
      endpoint,
      p256dh,
      auth,
      userAgent: String(req.headers['user-agent'] || ''),
    });
    res.json({ ok: true, subscribedCount });
  } catch (err) {
    res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Không đăng ký được chuông báo nền.' });
  }
});

app.post('/api/admin/push/unsubscribe', requireAdmin, async (req, res) => {
  try {
    const endpoint = String(req.body?.endpoint || '').trim();
    const subscribedCount = await deletePushSubscription(endpoint);
    res.json({ ok: true, subscribedCount });
  } catch {
    res.status(500).json({ ok: false, error: 'Không tắt được đăng ký chuông báo.' });
  }
});

app.post('/api/admin/push/test', requireAdmin, async (_req, res) => {
  try {
    const result = await sendAdminWebPush({
      title: '🔔 AIN Shop · Chuông báo đang hoạt động!',
      body: 'Khi có đơn hàng hoặc tin nhắn mới, thiết bị sẽ rung chuông & báo ngay kể cả khi đã đóng web.',
      tag: 'ain-push-test',
      url: '/?admin=notifications',
    });
    res.json({ ok: true, ...result });
  } catch {
    res.status(500).json({ ok: false, error: 'Không gửi được chuông báo thử.' });
  }
});

app.post('/api/admin/test-email', requireAdmin, async (req, res) => {
  try {
    const secrets = await getAdminShopSecrets();
    const targetEmail = String(req.body?.notifyEmail || secrets.notifyEmail || '').trim();
    const mailRes = await sendOwnerEmailNotification({
      toEmail: targetEmail,
      secrets,
      subject: '[AIN Korea] Email thử nghiệm kết nối thông báo đơn hàng',
      fields: {
        'Shop': 'AIN (@rookie_club26)',
        'Thời gian': formatOrderTimeVn(new Date().toISOString()),
        'Nội dung': 'Đây là email kiểm tra từ trang Quản trị AIN. Khi có đơn đặt hàng hoặc lời nhắn mới, thông báo sẽ tự gửi về hộp thư này.',
      },
    });
    if (!mailRes.attempted) {
      return res.status(400).json({ ok: false, error: mailRes.error });
    }
    res.json({
      ok: mailRes.ok,
      provider: mailRes.provider || '',
      info: mailRes.info,
      error: mailRes.error,
      targetEmail,
      clientRelay: mailRes.clientRelay || null,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Lỗi gửi email thử.' });
  }
});

app.post('/api/admin/upload-image', requireAdmin, async (req, res) => {
  try {
    const dataUrl = String(req.body?.dataUrl || '').trim();
    const match = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
    if (!match) {
      return res.status(400).json({ ok: false, error: 'Định dạng ảnh không hợp lệ (chỉ hỗ trợ JPG, PNG, WebP).' });
    }
    const saved = await saveUploadedImage({
      mimeType: match[1].toLowerCase(),
      dataBase64: match[2],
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

app.put('/api/shop/settings', requireAdmin, async (req, res) => {
  try {
    const updatedShop = await updateShopSettings(req.body || {});
    const secrets = await getAdminShopSecrets();
    invalidateShopCache();
    res.json({ ok: true, shop: updatedShop, secrets: maskAdminSecrets(secrets) });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không lưu được cài đặt shop.';
    res
      .status(
        msg.includes('ký tự') || msg.includes('https://') || msg.includes('Email') || msg.includes('Gmail')
          ? 400
          : 500,
      )
      .json({ error: msg });
  }
});

app.post('/api/products', requireAdmin, async (req, res) => {
  try {
    const product = await createProduct(req.body || {});
    invalidateShopCache();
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
    res.json({ ok: true, product });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không cập nhật được sản phẩm.';
    res.status(msg.includes('Không tìm thấy') ? 404 : 400).json({ error: msg });
  }
});

app.delete('/api/products/:id', requireAdmin, async (req, res) => {
  try {
    await deleteProduct(req.params.id);
    invalidateShopCache();
    res.json({ ok: true, id: req.params.id });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không xóa được sản phẩm.';
    res.status(msg.includes('Không tìm thấy') ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/inquiries', async (req, res) => {
  try {
    const saved = await logInquiry(req.body || {});
    const contactText = String(req.body?.customerContact || '').trim();
    const igFromContact = contactText.startsWith('@') ? contactText : '';
    const itemSummary =
      saved.items.length > 0
        ? saved.items.map((it) => `${it.quantity}x ${it.name}`).join(', ')
        : 'Hỏi tư vấn / Pick riêng';
    await createAdminNotification({
      type: 'inquiry',
      refCode: `INQ-${saved.id}`,
      title: `Tin nhắn mới từ ${saved.customerName || 'khách trên web'}`,
      body: `${itemSummary} · ${contactText ? `LH: ${contactText} · ` : ''}${String(saved.message || '').slice(0, 200)}`,
      customerIg: igFromContact,
      customerPhone: /^\d/.test(contactText) ? contactText : '',
    }).catch(() => {});

    sendAdminWebPush({
      title: `💬 Tin nhắn mới từ ${saved.customerName || 'khách trên web'}`,
      body: `${itemSummary}${contactText ? ` · ${contactText}` : ''}`,
      tag: `inq-${saved.id}`,
      url: '/?admin=notifications',
    }).catch(() => {});

    let emailNotified = false;
    let clientRelay = null;
    if (req.body?.sendEmail === true) {
      const secrets = await getAdminShopSecrets();
      const mailRes = await sendOwnerEmailNotification({
        toEmail: secrets.notifyEmail,
        secrets,
        customerIg: igFromContact,
        subject: `[AIN Korea] Tin nhắn mới từ khách ${saved.customerName || 'trên web'}`,
        fields: {
          'Khách hàng': saved.customerName || '(Không ghi tên)',
          'Liên hệ (IG/SĐT)': contactText || '(Xem trong nội dung)',
          'Thời gian': formatOrderTimeVn(saved.createdAt),
          'Sản phẩm đang chọn': itemSummary,
          'Nội dung lời nhắn': saved.message,
        },
      });
      emailNotified = mailRes.ok;
      clientRelay = mailRes.clientRelay || null;
    }
    res.status(201).json({ ok: true, inquiry: saved, emailNotified, clientRelay });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Không lưu được yêu cầu.' });
  }
});

app.get('/api/inquiries', requireAdmin, async (_req, res) => {
  try {
    const inquiries = await listInquiries(40);
    res.json({ ok: true, inquiries });
  } catch (err) {
    res.status(500).json({ error: 'Không tải được lịch sử đơn hỏi.' });
  }
});

app.post('/api/orders', async (req, res) => {
  try {
    const order = await createOrder(req.body || {});
    const secrets = await getAdminShopSecrets();
    await createAdminNotification({
      type: 'order',
      refCode: order.orderCode,
      title: `Đơn mới ${order.orderCode} · ${order.customerName}`,
      body: `${order.productName} · Địa chỉ: ${order.address}`,
      customerIg: order.customerIg,
      customerPhone: order.phone,
    }).catch(() => {});

    sendAdminWebPush({
      title: `🔔 Đơn mới ${order.orderCode} · ${order.customerName}`,
      body: `${order.productName} · SĐT: ${order.phone}`,
      tag: `order-${order.orderCode}`,
      url: '/?admin=notifications',
    }).catch(() => {});

    const [syncRes, mailRes] = await Promise.all([
      pushOrderToGoogleSheets(order, secrets.sheetsWebhookUrl, { notifyEmail: secrets.notifyEmail }),
      sendOwnerEmailNotification({
        toEmail: secrets.notifyEmail,
        secrets,
        customerIg: order.customerIg,
        subject: `[AIN Korea] Đơn đặt hàng mới ${order.orderCode} — ${order.customerName}`,
        fields: {
          'Mã đơn': order.orderCode,
          'Khách hàng': order.customerName,
          'Số điện thoại': order.phone,
          'Instagram khách': order.customerIg,
          'Địa chỉ nhận hàng': order.address,
          'Sản phẩm muốn mua': order.productName,
          'Thời gian gửi': formatOrderTimeVn(order.createdAt),
        },
      }),
    ]);
    const updatedOrder = {
      ...order,
      sheetSynced: syncRes.ok,
      sheetError: syncRes.error || '',
    };
    res.status(201).json({
      ok: true,
      order: updatedOrder,
      sheetSynced: syncRes.ok,
      emailNotified: mailRes.ok,
      clientRelay: mailRes.clientRelay || null,
    });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Không lưu được đơn đặt hàng.' });
  }
});

app.get('/api/orders', requireAdmin, async (_req, res) => {
  try {
    const orders = await listOrders(200);
    res.json({ ok: true, orders });
  } catch (err) {
    res.status(500).json({ error: 'Không tải được danh sách đơn đặt hàng.' });
  }
});

app.get('/api/orders/track', async (req, res) => {
  try {
    const q = String(req.query?.q || '');
    const results = await trackOrdersPublic(q);
    res.json({ ok: true, results });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không tra cứu được đơn hàng.';
    res.status(msg.includes('Vui lòng') ? 400 : 500).json({ ok: false, error: msg });
  }
});

app.patch('/api/orders/:id', requireAdmin, async (req, res) => {
  try {
    const order = await updateOrderStatus(req.params.id, req.body?.status);
    res.json({ ok: true, order });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không cập nhật được trạng thái đơn.';
    res.status(msg.includes('Không tìm thấy') ? 404 : 400).json({ error: msg });
  }
});

app.delete('/api/orders/:id', requireAdmin, async (req, res) => {
  try {
    await deleteOrder(req.params.id);
    res.json({ ok: true, id: req.params.id });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Không xóa được đơn hàng.';
    res.status(msg.includes('Không tìm thấy') ? 404 : 400).json({ error: msg });
  }
});

app.post('/api/orders/test-webhook', requireAdmin, async (req, res) => {
  try {
    const secrets = await getAdminShopSecrets();
    const url = String(req.body?.webhookUrl || secrets.sheetsWebhookUrl || '').trim();
    const testOrder = {
      orderCode: 'AIN-TEST-0001',
      createdAt: new Date().toISOString(),
      customerName: 'Đơn thử nghiệm AIN',
      address: 'Hà Nội / TP.HCM',
      phone: '0900000000',
      customerIg: '@rookie_club26',
      productName: 'Test kết nối Google Sheets tự động',
      note: 'Có thể xóa dòng test này trong Google Sheets',
      status: 'Mới',
    };
    const syncRes = await pushOrderToGoogleSheets(testOrder, url, { isTest: true });
    if (!syncRes.attempted) {
      return res.status(400).json({ ok: false, error: syncRes.error });
    }
    res.json({ ok: syncRes.ok, status: syncRes.status, error: syncRes.error });
  } catch (err) {
    res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Lỗi test webhook' });
  }
});

app.get('/api/orders/export.csv', requireAdminOrExportKey, async (_req, res) => {
  try {
    const orders = await listOrders(500);
    const headers = [
      'Mã đơn',
      'Thời gian',
      'Tên khách hàng',
      'Địa chỉ',
      'Số điện thoại',
      'Instagram khách',
      'Tên sản phẩm muốn mua',
      'Ghi chú',
      'Trạng thái',
    ];
    const rows = orders.map((o) =>
      [
        o.orderCode,
        formatOrderTimeVn(o.createdAt),
        o.customerName,
        o.address,
        o.phone,
        o.customerIg,
        o.productName,
        o.note || '',
        o.status || 'Mới',
      ]
        .map(csvCell)
        .join(','),
    );
    const csvContent = `\uFEFF${[headers.map(csvCell).join(','), ...rows].join('\r\n')}`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="AIN-don-hang.csv"');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.send(csvContent);
  } catch (err) {
    res.status(500).json({ error: 'Không xuất được file CSV.' });
  }
});

app.get('/api/orders/export.xls', requireAdmin, async (_req, res) => {
  try {
    const orders = await listOrders(500);
    const xml = buildOrdersSpreadsheetXml(orders);
    res.setHeader('Content-Type', 'application/vnd.ms-excel; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="AIN-don-hang.xls"');
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.send(`\uFEFF${xml}`);
  } catch (err) {
    res.status(500).json({ error: 'Không xuất được file Excel.' });
  }
});

app.get('/api/system/status', requireAdmin, async (_req, res) => {
  try {
    const [dataHealth, aiStatus] = await Promise.all([
      getDataHealthSummary(),
      Promise.resolve(sharedRouter.getStatus()),
    ]);
    res.json({
      ok: true,
      customerDataProtected: true,
      traffic: getTrafficMetrics(),
      caches: {
        catalog: getShopCacheStats(),
        ai: sharedRouter.getCacheStats(),
        providersActiveCount: aiStatus.providers.filter((p) => p.callable && p.circuit_state === 'CLOSED').length,
        providersOpenCircuits: aiStatus.providers.filter((p) => p.circuit_state !== 'CLOSED').map((p) => p.id),
      },
      dataHealth,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Không kiểm tra được trạng thái hệ thống.' });
  }
});

app.post('/api/system/cache/clear', requireAdmin, async (req, res) => {
  try {
    const scope = ['all', 'ai', 'catalog', 'circuits'].includes(String(req.body?.scope || ''))
      ? String(req.body.scope)
      : 'all';

    const beforeStatus = await getDbStatus();
    const cleared = { catalogEntries: 0, aiEntries: 0, circuitsReset: 0 };

    if (scope === 'all' || scope === 'catalog') {
      cleared.catalogEntries = invalidateShopCache().cleared;
    }
    if (scope === 'all' || scope === 'ai') {
      cleared.aiEntries = sharedRouter.clearCache().clearedEntries;
    }
    if (scope === 'all' || scope === 'circuits') {
      cleared.circuitsReset = sharedRouter.resetCircuits().providersReset;
    }

    const afterStatus = await getDbStatus();
    const customerDataIntact =
      beforeStatus.counts.orders === afterStatus.counts.orders &&
      beforeStatus.counts.inquiries === afterStatus.counts.inquiries &&
      beforeStatus.counts.products === afterStatus.counts.products;

    res.json({
      ok: true,
      scope,
      cleared,
      customerDataIntact,
      protectedCounts: afterStatus.counts,
    });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Không xoá được bộ đệm RAM.' });
  }
});

app.post('/api/system/data/normalize', requireAdmin, async (_req, res) => {
  try {
    const result = await normalizeCustomerRecords();
    res.json({ ok: true, customerDataIntact: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Không chuẩn hoá được dữ liệu khách hàng.' });
  }
});

app.post('/api/system/data/prune-ai-logs', requireAdmin, async (req, res) => {
  try {
    const days = Number(req.body?.days || 30);
    const result = await pruneOldAiLogs(days);
    res.json({ ok: true, customerDataIntact: true, ...result });
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Không dọn được log AI cũ.' });
  }
});

app.get('/api/system/backup.json', requireAdmin, async (_req, res) => {
  try {
    const snapshot = await exportFullBackupSnapshot();
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="AIN-backup-${stamp}.json"`);
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.send(JSON.stringify(snapshot, null, 2));
  } catch (err) {
    res.status(500).json({ ok: false, error: 'Không xuất được file sao lưu dữ liệu.' });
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
      return res.status(400).json({ error: 'Bạn hãy nhập câu hỏi cho trợ lý AIN nha.' });
    }

    const { bundle: data, cacheStatus } = await getCachedShopBundle(getShopBundle);
    res.setHeader('X-AIN-Cache', cacheStatus);
    const igHandle = data.shop.handle || `@${data.shop.instagramHandle || 'rookie_club26'}`;
    const catalogBlock = buildCompactCatalogBlock(data.products);
    const historySnippet = Array.isArray(history)
      ? history
          .slice(-6)
          .map((m) => `${m.role === 'user' ? 'Khách' : 'AIN AI'}: ${String(m.text || '').slice(0, 220)}`)
          .join('\n')
      : '';

    const systemPrompt = [
      `Bạn là trợ lý tư vấn thông minh, tinh tế của shop "${data.shop.name}" (${igHandle}) — "From Korea, with love".`,
      `Thông tin shop: Bán sẵn đồ Hàn/hoa quả/lưu niệm/trang sức/quần áo/mỹ phẩm VÀ nhận PICK ĐỒ HÀN QUỐC THEO YÊU CẦU chính hãng 100% có bill store (Olive Young, Musinsa, Lotte Mart, Artbox, Sulwhasoo, MLB...).`,
      `Hỗ trợ: 09:00 sáng – 02:00 đêm hôm sau (Ngày thường), 09:00 sáng – 03:00 sáng hôm sau (Cuối tuần). Hàng pick từ Hàn về sau 7–14 ngày kể từ Thứ 2 tiếp theo.`,
      `Cách đặt hàng: Khách chốt đơn qua Instagram ${igHandle} hoặc điền "Form đặt hàng nhanh" (5 ô: Tên, Địa chỉ, SĐT, Instagram, Tên sản phẩm) ngay trên web. Sau khi gửi form, shop sẽ liên hệ xác nhận qua Instagram ${igHandle} hoặc số điện thoại khách cung cấp. Web KHÔNG thanh toán online.`,
      'Quy tắc bắt buộc:',
      '1. CHỈ trả lời bằng 100% tiếng Việt chuẩn tự nhiên, chuẩn xác, KHÔNG chêm chữ Trung Quốc/Nhật. Trả lời ngắn gọn 3–5 câu súc tích.',
      '2. Trả lời linh hoạt, thông minh MỌI kiểu câu hỏi trong 3–5 câu ngắn gọn: hỏi về loại da (da dầu mụn, da khô, nhạy cảm), tư vấn quà tặng theo tuổi/dịp/tính cách, chọn size, so sánh sản phẩm, hỏi thông tin shop/bill/ship, hay trò chuyện thoải mái.',
      '3. Nếu trong KHO SẴN bên dưới có món thật sự khớp nhu cầu, gợi ý tự nhiên kèm khoảng giá VND và ghi `[PRODUCTS: id1, id2]` (tối đa 3 ID) ở dòng cuối cùng.',
      '4. Nếu khách hỏi món cần pick riêng ngoài kho, hỏi tư vấn da/quà chung, hoặc chỉ hỏi thông tin shop/cách mua thì TƯ VẤN CHUYÊN SÂU RÕ TÊN MÓN HÀN PHÙ HỢP (hoặc trả lời trực tiếp câu hỏi) và ghi `[PRODUCTS: NONE]` ở dòng cuối — TUYỆT ĐỐI không ép ghép sản phẩm kho sẵn không liên quan.',
      '',
      'KHO SẢN PHẨM SẴN CỦA AIN:',
      catalogBlock,
    ].join('\n');

    const userPrompt = historySnippet
      ? `Lịch sử trò chuyện gần đây:\n${historySnippet}\n\nCâu hỏi hiện tại của khách: ${userMsg}`
      : userMsg;

    let fallbackMatchedIds = [];
    const result = await sharedRouter.routeCompletion({
      task: 'ain_smart_chat_v2',
      systemPrompt,
      userPrompt,
      maxTokens: 480,
      temperature: 0.4,
      maxTotalMs: 18_500,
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
    const cleanReply = cleanAiProse(
      stripProductTag(result.text)
        .replace(/ZaloPay/gi, 'chuyển khoản ngân hàng')
        .replace(/\bZalo\b/gi, `Instagram ${igHandle}`),
    );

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
    } = req.body || {};
    const userDesc = String(description || note || '').trim();
    const selectedCats = Array.isArray(categories) ? categories.map(String) : [];
    const { bundle: data, cacheStatus } = await getCachedShopBundle(getShopBundle);
    res.setHeader('X-AIN-Cache', cacheStatus);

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

    const igHandle = data.shop.handle || `@${data.shop.instagramHandle || 'rookie_club26'}`;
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
      : 'Linh hoạt theo câu hỏi của khách';

    const fullCatalogBlock = buildCompactCatalogBlock(data.products);
    const jsonSystemPrompt = [
      `Bạn là chuyên gia tư vấn Personal Shopper cực kỳ thông minh, khéo léo của shop "${data.shop.name}" (${igHandle}) — From Korea, with love.`,
      `Thông tin shop: AIN bán sẵn đồ tuyển chọn tại KHO SẴN bên dưới VÀ nhận PICK MỌI ĐỒ HÀN QUỐC THEO YÊU CẦU chính hãng 100% có bill store (Olive Young, Musinsa, Lotte Mart, Artbox, Sulwhasoo, MLB, COSRX, Rom&nd...). Giờ hỗ trợ: 09:00 sáng – 02:00 đêm hôm sau (Ngày thường) và 09:00 sáng – 03:00 sáng hôm sau (Cuối tuần). Hàng pick từ Hàn về sau 7–14 ngày kể từ Thứ 2 tiếp theo. Khách đặt qua Instagram ${igHandle} hoặc điền "Form đặt hàng nhanh" trên web.`,
      'NGUYÊN TẮC CỐT LÕI:',
      '1. ĐỌC KỸ câu hỏi/mô tả tự do của khách. Ưu tiên HIỂU ĐÚNG Ý KHÁCH thay vì áp đặt rập khuôn các nút chip bên trên nếu khách đang hỏi chuyện khác.',
      '2. Chọn CHÍNH XÁC 1 trong 3 mode:',
      '   - "catalog": Khi 1–2 món trong KHO SẴN phù hợp nhu cầu khách (hoặc khi khách bấm chọn quà mà không hỏi chuyện ngoài lề). BẮT BUỘC điền ID thật từ KHO SẴN vào "catalogIds" (1–3 mã) để web hiển thị ảnh minh họa sản phẩm đẹp bên dưới.',
      '   - "custom_pick": Khi khách cần sản phẩm/thương hiệu/size/loại da cụ thể ngoài kho (ví dụ: da dầu mụn cần COSRX/Skin1004/Round Lab, tặng sếp nữ cần Sulwhasoo/túi da, giày MLB size 42, bánh cá Orion, son Rom&nd...). Đề xuất 1–2 sản phẩm Hàn Quốc THẬT vào "customPicks". Đặc biệt nếu khách hỏi vấn đề da chuyên biệt (như da dầu mụn), TUYỆT ĐỐI không gượng ép ghép son môi, phấn má hay kẹo trong kho sẵn.',
      '   - "advice_only": CHỈ dùng khi khách hỏi thông tin vận hành shop (giờ mở cửa, ship, bill, cách đặt) hoặc trò chuyện vu vơ KHÔNG gợi ý món nào. TUYỆT ĐỐI không nhắc tên sản phẩm trong "reply" nếu đang để "catalogIds": [].',
      '3. CHỈ dùng 100% tiếng Việt chuẩn tự nhiên (KHÔNG chêm ký tự Trung Quốc/Nhật, KHÔNG dùng dấu ** markdown trong văn bản JSON). Luôn xưng hô thân thiện "AIN" / "mình" – "bạn" (tuyệt đối KHÔNG xưng "tôi"). Phần "analysis" và "reply" PHẢI nhất quán với các món đã chọn, và nếu chọn món đã có trong KHO SẴN thì BẮT BUỘC dùng "mode":"catalog" và điền "catalogIds".',
      '4. Trả về ĐÚNG 1 JSON object hợp lệ duy nhất (không markdown, không giải thích ngoài JSON):',
      '{"mode":"catalog|custom_pick|advice_only","analysis":"1-2 câu phân tích sắc sảo đúng ý khách","reply":"2-4 câu tư vấn tự nhiên, thông minh, hữu ích","giftNote":"1 câu lời chúc/nhắn dễ thương hoặc chuỗi rỗng nếu không phải quà tặng","catalogIds":[],"customPicks":[{"name":"...","priceMin":150000,"priceMax":220000,"store":"Olive Young","unit":"món","category":"snack|cosmetic|decor|souvenir|fashion|other"}]}',
      '',
      'KHO SẴN CỦA AIN:',
      fullCatalogBlock,
    ].join('\n');

    const jsonUserPrompt = [
      `Thông tin form: Người nhận="${recipient}" | Ngân sách tối đa=${formatVnd(maxBudget)} (${budget}) | Nhóm chip=${selectedCatText} | Phong cách="${style}"`,
      `Câu hỏi / mô tả của khách: ${userDesc || 'Khách muốn AI chọn combo quà chuẩn gu theo các mục đã chọn trên form.'}`,
    ].join('\n');

    const inferredCats = inferIntentCategories(userDesc);
    const occasion = detectOccasionIntent(userDesc);
    const friendlyTarget = friendlyRecipient(recipient);
    const normDesc = normalizeAscii(userDesc);

    const buildFallbackJsonString = () => {
      const strictCats = selectedCats.length > 0 ? selectedCats : inferredCats;
      let pool = strictCats.length > 0
        ? data.products.filter((p) => strictCats.includes(p.category) && p.price <= maxBudget)
        : data.products.filter((p) => p.price <= maxBudget);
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

      if (userDesc && /(mo cua|may gio|ship|bao lau|bill|dia chi|o dau|cach mua)/i.test(normDesc)) {
        return JSON.stringify({
          mode: 'advice_only',
          analysis: 'Khách đang hỏi về thông tin vận hành, chính sách bill và thời gian giao hàng của AIN.',
          reply: `AIN (${igHandle}) hỗ trợ ${data.shop.hours || 'Ngày thường 9h–2h sáng, Cuối tuần 9h–3h sáng'}. Shop cam kết hàng chính hãng 100% có ảnh bill store Hàn; đơn pick từ Hàn về sau 7–14 ngày kể từ Thứ 2 tiếp theo, đặt trực tiếp qua Instagram ${igHandle} hoặc điền Form đặt hàng nhanh ngay bên dưới nhé!`,
          giftNote: '',
          catalogIds: [],
          customPicks: [],
        });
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
          : `Lọc từ kho sẵn của AIN theo nhóm ${selectedCatText} trong hạn mức ${budget}.`,
        reply: `AIN gợi ý ${fallbackNames} (tổng tham khảo ~${formatVnd(sum)}, vừa gọn ngân sách ${budget}). Bạn có thể gửi combo này sang Instagram ${igHandle} hoặc điền Form đặt hàng nhanh để shop chốt đơn ngay nha!`,
        giftNote: fallbackNote,
        catalogIds: picks.map((p) => p.id),
        customPicks: [],
      });
    };

    const aiRes = await sharedRouter.routeCompletion({
      task: 'ain_smart_recommend_v3',
      systemPrompt: jsonSystemPrompt,
      userPrompt: jsonUserPrompt,
      maxTokens: 760,
      temperature: 0.35,
      maxTotalMs: 20_000,
      expectJson: true,
      localFallbackFn: buildFallbackJsonString,
    });

    let parsed = extractJsonObject(aiRes.text);
    if (!parsed) {
      parsed = JSON.parse(buildFallbackJsonString());
    }

    const rawMode = String(parsed.mode || '').toLowerCase();
    const productById = new Map(data.products.map((p) => [p.id, p]));
    let picked = [];
    let isCustomPick = false;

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

    // Safety net 1: If the AI named real catalog products in prose but forgot to fill `catalogIds`, recover them automatically so product illustration cards always show!
    if (picked.length === 0) {
      const proseCombined = `${parsed.analysis || ''} ${parsed.reply || ''}`;
      const recovered = matchCatalogProductsInProse(proseCombined, data.products, 3);
      if (recovered.length > 0) {
        picked = recovered;
      }
    }

    // Safety net 2: When user clicked "Nhờ AI chọn giúp" using filter chips with no free-text query, guarantee catalog picks so cards show.
    if (picked.length === 0 && !userDesc) {
      const fallbackParsed = JSON.parse(buildFallbackJsonString());
      for (const rawId of fallbackParsed.catalogIds || []) {
        const found = productById.get(String(rawId).trim());
        if (found && !picked.some((x) => x.id === found.id)) picked.push(found);
      }
      parsed = fallbackParsed;
    }

    const effectiveMode =
      picked.length === 0
        ? 'advice_only'
        : isCustomPick
          ? 'custom_pick'
          : 'catalog';

    const analysis = cleanAiProse(parsed.analysis) ||
      (userDesc ? `Phân tích yêu cầu "${userDesc}" dành cho ${friendlyTarget}.` : `Gợi ý chọn lọc từ AIN cho ${friendlyTarget}.`);
    const reply = cleanAiProse(parsed.reply) ||
      `AIN sẵn sàng hỗ trợ qua Instagram ${igHandle} hoặc Form đặt hàng nhanh ngay bên dưới nha!`;
    const giftNote = typeof parsed.giftNote === 'string' ? cleanAiProse(parsed.giftNote) : '';

    const totalPrice = picked.reduce((acc, p) => acc + p.price, 0);
    const totalMin = picked.reduce((acc, p) => acc + (p.priceMin || p.price), 0);
    const totalMax = picked.reduce((acc, p) => acc + (p.priceMax || p.price), 0);

    const igDraft = picked.length > 0
      ? [
          `Chào ${data.shop.name} (${igHandle}), mình muốn hỏi đặt ${isCustomPick ? 'pick đồ Hàn ' : ''}cho ${friendlyTarget} (${budget}):`,
          ...(userDesc ? [`Yêu cầu riêng: ${userDesc}`] : []),
          ...picked.map((p) => `- ${p.name} (~${formatVnd(p.priceMin || p.price)} – ${formatVnd(p.priceMax || p.price)}${p.customStoreName ? `, tại ${p.customStoreName}` : ''})`),
          `Tổng tham khảo: ~${formatVnd(totalMin)} – ${formatVnd(totalMax)} (*Giá mang tính chất tham khảo)`,
          ...(giftNote ? [`Lời nhắn / thiệp: "${giftNote}"`] : []),
        ].join('\n')
      : [
          `Chào ${data.shop.name} (${igHandle}), mình cần tư vấn thêm:`,
          userDesc || reply,
        ].join('\n');

    void logAiRecommendation({
      description: userDesc,
      recipient,
      budget,
      categories: selectedCats,
      pickedIds: picked.map((p) => p.id),
      isCustomPick,
      provider: aiRes.provider,
    });

    res.json({
      ok: true,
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
