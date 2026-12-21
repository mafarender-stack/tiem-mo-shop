import { useEffect, useRef } from 'react';
import {
  Calculator,
  Gift,
  Heart,
  Instagram,
  LayoutGrid,
  Search,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import type { StoreZone } from '../types';

interface MacOSDockProps {
  activeZone: StoreZone;
  combosCount: number;
  cartCount: number;
  isAdmin: boolean;
  chatOpen: boolean;
  avatarImage?: string;
  onSelectZone: (zone: StoreZone) => void;
  onOpenSpotlight: () => void;
  onOpenGreetingCard: () => void;
  onOpenCart: () => void;
  onToggleChat: () => void;
}

const MAG_RADIUS = 128;
const TOUCH_MAG_RADIUS = 112;

export function MacOSDock({
  activeZone,
  combosCount,
  cartCount,
  isAdmin,
  chatOpen,
  avatarImage,
  onSelectZone,
  onOpenSpotlight,
  onOpenGreetingCard,
  onOpenCart,
  onToggleChat,
}: MacOSDockProps) {
  const dockRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const bounceTimers = useRef<Record<number, number>>({});
  const suppressClickRef = useRef(false);

  useEffect(() => {
    const dock = dockRef.current;
    if (!dock || typeof window === 'undefined') return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    let rafId = 0;
    let pointerX = 0;
    let active = false;
    let isTouchWave = false;
    let isDraggingTouch = false;
    let touchStartX = 0;
    let touchMoved = false;
    let focusedIdx = -1;

    const clearFocusClass = () => {
      const items = itemRefs.current;
      for (let i = 0; i < items.length; i++) {
        items[i]?.classList.remove('is-scrub-focus');
      }
      focusedIdx = -1;
    };

    const applyMagnify = () => {
      rafId = 0;
      const items = itemRefs.current;
      if (!active) {
        for (let i = 0; i < items.length; i++) {
          const btn = items[i];
          if (btn) btn.style.transform = '';
        }
        clearFocusClass();
        dock.classList.remove('is-scrubbing');
        return;
      }

      const radius = isTouchWave ? TOUCH_MAG_RADIUS : MAG_RADIUS;
      const maxBoost = isTouchWave ? 0.36 : 0.44;
      const liftMul = isTouchWave ? -22 : -26;

      let closestIdx = -1;
      let closestDist = Infinity;

      for (let i = 0; i < items.length; i++) {
        const btn = items[i];
        if (!btn || btn.offsetParent === null) continue;
        const rect = btn.getBoundingClientRect();
        const centerX = rect.left + rect.width / 2;
        const d = Math.abs(pointerX - centerX);
        if (d < closestDist) {
          closestDist = d;
          closestIdx = i;
        }
        if (d < radius) {
          const factor = Math.cos((d / radius) * (Math.PI / 2));
          const scale = 1 + maxBoost * factor;
          const lift = (scale - 1) * liftMul;
          btn.style.transform = `translate3d(0, ${lift.toFixed(1)}px, 0) scale(${scale.toFixed(3)})`;
        } else {
          btn.style.transform = '';
        }
      }

      if (isTouchWave && closestIdx !== -1 && closestDist < radius) {
        if (focusedIdx !== closestIdx) {
          clearFocusClass();
          focusedIdx = closestIdx;
          items[closestIdx]?.classList.add('is-scrub-focus');
        }
      } else {
        clearFocusClass();
      }
    };

    const scheduleApply = () => {
      if (!rafId) rafId = window.requestAnimationFrame(applyMagnify);
    };

    // Desktop mouse hover wave
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      pointerX = e.clientX;
      isTouchWave = false;
      active = true;
      scheduleApply();
    };

    const onPointerLeave = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      active = false;
      scheduleApply();
    };

    // Mobile & tablet finger-slide scrubbing wave (smooth cosine magnification + label preview)
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const x = e.touches[0].clientX;
      touchStartX = x;
      touchMoved = false;
      isDraggingTouch = true;
      isTouchWave = true;
      pointerX = x;
      active = true;
      dock.classList.add('is-scrubbing');
      scheduleApply();
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!isDraggingTouch || e.touches.length !== 1) return;
      const x = e.touches[0].clientX;
      if (Math.abs(x - touchStartX) > 10) {
        touchMoved = true;
      }
      e.preventDefault();
      pointerX = x;
      isTouchWave = true;
      active = true;
      scheduleApply();
    };

    const finishTouch = (triggerTarget: boolean) => {
      if (!isDraggingTouch) return;
      const releaseIdx = focusedIdx;
      const shouldFire = triggerTarget && touchMoved && releaseIdx >= 0;
      isDraggingTouch = false;
      touchMoved = false;
      active = false;
      isTouchWave = false;
      scheduleApply();
      if (shouldFire) {
        suppressClickRef.current = true;
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 220);
        const btn = itemRefs.current[releaseIdx];
        if (btn && btn.offsetParent !== null) {
          btn.click();
        }
      }
    };

    const onTouchEnd = () => finishTouch(true);
    const onTouchCancel = () => finishTouch(false);

    // Ensure touch-scrub release triggers even if click would otherwise double-fire
    const onClickCapture = (e: MouseEvent) => {
      if (suppressClickRef.current && e.isTrusted) {
        e.preventDefault();
        e.stopPropagation();
        suppressClickRef.current = false;
      }
    };

    dock.addEventListener('pointermove', onPointerMove, { passive: true });
    dock.addEventListener('pointerleave', onPointerLeave, { passive: true });
    dock.addEventListener('touchstart', onTouchStart, { passive: true });
    dock.addEventListener('touchmove', onTouchMove, { passive: false });
    dock.addEventListener('touchend', onTouchEnd, { passive: true });
    dock.addEventListener('touchcancel', onTouchCancel, { passive: true });
    dock.addEventListener('click', onClickCapture, true);
    return () => {
      dock.removeEventListener('pointermove', onPointerMove);
      dock.removeEventListener('pointerleave', onPointerLeave);
      dock.removeEventListener('touchstart', onTouchStart);
      dock.removeEventListener('touchmove', onTouchMove);
      dock.removeEventListener('touchend', onTouchEnd);
      dock.removeEventListener('touchcancel', onTouchCancel);
      dock.removeEventListener('click', onClickCapture, true);
      if (rafId) window.cancelAnimationFrame(rafId);
      Object.values(bounceTimers.current).forEach((id) => window.clearTimeout(id));
    };
  }, []);

  function triggerBounce(idx: number) {
    const btn = itemRefs.current[idx];
    if (!btn) return;
    btn.classList.remove('is-bouncing');
    // Force reflow so rapid clicks replay the bounce smoothly
    void btn.offsetWidth;
    btn.classList.add('is-bouncing');
    const prev = bounceTimers.current[idx];
    if (prev) window.clearTimeout(prev);
    bounceTimers.current[idx] = window.setTimeout(() => {
      btn.classList.remove('is-bouncing');
    }, 480);
  }

  return (
    <div className="macos-dock-shell" aria-label="Thanh công cụ nổi macOS Dock">
      <div ref={dockRef} className="macos-dock">
        {/* Zone 1: Bộ sưu tập */}
        <button
          ref={(el) => { itemRefs.current[0] = el; }}
          type="button"
          className={`macos-dock-item macos-dock-zone-core ${activeZone === 'shop' ? 'is-active' : ''}`}
          aria-label="Bộ sưu tập"
          onClick={() => {
            triggerBounce(0);
            onSelectZone('shop');
          }}
        >
          <span className="macos-dock-tooltip">Bộ sưu tập</span>
          <span className="macos-dock-squircle is-ruby">
            <LayoutGrid size={20} strokeWidth={2} />
          </span>
          <span className="macos-dock-dot" aria-hidden="true" />
        </button>

        {/* Zone 2: Combo quà */}
        <button
          ref={(el) => { itemRefs.current[1] = el; }}
          type="button"
          className={`macos-dock-item macos-dock-desktop-only ${activeZone === 'combos' ? 'is-active' : ''}`}
          aria-label="Combo quà"
          onClick={() => {
            triggerBounce(1);
            onSelectZone('combos');
          }}
        >
          <span className="macos-dock-tooltip">Combo quà</span>
          <span className="macos-dock-squircle is-rose">
            <Gift size={20} strokeWidth={2} />
            {combosCount > 0 && <span className="macos-dock-badge is-soft">{combosCount}</span>}
          </span>
          <span className="macos-dock-dot" aria-hidden="true" />
        </button>

        {/* Zone 3: Tính giá Won */}
        <button
          ref={(el) => { itemRefs.current[2] = el; }}
          type="button"
          className={`macos-dock-item macos-dock-desktop-only ${activeZone === 'calculator' ? 'is-active' : ''}`}
          aria-label="Tính giá Won"
          onClick={() => {
            triggerBounce(2);
            onSelectZone('calculator');
          }}
        >
          <span className="macos-dock-tooltip">Tính giá Won</span>
          <span className="macos-dock-squircle is-pearl">
            <Calculator size={20} strokeWidth={2} />
          </span>
          <span className="macos-dock-dot" aria-hidden="true" />
        </button>

        {/* Zone 4: Tư vấn AI */}
        <button
          ref={(el) => { itemRefs.current[3] = el; }}
          type="button"
          className={`macos-dock-item macos-dock-desktop-only ${activeZone === 'ai' ? 'is-active' : ''}`}
          aria-label="Tư vấn AI"
          onClick={() => {
            triggerBounce(3);
            onSelectZone('ai');
          }}
        >
          <span className="macos-dock-tooltip">Tư vấn AI</span>
          <span className="macos-dock-squircle is-berry">
            <Sparkles size={20} strokeWidth={2} />
          </span>
          <span className="macos-dock-dot" aria-hidden="true" />
        </button>

        {/* Zone 5: Đặt qua IG */}
        <button
          ref={(el) => { itemRefs.current[4] = el; }}
          type="button"
          className={`macos-dock-item macos-dock-desktop-only ${activeZone === 'order' ? 'is-active' : ''}`}
          aria-label="Đặt qua IG"
          onClick={() => {
            triggerBounce(4);
            onSelectZone('order');
          }}
        >
          <span className="macos-dock-tooltip">Đặt qua IG</span>
          <span className="macos-dock-squircle is-ig">
            <Instagram size={20} strokeWidth={2} />
          </span>
          <span className="macos-dock-dot" aria-hidden="true" />
        </button>

        <span className="macos-dock-divider macos-dock-desktop-only" aria-hidden="true" />

        {/* Utility 1: Spotlight Search */}
        <button
          ref={(el) => { itemRefs.current[5] = el; }}
          type="button"
          className="macos-dock-item macos-dock-zone-core"
          aria-label="Tìm nhanh Spotlight"
          onClick={() => {
            triggerBounce(5);
            onOpenSpotlight();
          }}
        >
          <span className="macos-dock-tooltip">Tìm nhanh ⌘K</span>
          <span className="macos-dock-squircle is-glass">
            <Search size={19} strokeWidth={2.2} />
          </span>
          <span className="macos-dock-dot" aria-hidden="true" />
        </button>

        {/* Utility 2: Thiệp 0đ */}
        <button
          ref={(el) => { itemRefs.current[6] = el; }}
          type="button"
          className="macos-dock-item macos-dock-zone-core"
          aria-label="Thiết kế thiệp miễn phí"
          onClick={() => {
            triggerBounce(6);
            onOpenGreetingCard();
          }}
        >
          <span className="macos-dock-tooltip">Thiệp 0đ</span>
          <span className="macos-dock-squircle is-blush">
            <Heart size={19} strokeWidth={2.1} fill="currentColor" />
          </span>
          <span className="macos-dock-dot" aria-hidden="true" />
        </button>

        {/* Utility 3: Túi chọn */}
        <button
          ref={(el) => { itemRefs.current[7] = el; }}
          type="button"
          className="macos-dock-item macos-dock-zone-core"
          aria-label={`Túi chọn (${cartCount} món)`}
          onClick={() => {
            triggerBounce(7);
            onOpenCart();
          }}
        >
          <span className="macos-dock-tooltip">Túi chọn</span>
          <span className="macos-dock-squircle is-ruby">
            <ShoppingBag size={19} strokeWidth={2.1} />
            {cartCount > 0 && (
              <span className="macos-dock-badge">{cartCount > 99 ? '99+' : cartCount}</span>
            )}
          </span>
          <span className="macos-dock-dot" aria-hidden="true" />
        </button>

        {/* Utility 4: Chat Shop & AI (AIN Bunny Avatar) */}
        <button
          ref={(el) => { itemRefs.current[8] = el; }}
          type="button"
          className={`macos-dock-item macos-dock-zone-core ${chatOpen ? 'is-active' : ''}`}
          aria-label={isAdmin ? 'Trả lời khách' : 'Chat Shop & AI'}
          onClick={() => {
            triggerBounce(8);
            onToggleChat();
          }}
        >
          <span className="macos-dock-tooltip">{isAdmin ? 'Trả lời khách' : 'Chat Shop'}</span>
          <span className="macos-dock-squircle is-avatar">
            <img
              src={avatarImage || '/images/ain-avatar.jpg'}
              alt="Chat với AIN"
              className="macos-dock-avatar-img"
            />
          </span>
          <span className="macos-dock-dot" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
