import { useEffect, useState } from 'react';
import {
  Check,
  ClipboardList,
  Heart,
  Instagram,
  Plus,
  Share2,
  Sparkles,
  Store,
  X,
  ZoomIn,
} from 'lucide-react';
import type { Product } from '../types';
import { copyTextSafely, formatVnd } from '../utils/instagram';

interface ProductModalProps {
  product: Product | null;
  allProducts?: Product[];
  isWishlisted?: boolean;
  onClose: () => void;
  onSendZalo: (product: Product, quantity: number) => void;
  onAddToInquiry: (product: Product, quantity: number) => void;
  onToggleWishlist?: (product: Product) => void;
  onSelectProduct?: (product: Product) => void;
  onPrefillOrderForm?: (productSummary: string) => void;
  onToast?: (msg: string) => void;
}

export function ProductModal({
  product,
  allProducts = [],
  isWishlisted = false,
  onClose,
  onSendZalo,
  onAddToInquiry,
  onToggleWishlist,
  onSelectProduct,
  onPrefillOrderForm,
  onToast,
}: ProductModalProps) {
  const [qty, setQty] = useState(1);
  const [zoomed, setZoomed] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  useEffect(() => {
    setQty(1);
    setZoomed(false);
    setCopiedShare(false);
  }, [product?.id]);

  useEffect(() => {
    if (!product) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomed) setZoomed(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [product, zoomed, onClose]);

  if (!product) return null;

  const relatedProducts = product.isCustomPick
    ? []
    : allProducts
        .filter((p) => p.id !== product.id && p.category === product.category)
        .slice(0, 3);

  async function handleShareProduct() {
    if (!product) return;
    const shareUrl = `${window.location.origin}/?sp=${encodeURIComponent(product.id)}`;
    const ok = await copyTextSafely(shareUrl);
    if (ok) {
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 1800);
    }
    onToast?.(
      ok
        ? `Đã chép link "${product.name}" để bạn gửi cho bạn bè!`
        : `Link sản phẩm: ${shareUrl}`,
    );
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-product-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card">
        <button type="button" className="modal-close" onClick={onClose} aria-label="Đóng cửa sổ">
          <X size={18} />
        </button>

        <div className="modal-grid">
          <div className="modal-photo">
            {product.isCustomPick ? (
              <div className="custom-pick-modal-art">
                <div className="custom-pick-modal-badge">
                  <Sparkles size={14} />
                  <span>AIN PICK HÀN QUỐC</span>
                </div>
                <Store size={38} />
                <strong>{product.customStoreName || 'Store Chính Hãng Hàn Quốc'}</strong>
                <span>Pick trực tiếp theo yêu cầu · Kèm bill gốc</span>
              </div>
            ) : (
              <>
                <img
                  src={product.image}
                  alt={product.name}
                  style={{ cursor: 'zoom-in' }}
                  onClick={() => setZoomed(true)}
                />
                <button
                  type="button"
                  className="modal-zoom-btn"
                  onClick={() => setZoomed(true)}
                  aria-label="Phóng to ảnh sản phẩm"
                >
                  <ZoomIn size={14} />
                  <span>Phóng to</span>
                </button>
                <span className="illus-caption-tag">✨ Ảnh minh họa · Shop gửi ảnh thật kèm bill</span>
              </>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            <div className="modal-utility-row">
              {product.badge && (
                <span
                  style={{
                    padding: '4px 11px',
                    borderRadius: '999px',
                    background: 'var(--tint-blush)',
                    color: '#9e435d',
                    fontSize: '12px',
                    fontWeight: 600,
                  }}
                >
                  {product.badge}
                </span>
              )}
              <div style={{ display: 'inline-flex', gap: '6px', marginLeft: 'auto' }}>
                {onToggleWishlist && !product.isCustomPick && (
                  <button
                    type="button"
                    className={`modal-util-btn ${isWishlisted ? 'active' : ''}`}
                    onClick={() => onToggleWishlist(product)}
                    aria-pressed={isWishlisted}
                  >
                    <Heart size={13} fill={isWishlisted ? 'currentColor' : 'none'} />
                    <span>{isWishlisted ? 'Đã thích' : 'Yêu thích'}</span>
                  </button>
                )}
                {!product.isCustomPick && (
                  <button
                    type="button"
                    className="modal-util-btn"
                    onClick={handleShareProduct}
                  >
                    {copiedShare ? <Check size={13} /> : <Share2 size={13} />}
                    <span>{copiedShare ? 'Đã chép link' : 'Chia sẻ'}</span>
                  </button>
                )}
              </div>
            </div>

            <h3
              id="modal-product-title"
              style={{
                margin: '0 0 8px',
                fontFamily: 'var(--font-display)',
                fontSize: '24px',
                lineHeight: 1.25,
              }}
            >
              {product.name}
            </h3>

            <div className="product-price-row" style={{ marginBottom: '12px' }}>
              <span className="product-price" style={{ fontSize: '23px' }}>
                {formatVnd(product.price)}
              </span>
              <span className="product-unit">/ {product.unit}</span>
            </div>

            <p style={{ margin: '0 0 14px', color: 'var(--ink-muted)', fontSize: '14px' }}>
              {product.description}
            </p>

            <ul className="modal-details-list">
              {product.details.map((d, idx) => (
                <li key={idx}>{d}</li>
              ))}
            </ul>

            <div className="qty-row">
              <span style={{ fontSize: '13.5px', fontWeight: 600 }}>Số lượng dự kiến:</span>
              <div className="qty-stepper">
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  aria-label="Giảm số lượng"
                >
                  −
                </button>
                <span>{qty}</span>
                <button
                  type="button"
                  onClick={() => setQty((q) => Math.min(20, q + 1))}
                  aria-label="Tăng số lượng"
                >
                  +
                </button>
              </div>
              <span style={{ fontSize: '13.5px', color: 'var(--ink-muted)', fontWeight: 600 }}>
                Tạm tính: {formatVnd(product.price * qty)}
              </span>
            </div>

            <div className="zalo-disclaimer">
              Đặt hàng trực tiếp qua Instagram @rookie_club26, không cần thanh toán trên web. Shop sẽ gửi ảnh bill store Hàn Quốc và báo giá rõ ràng nha.
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px' }}>
              <button
                type="button"
                className="btn-zalo-card"
                style={{ flex: 1, minHeight: '44px' }}
                onClick={() => onSendZalo(product, qty)}
              >
                <Instagram size={16} />
                <span>Nhắn Instagram đặt món này</span>
              </button>

              <button
                type="button"
                className="btn-pick-card"
                style={{ minHeight: '44px' }}
                onClick={() => {
                  onAddToInquiry(product, qty);
                  onClose();
                }}
              >
                <Plus size={15} />
                <span>Thêm vào danh sách hỏi</span>
              </button>

              {onPrefillOrderForm && (
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ minHeight: '44px' }}
                  onClick={() => {
                    onClose();
                    onPrefillOrderForm(`${qty}x ${product.name}`);
                  }}
                >
                  <ClipboardList size={15} />
                  <span>Đặt qua Form nhanh</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {relatedProducts.length > 0 && onSelectProduct && (
          <div className="modal-related-section">
            <div className="modal-related-title">Có thể bạn cũng thích</div>
            <div className="modal-related-grid">
              {relatedProducts.map((rel) => (
                <button
                  key={rel.id}
                  type="button"
                  className="modal-related-card"
                  onClick={() => onSelectProduct(rel)}
                >
                  <img src={rel.image} alt={rel.name} />
                  <div>
                    <div className="modal-related-name">{rel.name}</div>
                    <div className="modal-related-price">{formatVnd(rel.price)}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {zoomed && !product.isCustomPick && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-label={`Ảnh phóng to ${product.name}`}
          onClick={() => setZoomed(false)}
        >
          <button
            type="button"
            className="lightbox-close"
            onClick={() => setZoomed(false)}
            aria-label="Đóng ảnh phóng to"
          >
            <X size={20} />
          </button>
          <img
            src={product.image}
            alt={product.name}
            onClick={(e) => e.stopPropagation()}
          />
          <div className="lightbox-caption">{product.name} · ✨ Ảnh minh họa</div>
        </div>
      )}
    </div>
  );
}
