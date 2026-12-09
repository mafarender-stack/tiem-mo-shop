import { useEffect, useRef, useState } from 'react';
import { Calendar, Sparkles } from 'lucide-react';
import type { SeasonId, SeasonMode } from '../types';
import { SEASON_META, SEASON_ORDER } from '../utils/seasonalTheme';

interface SeasonalSwitcherProps {
  seasonMode: SeasonMode;
  resolvedSeason: SeasonId;
  effectsEnabled: boolean;
  onModeChange: (mode: SeasonMode) => void;
  onEffectsToggle: (enabled: boolean) => void;
}

export function SeasonalSwitcher({
  seasonMode,
  resolvedSeason,
  effectsEnabled,
  onModeChange,
  onEffectsToggle,
}: SeasonalSwitcherProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [open]);

  const currentMeta = SEASON_META[resolvedSeason];

  return (
    <div ref={wrapRef} className="season-switcher-wrap">
      <button
        type="button"
        className="season-pill-btn"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Đổi hiệu ứng thời tiết theo mùa"
      >
        <span aria-hidden="true">{currentMeta.emoji}</span>
        <span className="season-pill-label">{currentMeta.shortLabel}</span>
        {seasonMode === 'auto' && <span className="season-auto-dot" title="Tự động theo ngày" />}
      </button>

      {open && (
        <div className="season-popover" role="dialog" aria-label="Cài đặt hiệu ứng theo mùa">
          <div className="season-popover-head">
            <div style={{ fontWeight: 700, fontSize: '13.5px', display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Calendar size={14} />
              <span>Giao diện &amp; Thời tiết theo mùa</span>
            </div>
            <p className="season-popover-note">
              Tự động bật Giáng Sinh đến 28/12 — qua Noel 3 ngày (29/12) tự chuyển sang Năm Mới.
            </p>
          </div>

          <div className="season-options">
            <button
              type="button"
              className={`season-opt-btn ${seasonMode === 'auto' ? 'active' : ''}`}
              onClick={() => {
                onModeChange('auto');
                setOpen(false);
              }}
            >
              <span>✨ Tự động theo lịch Việt Nam</span>
              <span className="season-opt-sub">Mặc định</span>
            </button>

            {SEASON_ORDER.map((id) => {
              const meta = SEASON_META[id];
              return (
                <button
                  key={id}
                  type="button"
                  className={`season-opt-btn ${seasonMode === id ? 'active' : ''}`}
                  onClick={() => {
                    onModeChange(id);
                    setOpen(false);
                  }}
                >
                  <span>
                    {meta.emoji} {meta.shortLabel}
                  </span>
                  <span className="season-opt-sub">{meta.dateRangeVi.split(' (')[0]}</span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            className="season-effect-toggle"
            onClick={() => onEffectsToggle(!effectsEnabled)}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
              <Sparkles size={13} />
              <span>Hiệu ứng rơi ({currentMeta.effectLabel})</span>
            </span>
            <strong>{effectsEnabled ? 'Bật' : 'Tắt'}</strong>
          </button>
        </div>
      )}
    </div>
  );
}
