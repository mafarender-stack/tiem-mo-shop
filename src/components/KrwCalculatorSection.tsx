import { useMemo, useRef, useState } from 'react';
import { Calculator, Calendar, ChevronDown, ChevronUp, Instagram, Link2, MessageCircle, Search, Sparkles, Store, X } from 'lucide-react';
import type { ShopInfo } from '../types';
import { formatVnd } from '../utils/instagram';
import { MacOSSegmentedControl } from './MacOSSegmentedControl';
import { RollingPrice } from './RollingPrice';

interface KrwCalculatorSectionProps {
  shop: ShopInfo;
  onSendQuoteToIg: (quoteMessage: string) => void;
  onAskQuoteInChat: (quoteSummary: string) => void;
}

interface UrlInspectResult {
  storeName: string;
  title?: string;
  productCode?: string;
  priceKrw?: number;
  originalPrice?: number;
  originalCurrency?: string;
  priceConverted?: boolean;
  priceUsd?: number;
  originalPriceUsd?: number;
  discountRate?: number;
  priceConvertedFromUsd?: boolean;
  usdToKrwRate?: number;
  imageUrl?: string;
  fetchedMeta?: boolean;
  note: string;
}

function cleanProductTitleSuffix(raw: string): string {
  return String(raw || '')
    .replace(/\s*(?:\||-)\s*(?:OLIVE YOUNG Global|OLIVE YOUNG|MUSINSA|DAISO KOREA|MARDI MERCREDI|29CM|ARTBOX|TAMBURINS|W CONCEPT).*$/i, '')
    .trim();
}

function formatOrigBadge(info: UrlInspectResult): string {
  const krwStr = `₩${Number(info.priceKrw).toLocaleString('en-US')} KRW · Đã tự điền giá`;
  const orig = Number(info.originalPrice || 0);
  const curr = String(info.originalCurrency || '').toUpperCase();
  if (info.priceConverted && orig > 0 && curr) {
    if (curr === 'VND') return `${Math.round(orig).toLocaleString('vi-VN')}₫ ≈ ${krwStr}`;
    if (curr === 'USD') return `US$${orig.toFixed(2)} ≈ ${krwStr}`;
    return `${orig.toLocaleString('en-US')} ${curr} ≈ ${krwStr}`;
  }
  if (info.priceConvertedFromUsd && info.priceUsd) {
    return `US$${info.priceUsd.toFixed(2)} ≈ ${krwStr}`;
  }
  return krwStr;
}

const KRW_PRESETS = [5000, 12000, 25000, 45000, 89000];
const STORE_CHOICES = ['Olive Young', 'Daiso Korea', 'Musinsa', 'Lotte Mart', 'ARTBOX', 'Tamburins'];

const KOREA_STORE_GROUPS: Array<{ group: string; stores: string[] }> = [
  {
    group: 'Mỹ phẩm & Skincare',
    stores: [
      'Olive Young',
      'Anua',
      'Round Lab',
      'Torriden',
      'Rom&nd',
      'fwee Korea',
      'hince',
      'dasique',
      'CLIO',
      'Innisfree',
      'Laneige',
      'Beauty of Joseon',
      'SKIN1004',
      'COSRX',
      'TIRTIR',
      'Biodance',
      'medicube',
      'Amore Mall',
      'CHICOR',
      'Mediheal',
    ],
  },
  {
    group: 'Thời trang & Phụ kiện',
    stores: [
      'Musinsa',
      'Mardi Mercredi',
      'Matin Kim',
      'EMIS Korea',
      'SPAO Korea',
      '29CM',
      'W Concept',
      'Gentle Monster',
      'MLB Korea',
      'Stand Oil',
      'Marithé',
      'CARLYN',
      'Covernat',
    ],
  },
  {
    group: 'Sàn TMĐT & Siêu thị',
    stores: [
      'Daiso Korea',
      'Lotte Mart',
      'Lotte ON',
      'Coupang',
      'Naver Store',
      'Gmarket',
      'SSG.COM',
      '11st Korea',
      'Market Kurly',
      'KREAM',
    ],
  },
  {
    group: 'K-Pop, Quà & Lifestyle',
    stores: ['ARTBOX', 'Tamburins', 'Weverse Shop', 'Ktown4u', 'Kakao Friends', 'LINE Friends', 'StyleKorean'],
  },
];

const KOREA_SALE_CALENDAR = [
  { month: 'Tháng 3 / 6 / 9 / 12', event: 'Olive Young Big Sale (OlYoung Day)', tip: 'Giảm sâu mask, son tint, serum — chốt sớm trước Chủ nhật' },
  { month: 'Tháng 9 – 10', event: 'Chuseok (Tết Trung Thu Hàn)', tip: 'Nhiều set quà hộp cao cấp từ Sulwhasoo, Lotte Mart, snack mật ong' },
  { month: 'Tháng 11', event: 'Black Friday · Musinsa / SPAO', tip: 'Áo khoác, cardigan, phụ kiện giảm 30–60%' },
  { month: 'Tháng 12 – 01', event: 'Mùa Giáng Sinh & Năm Mới', tip: 'Nến thơm, đồ trang trí, thiệp & phiên bản giới hạn Holiday' },
];

function detectStoreFromUrl(rawUrl: string): string | null {
  const low = rawUrl.toLowerCase();
  if (low.includes('oliveyoung')) return 'Olive Young';
  if (low.includes('musinsa')) return 'Musinsa';
  if (low.includes('daiso')) return 'Daiso Korea';
  if (low.includes('lotteon')) return 'Lotte ON';
  if (low.includes('lotte')) return 'Lotte Mart';
  if (low.includes('artbox') || low.includes('poom.co.kr')) return 'ARTBOX';
  if (low.includes('tamburins')) return 'Tamburins';
  if (low.includes('gentlemonster')) return 'Gentle Monster';
  if (low.includes('coupang')) return 'Coupang';
  if (low.includes('naver.com')) return 'Naver Store';
  if (low.includes('29cm')) return '29CM';
  if (low.includes('wconcept')) return 'W Concept';
  if (low.includes('weverse')) return 'Weverse Shop';
  if (low.includes('ktown4u')) return 'Ktown4u';
  if (low.includes('spao')) return 'SPAO Korea';
  if (low.includes('mardimercredi')) return 'Mardi Mercredi';
  if (low.includes('matinkim')) return 'Matin Kim';
  if (low.includes('emis.kr')) return 'EMIS Korea';
  if (low.includes('fwee.kr')) return 'fwee Korea';
  if (low.includes('amoremall')) return 'Amore Mall';
  if (low.includes('beautyofjoseon')) return 'Beauty of Joseon';
  if (low.includes('skin1004')) return 'SKIN1004';
  if (low.includes('cosrx')) return 'COSRX';
  if (low.includes('tirtir')) return 'TIRTIR';
  if (low.includes('mixsoon')) return 'mixsoon';
  if (low.includes('numbuzin')) return 'numbuzin';
  if (low.includes('medicube')) return 'medicube';
  if (low.includes('anua.us') || low.includes('anua.kr')) return 'Anua';
  if (low.includes('roundlab')) return 'Round Lab';
  return null;
}

export function KrwCalculatorSection({
  shop,
  onSendQuoteToIg,
  onAskQuoteInChat,
}: KrwCalculatorSectionProps) {
  const [krwAmount, setKrwAmount] = useState<string>('25000');
  const [qty, setQty] = useState<number>(1);
  const [storeName, setStoreName] = useState<string>('Olive Young');
  const [itemName, setItemName] = useState<string>('');
  const [koreaUrl, setKoreaUrl] = useState<string>('');
  const [inspectingUrl, setInspectingUrl] = useState<boolean>(false);
  const [inspectInfo, setInspectInfo] = useState<UrlInspectResult | null>(null);
  const [inspectErr, setInspectErr] = useState<string>('');
  const [showCalendar, setShowCalendar] = useState<boolean>(false);
  const [showStorePicker, setShowStorePicker] = useState<boolean>(false);
  const [storeSearch, setStoreSearch] = useState<string>('');
  const [customStoreInput, setCustomStoreInput] = useState<string>('');
  const lastInspectedRef = useRef<string>('');

  const filteredStoreGroups = useMemo(() => {
    const q = storeSearch.trim().toLowerCase();
    if (!q) return KOREA_STORE_GROUPS;
    return KOREA_STORE_GROUPS.map((g) => ({
      ...g,
      stores: g.stores.filter((st) => st.toLowerCase().includes(q)),
    })).filter((g) => g.stores.length > 0);
  }, [storeSearch]);

  const totalCatalogStores = useMemo(
    () => KOREA_STORE_GROUPS.reduce((sum, g) => sum + g.stores.length, 0),
    [],
  );

  const krwRate = Number(shop.krwRate) > 0 ? Number(shop.krwRate) : 19.5;
  const pickFeePercent = Number(shop.pickFeePercent ?? 10);
  const pickFixedFee = Number(shop.pickFixedFee ?? 25000);

  const calc = useMemo(() => {
    const cleanKrw = Math.max(0, Number(String(krwAmount).replace(/[^\d.]/g, '')) || 0);
    const totalKrw = cleanKrw * qty;
    const baseVnd = totalKrw * krwRate;
    const serviceFee = baseVnd * (pickFeePercent / 100) + (totalKrw > 0 ? pickFixedFee * qty : 0);
    const estTotal = Math.round((baseVnd + serviceFee) / 1000) * 1000;
    const estMin = Math.max(0, Math.round((estTotal * 0.95) / 5000) * 5000);
    const estMax = Math.max(estMin, Math.round((estTotal * 1.07) / 5000) * 5000);
    return {
      cleanKrw,
      totalKrw,
      baseVnd: Math.round(baseVnd),
      serviceFee: Math.round(serviceFee),
      estTotal,
      estMin,
      estMax,
    };
  }, [krwAmount, qty, krwRate, pickFeePercent, pickFixedFee]);

  function buildQuoteText(): string {
    const label = itemName.trim() || `Món pick tại ${storeName}`;
    return [
      `Chào ${shop.name} (${shop.handle || '@ain2026_'}), mình vừa nhẩm giá mua hộ đồ Hàn trên web:`,
      `- Món cần pick: ${label} (${storeName})`,
      ...(koreaUrl.trim() ? [`- Link sản phẩm Hàn: ${koreaUrl.trim()}`] : []),
      `- Giá store tham khảo: ${calc.cleanKrw.toLocaleString('ko-KR')} KRW × ${qty} = ${calc.totalKrw.toLocaleString('ko-KR')} KRW`,
      `- Khoảng giá VND ước tính: ~${formatVnd(calc.estMin)} – ${formatVnd(calc.estMax)} (*Giá mang tính chất tham khảo)`,
      `Nhờ shop kiểm tra tồn kho & báo giá chốt bill kèm cân nặng nhé!`,
    ].join('\n');
  }

  async function inspectKoreanUrl(targetUrl: string, force = false) {
    const clean = targetUrl.trim();
    if (!clean || !/^https:\/\//i.test(clean)) {
      if (force) setInspectErr('Vui lòng dán đúng link sản phẩm Hàn bắt đầu bằng https://');
      return;
    }
    if (!force && lastInspectedRef.current === clean) return;
    lastInspectedRef.current = clean;
    setInspectingUrl(true);
    setInspectErr('');
    try {
      const resp = await fetch('/api/krw/inspect-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: clean }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        setInspectInfo(null);
        setInspectErr(data.error || 'Chưa nhận diện được link store này.');
        return;
      }
      setInspectInfo(data);
      if (data.storeName) setStoreName(data.storeName);
      if (data.priceKrw && Number(data.priceKrw) > 0) {
        setKrwAmount(String(data.priceKrw));
      } else {
        setKrwAmount('');
      }
      const cleanTitle = cleanProductTitleSuffix(data.title || '');
      if (cleanTitle) {
        setItemName(cleanTitle);
      } else if (data.productCode) {
        setItemName(`${data.storeName} (${data.productCode})`);
      } else {
        setItemName('');
      }
    } catch {
      setInspectErr('Không kết nối được máy chủ nhận diện link lúc này.');
    } finally {
      setInspectingUrl(false);
    }
  }

  function handleUrlChange(val: string) {
    setKoreaUrl(val);
    setInspectErr('');
    if (!val.trim()) {
      setInspectInfo(null);
      lastInspectedRef.current = '';
      return;
    }
    const detected = detectStoreFromUrl(val);
    if (detected) setStoreName(detected);
  }

  return (
    <section id="tinh-gia-han" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <div className="section-kicker-pill">
              <Calculator size={13} />
              <span>Công cụ nhẩm giá Pick đồ Hàn tự động</span>
            </div>
            <h2 className="section-title">Máy tính giá Order / Pick đồ Hàn (KRW → VND)</h2>
            <p className="section-desc">
              Thấy món xinh trên Olive Young, Musinsa hay Daiso Hàn? Nhập giá tiền Won để xem ngay khoảng giá VND tham khảo trước khi nhắn chốt với {shop.handle || '@ain2026_'}.
            </p>
          </div>
        </div>

        <div className="krw-calc-card" data-liquid="" data-reveal="">
          <div className="krw-calc-form">
            <div>
              <span className="studio-field-label">Chọn store chính hãng tại Hàn (hoặc bấm Shop khác)</span>
              <div className="macos-calc-stores-row">
                <MacOSSegmentedControl
                  size="sm"
                  ariaLabel="Chọn store chính hãng tại Hàn"
                  activeId={STORE_CHOICES.includes(storeName) ? storeName : ''}
                  onChange={(st) => setStoreName(st)}
                  options={STORE_CHOICES.map((st) => ({ id: st, label: st }))}
                />
                {!STORE_CHOICES.includes(storeName) && storeName && (
                  <span className="studio-chip active">{storeName}</span>
                )}
                <button
                  type="button"
                  className={`studio-chip ${showStorePicker ? 'active' : ''}`}
                  onClick={() => setShowStorePicker((v) => !v)}
                  aria-expanded={showStorePicker}
                >
                  <Store size={12} style={{ marginRight: '4px', verticalAlign: '-1px' }} />
                  <span>{showStorePicker ? 'Thu gọn danh sách' : `+ Shop khác (${totalCatalogStores}+ hãng)`}</span>
                </button>
              </div>

              {showStorePicker && (
                <div className="krw-store-drawer">
                  <div className="krw-store-drawer-top">
                    <input
                      type="text"
                      className="chat-input"
                      placeholder="Tìm nhanh trong 40+ shop Hàn (vd: Anua, Mardi, Coupang...)"
                      value={storeSearch}
                      onChange={(e) => setStoreSearch(e.target.value)}
                    />
                    <div style={{ display: 'flex', gap: '6px', flex: '1 1 220px' }}>
                      <input
                        type="text"
                        className="chat-input"
                        placeholder="Hoặc tự gõ tên shop khác..."
                        value={customStoreInput}
                        onChange={(e) => setCustomStoreInput(e.target.value)}
                      />
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '7px 11px', fontSize: '12px', whiteSpace: 'nowrap' }}
                        disabled={!customStoreInput.trim()}
                        onClick={() => {
                          const v = customStoreInput.trim();
                          if (!v) return;
                          setStoreName(v);
                          setCustomStoreInput('');
                          setShowStorePicker(false);
                        }}
                      >
                        Chọn
                      </button>
                    </div>
                    <button
                      type="button"
                      className="btn-pick-card"
                      style={{ padding: '7px 9px' }}
                      aria-label="Đóng danh sách shop"
                      onClick={() => setShowStorePicker(false)}
                    >
                      <X size={14} />
                    </button>
                  </div>

                  {filteredStoreGroups.map((g) => (
                    <div key={g.group} className="krw-store-group">
                      <div className="krw-store-group-title">{g.group}</div>
                      <div className="studio-chips">
                        {g.stores.map((st) => (
                          <button
                            key={st}
                            type="button"
                            className={`studio-chip ${storeName === st ? 'active' : ''}`}
                            onClick={() => {
                              setStoreName(st);
                              setShowStorePicker(false);
                            }}
                          >
                            {st}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                  {filteredStoreGroups.length === 0 && (
                    <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                      Không thấy shop khớp "{storeSearch}" — bạn có thể gõ thẳng vào ô "Hoặc tự gõ tên shop khác..." ở trên nhé!
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="krw-inputs-row">
              <label className="krw-input-label">
                <span>Giá trên tag / web Hàn (KRW)</span>
                <input
                  type="number"
                  min={0}
                  step={500}
                  className="chat-input"
                  value={krwAmount}
                  onChange={(e) => setKrwAmount(e.target.value)}
                  placeholder="Ví dụ: 25000"
                />
              </label>

              <label className="krw-input-label" style={{ maxWidth: '130px' }}>
                <span>Số lượng</span>
                <input
                  type="number"
                  min={1}
                  max={50}
                  className="chat-input"
                  value={qty}
                  onChange={(e) => setQty(Math.max(1, Math.min(50, Number(e.target.value) || 1)))}
                />
              </label>
            </div>

            <MacOSSegmentedControl
              size="sm"
              ariaLabel="Chọn nhanh mức giá Won"
              activeId={KRW_PRESETS.some((p) => String(p) === krwAmount.trim()) ? krwAmount.trim() : ''}
              onChange={(val) => setKrwAmount(val)}
              options={KRW_PRESETS.map((preset) => ({
                id: String(preset),
                label: `₩${preset.toLocaleString('en-US')}`,
              }))}
            />

            <label className="krw-input-label">
              <span>Tên món hoặc mô tả ngắn (tùy chọn — giúp shop check nhanh hơn)</span>
              <input
                type="text"
                className="chat-input"
                value={itemName}
                onChange={(e) => setItemName(e.target.value)}
                placeholder="Ví dụ: Son Romand #25 / Kem chống nắng Round Lab..."
              />
            </label>

            <div className="krw-input-label">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: '5px' }}>
                <Link2 size={13} />
                <span>Dán link sản phẩm Hàn (tự nhận diện store, mã SP &amp; đọc tên/giá nếu web mở)</span>
              </span>
              <div className="krw-url-row">
                <input
                  type="url"
                  className="chat-input"
                  value={koreaUrl}
                  onChange={(e) => handleUrlChange(e.target.value)}
                  onPaste={(e) => {
                    const pasted = e.clipboardData?.getData('text') || '';
                    if (pasted.trim()) setTimeout(() => inspectKoreanUrl(pasted, true), 40);
                  }}
                  onBlur={() => {
                    if (koreaUrl.trim()) inspectKoreanUrl(koreaUrl);
                  }}
                  placeholder="Dán bất kỳ link shop Hàn / quốc tế nào (Olive Young, Anua, Musinsa, Daiso, Mardi...)"
                />
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ padding: '8px 12px', fontSize: '12.5px', whiteSpace: 'nowrap' }}
                  disabled={inspectingUrl || !koreaUrl.trim()}
                  onClick={() => inspectKoreanUrl(koreaUrl, true)}
                >
                  <Search size={13} />
                  <span>{inspectingUrl ? 'Đang quét...' : 'Nhận diện link'}</span>
                </button>
              </div>
              {inspectErr && (
                <div style={{ fontSize: '12px', color: 'var(--ain-burgundy)', marginTop: '4px', fontWeight: 500 }}>
                  {inspectErr}
                </div>
              )}
              {inspectInfo && (
                <div className="krw-detect-banner">
                  {inspectInfo.imageUrl && (
                    <img src={inspectInfo.imageUrl} alt={inspectInfo.title || inspectInfo.storeName} className="krw-detect-thumb" />
                  )}
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px' }}>
                      <span style={{ fontWeight: 700, fontSize: '12.5px', color: 'var(--ain-burgundy)' }}>
                        {inspectInfo.storeName}
                        {inspectInfo.productCode ? ` · Mã SP: ${inspectInfo.productCode}` : ''}
                      </span>
                      {Number(inspectInfo.priceKrw) > 0 ? (
                        <span className="krw-price-pill">
                          {formatOrigBadge(inspectInfo)}
                        </span>
                      ) : (
                        <span className="krw-price-pill is-manual">
                          Chưa lấy được giá tự động · Nhập giá Won ở ô trên
                        </span>
                      )}
                    </div>
                    {inspectInfo.title && (
                      <div style={{ fontSize: '12.2px', fontWeight: 600, marginTop: '3px' }}>
                        {inspectInfo.title}
                      </div>
                    )}
                    <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)', marginTop: '2px' }}>
                      {inspectInfo.note}
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="krw-calc-result">
            <div className="krw-result-top">
              <span className="krw-result-kicker">Ước tính về tay tham khảo</span>
              <div className="krw-result-range">
                {calc.totalKrw > 0 ? (
                  <>
                    <RollingPrice value={calc.estMin} prefix="~" /> – <RollingPrice value={calc.estMax} />
                  </>
                ) : (
                  'Nhập giá Won để tính'
                )}
              </div>
              <span className="product-price-note">*Giá mang tính chất tham khảo (chưa gồm cân nặng đặc biệt nếu hàng cồng kềnh)</span>
            </div>

            <div className="krw-breakdown">
              <div>
                <span>Tỷ giá áp dụng:</span>
                <strong>1 KRW = {krwRate.toLocaleString('vi-VN')}đ</strong>
              </div>
              <div>
                <span>Tiền hàng quy đổi ({calc.totalKrw.toLocaleString('en-US')} KRW):</span>
                <strong><RollingPrice value={calc.baseVnd} /></strong>
              </div>
              <div>
                <span>Công pick &amp; xử lý bill ({pickFeePercent}% + {formatVnd(pickFixedFee)}/món):</span>
                <strong><RollingPrice value={calc.serviceFee} /></strong>
              </div>
            </div>

            <div className="krw-result-actions">
              <button
                type="button"
                className="btn-pick-card"
                disabled={calc.totalKrw <= 0}
                onClick={() =>
                  onAskQuoteInChat(
                    `Mình muốn hỏi pick ${itemName.trim() || storeName} giá ${calc.totalKrw.toLocaleString('en-US')} KRW (tạm tính ~${formatVnd(calc.estMin)}–${formatVnd(calc.estMax)}), shop check giúp mình nha!`,
                  )
                }
              >
                <MessageCircle size={15} />
                <span>Hỏi qua Chat Shop</span>
              </button>
              <button
                type="button"
                className="btn-zalo-card"
                disabled={calc.totalKrw <= 0}
                onClick={() => onSendQuoteToIg(buildQuoteText())}
              >
                <Instagram size={15} />
                <span>Gửi báo giá sang Instagram</span>
              </button>
            </div>

            <div className="krw-trust-mini">
              <Sparkles size={13} />
              <span>Chụp bill store tại Hàn · Đóng hàng Thứ 2 hàng tuần · Về sau 7–14 ngày</span>
            </div>
          </div>
        </div>

        <div className="sale-calendar-box">
          <button
            type="button"
            className="sale-calendar-toggle"
            onClick={() => setShowCalendar((v) => !v)}
            aria-expanded={showCalendar}
          >
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px' }}>
              <Calendar size={15} />
              <strong>Lịch săn Sale lớn tại Hàn Quốc (Korea Sale Calendar)</strong>
            </span>
            {showCalendar ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
          </button>
          {showCalendar && (
            <div className="sale-calendar-grid">
              {KOREA_SALE_CALENDAR.map((row) => (
                <div key={row.event} className="sale-calendar-item">
                  <span className="sale-calendar-month">{row.month}</span>
                  <strong>{row.event}</strong>
                  <p>{row.tip}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
