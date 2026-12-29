import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Copy,
  ExternalLink,
  Instagram,
  Plus,
  QrCode,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { InquiryItem, Product, ShopInfo } from '../types';
import {
  buildInstagramProfileUrl,
  cleanHandle,
  copyTextSafely,
  formatHandleDisplay,
  formatPriceRangeOrFixed,
  formatVnd,
  isFixedPrice,
  openInstagramWithMessage,
  sendAnonymousIgPing,
} from '../utils/instagram';

interface QuickOrderFormProps {
  shop: ShopInfo;
  products: Product[];
  inquiryItems: InquiryItem[];
  prefillProductText: string;
  isAdmin?: boolean;
  onSelectedItemsChange?: (items: InquiryItem[]) => void;
  onPingSent?: () => void;
  onOpenLegal?: (tab: 'privacy' | 'terms' | 'disclaimer') => void;
  onToast: (msg: string) => void;
}

export function QuickOrderForm({
  shop,
  products,
  inquiryItems,
  prefillProductText,
  isAdmin = false,
  onSelectedItemsChange,
  onPingSent,
  onOpenLegal,
  onToast,
}: QuickOrderFormProps) {
  const [selectedItems, setSelectedItems] = useState<Array<{ product: Product; quantity: number }>>([]);
  const [dropdownProdId, setDropdownProdId] = useState('');
  const [localNote, setLocalNote] = useState('');
  const [showQr, setShowQr] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);

  const igUsername = cleanHandle(shop.instagramHandle || shop.handle);
  const igDisplay = formatHandleDisplay(igUsername);
  const igProfileHref =
    shop.instagramUrl && /^https:\/\//i.test(shop.instagramUrl)
      ? shop.instagramUrl
      : buildInstagramProfileUrl(igUsername);
  const baseQr = shop.instagramQrImage || '/api/instagram-qr.svg';

  useEffect(() => {
    if (products.length > 0 && !dropdownProdId) {
      setDropdownProdId(products[0].id);
    }
  }, [products, dropdownProdId]);

  useEffect(() => {
    if (!prefillProductText.trim() || products.length === 0) return;
    const matched: Array<{ product: Product; quantity: number }> = [];
    const leftover: string[] = [];
    for (const part of prefillProductText.split(/[+,]/).map((s) => s.trim()).filter(Boolean)) {
      const m = part.match(/^(\d+)\s*x\s+(.+)$/i);
      const qty = m ? Math.max(1, Math.min(20, Number(m[1]) || 1)) : 1;
      const cleanName = (m ? m[2] : part).trim().toLowerCase();
      const found = products.find((p) => p.name.trim().toLowerCase() === cleanName);
      if (found) {
        const existing = matched.find((x) => x.product.id === found.id);
        if (existing) existing.quantity += qty;
        else matched.push({ product: found, quantity: qty });
      } else {
        leftover.push(part);
      }
    }
    if (matched.length > 0) {
      setSelectedItems(matched);
    }
    if (leftover.length > 0) {
      setLocalNote(leftover.join(', '));
    }
  }, [prefillProductText, products]);

  useEffect(() => {
    onSelectedItemsChange?.(selectedItems);
  }, [selectedItems, onSelectedItemsChange]);

  function handleAddDropdownProduct(pid = dropdownProdId) {
    const found = products.find((p) => p.id === pid);
    if (!found) return;
    setSelectedItems((prev) => {
      const idx = prev.findIndex((i) => i.product.id === found.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: Math.min(20, next[idx].quantity + 1) };
        return next;
      }
      return [...prev, { product: found, quantity: 1 }];
    });
  }

  function updateItemQty(productId: string, delta: number) {
    setSelectedItems((prev) =>
      prev
        .map((it) =>
          it.product.id === productId
            ? { ...it, quantity: Math.max(0, Math.min(20, it.quantity + delta)) }
            : it,
        )
        .filter((it) => it.quantity > 0),
    );
  }

  function handleFillFromSelected() {
    if (inquiryItems.length === 0) return;
    const validMap = new Map(products.map((p) => [p.id, p]));
    const matched = inquiryItems
      .map((item) => {
        const real = validMap.get(item.product.id);
        return real ? { product: real, quantity: item.quantity } : null;
      })
      .filter((x): x is { product: Product; quantity: number } => Boolean(x));

    if (matched.length > 0) {
      setSelectedItems(matched);
      onToast('Đã ghép sẵn các món bạn đang chọn từ danh sách hàng!');
    } else {
      setLocalNote(inquiryItems.map((it) => `${it.quantity}x ${it.product.name}`).join(', '));
      onToast('Đã đưa yêu cầu pick riêng vào nội dung tin nhắn gửi IG!');
    }
  }

  const totalEstimate = selectedItems.reduce(
    (sum, it) => sum + it.product.price * it.quantity,
    0,
  );
  const allSelectedFixed =
    selectedItems.length > 0 &&
    selectedItems.every((it) =>
      isFixedPrice(it.product.price, it.product.priceMin, it.product.priceMax),
    );

  const composedMessage = useMemo(() => {
    const lines = [`Chào ${shop.name} (${igDisplay}), mình muốn hỏi đặt / pick:`];
    if (selectedItems.length > 0) {
      for (const it of selectedItems) {
        const lineTotal = formatVnd(it.product.price * it.quantity);
        const itemFixed = isFixedPrice(it.product.price, it.product.priceMin, it.product.priceMax);
        lines.push(`- ${it.quantity}x ${it.product.name} (${itemFixed ? lineTotal : `~${lineTotal}`})`);
      }
      lines.push(
        allSelectedFixed
          ? `Tổng tiền hàng: ${formatVnd(totalEstimate)} (chưa gồm phí vận chuyển)`
          : `Tổng tham khảo: ~${formatVnd(totalEstimate)} (*Giá mang tính chất tham khảo)`,
      );
    }
    if (localNote.trim()) {
      lines.push(`Ghi chú / yêu cầu thêm: ${localNote.trim()}`);
    } else if (selectedItems.length === 0) {
      lines.push('- (Mình muốn nhờ shop tư vấn & báo giá chi tiết)');
    }
    lines.push('Nhờ shop kiểm tra hàng, gửi ảnh bill & báo giá giúp mình nha!');
    return lines.join('\n');
  }, [shop.name, igDisplay, selectedItems, totalEstimate, allSelectedFixed, localNote]);

  const qrMessage = composedMessage.trim().slice(0, 900);
  const igQrSrc = baseQr.startsWith('/api/instagram-qr.svg')
    ? `/api/instagram-qr.svg?m=${encodeURIComponent(qrMessage)}`
    : baseQr;
  const qrBridgeHref = `/qr-order?m=${encodeURIComponent(qrMessage)}`;

  async function handleOpenIgOrder() {
    if (!isAdmin) {
      sendAnonymousIgPing('quick_order', selectedItems).then(() => onPingSent?.());
    }
    const { copied } = await openInstagramWithMessage(igUsername, composedMessage, igProfileHref);
    onToast(
      copied
        ? `Đã chép sẵn đơn hàng & mở Instagram ${igDisplay} — bấm nút 'Nhắn tin' rồi dán (Ctrl+V) gửi cho shop nha!`
        : `Đang mở Instagram ${igDisplay} — bấm nút 'Nhắn tin' để chốt đơn trực tiếp với ${shop.name}!`,
    );
  }

  async function handleCopyOnly() {
    const ok = await copyTextSafely(composedMessage);
    onToast(
      ok
        ? `Đã sao chép tin nhắn đặt hàng — mở IG ${igDisplay} và dán gửi shop nha!`
        : 'Không sao chép tự động được, bạn chép giúp mình ở khung xem trước nhé.',
    );
  }

  return (
    <section id="dat-hang-nhanh" className="section">
      <div className="container">
        <div className="quick-order-card" data-liquid="" data-reveal="">
          <div className="quick-order-intro">
            <div className="quick-order-kicker">
              <ClipboardList size={15} />
              <span>Đặt hàng trực tiếp qua Instagram · Nhanh 1 chạm</span>
            </div>
            <h2 className="section-title" style={{ marginBottom: '10px' }}>
              Soạn nhanh đơn hàng gửi thẳng {igDisplay}
            </h2>
            <p className="section-desc" style={{ maxWidth: '520px', marginBottom: '16px' }}>
              Chọn món ngay trong danh sách bên cạnh — hệ thống tự ghép sẵn tin nhắn đặt hàng trên
              máy bạn để bấm một chạm là gửi thẳng tới Instagram <strong>{igDisplay}</strong> của{' '}
              {shop.name}.
            </p>
            <ul className="quick-order-notes">
              <li>Không cần thanh toán trước trên website.</li>
              <li>Tin nhắn tạo ngay trên trình duyệt — web không lưu thông tin cá nhân của bạn.</li>
              <li>
                Hàng pick Hàn về sau <strong>7–14 ngày kể từ Thứ 2 tiếp theo</strong>, đủ bill chính hãng.
              </li>
            </ul>
          </div>

          <div className="quick-order-form-wrap">
            <div className="chat-sent-banner" style={{ marginBottom: '12px' }}>
              <ShieldCheck size={15} />
              <span>Website trưng bày thuần túy · Không thu thập hay lưu thông tin cá nhân của bạn trên máy chủ.</span>
            </div>

            <div className="quick-order-form">
              <div className="quick-field">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span>Chọn món trong danh sách hàng</span>
                  {inquiryItems.length > 0 && (
                    <button
                      type="button"
                      className="btn-pick-card"
                      style={{ padding: '4px 10px', fontSize: '12px' }}
                      onClick={handleFillFromSelected}
                    >
                      <Sparkles size={12} />
                      <span>Lấy {inquiryItems.length} món vừa chọn hỏi</span>
                    </button>
                  )}
                </div>

                <div className="order-catalog-picker">
                  <select
                    className="chat-input"
                    value={dropdownProdId}
                    onChange={(e) => setDropdownProdId(e.target.value)}
                    aria-label="Chọn sản phẩm từ danh sách hàng"
                  >
                    {products.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({formatPriceRangeOrFixed(p.price, p.priceMin, p.priceMax)})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="btn-pick-card"
                    style={{ flexShrink: 0, whiteSpace: 'nowrap' }}
                    onClick={() => handleAddDropdownProduct()}
                  >
                    <Plus size={14} />
                    <span>Thêm món</span>
                  </button>
                </div>

                {selectedItems.length > 0 && (
                  <div className="order-selected-list">
                    {selectedItems.map(({ product, quantity }) => (
                      <div key={product.id} className="order-selected-item">
                        <img src={product.image} alt={product.name} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 600, fontSize: '13px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {product.name}
                          </div>
                          <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                            {isFixedPrice(product.price, product.priceMin, product.priceMax)
                              ? formatVnd(product.price * quantity)
                              : `~${formatVnd(product.price * quantity)}`}
                          </div>
                        </div>
                        <div className="chat-qty-mini">
                          <button type="button" onClick={() => updateItemQty(product.id, -1)} aria-label="Giảm">
                            -
                          </button>
                          <span>{quantity}</span>
                          <button type="button" onClick={() => updateItemQty(product.id, 1)} aria-label="Tăng">
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => updateItemQty(product.id, -99)}
                          style={{ border: 'none', background: 'none', color: 'var(--color-danger-ink)', cursor: 'pointer', padding: '4px' }}
                          aria-label={`Bỏ ${product.name}`}
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    ))}
                    <div style={{ fontSize: '12px', color: 'var(--ink-muted)', textAlign: 'right' }}>
                      {allSelectedFixed ? 'Tổng tiền hàng:' : 'Ước tính tham khảo:'}{' '}
                      <strong style={{ color: 'var(--ain-burgundy)' }}>
                        {allSelectedFixed ? formatVnd(totalEstimate) : `~${formatVnd(totalEstimate)}`}
                      </strong>
                    </div>
                  </div>
                )}
              </div>

              <label className="quick-field">
                <span>Ghi chú thêm cho shop (màu sắc, size, lời chúc, món cần pick riêng...)</span>
                <textarea
                  className="chat-textarea"
                  style={{ minHeight: '64px' }}
                  placeholder="Ví dụ: Chọn màu hồng đào, gói quà giúp mình..."
                  value={localNote}
                  onChange={(e) => setLocalNote(e.target.value)}
                />
              </label>

              <div className="quick-field">
                <span>Tin nhắn đặt hàng đã soạn sẵn (chỉ nằm trên máy bạn):</span>
                <pre
                  style={{
                    margin: 0,
                    padding: '10px 12px',
                    borderRadius: '11px',
                    background: 'var(--bg-milk)',
                    border: '1px solid var(--border-soft)',
                    fontSize: '12.5px',
                    lineHeight: 1.5,
                    whiteSpace: 'pre-wrap',
                    fontFamily: 'inherit',
                    color: 'var(--ink-cocoa)',
                  }}
                >
                  {composedMessage}
                </pre>
              </div>

              <label className="consent-check-row">
                <input
                  type="checkbox"
                  checked={consentChecked}
                  onChange={(e) => setConsentChecked(e.target.checked)}
                />
                <span>
                  Tôi đã đọc và đồng ý với{' '}
                  <button
                    type="button"
                    className="consent-inline-link"
                    onClick={() => onOpenLegal?.('privacy')}
                  >
                    Chính sách Bảo mật
                  </button>{' '}
                  &amp;{' '}
                  <button
                    type="button"
                    className="consent-inline-link"
                    onClick={() => onOpenLegal?.('terms')}
                  >
                    Điều khoản Sử dụng
                  </button>{' '}
                  (web chỉ soạn tin nhắn trên máy bạn, không lưu thông tin cá nhân).
                </span>
              </label>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ flex: 1, minWidth: '210px', justifyContent: 'center', minHeight: '44px' }}
                  disabled={!consentChecked}
                  onClick={handleOpenIgOrder}
                >
                  <Instagram size={16} />
                  <span>Sao chép &amp; Mở DM {igDisplay}</span>
                </button>
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ minHeight: '44px' }}
                  disabled={!consentChecked}
                  onClick={handleCopyOnly}
                  title="Sao chép nội dung tin nhắn"
                >
                  <Copy size={15} />
                  <span>Sao chép</span>
                </button>
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ minHeight: '44px' }}
                  disabled={!consentChecked}
                  onClick={() => setShowQr((v) => !v)}
                  aria-expanded={showQr}
                >
                  <QrCode size={15} />
                  <span>Mã QR IG</span>
                </button>
              </div>

              {showQr && (
                <div className="qr-card" style={{ marginTop: '4px' }}>
                  <img
                    src={igQrSrc}
                    alt={`Mã QR đặt hàng & mở Instagram ${igDisplay}`}
                    className="ig-qr-photo"
                  />
                  <span>
                    Quét mã QR bằng camera điện thoại để{' '}
                    <strong>tự động sao chép tin nhắn đơn hàng trên</strong> và{' '}
                    <strong>chuyển thẳng tới Instagram {igDisplay}</strong> — chỉ cần Dán (Paste) gửi shop!
                  </span>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', justifyContent: 'center' }}>
                    <a
                      href={qrBridgeHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ain-burgundy)' }}
                    >
                      Thử trang quét QR (tự chép &amp; mở IG) ↗
                    </a>
                    <a
                      href={igProfileHref}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ink-muted)' }}
                    >
                      Mở thẳng Instagram {igDisplay} →
                    </a>
                  </div>
                </div>
              )}

              {shop.externalOrderUrl && (
                <a
                  href={shop.externalOrderUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-pick-card"
                  style={{ justifyContent: 'center', textDecoration: 'none', minHeight: '40px' }}
                >
                  <ExternalLink size={14} />
                  <span>Mở biểu mẫu ngoài của shop</span>
                </a>
              )}

              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', color: 'var(--ink-muted)' }}>
                <CheckCircle2 size={13} color="var(--color-success-ink)" />
                <span>Không tạo tài khoản, không lưu thông tin khách trên server của AIN.</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
