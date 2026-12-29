import { useCallback, useEffect, useRef, useState } from 'react';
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
    title: 'Bill store gốc Seoul',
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

interface LensBox {
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
}

export function Hero({
  shop,
  featuredProducts = [],
  onExploreCatalog,
  onOpenCustomPick,
}: HeroProps) {
  const igHandle = shop.handle || '@ain2026_';
  const count = featuredProducts.length;
  const ribbonRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLDivElement | null>>([]);
  const activeIdxRef = useRef<number | null>(null);
  const [activeRibbonIdx, setActiveRibbonIdx] = useState<number | null>(null);
  const [lensBox, setLensBox] = useState<LensBox>({ x: 0, y: 0, w: 0, h: 0, visible: false });

  const moveLensTo = useCallback((idx: number | null) => {
    if (activeIdxRef.current === idx) return;
    activeIdxRef.current = idx;
    setActiveRibbonIdx(idx);
    if (idx === null) {
      setLensBox((prev) => (prev.visible ? { ...prev, visible: false } : prev));
      return;
    }
    const item = itemRefs.current[idx];
    if (!item) return;
    setLensBox({
      x: item.offsetLeft,
      y: item.offsetTop,
      w: item.offsetWidth,
      h: item.offsetHeight,
      visible: true,
    });
  }, []);

  useEffect(() => {
    if (activeRibbonIdx === null) return;
    const onResize = () => {
      const item = itemRefs.current[activeRibbonIdx];
      if (!item) return;
      setLensBox({
        x: item.offsetLeft,
        y: item.offsetTop,
        w: item.offsetWidth,
        h: item.offsetHeight,
        visible: true,
      });
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, [activeRibbonIdx]);

  const handleRibbonTouch = (clientX: number, clientY: number) => {
    const hit = document.elementFromPoint(clientX, clientY);
    const el = hit instanceof Element ? hit.closest<HTMLElement>('[data-ribbon-idx]') : null;
    if (!el) {
      moveLensTo(null);
      return;
    }
    const idx = Number(el.getAttribute('data-ribbon-idx'));
    if (Number.isInteger(idx) && idx >= 0 && idx < CARE_PROMISES.length) {
      moveLensTo(idx);
    }
  };

  return (
    <section id="top" className="macos-hero">
      <div className="container">
        <div className="macos-hero-grid">
          {/* Left — Warm, Affectionate macOS Tahoe Editorial Column */}
          <div className="macos-hero-copy" data-reveal="">
            <div className="macos-love-pill liquid-glass" data-liquid="" data-magnetic="">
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
                data-magnetic=""
                onClick={() => onExploreCatalog?.()}
              >
                <span className="macos-btn-sheen" aria-hidden="true" />
                <Heart size={15} fill="currentColor" aria-hidden="true" />
                <span>Khám phá {count > 0 ? `${count} món xinh` : 'góc nhỏ Seoul'}</span>
              </button>
              <button
                type="button"
                className="macos-btn-glass liquid-glass"
                data-liquid=""
                data-magnetic=""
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
                <div className="macos-showcase-glare" aria-hidden="true" />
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

        {/* Single-Row Loving Care Liquid Glass Ribbon with Sliding Glass Lens */}
        <div
          ref={ribbonRef}
          className="macos-love-ribbon liquid-glass"
          data-liquid=""
          data-reveal=""
          aria-label="Tâm ý chăm sóc từng đơn hàng của AIN"
          onPointerLeave={() => moveLensTo(null)}
          onTouchStart={(e) => {
            const t = e.touches[0];
            if (t) handleRibbonTouch(t.clientX, t.clientY);
          }}
          onTouchMove={(e) => {
            const t = e.touches[0];
            if (t) handleRibbonTouch(t.clientX, t.clientY);
          }}
          onTouchEnd={() => moveLensTo(null)}
          onTouchCancel={() => moveLensTo(null)}
        >
          <span
            className="macos-love-ribbon-lens"
            aria-hidden="true"
            style={{
              width: `${lensBox.w}px`,
              height: `${lensBox.h}px`,
              transform: `translate3d(${lensBox.x}px, ${lensBox.y}px, 0)`,
              opacity: lensBox.visible ? 1 : 0,
            }}
          />
          {CARE_PROMISES.map((item, idx) => {
            const IconComp = item.icon;
            const isActive = activeRibbonIdx === idx;
            return (
              <div
                key={item.title}
                ref={(el) => {
                  itemRefs.current[idx] = el;
                }}
                data-ribbon-idx={idx}
                tabIndex={0}
                className={`macos-love-ribbon-item ${isActive ? 'is-active' : ''}`}
                onPointerEnter={(e) => {
                  if (e.pointerType !== 'touch') moveLensTo(idx);
                }}
                onFocus={() => moveLensTo(idx)}
                onBlur={() => moveLensTo(null)}
              >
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
