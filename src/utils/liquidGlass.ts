/**
 * Full-Site Cinema-Grade macOS Tahoe 26 Liquid Glass Optical Engine.
 * - Desktop (fine pointer + hover): full rAF-throttled prismatic rim, spotlight,
 *   3D tilt, auto-magnetic pull, and click ripple (ZERO React re-renders).
 * - Mobile / Touch (coarse pointer / no hover): ZERO touchmove/elementFromPoint/
 *   getBoundingClientRect layout thrash during scroll — ONLY lightweight tap ripple
 *   for silky 60fps native scrolling with zero stutter or stuck hover!
 */
const LIQUID_SELECTOR =
  '[data-liquid], .macos-footer-glass, .promo-banner-pill, .cutoff-countdown-pill, .vacation-banner-pill, .cart-perk-card, .cart-item-row, .ain-spec-card, .modal-related-card, .studio-picked-item, .studio-analysis-box, .studio-gift-note, .krw-calc-result, .ai-mini-card, .analytics-kpi, .story-preview-wrap';

const TILT_SELECTOR =
  '[data-tilt], .modal-related-card, .studio-picked-item, .analytics-kpi, .story-canvas-preview';

const MAGNETIC_SELECTOR =
  '[data-magnetic], .macos-btn-primary, .macos-btn-glass, .btn-primary, .btn-zalo-card, .macos-footer-admin-btn, .back-to-top-btn, .macos-menubar-icon, .macos-menubar-season, .flagship-brand, .cutoff-countdown-pill, .promo-banner-pill';

const RIPPLE_SELECTOR =
  '.macos-btn-primary, .macos-btn-glass, .btn-primary, .btn-zalo-card, .btn-pick-card, .btn-compare-card, .studio-chip, .quick-msg-chip, .mobile-cat-pill, .macos-love-ribbon-item, .wishlist-heart-btn, .macos-window-badge-btn, .recent-viewed-chip, .macos-menubar-icon, .macos-menubar-season, .macos-nav-btn, .flagship-rail-item, .modal-util-btn, .ain-size-tier-row, .modal-gallery-thumb, .modal-related-card, .faq-trigger, .cart-item-row, .cart-item-remove, .qty-stepper button, .macos-footer-admin-btn, .back-to-top-btn, .cutoff-countdown-pill, .promo-banner-pill, .macos-spotlight-row, .chat-tab-btn, .admin-tab-btn, .modal-close, .modal-gallery-nav, .modal-zoom-btn';

export function installLiquidSpecular(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return () => {};

  const isTouchOnly = window.matchMedia('(hover: none), (pointer: coarse)').matches;

  // Shared ultra-lightweight Liquid Glass tap/click ripple (zero scroll interference)
  const onPointerDown = (e: PointerEvent) => {
    const raw = e.target;
    if (!(raw instanceof Element)) return;
    const host = raw.closest<HTMLElement>(RIPPLE_SELECTOR);
    if (!host || host.hasAttribute('disabled')) return;
    const rect = host.getBoundingClientRect();
    if (rect.width < 12 || rect.height < 12) return;

    const cs = window.getComputedStyle(host);
    if (cs.position === 'static') host.style.position = 'relative';
    if (cs.overflow === 'visible') host.style.overflow = 'hidden';

    const size = Math.max(rect.width, rect.height) * 1.15;
    const ripple = document.createElement('span');
    ripple.className = 'ain-liquid-ripple';
    ripple.style.width = `${size}px`;
    ripple.style.height = `${size}px`;
    ripple.style.left = `${e.clientX - rect.left - size / 2}px`;
    ripple.style.top = `${e.clientY - rect.top - size / 2}px`;
    host.appendChild(ripple);

    const cleanup = () => ripple.remove();
    ripple.addEventListener('animationend', cleanup, { once: true });
    window.setTimeout(cleanup, 620);
  };

  // On mobile / touch devices: tap ripple + zero-reflow 3D tilt/glare/rim ONLY on the big Hero showcase photo!
  if (isTouchOnly) {
    let heroEl: HTMLElement | null = null;
    let heroRect: DOMRect | null = null;
    let heroRaf = 0;
    let hx = 0;
    let hy = 0;

    const applyHeroTouch = () => {
      heroRaf = 0;
      if (!heroEl || !heroRect || heroRect.width <= 0 || heroRect.height <= 0) return;
      const px = Math.max(0, Math.min(100, ((hx - heroRect.left) / heroRect.width) * 100));
      const py = Math.max(0, Math.min(100, ((hy - heroRect.top) / heroRect.height) * 100));
      const cx = heroRect.left + heroRect.width / 2;
      const cy = heroRect.top + heroRect.height / 2;
      const angle = (Math.atan2(hy - cy, hx - cx) * 180) / Math.PI + 90;
      const maxDeg = 7.2;
      const clampedX = Math.max(-1, Math.min(1, (hx - cx) / (heroRect.width / 2)));
      const clampedY = Math.max(-1, Math.min(1, (hy - cy) / (heroRect.height / 2)));
      heroEl.style.setProperty('--lx', `${px.toFixed(1)}%`);
      heroEl.style.setProperty('--ly', `${py.toFixed(1)}%`);
      heroEl.style.setProperty('--la', `${angle.toFixed(1)}deg`);
      heroEl.style.setProperty('--rx', `${(-clampedY * maxDeg).toFixed(2)}deg`);
      heroEl.style.setProperty('--ry', `${(clampedX * maxDeg).toFixed(2)}deg`);
      heroEl.style.setProperty('--px', clampedX.toFixed(3));
      heroEl.style.setProperty('--py', clampedY.toFixed(3));
    };

    const onHeroTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !(e.target instanceof Element)) return;
      const target = e.target.closest<HTMLElement>('[data-tilt="hero"]');
      if (!target) return;
      const t = e.touches[0];
      heroEl = target;
      heroRect = target.getBoundingClientRect();
      target.classList.add('is-tilting', 'is-liquid-hover');
      hx = t.clientX;
      hy = t.clientY;
      applyHeroTouch();
    };

    const onHeroTouchMove = (e: TouchEvent) => {
      if (!heroEl || !heroRect || e.touches.length !== 1) return;
      const t = e.touches[0];
      hx = t.clientX;
      hy = t.clientY;
      if (!heroRaf) heroRaf = window.requestAnimationFrame(applyHeroTouch);
    };

    const resetHeroTouch = () => {
      if (heroRaf) {
        window.cancelAnimationFrame(heroRaf);
        heroRaf = 0;
      }
      if (heroEl) {
        heroEl.classList.remove('is-tilting', 'is-liquid-hover');
        heroEl.style.setProperty('--rx', '0deg');
        heroEl.style.setProperty('--ry', '0deg');
        heroEl.style.setProperty('--px', '0');
        heroEl.style.setProperty('--py', '0');
        heroEl = null;
      }
      heroRect = null;
    };

    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('touchstart', onHeroTouchStart, { passive: true });
    document.addEventListener('touchmove', onHeroTouchMove, { passive: true });
    document.addEventListener('touchend', resetHeroTouch, { passive: true });
    document.addEventListener('touchcancel', resetHeroTouch, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('touchstart', onHeroTouchStart);
      document.removeEventListener('touchmove', onHeroTouchMove);
      document.removeEventListener('touchend', resetHeroTouch);
      document.removeEventListener('touchcancel', resetHeroTouch);
      resetHeroTouch();
    };
  }

  let rafId = 0;
  let lastLiquidEl: HTMLElement | null = null;
  let lastTiltEl: HTMLElement | null = null;
  let lastMagneticEl: HTMLElement | null = null;
  let pendingX = 0;
  let pendingY = 0;
  let pendingLiquid: HTMLElement | null = null;
  let pendingTilt: HTMLElement | null = null;
  let pendingMagnetic: HTMLElement | null = null;

  const resetTilt = (el: HTMLElement) => {
    el.classList.remove('is-tilting');
    el.style.setProperty('--rx', '0deg');
    el.style.setProperty('--ry', '0deg');
    el.style.setProperty('--px', '0');
    el.style.setProperty('--py', '0');
  };

  const resetMagnetic = (el: HTMLElement) => {
    el.classList.remove('is-magnetic-active');
    el.style.setProperty('--mx', '0px');
    el.style.setProperty('--my', '0px');
  };

  const flush = () => {
    rafId = 0;

    // 1. Prismatic specular & conic rim angle on all Liquid surfaces
    const el = pendingLiquid;
    if (lastLiquidEl && lastLiquidEl !== el) {
      lastLiquidEl.classList.remove('is-liquid-hover');
    }
    if (el) {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const px = Math.max(0, Math.min(100, ((pendingX - rect.left) / rect.width) * 100));
        const py = Math.max(0, Math.min(100, ((pendingY - rect.top) / rect.height) * 100));
        const cx = rect.left + rect.width / 2;
        const cy = rect.top + rect.height / 2;
        const angle = (Math.atan2(pendingY - cy, pendingX - cx) * 180) / Math.PI + 90;
        el.style.setProperty('--lx', `${px.toFixed(1)}%`);
        el.style.setProperty('--ly', `${py.toFixed(1)}%`);
        el.style.setProperty('--la', `${angle.toFixed(1)}deg`);
      }
      if (lastLiquidEl !== el) {
        el.classList.add('is-liquid-hover');
        lastLiquidEl = el;
      }
    } else {
      lastLiquidEl = null;
    }

    // 2. Vivid 3D perspective tilt + normalized parallax coords
    const tiltEl = pendingTilt;
    if (lastTiltEl && lastTiltEl !== tiltEl) {
      resetTilt(lastTiltEl);
    }
    if (tiltEl) {
      const rect = tiltEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const isHeroLike =
          tiltEl.getAttribute('data-tilt') === 'hero' ||
          tiltEl.classList.contains('story-canvas-preview');
        const maxDeg = isHeroLike ? 7.2 : 4.4;
        const nx = (pendingX - (rect.left + rect.width / 2)) / (rect.width / 2);
        const ny = (pendingY - (rect.top + rect.height / 2)) / (rect.height / 2);
        const clampedX = Math.max(-1, Math.min(1, nx));
        const clampedY = Math.max(-1, Math.min(1, ny));
        tiltEl.style.setProperty('--rx', `${(-clampedY * maxDeg).toFixed(2)}deg`);
        tiltEl.style.setProperty('--ry', `${(clampedX * maxDeg).toFixed(2)}deg`);
        tiltEl.style.setProperty('--px', clampedX.toFixed(3));
        tiltEl.style.setProperty('--py', clampedY.toFixed(3));
      }
      if (lastTiltEl !== tiltEl) {
        tiltEl.classList.add('is-tilting');
        lastTiltEl = tiltEl;
      }
    } else {
      lastTiltEl = null;
    }

    // 3. Auto-magnetic pull on all CTAs, header icons, badges, footer button & back-to-top
    const magEl = pendingMagnetic;
    if (lastMagneticEl && lastMagneticEl !== magEl) {
      resetMagnetic(lastMagneticEl);
    }
    if (magEl) {
      const rect = magEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const nx = Math.max(-1, Math.min(1, (pendingX - (rect.left + rect.width / 2)) / (rect.width / 2)));
        const ny = Math.max(-1, Math.min(1, (pendingY - (rect.top + rect.height / 2)) / (rect.height / 2)));
        const strength =
          magEl.classList.contains('macos-menubar-icon') || magEl.classList.contains('back-to-top-btn')
            ? 3.5
            : 5.0;
        magEl.style.setProperty('--mx', `${(nx * strength).toFixed(2)}px`);
        magEl.style.setProperty('--my', `${(ny * Math.min(3.5, strength)).toFixed(2)}px`);
      }
      if (lastMagneticEl !== magEl) {
        magEl.classList.add('is-magnetic-active');
        lastMagneticEl = magEl;
      }
    } else {
      lastMagneticEl = null;
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const rawTarget = e.target;
    const el = rawTarget instanceof Element ? rawTarget : null;
    pendingLiquid = el ? el.closest<HTMLElement>(LIQUID_SELECTOR) : null;
    pendingTilt = el ? el.closest<HTMLElement>(TILT_SELECTOR) : null;
    pendingMagnetic = el ? el.closest<HTMLElement>(MAGNETIC_SELECTOR) : null;
    pendingX = e.clientX;
    pendingY = e.clientY;
    if (!rafId) {
      rafId = window.requestAnimationFrame(flush);
    }
  };

  const resetAll = () => {
    pendingLiquid = null;
    pendingTilt = null;
    pendingMagnetic = null;
    if (lastLiquidEl) {
      lastLiquidEl.classList.remove('is-liquid-hover');
      lastLiquidEl = null;
    }
    if (lastTiltEl) {
      resetTilt(lastTiltEl);
      lastTiltEl = null;
    }
    if (lastMagneticEl) {
      resetMagnetic(lastMagneticEl);
      lastMagneticEl = null;
    }
  };

  document.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('pointerdown', onPointerDown, { passive: true });
  document.addEventListener('pointerleave', resetAll, { passive: true });
  window.addEventListener('blur', resetAll);

  return () => {
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerdown', onPointerDown);
    document.removeEventListener('pointerleave', resetAll);
    window.removeEventListener('blur', resetAll);
    if (rafId) window.cancelAnimationFrame(rafId);
    resetAll();
  };
}

/**
 * Apple Keynote scroll-reveal choreography.
 * Adds .is-revealed to [data-reveal] elements as they enter the viewport.
 */
export function installScrollReveal(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const revealAll = () => {
    document.querySelectorAll<HTMLElement>('[data-reveal]').forEach((el) => {
      el.classList.add('is-revealed');
    });
  };

  if (reduced || typeof IntersectionObserver === 'undefined') {
    revealAll();
    return () => {};
  }

  const observed = new WeakSet<Element>();
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
          observer.unobserve(entry.target);
        }
      }
    },
    { threshold: 0.08, rootMargin: '0px 0px -24px 0px' },
  );

  const scan = () => {
    const vh = window.innerHeight || 900;
    document.querySelectorAll<HTMLElement>('[data-reveal]:not(.is-revealed)').forEach((el) => {
      if (observed.has(el)) return;
      const rect = el.getBoundingClientRect();
      if (rect.top < vh * 1.04) {
        el.classList.add('is-revealed');
        return;
      }
      observed.add(el);
      observer.observe(el);
    });
  };

  scan();

  const mo =
    typeof MutationObserver !== 'undefined'
      ? new MutationObserver(() => {
          scan();
        })
      : null;
  if (mo) {
    mo.observe(document.body, { childList: true, subtree: true });
  }

  const safetyTimer = window.setInterval(() => {
    const vh = window.innerHeight || 900;
    document.querySelectorAll<HTMLElement>('[data-reveal]:not(.is-revealed)').forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.top < vh + 40 && rect.bottom >= -40) {
        el.classList.add('is-revealed');
        observer.unobserve(el);
      }
    });
  }, 650);

  return () => {
    observer.disconnect();
    mo?.disconnect();
    window.clearInterval(safetyTimer);
  };
}
