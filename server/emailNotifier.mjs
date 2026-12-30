import nodemailer from 'nodemailer';

const SOURCE_LABELS = {
  quick_order: 'Khung soạn đơn nhanh IG',
  chat_ig: 'Nút chat thẳng Instagram',
  live_chat: 'Chat trực tiếp trên web',
  product_card: 'Bấm hỏi từ thẻ sản phẩm',
  test: 'Kiểm tra hệ thống từ Quản trị',
};

const stats = {
  sentCount: 0,
  failCount: 0,
  lastChannel: 'none',
  lastAttemptAt: '',
  lastSuccessAt: '',
  lastLatencyMs: null,
  lastError: '',
};

export function getEmailNotifierStats() {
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

function buildAlertEmailContent({ shop, source, itemSummary, itemCount, isTest, replyUrl = '' }) {
  const shopName = String(shop?.name || 'AIN Korea').trim();
  const handle = String(shop?.handle || '@ain2026_').trim();
  const igUrl = String(shop?.instagramUrl || 'https://www.instagram.com/ain2026_/').trim();
  const cleanReplyUrl = /^https?:\/\//i.test(String(replyUrl || '').trim()) ? String(replyUrl).trim() : '';
  const sourceLabel = SOURCE_LABELS[source] || SOURCE_LABELS.chat_ig;
  const cleanItems = String(itemSummary || 'Hỏi tư vấn / pick đồ Hàn').trim();
  const count = Math.max(0, Number(itemCount) || 0);
  const timeStr = formatVietnamTime();

  const subject = isTest
    ? `[TEST] ${shopName} — Kiểm tra thông báo Email tức thì thành công`
    : source === 'live_chat'
      ? `[${shopName}] Khách đang nhắn trực tiếp trên web!`
      : `[${shopName}] Có khách mới bấm ${sourceLabel}${count > 0 ? ` (${count} món)` : ''}`;

  const text = [
    isTest ? `KIỂM TRA THÔNG BÁO EMAIL TỨC THÌ — ${shopName}` : `KHÁCH MỚI QUAN TÂM TRÊN WEB ${shopName}`,
    `• Nguồn: ${sourceLabel}`,
    `• Nội dung / Món: ${cleanItems}${count > 0 ? ` (${count} món)` : ''}`,
    `• Thời gian (VN): ${timeStr}`,
    ...(cleanReplyUrl ? [`• Trả lời khách ngay trên web: ${cleanReplyUrl}`] : []),
    `• Mở Instagram shop (${handle}): ${igUrl}`,
    '',
    'Lưu ý Zero-PII: Email chỉ báo tín hiệu ẩn danh, hoàn toàn không thu thập tên/SĐT/địa chỉ khách trên web.',
  ].join('\n');

  const html = `
  <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:520px;margin:0 auto;padding:20px;background:#fdf7f8;border:1px solid #f0cfd6;border-radius:16px;color:#2a1216;">
    <div style="font-size:12px;font-weight:700;color:#8f1526;letter-spacing:0.6px;text-transform:uppercase;">
      ${isTest ? 'Kiểm tra hệ thống thông báo' : 'Thông báo tức thì · Zero-PII'}
    </div>
    <h2 style="margin:6px 0 12px;font-size:19px;color:#620d19;">
      ${isTest ? `Kết nối Email ${escapeHtml(shopName)} hoạt động tốt!` : source === 'live_chat' ? `Có khách đang nhắn trực tiếp trên web ${escapeHtml(shopName)}` : `Có khách vừa bấm đặt / tư vấn tại ${escapeHtml(shopName)}`}
    </h2>
    <div style="background:#ffffff;border:1px solid #f2dce0;border-radius:12px;padding:14px 16px;line-height:1.65;font-size:14px;">
      <div><strong>Kênh thao tác:</strong> ${escapeHtml(sourceLabel)}</div>
      <div><strong>Nội dung / Món:</strong> ${escapeHtml(cleanItems)}${count > 0 ? ` <strong>(${count} món)</strong>` : ''}</div>
      <div><strong>Thời gian (VN):</strong> ${escapeHtml(timeStr)}</div>
    </div>
    <div style="margin:16px 0;display:flex;flex-wrap:wrap;gap:8px;">
      ${
        cleanReplyUrl
          ? `<a href="${escapeHtml(cleanReplyUrl)}" style="display:inline-block;padding:11px 20px;background:#8f1526;color:#ffffff;text-decoration:none;font-weight:700;border-radius:999px;font-size:14px;margin-right:8px;">Trả lời khách ngay trên web</a>`
          : ''
      }
      <a href="${escapeHtml(igUrl)}" style="display:inline-block;padding:11px 20px;background:${cleanReplyUrl ? '#ffffff' : '#8f1526'};color:${cleanReplyUrl ? '#8f1526' : '#ffffff'};border:1px solid #8f1526;text-decoration:none;font-weight:700;border-radius:999px;font-size:14px;">
        Mở Instagram ${escapeHtml(handle)}
      </a>
    </div>
    <div style="font-size:12px;color:#6d474e;border-top:1px dashed #e6c6cc;padding-top:10px;">
      Chế độ 0% dữ liệu cá nhân: không lưu họ tên, SĐT, địa chỉ hay email khách hàng trên máy chủ.
    </div>
  </div>`;

  return { subject, text, html };
}

async function fetchWithTimeout(url, options, timeoutMs = 9500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function sendViaBrevo({ apiKey, senderEmail, senderName, toEmail, subject, html, text }) {
  const resp = await fetchWithTimeout('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      accept: 'application/json',
      'content-type': 'application/json',
      'api-key': apiKey,
    },
    body: JSON.stringify({
      sender: { name: senderName, email: senderEmail },
      to: [{ email: toEmail }],
      subject,
      htmlContent: html,
      textContent: text,
    }),
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`Brevo HTTP ${resp.status}${body ? `: ${body.slice(0, 140)}` : ''}`);
  }
  return 'brevo';
}

async function sendViaResend({ apiKey, toEmail, subject, html, text }) {
  const resp = await fetchWithTimeout('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${apiKey}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      from: 'AIN Korea Shop <onboarding@resend.dev>',
      to: [toEmail],
      subject,
      html,
      text,
    }),
  });
  if (!resp.ok) {
    const body = await resp.text().catch(() => '');
    throw new Error(`Resend HTTP ${resp.status}${body ? `: ${body.slice(0, 140)}` : ''}`);
  }
  return 'resend';
}

async function sendViaGmailSmtp({ smtpUser, smtpPass, toEmail, senderName, subject, html, text }) {
  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000,
    auth: {
      user: smtpUser,
      pass: smtpPass.replace(/\s+/g, ''),
    },
  });

  await transporter.sendMail({
    from: `"${senderName}" <${smtpUser}>`,
    to: toEmail,
    subject,
    text,
    html,
  });
  return 'gmail_smtp';
}

function recordSendSuccess(channel, toEmail, startedAt) {
  const latencyMs = Date.now() - startedAt;
  stats.sentCount += 1;
  stats.lastChannel = channel;
  stats.lastSuccessAt = new Date().toISOString();
  stats.lastLatencyMs = latencyMs;
  stats.lastError = '';
  return { ok: true, channel, to: toEmail, latencyMs, error: '' };
}

export async function sendZeroPiiAlertEmail({
  config,
  shop,
  source = 'chat_ig',
  itemSummary = '',
  itemCount = 0,
  isTest = false,
  replyUrl = '',
}) {
  const startedAt = Date.now();
  stats.lastAttemptAt = new Date(startedAt).toISOString();

  if (!config?.enabled && !isTest) {
    return { ok: false, skipped: 'disabled', channel: 'none', latencyMs: 0, error: '' };
  }

  const toEmail = String(config?.notifyEmail || '').trim();
  if (!toEmail) {
    const err = 'Chưa có email nhận thông báo.';
    stats.lastError = err;
    return { ok: false, channel: 'none', latencyMs: 0, error: err };
  }

  const { subject, html, text } = buildAlertEmailContent({
    shop,
    source,
    itemSummary,
    itemCount,
    isTest,
    replyUrl,
  });

  const testWebhookUrl = String(process.env.EMAIL_WEBHOOK_TEST_URL || '').trim();
  if (testWebhookUrl) {
    try {
      const resp = await fetchWithTimeout(testWebhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: toEmail, subject, source, itemSummary, itemCount, isTest, replyUrl, text, html }),
      }, 4000);
      if (!resp.ok) throw new Error(`Test webhook HTTP ${resp.status}`);
      return recordSendSuccess('test_webhook', toEmail, startedAt);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test webhook error';
      stats.failCount += 1;
      stats.lastError = msg;
      return { ok: false, channel: 'test_webhook', to: toEmail, latencyMs: Date.now() - startedAt, error: msg };
    }
  }

  const senderName = String(shop?.name || 'AIN Korea').trim();
  const attempts = [];
  if (config.brevoApiKey) {
    attempts.push(() =>
      sendViaBrevo({
        apiKey: config.brevoApiKey,
        senderEmail: config.smtpUser || toEmail,
        senderName,
        toEmail,
        subject,
        html,
        text,
      }),
    );
  }
  if (config.resendApiKey) {
    attempts.push(() =>
      sendViaResend({ apiKey: config.resendApiKey, toEmail, subject, html, text }),
    );
  }
  if (config.smtpUser && config.smtpPass) {
    attempts.push(() =>
      sendViaGmailSmtp({
        smtpUser: config.smtpUser,
        smtpPass: config.smtpPass,
        toEmail,
        senderName,
        subject,
        html,
        text,
      }),
    );
  }

  const errors = [];
  for (const sendFn of attempts) {
    try {
      const channel = await sendFn();
      return recordSendSuccess(channel, toEmail, startedAt);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Email send error');
    }
  }

  const finalError =
    errors.length > 0
      ? errors.join(' | ')
      : 'Chưa cấu hình khóa Brevo / Resend API hoặc Gmail App Password 16 ký tự.';
  stats.failCount += 1;
  stats.lastError = finalError;
  return {
    ok: false,
    channel: config.activeChannel || 'none',
    to: toEmail,
    latencyMs: Date.now() - startedAt,
    error: finalError,
  };
}

export function maskEmailAddress(email) {
  const clean = String(email || '').trim();
  const atIdx = clean.indexOf('@');
  if (atIdx <= 0) return '***';
  const local = clean.slice(0, atIdx);
  const domain = clean.slice(atIdx + 1);
  let maskedLocal = '*';
  if (local.length === 1) {
    maskedLocal = '*';
  } else if (local.length <= 3) {
    maskedLocal = `${local[0]}${'*'.repeat(local.length - 1)}`;
  } else {
    const keepStart = 2;
    const keepEnd = local.length >= 6 ? 2 : 1;
    const starCount = Math.max(3, local.length - keepStart - keepEnd);
    maskedLocal = `${local.slice(0, keepStart)}${'*'.repeat(starCount)}${local.slice(-keepEnd)}`;
  }
  return `${maskedLocal}@${domain}`;
}

function buildRecoveryOtpEmailContent({ shop, username, otpCode, expiresMinutes = 10 }) {
  const shopName = String(shop?.name || 'AIN Korea').trim();
  const handle = String(shop?.handle || '@ain2026_').trim();
  const cleanUser = String(username || 'admin').trim();
  const timeStr = formatVietnamTime();
  const exp = Math.max(1, Number(expiresMinutes) || 10);

  const subject = `[${shopName}] Mã OTP khôi phục mật khẩu Admin: ${otpCode}`;

  const text = [
    `KHÔI PHỤC MẬT KHẨU QUẢN TRỊ — ${shopName}`,
    `• Tài khoản Chủ shop: @${cleanUser}`,
    `• Mã OTP xác minh (6 số): ${otpCode}`,
    `• Thời hạn hiệu lực: ${exp} phút (chỉ dùng 1 lần)`,
    `• Thời gian yêu cầu (VN): ${timeStr}`,
    '',
    `Lưu ý bảo mật: Tuyệt đối không chia sẻ mã OTP này cho bất kỳ ai. Nếu không phải bạn yêu cầu, hãy bỏ qua email này.`,
  ].join('\n');

  const html = `
  <div style="font-family:'Segoe UI',Arial,sans-serif;max-width:520px;margin:0 auto;padding:22px;background:#fdf7f8;border:1px solid #f0cfd6;border-radius:16px;color:#2a1216;">
    <div style="font-size:12px;font-weight:700;color:#8f1526;letter-spacing:0.6px;text-transform:uppercase;">
      Bảo mật Quản trị · Khôi phục tài khoản
    </div>
    <h2 style="margin:6px 0 10px;font-size:20px;color:#620d19;">
      Mã OTP đặt lại mật khẩu ${escapeHtml(shopName)}
    </h2>
    <p style="margin:0 0 14px;font-size:14px;line-height:1.55;color:#4a262c;">
      Có yêu cầu khôi phục mật khẩu cho tài khoản Chủ shop <strong>@${escapeHtml(cleanUser)}</strong> (${escapeHtml(handle)}).
      Nhập mã 6 số dưới đây để xác minh:
    </p>
    <div style="background:#ffffff;border:2px dashed #c9384f;border-radius:14px;padding:18px 16px;text-align:center;margin:14px 0;">
      <div style="font-family:'Consolas','Courier New',monospace;font-size:32px;font-weight:800;letter-spacing:8px;color:#8f1526;">
        ${escapeHtml(otpCode)}
      </div>
      <div style="margin-top:8px;font-size:12.5px;color:#6d474e;">
        Hiệu lực trong <strong>${exp} phút</strong> · Chỉ sử dụng <strong>1 lần</strong>
      </div>
    </div>
    <div style="background:#ffffff;border:1px solid #f2dce0;border-radius:10px;padding:10px 14px;font-size:12.5px;line-height:1.6;color:#5a3339;">
      <div><strong>Thời gian yêu cầu (VN):</strong> ${escapeHtml(timeStr)}</div>
      <div><strong>Cảnh báo bảo mật:</strong> Không gửi mã này cho bất kỳ ai. Nếu không phải bạn thao tác, hãy bỏ qua email — mật khẩu hiện tại vẫn an toàn.</div>
    </div>
  </div>`;

  return { subject, text, html };
}

export async function sendAdminRecoveryOtpEmail({
  config,
  shop,
  username,
  otpCode,
  expiresMinutes = 10,
}) {
  const startedAt = Date.now();
  stats.lastAttemptAt = new Date(startedAt).toISOString();

  const toEmail = String(config?.notifyEmail || '').trim();
  if (!toEmail) {
    const err = 'Chưa có Gmail chủ shop nhận thông báo trong Cài đặt.';
    stats.lastError = err;
    return { ok: false, channel: 'none', to: '', latencyMs: 0, error: err };
  }

  const { subject, html, text } = buildRecoveryOtpEmailContent({
    shop,
    username,
    otpCode,
    expiresMinutes,
  });

  const testWebhookUrl = String(process.env.EMAIL_WEBHOOK_TEST_URL || '').trim();
  if (testWebhookUrl) {
    try {
      const resp = await fetchWithTimeout(testWebhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          to: toEmail,
          subject,
          type: 'admin_recovery_otp',
          username,
          otpCode,
          expiresMinutes,
          text,
          html,
        }),
      }, 4000);
      if (!resp.ok) throw new Error(`Test webhook HTTP ${resp.status}`);
      return recordSendSuccess('test_webhook', toEmail, startedAt);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test webhook error';
      stats.failCount += 1;
      stats.lastError = msg;
      return { ok: false, channel: 'test_webhook', to: toEmail, latencyMs: Date.now() - startedAt, error: msg };
    }
  }

  const senderName = String(shop?.name || 'AIN Korea').trim();
  const attempts = [];
  if (config?.brevoApiKey) {
    attempts.push(() =>
      sendViaBrevo({
        apiKey: config.brevoApiKey,
        senderEmail: config.smtpUser || toEmail,
        senderName,
        toEmail,
        subject,
        html,
        text,
      }),
    );
  }
  if (config?.resendApiKey) {
    attempts.push(() =>
      sendViaResend({ apiKey: config.resendApiKey, toEmail, subject, html, text }),
    );
  }
  if (config?.smtpUser && config?.smtpPass) {
    attempts.push(() =>
      sendViaGmailSmtp({
        smtpUser: config.smtpUser,
        smtpPass: config.smtpPass,
        toEmail,
        senderName,
        subject,
        html,
        text,
      }),
    );
  }

  const errors = [];
  for (const sendFn of attempts) {
    try {
      const channel = await sendFn();
      return recordSendSuccess(channel, toEmail, startedAt);
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Email send error');
    }
  }

  const finalError =
    errors.length > 0
      ? errors.join(' | ')
      : 'Chưa cấu hình kênh gửi Gmail (Brevo / Resend / Gmail App Password) trong Cài đặt shop.';
  stats.failCount += 1;
  stats.lastError = finalError;
  return {
    ok: false,
    channel: config?.activeChannel || 'none',
    to: toEmail,
    latencyMs: Date.now() - startedAt,
    error: finalError,
  };
}
