import { useEffect, useState } from 'react';
import { Clock, Palmtree, Sparkles } from 'lucide-react';
import type { ShopInfo } from '../types';

interface PromoCutoffBarProps {
  shop: ShopInfo;
}

const WEEKDAY_LABELS = [
  'Chủ nhật',
  'Thứ 2',
  'Thứ 3',
  'Thứ 4',
  'Thứ 5',
  'Thứ 6',
  'Thứ 7',
];

function computeNextCutoffRemaining(targetWeekday: number, targetHour: number): {
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
} {
  // Always compute against Vietnam time (UTC+7) cleanly
  const nowUtcMs = Date.now();
  const vnOffsetMs = 7 * 3600 * 1000;
  const vnNow = new Date(nowUtcMs + vnOffsetMs);

  const curDay = vnNow.getUTCDay();
  let daysAhead = (targetWeekday - curDay + 7) % 7;

  const candidate = new Date(
    Date.UTC(
      vnNow.getUTCFullYear(),
      vnNow.getUTCMonth(),
      vnNow.getUTCDate() + daysAhead,
      targetHour,
      0,
      0,
      0,
    ),
  );

  if (candidate.getTime() <= vnNow.getTime()) {
    candidate.setUTCDate(candidate.getUTCDate() + 7);
  }

  const diffSec = Math.max(0, Math.floor((candidate.getTime() - vnNow.getTime()) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const minutes = Math.floor((diffSec % 3600) / 60);
  const seconds = diffSec % 60;
  return { days, hours, minutes, seconds };
}

export function PromoCutoffBar({ shop }: PromoCutoffBarProps) {
  const showVacation = Boolean(shop.vacationEnabled && shop.vacationMessage?.trim());
  const showBanner = Boolean(shop.promoBannerEnabled && shop.promoBannerText?.trim());
  const showCutoff = shop.cutoffEnabled !== false;
  const weekday = typeof shop.cutoffWeekday === 'number' ? shop.cutoffWeekday : 1;
  const hour = typeof shop.cutoffHour === 'number' ? shop.cutoffHour : 21;

  const [remaining, setRemaining] = useState(() => computeNextCutoffRemaining(weekday, hour));

  useEffect(() => {
    if (!showCutoff) return;
    setRemaining(computeNextCutoffRemaining(weekday, hour));
    const timer = setInterval(() => {
      setRemaining(computeNextCutoffRemaining(weekday, hour));
    }, 1000);
    return () => clearInterval(timer);
  }, [showCutoff, weekday, hour]);

  if (!showVacation && !showBanner && !showCutoff) return null;

  const pad = (n: number) => String(n).padStart(2, '0');

  return (
    <div className="promo-cutoff-bar" role="region" aria-label="Thông báo đợt pick & ưu đãi">
      <div className="container promo-cutoff-inner">
        {showVacation && (
          <div className="vacation-banner-pill">
            <Palmtree size={14} style={{ flexShrink: 0 }} />
            <span>{shop.vacationMessage}</span>
          </div>
        )}

        {showBanner && (
          <div className="promo-banner-pill">
            <Sparkles size={14} style={{ flexShrink: 0 }} />
            <span>{shop.promoBannerText}</span>
          </div>
        )}

        {showCutoff && (
          <a href="#tinh-gia-han" className="cutoff-countdown-pill">
            <Clock size={14} style={{ flexShrink: 0 }} />
            <span>
              {shop.cutoffLabel || 'Đợt pick Hàn kế tiếp'} ({WEEKDAY_LABELS[weekday] || 'Thứ 2'} {pad(hour)}:00):
            </span>
            <strong>
              {remaining.days}n {pad(remaining.hours)}g:{pad(remaining.minutes)}p:{pad(remaining.seconds)}s
            </strong>
          </a>
        )}
      </div>
    </div>
  );
}
