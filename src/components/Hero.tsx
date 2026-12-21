import { ArrowUpRight, Clock, Gift, Heart, PackageCheck, Receipt } from 'lucide-react';
import type { Product, SeasonId, ShopInfo } from '../types';

interface HeroProps {
  shop: ShopInfo;
  resolvedSeason: SeasonId;
  featuredProducts?: Product[];
  onInspectProduct?: (product: Product) => void;
  onExploreCatalog?: () => void;
  onOpenAiChat?: () => void;
  onOpenCustomPick: () => void;
  onSelectCategory?: (categoryId: string) => void;
  onSearchSubmit?: (query: string) => void;
}

const CARE_PROMISES = [
  {
    icon: Receipt,
    title: '100% Bill store gốc',
    note: 'Ảnh mua lẻ từng món tại Seoul',
  },
  {
    icon: Gift,
    title: 'Gói nơ & thiệp tay 0đ',
    note: 'Trao tận tay như món quà riêng',
  },
  {
    icon: Clock,
    title: 'Trực nhắn tới 2–3h sáng',
    note: 'Tư vấn tận tình, chụp mẫu liền tay',
  },
  {
    icon: PackageCheck,
    title: 'Hàng về đều 7–14 ngày',
    note: 'Cập nhật hành trình rõ từng đợt',
  },
];

export function Hero({
  shop,
  featuredProducts = [],
  onExploreCatalog,
  onOpenCustomPick,
}: HeroProps) {
  const igHandle = shop.handle || '@ain2026_';
  const count = featuredProducts.length;

  return (
    <section id="top" className="macos-hero">
      <div className="container">
        <div className="macos-hero-grid">
          {/* Left — Warm, Affectionate macOS Tahoe Editorial Column */}
          <div className="macos-hero-copy" data-reveal="">
            <div className="macos-love-pill liquid-glass" data-liquid="">
              <span className="flagship-live-dot" aria-hidden="true" />
              <span className="macos-love-kicker-serif">From Korea, with love</span>
              <span className="macos-love-sep" aria-hidden="true">·</span>
              <span>
                {igHandle} · {shop.hours}
              </span>
            </div>

            <h1 className="macos-hero-title">
              Gói trọn yêu thương,
              <br />
              từ Seoul về tay bạn.
            </h1>

            <p className="macos-hero-lead">
              Mỗi món quà từ Olive Young, Musinsa, Daiso hay Lotte Mart đều được AIN tự tay chọn kỹ, gói nơ xinh và gửi kèm ảnh bill store gốc từ Seoul.
            </p>

            <div className="macos-hero-actions">
              <button
                type="button"
                className="macos-btn-primary"
                data-liquid=""
                onClick={() => onExploreCatalog?.()}
              >
                <Heart size={15} fill="currentColor" aria-hidden="true" />
                <span>Khám phá {count > 0 ? `${count} món xinh` : 'góc nhỏ Seoul'}</span>
              </button>
              <button
                type="button"
                className="macos-btn-glass liquid-glass"
                data-liquid=""
                onClick={onOpenCustomPick}
              >
                <span>Nhờ AIN pick riêng</span>
                <ArrowUpRight size={15} />
              </button>
            </div>
          </div>

          {/* Right — Authentic macOS Tahoe Preview Application Window */}
          <div className="macos-hero-window-wrap" data-reveal="">
            <div className="macos-window macos-showcase-frame liquid-glass" data-liquid="" data-tilt="hero">
              <div className="macos-window-titlebar">
                <span className="macos-window-title">AIN Boutique — From Seoul, with love</span>
                <button
                  type="button"
                  className="macos-window-badge macos-window-badge-btn"
                  title="Khám phá bộ sưu tập"
                  onClick={() => onExploreCatalog?.()}
                >
                  <i aria-hidden="true" />
                  Seoul Live
                </button>
              </div>

              <div className="macos-showcase-media">
                <img
                  src={shop.heroImage || '/images/hero-boutique.jpg'}
                  alt={`Góc nhỏ ${shop.name || 'AIN'} — gói trọn yêu thương từ Seoul`}
                  className="macos-showcase-photo"
                  style={{ objectPosition: shop.heroImagePosition || '50% 50%' }}
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (!img.dataset.fallbackApplied) {
                      img.dataset.fallbackApplied = '1';
                      img.src = '/images/hero-boutique.jpg';
                    }
                  }}
                />
                <div className="macos-love-seal" aria-hidden="true">
                  <Heart size={11} fill="currentColor" />
                  <span>From Seoul, with love</span>
                </div>
                <div className="macos-glass-dock macos-glass-dock-warm" aria-label="Cam kết dịch vụ AIN">
                  <span>Bill store gốc Seoul</span>
                  <i aria-hidden="true" />
                  <span>Gói quà &amp; thiệp 0đ</span>
                  <i aria-hidden="true" />
                  <span>Về sau 7–14 ngày</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Single-Row Loving Care Liquid Glass Ribbon */}
        <div
          className="macos-love-ribbon liquid-glass"
          data-liquid=""
          data-reveal=""
          aria-label="Tâm ý chăm sóc từng đơn hàng của AIN"
        >
          {CARE_PROMISES.map((item) => {
            const IconComp = item.icon;
            return (
              <div key={item.title} className="macos-love-ribbon-item">
                <span className="macos-love-ribbon-icon" aria-hidden="true">
                  <IconComp size={16} />
                </span>
                <div className="macos-love-ribbon-copy">
                  <strong>{item.title}</strong>
                  <span>{item.note}</span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
