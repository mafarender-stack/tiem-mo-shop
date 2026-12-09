import { Clock, Instagram, ShieldCheck, Sparkles, Truck } from 'lucide-react';
import type { SeasonId, ShopInfo } from '../types';
import { getSeasonBannerText, SEASON_META } from '../utils/seasonalTheme';

interface HeroProps {
  shop: ShopInfo;
  resolvedSeason: SeasonId;
  onOpenAiChat: () => void;
  onOpenCustomPick: () => void;
}

export function Hero({
  shop,
  resolvedSeason,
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
            <strong>{shop.handle || '@rookie_club26'}</strong> nha.
          </p>

          <div className="hero-actions">
            <a href="#san-pham" className="btn-primary">
              Khám phá đồ xinh
            </a>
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
              Chính hãng 100% · Có bill store
            </span>
            <span>
              <Clock size={15} />
              {shop.hours}
            </span>
            <span>
              <Truck size={15} />
              Về hàng 7–14 ngày từ Thứ 2
            </span>
          </div>
        </div>

        <div className="hero-media">
          <div className="hero-frame">
            <img
              src="/images/hero-boutique.jpg"
              alt="Góc trưng bày đồ ăn vặt, mỹ phẩm, đồ trang trí và lưu niệm Hàn Quốc tại AIN"
            />
          </div>
          <div className="hero-status-chip">
            <span className="status-dot" aria-hidden="true" />
            <span>
              Instagram {shop.handle || '@rookie_club26'} · {shop.hours}
            </span>
          </div>
          <div className="hero-season-sticker" aria-hidden="true">
            <img
              src={
                resolvedSeason === 'new_year'
                  ? '/images/season-new-year.jpg'
                  : `/images/season-${resolvedSeason}.jpg`
              }
              alt=""
            />
            <span>{seasonMeta.shortLabel}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
