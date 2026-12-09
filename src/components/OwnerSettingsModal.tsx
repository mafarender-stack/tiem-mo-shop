import { useEffect, useState } from 'react';
import { Database, Package, Plus, RefreshCw, Settings, Trash2, X } from 'lucide-react';
import type { CategoryItem, Product, ShopInfo } from '../types';
import { formatVnd } from '../utils/instagram';

interface DbStatusInfo {
  ok: boolean;
  connected: boolean;
  engine: string;
  engineLabel: string;
  target: string;
  counts: {
    products: number;
    categories: number;
    inquiries: number;
    aiLogs: number;
  };
}

interface InquiryRecord {
  id: number;
  customerName: string;
  message: string;
  items: Array<{ id: string; name: string; quantity: number; price: number }>;
  totalEstimate: number;
  source: string;
  createdAt: string;
}

interface OwnerSettingsModalProps {
  open: boolean;
  shop: ShopInfo;
  products: Product[];
  categories: CategoryItem[];
  onClose: () => void;
  onSaved: (updated: ShopInfo) => void;
  onCatalogRefresh: () => void;
  onToast: (msg: string) => void;
}

type AdminTab = 'settings' | 'products' | 'inquiries';

export function OwnerSettingsModal({
  open,
  shop,
  products,
  categories,
  onClose,
  onSaved,
  onCatalogRefresh,
  onToast,
}: OwnerSettingsModalProps) {
  const [tab, setTab] = useState<AdminTab>('products');
  const [dbStatus, setDbStatus] = useState<DbStatusInfo | null>(null);

  // Tab 1: Settings
  const [name, setName] = useState(shop.name);
  const [instagramHandle, setInstagramHandle] = useState(
    shop.instagramHandle || (shop.handle || 'rookie_club26').replace(/^@+/, ''),
  );
  const [hours, setHours] = useState(shop.hours);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Tab 2: Add / Edit Products
  const [showAddForm, setShowAddForm] = useState(false);
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState('snack');
  const [newPriceMin, setNewPriceMin] = useState('');
  const [newPriceMax, setNewPriceMax] = useState('');
  const [newUnit, setNewUnit] = useState('món');
  const [newImage, setNewImage] = useState('/images/prod-gift-box.jpg');
  const [newShortDesc, setNewShortDesc] = useState('');
  const [newBadge, setNewBadge] = useState('');
  const [savingProd, setSavingProd] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editPriceMin, setEditPriceMin] = useState('');
  const [editPriceMax, setEditPriceMax] = useState('');
  const [editImage, setEditImage] = useState('');

  // Tab 3: Inquiries
  const [inquiries, setInquiries] = useState<InquiryRecord[]>([]);
  const [loadingInq, setLoadingInq] = useState(false);

  async function fetchDbAndInquiries() {
    try {
      const dbRes = await fetch('/api/db/status').then((r) => r.json());
      if (dbRes?.ok) setDbStatus(dbRes);
    } catch {
      // ignore
    }
    setLoadingInq(true);
    try {
      const inqRes = await fetch('/api/inquiries').then((r) => r.json());
      if (inqRes?.ok && Array.isArray(inqRes.inquiries)) {
        setInquiries(inqRes.inquiries);
      }
    } catch {
      // ignore
    } finally {
      setLoadingInq(false);
    }
  }

  useEffect(() => {
    setName(shop.name);
    setInstagramHandle(
      shop.instagramHandle || (shop.handle || 'rookie_club26').replace(/^@+/, ''),
    );
    setHours(shop.hours);
    setError('');
    if (open) {
      fetchDbAndInquiries();
    }
  }, [shop, open]);

  if (!open) return null;

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const resp = await fetch('/api/shop/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, instagramHandle, hours }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Không lưu được cài đặt.');
      }
      onSaved(data.shop);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi khi lưu.');
    } finally {
      setSaving(false);
    }
  }

  async function handleAddProduct(e: React.FormEvent) {
    e.preventDefault();
    setSavingProd(true);
    setError('');
    try {
      const resp = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: newName,
          category: newCategory,
          priceMin: Number(newPriceMin || 0),
          priceMax: Number(newPriceMax || newPriceMin || 0),
          unit: newUnit,
          image: newImage,
          shortDesc: newShortDesc,
          badge: newBadge,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Không thêm được sản phẩm.');
      }
      setNewName('');
      setNewPriceMin('');
      setNewPriceMax('');
      setNewShortDesc('');
      setNewBadge('');
      setShowAddForm(false);
      onCatalogRefresh();
      fetchDbAndInquiries();
      onToast(`Đã thêm "${data.product.name}" vào cơ sở dữ liệu!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi thêm sản phẩm.');
    } finally {
      setSavingProd(false);
    }
  }

  function startEditProduct(p: Product) {
    setEditingId(p.id);
    setEditPriceMin(String(p.priceMin || p.price));
    setEditPriceMax(String(p.priceMax || p.price));
    setEditImage(p.image);
  }

  async function handleSaveEditProduct(id: string) {
    try {
      const resp = await fetch(`/api/products/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          priceMin: Number(editPriceMin || 0),
          priceMax: Number(editPriceMax || editPriceMin || 0),
          image: editImage,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Lỗi cập nhật.');
      setEditingId(null);
      onCatalogRefresh();
      onToast(`Đã cập nhật "${data.product.name}"!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không cập nhật được.');
    }
  }

  async function handleDeleteProduct(p: Product) {
    try {
      const resp = await fetch(`/api/products/${encodeURIComponent(p.id)}`, {
        method: 'DELETE',
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Không xóa được.');
      onCatalogRefresh();
      fetchDbAndInquiries();
      onToast(`Đã xóa "${p.name}" khỏi kho.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xóa được sản phẩm.');
    }
  }

  const realCategories = categories.filter((c) => c.id !== 'all');

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="owner-settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card admin-modal-card">
        <button type="button" className="modal-close" onClick={onClose} aria-label="Đóng">
          <X size={18} />
        </button>

        <div className="admin-modal-head">
          <div>
            <h3
              id="owner-settings-title"
              style={{ margin: '0 0 4px', fontFamily: 'var(--font-display)', fontSize: '21px' }}
            >
              Quản lý shop &amp; Kho hàng {shop.name}
            </h3>
            <div className="db-status-row">
              <span
                className={`db-pill ${dbStatus?.engine === 'turso' ? 'turso' : 'sqlite'}`}
              >
                <Database size={12} />
                <span>
                  {dbStatus?.connected
                    ? `${dbStatus.engineLabel} · ${dbStatus.counts.products} SP · ${dbStatus.counts.inquiries} đơn hỏi`
                    : 'Đang kiểm tra kết nối DB...'}
                </span>
              </span>
            </div>
          </div>
        </div>

        <div className="admin-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'products'}
            className={`admin-tab-btn ${tab === 'products' ? 'active' : ''}`}
            onClick={() => setTab('products')}
          >
            <Package size={14} />
            <span>Kho sản phẩm ({products.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'inquiries'}
            className={`admin-tab-btn ${tab === 'inquiries' ? 'active' : ''}`}
            onClick={() => {
              setTab('inquiries');
              fetchDbAndInquiries();
            }}
          >
            <span>Đơn hỏi &amp; Pick ({inquiries.length})</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'settings'}
            className={`admin-tab-btn ${tab === 'settings' ? 'active' : ''}`}
            onClick={() => setTab('settings')}
          >
            <Settings size={14} />
            <span>Cài đặt IG</span>
          </button>
        </div>

        {error && (
          <div style={{ color: '#b43c5c', fontSize: '13px', marginBottom: '10px' }}>{error}</div>
        )}

        {tab === 'settings' && (
          <form onSubmit={handleSaveSettings} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <label style={{ fontSize: '13px', fontWeight: 600 }}>
              Tên cửa hàng
              <input
                type="text"
                className="chat-input"
                style={{ marginTop: '6px' }}
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>

            <label style={{ fontSize: '13px', fontWeight: 600 }}>
              Tài khoản Instagram nhận đơn (không cần @)
              <input
                type="text"
                className="chat-input"
                style={{ marginTop: '6px' }}
                value={instagramHandle}
                onChange={(e) => setInstagramHandle(e.target.value)}
                placeholder="rookie_club26"
                required
              />
            </label>

            <label style={{ fontSize: '13px', fontWeight: 600 }}>
              Giờ hỗ trợ khách hàng
              <input
                type="text"
                className="chat-input"
                style={{ marginTop: '6px' }}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            </label>

            <button type="submit" className="btn-primary" disabled={saving}>
              {saving ? 'Đang lưu vào DB...' : 'Lưu cài đặt'}
            </button>
          </form>
        )}

        {tab === 'products' && (
          <div className="admin-products-pane">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <span style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
                Thêm, sửa giá/ảnh thật hoặc xóa món đồng bộ trực tiếp với AI.
              </span>
              <button
                type="button"
                className="btn-primary"
                style={{ padding: '8px 13px', fontSize: '13px' }}
                onClick={() => setShowAddForm((v) => !v)}
              >
                <Plus size={14} />
                <span>{showAddForm ? 'Đóng form' : 'Thêm sản phẩm'}</span>
              </button>
            </div>

            {showAddForm && (
              <form className="admin-add-form" onSubmit={handleAddProduct}>
                <div className="admin-form-grid">
                  <input
                    type="text"
                    className="chat-input"
                    placeholder="Tên sản phẩm *"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    required
                  />
                  <select
                    className="chat-input"
                    value={newCategory}
                    onChange={(e) => setNewCategory(e.target.value)}
                  >
                    {realCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    className="chat-input"
                    placeholder="Giá thấp nhất (VND) *"
                    value={newPriceMin}
                    onChange={(e) => setNewPriceMin(e.target.value)}
                    required
                  />
                  <input
                    type="number"
                    className="chat-input"
                    placeholder="Giá cao nhất (VND)"
                    value={newPriceMax}
                    onChange={(e) => setNewPriceMax(e.target.value)}
                  />
                  <input
                    type="text"
                    className="chat-input"
                    placeholder="Đơn vị (ví dụ: thỏi, gói, set)"
                    value={newUnit}
                    onChange={(e) => setNewUnit(e.target.value)}
                  />
                  <input
                    type="text"
                    className="chat-input"
                    placeholder="Badge (tùy chọn)"
                    value={newBadge}
                    onChange={(e) => setNewBadge(e.target.value)}
                  />
                </div>
                <input
                  type="text"
                  className="chat-input"
                  placeholder="URL ảnh thật (https://... hoặc /images/...)"
                  value={newImage}
                  onChange={(e) => setNewImage(e.target.value)}
                />
                <input
                  type="text"
                  className="chat-input"
                  placeholder="Mô tả ngắn gọn về sản phẩm"
                  value={newShortDesc}
                  onChange={(e) => setNewShortDesc(e.target.value)}
                />
                <button type="submit" className="btn-primary" disabled={savingProd}>
                  {savingProd ? 'Đang lưu...' : 'Lưu vào Turso DB'}
                </button>
              </form>
            )}

            <div className="admin-list-scroll">
              {products.map((p) => (
                <div key={p.id} className="admin-prod-row">
                  <img src={p.image} alt={p.name} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: '13.5px' }}>{p.name}</div>
                    {editingId === p.id ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px' }}>
                        <input
                          type="number"
                          className="chat-input"
                          style={{ width: '105px', padding: '5px 8px' }}
                          value={editPriceMin}
                          onChange={(e) => setEditPriceMin(e.target.value)}
                          placeholder="Min"
                        />
                        <input
                          type="number"
                          className="chat-input"
                          style={{ width: '105px', padding: '5px 8px' }}
                          value={editPriceMax}
                          onChange={(e) => setEditPriceMax(e.target.value)}
                          placeholder="Max"
                        />
                        <input
                          type="text"
                          className="chat-input"
                          style={{ flex: 1, minWidth: '160px', padding: '5px 8px' }}
                          value={editImage}
                          onChange={(e) => setEditImage(e.target.value)}
                          placeholder="Link ảnh"
                        />
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ padding: '5px 10px', fontSize: '12px' }}
                          onClick={() => handleSaveEditProduct(p.id)}
                        >
                          Lưu
                        </button>
                        <button
                          type="button"
                          className="btn-pick-card"
                          style={{ padding: '5px 10px', fontSize: '12px' }}
                          onClick={() => setEditingId(null)}
                        >
                          Hủy
                        </button>
                      </div>
                    ) : (
                      <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                        ~{formatVnd(p.priceMin || p.price)} – {formatVnd(p.priceMax || p.price)} / {p.unit}
                      </div>
                    )}
                  </div>
                  {editingId !== p.id && (
                    <div style={{ display: 'flex', gap: '6px' }}>
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '6px 10px', fontSize: '12px' }}
                        onClick={() => startEditProduct(p)}
                      >
                        Sửa
                      </button>
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '6px 8px', color: '#a1253a' }}
                        onClick={() => handleDeleteProduct(p)}
                        aria-label={`Xóa ${p.name}`}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {tab === 'inquiries' && (
          <div className="admin-inquiries-pane">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <span style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
                Lưu tự động mỗi khi khách bấm đặt hàng hoặc gửi yêu cầu sang Instagram.
              </span>
              <button
                type="button"
                className="btn-pick-card"
                style={{ padding: '6px 10px', fontSize: '12px' }}
                onClick={fetchDbAndInquiries}
              >
                <RefreshCw size={13} />
                <span>Làm mới</span>
              </button>
            </div>
            <div className="admin-list-scroll">
              {loadingInq ? (
                <div style={{ padding: '20px', textAlign: 'center', color: 'var(--ink-muted)' }}>
                  Đang tải dữ liệu...
                </div>
              ) : inquiries.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '13.5px' }}>
                  Chưa có lượt hỏi đơn nào được lưu. Khi khách bấm “Mua qua Instagram” hoặc “Gửi thẳng sang Instagram”, đơn sẽ xuất hiện ở đây.
                </div>
              ) : (
                inquiries.map((inq) => (
                  <div key={inq.id} className="admin-inq-row">
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'var(--ink-muted)', marginBottom: '4px' }}>
                      <strong>{inq.customerName || 'Khách ghé shop'} · {inq.source}</strong>
                      <span>
                        {inq.totalEstimate > 0 ? `~${formatVnd(inq.totalEstimate)} · ` : ''}
                        {new Date(inq.createdAt).toLocaleString('vi-VN')}
                      </span>
                    </div>
                    <div style={{ fontSize: '13px', whiteSpace: 'pre-line', color: 'var(--ink-cocoa)' }}>
                      {inq.message}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
