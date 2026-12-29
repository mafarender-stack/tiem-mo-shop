/**
 * Full-Site ProMotion (60–120fps) macOS Tahoe 26 Liquid Glass Optical Engine.
 * - Zero layout reflows during pointer/touch motion via versioned DOMRect cache.
 * - Frame-rate-independent damped exponential spring interpolation
 *   (1 - Math.exp(-speed * dt)) running in a single auto-pausing rAF loop
 *   (0% CPU when settled).
 * - Shortest-arc conic rim angle interpolation so highlights never snap 360°.
 * - Mobile / Touch: silky tap ripple + damped 3D tilt/glare/rim on the Hero
 *   showcase photo ([data-tilt="hero"]), automatically yielding on scroll.
 */
const LIQUID_SELECTOR =
  '[data-liquid], .macos-footer-glass, .promo-banner-pill, .cutoff-countdown-pill, .vacation-banner-pill, .cart-perk-card, .cart-item-row, .ain-spec-card, .modal-related-card, .studio-picked-item, .studio-analysis-box, .studio-gift-note, .krw-calc-result, .ai-mini-card, .analytics-kpi, .story-preview-wrap';

const TILT_SELECTOR =
  '[data-tilt], .modal-related-card, .studio-picked-item, .analytics-kpi, .story-canvas-preview';

const MAGNETIC_SELECTOR =
  '[data-magnetic], .macos-btn-primary, .macos-btn-glass, .btn-primary, .btn-zalo-card, .macos-footer-admin-btn, .back-to-top-btn, .macos-menubar-icon, .macos-menubar-season, .flagship-brand, .cutoff-countdown-pill, .promo-banner-pill';

const RIPPLE_SELECTOR =
  '.macos-btn-primary, .macos-btn-glass, .btn-primary, .btn-zalo-card, .btn-pick-card, .btn-compare-card, .studio-chip, .quick-msg-chip, .mobile-cat-pill, .macos-love-ribbon-item, .wishlist-heart-btn, .macos-window-badge-btn, .recent-viewed-chip, .macos-menubar-icon, .macos-menubar-season, .macos-nav-btn, .flagship-rail-item, .modal-util-btn, .ain-size-tier-row, .modal-gallery-thumb, .modal-related-card, .faq-trigger, .cart-item-row, .cart-item-remove, .qty-stepper button, .macos-footer-admin-btn, .back-to-top-btn, .cutoff-countdown-pill, .promo-banner-pill, .macos-spotlight-row, .chat-tab-btn, .admin-tab-btn, .modal-close, .modal-gallery-nav, .modal-zoom-btn';

interface LiquidState {
  lx: number;
  ly: number;
  la: number;
  tlx: number;
  tly: number;
  tla: number;
  active: boolean;
}

interface TiltState {
  rx: number;
  ry: number;
  px: number;
  py: number;
  trx: number;
  try_: number;
  tpx: number;
  tpy: number;
  active: boolean;
}

interface MagState {
  mx: number;
  my: number;
  tmx: number;
  tmy: number;
  active: boolean;
}

function shortestAngleDelta(current: number, target: number): number {
  return ((target - current + 540) % 360) - 180;
}

/**
 * Launches a lightweight glowing ruby-glass orb from a product card CTA
 * arcing smoothly into the Menu Bar cart icon (Web Animations API, 0 reflows after start).
 */
export function launchFlyToBag(sourceEl: HTMLElement | null): void {
  if (typeof window === 'undefined' || typeof document === 'undefined' || !sourceEl) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const target = document.querySelector<HTMLElement>('[data-cart-target="true"]');
  if (!target) return;

  const sRect = sourceEl.getBoundingClientRect();
  const tRect = target.getBoundingClientRect();
  if (sRect.width === 0 || tRect.width === 0) return;

  const sx = sRect.left + sRect.width / 2;
  const sy = sRect.top + sRect.height / 2;
  const tx = tRect.left + tRect.width / 2;
  const ty = tRect.top + tRect.height / 2;
  const midX = (sx + tx) * 0.5;
  const midY = Math.min(sy, ty) - 72;

  const orb = document.createElement('span');
  orb.className = 'ain-fly-orb';
  orb.style.left = `${sx - 8}px`;
  orb.style.top = `${sy - 8}px`;
  document.body.appendChild(orb);

  const anim = orb.animate(
    [
      { transform: 'translate3d(0, 0, 0) scale(0.9)', opacity: 1 },
      { transform: `translate3d(${(midX - sx).toFixed(1)}px, ${(midY - sy).toFixed(1)}px, 0) scale(1.18)`, opacity: 0.95, offset: 0.45 },
      { transform: `translate3d(${(tx - sx).toFixed(1)}px, ${(ty - sy).toFixed(1)}px, 0) scale(0.45)`, opacity: 0.2 },
    ],
    { duration: 520, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
  );

  const done = () => {
    orb.remove();
    target.classList.remove('is-bag-pop');
    void target.offsetWidth;
    target.classList.add('is-bag-pop');
    window.setTimeout(() => target.classList.remove('is-bag-pop'), 440);
  };
  anim.onfinish = done;
  anim.oncancel = () => orb.remove();
}

function computePointerMetrics(rect: DOMRect, x: number, y: number) {
  const px = Math.max(0, Math.min(100, ((x - rect.left) / rect.width) * 100));
  const py = Math.max(0, Math.min(100, ((y - rect.top) / rect.height) * 100));
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const angle = (Math.atan2(y - cy, x - cx) * 180) / Math.PI + 90;
  const nx = Math.max(-1, Math.min(1, (x - cx) / (rect.width / 2)));
  const ny = Math.max(-1, Math.min(1, (y - cy) / (rect.height / 2)));
  return { px, py, angle, nx, ny };
}

export function installLiquidSpecular(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return () => {};

  const isTouchOnly = window.matchMedia('(hover: none), (pointer: coarse)').matches;

  // Versioned DOMRect cache — eliminates forced layout reflows during rapid pointer/touch moves
  let rectVersion = 0;
  const rectCache = new WeakMap<HTMLElement, { rect: DOMRect; ver: number }>();

  const invalidateRects = () => {
    rectVersion += 1;
  };

  const getCachedRect = (el: HTMLElement): DOMRect => {
    const hit = rectCache.get(el);
    if (hit && hit.ver === rectVersion) return hit.rect;
    const rect = el.getBoundingClientRect();
    rectCache.set(el, { rect, ver: rectVersion });
    return rect;
  };

  // Spring maps & single unified auto-pausing rAF loop
  const liquidMap = new Map<HTMLElement, LiquidState>();
  const tiltMap = new Map<HTMLElement, TiltState>();
  const magMap = new Map<HTMLElement, MagState>();
  let rafId = 0;
  let lastFrameMs = 0;

  const setLiquidTarget = (el: HTMLElement, lx: number, ly: number, la: number) => {
    let s = liquidMap.get(el);
    if (!s) {
      s = { lx, ly, la, tlx: lx, tly: ly, tla: la, active: true };
      liquidMap.set(el, s);
      el.style.setProperty('--lx', `${lx.toFixed(2)}%`);
      el.style.setProperty('--ly', `${ly.toFixed(2)}%`);
      el.style.setProperty('--la', `${la.toFixed(2)}deg`);
    } else {
      s.tlx = lx;
      s.tly = ly;
      s.tla = la;
      s.active = true;
    }
    el.classList.add('is-liquid-hover');
    wakeLoop();
  };

  const releaseLiquid = (el: HTMLElement) => {
    const s = liquidMap.get(el);
    if (!s) return;
    s.active = false;
    el.classList.remove('is-liquid-hover');
    wakeLoop();
  };

  const setTiltTarget = (el: HTMLElement, trx: number, try_: number, tpx: number, tpy: number) => {
    let s = tiltMap.get(el);
    if (!s) {
      s = { rx: 0, ry: 0, px: 0, py: 0, trx, try_, tpx, tpy, active: true };
      tiltMap.set(el, s);
    } else {
      s.trx = trx;
      s.try_ = try_;
      s.tpx = tpx;
      s.tpy = tpy;
      s.active = true;
    }
    el.classList.add('is-tilting');
    wakeLoop();
  };

  const releaseTilt = (el: HTMLElement) => {
    const s = tiltMap.get(el);
    if (!s) return;
    s.trx = 0;
    s.try_ = 0;
    s.tpx = 0;
    s.tpy = 0;
    s.active = false;
    wakeLoop();
  };

  const setMagTarget = (el: HTMLElement, tmx: number, tmy: number) => {
    let s = magMap.get(el);
    if (!s) {
      s = { mx: 0, my: 0, tmx, tmy, active: true };
      magMap.set(el, s);
    } else {
      s.tmx = tmx;
      s.tmy = tmy;
      s.active = true;
    }
    el.classList.add('is-magnetic-active');
    wakeLoop();
  };

  const releaseMag = (el: HTMLElement) => {
    const s = magMap.get(el);
    if (!s) return;
    s.tmx = 0;
    s.tmy = 0;
    s.active = false;
    wakeLoop();
  };

  const step = (nowMs: number) => {
    const rawDt = lastFrameMs ? (nowMs - lastFrameMs) / 1000 : 1 / 60;
    const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
    lastFrameMs = nowMs;

    let keepRunning = false;

    // 1. Liquid specular / shortest-arc conic rim
    if (liquidMap.size > 0) {
      const k = 1 - Math.exp(-18 * dt);
      for (const [el, s] of liquidMap) {
        if (!el.isConnected) {
          liquidMap.delete(el);
          continue;
        }
        const dlx = s.tlx - s.lx;
        const dly = s.tly - s.ly;
        const dla = shortestAngleDelta(s.la, s.tla);
        if (Math.abs(dlx) < 0.03 && Math.abs(dly) < 0.03 && Math.abs(dla) < 0.08) {
          s.lx = s.tlx;
          s.ly = s.tly;
          s.la = s.tla;
          if (!s.active) {
            liquidMap.delete(el);
          }
        } else {
          s.lx += dlx * k;
          s.ly += dly * k;
          s.la += dla * k;
          keepRunning = true;
        }
        el.style.setProperty('--lx', `${s.lx.toFixed(2)}%`);
        el.style.setProperty('--ly', `${s.ly.toFixed(2)}%`);
        el.style.setProperty('--la', `${s.la.toFixed(2)}deg`);
      }
    }

    // 2. 3D Tilt + Parallax (smoothly eases back to exact 0 before releasing GPU layer)
    if (tiltMap.size > 0) {
      for (const [el, s] of tiltMap) {
        if (!el.isConnected) {
          tiltMap.delete(el);
          continue;
        }
        const k = 1 - Math.exp(-(s.active ? 16 : 9) * dt);
        const drx = s.trx - s.rx;
        const dry = s.try_ - s.ry;
        const dpx = s.tpx - s.px;
        const dpy = s.tpy - s.py;
        if (
          Math.abs(drx) < 0.015 &&
          Math.abs(dry) < 0.015 &&
          Math.abs(dpx) < 0.002 &&
          Math.abs(dpy) < 0.002
        ) {
          s.rx = s.trx;
          s.ry = s.try_;
          s.px = s.tpx;
          s.py = s.tpy;
          el.style.setProperty('--rx', `${s.rx.toFixed(2)}deg`);
          el.style.setProperty('--ry', `${s.ry.toFixed(2)}deg`);
          el.style.setProperty('--px', s.px.toFixed(3));
          el.style.setProperty('--py', s.py.toFixed(3));
          if (!s.active) {
            el.classList.remove('is-tilting');
            tiltMap.delete(el);
          }
        } else {
          s.rx += drx * k;
          s.ry += dry * k;
          s.px += dpx * k;
          s.py += dpy * k;
          el.style.setProperty('--rx', `${s.rx.toFixed(2)}deg`);
          el.style.setProperty('--ry', `${s.ry.toFixed(2)}deg`);
          el.style.setProperty('--px', s.px.toFixed(3));
          el.style.setProperty('--py', s.py.toFixed(3));
          keepRunning = true;
        }
      }
    }

    // 3. Magnetic button pull
    if (magMap.size > 0) {
      for (const [el, s] of magMap) {
        if (!el.isConnected) {
          magMap.delete(el);
          continue;
        }
        const k = 1 - Math.exp(-(s.active ? 18 : 11) * dt);
        const dmx = s.tmx - s.mx;
        const dmy = s.tmy - s.my;
        if (Math.abs(dmx) < 0.015 && Math.abs(dmy) < 0.015) {
          s.mx = s.tmx;
          s.my = s.tmy;
          el.style.setProperty('--mx', `${s.mx.toFixed(2)}px`);
          el.style.setProperty('--my', `${s.my.toFixed(2)}px`);
          if (!s.active) {
            el.classList.remove('is-magnetic-active');
            magMap.delete(el);
          }
        } else {
          s.mx += dmx * k;
          s.my += dmy * k;
          el.style.setProperty('--mx', `${s.mx.toFixed(2)}px`);
          el.style.setProperty('--my', `${s.my.toFixed(2)}px`);
          keepRunning = true;
        }
      }
    }

    if (keepRunning) {
      rafId = window.requestAnimationFrame(step);
    } else {
      rafId = 0;
      lastFrameMs = 0;
    }
  };

  function wakeLoop() {
    if (!rafId) {
      lastFrameMs = 0;
      rafId = window.requestAnimationFrame(step);
    }
  }

  // Ultra-lightweight Liquid Glass tap/click ripple (getComputedStyle cached once per element)
  const onPointerDown = (e: PointerEvent) => {
    const raw = e.target;
    if (!(raw instanceof Element)) return;
    const host = raw.closest<HTMLElement>(RIPPLE_SELECTOR);
    if (!host || host.hasAttribute('disabled')) return;
    const rect = getCachedRect(host);
    if (rect.width < 12 || rect.height < 12) return;

    if (!host.dataset.rippleReady) {
      const cs = window.getComputedStyle(host);
      if (cs.position === 'static') host.style.position = 'relative';
      if (cs.overflow === 'visible') host.style.overflow = 'hidden';
      host.dataset.rippleReady = '1';
    }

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

  window.addEventListener('scroll', invalidateRects, { passive: true });
  window.addEventListener('resize', invalidateRects, { passive: true });

  // Mobile / touch mode: tap ripple + silky damped 3D tilt/glare/rim strictly on the Hero showcase photo
  if (isTouchOnly) {
    let heroEl: HTMLElement | null = null;
    let heroRect: DOMRect | null = null;
    let startScrollY = 0;

    const releaseHero = () => {
      if (!heroEl) return;
      releaseLiquid(heroEl);
      releaseTilt(heroEl);
      heroEl = null;
      heroRect = null;
    };

    const updateHeroFromTouch = (x: number, y: number) => {
      if (!heroEl || !heroRect || heroRect.width <= 0 || heroRect.height <= 0) return;
      const m = computePointerMetrics(heroRect, x, y);
      const maxDeg = 7.2;
      setLiquidTarget(heroEl, m.px, m.py, m.angle);
      setTiltTarget(heroEl, -m.ny * maxDeg, m.nx * maxDeg, m.nx, m.ny);
    };

    const onHeroTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || !(e.target instanceof Element)) return;
      const target = e.target.closest<HTMLElement>('[data-tilt="hero"]');
      if (!target) return;
      const t = e.touches[0];
      heroEl = target;
      heroRect = target.getBoundingClientRect();
      startScrollY = window.scrollY;
      updateHeroFromTouch(t.clientX, t.clientY);
    };

    const onHeroTouchMove = (e: TouchEvent) => {
      if (!heroEl || !heroRect || e.touches.length !== 1) return;
      // Smoothly yield if the user is scrolling past the Hero photo
      if (Math.abs(window.scrollY - startScrollY) > 18) {
        releaseHero();
        return;
      }
      const t = e.touches[0];
      updateHeroFromTouch(t.clientX, t.clientY);
    };

    document.addEventListener('pointerdown', onPointerDown, { passive: true });
    document.addEventListener('touchstart', onHeroTouchStart, { passive: true });
    document.addEventListener('touchmove', onHeroTouchMove, { passive: true });
    document.addEventListener('touchend', releaseHero, { passive: true });
    document.addEventListener('touchcancel', releaseHero, { passive: true });

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('touchstart', onHeroTouchStart);
      document.removeEventListener('touchmove', onHeroTouchMove);
      document.removeEventListener('touchend', releaseHero);
      document.removeEventListener('touchcancel', releaseHero);
      window.removeEventListener('scroll', invalidateRects);
      window.removeEventListener('resize', invalidateRects);
      if (rafId) window.cancelAnimationFrame(rafId);
      releaseHero();
    };
  }

  // Desktop mode: silky 60–120fps damped spring physics for Liquid rim, 3D tilt & magnetic pull
  let lastLiquidEl: HTMLElement | null = null;
  let lastTiltEl: HTMLElement | null = null;
  let lastMagEl: HTMLElement | null = null;

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    const el = e.target instanceof Element ? e.target : null;
    const liquidEl = el ? el.closest<HTMLElement>(LIQUID_SELECTOR) : null;
    const tiltEl = el ? el.closest<HTMLElement>(TILT_SELECTOR) : null;
    const magEl = el ? el.closest<HTMLElement>(MAGNETIC_SELECTOR) : null;

    if (lastLiquidEl && lastLiquidEl !== liquidEl) releaseLiquid(lastLiquidEl);
    if (liquidEl) {
      const rect = getCachedRect(liquidEl);
      if (rect.width > 0 && rect.height > 0) {
        const m = computePointerMetrics(rect, e.clientX, e.clientY);
        setLiquidTarget(liquidEl, m.px, m.py, m.angle);
      }
    }
    lastLiquidEl = liquidEl;

    if (lastTiltEl && lastTiltEl !== tiltEl) releaseTilt(lastTiltEl);
    if (tiltEl) {
      const rect = getCachedRect(tiltEl);
      if (rect.width > 0 && rect.height > 0) {
        const isHeroLike =
          tiltEl.getAttribute('data-tilt') === 'hero' ||
          tiltEl.classList.contains('story-canvas-preview');
        const maxDeg = isHeroLike ? 7.2 : 4.4;
        const m = computePointerMetrics(rect, e.clientX, e.clientY);
        setTiltTarget(tiltEl, -m.ny * maxDeg, m.nx * maxDeg, m.nx, m.ny);
      }
    }
    lastTiltEl = tiltEl;

    if (lastMagEl && lastMagEl !== magEl) releaseMag(lastMagEl);
    if (magEl) {
      const rect = getCachedRect(magEl);
      if (rect.width > 0 && rect.height > 0) {
        const m = computePointerMetrics(rect, e.clientX, e.clientY);
        const strength =
          magEl.classList.contains('macos-menubar-icon') || magEl.classList.contains('back-to-top-btn')
            ? 3.5
            : 5.0;
        setMagTarget(magEl, m.nx * strength, m.ny * Math.min(3.5, strength));
      }
    }
    lastMagEl = magEl;
  };

  const resetAll = () => {
    if (lastLiquidEl) {
      releaseLiquid(lastLiquidEl);
      lastLiquidEl = null;
    }
    if (lastTiltEl) {
      releaseTilt(lastTiltEl);
      lastTiltEl = null;
    }
    if (lastMagEl) {
      releaseMag(lastMagEl);
      lastMagEl = null;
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
    window.removeEventListener('scroll', invalidateRects);
    window.removeEventListener('resize', invalidateRects);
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
