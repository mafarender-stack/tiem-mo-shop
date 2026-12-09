import { useEffect, useState } from 'react';
import {
  Activity,
  Check,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  HardDriveDownload,
  Package,
  Plus,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CategoryItem, CustomerOrder, Product, ShopInfo } from '../types';
import { copyTextSafely, formatVnd } from '../utils/instagram';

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
    orders?: number;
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

type AdminTab = 'orders' | 'products' | 'inquiries' | 'system' | 'settings';

interface SystemLaneMetric {
  id: string;
  label: string;
  active: number;
  queued: number;
  maxConcurrent: number;
  peakConcurrent: number;
  totalRequests: number;
  rateLimited: number;
  rejectedBusy: number;
  errors: number;
  avgLatencyMs: number;
}

interface SystemStatusData {
  ok: boolean;
  customerDataProtected: boolean;
  traffic: {
    uptimeSeconds: number;
    memoryMb: { rss: number; heapUsed: number };
    lanes: Record<string, SystemLaneMetric>;
  };
  caches: {
    catalog: {
      active: boolean;
      hits: number;
      misses: number;
      sizeBytes: number;
      lastUpdatedAt: string | null;
    };
    ai: {
      entries: number;
      maxEntries: number;
      hits: number;
      misses: number;
    };
    providersActiveCount: number;
    providersOpenCircuits: string[];
  };
  dataHealth: {
    dbEngine: string;
    engineLabel: string;
    counts: {
      products: number;
      categories: number;
      inquiries: number;
      aiLogs: number;
      orders: number;
    };
    unsyncedOrders: number;
    needsNormalizationCount: number;
  };
}

interface NormalizeResultInfo {
  totalOrdersChecked: number;
  ordersNormalized: number;
  duplicateAlerts: Array<{
    orderCodeA: string;
    orderCodeB: string;
    customerName: string;
    phone: string;
    productName: string;
    minutesApart: number;
  }>;
  protectedCounts: { orders: number; inquiries: number; products: number };
}

const APPS_SCRIPT_SNIPPET = `function doPost(e) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(["Mã đơn", "Thời gian", "Tên khách hàng", "Địa chỉ", "SĐT", "Instagram", "Sản phẩm muốn mua", "Trạng thái"]);
  }
  var d = JSON.parse(e.postData.contents);
  sheet.appendRow([d.orderCode, d.createdAt, d.customerName, d.address, "'" + d.phone, d.customerIg, d.productName, d.status || "Mới"]);
  return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
}`;

const ORDER_STATUSES = ['Mới', 'Đã báo giá', 'Đã chốt', 'Đã giao', 'Đã hủy'];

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
  const [tab, setTab] = useState<AdminTab>('orders');
  const [dbStatus, setDbStatus] = useState<DbStatusInfo | null>(null);

  // Tab 1: Settings
  const [name, setName] = useState(shop.name);
  const [instagramHandle, setInstagramHandle] = useState(
    shop.instagramHandle || (shop.handle || 'rookie_club26').replace(/^@+/, ''),
  );
  const [hours, setHours] = useState(shop.hours);
  const [sheetsWebhookUrl, setSheetsWebhookUrl] = useState(shop.sheetsWebhookUrl || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  // Orders & Excel tab
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [showSheetsGuide, setShowSheetsGuide] = useState(false);
  const [showAppsScriptCode, setShowAppsScriptCode] = useState(false);
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [copiedFormula, setCopiedFormula] = useState(false);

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

  // Tab 4: System, Traffic Lanes & Safe Cache Control
  const [systemStatus, setSystemStatus] = useState<SystemStatusData | null>(null);
  const [loadingSystem, setLoadingSystem] = useState(false);
  const [clearingScope, setClearingScope] = useState('');
  const [normalizing, setNormalizing] = useState(false);
  const [pruningLogs, setPruningLogs] = useState(false);
  const [normalizeReport, setNormalizeReport] = useState<NormalizeResultInfo | null>(null);
  const [sysNotice, setSysNotice] = useState('');

  async function fetchSystemStatus() {
    setLoadingSystem(true);
    try {
      const res = await fetch('/api/system/status').then((r) => r.json());
      if (res?.ok) setSystemStatus(res);
    } catch {
      // ignore
    } finally {
      setLoadingSystem(false);
    }
  }

  async function fetchDbAndInquiries() {
    try {
      const dbRes = await fetch('/api/db/status').then((r) => r.json());
      if (dbRes?.ok) setDbStatus(dbRes);
    } catch {
      // ignore
    }
    setLoadingOrders(true);
    setLoadingInq(true);
    try {
      const [ordRes, inqRes] = await Promise.all([
        fetch('/api/orders').then((r) => r.json()),
        fetch('/api/inquiries').then((r) => r.json()),
      ]);
      if (ordRes?.ok && Array.isArray(ordRes.orders)) {
        setOrders(ordRes.orders);
      }
      if (inqRes?.ok && Array.isArray(inqRes.inquiries)) {
        setInquiries(inqRes.inquiries);
      }
    } catch {
      // ignore
    } finally {
      setLoadingOrders(false);
      setLoadingInq(false);
    }
  }

  useEffect(() => {
    setName(shop.name);
    setInstagramHandle(
      shop.instagramHandle || (shop.handle || 'rookie_club26').replace(/^@+/, ''),
    );
    setHours(shop.hours);
    setSheetsWebhookUrl(shop.sheetsWebhookUrl || '');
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
        body: JSON.stringify({ name, instagramHandle, hours, sheetsWebhookUrl }),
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

  async function handleSaveWebhookOnly() {
    setSavingWebhook(true);
    setError('');
    try {
      const resp = await fetch('/api/shop/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetsWebhookUrl }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Không lưu được Webhook.');
      }
      onSaved(data.shop);
      onToast('Đã lưu link đồng bộ Google Sheets!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi lưu Webhook.');
    } finally {
      setSavingWebhook(false);
    }
  }

  async function handleTestWebhook() {
    setTestingWebhook(true);
    setError('');
    try {
      const resp = await fetch('/api/orders/test-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl: sheetsWebhookUrl }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || `Không kết nối được (${data.status || 'lỗi'}).`);
      }
      onToast('Đã gửi 1 dòng thử nghiệm sang Google Sheets thành công!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi thử webhook.');
    } finally {
      setTestingWebhook(false);
    }
  }

  async function handleOrderStatusChange(orderId: number, status: string) {
    try {
      const resp = await fetch(`/api/orders/${orderId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Không cập nhật được.');
      setOrders((prev) => prev.map((o) => (o.id === orderId ? data.order : o)));
      onToast(`Đã đổi trạng thái ${data.order.orderCode} → ${status}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không cập nhật được trạng thái.');
    }
  }

  async function handleDeleteOrder(order: CustomerOrder) {
    try {
      const resp = await fetch(`/api/orders/${order.id}`, { method: 'DELETE' });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Không xóa được đơn.');
      setOrders((prev) => prev.filter((o) => o.id !== order.id));
      fetchDbAndInquiries();
      onToast(`Đã xóa đơn ${order.orderCode}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xóa được đơn hàng.');
    }
  }

  const originUrl =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://ain-korea.onrender.com';
  const importDataFormula = `=IMPORTDATA("${originUrl}/api/orders/export.csv")`;

  async function handleClearSafeCache(scope: 'all' | 'ai' | 'catalog' | 'circuits') {
    setClearingScope(scope);
    setError('');
    setSysNotice('');
    try {
      const resp = await fetch('/api/system/cache/clear', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scope }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Không xoá được bộ đệm.');
      const ordersKept = data.protectedCounts?.orders ?? 0;
      const scopeLabel =
        scope === 'ai'
          ? 'bộ đệm AI'
          : scope === 'catalog'
            ? 'bộ đệm Kho hàng'
            : scope === 'circuits'
              ? 'mạch kết nối AI'
              : 'toàn bộ bộ đệm RAM';
      const msg = `Đã xoá ${scopeLabel} — Bảo toàn 100% dữ liệu (${ordersKept} đơn khách, ${data.protectedCounts?.products ?? 0} sản phẩm).`;
      setSysNotice(msg);
      onToast(msg);
      fetchSystemStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi xoá bộ đệm.');
    } finally {
      setClearingScope('');
    }
  }

  async function handleNormalizeCustomerData() {
    setNormalizing(true);
    setError('');
    setSysNotice('');
    try {
      const resp = await fetch('/api/system/data/normalize', { method: 'POST' });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Không xử lý được dữ liệu.');
      setNormalizeReport(data);
      const msg = `Đã kiểm tra ${data.totalOrdersChecked} đơn (chuẩn hoá ${data.ordersNormalized} đơn, không xoá đơn nào).`;
      setSysNotice(msg);
      onToast(msg);
      fetchDbAndInquiries();
      fetchSystemStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi chuẩn hoá dữ liệu.');
    } finally {
      setNormalizing(false);
    }
  }

  async function handlePruneOldAiLogs() {
    setPruningLogs(true);
    setError('');
    setSysNotice('');
    try {
      const resp = await fetch('/api/system/data/prune-ai-logs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ days: 30 }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Không dọn được log AI.');
      const msg = `Đã dọn ${data.prunedAiLogs} log AI cũ (>30 ngày) — Đơn khách (${data.protectedCounts?.orders ?? 0}) giữ nguyên 100%.`;
      setSysNotice(msg);
      onToast(msg);
      fetchSystemStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi dọn log AI.');
    } finally {
      setPruningLogs(false);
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
                    ? `${dbStatus.engineLabel} · ${dbStatus.counts.products} SP · ${dbStatus.counts.orders ?? orders.length} đơn đặt`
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
            aria-selected={tab === 'orders'}
            className={`admin-tab-btn ${tab === 'orders' ? 'active' : ''}`}
            onClick={() => {
              setTab('orders');
              fetchDbAndInquiries();
            }}
          >
            <FileSpreadsheet size={14} />
            <span>Đơn đặt &amp; Excel ({orders.length})</span>
          </button>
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
            aria-selected={tab === 'system'}
            className={`admin-tab-btn ${tab === 'system' ? 'active' : ''}`}
            onClick={() => {
              setTab('system');
              fetchSystemStatus();
            }}
          >
            <Activity size={14} />
            <span>Hệ thống &amp; Bộ đệm</span>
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

        {tab === 'orders' && (
          <div className="admin-orders-pane">
            <div className="admin-orders-toolbar">
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
                <a
                  href="/api/orders/export.xls"
                  download="AIN-don-hang.xls"
                  className="btn-primary"
                  style={{ padding: '8px 13px', fontSize: '13px', textDecoration: 'none' }}
                >
                  <Download size={14} />
                  <span>Tải Excel (.xls)</span>
                </a>
                <a
                  href="/api/orders/export.csv"
                  download="AIN-don-hang.csv"
                  className="btn-pick-card"
                  style={{ padding: '8px 12px', fontSize: '12.5px', textDecoration: 'none' }}
                >
                  <FileSpreadsheet size={14} />
                  <span>Tải CSV</span>
                </a>
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ padding: '8px 12px', fontSize: '12.5px' }}
                  onClick={() => setShowSheetsGuide((v) => !v)}
                >
                  <span>{showSheetsGuide ? 'Ẩn cấu hình Google Sheets' : 'Tự động đổ vào Google Sheets'}</span>
                </button>
              </div>
              <button
                type="button"
                className="btn-pick-card"
                style={{ padding: '7px 11px', fontSize: '12.5px' }}
                onClick={fetchDbAndInquiries}
              >
                <RefreshCw size={13} />
                <span>Làm mới</span>
              </button>
            </div>

            {showSheetsGuide && (
              <div className="sheets-sync-card">
                <div style={{ fontWeight: 700, fontSize: '13.5px', marginBottom: '6px' }}>
                  Cách tự động đồng bộ đơn sang Google Sheets / Excel:
                </div>
                <div style={{ fontSize: '12.5px', color: 'var(--ink-muted)', marginBottom: '8px' }}>
                  <strong>Cách 1 (Nhanh 5 giây):</strong> Mở 1 file Google Sheets trống, dán công thức này vào ô <code>A1</code> — đơn mới sẽ tự cập nhật vào bảng:
                </div>
                <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginBottom: '12px' }}>
                  <input
                    type="text"
                    readOnly
                    className="chat-input"
                    style={{ fontSize: '12px', padding: '7px 10px' }}
                    value={importDataFormula}
                  />
                  <button
                    type="button"
                    className="btn-pick-card"
                    style={{ padding: '7px 10px', fontSize: '12px', flexShrink: 0 }}
                    onClick={async () => {
                      await copyTextSafely(importDataFormula);
                      setCopiedFormula(true);
                      setTimeout(() => setCopiedFormula(false), 1800);
                      onToast('Đã sao chép công thức Google Sheets!');
                    }}
                  >
                    {copiedFormula ? <Check size={13} /> : <Copy size={13} />}
                    <span>{copiedFormula ? 'Đã chép' : 'Chép'}</span>
                  </button>
                </div>

                <div style={{ fontSize: '12.5px', color: 'var(--ink-muted)', marginBottom: '6px' }}>
                  <strong>Cách 2 (Đẩy tức thì 0 giây qua Apps Script Webhook):</strong> Dán URL Web App Google Apps Script vào đây:
                </div>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '6px' }}>
                  <input
                    type="url"
                    className="chat-input"
                    style={{ flex: 1, minWidth: '210px', fontSize: '12.5px', padding: '7px 10px' }}
                    placeholder="https://script.google.com/macros/s/.../exec"
                    value={sheetsWebhookUrl}
                    onChange={(e) => setSheetsWebhookUrl(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ padding: '7px 12px', fontSize: '12.5px' }}
                    disabled={savingWebhook}
                    onClick={handleSaveWebhookOnly}
                  >
                    {savingWebhook ? 'Đang lưu...' : 'Lưu Webhook'}
                  </button>
                  <button
                    type="button"
                    className="btn-pick-card"
                    style={{ padding: '7px 11px', fontSize: '12.5px' }}
                    disabled={testingWebhook || !sheetsWebhookUrl.trim()}
                    onClick={handleTestWebhook}
                  >
                    {testingWebhook ? 'Đang thử...' : 'Test gửi thử'}
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAppsScriptCode((v) => !v)}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: 'var(--ain-burgundy)',
                    fontSize: '12px',
                    fontWeight: 600,
                    padding: 0,
                  }}
                >
                  {showAppsScriptCode ? 'Ẩn mã Apps Script' : 'Xem 8 dòng mã Google Apps Script để tạo Webhook →'}
                </button>
                {showAppsScriptCode && (
                  <pre className="apps-script-pre">{APPS_SCRIPT_SNIPPET}</pre>
                )}
              </div>
            )}

            <div className="admin-list-scroll">
              {loadingOrders ? (
                <div style={{ padding: '20px', textAlign: 'center', color: 'var(--ink-muted)' }}>
                  Đang tải đơn hàng...
                </div>
              ) : orders.length === 0 ? (
                <div style={{ padding: '24px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '13.5px' }}>
                  Chưa có đơn nào từ Form đặt hàng nhanh. Khi khách gửi đơn, thông tin sẽ tự động hiển thị tại đây và sẵn sàng tải về file Excel.
                </div>
              ) : (
                orders.map((o) => (
                  <div key={o.id} className="admin-order-row">
                    <div className="admin-order-head">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <strong>{o.orderCode}</strong>
                        <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                          {new Date(o.createdAt).toLocaleString('vi-VN')}
                        </span>
                        {o.sheetSynced && (
                          <span className="sheet-sync-badge">✓ Đã đẩy Sheet</span>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                        <select
                          className="order-status-select"
                          value={o.status}
                          onChange={(e) => handleOrderStatusChange(o.id, e.target.value)}
                          aria-label={`Trạng thái ${o.orderCode}`}
                        >
                          {ORDER_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn-pick-card"
                          style={{ padding: '4px 7px', color: '#a1253a' }}
                          onClick={() => handleDeleteOrder(o)}
                          aria-label={`Xóa đơn ${o.orderCode}`}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                    <div className="admin-order-body">
                      <div>
                        <strong>Khách:</strong> {o.customerName} · <strong>SĐT:</strong> {o.phone} ·{' '}
                        <strong>IG:</strong> {o.customerIg}
                      </div>
                      <div>
                        <strong>Địa chỉ:</strong> {o.address}
                      </div>
                      <div>
                        <strong>Sản phẩm muốn mua:</strong> {o.productName}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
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

        {tab === 'system' && (
          <div className="admin-system-pane">
            <div className="sys-safety-banner">
              <ShieldCheck size={18} style={{ flexShrink: 0 }} />
              <div>
                <strong>Cam kết bảo vệ 100% dữ liệu khách hàng:</strong> Xoá bộ đệm &amp; phân luồng chỉ dọn RAM tạm thời — <strong>TUYỆT ĐỐI KHÔNG xoá</strong> đơn hàng, thông tin khách hay kho sản phẩm trên Turso.
              </div>
            </div>

            {sysNotice && <div className="sys-notice-ok">{sysNotice}</div>}

            <div className="sys-section-card">
              <div className="sys-section-head">
                <strong>1. Phân luồng xử lý tách biệt (Traffic Lanes)</strong>
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ padding: '5px 10px', fontSize: '12px' }}
                  onClick={fetchSystemStatus}
                  disabled={loadingSystem}
                >
                  <RefreshCw size={12} />
                  <span>{loadingSystem ? 'Đang tải...' : 'Làm mới'}</span>
                </button>
              </div>
              {systemStatus && (
                <>
                  <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginBottom: '8px' }}>
                    RAM: <strong>{systemStatus.traffic.memoryMb.heapUsed} MB</strong> / {systemStatus.traffic.memoryMb.rss} MB RSS · Uptime: <strong>{systemStatus.traffic.uptimeSeconds}s</strong>
                  </div>
                  <div className="sys-lane-grid">
                    {(['orders', 'ai', 'catalog_admin'] as const).map((laneKey) => {
                      const lane = systemStatus.traffic.lanes[laneKey];
                      if (!lane) return null;
                      return (
                        <div key={lane.id} className="sys-lane-card">
                          <div style={{ fontWeight: 700, fontSize: '12.5px', color: 'var(--ain-burgundy)' }}>
                            {lane.label}
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--ink-cocoa)', marginTop: '4px' }}>
                            Đang chạy: <strong>{lane.active}/{lane.maxConcurrent}</strong> · Hàng chờ: <strong>{lane.queued}</strong>
                          </div>
                          <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)', marginTop: '2px' }}>
                            Tổng: {lane.totalRequests} lượt · TB {lane.avgLatencyMs}ms · Chặn quá tải: {lane.rateLimited}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>

            <div className="sys-section-card">
              <div className="sys-section-head">
                <strong>2. Xoá bộ đệm RAM an toàn (Zero Data Loss)</strong>
                {systemStatus && (
                  <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                    Kho RAM: {systemStatus.caches.catalog.active ? `${Math.round(systemStatus.caches.catalog.sizeBytes / 1024)}KB (${systemStatus.caches.catalog.hits} hit)` : 'Trống'} · AI RAM: {systemStatus.caches.ai.entries}/{systemStatus.caches.ai.maxEntries} mẫu
                  </span>
                )}
              </div>
              <div className="sys-actions-row">
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ fontSize: '12.5px', padding: '7px 12px' }}
                  disabled={Boolean(clearingScope)}
                  onClick={() => handleClearSafeCache('ai')}
                >
                  Xoá bộ đệm AI
                </button>
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ fontSize: '12.5px', padding: '7px 12px' }}
                  disabled={Boolean(clearingScope)}
                  onClick={() => handleClearSafeCache('catalog')}
                >
                  Xoá bộ đệm Kho hàng
                </button>
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ fontSize: '12.5px', padding: '7px 12px' }}
                  disabled={Boolean(clearingScope)}
                  onClick={() => handleClearSafeCache('circuits')}
                >
                  Reset mạch AI
                </button>
                <button
                  type="button"
                  className="btn-primary"
                  style={{ fontSize: '12.5px', padding: '8px 14px' }}
                  disabled={Boolean(clearingScope)}
                  onClick={() => handleClearSafeCache('all')}
                >
                  <Trash2 size={13} />
                  <span>{clearingScope ? 'Đang xoá RAM...' : 'Xoá toàn bộ bộ đệm (An toàn)'}</span>
                </button>
              </div>
            </div>

            <div className="sys-section-card">
              <div className="sys-section-head">
                <strong>3. Xử lý &amp; Sao lưu dữ liệu khách hàng</strong>
                {systemStatus && (
                  <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                    {systemStatus.dataHealth.counts.orders} đơn đặt · {systemStatus.dataHealth.needsNormalizationCount} cần chuẩn hoá · {systemStatus.dataHealth.counts.aiLogs} log AI
                  </span>
                )}
              </div>
              <div className="sys-actions-row">
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ fontSize: '12.5px', padding: '7px 12px' }}
                  disabled={normalizing}
                  onClick={handleNormalizeCustomerData}
                >
                  <Sparkles size={13} />
                  <span>{normalizing ? 'Đang chuẩn hoá...' : 'Chuẩn hoá SĐT / @IG / Khoảng trắng'}</span>
                </button>
                <a
                  href="/api/system/backup.json"
                  download
                  className="btn-primary"
                  style={{ fontSize: '12.5px', padding: '8px 13px', textDecoration: 'none' }}
                >
                  <HardDriveDownload size={13} />
                  <span>Tải bản sao lưu toàn bộ (.json)</span>
                </a>
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ fontSize: '12.5px', padding: '7px 12px' }}
                  disabled={pruningLogs}
                  onClick={handlePruneOldAiLogs}
                >
                  {pruningLogs ? 'Đang dọn...' : 'Dọn log AI cũ (>30 ngày)'}
                </button>
              </div>
              {normalizeReport && normalizeReport.duplicateAlerts.length > 0 && (
                <div className="sys-dup-alert">
                  <strong>Cảnh báo nghi trùng đơn (chỉ báo để shop kiểm tra, không tự xoá):</strong>
                  {normalizeReport.duplicateAlerts.map((d) => (
                    <div key={`${d.orderCodeA}-${d.orderCodeB}`}>
                      • {d.orderCodeA} &amp; {d.orderCodeB} ({d.customerName} · {d.phone} · cách {d.minutesApart} phút)
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
