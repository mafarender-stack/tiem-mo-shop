import { useState } from 'react';
import { Camera, Receipt, X } from 'lucide-react';
import type { ProofGalleryItem } from '../types';

interface ProofGallerySectionProps {
  items: ProofGalleryItem[];
  shopHandle?: string;
}

export function ProofGallerySection({ items, shopHandle = '@ain2026_' }: ProofGallerySectionProps) {
  const [zoomItem, setZoomItem] = useState<ProofGalleryItem | null>(null);

  if (!items || items.length === 0) return null;

  return (
    <section id="bill-thuc-te" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="section-kicker-pill">
              <Camera size={13} />
              <span>Khoảnh khắc đi pick &amp; Bill store thật</span>
            </div>
            <h2 className="section-title">Ảnh thực tế tại store Hàn từ {shopHandle}</h2>
            <p className="section-desc">
              Hình ảnh mua lẻ trực tiếp tại các kệ hàng Hàn Quốc &amp; ảnh bill gốc (đã che thông tin cá nhân) minh chứng dịch vụ mua hộ trung gian minh bạch.
            </p>
          </div>
        </div>

        <div className="proof-gallery-grid">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              className="proof-gallery-card"
              data-liquid=""
              data-tilt="soft"
              data-reveal=""
              onClick={() => setZoomItem(item)}
            >
              <div className="proof-media-box">
                <img src={item.imageUrl} alt={item.caption || item.storeName || 'Ảnh bill Hàn Quốc'} loading="lazy" />
                {item.storeName && (
                  <span className="proof-store-tag">
                    <Receipt size={11} />
                    <span>{item.storeName}</span>
                  </span>
                )}
              </div>
              <div className="proof-caption-wrap">
                <strong>{item.caption || 'Mua hộ trực tiếp tại Hàn Quốc'}</strong>
                {item.dateLabel && <span>{item.dateLabel}</span>}
              </div>
            </button>
          ))}
        </div>
      </div>

      {zoomItem && (
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          onClick={() => setZoomItem(null)}
        >
          <button
            type="button"
            className="lightbox-close"
            onClick={() => setZoomItem(null)}
            aria-label="Đóng ảnh"
          >
            <X size={20} />
          </button>
          <img
            src={zoomItem.imageUrl}
            alt={zoomItem.caption || 'Ảnh thực tế'}
            onClick={(e) => e.stopPropagation()}
          />
          <div className="lightbox-caption">
            {zoomItem.storeName ? `${zoomItem.storeName} · ` : ''}
            {zoomItem.caption || 'Ảnh mua hộ thực tế'}
            {zoomItem.dateLabel ? ` (${zoomItem.dateLabel})` : ''}
          </div>
        </div>
      )}
    </section>
  );
}
