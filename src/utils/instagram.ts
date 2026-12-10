import type { InquiryItem } from '../types';

export const DEFAULT_INSTAGRAM_HANDLE = 'ain2026_';
export const DEFAULT_INSTAGRAM_PROFILE_URL =
  'https://www.instagram.com/ain2026_?avpt=MWVmbTF2bjAzdGV4eA%3D%3D';

export function formatVnd(amount: number): string {
  return `${Math.round(amount || 0).toLocaleString('vi-VN')}₫`;
}

export function cleanHandle(handle?: string): string {
  const cleaned = String(handle || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._]/g, '');
  return cleaned || DEFAULT_INSTAGRAM_HANDLE;
}

export function formatHandleDisplay(handle?: string): string {
  return `@${cleanHandle(handle)}`;
}

export function buildInstagramDmUrl(handle?: string): string {
  return buildInstagramProfileUrl(handle);
}

export function buildInstagramProfileUrl(handle?: string): string {
  const cleaned = cleanHandle(handle);
  if (cleaned === DEFAULT_INSTAGRAM_HANDLE) {
    return DEFAULT_INSTAGRAM_PROFILE_URL;
  }
  return `https://www.instagram.com/${cleaned}/`;
}

export function buildInstagramOrderMessage(params: {
  items: InquiryItem[];
  customMessage?: string;
  customerName?: string;
  shopName?: string;
  handle?: string;
}): string {
  const { items, customMessage, customerName, shopName = 'AIN', handle } = params;
  const igHandle = formatHandleDisplay(handle);
  const lines: string[] = [];

  const hello = customerName?.trim()
    ? `Chào ${shopName} (${igHandle}), mình là ${customerName.trim()}.`
    : `Chào ${shopName} (${igHandle}), mình muốn hỏi pick đồ Hàn nhé:`;
  lines.push(hello);

  if (items.length > 0) {
    lines.push('');
    let total = 0;
    for (const entry of items) {
      const sub = entry.product.price * entry.quantity;
      total += sub;
      lines.push(
        `- ${entry.product.name} x${entry.quantity} (~${formatVnd(entry.product.price)} / ${entry.product.unit}) = ${formatVnd(sub)}`,
      );
    }
    lines.push(`Tổng tham khảo tạm tính: ~${formatVnd(total)} (*Giá mang tính chất tham khảo)`);
  }

  if (customMessage && customMessage.trim()) {
    lines.push('');
    lines.push(`Lời nhắn thêm: ${customMessage.trim()}`);
  } else {
    lines.push('');
    lines.push('Nhờ shop tìm món, gửi ảnh xác nhận và báo giá chi tiết qua Instagram giúp mình nha!');
  }

  return lines.join('\n');
}

export async function copyTextSafely(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

export async function openInstagramWithMessage(
  handle: string | undefined,
  message: string,
  customProfileUrl?: string,
): Promise<{ copied: boolean; url: string; handle: string }> {
  const url =
    customProfileUrl && /^https:\/\//i.test(customProfileUrl.trim())
      ? customProfileUrl.trim()
      : buildInstagramDmUrl(handle);
  const copied = message.trim() ? await copyTextSafely(message) : false;
  window.open(url, '_blank', 'noopener,noreferrer');
  return { copied, url, handle: formatHandleDisplay(handle) };
}

export async function sendAnonymousIgPing(
  source: 'quick_order' | 'chat_ig' | 'product_card',
  items: Array<{ product: { id: string; name: string }; quantity: number }>,
): Promise<void> {
  try {
    const productIds = items.slice(0, 5).map((i) => i.product.id).filter(Boolean);
    const productNames = items
      .slice(0, 5)
      .map((i) => `${i.quantity}x ${i.product.name}`)
      .filter(Boolean);
    const itemCount = items.reduce((sum, i) => sum + (Number(i.quantity) || 1), 0);

    await fetch('/api/ping-alert', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        source,
        productIds,
        productNames,
        itemCount,
      }),
      keepalive: true,
    });
  } catch {
    // Best-effort anonymous RAM signal; never block UX or collect PII
  }
}
