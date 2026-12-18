import { Clock, Instagram, ShieldCheck, Sparkles, Truck } from 'lucide-react';
import type { Product, SeasonId, ShopInfo } from '../types';
import { formatPriceRangeOrFixed } from '../utils/instagram';
import { getSeasonBannerText, SEASON_META } from '../utils/seasonalTheme';

interface HeroProps {
  shop: ShopInfo;
  resolvedSeason: SeasonId;
  featuredProducts?: Product[];
  onInspectProduct?: (product: Product) => void;
  onExploreCatalog?: () => void;
  onOpenAiChat: () => void;
  onOpenCustomPick: () => void;
}

export function Hero({
  shop,
  resolvedSeason,
  featuredProducts = [],
  onInspectProduct,
  onExploreCatalog,
  onOpenAiChat,
  onOpenCustomPick,
}: HeroProps) {
  const seasonMeta = SEASON_META[resolvedSeason];
  const bannerText = getSeasonBannerText(resolvedSeason);
  const igHandle = shop.handle || '@ain2026_';
  const peekItems = featuredProducts.slice(0, 2);

  return (
    <section id="top" className="hero">
      <div className="hero-atelier-decor" aria-hidden="true">
        <svg className="ain-sparkle sparkle-a" width="18" height="18" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 2L14.3 9.7L22 12L14.3 14.3L12 22L9.7 14.3L2 12L9.7 9.7L12 2Z"
            fill="currentColor"
          />
        </svg>
        <svg className="ain-sparkle sparkle-b" width="14" height="14" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 2L14.1 9.9L22 12L14.1 14.1L12 22L9.9 14.1L2 12L9.9 9.9L12 2Z"
            fill="currentColor"
          />
        </svg>
        <svg className="ain-sparkle sparkle-c" width="16" height="16" viewBox="0 0 24 24" fill="none">
          <path
            d="M12 2L14.2 9.8L22 12L14.2 14.2L12 22L9.8 14.2L2 12L9.8 9.8L12 2Z"
            fill="currentColor"
          />
        </svg>
      </div>

      <div className="container hero-editorial-grid">
        <div className="hero-copy-col">
          <div className="hero-kicker-ribbon">
            <span className="hero-atelier-dot" aria-hidden="true" />
            <span>Seoul → Vietnam · Curated Select Atelier</span>
            <span aria-hidden="true" style={{ opacity: 0.35 }}>·</span>
            <span>
              {seasonMeta.emoji} {bannerText}
            </span>
          </div>

          <h1 className="hero-title">
            {shop.name} — Tuyển chọn <em className="hero-em-highlight">chính hãng</em> từ Seoul.
          </h1>

          <p className="hero-sub">
            {shop.tagline}. Giá VND tham khảo minh bạch theo từng món, không thanh toán trên web — chọn danh sách hoặc gửi link store Hàn để chốt trực tiếp qua Instagram{' '}
            <strong>{igHandle}</strong>.
          </p>

          <div className="hero-actions">
            {onExploreCatalog ? (
              <button type="button" className="btn-primary" onClick={onExploreCatalog}>
                Khám phá đồ xinh
              </button>
            ) : (
              <a href="#san-pham" className="btn-primary">
                Khám phá đồ xinh
              </a>
            )}
            <button type="button" className="btn-soft" onClick={onOpenCustomPick}>
              <Instagram size={16} />
              <span>Gửi link nhờ pick</span>
            </button>
            <button type="button" className="btn-soft" onClick={onOpenAiChat}>
              <Sparkles size={16} />
              <span>Hỏi AI chọn quà</span>
            </button>
          </div>

          <div className="hero-spec-ledger">
            <div className="hero-spec-item">
              <span className="hero-spec-label">
                <ShieldCheck size={13} />
                <span>Nguồn gốc</span>
              </span>
              <span className="hero-spec-value">
                {shop.location || 'Pick trực tiếp tại Seoul · Kèm bill gốc'}
              </span>
            </div>
            <div className="hero-spec-item">
              <span className="hero-spec-label">
                <Clock size={13} />
                <span>Giờ trực IG</span>
              </span>
              <span className="hero-spec-value">{shop.hours}</span>
            </div>
            <div className="hero-spec-item">
              <span className="hero-spec-label">
                <Truck size={13} />
                <span>Đợt vận chuyển</span>
              </span>
              <span className="hero-spec-value">
                {shop.contactNote || 'Đóng đợt Thứ 2 · Về sau 7–14 ngày'}
              </span>
            </div>
          </div>
        </div>

        <div className="hero-media">
          {peekItems[0] && (
            <button
              type="button"
              className="hero-polaroid-peek peek-left"
              onClick={() => onInspectProduct?.(peekItems[0])}
              title={`Xem nhanh ${peekItems[0].name}`}
            >
              <div className="polaroid-img-wrap">
                <img src={peekItems[0].image} alt={peekItems[0].name} />
              </div>
              <span className="polaroid-caption">{peekItems[0].name}</span>
              <span className="polaroid-price">
                {formatPriceRangeOrFixed(peekItems[0].price, peekItems[0].priceMin, peekItems[0].priceMax)}
              </span>
            </button>
          )}

          {peekItems[1] && (
            <button
              type="button"
              className="hero-polaroid-peek peek-right"
              onClick={() => onInspectProduct?.(peekItems[1])}
              title={`Xem nhanh ${peekItems[1].name}`}
            >
              <div className="polaroid-img-wrap">
                <img src={peekItems[1].image} alt={peekItems[1].name} />
              </div>
              <span className="polaroid-caption">{peekItems[1].name}</span>
              <span className="polaroid-price">
                {formatPriceRangeOrFixed(peekItems[1].price, peekItems[1].priceMin, peekItems[1].priceMax)}
              </span>
            </button>
          )}

          <div className="hero-frame">
            <img
              src={shop.heroImage || '/images/hero-boutique.jpg'}
              alt={`Góc trưng bày ${shop.name || 'AIN'} — đồ ăn vặt, mỹ phẩm, đồ trang trí và lưu niệm Hàn Quốc`}
              style={{ objectPosition: shop.heroImagePosition || '50% 50%' }}
              onError={(e) => {
                const img = e.currentTarget;
                if (!img.dataset.fallbackApplied) {
                  img.dataset.fallbackApplied = '1';
                  img.src = '/images/hero-boutique.jpg';
                }
              }}
            />
            <div className="hero-satin-seal" aria-hidden="true">
              ♥ AIN · SEOUL
            </div>
            <div className="hero-status-chip">
              <span className="status-dot" aria-hidden="true" />
              <span>
                Instagram {igHandle} · {shop.hours}
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
