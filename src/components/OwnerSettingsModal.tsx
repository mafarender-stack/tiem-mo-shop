import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bell,
  BellRing,
  Check,
  Database,
  Eye,
  EyeOff,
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

export type AdminTab = 'notifications' | 'products' | 'system' | 'settings';

interface EphemeralAlertItem {
  id: number;
  source: string;
  title: string;
  body: string;
  createdAt: string;
  isRead: boolean;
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

  // Shop settings + external order URL + account credentials change
  const [name, setName] = useState(shop.name);
  const [instagramHandle, setInstagramHandle] = useState(
    shop.instagramHandle || (shop.handle || 'rookie_club26').replace(/^@+/, ''),
  );
  const [hours, setHours] = useState(shop.hours);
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

  // System & Safe Cache Control
  const [systemStatus, setSystemStatus] = useState<SystemStatusData | null>(null);
  const [loadingSystem, setLoadingSystem] = useState(false);
  const [clearingScope, setClearingScope] = useState('');
  const [sysNotice, setSysNotice] = useState('');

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
      }
      await loadAlerts();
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
    setInstagramHandle(
      shop.instagramHandle || (shop.handle || 'rookie_club26').replace(/^@+/, ''),
    );
    setHours(shop.hours);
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
    onAlertsUpdated?.(0, []);
    onAdminAuthChange?.(false);
    onToast('Đã đăng xuất tài khoản Quản trị.');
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
          instagramHandle,
          hours,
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
            <img src="/images/ain-logo.jpg?v=da4" alt="AIN Seoul Studio" className="admin-login-logo" />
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
                            <span>Mở hộp thư DM @rookie_club26</span>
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
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '420px', overflowY: 'auto', paddingRight: '4px' }}>
                <div className="channel-status-strip">
                  <div className="channel-status-pill">
                    <strong style={{ color: 'var(--ain-burgundy)' }}>1. Chế độ pháp lý</strong>
                    <span style={{ color: '#13613c', fontWeight: 600 }}>Trưng bày 0% dữ liệu người dùng</span>
                  </div>
                  <div className="channel-status-pill">
                    <strong style={{ color: 'var(--ain-burgundy)' }}>2. Instagram (@{instagramHandle || 'rookie_club26'})</strong>
                    <span style={{ color: '#13613c', fontWeight: 600 }}>Khách tự soạn tin &amp; nhắn DM trực tiếp</span>
                  </div>
                </div>

                <form onSubmit={handleSaveSettings} className="sys-section-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <strong style={{ fontSize: '14px', color: 'var(--ain-burgundy)' }}>
                    Thông tin cửa hàng &amp; Kênh liên hệ Instagram
                  </strong>
                  <label style={{ fontSize: '13px', fontWeight: 600 }}>
                    Tên cửa hàng
                    <input
                      type="text"
                      className="chat-input"
                      style={{ marginTop: '5px' }}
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
                      style={{ marginTop: '5px' }}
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
                      style={{ marginTop: '5px' }}
                      value={hours}
                      onChange={(e) => setHours(e.target.value)}
                    />
                  </label>
                  <label style={{ fontSize: '13px', fontWeight: 600 }}>
                    Link Google Form / Biểu mẫu ngoài (tuỳ chọn)
                    <input
                      type="url"
                      className="chat-input"
                      style={{ marginTop: '5px' }}
                      value={externalOrderUrl}
                      onChange={(e) => setExternalOrderUrl(e.target.value)}
                      placeholder="https://docs.google.com/forms/... (để trống nếu chỉ nhận qua Instagram)"
                    />
                    <span style={{ display: 'block', marginTop: '4px', fontSize: '11.5px', fontWeight: 400, color: 'var(--ink-muted)' }}>
                      Nếu điền link Google Form riêng, khách có thể mở thẳng form ngoài (dữ liệu nằm bên Google Form của bạn, không lưu trên web).
                    </span>
                  </label>

                  <button type="submit" className="btn-primary" disabled={saving} style={{ alignSelf: 'flex-start' }}>
                    {saving ? 'Đang lưu vào DB...' : 'Lưu cài đặt shop'}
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
