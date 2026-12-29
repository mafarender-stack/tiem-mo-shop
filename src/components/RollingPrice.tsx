import { useEffect, useRef, useState } from 'react';
import { formatVnd } from '../utils/instagram';

interface RollingPriceProps {
  value: number;
  prefix?: string;
  suffix?: string;
  durationMs?: number;
}

/**
 * Smooth odometer-style rolling currency formatter (cubic ease-out via rAF).
 * Respects prefers-reduced-motion by snapping immediately.
 */
export function RollingPrice({
  value,
  prefix = '',
  suffix = '',
  durationMs = 340,
}: RollingPriceProps) {
  const [display, setDisplay] = useState<number>(value);
  const currentRef = useRef<number>(value);
  const rafRef = useRef<number>(0);

  useEffect(() => {
    const target = Number.isFinite(value) ? value : 0;
    const from = currentRef.current;
    if (from === target) return;

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduced || durationMs <= 0) {
      currentRef.current = target;
      setDisplay(target);
      return;
    }

    if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
    const startMs = performance.now();

    const tick = (now: number) => {
      const t = Math.min(1, (now - startMs) / durationMs);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = from + (target - from) * eased;
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) {
        rafRef.current = window.requestAnimationFrame(tick);
      } else {
        currentRef.current = target;
        setDisplay(target);
        rafRef.current = 0;
      }
    };

    rafRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
    };
  }, [value, durationMs]);

  return (
    <>
      {prefix}
      {formatVnd(Math.round(display))}
      {suffix}
    </>
  );
}
