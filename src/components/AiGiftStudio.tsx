import { useState } from 'react';
import { MessageCircle, Sparkles } from 'lucide-react';
import type { AiStatusResponse, Product } from '../types';
import { tryBrowserKeylessAiRecommend } from '../utils/browserFreeAi';
import { formatVnd } from '../utils/zalo';

interface AiGiftStudioProps {
  shopName?: string;
  aiStatus: AiStatusResponse | null;
  onSendComboToZalo: (products: Product[], draftMessage: string) => void;
  onInspectProduct: (product: Product) => void;
}

const RECIPIENTS = ['Bạn gái / Người yêu', 'Bạn thân', 'Gia đình', 'Tự thưởng bản thân'];
const BUDGETS = ['Dưới 200k', '200k – 400k', '400k – 700k'];
const STYLES = ['Ngọt ngào dễ thương', 'Tươi ngon tốt cho sức khỏe', 'Tinh tế tối giản'];

interface RecommendResult {
  products: Product[];
  totalPrice: number;
  reply: string;
  giftNote: string;
  zaloDraft: string;
  provider_name: string;
  model: string;
}

export function AiGiftStudio({
  shopName = 'AIN',
  aiStatus,
  onSendComboToZalo,
  onInspectProduct,
}: AiGiftStudioProps) {
  const [recipient, setRecipient] = useState(RECIPIENTS[0]);
  const [budget, setBudget] = useState(BUDGETS[1]);
  const [style, setStyle] = useState(STYLES[0]);
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<RecommendResult | null>(null);

  async function handleRecommend() {
    setLoading(true);
    setError('');
    try {
      const resp = await fetch('/api/ai/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient, budget, style, note }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Chưa tạo được gợi ý lúc này.');
      }
      if (data.provider === 'tiemmo_local_rag') {
        const browserRec = await tryBrowserKeylessAiRecommend({
          recipient,
          budget,
          style,
          note,
          pickedProducts: data.products || [],
          totalPrice: data.totalPrice || 0,
          shopName,
        });
        if (browserRec) {
          data.reply = browserRec.reply;
          data.giftNote = browserRec.giftNote;
          data.model = browserRec.model;
          data.zaloDraft = [
            `Chào ${shopName}, mình muốn hỏi đặt combo quà cho ${recipient}:`,
            ...(data.products || []).map(
              (p: Product) => `- ${p.name} (${formatVnd(p.price)})`,
            ),
            `Tổng tạm tính: ${formatVnd(data.totalPrice || 0)}`,
            `Nhờ shop viết thiệp: "${browserRec.giftNote}"`,
          ].join('\n');
        }
      }
      setResult(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi nhỏ, bạn thử lại nha.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <section id="goi-y-ai" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <h2 className="section-title">Nhờ AI nhà {shopName} phối quà theo gu</h2>
            <p className="section-desc">
              Chọn người nhận và tầm ngân sách, trợ lý AI dùng bộ định tuyến model miễn phí của
              Zopalish sẽ phối combo kèm lời chúc sẵn sàng gửi qua Zalo.
            </p>
          </div>
          {aiStatus && (
            <span className="model-pill" title={aiStatus.active_provider_name}>
              <Sparkles size={13} />
              <span>Model: {aiStatus.active_model}</span>
            </span>
          )}
        </div>

        <div className="ai-studio-card">
          <div className="studio-form">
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
              <span className="studio-field-label">Ngân sách dự kiến</span>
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
                Ghi chú thêm (tùy chọn)
              </label>
              <input
                id="gift-note-input"
                type="text"
                className="studio-note-input"
                placeholder="Ví dụ: thích màu hồng phấn, thích đồ ngọt hoặc đeo nhẹ nhàng..."
                value={note}
                onChange={(e) => setNote(e.target.value)}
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
              <span>{loading ? 'AI đang chọn đồ...' : `Nhờ AI ${shopName} chọn giúp`}</span>
            </button>
          </div>

          <div className="studio-result">
            {error && <p style={{ margin: 0, color: '#b43c5c', fontSize: '13.5px' }}>{error}</p>}

            {!result && !error && (
              <div style={{ color: 'var(--ink-muted)', fontSize: '14px', lineHeight: 1.65 }}>
                <p style={{ margin: '0 0 10px', fontWeight: 600, color: 'var(--ink-cocoa)' }}>
                  Góc phối quà sẵn sàng phục vụ
                </p>
                <p style={{ margin: 0 }}>
                  Bạn bấm nút <strong>“Nhờ AI {shopName} chọn giúp”</strong> bên cạnh, trợ lý AI sẽ
                  lọc đúng món trong kệ hàng kèm mệnh giá chính xác và viết sẵn một câu chúc xinh để
                  bạn chuyển thẳng sang Zalo hỏi tiệm.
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
                  <span className="model-pill">{result.model}</span>
                </div>

                <p style={{ margin: 0, fontSize: '14px', color: 'var(--ink-muted)' }}>
                  {result.reply}
                </p>

                <div className="studio-picked-list">
                  {result.products.map((p) => (
                    <div
                      key={p.id}
                      className="studio-picked-item"
                      style={{ cursor: 'pointer' }}
                      onClick={() => onInspectProduct(p)}
                    >
                      <img src={p.image} alt={p.name} />
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600, fontSize: '14px' }}>{p.name}</div>
                        <div style={{ fontSize: '12.5px', color: 'var(--ink-muted)' }}>
                          {formatVnd(p.price)} / {p.unit}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="studio-gift-note">
                  <strong>Lời chúc gợi ý:</strong> “{result.giftNote}”
                </div>

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    flexWrap: 'wrap',
                  }}
                >
                  <span style={{ fontWeight: 700, fontSize: '16px' }}>
                    Tổng tạm tính: {formatVnd(result.totalPrice)}
                  </span>
                  <button
                    type="button"
                    className="btn-zalo-card"
                    style={{ padding: '11px 16px' }}
                    onClick={() => onSendComboToZalo(result.products, result.zaloDraft)}
                  >
                    <MessageCircle size={16} />
                    <span>Gửi combo này sang Zalo</span>
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
