import { useEffect, useState } from 'react';
import { Instagram, Plus, Sparkles, Store, X } from 'lucide-react';
import type { Product } from '../types';
import { formatVnd } from '../utils/instagram';

interface ProductModalProps {
  product: Product | null;
  onClose: () => void;
  onSendZalo: (product: Product, quantity: number) => void;
  onAddToInquiry: (product: Product, quantity: number) => void;
}

export function ProductModal({
  product,
  onClose,
  onSendZalo,
  onAddToInquiry,
}: ProductModalProps) {
  const [qty, setQty] = useState(1);

  useEffect(() => {
    setQty(1);
  }, [product?.id]);

  useEffect(() => {
    if (!product) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [product, onClose]);

  if (!product) return null;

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
                <img src={product.image} alt={product.name} />
                <span className="illus-caption-tag">✨ Ảnh minh họa · Shop gửi ảnh thật kèm bill</span>
              </>
            )}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
            {product.badge && (
              <span
                style={{
                  alignSelf: 'flex-start',
                  padding: '4px 11px',
                  borderRadius: '999px',
                  background: 'var(--tint-blush)',
                  color: '#9e435d',
                  fontSize: '12px',
                  fontWeight: 600,
                  marginBottom: '10px',
                }}
              >
                {product.badge}
              </span>
            )}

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
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
