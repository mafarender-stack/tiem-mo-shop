import type { InquiryItem } from '../types';

export function formatVnd(amount: number): string {
  return `${Math.round(amount || 0).toLocaleString('vi-VN')}₫`;
}

export function cleanHandle(handle?: string): string {
  const cleaned = String(handle || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._]/g, '');
  return cleaned || 'rookie_club26';
}

export function formatHandleDisplay(handle?: string): string {
  return `@${cleanHandle(handle)}`;
}

export function buildInstagramDmUrl(handle?: string): string {
  return `https://ig.me/m/${cleanHandle(handle)}`;
}

export function buildInstagramProfileUrl(handle?: string): string {
  return `https://www.instagram.com/${cleanHandle(handle)}/`;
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
): Promise<{ copied: boolean; url: string; handle: string }> {
  const url = buildInstagramDmUrl(handle);
  const copied = message.trim() ? await copyTextSafely(message) : false;
  window.open(url, '_blank', 'noopener,noreferrer');
  return { copied, url, handle: formatHandleDisplay(handle) };
}
