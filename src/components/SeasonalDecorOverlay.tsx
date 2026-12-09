import type { SeasonId } from '../types';

interface SeasonalDecorOverlayProps {
  season: SeasonId;
  enabled: boolean;
}

const SEASON_ART: Record<SeasonId, { src: string; caption: string; alt: string }> = {
  christmas: {
    src: '/images/season-christmas.jpg',
    caption: 'Noel cùng AIN',
    alt: 'Minh họa Giáng Sinh ông già Noel, tuần lộc và cây thông',
  },
  new_year: {
    src: '/images/season-new-year.jpg',
    caption: 'Tết rộn ràng',
    alt: 'Minh họa Tết với hoa đào, đèn lồng và múa lân',
  },
  spring: {
    src: '/images/season-spring.jpg',
    caption: 'Sắc Xuân Hàn',
    alt: 'Minh họa mùa Xuân với hoa anh đào và hộp quà',
  },
  summer: {
    src: '/images/season-summer.jpg',
    caption: 'Hè rực rỡ',
    alt: 'Minh họa mùa Hè với trà dâu và cherry đỏ',
  },
  autumn: {
    src: '/images/season-autumn.jpg',
    caption: 'Thu dịu dàng',
    alt: 'Minh họa mùa Thu với lá phong và khăn len đỏ',
  },
};

export function SeasonalDecorOverlay({ season, enabled }: SeasonalDecorOverlayProps) {
  if (!enabled) return null;
  const art = SEASON_ART[season] || SEASON_ART.christmas;

  return (
    <div className="seasonal-decor-layer" aria-hidden="true">
      <div className="decor-corner-left">
        <div className="decor-season-card">
          <img src={art.src} alt={art.alt} loading="lazy" />
          <span>{art.caption}</span>
        </div>
      </div>
    </div>
  );
}
