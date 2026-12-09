import { useEffect, useRef } from 'react';
import type { SeasonId } from '../types';

interface SeasonalCanvasProps {
  season: SeasonId;
  enabled: boolean;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  phase: number;
  spin: number;
  spinSpeed: number;
  kind: number;
  color: string;
}

interface FireworkRocket {
  x: number;
  y: number;
  targetY: number;
  vy: number;
  color: string;
}

interface FireworkSpark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  size: number;
  color: string;
}

function drawSnowflakeCrystal(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI) / 3;
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.stroke();
}

function drawPetal(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.bezierCurveTo(r * 0.9, -r * 0.4, r * 0.85, r * 0.7, 0, r);
  ctx.bezierCurveTo(-r * 0.85, r * 0.7, -r * 0.9, -r * 0.4, 0, -r);
  ctx.fill();
}

function drawAutumnLeaf(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  ctx.moveTo(0, -r);
  ctx.quadraticCurveTo(r * 0.95, -r * 0.25, r * 0.65, r * 0.45);
  ctx.lineTo(0, r);
  ctx.lineTo(-r * 0.65, r * 0.45);
  ctx.quadraticCurveTo(-r * 0.95, -r * 0.25, 0, -r);
  ctx.fill();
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
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const paletteBySeason: Record<SeasonId, string[]> = {
      christmas: ['#FFFFFF', '#FBEFF3', '#FFE9B8', '#E6F1FA'],
      new_year: ['#F5C451', '#E86A8C', '#FFDF9E', '#7A1120', '#FFF6DA'],
      spring: ['#F9B8C9', '#FDE2E9', '#F497B0', '#FFF6F8'],
      summer: ['rgba(255, 224, 150, 0.42)', 'rgba(255, 245, 204, 0.5)', 'rgba(248, 198, 212, 0.35)'],
      autumn: ['#D97943', '#E8A855', '#B94A48', '#F2C572'],
    };

    const count =
      season === 'christmas'
        ? 46
        : season === 'new_year'
          ? 28
          : season === 'spring'
            ? 30
            : season === 'summer'
              ? 22
              : 26;

    const particles: Particle[] = Array.from({ length: count }, (_, idx) => {
      const colors = paletteBySeason[season];
      const isSummer = season === 'summer';
      return {
        x: Math.random() * width,
        y: Math.random() * height,
        vx: (Math.random() - 0.5) * 0.45,
        vy: isSummer ? -(0.22 + Math.random() * 0.42) : 0.45 + Math.random() * 0.95,
        size:
          season === 'summer'
            ? 8 + Math.random() * 18
            : season === 'christmas'
              ? 2.2 + Math.random() * 4.4
              : 4.2 + Math.random() * 5.2,
        alpha: season === 'christmas' ? 0.5 + Math.random() * 0.45 : 0.45 + Math.random() * 0.4,
        phase: Math.random() * Math.PI * 2,
        spin: Math.random() * Math.PI * 2,
        spinSpeed: (Math.random() - 0.5) * 0.028,
        kind: idx % 4,
        color: colors[idx % colors.length],
      };
    });

    const rockets: FireworkRocket[] = [];
    const sparks: FireworkSpark[] = [];
    let lastFirework = 0;

    const spawnRocket = () => {
      const colors = ['#F5C451', '#E86A8C', '#FFDF9E', '#FF9EB8'];
      rockets.push({
        x: width * (0.14 + Math.random() * 0.72),
        y: height + 10,
        targetY: height * (0.14 + Math.random() * 0.32),
        vy: -(4.2 + Math.random() * 2.2),
        color: colors[Math.floor(Math.random() * colors.length)],
      });
    };

    let rafId = 0;
    let tick = 0;

    const frame = (nowMs: number) => {
      if (document.hidden) {
        rafId = requestAnimationFrame(frame);
        return;
      }
      tick += 0.016;
      ctx.clearRect(0, 0, width, height);

      for (const p of particles) {
        p.phase += 0.018;
        p.spin += p.spinSpeed;
        p.x += p.vx + Math.sin(p.phase) * (season === 'spring' || season === 'autumn' ? 0.62 : 0.28);
        p.y += p.vy;

        if (season === 'summer') {
          if (p.y < -30) {
            p.y = height + 24;
            p.x = Math.random() * width;
          }
        } else if (p.y > height + 20) {
          p.y = -16;
          p.x = Math.random() * width;
        }
        if (p.x > width + 24) p.x = -20;
        if (p.x < -24) p.x = width + 20;

        ctx.save();
        ctx.globalAlpha =
          season === 'christmas' && p.kind === 3
            ? 0.3 + Math.abs(Math.sin(tick * 2.4 + p.phase)) * 0.65
            : p.alpha;
        ctx.translate(p.x, p.y);
        ctx.rotate(p.spin);

        if (season === 'christmas') {
          if (p.kind === 0) {
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.9)';
            ctx.lineWidth = 1.15;
            drawSnowflakeCrystal(ctx, p.size * 1.45);
          } else if (p.kind === 3) {
            ctx.fillStyle = '#FFE7A3';
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 0.52, 0, Math.PI * 2);
            ctx.fill();
          } else {
            ctx.fillStyle = p.color;
            ctx.shadowColor = 'rgba(255, 255, 255, 0.85)';
            ctx.shadowBlur = 6;
            ctx.beginPath();
            ctx.arc(0, 0, p.size * 0.72, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (season === 'new_year') {
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size * 0.65, -p.size * 0.28, p.size * 1.3, p.size * 0.56);
        } else if (season === 'spring') {
          ctx.fillStyle = p.color;
          drawPetal(ctx, p.size);
        } else if (season === 'summer') {
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(0, 0, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillStyle = p.color;
          drawAutumnLeaf(ctx, p.size * 1.15);
        }
        ctx.restore();
      }

      if (season === 'new_year') {
        if (nowMs - lastFirework > 1650 && rockets.length < 2) {
          lastFirework = nowMs;
          spawnRocket();
        }
        for (let i = rockets.length - 1; i >= 0; i -= 1) {
          const r = rockets[i];
          r.y += r.vy;
          ctx.save();
          ctx.fillStyle = r.color;
          ctx.globalAlpha = 0.85;
          ctx.beginPath();
          ctx.arc(r.x, r.y, 2.3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          if (r.y <= r.targetY) {
            for (let s = 0; s < 22; s += 1) {
              const angle = (s / 22) * Math.PI * 2 + Math.random() * 0.16;
              const speed = 1.2 + Math.random() * 2.2;
              sparks.push({
                x: r.x,
                y: r.y,
                vx: Math.cos(angle) * speed,
                vy: Math.sin(angle) * speed,
                alpha: 0.92,
                size: 1.6 + Math.random() * 1.6,
                color: r.color,
              });
            }
            rockets.splice(i, 1);
          }
        }
        for (let i = sparks.length - 1; i >= 0; i -= 1) {
          const sp = sparks[i];
          sp.x += sp.vx;
          sp.y += sp.vy;
          sp.vy += 0.03;
          sp.vx *= 0.985;
          sp.alpha -= 0.015;
          if (sp.alpha <= 0.02) {
            sparks.splice(i, 1);
            continue;
          }
          ctx.save();
          ctx.globalAlpha = sp.alpha;
          ctx.fillStyle = sp.color;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [season, enabled]);

  if (!enabled) return null;

  return <canvas ref={canvasRef} className="seasonal-canvas" aria-hidden="true" />;
}
