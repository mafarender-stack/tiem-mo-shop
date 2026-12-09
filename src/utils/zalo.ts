import type { InquiryItem } from '../types';

export function formatVnd(amount: number): string {
  return `${Math.round(amount || 0).toLocaleString('vi-VN')}₫`;
}

export function cleanPhone(phone: string): string {
  return String(phone || '').replace(/\D/g, '');
}

export function buildZaloOrderMessage(params: {
  items: InquiryItem[];
  customMessage?: string;
  customerName?: string;
  shopName?: string;
}): string {
  const { items, customMessage, customerName, shopName = 'Tiệm Mơ' } = params;
  const lines: string[] = [];

  const hello = customerName?.trim()
    ? `Chào ${shopName}, mình là ${customerName.trim()}.`
    : `Chào ${shopName}, mình muốn hỏi đặt đồ xinh nhé:`;
  lines.push(hello);

  if (items.length > 0) {
    lines.push('');
    let total = 0;
    for (const entry of items) {
      const sub = entry.product.price * entry.quantity;
      total += sub;
      lines.push(
        `- ${entry.product.name} x${entry.quantity} (${formatVnd(entry.product.price)} / ${entry.product.unit}) = ${formatVnd(sub)}`,
      );
    }
    lines.push(`Tổng tạm tính: ${formatVnd(total)}`);
  }

  if (customMessage && customMessage.trim()) {
    lines.push('');
    lines.push(`Lời nhắn thêm: ${customMessage.trim()}`);
  } else {
    lines.push('');
    lines.push('Nhờ shop kiểm tra giúp mình còn hàng và tư vấn ship qua Zalo nha!');
  }

  return lines.join('\n');
}

export function buildZaloUrl(phone: string, message?: string): string {
  const digits = cleanPhone(phone) || '0900000000';
  if (message && message.trim()) {
    return `https://zalo.me/${digits}?text=${encodeURIComponent(message.trim())}`;
  }
  return `https://zalo.me/${digits}`;
}

export async function openZaloWithMessage(
  phone: string,
  message: string,
): Promise<{ copied: boolean; url: string }> {
  const url = buildZaloUrl(phone, message);
  let copied = false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(message);
      copied = true;
    }
  } catch {
    copied = false;
  }
  window.open(url, '_blank', 'noopener,noreferrer');
  return { copied, url };
}
