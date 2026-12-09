import { useEffect, useState } from 'react';
import { CheckCircle2, ClipboardList, Instagram, PackageSearch, Search, Send, Sparkles } from 'lucide-react';
import type { CustomerOrder, InquiryItem, ShopInfo } from '../types';
import { buildInstagramProfileUrl, cleanHandle, formatHandleDisplay } from '../utils/instagram';

interface TrackedOrderResult {
  orderCode: string;
  status: string;
  productName: string;
  createdAt: string;
  customerNameMasked: string;
  phoneMasked: string;
  customerIg: string;
  sheetSynced: boolean;
}

interface QuickOrderFormProps {
  shop: ShopInfo;
  inquiryItems: InquiryItem[];
  prefillProductText: string;
  onOrderCreated?: (order: CustomerOrder) => void;
  onToast: (msg: string) => void;
}

export function QuickOrderForm({
  shop,
  inquiryItems,
  prefillProductText,
  onOrderCreated,
  onToast,
}: QuickOrderFormProps) {
  const [customerName, setCustomerName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [customerIg, setCustomerIg] = useState('');
  const [productName, setProductName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedOrder, setSubmittedOrder] = useState<CustomerOrder | null>(null);

  const [panelMode, setPanelMode] = useState<'order' | 'track'>('order');
  const [trackQuery, setTrackQuery] = useState('');
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [trackResults, setTrackResults] = useState<TrackedOrderResult[] | null>(null);

  const igUsername = cleanHandle(shop.instagramHandle || shop.handle);
  const igDisplay = formatHandleDisplay(igUsername);

  useEffect(() => {
    if (prefillProductText.trim()) {
      setProductName(prefillProductText);
      setSubmittedOrder(null);
      setPanelMode('order');
    }
  }, [prefillProductText]);

  async function handleTrackOrder(e: React.FormEvent) {
    e.preventDefault();
    const q = trackQuery.trim();
    if (!q) return;
    setTracking(true);
    setTrackError('');
    try {
      const resp = await fetch(`/api/orders/track?q=${encodeURIComponent(q)}`);
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Chưa tra cứu được đơn hàng lúc này.');
      }
      setTrackResults(data.results || []);
    } catch (err) {
      setTrackError(err instanceof Error ? err.message : 'Có lỗi khi tra cứu đơn.');
      setTrackResults(null);
    } finally {
      setTracking(false);
    }
  }

  function handleFillFromSelected() {
    if (inquiryItems.length === 0) return;
    const summary = inquiryItems
      .map((item) => `${item.quantity}x ${item.product.name}`)
      .join(', ');
    setProductName(summary);
    setSubmittedOrder(null);
    onToast('Đã điền sẵn các món bạn đang chọn vào đơn!');
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const resp = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: customerName.trim(),
          address: address.trim(),
          phone: phone.trim(),
          customerIg: customerIg.trim(),
          productName: productName.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Chưa gửi được đơn lúc này, bạn thử lại nha.');
      }
      setSubmittedOrder(data.order);
      onOrderCreated?.(data.order);
      onToast(`Đã ghi nhận đơn ${data.order.orderCode} thành công!`);
      setProductName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi nhỏ khi gửi đơn.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section id="dat-hang-nhanh" className="section">
      <div className="container">
        <div className="quick-order-card">
          <div className="quick-order-intro">
            <div className="quick-order-kicker">
              <ClipboardList size={15} />
              <span>Đặt hàng nhanh · Dự phòng khi không vào được Instagram</span>
            </div>
            <h2 className="section-title" style={{ marginBottom: '10px' }}>
              Điền thông tin đặt hàng trực tiếp tại {shop.name}
            </h2>
            <p className="section-desc" style={{ maxWidth: '520px', marginBottom: '16px' }}>
              Nếu bạn chưa nhắn được qua Instagram {igDisplay}, chỉ cần điền 5 thông tin đơn giản bên
              cạnh — đơn sẽ được ghi nhận ngay vào bảng tổng hợp của shop để bà chủ liên hệ lại
              báo giá &amp; gửi ảnh bill store Hàn Quốc.
            </p>
            <ul className="quick-order-notes">
              <li>Không cần thanh toán trước trên website.</li>
              <li>Tự động lưu mã đơn rõ ràng, xuất thẳng sang file Excel của shop.</li>
              <li>
                Hàng pick Hàn về sau <strong>7–14 ngày kể từ Thứ 2 tiếp theo</strong>, đủ bill chính hãng.
              </li>
            </ul>
          </div>

          <div className="quick-order-form-wrap">
            <div className="order-mode-tabs" role="tablist" aria-label="Chọn thao tác đơn hàng">
              <button
                type="button"
                role="tab"
                aria-selected={panelMode === 'order'}
                className={`order-mode-btn ${panelMode === 'order' ? 'active' : ''}`}
                onClick={() => setPanelMode('order')}
              >
                <ClipboardList size={14} />
                <span>Điền đơn mới</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={panelMode === 'track'}
                className={`order-mode-btn ${panelMode === 'track' ? 'active' : ''}`}
                onClick={() => setPanelMode('track')}
              >
                <PackageSearch size={14} />
                <span>Tra cứu đơn đã gửi</span>
              </button>
            </div>

            {panelMode === 'track' ? (
              <div className="track-order-pane">
                <form className="track-order-form" onSubmit={handleTrackOrder}>
                  <input
                    type="text"
                    className="chat-input"
                    placeholder="Nhập Mã đơn (vd: AIN-261209-1234) hoặc Số điện thoại..."
                    value={trackQuery}
                    onChange={(e) => setTrackQuery(e.target.value)}
                    aria-label="Mã đơn hoặc số điện thoại"
                    required
                  />
                  <button type="submit" className="btn-primary" disabled={tracking}>
                    <Search size={14} />
                    <span>{tracking ? 'Đang tìm...' : 'Tra cứu'}</span>
                  </button>
                </form>

                {trackError && (
                  <div style={{ color: '#a1253a', fontSize: '13px', fontWeight: 500 }}>
                    {trackError}
                  </div>
                )}

                {trackResults !== null && trackResults.length === 0 && !trackError && (
                  <div className="track-empty-box">
                    Chưa tìm thấy đơn nào khớp mã đơn hoặc số điện thoại này. Bạn kiểm tra lại hoặc nhắn trực tiếp Instagram {igDisplay} nha!
                  </div>
                )}

                {trackResults && trackResults.length > 0 && (
                  <div className="track-results-list">
                    {trackResults.map((item) => (
                      <div key={item.orderCode} className="track-result-card">
                        <div className="track-result-head">
                          <strong>{item.orderCode}</strong>
                          <span className="track-status-badge">{item.status}</span>
                        </div>
                        <div className="track-result-body">
                          <div>
                            <strong>Sản phẩm:</strong> {item.productName}
                          </div>
                          <div>
                            <strong>Khách:</strong> {item.customerNameMasked} ({item.phoneMasked}) · IG:{' '}
                            {item.customerIg}
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                            Gửi lúc: {new Date(item.createdAt).toLocaleString('vi-VN')}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ) : submittedOrder ? (
              <div className="order-success-box" role="status">
                <div className="order-success-head">
                  <CheckCircle2 size={24} />
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '16px' }}>
                      Đã gửi đơn thành công · Mã {submittedOrder.orderCode}
                    </div>
                    <div style={{ fontSize: '13px', opacity: 0.88 }}>
                      Thông tin của bạn đã được tự động ghi nhận vào bảng đơn của {shop.name}.
                    </div>
                  </div>
                </div>

                <div className="order-success-summary">
                  <div>
                    <strong>Khách hàng:</strong> {submittedOrder.customerName} · {submittedOrder.phone}
                  </div>
                  <div>
                    <strong>Instagram:</strong> {submittedOrder.customerIg}
                  </div>
                  <div>
                    <strong>Địa chỉ:</strong> {submittedOrder.address}
                  </div>
                  <div>
                    <strong>Sản phẩm:</strong> {submittedOrder.productName}
                  </div>
                </div>

                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '6px' }}>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => setSubmittedOrder(null)}
                  >
                    Đặt thêm đơn khác
                  </button>
                  <a
                    href={buildInstagramProfileUrl(igUsername)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-pick-card"
                    style={{ textDecoration: 'none' }}
                  >
                    <Instagram size={15} />
                    <span>Mở IG {igDisplay}</span>
                  </a>
                </div>
              </div>
            ) : (
              <form className="quick-order-form" onSubmit={handleSubmit}>
                <div className="quick-order-grid">
                  <label className="quick-field">
                    <span>Tên của bạn *</span>
                    <input
                      type="text"
                      className="chat-input"
                      placeholder="Ví dụ: Nguyễn Minh Anh"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      required
                    />
                  </label>

                  <label className="quick-field">
                    <span>Số điện thoại *</span>
                    <input
                      type="tel"
                      className="chat-input"
                      placeholder="Ví dụ: 09xx xxx xxx"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      required
                    />
                  </label>

                  <label className="quick-field">
                    <span>Instagram của bạn *</span>
                    <input
                      type="text"
                      className="chat-input"
                      placeholder="Ví dụ: @minhanh.kr"
                      value={customerIg}
                      onChange={(e) => setCustomerIg(e.target.value)}
                      required
                    />
                  </label>

                  <label className="quick-field">
                    <span>Địa chỉ nhận hàng *</span>
                    <input
                      type="text"
                      className="chat-input"
                      placeholder="Số nhà, đường, quận, tỉnh/TP"
                      value={address}
                      onChange={(e) => setAddress(e.target.value)}
                      required
                    />
                  </label>
                </div>

                <div className="quick-field">
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <label htmlFor="quick-order-product">Tên sản phẩm muốn mua *</label>
                    {inquiryItems.length > 0 && (
                      <button
                        type="button"
                        className="quick-msg-chip"
                        onClick={handleFillFromSelected}
                      >
                        <Sparkles size={12} />
                        <span>Lấy từ danh sách đang chọn ({inquiryItems.length} món)</span>
                      </button>
                    )}
                  </div>
                  <textarea
                    id="quick-order-product"
                    className="studio-textarea"
                    style={{ minHeight: '78px' }}
                    placeholder="Ví dụ: Son Tint Bóng Hàn Quốc màu hồng đào, hoặc Bánh cá Orion vị socola..."
                    value={productName}
                    onChange={(e) => setProductName(e.target.value)}
                    required
                  />
                </div>

                {error && (
                  <div style={{ color: '#a1253a', fontSize: '13.5px', fontWeight: 500 }}>{error}</div>
                )}

                <button
                  type="submit"
                  className="btn-primary"
                  disabled={submitting}
                  style={{ alignSelf: 'flex-start' }}
                >
                  <Send size={15} />
                  <span>{submitting ? 'Đang lưu đơn...' : 'Gửi đơn đặt hàng'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
