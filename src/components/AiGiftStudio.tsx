import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ClipboardList, Copy, Instagram, ShieldCheck, ShoppingBag, Sparkles, Store, X } from 'lucide-react';
import type { AiStatusResponse, AiVisualImage, InquiryItem, Product } from '../types';
import { tryBrowserKeylessAiRecommendJson } from '../utils/browserFreeAi';
import { MacOSSegmentedControl } from './MacOSSegmentedControl';
import {
  copyTextSafely,
  formatPriceRangeOrFixed,
  formatVnd,
  isFixedPrice,
} from '../utils/instagram';

interface AiGiftStudioProps {
  shopName?: string;
  shopHandle?: string;
  aiStatus?: AiStatusResponse | null;
  products?: Product[];
  cartItems?: InquiryItem[];
  isAdmin?: boolean;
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
  'Decor góc bàn học tông pastel, cho xem ảnh gợi ý',
  'Thích đồ ăn vặt Hàn & son dưỡng nhẹ môi',
  'Áo hoặc khăn choàng ấm áp dịp Noel',
];
const ADMIN_QUICK_DESCRIPTIONS = [
  'Gợi ý combo quà 300k để đăng bài Instagram',
  'Viết mẫu tin nhắn trả lời khách hỏi hàng pick Hàn về mấy ngày',
  'Tóm tắt nhanh tình trạng kho & tin nhắn khách đang chờ',
];

interface RecommendResult {
  role?: 'admin' | 'user';
  roleLabel?: string;
  mode?: string;
  products: Product[];
  totalPrice: number;
  totalMin?: number;
  totalMax?: number;
  analysis?: string;
  reply: string;
  giftNote: string;
  visualImages?: AiVisualImage[];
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
  isAdmin = false,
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
  const [copiedAdminText, setCopiedAdminText] = useState(false);
  const [lightboxImage, setLightboxImage] = useState<AiVisualImage | null>(null);

  useEffect(() => {
    setResult(null);
    setError('');
    setCopiedAdminText(false);
    setLightboxImage(null);
  }, [isAdmin]);

  useEffect(() => {
    if (!lightboxImage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxImage(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightboxImage]);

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
        credentials: 'same-origin',
        signal: controller.signal,
        body: JSON.stringify({
          recipient,
          budget,
          style,
          categories: selectedCategories,
          description,
          cartItems: isAdmin
            ? []
            : cartItems.map((i) => ({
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
      const isServerAdmin = isAdmin || data.role === 'admin';
      if (!isServerAdmin && data.provider === 'tiemmo_local_rag' && products.length > 0 && description.trim()) {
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
      setCopiedAdminText(false);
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
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '6px',
                padding: '4px 11px',
                borderRadius: '999px',
                marginBottom: '8px',
                fontSize: '12px',
                fontWeight: 700,
                background: isAdmin ? '#fdf2f4' : '#f8f3ee',
                border: isAdmin
                  ? '1px solid rgba(143, 21, 38, 0.28)'
                  : '1px solid rgba(111, 79, 63, 0.16)',
                color: isAdmin ? 'var(--ain-burgundy)' : 'var(--ink-cocoa)',
              }}
            >
              {isAdmin ? <ShieldCheck size={14} /> : <ShoppingBag size={14} />}
              <span>
                {isAdmin ? 'Chế độ Trợ lý Chủ shop (Admin)' : 'Chế độ Tư vấn Khách hàng'}
              </span>
            </div>
            <h2 className="section-title">
              {isAdmin
                ? `Trợ lý AI vận hành & phối bài cho Chủ shop ${shopName}`
                : `Nhờ AI nhà ${shopName} phân tích & phối quà theo gu`}
            </h2>
            <p className="section-desc">
              {isAdmin
                ? 'Bạn đang đăng nhập tài khoản Chủ shop — Trợ lý AIN sẽ hỗ trợ tóm tắt kho, soạn caption IG, mẫu trả lời khách hoặc lọc combo mẫu để đăng bán.'
                : 'Chọn mặt hàng quan tâm (đồ ăn vặt, mỹ phẩm, đồ trang trí, đồ lưu niệm, quần áo...) hoặc mô tả chi tiết để trợ lý AIN phân tích từ kho sản phẩm thật đúng ngân sách bạn đặt.'}
            </p>
          </div>
        </div>

        <div className="ai-studio-card" data-liquid="" data-reveal="">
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
              <MacOSSegmentedControl
                size="sm"
                ariaLabel="Đối tượng tặng quà"
                activeId={recipient}
                onChange={setRecipient}
                options={RECIPIENTS.map((item) => ({ id: item, label: item }))}
              />
            </div>

            <div>
              <span className="studio-field-label">Ngân sách dự kiến (tính chuẩn theo tổng món)</span>
              <MacOSSegmentedControl
                size="sm"
                ariaLabel="Ngân sách dự kiến"
                activeId={budget}
                onChange={setBudget}
                options={BUDGETS.map((item) => ({ id: item, label: item }))}
              />
            </div>

            <div>
              <span className="studio-field-label">Phong cách món quà</span>
              <MacOSSegmentedControl
                size="sm"
                ariaLabel="Phong cách món quà"
                activeId={style}
                onChange={setStyle}
                options={STYLES.map((item) => ({ id: item, label: item }))}
              />
            </div>

            <div>
              <label htmlFor="gift-note-input" className="studio-field-label">
                {isAdmin
                  ? 'Yêu cầu Chủ shop gửi Trợ lý AIN (viết caption IG, mẫu trả lời khách, lọc combo bán...)'
                  : 'Mô tả cho AI phân tích (sở thích, màu sắc, loại da, size, hoặc hỏi về giỏ hàng...)'}
              </label>
              {!isAdmin && cartItems.length > 0 && (
                <div
                  style={{
                    marginBottom: '8px',
                    padding: '7px 10px',
                    borderRadius: '10px',
                    border: '1px solid var(--border-tint-rose)',
                    background: 'var(--surface-tint-rose)',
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
                {!isAdmin && cartItems.length > 0 && (
                  <button
                    type="button"
                    className="quick-msg-chip"
                    onClick={() => setDescription('Nhìn giỏ hàng của mình & gợi ý phối thêm món cho hợp')}
                  >
                    + Nhìn giỏ hàng &amp; phối thêm món
                  </button>
                )}
                {(isAdmin ? ADMIN_QUICK_DESCRIPTIONS : QUICK_DESCRIPTIONS).map((q) => (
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
                placeholder={
                  isAdmin
                    ? 'Ví dụ: Viết caption đăng IG cho combo ăn vặt 250k, hoặc phối mẫu quà 300k để tư vấn khách...'
                    : 'Ví dụ: Bạn mình thích đồ ăn vặt ngọt nhẹ, son tint hồng đào, hoặc cứ hỏi bất kỳ chuyện gì vui vui... (Ctrl+Enter gửi nhanh)'
                }
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && !loading) {
                    e.preventDefault();
                    handleRecommend();
                  }
                }}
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
              <span>
                {loading
                  ? 'AI đang phân tích...'
                  : isAdmin
                    ? 'Nhờ Trợ lý AIN (Chủ shop) xử lý'
                    : `Nhờ AI ${shopName} chọn giúp`}
              </span>
            </button>
          </div>

          <div className="studio-result">
            {loading && (
              <div className="studio-thinking-card" role="status" aria-live="polite">
                <div className="studio-thinking-head">
                  <span className="ain-typing-indicator" aria-hidden="true">
                    <span className="ain-typing-dot" />
                    <span className="ain-typing-dot" />
                    <span className="ain-typing-dot" />
                  </span>
                  <strong>
                    {isAdmin ? 'Trợ lý AIN đang xử lý cho Chủ shop...' : 'AIN đang suy nghĩ & chọn gợi ý cho bạn...'}
                  </strong>
                </div>
                <div className="studio-thinking-bars" aria-hidden="true">
                  <span className="studio-thinking-bar" style={{ width: '92%' }} />
                  <span className="studio-thinking-bar" style={{ width: '74%' }} />
                  <span className="studio-thinking-bar" style={{ width: '58%' }} />
                </div>
              </div>
            )}

            {!loading && error && <p style={{ margin: 0, color: 'var(--color-danger-ink)', fontSize: '13.5px' }}>{error}</p>}

            {!loading && !result && !error && (
              <div style={{ color: 'var(--ink-muted)', fontSize: '14px', lineHeight: 1.65 }}>
                <p style={{ margin: '0 0 10px', fontWeight: 600, color: 'var(--ink-cocoa)' }}>
                  {isAdmin
                    ? 'Trợ lý vận hành & nội dung dành cho Chủ shop sẵn sàng'
                    : 'Góc AI phân tích & phối quà sẵn sàng'}
                </p>
                <p style={{ margin: 0 }}>
                  {isAdmin
                    ? 'Chủ shop có thể gõ câu chào, hỏi tình trạng kho/tin nhắn khách chờ trả lời, nhờ viết caption IG hoặc chọn nhóm mặt hàng & ngân sách để phối mẫu combo đăng bán.'
                    : 'Bạn chọn nhóm mặt hàng (Đồ ăn vặt, Mỹ phẩm, Đồ trang trí, Đồ lưu niệm, Quần áo, Khác), đặt ngân sách và viết mô tả gu người nhận — AI sẽ phân tích đúng nhu cầu và không chọn vượt ngân sách bạn đặt.'}
                </p>
              </div>
            )}

            {!loading && result && (() => {
              const isResultAdmin = isAdmin || result.role === 'admin';
              const copyPayload = result.zaloDraft || [result.reply, result.giftNote].filter(Boolean).join('\n\n');
              return (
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
                    {isResultAdmin ? 'Phản hồi dành cho Chủ shop (Admin)' : 'Gợi ý dành riêng cho bạn'}
                  </strong>
                  <span
                    style={{
                      fontSize: '11.5px',
                      fontWeight: 700,
                      padding: '3px 9px',
                      borderRadius: '999px',
                      background: isResultAdmin ? 'var(--surface-tint-rose)' : 'var(--color-success-bg)',
                      color: isResultAdmin ? 'var(--ain-burgundy)' : 'var(--color-success-ink)',
                      border: isResultAdmin
                        ? '1px solid var(--border-tint-rose)'
                        : '1px solid var(--color-success-border)',
                    }}
                  >
                    {isResultAdmin ? 'Chủ shop (Admin)' : 'Khách hàng'}
                  </span>
                </div>

                {result.analysis && (
                  <div className="studio-analysis-box">
                    <strong>
                      {isResultAdmin ? 'Phân tích cho Chủ shop (Admin):' : 'Phân tích nhu cầu từ trợ lý AIN:'}
                    </strong>{' '}
                    {result.analysis}
                  </div>
                )}

                <p style={{ margin: 0, fontSize: '14px', color: 'var(--ink-muted)' }}>
                  {result.reply}
                </p>

                {Array.isArray(result.visualImages) && result.visualImages.length > 0 && (
                  <div className="ai-visual-gallery-wrap">
                    <div className="ai-visual-gallery-head">
                      <Sparkles size={13} />
                      <span>Ảnh gợi ý tham khảo ý tưởng ({result.visualImages.length} ảnh)</span>
                    </div>
                    <div className="ai-visual-gallery">
                      {result.visualImages.map((img, idx) => (
                        <button
                          key={`${img.url}-${idx}`}
                          type="button"
                          className="ai-visual-card"
                          onClick={() => setLightboxImage(img)}
                          aria-label={`Phóng to ${img.caption || `ảnh gợi ý ${idx + 1}`}`}
                        >
                          <img
                            src={img.url}
                            alt={img.caption || `Ảnh gợi ý ${idx + 1}`}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              const el = e.currentTarget;
                              if (!el.dataset.fb) {
                                el.dataset.fb = '1';
                                el.src = '/images/prod-tulip-lamp.jpg';
                              }
                            }}
                          />
                          <span className="ai-visual-caption">{img.caption || `Gợi ý #${idx + 1}`}</span>
                        </button>
                      ))}
                    </div>
                    <p className="ai-visual-note">
                      Ảnh tham khảo ý tưởng — bấm vào để phóng to hoặc nhờ AIN tìm &amp; pick mẫu tương tự tại store Hàn kèm bill.
                    </p>
                  </div>
                )}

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
                          {p.isCustomPick && !p.image ? (
                            <div className="custom-pick-thumb" aria-hidden="true">
                              <Store size={18} />
                              <span>AIN PICK HÀN</span>
                            </div>
                          ) : (
                            <img
                              src={p.image}
                              alt={p.name}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                const el = e.currentTarget;
                                if (!el.dataset.fb) {
                                  el.dataset.fb = '1';
                                  el.src = '/images/prod-gift-box.jpg';
                                }
                              }}
                            />
                          )}
                          <div style={{ flex: 1 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <span style={{ fontWeight: 600, fontSize: '14px' }}>{p.name}</span>
                              {p.isCustomPick && (
                                <span className="custom-pick-badge">Pick theo yêu cầu</span>
                              )}
                            </div>
                            <div style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                              {formatPriceRangeOrFixed(p.price, p.priceMin, p.priceMax)} / {p.unit}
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
                        <strong>{isResultAdmin ? 'Gợi ý caption / lời chúc kèm:' : 'Lời chúc gợi ý:'}</strong> “{result.giftNote}”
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
                        <span
                          className={`product-price-note ${
                            result.products.every((p) => isFixedPrice(p.price, p.priceMin, p.priceMax))
                              ? 'is-fixed'
                              : ''
                          }`}
                        >
                          {result.products.every((p) => isFixedPrice(p.price, p.priceMin, p.priceMax))
                            ? 'Giá cố định (chưa gồm phí ship)'
                            : '*Giá mang tính chất tham khảo'}
                        </span>
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                        {isResultAdmin ? (
                          <button
                            type="button"
                            className="btn-zalo-card"
                            style={{ padding: '11px 16px' }}
                            onClick={async () => {
                              const ok = await copyTextSafely(copyPayload);
                              if (ok) {
                                setCopiedAdminText(true);
                                setTimeout(() => setCopiedAdminText(false), 2500);
                              }
                            }}
                          >
                            {copiedAdminText ? <Check size={16} /> : <Copy size={16} />}
                            <span>{copiedAdminText ? 'Đã sao chép nội dung ✓' : 'Sao chép nội dung mẫu'}</span>
                          </button>
                        ) : (
                          <>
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
                          </>
                        )}
                      </div>
                    </div>
                  </>
                ) : (
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap', marginTop: '6px' }}>
                    {isResultAdmin ? (
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '10px 14px' }}
                        onClick={async () => {
                          const ok = await copyTextSafely(copyPayload);
                          if (ok) {
                            setCopiedAdminText(true);
                            setTimeout(() => setCopiedAdminText(false), 2500);
                          }
                        }}
                      >
                        {copiedAdminText ? <Check size={15} /> : <Copy size={15} />}
                        <span>{copiedAdminText ? 'Đã sao chép nội dung ✓' : 'Sao chép phản hồi'}</span>
                      </button>
                    ) : (
                      <>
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
                          <span>Nhắn IG {shopHandle} hỏi thêm</span>
                        </button>
                      </>
                    )}
                  </div>
                )}
              </>
              );
            })()}
          </div>
        </div>
      </div>

      {lightboxImage && typeof document !== 'undefined' && createPortal(
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Phóng to ảnh gợi ý"
          onClick={(e) => {
            if (e.target === e.currentTarget) setLightboxImage(null);
          }}
        >
          <div className="ai-lightbox-card">
            <button
              type="button"
              className="modal-close"
              onClick={() => setLightboxImage(null)}
              aria-label="Đóng ảnh"
            >
              <X size={18} />
            </button>
            <img
              src={lightboxImage.url}
              alt={lightboxImage.caption || 'Ảnh gợi ý tham khảo'}
              className="ai-lightbox-img"
              referrerPolicy="no-referrer"
            />
            <div className="ai-lightbox-foot">
              <span>{lightboxImage.caption || 'Ảnh gợi ý tham khảo ý tưởng'}</span>
              <button
                type="button"
                className="btn-zalo-card"
                onClick={() => {
                  const cap = lightboxImage.caption || 'mẫu tham khảo';
                  setLightboxImage(null);
                  onSendComboToZalo(
                    [],
                    `Chào ${shopName} (${shopHandle}), mình thích ý tưởng "${cap}" (${description.trim() || 'từ mục Tư vấn AI'}) — nhờ shop tìm & pick mẫu tương tự tại store Hàn giúp mình nhé!`,
                  );
                }}
              >
                <Instagram size={15} />
                <span>Nhờ AIN tìm &amp; pick mẫu giống ảnh này</span>
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </section>
  );
}
