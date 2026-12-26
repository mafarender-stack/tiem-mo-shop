/**
 * Lightweight macOS Tahoe 26 Liquid Glass Optical Engine.
 * - Single rAF-throttled pointermove + passive touch listener (ZERO React re-renders).
 * - Computes:
 *   1) --lx/--ly (%) specular hotspot & --la (deg) conic prismatic rim angle on [data-liquid]
 *   2) 3D perspective micro-tilt (--rx/--ry) + normalized parallax (--px/--py) on [data-tilt]
 *   3) Tactile magnetic pull (--mx/--my) on [data-magnetic] buttons & pills
 * - Works smoothly on Desktop mouse AND Mobile touch-scrub without blocking scroll.
 * - Provides installScrollReveal() using IntersectionObserver + MutationObserver
 *   with a safety fallback so elements never stay hidden.
 */
export function installLiquidSpecular(): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reduced) return () => {};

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

    // 1. Prismatic specular & conic rim angle on [data-liquid]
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

    // 2. Smooth 3D perspective tilt + normalized parallax coords on [data-tilt]
    const tiltEl = pendingTilt;
    if (lastTiltEl && lastTiltEl !== tiltEl) {
      resetTilt(lastTiltEl);
    }
    if (tiltEl) {
      const rect = tiltEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const mode = tiltEl.getAttribute('data-tilt');
        const maxDeg = mode === 'hero' ? 5.5 : 2.4;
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

    // 3. Tactile magnetic pull on [data-magnetic]
    const magEl = pendingMagnetic;
    if (lastMagneticEl && lastMagneticEl !== magEl) {
      resetMagnetic(lastMagneticEl);
    }
    if (magEl) {
      const rect = magEl.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        const nx = Math.max(-1, Math.min(1, (pendingX - (rect.left + rect.width / 2)) / (rect.width / 2)));
        const ny = Math.max(-1, Math.min(1, (pendingY - (rect.top + rect.height / 2)) / (rect.height / 2)));
        magEl.style.setProperty('--mx', `${(nx * 4.5).toFixed(2)}px`);
        magEl.style.setProperty('--my', `${(ny * 3.5).toFixed(2)}px`);
      }
      if (lastMagneticEl !== magEl) {
        magEl.classList.add('is-magnetic-active');
        lastMagneticEl = magEl;
      }
    } else {
      lastMagneticEl = null;
    }
  };

  const scheduleFromPoint = (rawTarget: EventTarget | null, clientX: number, clientY: number) => {
    const el = rawTarget instanceof Element ? rawTarget : null;
    pendingLiquid = el ? el.closest<HTMLElement>('[data-liquid]') : null;
    pendingTilt = el ? el.closest<HTMLElement>('[data-tilt]') : null;
    pendingMagnetic = el ? el.closest<HTMLElement>('[data-magnetic]') : null;
    pendingX = clientX;
    pendingY = clientY;
    if (!rafId) {
      rafId = window.requestAnimationFrame(flush);
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (e.pointerType === 'touch') return;
    scheduleFromPoint(e.target, e.clientX, e.clientY);
  };

  const onTouchSample = (e: TouchEvent) => {
    const t = e.touches[0];
    if (!t) return;
    const hit = document.elementFromPoint(t.clientX, t.clientY);
    scheduleFromPoint(hit, t.clientX, t.clientY);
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
  document.addEventListener('pointerleave', resetAll, { passive: true });
  document.addEventListener('touchstart', onTouchSample, { passive: true });
  document.addEventListener('touchmove', onTouchSample, { passive: true });
  document.addEventListener('touchend', resetAll, { passive: true });
  document.addEventListener('touchcancel', resetAll, { passive: true });
  window.addEventListener('blur', resetAll);

  return () => {
    document.removeEventListener('pointermove', onPointerMove);
    document.removeEventListener('pointerleave', resetAll);
    document.removeEventListener('touchstart', onTouchSample);
    document.removeEventListener('touchmove', onTouchSample);
    document.removeEventListener('touchend', resetAll);
    document.removeEventListener('touchcancel', resetAll);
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
      // Reveal immediately if already inside or above the viewport on load/switch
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

  // Safety fallback so dynamically rendered or slow-layout items never stay hidden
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
