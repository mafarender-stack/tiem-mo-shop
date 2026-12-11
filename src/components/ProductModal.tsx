import { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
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
import {
  copyTextSafely,
  formatPriceRangeOrFixed,
  formatVnd,
  getPriceNoteLabel,
  isFixedPrice,
} from '../utils/instagram';

interface ProductModalProps {
  product: Product | null;
  shopName?: string;
  shopHandle?: string;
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
  shopName = 'AIN',
  shopHandle = '@ain2026_',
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
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [zoomed, setZoomed] = useState(false);
  const [copiedShare, setCopiedShare] = useState(false);

  const gallery =
    product && product.images && product.images.length > 0
      ? product.images
      : product
        ? [product.image]
        : [];
  const safeIdx = gallery.length > 0 ? Math.min(activeImageIdx, gallery.length - 1) : 0;
  const currentImage = gallery[safeIdx] || product?.image || '/images/prod-gift-box.jpg';

  useEffect(() => {
    setQty(1);
    setActiveImageIdx(0);
    setZoomed(false);
    setCopiedShare(false);
  }, [product?.id]);

  useEffect(() => {
    if (!product) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (zoomed) setZoomed(false);
        else onClose();
      } else if (gallery.length > 1 && e.key === 'ArrowLeft') {
        setActiveImageIdx((i) => (i - 1 + gallery.length) % gallery.length);
      } else if (gallery.length > 1 && e.key === 'ArrowRight') {
        setActiveImageIdx((i) => (i + 1) % gallery.length);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [product, zoomed, onClose, gallery.length]);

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
          <div className="modal-photo-column">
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
                    src={currentImage}
                    alt={`${product.name} - góc ${safeIdx + 1}`}
                    style={{ cursor: 'zoom-in' }}
                    onClick={() => setZoomed(true)}
                  />
                  {gallery.length > 1 && (
                    <>
                      <button
                        type="button"
                        className="modal-gallery-nav prev"
                        onClick={() =>
                          setActiveImageIdx((i) => (i - 1 + gallery.length) % gallery.length)
                        }
                        aria-label="Ảnh trước"
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <button
                        type="button"
                        className="modal-gallery-nav next"
                        onClick={() => setActiveImageIdx((i) => (i + 1) % gallery.length)}
                        aria-label="Ảnh tiếp theo"
                      >
                        <ChevronRight size={16} />
                      </button>
                      <span className="modal-gallery-count">
                        {safeIdx + 1}/{gallery.length}
                      </span>
                    </>
                  )}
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

            {!product.isCustomPick && gallery.length > 1 && (
              <div className="modal-gallery-thumbs" role="list" aria-label="Các góc ảnh sản phẩm">
                {gallery.map((imgUrl, idx) => (
                  <button
                    key={`${imgUrl}-${idx}`}
                    type="button"
                    className={`modal-gallery-thumb ${idx === safeIdx ? 'active' : ''}`}
                    onClick={() => setActiveImageIdx(idx)}
                    aria-label={`Xem góc ảnh ${idx + 1}`}
                  >
                    <img src={imgUrl} alt={`${product.name} góc ${idx + 1}`} />
                  </button>
                ))}
              </div>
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

            <div className="product-price-block" style={{ marginBottom: '12px' }}>
              <div className="product-price-row">
                <span className="product-price" style={{ fontSize: '23px' }}>
                  {formatPriceRangeOrFixed(product.price, product.priceMin, product.priceMax)}
                </span>
                <span className="product-unit">/ {product.unit}</span>
              </div>
              <span
                className={`product-price-note ${
                  isFixedPrice(product.price, product.priceMin, product.priceMax) ? 'is-fixed' : ''
                }`}
              >
                {getPriceNoteLabel(product.price, product.priceMin, product.priceMax)}
              </span>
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
              <strong>Lưu ý trung gian:</strong> {shopName} chỉ cung cấp <strong>dịch vụ mua hộ &amp; vận chuyển trung gian</strong> từ Hàn Quốc (không phải cửa hàng phân phối chính thức của thương hiệu). Đơn chốt trực tiếp qua Instagram {shopHandle}, không thanh toán trên web, có ảnh bill mua lẻ tại store Hàn.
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
                  <span>Soạn đơn gửi IG</span>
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
          {gallery.length > 1 && (
            <button
              type="button"
              className="modal-gallery-nav lightbox-prev"
              onClick={(e) => {
                e.stopPropagation();
                setActiveImageIdx((i) => (i - 1 + gallery.length) % gallery.length);
              }}
              aria-label="Ảnh trước"
            >
              <ChevronLeft size={22} />
            </button>
          )}
          <img
            src={currentImage}
            alt={product.name}
            onClick={(e) => e.stopPropagation()}
          />
          {gallery.length > 1 && (
            <button
              type="button"
              className="modal-gallery-nav lightbox-next"
              onClick={(e) => {
                e.stopPropagation();
                setActiveImageIdx((i) => (i + 1) % gallery.length);
              }}
              aria-label="Ảnh tiếp theo"
            >
              <ChevronRight size={22} />
            </button>
          )}
          <div className="lightbox-caption">
            {product.name}
            {gallery.length > 1 ? ` · Ảnh ${safeIdx + 1}/${gallery.length}` : ''} · ✨ Ảnh minh họa
          </div>
        </div>
      )}
    </div>
  );
}
