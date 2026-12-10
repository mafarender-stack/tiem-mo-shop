import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bell,
  BellRing,
  Check,
  Database,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  ImagePlus,
  Instagram,
  KeyRound,
  Lock,
  LogOut,
  Package,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { CategoryItem, Product, ShopInfo, StoreId } from '../types';
import { formatVnd } from '../utils/instagram';
import { CUSTOM_DELIVERY_OPTION, DELIVERY_METHODS, VIETNAM_PROVINCES } from '../utils/provinces';
import { ADMIN_STORE_OPTIONS, PRESET_STORES } from '../utils/stores';
import { playShopOrderChime, showLocalOrderNotification } from '../utils/webPush';

interface DbStatusInfo {
  ok: boolean;
  connected: boolean;
  zeroUserDataMode?: boolean;
  customerDataStored?: boolean;
  engine: string;
  engineLabel: string;
  target: string;
  counts: {
    products: number;
    categories: number;
  };
}

interface AdminUser {
  id: number;
  username: string;
  displayName: string;
}

export type AdminTab = 'notifications' | 'products' | 'sales' | 'system' | 'settings';

interface EphemeralAlertItem {
  id: number;
  source: string;
  title: string;
  body: string;
  createdAt: string;
  isRead: boolean;
}

interface ConfirmedSaleRecord {
  id: number;
  saleCode: string;
  productSummary: string;
  totalQuantity: number;
  totalAmount: number;
  province: string;
  deliveryMethod: string;
  deliveryArea: string;
  staffNote: string;
  confirmedBy: string;
  confirmedAt: string;
}

interface ConfirmedSalesSummary {
  totalOrders: number;
  totalItems: number;
  totalRevenue: number;
  byProvince: Array<{ province: string; count: number; revenue: number }>;
}

interface LocalDeliveryDetail {
  localDeliveryAddress: string;
  localStaffInfo: string;
}

const LOCAL_STAFF_DELIVERY_KEY = 'ain_staff_local_delivery_v1';

function getLocalDeliveryMap(): Record<string, LocalDeliveryDetail> {
  try {
    const raw = localStorage.getItem(LOCAL_STAFF_DELIVERY_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveLocalDeliveryEntry(saleCode: string, detail: LocalDeliveryDetail) {
  try {
    const map = getLocalDeliveryMap();
    if (detail.localDeliveryAddress.trim() || detail.localStaffInfo.trim()) {
      map[saleCode] = {
        localDeliveryAddress: detail.localDeliveryAddress.trim(),
        localStaffInfo: detail.localStaffInfo.trim(),
      };
      localStorage.setItem(LOCAL_STAFF_DELIVERY_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore storage quota errors
  }
}

function removeLocalDeliveryEntry(saleCode: string) {
  try {
    const map = getLocalDeliveryMap();
    if (map[saleCode]) {
      delete map[saleCode];
      localStorage.setItem(LOCAL_STAFF_DELIVERY_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore
  }
}

function escapeHtmlCell(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeCsvCell(val: unknown): string {
  const s = String(val ?? '').replace(/\r?\n/g, ' ');
  return /[",]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

interface OwnerSettingsModalProps {
  open: boolean;
  initialTab?: AdminTab;
  shop: ShopInfo;
  products: Product[];
  categories: CategoryItem[];
  onClose: () => void;
  onSaved: (updated: ShopInfo) => void;
  onCatalogRefresh: () => void;
  onAdminAuthChange?: (isAuth: boolean) => void;
  onAlertsUpdated?: (
    unreadCount: number,
    ticker: Array<{ id: number; title: string; body: string }>,
  ) => void;
  onToast: (msg: string) => void;
}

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
    zeroUserDataMode?: boolean;
    customerDataStored?: boolean;
    counts: {
      products: number;
      categories: number;
    };
  };
}

async function compressImageToDataUrl(file: File): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không đọc được tệp ảnh này.'));
      el.src = objectUrl;
    });
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ nén ảnh.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.84);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function OwnerSettingsModal({
  open,
  initialTab,
  shop,
  products,
  categories,
  onClose,
  onSaved,
  onCatalogRefresh,
  onAdminAuthChange,
  onAlertsUpdated,
  onToast,
}: OwnerSettingsModalProps) {
  const [authChecked, setAuthChecked] = useState(false);
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [loginUsername, setLoginUsername] = useState('admin');
  const [loginPassword, setLoginPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState<AdminTab>('products');
  const [dbStatus, setDbStatus] = useState<DbStatusInfo | null>(null);
  const [error, setError] = useState('');

  // Shop settings + branding + logo/AVT + Instagram + contact + external order URL
  const [name, setName] = useState(shop.name);
  const [tagline, setTagline] = useState(shop.tagline || '');
  const [instagramHandle, setInstagramHandle] = useState(
    shop.instagramHandle || (shop.handle || 'ain2026_').replace(/^@+/, ''),
  );
  const [instagramUrl, setInstagramUrl] = useState(
    shop.instagramUrl || 'https://www.instagram.com/ain2026_?avpt=MWVmbTF2bjAzdGV4eA%3D%3D',
  );
  const [logoImage, setLogoImage] = useState(shop.logoImage || '/images/ain-logo.jpg?v=da4');
  const [avatarImage, setAvatarImage] = useState(shop.avatarImage || '/images/ain-avatar.jpg');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [hours, setHours] = useState(shop.hours);
  const [location, setLocation] = useState(shop.location || '');
  const [contactNote, setContactNote] = useState(shop.contactNote || '');
  const [greeting, setGreeting] = useState(shop.greeting || '');
  const [externalOrderUrl, setExternalOrderUrl] = useState(shop.externalOrderUrl || '');
  const [saving, setSaving] = useState(false);

  const [newUsernameInput, setNewUsernameInput] = useState('');
  const [curPassword, setCurPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  // Full Product Studio (Create + Edit + Hide/Show)
  const [adminProducts, setAdminProducts] = useState<Product[]>([]);
  const [prodSearch, setProdSearch] = useState('');
  const [showProdEditor, setShowProdEditor] = useState(false);
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [formName, setFormName] = useState('');
  const [formCategory, setFormCategory] = useState('snack');
  const [formPriceMin, setFormPriceMin] = useState('');
  const [formPriceMax, setFormPriceMax] = useState('');
  const [formUnit, setFormUnit] = useState('món');
  const [formBadge, setFormBadge] = useState('');
  const [formImage, setFormImage] = useState('/images/prod-gift-box.jpg');
  const [formImages, setFormImages] = useState<string[]>(['/images/prod-gift-box.jpg']);
  const [extraPhotoUrl, setExtraPhotoUrl] = useState('');
  const [formStores, setFormStores] = useState<StoreId[]>(['oliveyoung', 'daiso']);
  const [customStoreInput, setCustomStoreInput] = useState('');
  const [formShortDesc, setFormShortDesc] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formDetailsText, setFormDetailsText] = useState('');
  const [formTagsText, setFormTagsText] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingProd, setSavingProd] = useState(false);

  // RAM Ephemeral Signal Alerts (Zero-PII)
  const [alerts, setAlerts] = useState<EphemeralAlertItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadingAlerts, setLoadingAlerts] = useState(false);
  const [testingAlert, setTestingAlert] = useState(false);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | 'unsupported'>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  );

  // Confirmed Sales Stats & Client-Side Excel Export (2-layer zero-PII Cloud)
  const [sales, setSales] = useState<ConfirmedSaleRecord[]>([]);
  const [salesSummary, setSalesSummary] = useState<ConfirmedSalesSummary>({
    totalOrders: 0,
    totalItems: 0,
    totalRevenue: 0,
    byProvince: [],
  });
  const [loadingSales, setLoadingSales] = useState(false);
  const [savingSale, setSavingSale] = useState(false);
  const [salesProvinceFilter, setSalesProvinceFilter] = useState('all');
  const [saleDropdownProdId, setSaleDropdownProdId] = useState('');
  const [salePickedItems, setSalePickedItems] = useState<Array<{ product: Product; quantity: number }>>([]);
  const [saleCustomText, setSaleCustomText] = useState('');
  const [saleAmountInput, setSaleAmountInput] = useState('');
  const [saleProvince, setSaleProvince] = useState(VIETNAM_PROVINCES[0]);
  const [saleDeliveryMethod, setSaleDeliveryMethod] = useState(DELIVERY_METHODS[0]);
  const [saleCustomDelivery, setSaleCustomDelivery] = useState('');
  const [saleDeliveryArea, setSaleDeliveryArea] = useState('');
  const [saleStaffNote, setSaleStaffNote] = useState('');
  const [saleLocalAddress, setSaleLocalAddress] = useState('');
  const [saleLocalStaffInfo, setSaleLocalStaffInfo] = useState('');
  const [saleConfirmed, setSaleConfirmed] = useState(false);
  const [localDeliveryMap, setLocalDeliveryMap] = useState<Record<string, LocalDeliveryDetail>>(() =>
    getLocalDeliveryMap(),
  );

  // System & Safe Cache Control
  const [systemStatus, setSystemStatus] = useState<SystemStatusData | null>(null);
  const [loadingSystem, setLoadingSystem] = useState(false);
  const [clearingScope, setClearingScope] = useState('');
  const [sysNotice, setSysNotice] = useState('');

  async function loadConfirmedSales() {
    setLoadingSales(true);
    try {
      const res = await fetch('/api/admin/sales').then((r) => r.json());
      if (res?.ok) {
        setSales(Array.isArray(res.sales) ? res.sales : []);
        if (res.summary) setSalesSummary(res.summary);
        setLocalDeliveryMap(getLocalDeliveryMap());
      }
    } catch {
      // ignore
    } finally {
      setLoadingSales(false);
    }
  }

  async function loadAlerts() {
    setLoadingAlerts(true);
    try {
      const res = await fetch('/api/admin/alerts').then((r) => r.json());
      if (res?.ok) {
        const list = Array.isArray(res.alerts) ? res.alerts : [];
        const count = Number(res.unreadCount || 0);
        const ticker = Array.isArray(res.tickerItems) ? res.tickerItems : [];
        setAlerts(list);
        setUnreadCount(count);
        onAlertsUpdated?.(count, ticker);
      }
    } catch {
      // ignore
    } finally {
      setLoadingAlerts(false);
    }
  }

  async function loadProtectedAdminData() {
    try {
      const [dbRes, prodsRes] = await Promise.all([
        fetch('/api/db/status').then((r) => r.json()),
        fetch('/api/admin/products').then((r) => r.json()),
      ]);
      if (dbRes?.ok) setDbStatus(dbRes);
      if (prodsRes?.ok && Array.isArray(prodsRes.products)) {
        setAdminProducts(prodsRes.products);
        if (!saleDropdownProdId && prodsRes.products.length > 0) {
          setSaleDropdownProdId(prodsRes.products[0].id);
        }
      }
      await Promise.all([loadAlerts(), loadConfirmedSales()]);
    } catch {
      // ignore
    }
  }

  async function checkAdminSession() {
    setAuthChecked(false);
    setError('');
    try {
      const res = await fetch('/api/admin/me').then((r) => r.json());
      if (res?.authenticated && res.user) {
        setAdminUser(res.user);
        onAdminAuthChange?.(true);
        setNewUsernameInput(res.user.username);
        if (res.secrets) {
          setExternalOrderUrl(res.secrets.externalOrderUrl || '');
        }
        await loadProtectedAdminData();
      } else {
        setAdminUser(null);
        onAdminAuthChange?.(false);
      }
    } catch {
      setAdminUser(null);
    } finally {
      setAuthChecked(true);
    }
  }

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

  useEffect(() => {
    setName(shop.name);
    setTagline(shop.tagline || '');
    setInstagramHandle(
      shop.instagramHandle || (shop.handle || 'ain2026_').replace(/^@+/, ''),
    );
    setInstagramUrl(
      shop.instagramUrl || 'https://www.instagram.com/ain2026_?avpt=MWVmbTF2bjAzdGV4eA%3D%3D',
    );
    setLogoImage(shop.logoImage || '/images/ain-logo.jpg?v=da4');
    setAvatarImage(shop.avatarImage || '/images/ain-avatar.jpg');
    setHours(shop.hours);
    setLocation(shop.location || '');
    setContactNote(shop.contactNote || '');
    setGreeting(shop.greeting || '');
    setExternalOrderUrl(shop.externalOrderUrl || '');
    setError('');
    if (open) {
      if (initialTab) setTab(initialTab);
      checkAdminSession();
    }
  }, [shop, open, initialTab]);

  const displayProducts = useMemo(() => {
    const source = adminProducts.length > 0 ? adminProducts : products;
    const q = prodSearch.trim().toLowerCase();
    if (!q) return source;
    return source.filter((p) =>
      `${p.name} ${p.shortDesc} ${p.category} ${(p.tags || []).join(' ')}`.toLowerCase().includes(q),
    );
  }, [adminProducts, products, prodSearch]);

  if (!open) return null;

  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault();
    setLoggingIn(true);
    setError('');
    try {
      const resp = await fetch('/api/admin/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: loginUsername.trim(), password: loginPassword }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Sai tài khoản hoặc mật khẩu.');
      }
      setAdminUser(data.user);
      onAdminAuthChange?.(true);
      setNewUsernameInput(data.user.username);
      if (data.secrets) {
        setExternalOrderUrl(data.secrets.externalOrderUrl || '');
      }
      setLoginPassword('');
      onToast(`Chào mừng ${data.user.displayName} đã đăng nhập!`);
      await loadProtectedAdminData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không đăng nhập được.');
    } finally {
      setLoggingIn(false);
    }
  }

  async function handleAdminLogout() {
    await fetch('/api/admin/logout', { method: 'POST' }).catch(() => {});
    setAdminUser(null);
    setAdminProducts([]);
    setSystemStatus(null);
    setAlerts([]);
    setUnreadCount(0);
    setSales([]);
    setSalesSummary({ totalOrders: 0, totalItems: 0, totalRevenue: 0, byProvince: [] });
    onAlertsUpdated?.(0, []);
    onAdminAuthChange?.(false);
    onToast('Đã đăng xuất tài khoản Quản trị.');
  }

  function handleAddSaleProduct() {
    const pid = saleDropdownProdId || displayProducts[0]?.id;
    const found = displayProducts.find((p) => p.id === pid);
    if (!found) return;
    setSalePickedItems((prev) => {
      const idx = prev.findIndex((x) => x.product.id === found.id);
      const next =
        idx >= 0
          ? prev.map((x, i) => (i === idx ? { ...x, quantity: Math.min(99, x.quantity + 1) } : x))
          : [...prev, { product: found, quantity: 1 }];
      const autoSum = next.reduce((s, it) => s + it.product.price * it.quantity, 0);
      setSaleAmountInput(String(autoSum));
      return next;
    });
  }

  function handleUpdateSaleItemQty(productId: string, delta: number) {
    setSalePickedItems((prev) => {
      const next = prev
        .map((it) =>
          it.product.id === productId
            ? { ...it, quantity: Math.max(0, Math.min(99, it.quantity + delta)) }
            : it,
        )
        .filter((it) => it.quantity > 0);
      const autoSum = next.reduce((s, it) => s + it.product.price * it.quantity, 0);
      setSaleAmountInput(autoSum > 0 ? String(autoSum) : '');
      return next;
    });
  }

  async function handleSaveConfirmedSale(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    if (!saleConfirmed) {
      setError('Bắt buộc tick xác nhận khách ĐÃ MUA HÀNG trước khi ghi vào file Excel thống kê.');
      return;
    }

    const parts: string[] = salePickedItems.map((it) => `${it.quantity}x ${it.product.name}`);
    if (saleCustomText.trim()) parts.push(saleCustomText.trim());
    const productSummary = parts.join(' + ');
    if (!productSummary) {
      setError('Vui lòng chọn ít nhất 1 sản phẩm hoặc nhập tên món khách đã mua.');
      return;
    }

    const totalQuantity = Math.max(
      1,
      salePickedItems.reduce((s, it) => s + it.quantity, 0) + (saleCustomText.trim() && salePickedItems.length === 0 ? 1 : 0),
    );
    const totalAmount = Math.max(
      0,
      Number(saleAmountInput) || salePickedItems.reduce((s, it) => s + it.product.price * it.quantity, 0),
    );

    setSavingSale(true);
    try {
      const finalDeliveryMethod =
        saleDeliveryMethod === CUSTOM_DELIVERY_OPTION
          ? saleCustomDelivery.trim() || 'Hình thức giao khác'
          : saleDeliveryMethod;
      const resp = await fetch('/api/admin/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          confirmed: true,
          productSummary,
          totalQuantity,
          totalAmount,
          province: saleProvince,
          deliveryMethod: finalDeliveryMethod,
          deliveryArea: saleDeliveryArea.trim(),
          staffNote: saleStaffNote.trim(),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Không ghi nhận được đơn đã mua.');
      }

      saveLocalDeliveryEntry(data.sale.saleCode, {
        localDeliveryAddress: saleLocalAddress,
        localStaffInfo: saleLocalStaffInfo,
      });

      setSalePickedItems([]);
      setSaleCustomText('');
      setSaleAmountInput('');
      setSaleCustomDelivery('');
      setSaleDeliveryArea('');
      setSaleStaffNote('');
      setSaleLocalAddress('');
      setSaleLocalStaffInfo('');
      setSaleConfirmed(false);

      await Promise.all([loadConfirmedSales(), loadProtectedAdminData()]);
      onToast(`Đã xác nhận đã mua & lưu thống kê (${data.sale.saleCode} · ${data.sale.province})!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi ghi nhận đơn đã mua.');
    } finally {
      setSavingSale(false);
    }
  }

  async function handleDeleteConfirmedSale(sale: ConfirmedSaleRecord) {
    setError('');
    try {
      const resp = await fetch(`/api/admin/sales/${sale.id}`, { method: 'DELETE' });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Không xoá được.');
      removeLocalDeliveryEntry(sale.saleCode);
      await loadConfirmedSales();
      onToast(`Đã xoá bản ghi ${sale.saleCode}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi xoá bản ghi.');
    }
  }

  function exportSalesFile(format: 'xls' | 'csv') {
    const rowsToExport =
      salesProvinceFilter === 'all'
        ? sales
        : sales.filter((s) => s.province === salesProvinceFilter);

    if (rowsToExport.length === 0) {
      onToast('Chưa có đơn nào ĐÃ XÁC NHẬN MUA HÀNG để xuất Excel.');
      return;
    }

    const headers = [
      'STT',
      'Mã đơn ẩn danh',
      'Ngày xác nhận mua',
      'Sản phẩm đã mua',
      'Số lượng',
      'Giá trị tham khảo (VND)',
      'Tỉnh / Thành phố',
      'Hình thức giao',
      'Khu vực chung (Cloud)',
      'Nơi giao hàng chi tiết (máy NV)',
      'Thông tin nội bộ (máy NV)',
    ];

    const dateTag = new Date().toISOString().slice(0, 10);
    if (format === 'csv') {
      const lines = [headers.map(escapeCsvCell).join(',')];
      rowsToExport.forEach((s, idx) => {
        const local = localDeliveryMap[s.saleCode] || { localDeliveryAddress: '', localStaffInfo: '' };
        lines.push(
          [
            idx + 1,
            s.saleCode,
            new Date(s.confirmedAt).toLocaleString('vi-VN'),
            s.productSummary,
            s.totalQuantity,
            s.totalAmount,
            s.province,
            s.deliveryMethod,
            s.deliveryArea,
            local.localDeliveryAddress,
            local.localStaffInfo,
          ]
            .map(escapeCsvCell)
            .join(','),
        );
      });
      const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `AIN-thong-ke-da-mua-${dateTag}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      onToast(`Đã xuất ${rowsToExport.length} đơn đã xác nhận ra CSV!`);
      return;
    }

    const totalAmt = rowsToExport.reduce((sum, s) => sum + s.totalAmount, 0);
    const totalQty = rowsToExport.reduce((sum, s) => sum + s.totalQuantity, 0);
    const bodyRows = rowsToExport
      .map((s, idx) => {
        const local = localDeliveryMap[s.saleCode] || { localDeliveryAddress: '', localStaffInfo: '' };
        return `<tr>
          <td>${idx + 1}</td>
          <td>${escapeHtmlCell(s.saleCode)}</td>
          <td>${escapeHtmlCell(new Date(s.confirmedAt).toLocaleString('vi-VN'))}</td>
          <td>${escapeHtmlCell(s.productSummary)}</td>
          <td>${s.totalQuantity}</td>
          <td>${s.totalAmount}</td>
          <td>${escapeHtmlCell(s.province)}</td>
          <td>${escapeHtmlCell(s.deliveryMethod)}</td>
          <td>${escapeHtmlCell(s.deliveryArea)}</td>
          <td>${escapeHtmlCell(local.localDeliveryAddress)}</td>
          <td>${escapeHtmlCell(local.localStaffInfo)}</td>
        </tr>`;
      })
      .join('');

    const html = `<!doctype html>
<html><head><meta charset="utf-8" /></head><body>
<table border="1" cellspacing="0" cellpadding="6">
  <thead>
    <tr><th colspan="11" style="background:#8f1526;color:#ffffff;font-size:14px;">THỐNG KÊ ĐƠN ĐÃ XÁC NHẬN MUA HÀNG — ${escapeHtmlCell(shop.name)} (${escapeHtmlCell(shop.handle || `@${instagramHandle}`)}) · ẨN DANH KHÔNG LƯU SĐT/TÊN KHÁCH</th></tr>
    <tr style="background:#fff2f4;font-weight:bold;">${headers.map((h) => `<th>${escapeHtmlCell(h)}</th>`).join('')}</tr>
  </thead>
  <tbody>
    ${bodyRows}
    <tr style="background:#f9f5f6;font-weight:bold;">
      <td colspan="4">TỔNG CỘNG (${rowsToExport.length} đơn đã mua)</td>
      <td>${totalQty}</td>
      <td>${totalAmt}</td>
      <td colspan="5">Xuất ngày ${escapeHtmlCell(new Date().toLocaleString('vi-VN'))}</td>
    </tr>
  </tbody>
</table>
</body></html>`;

    const blob = new Blob([`\uFEFF${html}`], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `AIN-thong-ke-da-mua-${dateTag}.xls`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(`Đã xuất ${rowsToExport.length} đơn đã xác nhận ra Excel (.xls)!`);
  }

  async function handleTestAlert() {
    setTestingAlert(true);
    setError('');
    try {
      const resp = await fetch('/api/admin/alerts/test', { method: 'POST' }).then((r) => r.json());
      if (resp?.ok) {
        playShopOrderChime();
        showLocalOrderNotification(
          resp.alert?.title || 'Thử chuông báo tín hiệu AIN',
          resp.alert?.body || 'Chuông & dòng chữ chạy hoạt động tốt (RAM tạm thời).',
        );
        await loadAlerts();
        onToast('Đã phát chuông & bật dòng chữ chạy thử ở đầu trang!');
      }
    } catch {
      setError('Không gửi được tín hiệu thử.');
    } finally {
      setTestingAlert(false);
    }
  }

  async function handleMarkAlertRead(id: number) {
    try {
      await fetch(`/api/admin/alerts/${id}/read`, { method: 'POST' });
      await loadAlerts();
    } catch {
      // ignore
    }
  }

  async function handleMarkAllAlertsRead() {
    try {
      await fetch('/api/admin/alerts/read-all', { method: 'POST' });
      await loadAlerts();
      onToast('Đã đánh dấu tất cả thông báo là đã đọc.');
    } catch {
      // ignore
    }
  }

  async function handleClearAllAlerts() {
    try {
      await fetch('/api/admin/alerts', { method: 'DELETE' });
      await loadAlerts();
      onToast('Đã xoá sạch thông báo tạm thời trong RAM.');
    } catch {
      // ignore
    }
  }

  async function handleEnableBrowserNotif() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setNotifPerm('unsupported');
      return;
    }
    try {
      const result = await Notification.requestPermission();
      setNotifPerm(result);
      if (result === 'granted') {
        playShopOrderChime();
        onToast('Đã bật thông báo nổi trên trình duyệt!');
      } else {
        onToast('Bạn đã từ chối quyền thông báo — web vẫn phát tiếng chuông & chạy chữ trên trang Admin.');
      }
    } catch {
      // ignore
    }
  }

  function resetProductEditor(forCreate = true) {
    setEditingProductId(null);
    setFormName('');
    setFormCategory('snack');
    setFormPriceMin('');
    setFormPriceMax('');
    setFormUnit('món');
    setFormBadge('');
    setFormImage('/images/prod-gift-box.jpg');
    setFormImages(['/images/prod-gift-box.jpg']);
    setExtraPhotoUrl('');
    setFormStores([]);
    setCustomStoreInput('');
    setFormShortDesc('');
    setFormDescription('');
    setFormDetailsText(
      forCreate
        ? 'Hàng chính hãng 100% kèm ảnh bill store Hàn Quốc\nHỗ trợ đóng gói quà & viết thiệp theo yêu cầu'
        : '',
    );
    setFormTagsText('');
  }

  function openCreateProductForm() {
    if (showProdEditor && !editingProductId) {
      setShowProdEditor(false);
      return;
    }
    resetProductEditor(true);
    setShowProdEditor(true);
  }

  function openEditProductForm(p: Product) {
    setEditingProductId(p.id);
    setFormName(p.name);
    setFormCategory(p.category || 'other');
    setFormPriceMin(String(p.priceMin || p.price));
    setFormPriceMax(String(p.priceMax || p.price));
    setFormUnit(p.unit || 'món');
    setFormBadge(p.badge || '');
    const existingGallery =
      p.images && p.images.length > 0
        ? p.images
        : [p.image || '/images/prod-gift-box.jpg'];
    setFormImage(existingGallery[0]);
    setFormImages(existingGallery);
    setExtraPhotoUrl('');
    setFormStores((Array.isArray(p.stores) ? p.stores : []) as StoreId[]);
    setCustomStoreInput('');
    setFormShortDesc(p.shortDesc || '');
    setFormDescription(p.description || '');
    setFormDetailsText((p.details || []).join('\n'));
    setFormTagsText((p.tags || []).join(', '));
    setShowProdEditor(true);
  }

  function toggleFormStore(sid: StoreId) {
    setFormStores((prev) =>
      prev.includes(sid) ? prev.filter((s) => s !== sid) : [...prev, sid],
    );
  }

  function handleAddCustomStore() {
    const parts = customStoreInput
      .split(',')
      .map((s) => s.trim().slice(0, 40))
      .filter(Boolean);
    if (parts.length === 0) return;
    setFormStores((prev) => {
      const next = [...prev];
      for (const nameItem of parts) {
        const presetMatch = Object.values(PRESET_STORES).find(
          (m) => m.id === nameItem.toLowerCase() || m.name.toLowerCase() === nameItem.toLowerCase(),
        );
        const val = presetMatch ? presetMatch.id : nameItem;
        if (!next.some((x) => x.toLowerCase() === val.toLowerCase())) {
          next.push(val);
        }
      }
      return next;
    });
    setCustomStoreInput('');
  }

  async function handlePhotoFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    setUploadingPhoto(true);
    setError('');
    try {
      const uploadedUrls: string[] = [];
      for (const file of files.slice(0, 8)) {
        const dataUrl = await compressImageToDataUrl(file);
        const resp = await fetch('/api/admin/upload-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) {
          throw new Error(data.error || 'Không tải ảnh lên được.');
        }
        uploadedUrls.push(String(data.url));
      }
      setFormImages((prev) => {
        const base =
          prev.length === 1 && prev[0] === '/images/prod-gift-box.jpg' ? [] : prev;
        const merged = Array.from(new Set([...base, ...uploadedUrls])).slice(0, 8);
        const finalGallery = merged.length > 0 ? merged : ['/images/prod-gift-box.jpg'];
        setFormImage(finalGallery[0]);
        return finalGallery;
      });
      onToast(`Đã tải ${uploadedUrls.length} ảnh góc máy lên Turso Cloud thành công!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải ảnh lên.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  }

  function handleAddExtraPhotoUrl() {
    const clean = extraPhotoUrl.trim();
    if (!clean) return;
    setFormImages((prev) => {
      const base =
        prev.length === 1 && prev[0] === '/images/prod-gift-box.jpg' ? [] : prev;
      const merged = Array.from(new Set([...base, clean])).slice(0, 8);
      setFormImage(merged[0]);
      return merged;
    });
    setExtraPhotoUrl('');
  }

  function handlePromoteGalleryCover(idx: number) {
    setFormImages((prev) => {
      if (idx <= 0 || idx >= prev.length) return prev;
      const chosen = prev[idx];
      const next = [chosen, ...prev.filter((_, i) => i !== idx)];
      setFormImage(chosen);
      return next;
    });
  }

  function handleRemoveGalleryImage(idx: number) {
    setFormImages((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      const fallback = next.length > 0 ? next : ['/images/prod-gift-box.jpg'];
      setFormImage(fallback[0]);
      return fallback;
    });
  }

  async function handleSaveProductForm(e: React.FormEvent) {
    e.preventDefault();
    setSavingProd(true);
    setError('');
    try {
      const details = formDetailsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
      const tags = formTagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const cover = formImage.trim() || '/images/prod-gift-box.jpg';
      const finalImages = Array.from(
        new Set([cover, ...formImages.filter(Boolean)]),
      ).slice(0, 8);
      const payload = {
        name: formName.trim(),
        category: formCategory,
        priceMin: Number(formPriceMin || 0),
        priceMax: Number(formPriceMax || formPriceMin || 0),
        unit: formUnit.trim() || 'món',
        badge: formBadge.trim(),
        image: finalImages[0],
        images: finalImages,
        stores: formStores,
        shortDesc: formShortDesc.trim(),
        description: formDescription.trim() || formShortDesc.trim(),
        details,
        tags,
      };

      const isEdit = Boolean(editingProductId);
      const url = isEdit
        ? `/api/products/${encodeURIComponent(editingProductId!)}`
        : '/api/products';
      const resp = await fetch(url, {
        method: isEdit ? 'PUT' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Không lưu được sản phẩm.');
      }
      setShowProdEditor(false);
      setEditingProductId(null);
      onCatalogRefresh();
      await loadProtectedAdminData();
      onToast(
        isEdit
          ? `Đã cập nhật mẫu "${data.product.name}"!`
          : `Đã đăng mẫu mới "${data.product.name}" lên kệ hàng!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi lưu sản phẩm.');
    } finally {
      setSavingProd(false);
    }
  }

  async function handleToggleProductActive(p: Product) {
    try {
      const nextActive = p.isActive === false;
      const resp = await fetch(`/api/products/${encodeURIComponent(p.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: nextActive }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Không đổi được trạng thái.');
      onCatalogRefresh();
      await loadProtectedAdminData();
      onToast(
        nextActive
          ? `Đã hiện lại "${p.name}" trên trang chính!`
          : `Đã tạm ẩn "${p.name}" khỏi trang khách xem.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi ẩn/hiện sản phẩm.');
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
      await loadProtectedAdminData();
      onToast(`Đã xóa "${p.name}" khỏi kho.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xóa được sản phẩm.');
    }
  }

  async function handleUploadBrandImage(
    e: React.ChangeEvent<HTMLInputElement>,
    kind: 'logo' | 'avatar',
  ) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (kind === 'logo') setUploadingLogo(true);
    else setUploadingAvatar(true);
    setError('');
    try {
      const dataUrl = await compressImageToDataUrl(file);
      const resp = await fetch('/api/admin/upload-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok || !data.url) {
        throw new Error(data.error || 'Không tải được ảnh lên.');
      }
      if (kind === 'logo') {
        setLogoImage(data.url);
        onToast('Đã tải ảnh Logo mới — bấm "Lưu cài đặt shop" để áp dụng toàn web!');
      } else {
        setAvatarImage(data.url);
        onToast('Đã tải ảnh AVT mới — bấm "Lưu cài đặt shop" để áp dụng ngay!');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải ảnh thương hiệu.');
    } finally {
      if (kind === 'logo') setUploadingLogo(false);
      else setUploadingAvatar(false);
      e.target.value = '';
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const resp = await fetch('/api/shop/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          tagline,
          instagramHandle,
          instagramUrl,
          logoImage,
          avatarImage,
          hours,
          location,
          contactNote,
          greeting,
          externalOrderUrl,
        }),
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

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword && newPassword !== confirmPassword) {
      setError('Mật khẩu mới nhập lại chưa khớp.');
      return;
    }
    setChangingPwd(true);
    setError('');
    try {
      const resp = await fetch('/api/admin/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: curPassword,
          newUsername: newUsernameInput.trim(),
          newPassword,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Không cập nhật được tài khoản.');
      if (data.username && adminUser) {
        setAdminUser({ ...adminUser, username: data.username });
      }
      setCurPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onToast(`Đã cập nhật tài khoản Admin (@${data.username || adminUser?.username}) thành công!`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi cập nhật tài khoản.');
    } finally {
      setChangingPwd(false);
    }
  }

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
      const scopeLabel =
        scope === 'ai'
          ? 'bộ đệm AI'
          : scope === 'catalog'
            ? 'bộ đệm Kho hàng'
            : scope === 'circuits'
              ? 'mạch kết nối AI'
              : 'toàn bộ bộ đệm RAM';
      const msg = `Đã xoá ${scopeLabel} — Kho sản phẩm (${data.protectedCounts?.products ?? 0} mẫu) vẫn giữ nguyên 100%.`;
      setSysNotice(msg);
      onToast(msg);
      fetchSystemStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi xoá bộ đệm.');
    } finally {
      setClearingScope('');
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

        {!authChecked ? (
          <div style={{ padding: '44px 16px', textAlign: 'center', color: 'var(--ink-muted)' }}>
            Đang kiểm tra phiên đăng nhập Quản trị...
          </div>
        ) : !adminUser ? (
          <div className="admin-login-card">
            <img src={shop.logoImage || '/images/ain-logo.jpg?v=da4'} alt={`${shop.name} Logo`} className="admin-login-logo" />
            <h3
              id="owner-settings-title"
              style={{ margin: '0 0 6px', fontFamily: 'var(--font-display)', fontSize: '22px' }}
            >
              Đăng nhập Quản trị {shop.name}
            </h3>
            <p style={{ margin: '0 0 18px', fontSize: '13.5px', color: 'var(--ink-muted)' }}>
              Khu vực dành riêng cho chủ shop đăng mẫu sản phẩm mới, quản lý kho ảnh &amp; cài đặt cửa hàng.
            </p>

            <form className="admin-login-form" onSubmit={handleAdminLogin}>
              <label className="quick-field" style={{ textAlign: 'left' }}>
                <span>Tài khoản Admin</span>
                <input
                  type="text"
                  className="chat-input"
                  placeholder="Nhập tên tài khoản"
                  value={loginUsername}
                  onChange={(e) => setLoginUsername(e.target.value)}
                  autoComplete="username"
                  required
                />
              </label>
              <label className="quick-field" style={{ textAlign: 'left' }}>
                <span>Mật khẩu</span>
                <input
                  type="password"
                  className="chat-input"
                  placeholder="Nhập mật khẩu quản trị"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  autoComplete="current-password"
                  required
                />
              </label>

              {error && (
                <div style={{ color: '#a1253a', fontSize: '13px', fontWeight: 500 }}>{error}</div>
              )}

              <button type="submit" className="btn-primary" disabled={loggingIn}>
                <Lock size={15} />
                <span>{loggingIn ? 'Đang xác thực...' : 'Đăng nhập vào trang Quản trị'}</span>
              </button>
            </form>
          </div>
        ) : (
          <>
            <div className="admin-modal-head">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                <div>
                  <h3
                    id="owner-settings-title"
                    style={{ margin: '0 0 4px', fontFamily: 'var(--font-display)', fontSize: '21px' }}
                  >
                    Quản trị viên · {shop.name}
                  </h3>
                  <div className="db-status-row">
                    <span
                      className={`db-pill ${dbStatus?.engine === 'turso' ? 'turso' : 'sqlite'}`}
                    >
                      <Database size={12} />
                      <span>
                        {dbStatus?.connected
                          ? `${dbStatus.engineLabel} · ${dbStatus.counts.products} SP · 0 dữ liệu người dùng`
                          : 'Đang kiểm tra kết nối DB...'}
                      </span>
                    </span>
                    <span className="admin-user-pill">
                      <Lock size={11} />
                      <span>{adminUser.displayName} (@{adminUser.username})</span>
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ padding: '6px 11px', fontSize: '12px' }}
                  onClick={handleAdminLogout}
                >
                  <LogOut size={13} />
                  <span>Đăng xuất</span>
                </button>
              </div>
            </div>

            <div className="admin-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'notifications'}
                className={`admin-tab-btn ${tab === 'notifications' ? 'active' : ''}`}
                onClick={() => {
                  setTab('notifications');
                  loadAlerts();
                }}
              >
                <Bell size={14} />
                <span>Thông báo{unreadCount > 0 ? ` (${unreadCount})` : ''}</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'products'}
                className={`admin-tab-btn ${tab === 'products' ? 'active' : ''}`}
                onClick={() => setTab('products')}
              >
                <Package size={14} />
                <span>Kho &amp; Đăng mẫu ({displayProducts.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'sales'}
                className={`admin-tab-btn ${tab === 'sales' ? 'active' : ''}`}
                onClick={() => {
                  setTab('sales');
                  loadConfirmedSales();
                }}
              >
                <FileSpreadsheet size={14} />
                <span>Thống kê &amp; Excel ({sales.length})</span>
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
                <span>Cài đặt &amp; Tài khoản</span>
              </button>
            </div>

            {error && (
              <div style={{ color: '#b43c5c', fontSize: '13px', marginBottom: '10px', fontWeight: 500 }}>
                {error}
              </div>
            )}

            {tab === 'notifications' && (
              <div className="admin-orders-pane">
                <div className="push-banner-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                    <div style={{ flex: 1, minWidth: '220px' }}>
                      <strong style={{ fontSize: '13.5px', color: 'var(--ain-burgundy)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <BellRing size={15} />
                        <span>Chuông báo tín hiệu tức thì (RAM tạm thời · 0% dữ liệu cá nhân)</span>
                      </strong>
                      <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginTop: '4px', lineHeight: 1.45 }}>
                        Khi khách bấm đặt/hỏi sang Instagram, web chỉ báo tín hiệu món quan tâm trong RAM (tự xoá sau 60 phút, không lưu tên/SĐT/lịch sử khách), đồng thời phát chuông Ting Ting &amp; chạy chữ đầu trang.
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
                      {notifPerm === 'default' && (
                        <button
                          type="button"
                          className="btn-pick-card"
                          style={{ padding: '7px 11px', fontSize: '12px' }}
                          onClick={handleEnableBrowserNotif}
                        >
                          <Bell size={13} />
                          <span>Bật thông báo nổi</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-primary"
                        style={{ padding: '7px 12px', fontSize: '12.5px' }}
                        disabled={testingAlert}
                        onClick={handleTestAlert}
                      >
                        <BellRing size={13} />
                        <span>{testingAlert ? 'Đang thử...' : 'Test chuông báo ngay'}</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="admin-orders-toolbar">
                  <div style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
                    <strong>Tín hiệu RAM 60 phút gần nhất</strong> — Chưa đọc:{' '}
                    <strong style={{ color: 'var(--ain-burgundy)' }}>{unreadCount}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '6px 10px', fontSize: '12px' }}
                        onClick={handleMarkAllAlertsRead}
                      >
                        <Check size={13} />
                        <span>Đánh dấu tất cả đã đọc</span>
                      </button>
                    )}
                    {alerts.length > 0 && (
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '6px 10px', fontSize: '12px', color: '#a1253a' }}
                        onClick={handleClearAllAlerts}
                      >
                        <Trash2 size={13} />
                        <span>Xoá sạch RAM</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-pick-card"
                      style={{ padding: '6px 10px', fontSize: '12px' }}
                      onClick={loadAlerts}
                    >
                      <RefreshCw size={13} />
                      <span>Làm mới</span>
                    </button>
                  </div>
                </div>

                <div className="admin-list-scroll">
                  {loadingAlerts ? (
                    <div style={{ padding: '20px', textAlign: 'center', color: 'var(--ink-muted)' }}>
                      Đang kiểm tra tín hiệu...
                    </div>
                  ) : alerts.length === 0 ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '13.5px' }}>
                      Chưa có tín hiệu mới trong RAM. Khi khách bấm “Mua qua Instagram”, “Nhắn IG” hoặc “Soạn đơn gửi IG”, chuông sẽ reo &amp; dòng chữ chạy sẽ hiện ngay ở đây (tự xoá sau 60 phút, không lưu dữ liệu khách).
                    </div>
                  ) : (
                    alerts.map((al) => (
                      <div
                        key={al.id}
                        className={`admin-notif-row ${!al.isRead ? 'admin-notif-unread' : ''}`}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            {!al.isRead && (
                              <span
                                style={{
                                  width: '8px',
                                  height: '8px',
                                  borderRadius: '999px',
                                  background: '#c62828',
                                  display: 'inline-block',
                                }}
                              />
                            )}
                            <span
                              className="sheet-sync-badge"
                              style={{
                                background: al.source === 'test' ? '#eef3ff' : '#fff0f3',
                                color: al.source === 'test' ? '#254edb' : 'var(--ain-burgundy)',
                              }}
                            >
                              {al.source === 'quick_order'
                                ? 'Đặt IG'
                                : al.source === 'product_card'
                                  ? 'Thẻ món'
                                  : al.source === 'test'
                                    ? 'Test'
                                    : 'Chat IG'}
                            </span>
                            <strong style={{ fontSize: '13.5px' }}>{al.title}</strong>
                          </div>
                          <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                            {new Date(al.createdAt).toLocaleString('vi-VN')}
                          </span>
                        </div>
                        <div style={{ fontSize: '12.5px', color: 'var(--ink-body)', lineHeight: 1.45 }}>
                          {al.body}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '6px', flexWrap: 'wrap', marginTop: '2px' }}>
                          <a
                            href="https://www.instagram.com/direct/inbox/"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-pick-card"
                            style={{ padding: '4px 9px', fontSize: '11.5px', textDecoration: 'none' }}
                          >
                            <Instagram size={12} />
                            <span>Mở hộp thư DM @{instagramHandle || 'ain2026_'}</span>
                          </a>
                          {!al.isRead && (
                            <button
                              type="button"
                              className="btn-pick-card"
                              style={{ padding: '4px 9px', fontSize: '11.5px' }}
                              onClick={() => handleMarkAlertRead(al.id)}
                            >
                              <Check size={12} />
                              <span>Đã đọc</span>
                            </button>
                          )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {tab === 'products' && (
              <div className="admin-products-pane">
                <div className="admin-orders-toolbar">
                  <div className="search-box" style={{ flex: 1, minWidth: '190px' }}>
                    <Search size={14} />
                    <input
                      type="search"
                      className="search-input"
                      placeholder="Tìm nhanh mẫu trong kho..."
                      value={prodSearch}
                      onChange={(e) => setProdSearch(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ padding: '8px 14px', fontSize: '13px' }}
                    onClick={openCreateProductForm}
                  >
                    <Plus size={14} />
                    <span>{showProdEditor && !editingProductId ? 'Đóng form đăng' : 'Đăng mẫu mới'}</span>
                  </button>
                </div>

                {showProdEditor && (
                  <form className="admin-add-form" onSubmit={handleSaveProductForm}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: '14px', color: 'var(--ain-burgundy)' }}>
                        {editingProductId ? 'Chỉnh sửa thông tin mẫu' : 'Đăng mẫu sản phẩm mới lên web'}
                      </strong>
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '4px 9px', fontSize: '12px' }}
                        onClick={() => {
                          setShowProdEditor(false);
                          setEditingProductId(null);
                        }}
                      >
                        Đóng
                      </button>
                    </div>

                    <div className="admin-photo-uploader" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
                        <img src={formImage} alt="Ảnh bìa sản phẩm" className="admin-upload-preview" />
                        <div style={{ flex: 1, minWidth: '210px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
                            <label className="btn-pick-card admin-upload-btn">
                              <ImagePlus size={14} />
                              <span>
                                {uploadingPhoto
                                  ? 'Đang tải nhiều ảnh...'
                                  : `Chọn 1 hoặc nhiều ảnh góc máy (${formImages.length}/8)`}
                              </span>
                              <input
                                type="file"
                                accept="image/*"
                                multiple
                                hidden
                                disabled={uploadingPhoto}
                                onChange={handlePhotoFileSelected}
                              />
                            </label>
                            <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                              Bên ngoài vẫn chỉ hiện 1 ảnh bìa, bấm vào sản phẩm sẽ xem đủ {formImages.length} góc ảnh
                            </span>
                          </div>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                            <input
                              type="text"
                              className="chat-input"
                              style={{ flex: 1, minWidth: '180px', fontSize: '12.5px', padding: '7px 10px' }}
                              placeholder="Dán thêm link ảnh góc máy khác (https://...)"
                              value={extraPhotoUrl}
                              onChange={(e) => setExtraPhotoUrl(e.target.value)}
                            />
                            <button
                              type="button"
                              className="btn-pick-card"
                              style={{ padding: '7px 10px', fontSize: '12px' }}
                              onClick={handleAddExtraPhotoUrl}
                            >
                              <Plus size={13} />
                              <span>Thêm góc ảnh</span>
                            </button>
                          </div>
                        </div>
                      </div>

                      {formImages.length > 0 && (
                        <div className="admin-gallery-strip">
                          {formImages.map((imgUrl, idx) => (
                            <div
                              key={`${imgUrl}-${idx}`}
                              className={`admin-gallery-thumb ${idx === 0 ? 'is-cover' : ''}`}
                              title={idx === 0 ? 'Ảnh bìa hiển thị ngoài web' : 'Bấm để chọn làm ảnh bìa'}
                            >
                              <img
                                src={imgUrl}
                                alt={`Góc ${idx + 1}`}
                                onClick={() => handlePromoteGalleryCover(idx)}
                              />
                              {idx === 0 && <span className="admin-gallery-cover-tag">Ảnh bìa</span>}
                              {formImages.length > 1 && (
                                <button
                                  type="button"
                                  className="admin-gallery-remove"
                                  onClick={() => handleRemoveGalleryImage(idx)}
                                  aria-label={`Xoá góc ảnh ${idx + 1}`}
                                >
                                  ×
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="admin-form-grid">
                      <input
                        type="text"
                        className="chat-input"
                        placeholder="Tên sản phẩm *"
                        value={formName}
                        onChange={(e) => setFormName(e.target.value)}
                        required
                      />
                      <select
                        className="chat-input"
                        value={formCategory}
                        onChange={(e) => setFormCategory(e.target.value)}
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
                        value={formPriceMin}
                        onChange={(e) => setFormPriceMin(e.target.value)}
                        required
                      />
                      <input
                        type="number"
                        className="chat-input"
                        placeholder="Giá cao nhất (VND)"
                        value={formPriceMax}
                        onChange={(e) => setFormPriceMax(e.target.value)}
                      />
                      <input
                        type="text"
                        className="chat-input"
                        placeholder="Đơn vị (ví dụ: thỏi, gói, chiếc)"
                        value={formUnit}
                        onChange={(e) => setFormUnit(e.target.value)}
                      />
                      <input
                        type="text"
                        className="chat-input"
                        placeholder="Nhãn nổi bật (vd: Mẫu mới về)"
                        value={formBadge}
                        onChange={(e) => setFormBadge(e.target.value)}
                      />
                    </div>

                    <div>
                      <div style={{ fontSize: '12px', fontWeight: 600, marginBottom: '5px', color: 'var(--ink-muted)' }}>
                        Cửa hàng / Nơi mua (tuỳ chọn — chọn nhanh hoặc tự nhập tên bất kỳ cửa hàng/hãng nào):
                      </div>
                      <div className="admin-store-chips">
                        {ADMIN_STORE_OPTIONS.map((st) => (
                          <button
                            key={st.id}
                            type="button"
                            className={`admin-store-chip ${formStores.includes(st.id) ? 'active' : ''}`}
                            onClick={() => toggleFormStore(st.id)}
                          >
                            {st.label}
                          </button>
                        ))}
                        {formStores
                          .filter((sid) => !PRESET_STORES[sid.toLowerCase()])
                          .map((customSid) => (
                            <button
                              key={customSid}
                              type="button"
                              className="admin-store-chip active"
                              onClick={() => toggleFormStore(customSid)}
                              title="Bấm để bỏ cửa hàng này"
                            >
                              {customSid} ×
                            </button>
                          ))}
                      </div>
                      <div style={{ display: 'flex', gap: '6px', marginTop: '7px', flexWrap: 'wrap' }}>
                        <input
                          type="text"
                          className="chat-input"
                          style={{ flex: 1, minWidth: '180px', fontSize: '12.5px', padding: '7px 10px' }}
                          placeholder="Tự nhập tên cửa hàng (vd: Tamburins, Gentle Monster, MLB, Kakao Friends...)"
                          value={customStoreInput}
                          onChange={(e) => setCustomStoreInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleAddCustomStore();
                            }
                          }}
                        />
                        <button
                          type="button"
                          className="btn-pick-card"
                          style={{ padding: '7px 11px', fontSize: '12px' }}
                          onClick={handleAddCustomStore}
                        >
                          <Plus size={13} />
                          <span>Thêm cửa hàng</span>
                        </button>
                      </div>
                    </div>

                    <input
                      type="text"
                      className="chat-input"
                      placeholder="Mô tả ngắn hiện ở thẻ sản phẩm *"
                      value={formShortDesc}
                      onChange={(e) => setFormShortDesc(e.target.value)}
                    />
                    <textarea
                      className="studio-textarea"
                      style={{ minHeight: '62px' }}
                      placeholder="Mô tả chi tiết hiện trong cửa sổ xem sản phẩm (chất liệu, mùi hương, size...)"
                      value={formDescription}
                      onChange={(e) => setFormDescription(e.target.value)}
                    />
                    <div className="admin-form-grid">
                      <textarea
                        className="studio-textarea"
                        style={{ minHeight: '62px' }}
                        placeholder="Các điểm nổi bật (mỗi dòng 1 ý)"
                        value={formDetailsText}
                        onChange={(e) => setFormDetailsText(e.target.value)}
                      />
                      <textarea
                        className="studio-textarea"
                        style={{ minHeight: '62px' }}
                        placeholder="Từ khoá tìm kiếm & gợi ý AI (cách nhau dấu phẩy, vd: son tint, romand, dưỡng môi)"
                        value={formTagsText}
                        onChange={(e) => setFormTagsText(e.target.value)}
                      />
                    </div>

                    <button type="submit" className="btn-primary" disabled={savingProd}>
                      {savingProd
                        ? 'Đang lưu vào Turso...'
                        : editingProductId
                          ? 'Lưu thay đổi mẫu'
                          : 'Đăng mẫu mới lên kệ hàng'}
                    </button>
                  </form>
                )}

                <div className="admin-list-scroll">
                  {displayProducts.map((p) => {
                    const isHidden = p.isActive === false;
                    return (
                      <div
                        key={p.id}
                        className={`admin-prod-row ${isHidden ? 'admin-prod-hidden' : ''}`}
                      >
                        <img src={p.image} alt={p.name} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 600, fontSize: '13.5px' }}>{p.name}</span>
                            {isHidden && <span className="admin-hidden-badge">Đang tạm ẩn</span>}
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                            ~{formatVnd(p.priceMin || p.price)} – {formatVnd(p.priceMax || p.price)} / {p.unit}
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '6px' }}>
                          <button
                            type="button"
                            className="btn-pick-card"
                            style={{ padding: '6px 9px', fontSize: '12px' }}
                            onClick={() => handleToggleProductActive(p)}
                            title={isHidden ? 'Hiện lại trên web' : 'Tạm ẩn khỏi web'}
                          >
                            {isHidden ? <Eye size={13} /> : <EyeOff size={13} />}
                            <span>{isHidden ? 'Hiện' : 'Ẩn'}</span>
                          </button>
                          <button
                            type="button"
                            className="btn-pick-card"
                            style={{ padding: '6px 10px', fontSize: '12px' }}
                            onClick={() => openEditProductForm(p)}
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
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {tab === 'sales' && (
              <div className="admin-orders-pane" style={{ maxHeight: '460px', overflowY: 'auto', paddingRight: '4px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div className="sys-safety-banner">
                  <ShieldCheck size={18} style={{ flexShrink: 0 }} />
                  <div>
                    <strong>Nguyên tắc 0% dữ liệu cá nhân &amp; Chỉ ghi khi ĐÃ MUA:</strong> Tuyệt đối không thu thập người chưa mua. Cloud chỉ lưu <strong>thống kê ẩn danh theo Tỉnh/Thành phố &amp; sản phẩm</strong> sau khi nhân viên tick xác nhận đã mua. Địa chỉ giao chi tiết chỉ nằm trên máy nhân viên để xuất file Excel.
                  </div>
                </div>

                <div className="channel-status-strip" style={{ marginBottom: 0 }}>
                  <div className="channel-status-pill">
                    <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>Đơn đã xác nhận mua</span>
                    <strong style={{ fontSize: '16px', color: 'var(--ain-burgundy)' }}>{salesSummary.totalOrders} đơn</strong>
                  </div>
                  <div className="channel-status-pill">
                    <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>Tổng số món đã chốt</span>
                    <strong style={{ fontSize: '16px', color: 'var(--ain-burgundy)' }}>{salesSummary.totalItems} món</strong>
                  </div>
                  <div className="channel-status-pill">
                    <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>Tổng giá trị tham khảo</span>
                    <strong style={{ fontSize: '16px', color: '#13613c' }}>{formatVnd(salesSummary.totalRevenue)}</strong>
                  </div>
                </div>

                {salesSummary.byProvince.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {salesSummary.byProvince.slice(0, 6).map((p) => (
                      <span
                        key={p.province}
                        className="sheet-sync-badge"
                        style={{ background: '#fff5f7', color: 'var(--ain-burgundy)', border: '1px solid #f0c2ca' }}
                      >
                        {p.province}: {p.count} đơn ({formatVnd(p.revenue)})
                      </span>
                    ))}
                  </div>
                )}

                <form onSubmit={handleSaveConfirmedSale} className="sys-section-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <strong style={{ fontSize: '13.5px', color: 'var(--ain-burgundy)' }}>
                    Ghi nhận đơn ĐÃ XÁC NHẬN MUA HÀNG
                  </strong>

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <select
                      className="catalog-select"
                      style={{ flex: 1, minWidth: '190px' }}
                      value={saleDropdownProdId || displayProducts[0]?.id || ''}
                      onChange={(e) => setSaleDropdownProdId(e.target.value)}
                      aria-label="Chọn món khách đã mua"
                    >
                      {displayProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} (~{formatVnd(p.price)})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn-pick-card"
                      style={{ padding: '7px 12px', fontSize: '12.5px' }}
                      onClick={handleAddSaleProduct}
                    >
                      <Plus size={14} />
                      <span>Thêm món</span>
                    </button>
                  </div>

                  {salePickedItems.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      {salePickedItems.map((it) => (
                        <div
                          key={it.product.id}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '8px',
                            padding: '6px 10px',
                            borderRadius: '9px',
                            border: '1px solid var(--border-soft)',
                            background: '#fffafa',
                            fontSize: '12.5px',
                          }}
                        >
                          <span style={{ fontWeight: 600, flex: 1 }}>{it.product.name}</span>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <button
                              type="button"
                              className="btn-pick-card"
                              style={{ padding: '2px 8px' }}
                              onClick={() => handleUpdateSaleItemQty(it.product.id, -1)}
                            >
                              -
                            </button>
                            <strong>{it.quantity}</strong>
                            <button
                              type="button"
                              className="btn-pick-card"
                              style={{ padding: '2px 8px' }}
                              onClick={() => handleUpdateSaleItemQty(it.product.id, 1)}
                            >
                              +
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="admin-form-grid">
                    <input
                      type="text"
                      className="chat-input"
                      placeholder="Hoặc ghi thêm món pick riêng (nếu ngoài danh sách)"
                      value={saleCustomText}
                      onChange={(e) => setSaleCustomText(e.target.value)}
                    />
                    <input
                      type="number"
                      className="chat-input"
                      placeholder="Tổng giá trị chốt đơn (VND)"
                      value={saleAmountInput}
                      onChange={(e) => setSaleAmountInput(e.target.value)}
                    />
                  </div>

                  <div className="admin-form-grid">
                    <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                      Tỉnh / Thành phố (lướt chọn nhanh) *
                      <select
                        className="catalog-select"
                        style={{ width: '100%', marginTop: '4px' }}
                        value={saleProvince}
                        onChange={(e) => setSaleProvince(e.target.value)}
                        aria-label="Lướt chọn Tỉnh hoặc Thành phố"
                      >
                        {VIETNAM_PROVINCES.map((prov) => (
                          <option key={prov} value={prov}>
                            {prov}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                      Hình thức giao hàng
                      <select
                        className="catalog-select"
                        style={{ width: '100%', marginTop: '4px' }}
                        value={saleDeliveryMethod}
                        onChange={(e) => setSaleDeliveryMethod(e.target.value)}
                      >
                        {DELIVERY_METHODS.map((dm) => (
                          <option key={dm} value={dm}>
                            {dm}
                          </option>
                        ))}
                      </select>
                      {saleDeliveryMethod === CUSTOM_DELIVERY_OPTION && (
                        <input
                          type="text"
                          className="chat-input"
                          style={{ marginTop: '6px' }}
                          placeholder="Tự nhập đơn vị / hình thức giao hàng..."
                          value={saleCustomDelivery}
                          onChange={(e) => setSaleCustomDelivery(e.target.value)}
                        />
                      )}
                    </label>
                  </div>

                  <div className="admin-form-grid">
                    <input
                      type="text"
                      className="chat-input"
                      placeholder="Khu vực chung / Ghi chú đóng gói (ẩn danh - KHÔNG gõ SĐT)"
                      value={saleDeliveryArea}
                      onChange={(e) => setSaleDeliveryArea(e.target.value)}
                    />
                    <input
                      type="text"
                      className="chat-input"
                      placeholder="Ghi chú phân loại (vd: Quà Noel, Hẹn Thứ 2...)"
                      value={saleStaffNote}
                      onChange={(e) => setSaleStaffNote(e.target.value)}
                    />
                  </div>

                  <div
                    style={{
                      padding: '9px 11px',
                      borderRadius: '10px',
                      border: '1px dashed #df97a3',
                      background: '#fff9fa',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '7px',
                    }}
                  >
                    <span style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ain-burgundy)' }}>
                      Nơi giao hàng &amp; thông tin nhân viên tự điền (CHỈ lưu cục bộ trên máy này để ghép vào file Excel — KHÔNG gửi lên Cloud):
                    </span>
                    <div className="admin-form-grid">
                      <input
                        type="text"
                        className="chat-input"
                        placeholder="Nơi giao hàng chi tiết (số nhà / đường / phường...)"
                        value={saleLocalAddress}
                        onChange={(e) => setSaleLocalAddress(e.target.value)}
                      />
                      <input
                        type="text"
                        className="chat-input"
                        placeholder="Thông tin nội bộ nhân viên (mã bill / ca trực / ghi chú ship)"
                        value={saleLocalStaffInfo}
                        onChange={(e) => setSaleLocalStaffInfo(e.target.value)}
                      />
                    </div>
                  </div>

                  <label
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '8px',
                      fontSize: '12.5px',
                      fontWeight: 600,
                      color: '#13613c',
                      cursor: 'pointer',
                    }}
                  >
                    <input
                      type="checkbox"
                      checked={saleConfirmed}
                      onChange={(e) => setSaleConfirmed(e.target.checked)}
                    />
                    <span>
                      Xác nhận khách ĐÃ MUA HÀNG thành công tại shop (chỉ khi tick mới được ghi vào file Excel thống kê)
                    </span>
                  </label>

                  <button
                    type="submit"
                    className="btn-primary"
                    disabled={savingSale || !saleConfirmed}
                    style={{ alignSelf: 'flex-start' }}
                  >
                    <Check size={14} />
                    <span>{savingSale ? 'Đang ghi nhận...' : 'Xác nhận đã mua & Ghi sổ thống kê'}</span>
                  </button>
                </form>

                <div className="admin-orders-toolbar" style={{ flexWrap: 'wrap', gap: '8px' }}>
                  <select
                    className="catalog-select"
                    style={{ maxWidth: '240px' }}
                    value={salesProvinceFilter}
                    onChange={(e) => setSalesProvinceFilter(e.target.value)}
                    aria-label="Lọc thống kê theo tỉnh thành"
                  >
                    <option value="all">Tất cả Tỉnh / Thành phố ({sales.length})</option>
                    {VIETNAM_PROVINCES.map((prov) => (
                      <option key={prov} value={prov}>
                        {prov}
                      </option>
                    ))}
                  </select>
                  <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ padding: '7px 12px', fontSize: '12.5px' }}
                      onClick={() => exportSalesFile('xls')}
                    >
                      <Download size={14} />
                      <span>Tải Excel (.xls)</span>
                    </button>
                    <button
                      type="button"
                      className="btn-pick-card"
                      style={{ padding: '7px 11px', fontSize: '12.5px' }}
                      onClick={() => exportSalesFile('csv')}
                    >
                      <FileSpreadsheet size={14} />
                      <span>Tải CSV</span>
                    </button>
                    <button
                      type="button"
                      className="btn-pick-card"
                      style={{ padding: '7px 10px', fontSize: '12px' }}
                      onClick={loadConfirmedSales}
                    >
                      <RefreshCw size={13} />
                      <span>Làm mới</span>
                    </button>
                  </div>
                </div>

                <div className="admin-list-scroll">
                  {loadingSales ? (
                    <div style={{ padding: '18px', textAlign: 'center', color: 'var(--ink-muted)' }}>
                      Đang tải thống kê...
                    </div>
                  ) : (
                    (() => {
                      const visibleSales =
                        salesProvinceFilter === 'all'
                          ? sales
                          : sales.filter((s) => s.province === salesProvinceFilter);
                      if (visibleSales.length === 0) {
                        return (
                          <div style={{ padding: '20px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '13px' }}>
                            Chưa có đơn nào được xác nhận đã mua. Chỉ những đơn được nhân viên xác nhận mới xuất hiện và xuất ra Excel tại đây.
                          </div>
                        );
                      }
                      return visibleSales.map((s) => {
                        const local = localDeliveryMap[s.saleCode];
                        return (
                          <div key={s.id} className="admin-order-row">
                            <div className="admin-order-head">
                              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                                <strong>{s.saleCode}</strong>
                                <span className="sheet-sync-badge">{s.province}</span>
                                <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                                  {new Date(s.confirmedAt).toLocaleString('vi-VN')}
                                </span>
                              </div>
                              <button
                                type="button"
                                className="btn-pick-card"
                                style={{ padding: '4px 7px', color: '#a1253a' }}
                                onClick={() => handleDeleteConfirmedSale(s)}
                                aria-label={`Xoá ${s.saleCode}`}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                            <div className="admin-order-body">
                              <div>
                                <strong>Đã mua:</strong> {s.productSummary} ({s.totalQuantity} món ·{' '}
                                <strong>{formatVnd(s.totalAmount)}</strong>)
                              </div>
                              {(s.deliveryMethod || s.deliveryArea || s.staffNote) && (
                                <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                                  {s.deliveryMethod}
                                  {s.deliveryArea ? ` · Khu vực: ${s.deliveryArea}` : ''}
                                  {s.staffNote ? ` · ${s.staffNote}` : ''}
                                </div>
                              )}
                              {local && (local.localDeliveryAddress || local.localStaffInfo) && (
                                <div style={{ fontSize: '12px', color: '#13613c' }}>
                                  <strong>Lưu trên máy này (vào Excel):</strong>{' '}
                                  {local.localDeliveryAddress}
                                  {local.localStaffInfo ? ` (${local.localStaffInfo})` : ''}
                                </div>
                              )}
                            </div>
                          </div>
                        );
                      });
                    })()
                  )}
                </div>
              </div>
            )}

            {tab === 'system' && (
              <div className="admin-system-pane">
                <div className="sys-safety-banner">
                  <ShieldCheck size={18} style={{ flexShrink: 0 }} />
                  <div>
                    <strong>Chế độ Trưng bày 0% Dữ liệu người dùng:</strong> Website và Turso Cloud{' '}
                    <strong>KHÔNG thu thập, KHÔNG lưu trữ</strong> đơn hàng hay thông tin cá nhân của khách. Xoá bộ đệm chỉ dọn RAM tạm thời, giữ nguyên kho sản phẩm.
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
                        {(['ai', 'catalog_admin'] as const).map((laneKey) => {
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
              </div>
            )}

            {tab === 'settings' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '450px', overflowY: 'auto', paddingRight: '4px' }}>
                <div className="channel-status-strip">
                  <div className="channel-status-pill">
                    <strong style={{ color: 'var(--ain-burgundy)' }}>1. Chế độ pháp lý</strong>
                    <span style={{ color: '#13613c', fontWeight: 600 }}>Trưng bày 0% dữ liệu người dùng</span>
                  </div>
                  <div className="channel-status-pill">
                    <strong style={{ color: 'var(--ain-burgundy)' }}>2. Instagram (@{instagramHandle || 'ain2026_'})</strong>
                    <span style={{ color: '#13613c', fontWeight: 600 }}>Tự cập nhật link DM &amp; mã QR động</span>
                  </div>
                </div>

                <form onSubmit={handleSaveSettings} className="sys-section-card" style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  <strong style={{ fontSize: '14px', color: 'var(--ain-burgundy)' }}>
                    Logo, AVT, Tên web, Instagram &amp; Thông tin liên hệ (Lưu vĩnh viễn trên Turso Cloud)
                  </strong>

                  <div className="admin-form-grid">
                    <div
                      style={{
                        padding: '10px',
                        borderRadius: '10px',
                        border: '1px solid var(--border-soft)',
                        background: '#fffafa',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '7px',
                      }}
                    >
                      <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--ain-burgundy)' }}>
                        Logo Website &amp; Biểu tượng tab trình duyệt
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <img
                          src={logoImage || '/images/ain-logo.jpg?v=da4'}
                          alt="Logo hiện tại"
                          style={{ width: '48px', height: '48px', borderRadius: '999px', objectFit: 'cover', border: '1px solid var(--border-soft)' }}
                        />
                        <label className="btn-pick-card admin-upload-btn" style={{ padding: '6px 10px', fontSize: '12px' }}>
                          <ImagePlus size={13} />
                          <span>{uploadingLogo ? 'Đang tải...' : 'Đổi ảnh Logo'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            hidden
                            disabled={uploadingLogo}
                            onChange={(e) => handleUploadBrandImage(e, 'logo')}
                          />
                        </label>
                        <button
                          type="button"
                          className="btn-pick-card"
                          style={{ padding: '5px 8px', fontSize: '11.5px' }}
                          onClick={() => setLogoImage('/images/ain-logo.jpg?v=da4')}
                        >
                          Mặc định
                        </button>
                      </div>
                      <input
                        type="text"
                        className="chat-input"
                        style={{ fontSize: '12px', padding: '6px 9px' }}
                        value={logoImage}
                        onChange={(e) => setLogoImage(e.target.value)}
                        placeholder="/images/ain-logo.jpg?v=da4 hoặc https://..."
                      />
                    </div>

                    <div
                      style={{
                        padding: '10px',
                        borderRadius: '10px',
                        border: '1px solid var(--border-soft)',
                        background: '#fffafa',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: '7px',
                      }}
                    >
                      <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--ain-burgundy)' }}>
                        Ảnh đại diện (AVT) hộp Chat &amp; Trợ lý AI
                      </span>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                        <img
                          src={avatarImage || '/images/ain-avatar.jpg'}
                          alt="AVT hiện tại"
                          style={{ width: '48px', height: '48px', borderRadius: '999px', objectFit: 'cover', border: '1px solid var(--border-soft)' }}
                        />
                        <label className="btn-pick-card admin-upload-btn" style={{ padding: '6px 10px', fontSize: '12px' }}>
                          <ImagePlus size={13} />
                          <span>{uploadingAvatar ? 'Đang tải...' : 'Đổi ảnh AVT'}</span>
                          <input
                            type="file"
                            accept="image/*"
                            hidden
                            disabled={uploadingAvatar}
                            onChange={(e) => handleUploadBrandImage(e, 'avatar')}
                          />
                        </label>
                        <button
                          type="button"
                          className="btn-pick-card"
                          style={{ padding: '5px 8px', fontSize: '11.5px' }}
                          onClick={() => setAvatarImage('/images/ain-avatar.jpg')}
                        >
                          Mặc định
                        </button>
                      </div>
                      <input
                        type="text"
                        className="chat-input"
                        style={{ fontSize: '12px', padding: '6px 9px' }}
                        value={avatarImage}
                        onChange={(e) => setAvatarImage(e.target.value)}
                        placeholder="/images/ain-avatar.jpg hoặc https://..."
                      />
                    </div>
                  </div>

                  <div className="admin-form-grid">
                    <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                      Tên Web / Thương hiệu
                      <input
                        type="text"
                        className="chat-input"
                        style={{ marginTop: '4px' }}
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        required
                      />
                    </label>
                    <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                      Tài khoản Instagram (không cần @)
                      <input
                        type="text"
                        className="chat-input"
                        style={{ marginTop: '4px' }}
                        value={instagramHandle}
                        onChange={(e) => {
                          const nextHandle = e.target.value;
                          const clean = nextHandle.trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '');
                          const oldClean = instagramHandle.trim().replace(/^@+/, '').replace(/[^a-zA-Z0-9._]/g, '');
                          setInstagramHandle(nextHandle);
                          if (
                            clean &&
                            (!instagramUrl.trim() ||
                              instagramUrl.includes(`instagram.com/${oldClean}`))
                          ) {
                            setInstagramUrl(`https://www.instagram.com/${clean}/`);
                          }
                        }}
                        placeholder="ain2026_"
                        required
                      />
                    </label>
                  </div>

                  <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                    Đường dẫn trang cá nhân Instagram đầy đủ (tự cập nhật nút DM &amp; Mã QR)
                    <input
                      type="url"
                      className="chat-input"
                      style={{ marginTop: '4px' }}
                      value={instagramUrl}
                      onChange={(e) => setInstagramUrl(e.target.value)}
                      placeholder="https://www.instagram.com/ain2026_?avpt=..."
                      required
                    />
                  </label>

                  <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                    Mô tả ngắn dưới tiêu đề (Tagline)
                    <input
                      type="text"
                      className="chat-input"
                      style={{ marginTop: '4px' }}
                      value={tagline}
                      onChange={(e) => setTagline(e.target.value)}
                      placeholder="From Korea, with love · Pick đồ theo yêu cầu chính hãng 100%"
                    />
                  </label>

                  <div className="admin-form-grid">
                    <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                      Giờ hỗ trợ khách hàng
                      <input
                        type="text"
                        className="chat-input"
                        style={{ marginTop: '4px' }}
                        value={hours}
                        onChange={(e) => setHours(e.target.value)}
                      />
                    </label>
                    <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                      Cam kết / Địa điểm hoạt động
                      <input
                        type="text"
                        className="chat-input"
                        style={{ marginTop: '4px' }}
                        value={location}
                        onChange={(e) => setLocation(e.target.value)}
                        placeholder="Chính hãng 100% · Có bill store"
                      />
                    </label>
                  </div>

                  <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                    Thông tin liên hệ thêm (Zalo / Hotline / TikTok / Kênh dự phòng — hiển thị ở Hero &amp; Chân trang)
                    <input
                      type="text"
                      className="chat-input"
                      style={{ marginTop: '4px' }}
                      value={contactNote}
                      onChange={(e) => setContactNote(e.target.value)}
                      placeholder="Ví dụ: Threads @ain2026_ · Giao hàng toàn quốc (để trống nếu giữ mặc định)"
                    />
                  </label>

                  <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                    Link Google Form / Biểu mẫu ngoài (tuỳ chọn)
                    <input
                      type="url"
                      className="chat-input"
                      style={{ marginTop: '4px' }}
                      value={externalOrderUrl}
                      onChange={(e) => setExternalOrderUrl(e.target.value)}
                      placeholder="https://docs.google.com/forms/... (để trống nếu chỉ nhận qua Instagram)"
                    />
                    <span style={{ display: 'block', marginTop: '4px', fontSize: '11.5px', fontWeight: 400, color: 'var(--ink-muted)' }}>
                      Nếu điền link Google Form riêng, khách có thể mở thẳng form ngoài (dữ liệu nằm bên Google Form của bạn, không lưu trên web).
                    </span>
                  </label>

                  <button type="submit" className="btn-primary" disabled={saving || uploadingLogo || uploadingAvatar} style={{ alignSelf: 'flex-start' }}>
                    {saving ? 'Đang lưu vào DB...' : 'Lưu toàn bộ cài đặt shop'}
                  </button>
                </form>

                <form onSubmit={handleChangePassword} className="admin-pwd-card">
                  <strong style={{ fontSize: '14px', color: 'var(--ain-burgundy)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                    <KeyRound size={15} />
                    <span>Đổi Tài khoản / Mật khẩu Admin (@{adminUser.username})</span>
                  </strong>
                  <div className="admin-form-grid">
                    <input
                      type="text"
                      className="chat-input"
                      placeholder="Tên đăng nhập mới (để trống nếu giữ nguyên)"
                      value={newUsernameInput}
                      onChange={(e) => setNewUsernameInput(e.target.value)}
                    />
                    <input
                      type="password"
                      className="chat-input"
                      placeholder="Mật khẩu hiện tại *"
                      value={curPassword}
                      onChange={(e) => setCurPassword(e.target.value)}
                      required
                    />
                    <input
                      type="password"
                      className="chat-input"
                      placeholder="Mật khẩu mới (>= 6 ký tự, tùy chọn)"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                    <input
                      type="password"
                      className="chat-input"
                      placeholder="Nhập lại mật khẩu mới"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                    />
                  </div>
                  <button type="submit" className="btn-pick-card" disabled={changingPwd} style={{ alignSelf: 'flex-start' }}>
                    <KeyRound size={14} />
                    <span>{changingPwd ? 'Đang cập nhật...' : 'Cập nhật tài khoản Admin'}</span>
                  </button>
                </form>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
