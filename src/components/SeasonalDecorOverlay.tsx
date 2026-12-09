import type { SeasonId } from '../types';

interface SeasonalDecorOverlayProps {
  season: SeasonId;
  enabled: boolean;
}

export function SeasonalDecorOverlay({ season, enabled }: SeasonalDecorOverlayProps) {
  if (!enabled) return null;

  return (
    <div className="seasonal-decor-layer" aria-hidden="true">
      {season === 'christmas' && (
        <>
          {/* Santa & Reindeer Sleigh gliding gently across upper sky */}
          <div className="santa-sleigh-track">
            <svg width="210" height="64" viewBox="0 0 210 64" fill="none">
              {/* Reins */}
              <path d="M116 39 C132 36, 148 34, 164 33" stroke="#E7BE62" strokeWidth="1.5" strokeDasharray="3 2" />
              {/* Cute Reindeer */}
              <g transform="translate(152, 16)">
                <ellipse cx="22" cy="24" rx="13" ry="8.5" fill="#C48358" />
                <circle cx="34" cy="14" r="7" fill="#C48358" />
                <circle cx="40.5" cy="15" r="2.6" fill="#E63946" />
                <circle cx="35.5" cy="12.5" r="1.2" fill="#3B2F2F" />
                <path d="M31 7 L27 1 M31 4 L29 2 M35 7 L38 1 M35 4 L37 2" stroke="#8C5332" strokeWidth="1.8" strokeLinecap="round" />
                <path d="M13 30 L10 40 M20 31 L18 40 M27 31 L30 40 M31 30 L35 39" stroke="#9F633C" strokeWidth="2.3" strokeLinecap="round" />
                <path d="M27 19 Q31 22 36 19" stroke="#2F7D57" strokeWidth="2.4" strokeLinecap="round" />
              </g>
              {/* Sleigh + Santa + Gifts */}
              <g transform="translate(36, 14)">
                <path d="M6 42 C18 46, 56 46, 68 38" stroke="#E7BE62" strokeWidth="3" strokeLinecap="round" />
                <path d="M18 42 L20 36 M52 42 L50 36" stroke="#E7BE62" strokeWidth="2.4" />
                <path d="M10 26 L62 26 C66 26, 70 32, 64 38 L16 38 C10 38, 6 32, 10 26 Z" fill="#9E1B2B" />
                {/* Gift boxes inside sleigh */}
                <rect x="14" y="16" width="12" height="11" rx="2" fill="#2F7D57" />
                <rect x="19" y="16" width="2" height="11" fill="#F5D06F" />
                <rect x="24" y="19" width="10" height="8" rx="2" fill="#F4A5B8" />
                {/* Santa */}
                <circle cx="45" cy="18" r="8" fill="#C1121F" />
                <circle cx="45" cy="10" r="6" fill="#FFE0CC" />
                <path d="M39 11 C41 16, 49 16, 51 11" fill="#FFFFFF" />
                <path d="M39 8 C41 0, 50 1, 52 7 Z" fill="#C1121F" />
                <circle cx="53" cy="7" r="2.2" fill="#FFFFFF" />
                <circle cx="43.5" cy="9.5" r="0.9" fill="#3B2F2F" />
                <circle cx="46.5" cy="9.5" r="0.9" fill="#3B2F2F" />
              </g>
              {/* Trailing sparkles */}
              <circle cx="22" cy="40" r="2.2" fill="#FFE7A3" opacity="0.85" />
              <circle cx="11" cy="36" r="1.5" fill="#FFFFFF" opacity="0.7" />
            </svg>
          </div>

          {/* Bottom-left cute Christmas tree + snowman + gift boxes */}
          <div className="decor-corner-left">
            <svg width="112" height="96" viewBox="0 0 112 96" fill="none">
              {/* Mini Christmas Tree */}
              <rect x="28" y="76" width="8" height="12" rx="2" fill="#8C583A" />
              <polygon points="32,12 12,42 52,42" fill="#35865E" />
              <polygon points="32,26 8,60 56,60" fill="#2B724F" />
              <polygon points="32,42 5,78 59,78" fill="#235E41" />
              <circle cx="32" cy="10" r="4.5" fill="#F5C451" />
              <circle cx="26" cy="36" r="2.5" fill="#F497B0" />
              <circle cx="40" cy="49" r="2.5" fill="#FFE28A" />
              <circle cx="20" cy="64" r="2.5" fill="#FFFFFF" />
              <circle cx="42" cy="69" r="2.5" fill="#E63946" />
              {/* Cute Snowman */}
              <circle cx="76" cy="70" r="14" fill="#FFFFFF" stroke="#DCE8F2" strokeWidth="1.5" />
              <circle cx="76" cy="49" r="10.5" fill="#FFFFFF" stroke="#DCE8F2" strokeWidth="1.5" />
              <rect x="68" y="34" width="16" height="6" rx="2" fill="#3B2F2F" />
              <rect x="65" y="38.5" width="22" height="3" rx="1.5" fill="#9E1B2B" />
              <circle cx="72.5" cy="47.5" r="1.3" fill="#3B2F2F" />
              <circle cx="79.5" cy="47.5" r="1.3" fill="#3B2F2F" />
              <polygon points="76,49.5 84,51 76,52.5" fill="#F58231" />
              <path d="M67 57 Q76 61 85 57" stroke="#C1121F" strokeWidth="3.5" strokeLinecap="round" />
              {/* Gift box */}
              <rect x="46" y="74" width="16" height="14" rx="3" fill="#E86A8C" />
              <rect x="53" y="74" width="2.5" height="14" fill="#FFE8A3" />
              <rect x="46" y="79" width="16" height="2.5" fill="#FFE8A3" />
            </svg>
          </div>
        </>
      )}

      {season === 'new_year' && (
        <>
          <div className="decor-top-left-sway">
            <svg width="78" height="106" viewBox="0 0 78 106" fill="none">
              <line x1="39" y1="0" x2="39" y2="20" stroke="#D9A13B" strokeWidth="2" />
              <ellipse cx="39" cy="44" rx="22" ry="24" fill="#B81D2C" />
              <ellipse cx="39" cy="44" rx="13" ry="24" stroke="#E9B84E" strokeWidth="1.4" />
              <rect x="29" y="18" width="20" height="5" rx="2" fill="#F3C86A" />
              <rect x="29" y="65" width="20" height="5" rx="2" fill="#F3C86A" />
              <path d="M35 70 L33 92 M39 70 L39 96 M43 70 L45 92" stroke="#E86A8C" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </div>

          <div className="decor-corner-left">
            <svg width="106" height="92" viewBox="0 0 106 92" fill="none">
              {/* Cute Lion Dance Head (Bé Lân mini) */}
              <ellipse cx="44" cy="56" rx="25" ry="21" fill="#C92A37" />
              <path d="M22 48 Q44 30 66 48" fill="#F7C95B" />
              <circle cx="35" cy="54" r="5" fill="#FFFFFF" />
              <circle cx="53" cy="54" r="5" fill="#FFFFFF" />
              <circle cx="36" cy="54" r="2.2" fill="#3B2F2F" />
              <circle cx="52" cy="54" r="2.2" fill="#3B2F2F" />
              <circle cx="44" cy="42" r="4.5" fill="#FFF2B2" />
              <path d="M33 65 Q44 72 55 65" stroke="#FFF2B2" strokeWidth="3" strokeLinecap="round" />
              {/* Gift box */}
              <rect x="70" y="62" width="20" height="18" rx="4" fill="#F3C86A" />
              <rect x="78.5" y="62" width="3" height="18" fill="#9E1B2B" />
            </svg>
          </div>
        </>
      )}

      {season === 'spring' && (
        <>
          {/* Blooming cherry blossom branch */}
          <div className="decor-top-left-sway">
            <svg width="150" height="96" viewBox="0 0 150 96" fill="none">
              <path d="M-4 18 Q54 24 114 48" stroke="#8F5E58" strokeWidth="4.5" strokeLinecap="round" />
              <path d="M44 26 Q62 12 82 14" stroke="#8F5E58" strokeWidth="3" strokeLinecap="round" />
              {[
                [26, 22, 10],
                [62, 32, 11],
                [84, 15, 9],
                [108, 46, 10],
                [46, 42, 8],
              ].map(([cx, cy, r], i) => (
                <g key={i} transform={`translate(${cx}, ${cy})`}>
                  <circle cx="0" cy={-r * 0.55} r={r * 0.48} fill="#F9B8C9" />
                  <circle cx={r * 0.52} cy={-r * 0.15} r={r * 0.48} fill="#FDE2E9" />
                  <circle cx={r * 0.34} cy={r * 0.48} r={r * 0.48} fill="#F9B8C9" />
                  <circle cx={-r * 0.34} cy={r * 0.48} r={r * 0.48} fill="#FDE2E9" />
                  <circle cx={-r * 0.52} cy={-r * 0.15} r={r * 0.48} fill="#F9B8C9" />
                  <circle cx="0" cy="0" r={r * 0.25} fill="#F7C95B" />
                </g>
              ))}
            </svg>
          </div>

          {/* Cute Spring Lion Dance + Lucky Red Envelope */}
          <div className="decor-corner-left">
            <svg width="108" height="90" viewBox="0 0 108 90" fill="none">
              <ellipse cx="42" cy="54" rx="23" ry="19" fill="#E85A79" />
              <path d="M22 46 Q42 30 62 46" fill="#FFE08A" />
              <circle cx="34" cy="52" r="4.5" fill="#FFFFFF" />
              <circle cx="50" cy="52" r="4.5" fill="#FFFFFF" />
              <circle cx="34.5" cy="52" r="2" fill="#3B2F2F" />
              <circle cx="49.5" cy="52" r="2" fill="#3B2F2F" />
              <circle cx="42" cy="40" r="4" fill="#FFFFFF" />
              <rect x="70" y="54" width="18" height="24" rx="3" fill="#D62839" />
              <circle cx="79" cy="64" r="3.5" fill="#F7C95B" />
            </svg>
          </div>
        </>
      )}

      {season === 'summer' && (
        <div className="decor-corner-left">
          <svg width="104" height="88" viewBox="0 0 104 88" fill="none">
            <circle cx="34" cy="44" r="16" fill="#FFD166" />
            <circle cx="29.5" cy="42" r="1.6" fill="#3B2F2F" />
            <circle cx="38.5" cy="42" r="1.6" fill="#3B2F2F" />
            <path d="M30 47 Q34 51 38 47" stroke="#3B2F2F" strokeWidth="1.6" strokeLinecap="round" />
            {/* Cute ice cream */}
            <polygon points="72,78 62,54 82,54" fill="#F2B880" />
            <circle cx="72" cy="48" r="11" fill="#F9B8C9" />
            <circle cx="72" cy="36" r="3.5" fill="#E63946" />
          </svg>
        </div>
      )}

      {season === 'autumn' && (
        <div className="decor-corner-left">
          <svg width="108" height="88" viewBox="0 0 108 88" fill="none">
            {/* Warm latte cup + maple leaf */}
            <rect x="20" y="48" width="28" height="24" rx="8" fill="#F5E6DA" stroke="#D9A78C" strokeWidth="1.8" />
            <path d="M48 54 C56 54, 56 66, 48 66" stroke="#D9A78C" strokeWidth="2.5" fill="none" />
            <path d="M29 38 Q32 32 29 26 M38 38 Q41 32 38 26" stroke="#E0A98C" strokeWidth="1.8" strokeLinecap="round" />
            <path d="M76 42 L82 54 L94 56 L84 64 L86 76 L76 70 L66 76 L68 64 L58 56 L70 54 Z" fill="#D97943" />
          </svg>
        </div>
      )}
    </div>
  );
}
