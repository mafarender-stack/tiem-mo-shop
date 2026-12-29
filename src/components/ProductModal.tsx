import { useEffect, useRef, useState } from 'react';
import {
  CalendarClock,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Heart,
  Instagram,
  Plus,
  Ruler,
  Share2,
  Sparkles,
  Store,
  X,
  ZoomIn,
} from 'lucide-react';
import type { Product, ProductVariant } from '../types';
import {
  copyTextSafely,
  formatPriceRangeOrFixed,
  formatVnd,
  getPriceNoteLabel,
  isFixedPrice,
} from '../utils/instagram';
import {
  getProductStockDisplay,
  productHasSizePricing,
  variantHasExplicitSize,
} from '../utils/productSpecs';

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
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [dragY, setDragY] = useState(0);
  const [dragging, setDragging] = useState(false);
  const dragStartYRef = useRef<number | null>(null);

  const variants: ProductVariant[] = Array.isArray(product?.variants) ? product!.variants : [];
  const hasSizeVariants = product ? productHasSizePricing(product) : false;
  const activeVariant =
    variants.find((v) => v.id === selectedVariantId) || variants[0] || null;
  const activeVariantDisplayName = activeVariant
    ? activeVariant.size
      ? `${product!.name} (${activeVariant.label} · ${activeVariant.size})`
      : `${product!.name} (${activeVariant.label})`
    : product?.name || '';
  const effectiveProduct: Product | null = product
    ? activeVariant
      ? {
          ...product,
          name: activeVariantDisplayName,
          price: activeVariant.price && activeVariant.price > 0 ? activeVariant.price : product.price,
          priceMin: activeVariant.price && activeVariant.price > 0 ? activeVariant.price : product.priceMin,
          priceMax: activeVariant.price && activeVariant.price > 0 ? activeVariant.price : product.priceMax,
        }
      : product
    : null;
  const displayDimensions = (activeVariant?.size || product?.dimensions || '').trim();
  const displayShelfLife = (product?.shelfLife || '').trim();
  const stockInfo = product ? getProductStockDisplay(product) : null;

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
    setSelectedVariantId(
      Array.isArray(product?.variants) && product!.variants.length > 0
        ? product!.variants[0].id
        : '',
    );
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
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({ title: product.name, text: product.shortDesc || product.name, url: shareUrl });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    const ok = await copyTextSafely(shareUrl);
    if (ok) {
      setCopiedShare(true);
      setTimeout(() => setCopiedShare(false), 1800);
    }
    onToast?.(
      ok
        ? 'Đã sao chép link sản phẩm — gửi bạn bè sẽ hiện sẵn ảnh & giá!'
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
      <div
        className={`modal-card ${dragging ? 'is-sheet-dragging' : ''}`}
        style={dragY > 0 ? { transform: `translate3d(0, ${dragY}px, 0)` } : undefined}
      >
        <div
          className="modal-drag-handle"
          aria-hidden="true"
          onTouchStart={(e) => {
            if (e.touches.length !== 1) return;
            dragStartYRef.current = e.touches[0].clientY;
            setDragging(true);
          }}
          onTouchMove={(e) => {
            if (dragStartYRef.current === null || e.touches.length !== 1) return;
            const dy = Math.max(0, e.touches[0].clientY - dragStartYRef.current);
            setDragY(dy);
          }}
          onTouchEnd={() => {
            const shouldClose = dragY > 90;
            dragStartYRef.current = null;
            setDragging(false);
            setDragY(0);
            if (shouldClose) onClose();
          }}
          onTouchCancel={() => {
            dragStartYRef.current = null;
            setDragging(false);
            setDragY(0);
          }}
        >
          <span />
        </div>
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
                  {(product.isRealPhoto ?? 0) === 1 ? (
                    <span className="illus-caption-tag is-real-photo">
                      <Camera size={11} /> Ảnh thực tế từ AIN · Kèm bill gốc
                    </span>
                  ) : (product.isRealPhoto ?? 0) === 0 ? (
                    <span className="illus-caption-tag">✨ Ảnh minh họa · Shop gửi ảnh thật kèm bill</span>
                  ) : null}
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
                    color: 'var(--color-danger-ink)',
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
                    <span>{copiedShare ? 'Đã chép link' : 'Chia sẻ link món'}</span>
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

            {stockInfo && (
              <div style={{ marginBottom: '8px' }}>
                <span className={`stock-status-pill ${stockInfo.cls}`}>
                  {stockInfo.label}
                </span>
              </div>
            )}

            {variants.length > 0 && hasSizeVariants ? (
              <div className="ain-size-tier-wrap">
                <div className="ain-size-tier-head">
                  <span>Chọn size / quy cách ({variants.length})</span>
                  <span className="ain-size-tier-sub">Giá theo từng size</span>
                </div>
                <div className="ain-size-tier-list" role="radiogroup" aria-label="Chọn size và mức giá">
                  {variants.map((v) => {
                    const isSelected = activeVariant?.id === v.id;
                    const showSizePrice = Boolean(variantHasExplicitSize(v) && v.price && v.price > 0);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        className={`ain-size-tier-row ${isSelected ? 'active' : ''}`}
                        onClick={() => setSelectedVariantId(v.id)}
                      >
                        <span className="ain-size-tier-left">
                          <span className="ain-size-radio" aria-hidden="true" />
                          <span className="ain-size-label">{v.label}</span>
                          {v.size && <span className="ain-size-pill">{v.size}</span>}
                        </span>
                        {showSizePrice && (
                          <span className="ain-size-price">{formatVnd(v.price!)}</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : variants.length > 0 ? (
              <div style={{ marginBottom: '12px' }}>
                <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ink-muted)', marginBottom: '6px' }}>
                  Chọn phân loại (màu / mùi / vị):
                </div>
                <div className="studio-chips">
                  {variants.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      className={`studio-chip ${activeVariant?.id === v.id ? 'active' : ''}`}
                      onClick={() => setSelectedVariantId(v.id)}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="product-price-block" style={{ marginBottom: '12px' }}>
              <div className="product-price-row">
                <span className="product-price" style={{ fontSize: '23px' }}>
                  {effectiveProduct
                    ? formatPriceRangeOrFixed(
                        effectiveProduct.price,
                        effectiveProduct.priceMin,
                        effectiveProduct.priceMax,
                      )
                    : formatPriceRangeOrFixed(product.price, product.priceMin, product.priceMax)}
                </span>
                <span className="product-unit">/ {product.unit}</span>
              </div>
              <span
                className={`product-price-note ${
                  isFixedPrice(
                    effectiveProduct?.price ?? product.price,
                    effectiveProduct?.priceMin ?? product.priceMin,
                    effectiveProduct?.priceMax ?? product.priceMax,
                  )
                    ? 'is-fixed'
                    : ''
                }`}
              >
                {getPriceNoteLabel(
                  effectiveProduct?.price ?? product.price,
                  effectiveProduct?.priceMin ?? product.priceMin,
                  effectiveProduct?.priceMax ?? product.priceMax,
                )}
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

            {(displayShelfLife || displayDimensions) && (
              <div className="ain-spec-passport" aria-label="Thông số quy cách sản phẩm">
                {displayShelfLife && (
                  <div className="ain-spec-card">
                    <span className="ain-spec-icon" aria-hidden="true">
                      <CalendarClock size={15} />
                    </span>
                    <div>
                      <div className="ain-spec-card-label">Hạn sử dụng</div>
                      <div className="ain-spec-card-val">{displayShelfLife}</div>
                    </div>
                  </div>
                )}
                {displayDimensions && (
                  <div className="ain-spec-card">
                    <span className="ain-spec-icon" aria-hidden="true">
                      <Ruler size={15} />
                    </span>
                    <div>
                      <div className="ain-spec-card-label">Size / Kích thước</div>
                      <div className="ain-spec-card-val">{displayDimensions}</div>
                    </div>
                  </div>
                )}
              </div>
            )}

            <div className="qty-row">
              <span className="qty-row-label">
                Số lượng:{' '}
                {product.stockQty != null && product.stockQty > 0 && (
                  <small style={{ color: 'var(--ink-soft)', fontWeight: 500 }}>
                    (tối đa {product.stockQty})
                  </small>
                )}
              </span>
              <div className="qty-stepper">
                <button
                  type="button"
                  disabled={Boolean(stockInfo?.isOutOfStock)}
                  onClick={() => setQty((q) => Math.max(1, q - 1))}
                  aria-label="Giảm số lượng"
                >
                  −
                </button>
                <span>{stockInfo?.isOutOfStock ? 0 : qty}</span>
                <button
                  type="button"
                  disabled={Boolean(stockInfo?.isOutOfStock || qty >= (stockInfo?.maxOrderQty ?? 20))}
                  onClick={() => setQty((q) => Math.min(stockInfo?.maxOrderQty ?? 20, q + 1))}
                  aria-label="Tăng số lượng"
                >
                  +
                </button>
              </div>
              <span className="qty-row-total">
                Tạm tính:{' '}
                <strong>
                  {stockInfo?.isOutOfStock
                    ? 'Hết hàng'
                    : formatVnd((effectiveProduct?.price ?? product.price) * qty)}
                </strong>
              </span>
            </div>

            <div className="zalo-disclaimer">
              <strong>Lưu ý trung gian:</strong> {shopName} chỉ cung cấp <strong>dịch vụ mua hộ &amp; vận chuyển trung gian</strong> từ Hàn Quốc (không phải cửa hàng phân phối chính thức của thương hiệu). Đơn chốt trực tiếp qua Instagram {shopHandle}, không thanh toán trên web, có ảnh bill mua lẻ tại store Hàn.
            </div>

            <div className="modal-actions-grid">
              <button
                type="button"
                className="btn-zalo-card modal-action-primary"
                onClick={() => onSendZalo(effectiveProduct || product, qty)}
              >
                <Instagram size={16} />
                <span>
                  {stockInfo?.isOutOfStock
                    ? 'Nhắn Instagram hỏi đợt về mới'
                    : 'Nhắn Instagram đặt món này'}
                </span>
              </button>

              <button
                type="button"
                className="btn-pick-card modal-action-secondary"
                disabled={Boolean(stockInfo?.isOutOfStock)}
                onClick={() => {
                  onAddToInquiry(effectiveProduct || product, qty);
                  onClose();
                }}
              >
                {stockInfo?.isOutOfStock ? (
                  <span>Tạm hết hàng</span>
                ) : (
                  <>
                    <Plus size={15} />
                    <span>
                      Thêm vào giỏ · {formatVnd((effectiveProduct?.price ?? product.price) * qty)}
                    </span>
                  </>
                )}
              </button>

              {onPrefillOrderForm && (
                <button
                  type="button"
                  className="btn-pick-card modal-action-secondary"
                  onClick={() => {
                    onClose();
                    onPrefillOrderForm(`${qty}x ${(effectiveProduct || product).name}`);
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
            {gallery.length > 1 ? ` · Ảnh ${safeIdx + 1}/${gallery.length}` : ''}
            {product.isRealPhoto === 1 ? ' · 📸 Ảnh thực tế từ AIN' : product.isRealPhoto === 0 ? ' · ✨ Ảnh minh họa' : ''}
          </div>
        </div>
      )}
    </div>
  );
}
