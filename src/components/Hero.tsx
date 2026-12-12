import { Clock, Instagram, ShieldCheck, Sparkles, Truck } from 'lucide-react';
import type { SeasonId, ShopInfo } from '../types';
import { getSeasonBannerText, SEASON_META } from '../utils/seasonalTheme';

interface HeroProps {
  shop: ShopInfo;
  resolvedSeason: SeasonId;
  onExploreCatalog?: () => void;
  onOpenAiChat: () => void;
  onOpenCustomPick: () => void;
}

export function Hero({
  shop,
  resolvedSeason,
  onExploreCatalog,
  onOpenAiChat,
  onOpenCustomPick,
}: HeroProps) {
  const seasonMeta = SEASON_META[resolvedSeason];
  const bannerText = getSeasonBannerText(resolvedSeason);

  return (
    <section id="top" className="hero">
      <div className="container hero-grid">
        <div>
          <div className="hero-note">
            <span aria-hidden="true">{seasonMeta.emoji}</span>
            <span>{bannerText}</span>
          </div>

          <h1 className="hero-title">{shop.name} — from Korea, with love.</h1>

          <p className="hero-sub">
            {shop.tagline}. Mọi món trưng bày đều ghi rõ khoảng giá tham khảo VND, không cần thanh
            toán trên web — nhắn gửi sản phẩm hoặc nhờ AI gợi ý rồi chốt thẳng qua Instagram{' '}
            <strong>{shop.handle || '@ain2026_'}</strong> nha.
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
              <span>Pick đồ Hàn qua Instagram</span>
            </button>
            <button type="button" className="btn-soft" onClick={onOpenAiChat}>
              <Sparkles size={16} />
              <span>Nhờ AI gợi ý</span>
            </button>
          </div>

          <div className="hero-trust">
            <span>
              <ShieldCheck size={15} />
              {shop.location || 'Chính hãng 100% · Có bill store'}
            </span>
            <span>
              <Clock size={15} />
              {shop.hours}
            </span>
            <span>
              <Truck size={15} />
              {shop.contactNote || 'Về hàng 7–14 ngày từ Thứ 2'}
            </span>
          </div>
        </div>

        <div className="hero-media">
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
          </div>
          <div className="hero-status-chip">
            <span className="status-dot" aria-hidden="true" />
            <span>
              Instagram {shop.handle || '@ain2026_'} · {shop.hours}
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
