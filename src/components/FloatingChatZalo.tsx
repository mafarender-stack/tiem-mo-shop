import { useEffect, useRef, useState } from 'react';
import {
  ArrowRightLeft,
  Copy,
  Instagram,
  QrCode,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AiStatusResponse, InquiryItem, Product, ShopInfo } from '../types';
import { tryBrowserKeylessAiChat } from '../utils/browserFreeAi';
import {
  buildInstagramOrderMessage,
  buildInstagramProfileUrl,
  cleanHandle,
  copyTextSafely,
  formatHandleDisplay,
  formatVnd,
  openInstagramWithMessage,
  sendAnonymousIgPing,
} from '../utils/instagram';

export type ChatTab = 'zalo' | 'ai';

interface FloatingChatZaloProps {
  open: boolean;
  activeTab: ChatTab;
  shop: ShopInfo;
  products: Product[];
  aiStatus: AiStatusResponse | null;
  inquiryItems: InquiryItem[];
  aiCartItems?: InquiryItem[];
  draftNote: string;
  onOpenChange: (open: boolean) => void;
  onTabChange: (tab: ChatTab) => void;
  onDraftNoteChange: (val: string) => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearItems: () => void;
  onInspectProduct: (product: Product) => void;
  onGoToQuickOrder?: (productSummary: string) => void;
  isAdmin?: boolean;
  onPingSent?: () => void;
  onToast: (msg: string) => void;
}

interface AiMessage {
  id: string;
  role: 'user' | 'bot';
  text: string;
  matchedProducts?: Product[];
  model?: string;
}

const QUICK_ZALO_CHIPS = [
  'Kiểm tra giúp mình còn hàng không ạ?',
  'Nhờ shop gói quà và viết thiệp giúp mình nhé!',
  'Tư vấn ship nhanh nội thành hôm nay nha.',
];

const QUICK_AI_PROMPTS = [
  'Nhìn giỏ hàng của mình & tư vấn phối thêm',
  'Tư vấn quà sinh nhật bạn gái tầm 350k',
  'Gợi ý đồ ăn vặt hoặc mỹ phẩm Hàn dưới 200k',
];

export function FloatingChatZalo({
  open,
  activeTab,
  shop,
  products,
  aiStatus,
  inquiryItems,
  aiCartItems,
  draftNote,
  onOpenChange,
  onTabChange,
  onDraftNoteChange,
  onUpdateQty,
  onRemoveItem,
  onClearItems,
  onInspectProduct,
  onGoToQuickOrder,
  isAdmin = false,
  onPingSent,
  onToast,
}: FloatingChatZaloProps) {
  const [showQr, setShowQr] = useState(false);

  const [aiMessages, setAiMessages] = useState<AiMessage[]>([
    {
      id: 'welcome',
      role: 'bot',
      text: `Chào bạn, mình là trợ lý AI của ${shop.name} (${shop.handle || '@ain2026_'})! Bạn muốn tìm đồ ăn vặt, mỹ phẩm, đồ trang trí, lưu niệm, quần áo hay nhờ pick đồ chính hãng từ Hàn Quốc để mình tư vấn rồi chuyển thẳng sang Instagram bà chủ nha?`,
    },
  ]);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [liveModel, setLiveModel] = useState('');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const qrRef = useRef<HTMLDivElement | null>(null);
  const igUsername = cleanHandle(shop.instagramHandle || shop.handle);
  const igDisplay = formatHandleDisplay(igUsername);
  const igProfileHref =
    shop.instagramUrl && /^https:\/\//i.test(shop.instagramUrl)
      ? shop.instagramUrl
      : buildInstagramProfileUrl(igUsername);
  const baseQr = shop.instagramQrImage || '/api/instagram-qr.svg';
  const igQrSrc = baseQr.startsWith('/api/instagram-qr.svg')
    ? `/api/instagram-qr.svg?u=${encodeURIComponent(igProfileHref)}`
    : baseQr;

  useEffect(() => {
    if (aiStatus?.active_model && !liveModel) {
      setLiveModel(aiStatus.active_model);
    }
  }, [aiStatus?.active_model, liveModel]);

  useEffect(() => {
    if (!showQr) return;
    requestAnimationFrame(() => {
      qrRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }, [showQr]);

  useEffect(() => {
    if (activeTab === 'ai' && open) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [aiMessages, activeTab, open]);

  const totalEstimate = inquiryItems.reduce(
    (sum, item) => sum + item.product.price * item.quantity,
    0,
  );

  function getComposedMessage(): string {
    return buildInstagramOrderMessage({
      items: inquiryItems,
      customMessage: draftNote,
      shopName: shop.name,
      handle: igUsername,
    });
  }

  async function handleCopyDraftOnly() {
    const fullMessage = getComposedMessage();
    const ok = await copyTextSafely(fullMessage);
    onToast(ok ? 'Đã chép nội dung tin nhắn — chỉ cần dán vào IG DM!' : 'Không sao chép được tự động, bạn copy thủ công giúp mình nhé.');
  }

  async function handleSendToZalo() {
    if (!isAdmin) {
      sendAnonymousIgPing('chat_ig', inquiryItems).then(() => onPingSent?.());
    }
    const fullMessage = getComposedMessage();
    const { copied } = await openInstagramWithMessage(igUsername, fullMessage, igProfileHref);
    onToast(
      copied
        ? `Đã chép tin nhắn & mở Instagram ${igDisplay} — bấm nút 'Nhắn tin' rồi dán (Ctrl+V) gửi shop nha!`
        : `Đang mở Instagram ${igDisplay} — bấm 'Nhắn tin' để chat với ${shop.name}!`,
    );
  }

  async function sendAiPrompt(promptText: string) {
    const clean = promptText.trim();
    if (!clean || aiLoading) return;

    const userMsg: AiMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: clean,
    };
    const nextHistory = [...aiMessages, userMsg];
    setAiMessages(nextHistory);
    setAiInput('');
    setAiLoading(true);

    const cartForAi = aiCartItems || inquiryItems;
    try {
      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: clean,
          history: nextHistory.slice(-4).map((m) => ({ role: m.role, text: m.text })),
          cartItems: cartForAi.map((i) => ({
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
        throw new Error(data.error || 'Trợ lý AIN chưa phản hồi được.');
      }
      let finalReply: string = data.reply;
      let finalMatched: Product[] = data.matchedProducts || [];
      let finalModel: string = data.model || '';

      if (data.provider === 'tiemmo_local_rag') {
        const browserAi = await tryBrowserKeylessAiChat({
          message: clean,
          history: nextHistory.slice(-4).map((m) => ({ role: m.role, text: m.text })),
          products,
          cartItems: cartForAi,
          shopName: shop.name,
        });
        if (browserAi) {
          finalReply = browserAi.reply;
          if (browserAi.matchedProducts.length > 0) {
            finalMatched = browserAi.matchedProducts;
          }
          finalModel = browserAi.model;
        }
      }

      if (finalModel) setLiveModel(finalModel);
      setAiMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          role: 'bot',
          text: finalReply,
          matchedProducts: finalMatched,
          model: finalModel,
        },
      ]);
    } catch (err) {
      setAiMessages((prev) => [
        ...prev,
        {
          id: `b-err-${Date.now()}`,
          role: 'bot',
          text:
            err instanceof Error
              ? err.message
              : 'Trợ lý AIN đang bận một chút, bạn bấm sang tab Nhắn thẳng IG hoặc điền Form đặt nhanh nha.',
        },
      ]);
    } finally {
      setAiLoading(false);
    }
  }

  function handleTransferAiReplyToZalo(msg: AiMessage) {
    const itemsText =
      msg.matchedProducts && msg.matchedProducts.length > 0
        ? msg.matchedProducts
            .map((p) => `- ${p.name} (~${formatVnd(p.priceMin || p.price)} – ${formatVnd(p.priceMax || p.price)})`)
            .join('\n')
        : '';
    const drafted = itemsText
      ? `AI nhà AIN gợi ý giúp mình các món này:\n${itemsText}\n\nNhờ ${igDisplay} tìm hàng, gửi ảnh bill và báo giá giúp mình nhé!`
      : `Mình vừa hỏi AI nhà ${shop.name}:\n${msg.text}\n\nNhờ ${igDisplay} tư vấn thêm qua Instagram nhé!`;
    onDraftNoteChange(drafted);
    onTabChange('zalo');
    onToast('Đã đưa gợi ý AI sang khung gửi Instagram!');
  }

  if (!open) {
    return (
      <button
        type="button"
        className="floating-launcher"
        onClick={() => onOpenChange(true)}
        aria-label="Mở hộp chat Instagram và trợ lý AI"
      >
        <img src={shop.avatarImage || '/images/ain-avatar.jpg'} alt={`Trợ lý ${shop.name}`} />
        <span className="launcher-label">Chat IG &amp; AI</span>
        {inquiryItems.length > 0 && (
          <span className="nav-count-pill">{inquiryItems.length}</span>
        )}
      </button>
    );
  }

  return (
    <aside className="chatbox-panel" aria-label="Hộp chat Instagram và trợ lý AI">
      <div className="chatbox-head">
        <div className="chatbox-head-info">
          <img src={shop.avatarImage || '/images/ain-avatar.jpg'} alt={shop.name} />
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '15px' }}>
              {shop.name} · Instagram &amp; Trợ lý AI
            </div>
            <small style={{ fontSize: '12px' }}>
              IG {igDisplay} · Trả lời nhanh
            </small>
          </div>
        </div>
        <button
          type="button"
          className="modal-close"
          style={{ position: 'static', width: '32px', height: '32px' }}
          onClick={() => onOpenChange(false)}
          aria-label="Thu gọn hộp chat"
        >
          <X size={16} />
        </button>
      </div>

      <div className="chatbox-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'zalo'}
          className={`chat-tab-btn ${activeTab === 'zalo' ? 'active' : ''}`}
          onClick={() => onTabChange('zalo')}
        >
          <Instagram size={15} />
          <span>Nhắn thẳng IG</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'ai'}
          className={`chat-tab-btn ${activeTab === 'ai' ? 'active' : ''}`}
          onClick={() => onTabChange('ai')}
        >
          <Sparkles size={15} />
          <span>Trợ lý AI</span>
        </button>
      </div>

      {activeTab === 'zalo' ? (
        <div className="chatbox-body">
          {inquiryItems.length > 0 && (
            <div className="zalo-items-box">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '12.5px',
                  fontWeight: 600,
                }}
              >
                <span>Món bạn đang chọn hỏi ({inquiryItems.length})</span>
                <button
                  type="button"
                  onClick={onClearItems}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: 'var(--ink-muted)',
                    fontSize: '12px',
                  }}
                >
                  Xóa hết
                </button>
              </div>

              {inquiryItems.map((entry) => (
                <div key={entry.product.id} className="zalo-item-row">
                  <span style={{ flex: 1, fontWeight: 500 }}>{entry.product.name}</span>
                  <div className="qty-stepper" style={{ transform: 'scale(0.88)' }}>
                    <button
                      type="button"
                      onClick={() => onUpdateQty(entry.product.id, -1)}
                      aria-label="Giảm"
                    >
                      −
                    </button>
                    <span>{entry.quantity}</span>
                    <button
                      type="button"
                      onClick={() => onUpdateQty(entry.product.id, 1)}
                      aria-label="Tăng"
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(entry.product.id)}
                    aria-label={`Bỏ ${entry.product.name}`}
                    style={{ border: 'none', background: 'none', color: 'var(--ink-soft)' }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}

              <div
                style={{
                  borderTop: '1px dashed var(--border-warm)',
                  paddingTop: '6px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '13px',
                  fontWeight: 700,
                }}
              >
                <span>Tổng tạm tính</span>
                <span>{formatVnd(totalEstimate)}</span>
              </div>
            </div>
          )}

          <div>
            <div style={{ fontSize: '12.5px', fontWeight: 600, marginBottom: '6px' }}>
              Mẫu câu hỏi nhanh
            </div>
            <div className="quick-msg-chips">
              {QUICK_ZALO_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className="quick-msg-chip"
                  onClick={() =>
                    onDraftNoteChange(draftNote ? `${draftNote}\n${chip}` : chip)
                  }
                >
                  + {chip}
                </button>
              ))}
            </div>
          </div>

          <textarea
            className="chat-textarea"
            placeholder={`Nhập lời nhắn hoặc món cần pick gửi tới ${shop.name} (${igDisplay}) — tin nhắn chỉ tạo trên máy bạn, không lưu trên web...`}
            value={draftNote}
            onChange={(e) => {
              onDraftNoteChange(e.target.value);
            }}
            aria-label="Lời nhắn gửi tới shop"
          />

          <div className="chat-sent-banner" style={{ fontWeight: 500 }}>
            <ShieldCheck size={14} />
            <span>Tin nhắn chỉ tạo trên trình duyệt của bạn, không lưu dữ liệu cá nhân trên web.</span>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="btn-primary"
              style={{ flex: 1, minHeight: '42px', justifyContent: 'center' }}
              onClick={handleSendToZalo}
            >
              <Instagram size={16} />
              <span>Sao chép &amp; Mở DM {igDisplay}</span>
            </button>

            <button
              type="button"
              className="btn-pick-card"
              onClick={handleCopyDraftOnly}
              title="Sao chép nội dung tin nhắn"
              aria-label="Sao chép nội dung tin nhắn"
            >
              <Copy size={15} />
            </button>

            <button
              type="button"
              className="btn-pick-card"
              onClick={() => setShowQr((v) => !v)}
              aria-expanded={showQr}
              title={`Hiện mã QR Instagram ${igDisplay}`}
            >
              <QrCode size={16} />
              <span>QR</span>
            </button>
          </div>

          {showQr && (
            <div ref={qrRef} className="qr-card">
              <img
                src={igQrSrc}
                alt={`Mã QR Instagram ${igDisplay}`}
                className="ig-qr-photo"
              />
              <span>
                Quét mã QR bằng Instagram trên điện thoại để nhắn trực tiếp cho bà chủ{' '}
                <strong>{igDisplay}</strong>
              </span>
              <a
                href={igProfileHref}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ain-burgundy)' }}
              >
                Mở trang Instagram {igDisplay} →
              </a>
            </div>
          )}

          {onGoToQuickOrder && (
            <button
              type="button"
              className="chat-backup-order-link"
              onClick={() => {
                const summary =
                  inquiryItems.length > 0
                    ? inquiryItems.map((e) => `${e.quantity}x ${e.product.name}`).join(', ')
                    : draftNote.trim();
                onOpenChange(false);
                onGoToQuickOrder(summary);
              }}
            >
              Muốn chọn nhiều món ghép đơn? Mở khung soạn đơn gửi IG →
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="chatbox-body">
            {(aiCartItems || inquiryItems).length > 0 && (
              <div
                style={{
                  marginBottom: '8px',
                  padding: '6px 10px',
                  borderRadius: '9px',
                  border: '1px solid #f0c2ca',
                  background: '#fff6f8',
                  fontSize: '12px',
                  color: 'var(--ain-burgundy)',
                  fontWeight: 600,
                }}
              >
                🛍️ AI thấy {(aiCartItems || inquiryItems).reduce((s, i) => s + i.quantity, 0)} món trong giỏ (~
                {formatVnd((aiCartItems || inquiryItems).reduce((s, i) => s + i.product.price * i.quantity, 0))})
              </div>
            )}
            <div className="quick-msg-chips">
              {QUICK_AI_PROMPTS.map((q) => (
                <button
                  key={q}
                  type="button"
                  className="quick-msg-chip"
                  onClick={() => sendAiPrompt(q)}
                >
                  {q}
                </button>
              ))}
            </div>

            <div className="ai-messages">
              {aiMessages.map((msg) => (
                <div key={msg.id} className={`ai-bubble ${msg.role}`}>
                  <div>{msg.text}</div>

                  {msg.role === 'bot' && msg.matchedProducts && msg.matchedProducts.length > 0 && (
                    <div className="ai-matched-products">
                      {msg.matchedProducts.map((p) => (
                        <div
                          key={p.id}
                          className="ai-mini-card"
                          style={{ cursor: 'pointer' }}
                          onClick={() => onInspectProduct(p)}
                        >
                          <img src={p.image} alt={p.name} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                fontWeight: 600,
                                fontSize: '12.5px',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {p.name}
                            </div>
                            <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                              {formatVnd(p.price)} / {p.unit}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.role === 'bot' && msg.id !== 'welcome' && (
                    <button
                      type="button"
                      onClick={() => handleTransferAiReplyToZalo(msg)}
                      style={{
                        marginTop: '8px',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '5px 10px',
                        borderRadius: '8px',
                        border: '1px solid rgba(143, 21, 38, 0.25)',
                        background: '#ffffff',
                        color: 'var(--ain-burgundy)',
                        fontSize: '12px',
                        fontWeight: 600,
                      }}
                    >
                      <ArrowRightLeft size={12} />
                      <span>Chuyển sang Instagram</span>
                    </button>
                  )}
                </div>
              ))}

              {aiLoading && (
                <div className="ai-bubble bot">Trợ lý AI nhà {shop.name} đang tìm món xinh cho bạn nha...</div>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>

          <form
            className="ai-chat-form"
            onSubmit={(e) => {
              e.preventDefault();
              sendAiPrompt(aiInput);
            }}
          >
            <input
              type="text"
              className="chat-input"
              placeholder="Hỏi AI (vd: quà 300k cho bạn gái, pick đồ Hàn)..."
              value={aiInput}
              onChange={(e) => setAiInput(e.target.value)}
              aria-label="Nhập câu hỏi cho trợ lý AI"
            />
            <button
              type="submit"
              className="btn-primary"
              style={{ padding: '10px 14px', borderRadius: '13px' }}
              disabled={aiLoading || !aiInput.trim()}
              aria-label="Gửi cho AI"
            >
              <Send size={15} />
            </button>
          </form>
        </>
      )}
    </aside>
  );
}
