import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ClipboardList,
  Instagram,
  MailCheck,
  PackageSearch,
  Plus,
  Search,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { CustomerOrder, InquiryItem, Product, ShopInfo } from '../types';
import { dispatchClientEmailRelay } from '../utils/emailRelay';
import {
  cleanHandle,
  formatHandleDisplay,
  formatVnd,
  openInstagramWithMessage,
} from '../utils/instagram';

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
  products: Product[];
  inquiryItems: InquiryItem[];
  prefillProductText: string;
  onOrderCreated?: (order: CustomerOrder) => void;
  onToast: (msg: string) => void;
}

export function QuickOrderForm({
  shop,
  products,
  inquiryItems,
  prefillProductText,
  onOrderCreated,
  onToast,
}: QuickOrderFormProps) {
  const [customerName, setCustomerName] = useState('');
  const [address, setAddress] = useState('');
  const [phone, setPhone] = useState('');
  const [customerIg, setCustomerIg] = useState('');
  const [selectedItems, setSelectedItems] = useState<Array<{ product: Product; quantity: number }>>([]);
  const [dropdownProdId, setDropdownProdId] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submittedOrder, setSubmittedOrder] = useState<CustomerOrder | null>(null);
  const [emailSentFlag, setEmailSentFlag] = useState(false);

  const [panelMode, setPanelMode] = useState<'order' | 'track'>('order');
  const [trackQuery, setTrackQuery] = useState('');
  const [tracking, setTracking] = useState(false);
  const [trackError, setTrackError] = useState('');
  const [trackResults, setTrackResults] = useState<TrackedOrderResult[] | null>(null);

  const igUsername = cleanHandle(shop.instagramHandle || shop.handle);
  const igDisplay = formatHandleDisplay(igUsername);

  useEffect(() => {
    if (products.length > 0 && !dropdownProdId) {
      setDropdownProdId(products[0].id);
    }
  }, [products, dropdownProdId]);

  useEffect(() => {
    if (!prefillProductText.trim() || products.length === 0) return;
    const matched: Array<{ product: Product; quantity: number }> = [];
    for (const part of prefillProductText.split(/[+,]/).map((s) => s.trim()).filter(Boolean)) {
      const m = part.match(/^(\d+)\s*x\s+(.+)$/i);
      const qty = m ? Math.max(1, Math.min(20, Number(m[1]) || 1)) : 1;
      const cleanName = (m ? m[2] : part).trim().toLowerCase();
      const found = products.find((p) => p.name.trim().toLowerCase() === cleanName);
      if (found) {
        const existing = matched.find((x) => x.product.id === found.id);
        if (existing) existing.quantity += qty;
        else matched.push({ product: found, quantity: qty });
      }
    }
    if (matched.length > 0) {
      setSelectedItems(matched);
      setSubmittedOrder(null);
      setPanelMode('order');
    }
  }, [prefillProductText, products]);

  function handleAddDropdownProduct(pid = dropdownProdId) {
    const found = products.find((p) => p.id === pid);
    if (!found) return;
    setSelectedItems((prev) => {
      const idx = prev.findIndex((i) => i.product.id === found.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: Math.min(20, next[idx].quantity + 1) };
        return next;
      }
      return [...prev, { product: found, quantity: 1 }];
    });
  }

  function updateItemQty(productId: string, delta: number) {
    setSelectedItems((prev) =>
      prev
        .map((it) =>
          it.product.id === productId
            ? { ...it, quantity: Math.max(0, Math.min(20, it.quantity + delta)) }
            : it,
        )
        .filter((it) => it.quantity > 0),
    );
  }

  function handleFillFromSelected() {
    if (inquiryItems.length === 0) return;
    const validMap = new Map(products.map((p) => [p.id, p]));
    const matched = inquiryItems
      .map((item) => {
        const real = validMap.get(item.product.id);
        return real ? { product: real, quantity: item.quantity } : null;
      })
      .filter((x): x is { product: Product; quantity: number } => Boolean(x));

    if (matched.length > 0) {
      setSelectedItems(matched);
      setSubmittedOrder(null);
      onToast('Đã điền sẵn các món bạn đang chọn từ danh sách hàng!');
    } else {
      onToast('Món pick riêng hãy chọn món tương ứng hoặc nhắn thẳng IG nha!');
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    const digits = phone.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 12) {
      setError('Số điện thoại chưa hợp lệ (vui lòng nhập 9–11 chữ số).');
      return;
    }
    if (selectedItems.length === 0) {
      setError('Vui lòng chọn ít nhất 1 sản phẩm có trong danh sách hàng của shop.');
      return;
    }

    setSubmitting(true);
    try {
      const productName = selectedItems
        .map((it) => `${it.quantity}x ${it.product.name}`)
        .join(', ');
      const resp = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: customerName.trim(),
          address: address.trim(),
          phone: phone.trim(),
          customerIg: customerIg.trim(),
          productIds: selectedItems.map((it) => ({
            id: it.product.id,
            quantity: it.quantity,
          })),
          productName,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Chưa gửi được đơn lúc này, bạn thử lại nha.');
      }
      setSubmittedOrder(data.order);
      setEmailSentFlag(Boolean(data.emailNotified));
      if (!data.emailNotified && data.clientRelay) {
        dispatchClientEmailRelay(data.clientRelay)
          .then((r) => {
            if (r.ok) setEmailSentFlag(true);
          })
          .catch(() => {});
      }
      onOrderCreated?.(data.order);
      onToast(`Đã ghi nhận đơn ${data.order.orderCode} thành công!`);
      setSelectedItems([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi nhỏ khi gửi đơn.');
    } finally {
      setSubmitting(false);
    }
  }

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

  async function handleSendOrderToIg(order: CustomerOrder) {
    const msg = [
      `Chào ${shop.name} (${igDisplay}), mình vừa đặt đơn ${order.orderCode} trên web:`,
      `- Khách: ${order.customerName} · SĐT: ${order.phone}`,
      `- IG của mình: ${order.customerIg}`,
      `- Địa chỉ: ${order.address}`,
      `- Sản phẩm: ${order.productName}`,
      `Nhờ shop kiểm tra và báo tổng giúp mình nha!`,
    ].join('\n');
    const { copied } = await openInstagramWithMessage(igUsername, msg);
    onToast(
      copied
        ? `Đã chép mã đơn ${order.orderCode} & mở Instagram ${igDisplay} (Ctrl+V gửi ngay)!`
        : `Đang mở Instagram ${igDisplay}!`,
    );
  }

  const totalEstimate = selectedItems.reduce(
    (sum, it) => sum + it.product.price * it.quantity,
    0,
  );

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
              Nếu bạn chưa nhắn được qua Instagram {igDisplay}, hãy chọn món ngay trong danh sách
              hàng bên cạnh — đơn sẽ tự động lưu mã đơn, xuất sang Excel và gửi thông báo về email
              nhận đơn của shop.
            </p>
            <ul className="quick-order-notes">
              <li>Không cần thanh toán trước trên website.</li>
              <li>Chỉ nhận đặt các mẫu có trong danh sách hàng &amp; số điện thoại hợp lệ.</li>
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
                      Đơn đã lưu tự động vào bảng Excel của {shop.name}
                      {emailSentFlag ? ' & báo ngay về email chủ shop' : ''}.
                    </div>
                  </div>
                </div>

                {emailSentFlag && (
                  <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', color: '#13613c', fontWeight: 600 }}>
                    <MailCheck size={14} />
                    <span>Đã gửi thông báo tức thì tới email quản trị shop!</span>
                  </div>
                )}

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
                  <button
                    type="button"
                    className="btn-pick-card"
                    onClick={() => handleSendOrderToIg(submittedOrder)}
                  >
                    <Instagram size={15} />
                    <span>Gửi chi tiết đơn sang IG {igDisplay}</span>
                  </button>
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
                    <span>Số điện thoại (9–11 số) *</span>
                    <input
                      type="tel"
                      className="chat-input"
                      placeholder="Ví dụ: 0912345678"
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
                    <label htmlFor="quick-order-select">Chọn sản phẩm trong danh sách hàng *</label>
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

                  <div className="order-catalog-picker">
                    <select
                      id="quick-order-select"
                      className="chat-input"
                      value={dropdownProdId}
                      onChange={(e) => setDropdownProdId(e.target.value)}
                    >
                      {products.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({formatVnd(p.priceMin || p.price)} – {formatVnd(p.priceMax || p.price)})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn-pick-card"
                      onClick={() => handleAddDropdownProduct()}
                      disabled={products.length === 0}
                    >
                      <Plus size={14} />
                      <span>Thêm vào đơn</span>
                    </button>
                  </div>

                  {selectedItems.length > 0 ? (
                    <div className="order-selected-list">
                      {selectedItems.map((entry) => (
                        <div key={entry.product.id} className="order-selected-item">
                          <img src={entry.product.image} alt={entry.product.name} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div style={{ fontWeight: 600, fontSize: '13px' }}>{entry.product.name}</div>
                            <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                              ~{formatVnd(entry.product.price)} / {entry.product.unit}
                            </div>
                          </div>
                          <div className="qty-stepper" style={{ transform: 'scale(0.88)' }}>
                            <button
                              type="button"
                              onClick={() => updateItemQty(entry.product.id, -1)}
                              aria-label="Giảm"
                            >
                              −
                            </button>
                            <span>{entry.quantity}</span>
                            <button
                              type="button"
                              onClick={() => updateItemQty(entry.product.id, 1)}
                              aria-label="Tăng"
                            >
                              +
                            </button>
                          </div>
                          <button
                            type="button"
                            onClick={() => updateItemQty(entry.product.id, -entry.quantity)}
                            aria-label={`Bỏ ${entry.product.name}`}
                            style={{ border: 'none', background: 'none', color: '#a1253a' }}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      ))}
                      <div style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--ain-burgundy)', textAlign: 'right' }}>
                        Tổng tham khảo: ~{formatVnd(totalEstimate)}
                      </div>
                    </div>
                  ) : (
                    <div style={{ fontSize: '12.5px', color: 'var(--ink-muted)', padding: '6px 2px' }}>
                      Chọn sản phẩm ở ô trên rồi bấm <strong>“+ Thêm vào đơn”</strong> (bắt buộc chọn món trong danh sách của shop).
                    </div>
                  )}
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
                  <span>{submitting ? 'Đang lưu & báo shop...' : 'Gửi đơn đặt hàng'}</span>
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
