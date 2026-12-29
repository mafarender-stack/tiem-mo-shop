import { useEffect, useRef } from 'react';
import type { SeasonId } from '../types';

interface SeasonalCanvasProps {
  season: SeasonId;
  enabled: boolean;
}

type DepthLayer = 0 | 1 | 2;

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  swayAmp: number;
  swayFreq: number;
  spin: number;
  spinSpeed: number;
  flip: number;
  flipSpeed: number;
  kind: number;
  layer: DepthLayer;
  color: string;
  accentColor: string;
  spriteIdx: number;
}

interface FireworkRocket {
  x: number;
  y: number;
  targetY: number;
  vy: number;
  color: string;
  trail: Array<{ x: number; y: number }>;
}

interface FireworkSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  decay: number;
  size: number;
  color: string;
}

function drawDendriticSnowflake(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    ctx.moveTo(0, 0);
    ctx.lineTo(cos * r, sin * r);

    const b1 = r * 0.56;
    const b1Len = r * 0.34;
    const bx1 = cos * b1;
    const by1 = sin * b1;
    ctx.moveTo(bx1, by1);
    ctx.lineTo(bx1 + Math.cos(a + Math.PI / 3) * b1Len, by1 + Math.sin(a + Math.PI / 3) * b1Len);
    ctx.moveTo(bx1, by1);
    ctx.lineTo(bx1 + Math.cos(a - Math.PI / 3) * b1Len, by1 + Math.sin(a - Math.PI / 3) * b1Len);

    const b2 = r * 0.8;
    const b2Len = r * 0.2;
    const bx2 = cos * b2;
    const by2 = sin * b2;
    ctx.moveTo(bx2, by2);
    ctx.lineTo(bx2 + Math.cos(a + Math.PI / 3) * b2Len, by2 + Math.sin(a + Math.PI / 3) * b2Len);
    ctx.moveTo(bx2, by2);
    ctx.lineTo(bx2 + Math.cos(a - Math.PI / 3) * b2Len, by2 + Math.sin(a - Math.PI / 3) * b2Len);
  }
  ctx.stroke();
}

function drawFourPointStar(ctx: CanvasRenderingContext2D, r: number) {
  const inner = r * 0.22;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(inner * 0.4, -inner * 0.4, r, 0);
  ctx.quadraticCurveTo(inner * 0.4, inner * 0.4, 0, r);
  ctx.quadraticCurveTo(-inner * 0.4, inner * 0.4, -r, 0);
  ctx.quadraticCurveTo(-inner * 0.4, -inner * 0.4, 0, -r);
  ctx.closePath();
  ctx.fill();
}

function drawSoftOrb(ctx: CanvasRenderingContext2D, r: number, rgb: string, alpha: number) {
  const grad = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
  grad.addColorStop(0, `rgba(${rgb}, ${alpha})`);
  grad.addColorStop(0.55, `rgba(${rgb}, ${(alpha * 0.48).toFixed(3)})`);
  grad.addColorStop(1, `rgba(${rgb}, 0)`);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
}

function drawSakuraPetal(ctx: CanvasRenderingContext2D, r: number, fill: string, tipTint: string) {
  const grad = ctx.createLinearGradient(0, -r, 0, r);
  grad.addColorStop(0, tipTint);
  grad.addColorStop(1, fill);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(0, r);
  ctx.bezierCurveTo(-r * 0.92, r * 0.42, -r * 0.88, -r * 0.65, -r * 0.24, -r * 0.92);
  ctx.lineTo(0, -r * 0.58);
  ctx.lineTo(r * 0.24, -r * 0.92);
  ctx.bezierCurveTo(r * 0.88, -r * 0.65, r * 0.92, r * 0.42, 0, r);
  ctx.closePath();
  ctx.fill();
}

function drawMapleLeaf(ctx: CanvasRenderingContext2D, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.lineTo(r * 0.24, -r * 0.36);
  ctx.lineTo(r * 0.92, -r * 0.46);
  ctx.lineTo(r * 0.46, r * 0.02);
  ctx.lineTo(r * 0.72, r * 0.48);
  ctx.lineTo(r * 0.16, r * 0.34);
  ctx.lineTo(0, r * 0.72);
  ctx.lineTo(-r * 0.16, r * 0.34);
  ctx.lineTo(-r * 0.72, r * 0.48);
  ctx.lineTo(-r * 0.46, r * 0.02);
  ctx.lineTo(-r * 0.92, -r * 0.46);
  ctx.lineTo(-r * 0.24, -r * 0.36);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 238, 214, 0.35)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, r * 0.95);
  ctx.lineTo(0, -r * 0.5);
  ctx.stroke();
}

function drawGinkgoLeaf(ctx: CanvasRenderingContext2D, r: number, color: string) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, r * 0.65);
  ctx.bezierCurveTo(-r * 0.95, r * 0.18, -r * 1.05, -r * 0.75, -r * 0.12, -r * 0.92);
  ctx.lineTo(0, -r * 0.58);
  ctx.lineTo(r * 0.12, -r * 0.92);
  ctx.bezierCurveTo(r * 1.05, -r * 0.75, r * 0.95, r * 0.18, 0, r * 0.65);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = 'rgba(130, 82, 24, 0.25)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(0, r * 0.98);
  ctx.lineTo(0, r * 0.58);
  ctx.stroke();
}

function createSprite(size: number, draw: (ctx: CanvasRenderingContext2D, r: number) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const sctx = c.getContext('2d');
  if (sctx) {
    sctx.translate(size / 2, size / 2);
    draw(sctx, size * 0.4);
  }
  return c;
}

interface SpriteBank {
  snowflake: HTMLCanvasElement;
  star: HTMLCanvasElement;
  orbs: HTMLCanvasElement[];
  sakura: HTMLCanvasElement[];
  summer: HTMLCanvasElement[];
  maple: HTMLCanvasElement[];
  ginkgo: HTMLCanvasElement[];
}

function buildSpriteBank(
  isDark: boolean,
  palettes: Record<SeasonId, { main: string[]; accent: string[] }>,
): SpriteBank {
  const snowflake = createSprite(64, (sctx, r) => {
    sctx.lineCap = 'round';
    if (!isDark) {
      sctx.strokeStyle = 'rgba(156, 62, 88, 0.34)';
      sctx.lineWidth = 4.6;
      drawDendriticSnowflake(sctx, r);
    }
    sctx.strokeStyle = isDark ? 'rgba(244, 249, 255, 0.96)' : 'rgba(255, 255, 255, 0.98)';
    sctx.lineWidth = 2.6;
    drawDendriticSnowflake(sctx, r);
  });

  const star = createSprite(64, (sctx, r) => {
    sctx.fillStyle = isDark ? '#FFE7A3' : '#DCA036';
    drawFourPointStar(sctx, r);
    sctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    drawFourPointStar(sctx, r * 0.48);
  });

  const orbs = palettes.christmas.main.map((rgb, i) =>
    createSprite(64, (sctx, r) => {
      const orbRgb = isDark ? rgb : i % 2 === 0 ? '194,222,248' : '244,198,214';
      drawSoftOrb(sctx, r, orbRgb, isDark ? 0.9 : 0.76);
      if (!isDark) {
        sctx.fillStyle = 'rgba(255, 255, 255, 0.85)';
        sctx.beginPath();
        sctx.arc(0, 0, r * 0.32, 0, Math.PI * 2);
        sctx.fill();
      }
    }),
  );

  const sakura = palettes.spring.main.map((fill, i) =>
    createSprite(64, (sctx, r) => {
      const tip = palettes.spring.accent[i % palettes.spring.accent.length];
      drawSakuraPetal(sctx, r, fill, tip);
    }),
  );

  const summer = palettes.summer.main.map((rgb) =>
    createSprite(72, (sctx, r) => {
      drawSoftOrb(sctx, r, rgb, isDark ? 0.48 : 0.56);
      sctx.strokeStyle = isDark ? 'rgba(255, 248, 224, 0.24)' : 'rgba(255, 255, 255, 0.68)';
      sctx.lineWidth = 1.8;
      sctx.beginPath();
      sctx.arc(-r * 0.14, -r * 0.14, r * 0.56, Math.PI * 1.05, Math.PI * 1.6);
      sctx.stroke();
    }),
  );

  const maple = palettes.autumn.main.map((color) =>
    createSprite(64, (sctx, r) => drawMapleLeaf(sctx, r, color)),
  );
  const ginkgo = palettes.autumn.main.map((color) =>
    createSprite(64, (sctx, r) => drawGinkgoLeaf(sctx, r, color)),
  );

  return { snowflake, star, orbs, sakura, summer, maple, ginkgo };
}

export function SeasonalCanvas({ season, enabled }: SeasonalCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !enabled) return;

    const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReduced) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = window.innerWidth;
    let height = window.innerHeight;
    let isCompact = width < 768;
    let dpr = isCompact ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);

    const applySize = () => {
      dpr = isCompact ? 1 : Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    applySize();

    const resize = () => {
      const nextW = window.innerWidth;
      const nextH = window.innerHeight;
      // Ignore small mobile browser URL-bar height shifts so scrolling never stutters or flashes canvas
      if (Math.abs(nextW - width) < 2 && Math.abs(nextH - height) < 140) return;
      width = nextW;
      height = nextH;
      isCompact = width < 768;
      applySize();
    };
    window.addEventListener('resize', resize, { passive: true });

    const countBySeason: Record<SeasonId, number> = {
      christmas: isCompact ? 14 : 32,
      new_year: isCompact ? 12 : 22,
      spring: isCompact ? 14 : 26,
      summer: isCompact ? 10 : 18,
      autumn: isCompact ? 12 : 20,
    };

    const palettes: Record<SeasonId, { main: string[]; accent: string[] }> = {
      christmas: {
        main: ['255,255,255', '214,234,252', '246,204,218', '238,244,255'],
        accent: ['#E6B24C', '#F7D88B', '#F4B8C8', '#FFFFFF'],
      },
      new_year: {
        main: ['#E5B85B', '#D94364', '#F7D996', '#F4A6BA', '#C81D3A'],
        accent: ['#FFF5D6', '#F7D88B', '#F8B6C8'],
      },
      spring: {
        main: ['#FAD1DC', '#F7B4C7', '#FCE4EB', '#F39AB4'],
        accent: ['#FFF6F8', '#FFE4EC', '#F9C3D3'],
      },
      summer: {
        main: ['255,222,148', '255,204,216', '255,244,208', '248,186,164'],
        accent: ['#FFFFFF', '#FFF7E0'],
      },
      autumn: {
        main: ['#D46A4E', '#E3A44E', '#B93E48', '#DDA05A', '#C8524A'],
        accent: ['#F2C978', '#E68A62'],
      },
    };

    // Cache dark-mode state via MutationObserver instead of reading DOM every frame
    let isDark = document.documentElement.dataset.theme === 'dark';
    let sprites = buildSpriteBank(isDark, palettes);

    const themeMo = new MutationObserver(() => {
      const nextDark = document.documentElement.dataset.theme === 'dark';
      if (nextDark !== isDark) {
        isDark = nextDark;
        sprites = buildSpriteBank(isDark, palettes);
      }
    });
    themeMo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

    const total = countBySeason[season];
    const pal = palettes[season];

    const particles: Particle[] = Array.from({ length: total }, (_, idx) => {
      const r = Math.random();
      const layer: DepthLayer = r < 0.42 ? 0 : r < 0.88 ? 1 : 2;
      const depthScale = layer === 0 ? 0.65 : layer === 1 ? 1.0 : 1.32;
      const isSummer = season === 'summer';

      const baseSize =
        season === 'christmas'
          ? 5.2 + Math.random() * 4.8
          : season === 'summer'
            ? 14 + Math.random() * 24
            : season === 'spring'
              ? 6.2 + Math.random() * 5.0
              : season === 'autumn'
                ? 7.2 + Math.random() * 5.6
                : 4.5 + Math.random() * 4.5;

      const baseSpeed =
        season === 'christmas'
          ? 24 + Math.random() * 24
          : isSummer
            ? -(12 + Math.random() * 14)
            : 28 + Math.random() * 26;

      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: season === 'spring' ? 14 + Math.random() * 12 : (Math.random() - 0.5) * 14,
        vy: baseSpeed * depthScale,
        size: baseSize * depthScale,
        alpha:
          layer === 0
            ? 0.32 + Math.random() * 0.22
            : layer === 1
              ? 0.52 + Math.random() * 0.3
              : 0.62 + Math.random() * 0.24,
        phase: Math.random() * Math.PI * 2,
        swayAmp: season === 'christmas' ? 14 + Math.random() * 16 : 22 + Math.random() * 20,
        swayFreq: 0.7 + Math.random() * 0.75,
        spin: Math.random() * Math.PI * 2,
        spinSpeed: (Math.random() - 0.5) * (season === 'christmas' ? 0.48 : 0.95),
        flip: Math.random() * Math.PI * 2,
        flipSpeed: 0.9 + Math.random() * 1.1,
        kind: idx % 5,
        layer,
        color: pal.main[idx % pal.main.length],
        accentColor: pal.accent[idx % pal.accent.length],
        spriteIdx: idx % pal.main.length,
      };
    });

    const rockets: FireworkRocket[] = [];
    const sparks: FireworkSpark[] = [];
    let lastFirework = 0;

    const spawnRocket = () => {
      const colors = ['#E8B954', '#E65B7C', '#F8D994', '#F49BB4'];
      rockets.push({
        x: width * (0.16 + Math.random() * 0.68),
        y: height + 12,
        targetY: height * (0.16 + Math.random() * 0.28),
        vy: -(240 + Math.random() * 90),
        color: colors[Math.floor(Math.random() * colors.length)],
        trail: [],
      });
    };

    let rafId = 0;
    let lastMs = performance.now();
    let elapsed = 0;

    const frame = (nowMs: number) => {
      rafId = requestAnimationFrame(frame);
      if (document.hidden) {
        lastMs = nowMs;
        return;
      }
      // Locked native VSync 60 / 90 / 120 / 144fps — zero artificial frame skipping!
      const dt = Math.min(Math.max((nowMs - lastMs) / 1000, 0.001), 0.05);
      lastMs = nowMs;
      elapsed += dt;

      ctx.clearRect(0, 0, width, height);

      for (let i = 0; i < particles.length; i += 1) {
        const p = particles[i];
        p.phase += dt * p.swayFreq;
        p.spin += dt * p.spinSpeed;
        p.flip += dt * p.flipSpeed;
        p.x += (p.vx + Math.sin(p.phase) * p.swayAmp) * dt;
        p.y += p.vy * dt;

        const pad = Math.max(28, p.size + 12);
        if (season === 'summer') {
          if (p.y < -pad) {
            p.y = height + pad;
            p.x = Math.random() * width;
          }
        } else if (p.y > height + pad) {
          p.y = -pad;
          p.x = Math.random() * width;
        }
        if (p.x > width + pad) p.x = -pad;
        if (p.x < -pad) p.x = width + pad;

        ctx.save();
        ctx.translate(p.x, p.y);

        if (season === 'christmas') {
          if (p.kind === 0 || (p.kind === 1 && p.layer !== 0)) {
            const drawSize = p.size * 2.88;
            ctx.rotate(p.spin);
            ctx.globalAlpha = Math.min(1, p.alpha * (isDark ? 1.05 : 0.96));
            ctx.drawImage(sprites.snowflake, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
          } else if (p.kind === 4) {
            const twinkle = 0.28 + Math.pow(Math.abs(Math.sin(elapsed * 1.45 + p.phase)), 1.6) * 0.68;
            const drawSize = p.size * 2.2;
            ctx.rotate(p.spin * 0.35);
            ctx.globalAlpha = twinkle * (isDark ? 0.92 : 0.85);
            ctx.drawImage(sprites.star, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
          } else {
            const drawSize = p.size * 1.82;
            ctx.globalAlpha = p.alpha;
            ctx.drawImage(sprites.orbs[p.spriteIdx], -drawSize / 2, -drawSize / 2, drawSize, drawSize);
          }
        } else if (season === 'new_year') {
          ctx.rotate(p.spin);
          const scaleX = Math.max(0.22, Math.abs(Math.cos(p.flip)));
          ctx.scale(scaleX, 1);
          ctx.globalAlpha = p.alpha * (isDark ? 0.86 : 0.58);
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size * 0.72, -p.size * 0.28, p.size * 1.44, p.size * 0.56);
        } else if (season === 'spring') {
          const drawSize = p.size * 2.5;
          ctx.rotate(p.spin);
          const tiltX = Math.cos(p.flip) * 0.52 + 0.48;
          ctx.scale(tiltX, 1);
          ctx.globalAlpha = p.alpha * (isDark ? 0.86 : 0.82);
          ctx.drawImage(sprites.sakura[p.spriteIdx], -drawSize / 2, -drawSize / 2, drawSize, drawSize);
        } else if (season === 'summer') {
          const breathe = 0.75 + 0.25 * Math.sin(elapsed * 1.1 + p.phase);
          const drawSize = p.size * 2.5;
          ctx.globalAlpha = p.alpha * breathe;
          ctx.drawImage(sprites.summer[p.spriteIdx], -drawSize / 2, -drawSize / 2, drawSize, drawSize);
        } else {
          const drawSize = p.size * 2.5;
          ctx.rotate(p.spin);
          const swayFlip = Math.cos(p.flip) * 0.35 + 0.65;
          ctx.scale(swayFlip, 1);
          ctx.globalAlpha = p.alpha * (isDark ? 0.88 : 0.76);
          const bank = p.kind % 2 === 0 ? sprites.maple : sprites.ginkgo;
          ctx.drawImage(bank[p.spriteIdx], -drawSize / 2, -drawSize / 2, drawSize, drawSize);
        }

        ctx.restore();
      }

      if (season === 'new_year') {
        if (elapsed - lastFirework > 2.15 && rockets.length < 2) {
          lastFirework = elapsed;
          spawnRocket();
        }
        for (let i = rockets.length - 1; i >= 0; i -= 1) {
          const rk = rockets[i];
          rk.trail.push({ x: rk.x, y: rk.y });
          if (rk.trail.length > 7) rk.trail.shift();
          rk.y += rk.vy * dt;

          ctx.fillStyle = rk.color;
          for (let t = 0; t < rk.trail.length; t += 1) {
            const pt = rk.trail[t];
            ctx.globalAlpha = ((t + 1) / rk.trail.length) * 0.42;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, 1.5, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;

          if (rk.y <= rk.targetY) {
            const outerCount = isCompact ? 16 : 24;
            const innerCount = isCompact ? 8 : 12;
            for (let s = 0; s < outerCount; s += 1) {
              const angle = (s / outerCount) * Math.PI * 2 + Math.random() * 0.1;
              const speed = 64 + Math.random() * 52;
              sparks.push({
                x: rk.x,
                y: rk.y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                alpha: 0.92,
                decay: 0.58 + Math.random() * 0.25,
                size: 1.7 + Math.random() * 1.4,
                color: rk.color,
              });
            }
            for (let s = 0; s < innerCount; s += 1) {
              const angle = (s / innerCount) * Math.PI * 2;
              const speed = 34 + Math.random() * 20;
              sparks.push({
                x: rk.x,
                y: rk.y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                alpha: 0.9,
                decay: 0.72,
                size: 1.4,
                color: isDark ? '#FFF6DA' : '#FFFFFF',
              });
            }
            rockets.splice(i, 1);
          }
        }
        for (let i = sparks.length - 1; i >= 0; i -= 1) {
          const sp = sparks[i];
          sp.x += sp.vx * dt;
          sp.y += sp.vy * dt;
          sp.vy += 42 * dt;
          sp.vx *= Math.pow(0.28, dt);
          sp.alpha -= sp.decay * dt;
          if (sp.alpha <= 0.02) {
            sparks.splice(i, 1);
            continue;
          }
          ctx.globalAlpha = sp.alpha;
          ctx.fillStyle = sp.color;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      themeMo.disconnect();
      window.removeEventListener('resize', resize);
    };
  }, [season, enabled]);

  if (!enabled) return null;

  return <canvas ref={canvasRef} className="seasonal-canvas" aria-hidden="true" />;
}
