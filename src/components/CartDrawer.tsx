import { useState } from 'react';
import {
  FileText,
  Gift,
  Instagram,
  MessageCircle,
  Minus,
  Plus,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  X,
} from 'lucide-react';
import type { InquiryItem, Product, ShopInfo } from '../types';
import {
  buildInstagramOrderMessage,
  formatPriceRangeOrFixed,
  formatVnd,
  isFixedPrice,
  openInstagramWithMessage,
  sendAnonymousIgPing,
} from '../utils/instagram';

interface CartDrawerProps {
  open: boolean;
  shop: ShopInfo;
  items: InquiryItem[];
  isAdmin?: boolean;
  onClose: () => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearItems: () => void;
  onInspectProduct: (product: Product) => void;
  onOpenLiveChat: (prefillSummary: string) => void;
  onGoToQuickOrder: (prefillSummary: string) => void;
  onPingSent?: () => void;
  onToast: (msg: string) => void;
}

export function CartDrawer({
  open,
  shop,
  items,
  isAdmin = false,
  onClose,
  onUpdateQty,
  onRemoveItem,
  onClearItems,
  onInspectProduct,
  onOpenLiveChat,
  onGoToQuickOrder,
  onPingSent,
  onToast,
}: CartDrawerProps) {
  const [cartNote, setCartNote] = useState('');

  if (!open) return null;

  const totalQty = items.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0);
  const totalVnd = items.reduce((sum, it) => sum + it.product.price * (Number(it.quantity) || 1), 0);
  const allFixed =
    items.length > 0 &&
    items.every((it) => isFixedPrice(it.product.price, it.product.priceMin, it.product.priceMax));

  const cartSummaryLine = items.map((it) => `${it.quantity}x ${it.product.name}`).join(', ');
  const igTarget = shop.instagramHandle || shop.handle || 'ain2026_';
  const perkEnabled = shop.perkEnabled !== false;
  const perkThreshold = Math.max(50000, Number(shop.perkThreshold || 500000));
  const perkLabel = shop.perkLabel || 'Miễn phí gói quà & viết thiệp tay chuẩn Hàn';
  const perkRemaining = Math.max(0, perkThreshold - totalVnd);
  const perkPct = Math.min(100, Math.round((totalVnd / perkThreshold) * 100));
  const perkReached = items.length > 0 && perkRemaining === 0;

  async function handleSendCartToIg() {
    if (items.length === 0) return;
    if (!isAdmin) {
      sendAnonymousIgPing('cart_drawer', items).then(() => onPingSent?.());
    }
    const msg = buildInstagramOrderMessage({
      items,
      customMessage: cartNote.trim(),
      shopName: shop.name,
      handle: igTarget,
    });
    const { copied, handle } = await openInstagramWithMessage(igTarget, msg, shop.instagramUrl);
    onToast(
      copied
        ? `Đã chép đơn ${totalQty} món & mở Instagram ${handle} — bấm "Nhắn tin" rồi dán (Ctrl+V) gửi shop nha!`
        : `Đang mở Instagram ${handle} — gửi giỏ ${totalQty} món cho shop nha!`,
    );
  }

  return (
    <div
      className="cart-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Giỏ chọn món tham khảo — không thanh toán trên web"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="cart-drawer-panel">
        <div className="cart-drawer-head">
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
            <ShoppingBag size={18} style={{ color: 'var(--ain-burgundy)' }} />
            <strong>Giỏ chọn món ({totalQty} món)</strong>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            {items.length > 0 && (
              <button
                type="button"
                className="btn-pick-card"
                style={{ padding: '5px 9px', fontSize: '11.5px' }}
                onClick={onClearItems}
                title="Xoá toàn bộ danh sách đã chọn"
              >
                <Trash2 size={12} />
                <span>Xoá hết</span>
              </button>
            )}
            <button
              type="button"
              className="modal-close"
              style={{ position: 'static', width: '32px', height: '32px' }}
              onClick={onClose}
              aria-label="Đóng giỏ chọn món"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="cart-drawer-body">
          <div
            role="note"
            style={{
              marginBottom: '10px',
              padding: '8px 10px',
              borderRadius: '10px',
              background: 'var(--surface-cream)',
              border: '1px solid var(--border-soft)',
              fontSize: '11.5px',
              lineHeight: 1.45,
              color: 'var(--ink-muted)',
              display: 'flex',
              alignItems: 'flex-start',
              gap: '7px',
            }}
          >
            <ShieldCheck size={15} style={{ flexShrink: 0, color: 'var(--ain-burgundy)', marginTop: '1px' }} />
            <span>
              Website chỉ trưng bày &amp; gom món hỏi tư vấn — <strong>KHÔNG chốt đơn</strong>, <strong>KHÔNG thanh toán trực tuyến</strong> và <strong>KHÔNG lưu thông tin cá nhân</strong> trên web.
            </span>
          </div>

          {perkEnabled && (
            <div className={`cart-perk-card ${perkReached ? 'is-reached' : ''}`} role="status">
              <div className="cart-perk-head">
                <Gift size={14} style={{ flexShrink: 0 }} />
                <span>
                  {perkReached ? (
                    <>
                      🎉 <strong>Đã đạt mốc ưu đãi:</strong> {perkLabel} — nhắc shop khi nhắn Instagram nha!
                    </>
                  ) : totalVnd === 0 ? (
                    <>
                      <strong>Mốc ưu đãi từ {formatVnd(perkThreshold)}:</strong> {perkLabel}
                    </>
                  ) : (
                    <>
                      Chọn thêm <strong>{formatVnd(perkRemaining)}</strong> để nhận ưu đãi: {perkLabel}
                    </>
                  )}
                </span>
              </div>
              <div className="cart-perk-track" aria-hidden="true">
                <div className="cart-perk-fill" style={{ width: `${perkPct}%` }} />
              </div>
            </div>
          )}

          {items.length === 0 ? (
            <div className="cart-empty-box">
              <ShoppingBag size={34} style={{ color: 'var(--ink-soft)', margin: '0 auto 8px' }} />
              <strong>Giỏ chọn món của bạn đang trống</strong>
              <p>
                Bấm nút <strong>“+ Chọn món”</strong> trên các sản phẩm để gom nhiều món rồi gửi hỏi shop qua Instagram hoặc Chat Shop nhé!
              </p>
              <button type="button" className="btn-primary" onClick={onClose}>
                Khám phá đồ xinh ngay
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {items.map((entry) => {
                const p = entry.product;
                const qty = Number(entry.quantity) || 1;
                return (
                  <div key={p.id} className="cart-item-row">
                    <button
                      type="button"
                      className="cart-item-thumb-btn"
                      onClick={() => {
                        onClose();
                        onInspectProduct(p);
                      }}
                    >
                      <img src={p.image} alt={p.name} />
                    </button>
                    <div className="cart-item-info">
                      <button
                        type="button"
                        className="cart-item-title-btn"
                        onClick={() => {
                          onClose();
                          onInspectProduct(p);
                        }}
                      >
                        {p.name}
                      </button>
                      <div className="cart-item-price">
                        {formatPriceRangeOrFixed(p.price, p.priceMin, p.priceMax)} / {p.unit}
                      </div>
                      <div className="cart-item-controls">
                        <div className="qty-stepper" style={{ transform: 'scale(0.9)', transformOrigin: 'left center' }}>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(p.id, -1)}
                            aria-label={`Giảm ${p.name}`}
                          >
                            <Minus size={12} />
                          </button>
                          <span>{qty}</span>
                          <button
                            type="button"
                            onClick={() => onUpdateQty(p.id, 1)}
                            aria-label={`Tăng ${p.name}`}
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                        <strong style={{ fontSize: '12.5px', color: 'var(--ain-burgundy)' }}>
                          {formatVnd(p.price * qty)}
                        </strong>
                        <button
                          type="button"
                          className="cart-item-remove"
                          onClick={() => onRemoveItem(p.id)}
                          aria-label={`Xoá ${p.name}`}
                          title="Bỏ món này"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {items.length > 0 && (
          <div className="cart-drawer-footer">
            <div className="cart-total-row">
              <span>Ước tính tham khảo ({totalQty} món):</span>
              <strong style={{ fontSize: '17px', color: 'var(--ain-burgundy)' }}>
                {allFixed ? formatVnd(totalVnd) : `~${formatVnd(totalVnd)}`}
              </strong>
            </div>
            <div style={{ fontSize: '11.2px', color: 'var(--ink-soft)', marginTop: '-4px' }}>
              {allFixed
                ? 'Giá hàng cố định tham khảo (chưa gồm phí vận chuyển · không thanh toán trên web)'
                : '*Giá mang tính chất tham khảo — không chốt đơn & không thanh toán trên web'}
            </div>

            <input
              type="text"
              className="chat-input"
              style={{ fontSize: '12.5px', padding: '8px 10px' }}
              placeholder="Ghi chú màu sắc / mùi hương / ngày cần nhận (tùy chọn)..."
              value={cartNote}
              onChange={(e) => setCartNote(e.target.value)}
            />

            <button
              type="button"
              className="btn-zalo-card"
              style={{ width: '100%', padding: '10px 14px' }}
              onClick={handleSendCartToIg}
            >
              <Instagram size={15} />
              <span>Gửi danh sách ({totalQty} món) hỏi qua Instagram</span>
            </button>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
              <button
                type="button"
                className="btn-pick-card"
                style={{ fontSize: '12px', padding: '8px 10px' }}
                onClick={() => {
                  onClose();
                  onOpenLiveChat(
                    `Shop ơi, mình đang chọn giỏ ${totalQty} món (${cartSummaryLine}), shop kiểm tra giúp mình còn đủ đợt pick không ạ?${cartNote.trim() ? ` (${cartNote.trim()})` : ''}`,
                  );
                }}
              >
                <MessageCircle size={13} />
                <span>Chat Shop hỏi giỏ</span>
              </button>
              <button
                type="button"
                className="btn-pick-card"
                style={{ fontSize: '12px', padding: '8px 10px' }}
                onClick={() => {
                  onClose();
                  onGoToQuickOrder(cartNote.trim() || cartSummaryLine);
                }}
              >
                <FileText size={13} />
                <span>Sang Form &amp; QR</span>
              </button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
