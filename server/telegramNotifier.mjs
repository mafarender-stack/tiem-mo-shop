const SOURCE_LABELS = {
  quick_order: 'Form đặt IG',
  chat_ig: 'Nút chat thẳng Instagram',
  cart_drawer: 'Giỏ chọn món',
  live_chat: 'Chat trực tiếp web',
  product_card: 'Thẻ sản phẩm',
  test: 'Kiểm tra Telegram',
};

const stats = {
  attempted: 0,
  sent: 0,
  failed: 0,
  lastSentAt: '',
  lastError: '',
};

export function getTelegramNotifierStats() {
  return { ...stats };
}

function escapeHtml(raw) {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatVietnamTime(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      dateStyle: 'short',
      timeStyle: 'medium',
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

export async function sendZeroPiiTelegramAlert({
  config,
  shop,
  source,
  itemSummary,
  itemCount = 0,
  isTest = false,
  replyUrl = '',
}) {
  const testWebhookUrl = String(process.env.TELEGRAM_WEBHOOK_TEST_URL || '').trim();
  const enabled = config?.enabled !== false;
  const botToken = String(config?.botToken || '').trim();
  const chatId = String(config?.chatId || '').trim();

  if (!testWebhookUrl && (!enabled || !botToken || !chatId)) {
    return {
      ok: false,
      skipped: true,
      reason: 'not_configured',
      error: 'Chưa cấu hình Telegram Bot Token hoặc Chat ID.',
    };
  }

  stats.attempted += 1;
  const shopName = String(shop?.name || 'AIN Korea').trim();
  const handle = String(shop?.handle || '@ain2026_').trim();
  const sourceLabel = SOURCE_LABELS[source] || SOURCE_LABELS.chat_ig;
  const cleanSummary = String(itemSummary || 'Hỏi tư vấn / nhờ pick đồ Hàn').trim();
  const count = Math.max(0, Number(itemCount) || 0);
  const cleanReplyUrl = /^https?:\/\//i.test(String(replyUrl || '').trim())
    ? String(replyUrl).trim()
    : '';

  const lines = [
    isTest
      ? `<b>[TEST] ${escapeHtml(shopName)} (${escapeHtml(handle)})</b>`
      : `🔔 <b>${escapeHtml(shopName)} (${escapeHtml(handle)}) — Khách mới!</b>`,
    `• <b>Kênh:</b> ${escapeHtml(sourceLabel)}`,
    `• <b>Nội dung / Món:</b> ${escapeHtml(cleanSummary)}${count > 0 ? ` <b>(${count} món)</b>` : ''}`,
    `• <b>Thời gian (VN):</b> ${escapeHtml(formatVietnamTime())}`,
    ...(cleanReplyUrl
      ? [`👉 <a href="${escapeHtml(cleanReplyUrl)}">Mở Quản trị để trả lời khách ngay</a>`]
      : []),
    '',
    '<i>Zero-PII: không lưu tên/SĐT khách.</i>',
  ];

  const endpoint =
    testWebhookUrl || `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;

  try {
    const resp = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId || 'test',
        text: lines.join('\n'),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(7000),
    });

    const data = await resp.json().catch(() => ({}));
    if (!resp.ok || data?.ok === false) {
      const errMsg = String(data?.description || data?.error || `HTTP ${resp.status}`);
      stats.failed += 1;
      stats.lastError = errMsg;
      return { ok: false, error: errMsg };
    }

    stats.sent += 1;
    stats.lastSentAt = new Date().toISOString();
    stats.lastError = '';
    return { ok: true };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Lỗi kết nối Telegram API.';
    stats.failed += 1;
    stats.lastError = errMsg;
    return { ok: false, error: errMsg };
  }
}
