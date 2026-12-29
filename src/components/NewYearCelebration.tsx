import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, Heart, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import type { ShopInfo } from '../types';
import {
  bindAudioUnlockOnce,
  playCountdownTick,
  playPreAlertBell,
  startNewYearMusic,
  stopAllNewYearAudio,
  unlockNewYearAudio,
  type NewYearMusicHandle,
} from '../utils/newYearAudio';
import {
  getNewYearStatus,
  getPreviewSolarEvent,
  type NewYearStatus,
} from '../utils/newYearSchedule';

interface NewYearCelebrationProps {
  shop: ShopInfo;
  onOpenGreetingCard: () => void;
  onToast: (msg: string) => void;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  decay: number;
  size: number;
  color: string;
  twinkle: number;
  trail: Array<{ x: number; y: number }>;
}

interface Flash {
  x: number;
  y: number;
  radius: number;
  alpha: number;
  color: string;
}

interface Rocket {
  x: number;
  y: number;
  targetY: number;
  vy: number;
  color: string;
  trail: Array<{ x: number; y: number }>;
}

const FW_COLORS = ['#F7D88B', '#FFF5DC', '#F04568', '#FFA8C0', '#FFDF9E', '#FFD2E0'];

function FireworksStage({ burstNonce }: { burstNonce: number }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const volleyFnRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.75);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.75);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize, { passive: true });

    const rockets: Rocket[] = [];
    const sparks: Spark[] = [];
    const flashes: Flash[] = [];

    const spawnRocket = (xRatio?: number) => {
      const x = width * (xRatio ?? 0.1 + Math.random() * 0.8);
      const targetY = height * (0.14 + Math.random() * 0.34);
      rockets.push({
        x,
        y: height + 12,
        targetY,
        vy: -(420 + Math.random() * 190),
        color: FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)],
        trail: [],
      });
    };

    const launchVolley = () => {
      spawnRocket(0.14);
      spawnRocket(0.32);
      spawnRocket(0.68);
      spawnRocket(0.86);
    };
    volleyFnRef.current = launchVolley;

    const explode = (rx: number, ry: number, baseColor: string) => {
      const isMobile = width < 768;
      const outer = isMobile ? 34 : 54;
      const inner = isMobile ? 16 : 24;
      flashes.push({
        x: rx,
        y: ry,
        radius: isMobile ? 54 : 88,
        alpha: 0.72,
        color: baseColor,
      });

      for (let i = 0; i < outer; i += 1) {
        const angle = (i / outer) * Math.PI * 2 + (Math.random() - 0.5) * 0.14;
        const speed = (isMobile ? 120 : 165) + Math.random() * (isMobile ? 110 : 175);
        sparks.push({
          x: rx,
          y: ry,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          alpha: 1,
          decay: 0.42 + Math.random() * 0.28,
          size: 2.0 + Math.random() * 1.9,
          color: baseColor,
          twinkle: Math.random() * Math.PI * 2,
          trail: [],
        });
      }
      for (let i = 0; i < inner; i += 1) {
        const angle = (i / inner) * Math.PI * 2;
        const speed = (isMobile ? 58 : 78) + Math.random() * 68;
        sparks.push({
          x: rx,
          y: ry,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          alpha: 0.96,
          decay: 0.52 + Math.random() * 0.25,
          size: 1.5 + Math.random() * 1.2,
          color: '#FFF8F0',
          twinkle: Math.random() * Math.PI * 2,
          trail: [],
        });
      }
    };

    launchVolley();
    let rafId = 0;
    let lastMs = performance.now();
    let elapsed = 0;
    let nextAutoLaunch = 0.55;

    const frame = (nowMs: number) => {
      rafId = requestAnimationFrame(frame);
      if (document.hidden) {
        lastMs = nowMs;
        return;
      }
      const dt = Math.min(Math.max((nowMs - lastMs) / 1000, 0.001), 0.05);
      lastMs = nowMs;
      elapsed += dt;
      nextAutoLaunch -= dt;
      if (nextAutoLaunch <= 0 && rockets.length < 5) {
        spawnRocket();
        nextAutoLaunch = 0.52 + Math.random() * 0.48;
      }

      ctx.clearRect(0, 0, width, height);

      for (let i = flashes.length - 1; i >= 0; i -= 1) {
        const fl = flashes[i];
        fl.alpha -= dt * 2.5;
        if (fl.alpha <= 0.02) {
          flashes.splice(i, 1);
          continue;
        }
        const g = ctx.createRadialGradient(fl.x, fl.y, 0, fl.x, fl.y, fl.radius);
        g.addColorStop(0, `rgba(255, 250, 240, ${(fl.alpha * 0.72).toFixed(3)})`);
        g.addColorStop(0.45, `rgba(247, 216, 139, ${(fl.alpha * 0.34).toFixed(3)})`);
        g.addColorStop(1, 'rgba(247, 216, 139, 0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(fl.x, fl.y, fl.radius, 0, Math.PI * 2);
        ctx.fill();
      }

      for (let i = rockets.length - 1; i >= 0; i -= 1) {
        const rk = rockets[i];
        rk.trail.push({ x: rk.x, y: rk.y });
        if (rk.trail.length > 12) rk.trail.shift();
        rk.y += rk.vy * dt;
        rk.vy += 120 * dt;

        ctx.fillStyle = rk.color;
        for (let t = 0; t < rk.trail.length; t += 1) {
          const pt = rk.trail[t];
          ctx.globalAlpha = ((t + 1) / rk.trail.length) * 0.65;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 1.9, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;

        if (rk.y <= rk.targetY || rk.vy >= -25) {
          explode(rk.x, rk.y, rk.color);
          rockets.splice(i, 1);
        }
      }

      for (let i = sparks.length - 1; i >= 0; i -= 1) {
        const sp = sparks[i];
        sp.trail.push({ x: sp.x, y: sp.y });
        if (sp.trail.length > 5) sp.trail.shift();
        sp.x += sp.vx * dt;
        sp.y += sp.vy * dt;
        sp.vy += 96 * dt;
        const drag = Math.pow(0.2, dt);
        sp.vx *= drag;
        sp.vy *= drag;
        sp.alpha -= sp.decay * dt;
        if (sp.alpha <= 0.02) {
          sparks.splice(i, 1);
          continue;
        }
        const shimmer = 0.72 + 0.28 * Math.sin(elapsed * 14 + sp.twinkle);
        const drawAlpha = sp.alpha * shimmer;

        if (sp.trail.length >= 2) {
          ctx.strokeStyle = sp.color;
          ctx.lineWidth = Math.max(0.8, sp.size * 0.55);
          ctx.globalAlpha = drawAlpha * 0.42;
          ctx.beginPath();
          ctx.moveTo(sp.trail[0].x, sp.trail[0].y);
          for (let t = 1; t < sp.trail.length; t += 1) {
            ctx.lineTo(sp.trail[t].x, sp.trail[t].y);
          }
          ctx.lineTo(sp.x, sp.y);
          ctx.stroke();
        }

        ctx.globalAlpha = drawAlpha;
        ctx.fillStyle = sp.color;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      volleyFnRef.current = null;
      window.removeEventListener('resize', resize);
    };
  }, []);

  useEffect(() => {
    if (burstNonce > 0) {
      volleyFnRef.current?.();
    }
  }, [burstNonce]);

  return <canvas ref={canvasRef} className="nye-fireworks-canvas" aria-hidden="true" />;
}

function pad2(n: number): string {
  return String(Math.max(0, Math.floor(n))).padStart(2, '0');
}

function getSeenKey(eventKey: string): string {
  return `ain_nye_seen_${eventKey}`;
}

export function NewYearCelebration({
  shop,
  onOpenGreetingCard,
  onToast,
}: NewYearCelebrationProps) {
  const [status, setStatus] = useState<NewYearStatus>(() => getNewYearStatus());
  const [prealertDismissed, setPrealertDismissed] = useState(false);
  const [finaleDismissed, setFinaleDismissed] = useState(false);
  const [testPreAlert, setTestPreAlert] = useState(false);
  const [testSeconds, setTestSeconds] = useState<number | null>(null);
  const [letterOpen, setLetterOpen] = useState(false);
  const [letterStatus, setLetterStatus] = useState<NewYearStatus | null>(null);
  const [envelopeOpened, setEnvelopeOpened] = useState(false);
  const [isTestLetter, setIsTestLetter] = useState(false);
  const [burstNonce, setBurstNonce] = useState(0);
  const [musicPlaying, setMusicPlaying] = useState(false);

  const musicRef = useRef<NewYearMusicHandle | null>(null);
  const autoOpenedRef = useRef<Set<string>>(new Set());
  const bellPlayedRef = useRef<Set<string>>(new Set());
  const lastTickRef = useRef<number | null>(null);

  useEffect(() => {
    bindAudioUnlockOnce();
    return () => {
      musicRef.current?.stop();
      musicRef.current = null;
      stopAllNewYearAudio();
    };
  }, []);

  const stopMusic = useCallback(() => {
    musicRef.current?.stop();
    musicRef.current = null;
    stopAllNewYearAudio();
    setMusicPlaying(false);
  }, []);

  const triggerMusic = useCallback(() => {
    musicRef.current?.stop();
    unlockNewYearAudio();
    const handle = startNewYearMusic((isPlaying) => {
      setMusicPlaying(isPlaying);
    });
    musicRef.current = handle;
  }, []);

  // Guarantee zero lingering audio whenever the greeting letter closes or page goes hidden
  useEffect(() => {
    if (!letterOpen) {
      stopMusic();
    }
  }, [letterOpen, stopMusic]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && !letterOpen) {
        stopAllNewYearAudio();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [letterOpen]);

  const openLetter = useCallback(
    (targetStatus: NewYearStatus, asTest: boolean) => {
      setLetterStatus(targetStatus);
      setIsTestLetter(asTest);
      setEnvelopeOpened(false);
      setLetterOpen(true);
      setBurstNonce((n) => n + 1);
      triggerMusic();
      window.setTimeout(() => setEnvelopeOpened(true), 380);
    },
    [triggerMusic],
  );

  const closeLetter = useCallback(() => {
    if (letterStatus && !isTestLetter) {
      try {
        localStorage.setItem(getSeenKey(letterStatus.eventKey), '1');
      } catch {
        // ignore storage errors
      }
    }
    stopMusic();
    setLetterOpen(false);
    setEnvelopeOpened(false);
  }, [letterStatus, isTestLetter, stopMusic]);

  // Hidden test query routes (site stays 100% clean & uncluttered during normal days!)
  // ?test-nye=pre (or ?test-nye=1): pre-alert bell (2.8s) -> 5-beat chime finale -> fireworks + HNY music + 2-col card
  // ?test-nye=morning: skips countdown completely -> opens greeting card + fireworks + HNY music directly
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const q = sp.get('test-nye');
      if (q === 'pre' || q === '1') {
        setPrealertDismissed(false);
        setFinaleDismissed(false);
        setLetterOpen(false);
        setTestPreAlert(true);
        playPreAlertBell();
        sp.delete('test-nye');
        const qs = sp.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
      } else if (q === 'morning') {
        setLetterOpen(false);
        openLetter(getPreviewSolarEvent(), true);
        sp.delete('test-nye');
        const qs = sp.toString();
        window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
      }
    } catch {
      // ignore
    }
  }, [openLetter]);

  // Self-contained live clock tick (1s normal, 100ms exact sync in last 12s)
  useEffect(() => {
    const fast =
      status.mode === 'finale' ||
      (status.mode === 'prealert' && status.remainingMs <= 12_000);
    const id = window.setInterval(() => {
      setStatus(getNewYearStatus());
    }, fast ? 100 : 1000);
    return () => window.clearInterval(id);
  }, [status.mode, status.remainingMs <= 12_000]);

  // Real-world pre-midnight bell alert chime (rings once when entering 23:55–23:59:49 local time)
  useEffect(() => {
    if (status.mode !== 'prealert') return;
    if (bellPlayedRef.current.has(status.eventKey)) return;
    bellPlayedRef.current.add(status.eventKey);
    playPreAlertBell();
  }, [status.mode, status.eventKey]);

  // Real-world auto-open greeting letter right at 00:00:00 OR next morning (Jan 1–3 / Mùng 1–3), NO countdown!
  useEffect(() => {
    if (status.mode !== 'celebration') return;
    if (testPreAlert || testSeconds !== null || letterOpen) return;
    if (autoOpenedRef.current.has(status.eventKey)) return;
    try {
      if (localStorage.getItem(getSeenKey(status.eventKey)) === '1') {
        autoOpenedRef.current.add(status.eventKey);
        return;
      }
    } catch {
      // ignore
    }
    autoOpenedRef.current.add(status.eventKey);
    openLetter(status, false);
  }, [status, testPreAlert, testSeconds, letterOpen, openLetter]);

  // Test pre-alert timer (2.8s bell toast -> snappy 5-beat finale countdown)
  useEffect(() => {
    if (!testPreAlert) return;
    const t = window.setTimeout(() => {
      setTestPreAlert(false);
      setTestSeconds(5);
    }, 2800);
    return () => window.clearTimeout(t);
  }, [testPreAlert]);

  // Test snappy 5-beat countdown (750ms/beat) -> auto-opens letter + fireworks + HNY melody
  useEffect(() => {
    if (testSeconds === null) return;
    if (testSeconds <= 0) {
      setTestSeconds(null);
      openLetter(getPreviewSolarEvent(), true);
      return;
    }
    playCountdownTick(testSeconds);
    if (testSeconds === 3 || testSeconds === 1) {
      setBurstNonce((n) => n + 1);
    }
    const timer = window.setTimeout(() => {
      setTestSeconds((prev) => (prev === null ? null : prev - 1));
    }, 750);
    return () => window.clearTimeout(timer);
  }, [testSeconds, openLetter]);

  const finaleActive =
    testSeconds !== null || (status.mode === 'finale' && !finaleDismissed && !letterOpen);
  const displayCountdownNum =
    testSeconds !== null
      ? Math.max(1, testSeconds)
      : Math.max(1, Math.ceil(status.remainingMs / 1000));

  // Real finale chime tick + extra volley at 3, 2, 1
  useEffect(() => {
    if (!finaleActive || testSeconds !== null) {
      lastTickRef.current = null;
      return;
    }
    if (lastTickRef.current === displayCountdownNum) return;
    lastTickRef.current = displayCountdownNum;
    playCountdownTick(displayCountdownNum);
    if (displayCountdownNum <= 3) {
      setBurstNonce((n) => n + 1);
    }
  }, [finaleActive, testSeconds, displayCountdownNum]);

  // Escape key closes pre-alert / finale / letter cleanly
  useEffect(() => {
    if (!testPreAlert && testSeconds === null && !letterOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (testPreAlert) setTestPreAlert(false);
      else if (testSeconds !== null) setTestSeconds(null);
      else if (letterOpen) closeLetter();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [testPreAlert, testSeconds, letterOpen, closeLetter]);

  const showPreAlert =
    (testPreAlert || (status.mode === 'prealert' && !prealertDismissed)) &&
    !finaleActive &&
    !letterOpen;

  const activeLetter = letterStatus || getPreviewSolarEvent();
  const shopName = shop.name || 'AIN';
  const shopHandle = shop.handle || '@ain2026_';

  // Normal days -> 100% hidden, zero DOM clutter!
  if (!showPreAlert && !finaleActive && !letterOpen) {
    return null;
  }

  return (
    <>
      {/* 1. Floating Bell Alert Toast — ONLY appears right before midnight (23:55–23:59:49 local time) */}
      {showPreAlert && (
        <div
          className="nye-prealert-toast liquid-glass"
          role="status"
          aria-live="polite"
          onClick={() => unlockNewYearAudio()}
        >
          <span className="nye-bell-badge" aria-hidden="true">
            <BellRing size={15} />
          </span>
          <div className="nye-prealert-copy">
            <strong>
              {testPreAlert
                ? 'Chuông báo sắp Giao Thừa!'
                : `Sắp sang ${status.eventLabel}`}
            </strong>
            <span>
              {testPreAlert
                ? `Đếm ngược sắp bắt đầu · ${getPreviewSolarEvent().timezoneLabel}`
                : `Còn ${pad2(status.minutes)}:${pad2(status.seconds)} · ${status.timezoneLabel}`}
            </span>
          </div>
          <button
            type="button"
            className="nye-close-btn"
            onClick={(e) => {
              e.stopPropagation();
              if (testPreAlert) setTestPreAlert(false);
              else setPrealertDismissed(true);
            }}
            aria-label="Đóng thông báo"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {/* 2. Fullscreen Fireworks + Countdown Finale (last 10 seconds before midnight) */}
      {finaleActive && (
        <div
          className="nye-finale-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Đếm ngược Giao Thừa"
        >
          <FireworksStage burstNonce={burstNonce} />
          <div className="nye-overlay-controls">
            <button
              type="button"
              className="nye-overlay-skip"
              onClick={() => {
                if (testSeconds !== null) setTestSeconds(null);
                else setFinaleDismissed(true);
              }}
            >
              <X size={15} />
              <span>{testSeconds !== null ? 'Đóng xem thử' : 'Thu gọn'}</span>
            </button>
          </div>

          <div className="nye-finale-card">
            <span className="nye-finale-kicker">
              {testSeconds !== null
                ? 'Xem thử Giao Thừa · From Seoul, with love'
                : `Sắp đến khoảnh khắc Giao Thừa · ${status.timezoneLabel}`}
            </span>
            <div key={displayCountdownNum} className="nye-finale-number">
              {displayCountdownNum}
            </div>
            <p className="nye-finale-caption">
              Cùng {shopName} đón chào {activeLetter.eventLabel} rực rỡ nhé!
            </p>
          </div>
        </div>
      )}

      {/* 3. Midnight & Next-Morning Luxury Envelope + 2-Column Greeting Card + HNY Music */}
      {letterOpen && (
        <div
          className="nye-letter-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="nye-letter-title"
          onClick={(e) => {
            if (!musicPlaying) triggerMusic();
            if (e.target === e.currentTarget) closeLetter();
          }}
        >
          <FireworksStage burstNonce={burstNonce} />
          <div className="nye-overlay-controls">
            <button
              type="button"
              className="nye-music-toggle"
              onClick={(e) => {
                e.stopPropagation();
                if (musicPlaying) stopMusic();
                else triggerMusic();
              }}
              aria-label={musicPlaying ? 'Tắt nhạc Năm Mới' : 'Bật nhạc Năm Mới'}
            >
              {musicPlaying ? <Volume2 size={14} /> : <VolumeX size={14} />}
              <span>{musicPlaying ? 'Đang phát nhạc' : 'Bật nhạc Năm Mới'}</span>
            </button>
            <button
              type="button"
              className="nye-overlay-skip"
              onClick={closeLetter}
              aria-label="Đóng thư chúc mừng"
            >
              <X size={15} />
              <span>Đóng</span>
            </button>
          </div>

          <div className={`nye-envelope-stage ${envelopeOpened ? 'is-opened' : ''}`}>
            <div
              className="nye-envelope-shell"
              onClick={() => {
                setEnvelopeOpened(true);
                if (!musicPlaying) triggerMusic();
              }}
              role="button"
              tabIndex={0}
              aria-label="Mở phong bì thư chúc mừng năm mới"
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  setEnvelopeOpened(true);
                  if (!musicPlaying) triggerMusic();
                }
              }}
            >
              <div className="nye-envelope-flap" aria-hidden="true" />
              <div className="nye-envelope-pocket" aria-hidden="true" />
              <div className="nye-wax-seal" aria-hidden="true">
                <Heart size={18} fill="currentColor" />
              </div>
              {!envelopeOpened && (
                <span className="nye-envelope-hint">Đang mở thư từ {shopName}...</span>
              )}
            </div>

            <article className="nye-letter-card">
              <div className="nye-letter-cover" aria-hidden="true">
                <div className="nye-cover-medallion">
                  <img
                    src={shop.logoImage || '/images/ain-logo.jpg?v=da4'}
                    alt=""
                    className="nye-cover-logo"
                  />
                </div>
                <div className="nye-cover-copy">
                  <div className="nye-cover-year">{activeLetter.year}</div>
                  <span className="nye-cover-kr">새해 복 많이 받으세요</span>
                </div>
                <span className="nye-cover-stamp">
                  <Sparkles size={11} />
                  <span>{activeLetter.placeLabel} · 00:00:00</span>
                </span>
              </div>

              <div className="nye-letter-content">
                <div className="nye-letter-kicker">
                  <Sparkles size={12} />
                  <span>{activeLetter.wishSubtitle}</span>
                </div>

                <h2 id="nye-letter-title" className="nye-letter-title">
                  {activeLetter.wishTitle}
                </h2>

                <div className="nye-letter-body">
                  {activeLetter.wishParagraphs.map((line, i) => (
                    <p key={i}>{line}</p>
                  ))}
                </div>

                <div className="nye-letter-sign">
                  <strong>Yêu thương từ {shopName}</strong>
                  <span>{shopHandle} · Seoul 🇰🇷 → Việt Nam 🇻🇳</span>
                </div>

                <div className="nye-letter-actions">
                  <button
                    type="button"
                    className="macos-btn-primary"
                    onClick={() => {
                      closeLetter();
                      onOpenGreetingCard();
                    }}
                  >
                    <Sparkles size={14} />
                    <span>Tạo thiệp gửi người thương</span>
                  </button>
                  <button
                    type="button"
                    className="macos-btn-glass"
                    onClick={() => {
                      closeLetter();
                      onToast(`Chúc bạn ${activeLetter.eventLabel} thật bình an & rạng rỡ nhé! ✨`);
                    }}
                  >
                    <span>Nhận lời chúc &amp; Khám phá</span>
                  </button>
                  <button
                    type="button"
                    className="nye-firework-btn"
                    onClick={() => {
                      setBurstNonce((n) => n + 1);
                      if (!musicPlaying) triggerMusic();
                    }}
                  >
                    🎆 Pháo hoa
                  </button>
                </div>
              </div>
            </article>
          </div>
        </div>
      )}
    </>
  );
}
