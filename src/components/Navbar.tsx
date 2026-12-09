import { Instagram } from 'lucide-react';
import type { SeasonId, SeasonMode } from '../types';
import { SeasonalSwitcher } from './SeasonalSwitcher';

interface NavbarProps {
  shopName: string;
  shopHandle?: string;
  selectedCount: number;
  seasonMode: SeasonMode;
  resolvedSeason: SeasonId;
  effectsEnabled: boolean;
  onSeasonModeChange: (mode: SeasonMode) => void;
  onEffectsToggle: (enabled: boolean) => void;
  onOpenZalo: () => void;
}

export function Navbar({
  shopName,
  shopHandle = '@rookie_club26',
  selectedCount,
  seasonMode,
  resolvedSeason,
  effectsEnabled,
  onSeasonModeChange,
  onEffectsToggle,
  onOpenZalo,
}: NavbarProps) {
  return (
    <header className="navbar">
      <div className="season-ribbon-bar" aria-hidden="true" />
      <div className="container navbar-inner">
        <a href="#top" className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg width="24" height="24" viewBox="0 0 36 36" fill="none">
              <text
                x="18"
                y="23"
                textAnchor="middle"
                fill="#F9E1E5"
                fontFamily="Playfair Display, Georgia, serif"
                fontWeight="700"
                fontSize="14.5"
                letterSpacing="-0.5"
              >
                AIn
              </text>
            </svg>
          </span>
          <span>{shopName}</span>
          {shopHandle && <span className="brand-handle">{shopHandle}</span>}
        </a>

        <nav className="nav-links" aria-label="Điều hướng chính">
          <a href="#san-pham">Đồ xinh</a>
          <a href="#goi-y-ai">AI chọn quà</a>
          <a href="#cach-mua">Cách mua</a>
          <a href="#hoi-dap">Q&amp;A</a>
        </nav>

        <div className="nav-actions-right">
          <SeasonalSwitcher
            seasonMode={seasonMode}
            resolvedSeason={resolvedSeason}
            effectsEnabled={effectsEnabled}
            onModeChange={onSeasonModeChange}
            onEffectsToggle={onEffectsToggle}
          />

          <button type="button" className="nav-zalo-btn" onClick={onOpenZalo}>
            <Instagram size={16} />
            <span>Hỏi qua IG</span>
            <span className="nav-count-pill">{selectedCount}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
