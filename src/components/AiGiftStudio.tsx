import { useState } from 'react';
import { ClipboardList, Instagram, Sparkles, Store } from 'lucide-react';
import type { AiStatusResponse, InquiryItem, Product } from '../types';
import { tryBrowserKeylessAiRecommendJson } from '../utils/browserFreeAi';
import { formatVnd } from '../utils/instagram';

interface AiGiftStudioProps {
  shopName?: string;
  shopHandle?: string;
  aiStatus?: AiStatusResponse | null;
  products?: Product[];
  cartItems?: InquiryItem[];
  onSendComboToZalo: (products: Product[], draftMessage: string) => void;
  onPrefillOrderForm?: (productSummary: string) => void;
  onInspectProduct: (product: Product) => void;
}

const RECIPIENTS = ['Bạn gái / Người yêu', 'Bạn thân', 'Gia đình', 'Tự thưởng bản thân'];
const BUDGETS = ['Dưới 200k', '200k – 400k', '400k – 700k', 'Trên 700k'];
const STYLES = [
  'Ngọt ngào dễ thương',
  'Trendy chuẩn Hàn',
  'Tối giản thanh lịch',
  'Thiết thực dùng hằng ngày',
];
const GIFT_CATEGORIES: Array<{ id: string; label: string }> = [
  { id: 'snack', label: 'Đồ ăn vặt' },
  { id: 'cosmetic', label: 'Mỹ phẩm' },
  { id: 'decor', label: 'Đồ trang trí' },
  { id: 'souvenir', label: 'Đồ lưu niệm' },
  { id: 'fashion', label: 'Quần áo' },
  { id: 'other', label: 'Khác' },
];
const QUICK_DESCRIPTIONS = [
  'Thích đồ ăn vặt Hàn & son dưỡng nhẹ môi',
  'Decor góc bàn học tông pastel xinh xắn',
  'Áo hoặc khăn choàng ấm áp dịp Noel',
];

interface RecommendResult {
  products: Product[];
  totalPrice: number;
  totalMin?: number;
  totalMax?: number;
  analysis?: string;
  reply: string;
  giftNote: string;
  zaloDraft: string;
  provider_name: string;
  model: string;
}

function formatPriceShort(amount: number): string {
  return `${Math.round(amount || 0).toLocaleString('vi-VN')}đ`;
}

export function AiGiftStudio({
  shopName = 'AIN',
  shopHandle = '@ain2026_',
  products = [],
  cartItems = [],
  onSendComboToZalo,
  onPrefillOrderForm,
  onInspectProduct,
}: AiGiftStudioProps) {
  const [recipient, setRecipient] = useState(RECIPIENTS[0]);
  const [budget, setBudget] = useState(BUDGETS[1]);
  const [style, setStyle] = useState(STYLES[0]);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<RecommendResult | null>(null);

  function toggleCategory(catId: string) {
    setSelectedCategories((prev) =>
      prev.includes(catId) ? prev.filter((c) => c !== catId) : [...prev, catId],
    );
  }

  async function handleRecommend() {
    setLoading(true);
    setError('');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 24_000);
    try {
      const resp = await fetch('/api/ai/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          recipient,
          budget,
          style,
          categories: selectedCategories,
          description,
          cartItems: cartItems.map((i) => ({
            id: i.product.id,
            name: i.product.name,
            category: i.product.category,
            price: i.product.price,
            quantity: i.quantity,
          })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Chưa tạo được gợi ý lúc này.');
      }
      let finalData = data;
      if (data.provider === 'tiemmo_local_rag' && products.length > 0 && description.trim()) {
        const forceOffTopic =
          data.mode === 'advice_only' &&
          Array.isArray(data.products) &&
          data.products.length === 0;
        const browserRec = await tryBrowserKeylessAiRecommendJson({
          recipient,
          budget,
          style,
          categories: selectedCategories,
          description,
          products,
          cartItems,
          shopName,
          forceOffTopic,
        });
        if (browserRec) {
          finalData = browserRec;
        }
      }
      setResult(finalData);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setError('Trợ lý phản hồi hơi chậm, bạn bấm thử lại giúp AIN nha.');
      } else {
        setError(err instanceof Error ? err.message : 'Có lỗi nhỏ, bạn thử lại nha.');
      }
    } finally {
      clearTimeout(timer);
      setLoading(false);
    }
  }

  return (
    <section id="goi-y-ai" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <h2 className="section-title">Nhờ AI nhà {shopName} phân tích &amp; phối quà theo gu</h2>
            <p className="section-desc">
              Chọn mặt hàng quan tâm (đồ ăn vặt, mỹ phẩm, đồ trang trí, đồ lưu niệm, quần áo...)
              hoặc mô tả chi tiết để trợ lý AIN phân tích từ kho sản phẩm thật đúng ngân sách bạn đặt.
            </p>
          </div>
        </div>

        <div className="ai-studio-card">
          <div className="studio-form">
            <div>
              <span className="studio-field-label">Mặt hàng bạn quan tâm (chọn nhiều hoặc bỏ trống)</span>
              <div className="studio-chips">
                {GIFT_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    className={`studio-chip ${selectedCategories.includes(cat.id) ? 'active' : ''}`}
                    onClick={() => toggleCategory(cat.id)}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="studio-field-label">Bạn tặng ai nè?</span>
              <div className="studio-chips">
                {RECIPIENTS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={`studio-chip ${recipient === item ? 'active' : ''}`}
                    onClick={() => setRecipient(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="studio-field-label">Ngân sách dự kiến (tính chuẩn theo tổng món)</span>
              <div className="studio-chips">
                {BUDGETS.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={`studio-chip ${budget === item ? 'active' : ''}`}
                    onClick={() => setBudget(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <span className="studio-field-label">Phong cách món quà</span>
              <div className="studio-chips">
                {STYLES.map((item) => (
                  <button
                    key={item}
                    type="button"
                    className={`studio-chip ${style === item ? 'active' : ''}`}
                    onClick={() => setStyle(item)}
                  >
                    {item}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="gift-note-input" className="studio-field-label">
                Mô tả cho AI phân tích (sở thích, màu sắc, loại da, size, hoặc hỏi về giỏ hàng...)
              </label>
              {cartItems.length > 0 && (
                <div
                  style={{
                    marginBottom: '8px',
                    padding: '7px 10px',
                    borderRadius: '10px',
                    border: '1px solid #f0c2ca',
                    background: '#fff6f8',
                    fontSize: '12.5px',
                    color: 'var(--ain-burgundy)',
                    fontWeight: 600,
                  }}
                >
                  🛍️ AI đang nhìn thấy {cartItems.reduce((s, i) => s + i.quantity, 0)} món trong giỏ (~
                  {formatVnd(cartItems.reduce((s, i) => s + i.product.price * i.quantity, 0))})
                </div>
              )}
              <div className="quick-msg-chips" style={{ marginBottom: '8px' }}>
                {cartItems.length > 0 && (
                  <button
                    type="button"
                    className="quick-msg-chip"
                    onClick={() => setDescription('Nhìn giỏ hàng của mình & gợi ý phối thêm món cho hợp')}
                  >
                    + Nhìn giỏ hàng &amp; phối thêm món
                  </button>
                )}
                {QUICK_DESCRIPTIONS.map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="quick-msg-chip"
                    onClick={() => setDescription(q)}
                  >
                    + {q}
                  </button>
                ))}
              </div>
              <textarea
                id="gift-note-input"
                className="studio-textarea"
                placeholder="Ví dụ: Bạn mình thích đồ ăn vặt ngọt nhẹ, hay dùng son tint hồng đào hoặc muốn tìm áo cardigan kem size M..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <button
              type="button"
              className="btn-primary"
              onClick={handleRecommend}
              disabled={loading}
              style={{ alignSelf: 'flex-start' }}
            >
              <Sparkles size={16} />
              <span>{loading ? 'AI đang phân tích & chọn đồ...' : `Nhờ AI ${shopName} chọn giúp`}</span>
            </button>
          </div>

          <div className="studio-result">
            {error && <p style={{ margin: 0, color: '#b43c5c', fontSize: '13.5px' }}>{error}</p>}

            {!result && !error && (
              <div style={{ color: 'var(--ink-muted)', fontSize: '14px', lineHeight: 1.65 }}>
                <p style={{ margin: '0 0 10px', fontWeight: 600, color: 'var(--ink-cocoa)' }}>
                  Góc AI phân tích &amp; phối quà sẵn sàng
                </p>
                <p style={{ margin: 0 }}>
                  Bạn chọn nhóm mặt hàng (*Đồ ăn vặt, Mỹ phẩm, Đồ trang trí, Đồ lưu niệm, Quần áo,
                  Khác*), đặt ngân sách và viết mô tả gu người nhận — AI sẽ phân tích đúng nhu cầu
                  và không chọn vượt ngân sách bạn đặt.
                </p>
              </div>
            )}

            {result && (
              <>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '10px',
                    flexWrap: 'wrap',
                  }}
                >
                  <strong style={{ fontFamily: 'var(--font-display)', fontSize: '17px' }}>
                    Gợi ý dành riêng cho bạn
                  </strong>
                </div>

                {result.analysis && (
                  <div className="studio-analysis-box">
                    <strong>Phân tích nhu cầu từ trợ lý AIN:</strong> {result.analysis}
                  </div>
                )}

                <p style={{ margin: 0, fontSize: '14px', color: 'var(--ink-muted)' }}>
                  {result.reply}
                </p>

                {result.products.length > 0 ? (
                  <>
                    <div className="studio-picked-list">
                      {result.products.map((p) => (
                        <div
                          key={p.id}
                          className="studio-picked-item"
                          style={{ cursor: 'pointer' }}
                          onClick={() => onInspectProduct(p)}
                        >
                          {p.isCustomPick ? (
                            <div className="custom-pick-thumb" aria-hidden="true">
                              <Store size={18} />
                              <span>AIN PICK HÀN</span>
                            </div>
                          ) : (
                            <img src={p.image} alt={p.name} />
                          )}
                          <div style={{ flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 600, fontSize: '14px' }}>{p.name}</span>
                              {p.isCustomPick && (
                                <span className="custom-pick-badge">Pick theo yêu cầu</span>
                              )}
                            </div>
                            <div style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                              ~{formatPriceShort(p.priceMin || p.price)} –{' '}
                              {formatPriceShort(p.priceMax || p.price)} / {p.unit}
                            </div>
                            {p.isCustomPick && p.customStoreName && (
                              <div style={{ fontSize: '11.5px', color: 'var(--ain-burgundy)', marginTop: '2px' }}>
                                Nơi pick tại Hàn: {p.customStoreName}
                              </div>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {result.products.some((p) => !p.isCustomPick) && (
                      <div className="illus-inline-note">
                        ✨ Hình ảnh sản phẩm mang tính chất minh họa — AIN gửi ảnh thật kèm bill khi chốt đơn nha!
                      </div>
                    )}

                    {result.giftNote && (
                      <div className="studio-gift-note">
                        <strong>Lời chúc gợi ý:</strong> “{result.giftNote}”
                      </div>
                    )}

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '12px',
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '15.5px' }}>
                          Tổng tạm tính: {formatPriceShort(result.totalPrice)}
                        </div>
                        <span className="product-price-note">*Giá mang tính chất tham khảo</span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                        {onPrefillOrderForm && (
                          <button
                            type="button"
                            className="btn-pick-card"
                            style={{ padding: '10px 14px' }}
                            onClick={() =>
                              onPrefillOrderForm(result.products.map((p) => p.name).join(' + '))
                            }
                          >
                            <ClipboardList size={15} />
                            <span>Soạn đơn gửi IG</span>
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn-zalo-card"
                          style={{ padding: '11px 16px' }}
                          onClick={() => onSendComboToZalo(result.products, result.zaloDraft)}
                        >
                          <Instagram size={16} />
                          <span>
                            {result.products.some((p) => p.isCustomPick)
                              ? 'Gửi yêu cầu pick sang Instagram'
                              : 'Gửi combo này sang Instagram'}
                          </span>
                        </button>
                      </div>
                    </div>
                  </>
                ) : (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap', marginTop: '6px' }}>
                    {onPrefillOrderForm && (
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '10px 14px' }}
                        onClick={() => onPrefillOrderForm(description.trim())}
                      >
                        <ClipboardList size={15} />
                        <span>Soạn đơn gửi IG</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-zalo-card"
                      style={{ padding: '11px 16px' }}
                      onClick={() => onSendComboToZalo([], result.zaloDraft)}
                    >
                      <Instagram size={16} />
                      <span>Nhắn Instagram {shopHandle} hỏi thêm</span>
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
