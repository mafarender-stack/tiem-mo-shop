import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ClipboardList, Copy, FileText, ImagePlus, Instagram, Maximize2, Paperclip, ShieldCheck, ShoppingBag, Sparkles, Store, X } from 'lucide-react';
import type { AiAfterPreview, AiDocumentAttachment, AiImageAttachment, AiStatusResponse, AiVisualImage, InquiryItem, Product } from '../types';
import { prepareAiDocumentAttachment, prepareAiImageAttachment, formatBytesCompact } from '../utils/imageCompress';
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
  'Phân tích ảnh mình tải lên & thiết kế decor góc bàn kiểu Hàn',
  'Decor góc bàn học tông pastel, cho xem ảnh gợi ý',
  'Thích đồ ăn vặt Hàn & son dưỡng nhẹ môi',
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
  visionSummary?: string;
  decorSteps?: string[];
  reply: string;
  giftNote: string;
  visualImages?: AiVisualImage[];
  afterPreviewImage?: AiAfterPreview | null;
  visionUsed?: boolean;
  attachmentNotices?: string[];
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
  const [pendingImages, setPendingImages] = useState<AiImageAttachment[]>([]);
  const [pendingDoc, setPendingDoc] = useState<AiDocumentAttachment | null>(null);
  const [attachError, setAttachError] = useState('');
  const [attachBusy, setAttachBusy] = useState(false);
  const [lastUploadedPhotoUrl, setLastUploadedPhotoUrl] = useState('');
  const [baSplit, setBaSplit] = useState(50);
  const [activeAfterImg, setActiveAfterImg] = useState<AiAfterPreview | null>(null);
  const imageInputRef = useRef<HTMLInputElement | null>(null);
  const docInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setResult(null);
    setError('');
    setCopiedAdminText(false);
    setLightboxImage(null);
    setPendingImages([]);
    setPendingDoc(null);
    setAttachError('');
    setLastUploadedPhotoUrl('');
    setActiveAfterImg(null);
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

  async function handlePickImages(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setAttachError('');
    setAttachBusy(true);
    try {
      const remaining = Math.max(0, 2 - pendingImages.length);
      if (remaining === 0) {
        setAttachError('Bạn gửi tối đa 2 ảnh mỗi lần để AI phân tích nhanh nhất nha.');
        return;
      }
      const next: AiImageAttachment[] = [];
      for (const file of Array.from(fileList).slice(0, remaining)) {
        const prepared = await prepareAiImageAttachment(file);
        next.push(prepared);
      }
      setPendingImages((prev) => [...prev, ...next].slice(0, 2));
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : 'Không xử lý được ảnh đã chọn.');
    } finally {
      setAttachBusy(false);
      if (imageInputRef.current) imageInputRef.current.value = '';
    }
  }

  async function handlePickDocument(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setAttachError('');
    setAttachBusy(true);
    try {
      const prepared = await prepareAiDocumentAttachment(fileList[0]);
      setPendingDoc(prepared);
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : 'Không đọc được tệp tài liệu đã chọn.');
    } finally {
      setAttachBusy(false);
      if (docInputRef.current) docInputRef.current.value = '';
    }
  }

  async function handleRecommend() {
    setLoading(true);
    setError('');
    setAttachError('');
    const snapshotPhotoUrl = pendingImages[0]?.dataUrl || '';
    const hasUpload = pendingImages.length > 0 || Boolean(pendingDoc);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);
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
          images: pendingImages.map((img) => ({
            name: img.name,
            dataUrl: img.dataUrl,
            visualMeta: img.visualMeta,
          })),
          document: pendingDoc
            ? {
                name: pendingDoc.name,
                mimeType: pendingDoc.mimeType,
                textContent: pendingDoc.textContent,
                base64Data: pendingDoc.base64Data,
              }
            : null,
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
      let finalData: RecommendResult = data;
      const isServerAdmin = isAdmin || data.role === 'admin';
      if (!isServerAdmin && !hasUpload && data.provider === 'tiemmo_local_rag' && products.length > 0 && description.trim()) {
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
      setLastUploadedPhotoUrl(snapshotPhotoUrl);
      setActiveAfterImg(
        finalData.afterPreviewImage ||
          (snapshotPhotoUrl && finalData.visualImages?.[0]?.url
            ? {
                url: finalData.visualImages[0].url,
                caption: finalData.visualImages[0].caption || 'Concept sau decor gợi ý',
                isAiEdited: false,
              }
            : null),
      );
      setBaSplit(50);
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

              <div className="ai-attach-bar">
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  multiple
                  hidden
                  onChange={(e) => void handlePickImages(e.target.files)}
                />
                <input
                  ref={docInputRef}
                  type="file"
                  accept=".pdf,.docx,.xlsx,.txt,.md,.csv,.json"
                  hidden
                  onChange={(e) => void handlePickDocument(e.target.files)}
                />
                <button
                  type="button"
                  className="ai-attach-btn"
                  disabled={attachBusy || pendingImages.length >= 2}
                  onClick={() => imageInputRef.current?.click()}
                >
                  <ImagePlus size={15} />
                  <span>Thêm ảnh ({pendingImages.length}/2)</span>
                </button>
                <button
                  type="button"
                  className="ai-attach-btn"
                  disabled={attachBusy}
                  onClick={() => docInputRef.current?.click()}
                >
                  <Paperclip size={15} />
                  <span>{pendingDoc ? 'Đổi tài liệu' : 'Thêm tài liệu'}</span>
                </button>
              </div>

              {(pendingImages.length > 0 || pendingDoc) && (
                <div className="ai-attach-previews">
                  {pendingImages.map((img) => (
                    <div key={img.id} className="ai-attach-thumb" title={img.visualMeta}>
                      <img src={img.dataUrl} alt={img.name} />
                      <button
                        type="button"
                        className="ai-attach-remove"
                        aria-label={`Xóa ảnh ${img.name}`}
                        onClick={() => setPendingImages((prev) => prev.filter((x) => x.id !== img.id))}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                  {pendingDoc && (
                    <div className="ai-attach-doc-chip">
                      <FileText size={14} />
                      <span>
                        {pendingDoc.name} ({formatBytesCompact(pendingDoc.sizeBytes)})
                      </span>
                      <button
                        type="button"
                        className="ai-attach-doc-remove"
                        aria-label={`Xóa tài liệu ${pendingDoc.name}`}
                        onClick={() => setPendingDoc(null)}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  )}
                </div>
              )}

              {attachError && (
                <p className="ai-attach-error" role="alert">
                  {attachError}
                </p>
              )}
              <p className="ai-attach-privacy">
                Ảnh/file (.pdf, .docx, .xlsx, .txt) chỉ xử lý tạm trong RAM để AI đọc — không lưu trữ. Vui lòng không gửi giấy tờ cá nhân.
              </p>
            </div>

            <button
              type="button"
              className="btn-primary"
              onClick={handleRecommend}
              disabled={loading || attachBusy}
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

                {Array.isArray(result.attachmentNotices) && result.attachmentNotices.length > 0 && (
                  <div className="ai-notice-pills">
                    {result.attachmentNotices.map((note, idx) => (
                      <span key={`${idx}-${note}`} className="ai-notice-pill">
                        {note}
                      </span>
                    ))}
                  </div>
                )}

                {result.analysis && (
                  <div className="studio-analysis-box">
                    <strong>
                      {isResultAdmin ? 'Phân tích cho Chủ shop (Admin):' : 'Phân tích nhu cầu từ trợ lý AIN:'}
                    </strong>{' '}
                    {result.analysis}
                  </div>
                )}

                {result.visionSummary && (
                  <div className="ai-vision-summary">
                    <strong>Ghi nhận từ ảnh / tài liệu bạn gửi:</strong> {result.visionSummary}
                  </div>
                )}

                <p style={{ margin: 0, fontSize: '14px', color: 'var(--ink-muted)' }}>
                  {result.reply}
                </p>

                {lastUploadedPhotoUrl && activeAfterImg && (
                  <div className="ai-before-after-wrap">
                    <div className="ai-visual-gallery-head">
                      <Sparkles size={13} />
                      <span>
                        So sánh Trước / Sau:{' '}
                        {activeAfterImg.isAiEdited ? 'Ảnh AI dựng thử sau decor' : 'Concept sau decor gợi ý'}
                      </span>
                    </div>
                    <div className="ai-ba-stage">
                      <img
                        src={activeAfterImg.url}
                        alt={activeAfterImg.caption || 'Ảnh concept sau decor'}
                        className="ai-ba-img ai-ba-after"
                        referrerPolicy="no-referrer"
                      />
                      <div
                        className="ai-ba-before-clip"
                        style={{ clipPath: `inset(0 ${100 - baSplit}% 0 0)` }}
                      >
                        <img
                          src={lastUploadedPhotoUrl}
                          alt="Ảnh gốc bạn chụp"
                          className="ai-ba-img"
                        />
                      </div>
                      <div className="ai-ba-divider" style={{ left: `${baSplit}%` }}>
                        <span className="ai-ba-knob" aria-hidden="true">↔</span>
                      </div>
                      <span className="ai-ba-badge is-before">Ảnh gốc</span>
                      <span className="ai-ba-badge is-after">
                        {activeAfterImg.isAiEdited ? 'AI dựng sau decor' : 'Sau decor gợi ý'}
                      </span>
                      <input
                        type="range"
                        min={5}
                        max={95}
                        value={baSplit}
                        onChange={(e) => setBaSplit(Number(e.target.value))}
                        className="ai-ba-range"
                        aria-label="Kéo để so sánh ảnh gốc trước và concept sau decor"
                      />
                    </div>
                    <div className="ai-ba-foot">
                      <span>{activeAfterImg.caption || 'Kéo thanh trượt để xem Trước / Sau'}</span>
                      <button
                        type="button"
                        className="ai-ba-zoom-btn"
                        onClick={() =>
                          setLightboxImage({
                            url: activeAfterImg.url,
                            caption: activeAfterImg.caption || 'Concept sau decor gợi ý',
                          })
                        }
                      >
                        <Maximize2 size={13} />
                        <span>Phóng to</span>
                      </button>
                    </div>
                  </div>
                )}

                {Array.isArray(result.decorSteps) && result.decorSteps.length > 0 && (
                  <div className="ai-decor-steps">
                    <div className="ai-visual-gallery-head">
                      <Sparkles size={13} />
                      <span>Hướng dẫn bài trí từng góc ({result.decorSteps.length} bước)</span>
                    </div>
                    <ol className="ai-decor-steps-list">
                      {result.decorSteps.map((step, idx) => (
                        <li key={`${idx}-${step.slice(0, 16)}`}>{step}</li>
                      ))}
                    </ol>
                  </div>
                )}

                {Array.isArray(result.visualImages) && result.visualImages.length > 0 && (
                  <div className="ai-visual-gallery-wrap">
                    <div className="ai-visual-gallery-head">
                      <Sparkles size={13} />
                      <span>
                        {lastUploadedPhotoUrl
                          ? `Chọn concept sau decor khác (${result.visualImages.length} ảnh)`
                          : `Ảnh gợi ý tham khảo ý tưởng (${result.visualImages.length} ảnh)`}
                      </span>
                    </div>
                    <div className="ai-visual-gallery">
                      {result.visualImages.map((img, idx) => {
                        const isActiveAfter = Boolean(lastUploadedPhotoUrl && activeAfterImg?.url === img.url);
                        return (
                          <button
                            key={`${img.url}-${idx}`}
                            type="button"
                            className={`ai-visual-card ${isActiveAfter ? 'is-selected' : ''}`}
                            onClick={() => {
                              if (lastUploadedPhotoUrl) {
                                setActiveAfterImg({
                                  url: img.url,
                                  caption: img.caption || `Concept sau decor #${idx + 1}`,
                                  isAiEdited: false,
                                });
                              } else {
                                setLightboxImage(img);
                              }
                            }}
                            aria-label={
                              lastUploadedPhotoUrl
                                ? `So sánh với ${img.caption || `concept ${idx + 1}`}`
                                : `Phóng to ${img.caption || `ảnh gợi ý ${idx + 1}`}`
                            }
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
                        );
                      })}
                    </div>
                    <p className="ai-visual-note">
                      {lastUploadedPhotoUrl
                        ? 'Bấm bất kỳ ảnh nào để đổi concept "Sau decor" trên thanh so sánh, hoặc bấm "Phóng to" để gửi mẫu cho shop pick.'
                        : 'Ảnh tham khảo ý tưởng — bấm vào để phóng to hoặc nhờ AIN tìm & pick mẫu tương tự tại store Hàn kèm bill.'}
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
