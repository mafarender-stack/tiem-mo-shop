import { Gift, Instagram, MessageCircle, Sparkles } from 'lucide-react';
import type { GiftCombo } from '../types';
import {
  formatPriceRangeOrFixed,
  formatVnd,
  getPriceNoteLabel,
  isFixedPrice,
} from '../utils/instagram';

interface ComboShowcaseSectionProps {
  combos: GiftCombo[];
  shopHandle?: string;
  onOrderComboIg: (combo: GiftCombo) => void;
  onAskComboLive: (combo: GiftCombo) => void;
}

export function ComboShowcaseSection({
  combos,
  shopHandle = '@ain2026_',
  onOrderComboIg,
  onAskComboLive,
}: ComboShowcaseSectionProps) {
  if (!combos || combos.length === 0) return null;

  return (
    <section id="combo-qua" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="section-kicker-pill">
              <Gift size={13} />
              <span>Set Quà &amp; Combo Tuyển Chọn</span>
            </div>
            <h2 className="section-title">Combo / Set quà gợi ý sẵn nhà AIN</h2>
            <p className="section-desc">
              Phối sẵn những cặp món ăn ý nhất từ kệ Hàn — gói hộp nơ kèm thiệp xinh và bill store chính hãng. Chốt nhanh qua Instagram {shopHandle}.
            </p>
          </div>
        </div>

        <div className="combo-grid">
          {combos.map((combo) => {
            const maxSave =
              combo.originalPrice > combo.comboPriceMin
                ? combo.originalPrice - combo.comboPriceMin
                : 0;
            return (
              <article key={combo.id} className="combo-card" data-liquid="" data-tilt="soft" data-reveal="">
                <div className="combo-media-wrap">
                  <img
                    src={combo.imageUrl || combo.products[0]?.image || '/images/prod-gift-box.jpg'}
                    alt={combo.name}
                    loading="lazy"
                  />
                  {combo.badge && <span className="combo-badge">{combo.badge}</span>}
                  {maxSave > 0 && (
                    <span className="combo-save-pill">Tiết kiệm đến {formatVnd(maxSave)}</span>
                  )}
                </div>

                <div className="combo-body">
                  <h3 className="combo-title">{combo.name}</h3>
                  {combo.tagline && <p className="combo-tagline">{combo.tagline}</p>}

                  {combo.products.length > 0 && (
                    <div className="combo-items-list" aria-label="Các món trong combo">
                      {combo.products.map((item) => (
                        <div key={item.id} className="combo-mini-item">
                          <img src={item.image} alt={item.name} />
                          <span>{item.name}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {combo.description && <p className="combo-desc">{combo.description}</p>}

                  <div className="combo-price-block">
                    <div>
                      <div className="combo-price-range">
                        {formatPriceRangeOrFixed(combo.comboPriceMin, combo.comboPriceMin, combo.comboPriceMax)}
                      </div>
                      {combo.originalPrice > combo.comboPriceMax && (
                        <span className="combo-orig-price">
                          Lẻ tham khảo: {formatVnd(combo.originalPrice)}
                        </span>
                      )}
                      <span
                        className={`product-price-note ${
                          isFixedPrice(combo.comboPriceMin, combo.comboPriceMin, combo.comboPriceMax)
                            ? 'is-fixed'
                            : ''
                        }`}
                      >
                        {getPriceNoteLabel(combo.comboPriceMin, combo.comboPriceMin, combo.comboPriceMax, true)}
                      </span>
                    </div>

                    <div className="combo-actions">
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '9px 12px' }}
                        onClick={() => onAskComboLive(combo)}
                        title="Hỏi shop về combo này ngay trên web"
                      >
                        <MessageCircle size={15} />
                        <span>Hỏi shop</span>
                      </button>
                      <button
                        type="button"
                        className="btn-zalo-card"
                        style={{ padding: '9px 14px' }}
                        onClick={() => onOrderComboIg(combo)}
                      >
                        <Instagram size={15} />
                        <span>Đặt combo qua IG</span>
                      </button>
                    </div>
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        <div className="combo-footnote">
          <Sparkles size={13} />
          <span>Có thể thay đổi mùi / màu sắc từng món trong combo khi nhắn trực tiếp với chủ shop nha.</span>
        </div>
      </div>
    </section>
  );
}
