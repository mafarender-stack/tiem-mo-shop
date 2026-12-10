import { useEffect, useMemo, useState } from 'react';
import { dispatchClientEmailRelay } from '../utils/emailRelay';
import type { UnreadTickerItem } from './Navbar';
import {
  autoSyncAdminPushSilent,
  disableAdminWebPush,
  enableAdminWebPush,
  getCurrentPushState,
  playShopOrderChime,
  showLocalOrderNotification,
  type LocalPushState,
} from '../utils/webPush';
import {
  Activity,
  Bell,
  BellOff,
  BellRing,
  Check,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  HardDriveDownload,
  ImagePlus,
  Instagram,
  KeyRound,
  Lock,
  LogOut,
  MailCheck,
  Package,
  Plus,
  RefreshCw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { CategoryItem, CustomerOrder, Product, ShopInfo, StoreId } from '../types';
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

interface AdminUser {
  id: number;
  username: string;
  displayName: string;
}

interface AdminSecrets {
  exportToken: string;
  sheetsWebhookUrl: string;
  notifyEmail: string;
  smtpUser?: string;
  hasSmtpPass?: boolean;
  hasResendKey?: boolean;
  emailMode?: 'gmail_smtp' | 'resend' | 'apps_script' | 'formsubmit';
}

interface AdminNotificationItem {
  id: number;
  type: string;
  refCode: string;
  title: string;
  body: string;
  customerIg: string;
  customerPhone: string;
  isRead: boolean;
  createdAt: string;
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
  initialTab?: 'notifications' | 'products';
  onClose: () => void;
  onSaved: (updated: ShopInfo) => void;
  onCatalogRefresh: () => void;
  onAdminAuthChange?: (loggedIn: boolean) => void;
  onUnreadChange?: (count: number) => void;
  onUnreadItemsChange?: (items: UnreadTickerItem[]) => void;
  onToast: (msg: string) => void;
}

type AdminTab = 'notifications' | 'products' | 'orders' | 'inquiries' | 'system' | 'settings';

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

const ADMIN_STORE_OPTIONS: Array<{ id: StoreId; label: string }> = [
  { id: 'oliveyoung', label: 'Olive Young' },
  { id: 'daiso', label: 'Daiso Korea' },
  { id: 'lottemart', label: 'Lotte Mart' },
  { id: 'emart', label: 'E-Mart' },
  { id: 'musinsa', label: 'MUSINSA' },
  { id: 'spao', label: 'SPAO Korea' },
  { id: 'artbox', label: 'ARTBOX' },
  { id: 'butter', label: 'Butter Shop' },
  { id: 'clue', label: 'CLUE' },
  { id: 'ost', label: 'O.S.T' },
];

const APPS_SCRIPT_SNIPPET = `function doPost(e) {
  var d = JSON.parse(e.postData.contents);
  if (d.action === "notify_email" && d.notifyEmail) {
    MailApp.sendEmail(d.notifyEmail, d.subject || "[AIN Korea] Thông báo mới", d.text || "");
    return ContentService.createTextOutput(JSON.stringify({ ok: true, emailed: true })).setMimeType(ContentService.MimeType.JSON);
  }
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  if (sheet.getLastRow() === 0) {
    sheet.appendRow(["Mã đơn", "Thời gian", "Tên khách hàng", "Địa chỉ", "SĐT", "Instagram", "Sản phẩm muốn mua", "Trạng thái"]);
  }
  sheet.appendRow([d.orderCode, d.createdAt, d.customerName, d.address, "'" + d.phone, d.customerIg, d.productName, d.status || "Mới"]);
  if (d.notifyEmail && !d.test) {
    MailApp.sendEmail(d.notifyEmail, "[AIN] Đơn mới " + d.orderCode + " - " + d.customerName, "Khách: " + d.customerName + "\\nSĐT: " + d.phone + "\\nIG: " + d.customerIg + "\\nĐ/C: " + d.address + "\\nMón: " + d.productName);
  }
  return ContentService.createTextOutput(JSON.stringify({ ok: true, emailed: Boolean(d.notifyEmail) })).setMimeType(ContentService.MimeType.JSON);
}`;

const ORDER_STATUSES = ['Mới', 'Đã báo giá', 'Đã chốt', 'Đã giao', 'Đã hủy'];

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
  shop,
  products,
  categories,
  initialTab = 'products',
  onClose,
  onSaved,
  onCatalogRefresh,
  onAdminAuthChange,
  onUnreadChange,
  onUnreadItemsChange,
  onToast,
}: OwnerSettingsModalProps) {
  const [authChecked, setAuthChecked] = useState(false);
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [adminSecrets, setAdminSecrets] = useState<AdminSecrets>({
    exportToken: '',
    sheetsWebhookUrl: '',
    notifyEmail: 'mafarender@gmail.com',
    smtpUser: 'mafarender@gmail.com',
    hasSmtpPass: false,
    hasResendKey: false,
    emailMode: 'formsubmit',
  });
  const [loginUsername, setLoginUsername] = useState('admin');
  const [loginPassword, setLoginPassword] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  const [tab, setTab] = useState<AdminTab>(initialTab);
  const [dbStatus, setDbStatus] = useState<DbStatusInfo | null>(null);
  const [error, setError] = useState('');

  // Web Notification Center + OS Web Push
  const [notifications, setNotifications] = useState<AdminNotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [loadingNotifs, setLoadingNotifs] = useState(false);
  const [pushState, setPushState] = useState<LocalPushState>({
    supported: true,
    permission: 'default',
    mode: 'off',
    subscribed: false,
    endpoint: '',
  });
  const [pushDeviceCount, setPushDeviceCount] = useState(0);
  const [pushBusy, setPushBusy] = useState(false);

  // Shop settings + email + account credentials change
  const [name, setName] = useState(shop.name);
  const [instagramHandle, setInstagramHandle] = useState(
    shop.instagramHandle || (shop.handle || 'rookie_club26').replace(/^@+/, ''),
  );
  const [hours, setHours] = useState(shop.hours);
  const [notifyEmail, setNotifyEmail] = useState('mafarender@gmail.com');
  const [smtpUser, setSmtpUser] = useState('mafarender@gmail.com');
  const [smtpPassInput, setSmtpPassInput] = useState('');
  const [resendKeyInput, setResendKeyInput] = useState('');
  const [sheetsWebhookUrl, setSheetsWebhookUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [testingEmail, setTestingEmail] = useState(false);

  const [newUsernameInput, setNewUsernameInput] = useState('');
  const [curPassword, setCurPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);

  // Orders & Excel tab
  const [orders, setOrders] = useState<CustomerOrder[]>([]);
  const [loadingOrders, setLoadingOrders] = useState(false);
  const [showSheetsGuide, setShowSheetsGuide] = useState(false);
  const [showAppsScriptCode, setShowAppsScriptCode] = useState(false);
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [copiedFormula, setCopiedFormula] = useState(false);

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
  const [formShortDesc, setFormShortDesc] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formDetailsText, setFormDetailsText] = useState('');
  const [formTagsText, setFormTagsText] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [savingProd, setSavingProd] = useState(false);

  // Inquiries
  const [inquiries, setInquiries] = useState<InquiryRecord[]>([]);
  const [loadingInq, setLoadingInq] = useState(false);

  // System & Safe Cache Control
  const [systemStatus, setSystemStatus] = useState<SystemStatusData | null>(null);
  const [loadingSystem, setLoadingSystem] = useState(false);
  const [clearingScope, setClearingScope] = useState('');
  const [normalizing, setNormalizing] = useState(false);
  const [pruningLogs, setPruningLogs] = useState(false);
  const [normalizeReport, setNormalizeReport] = useState<NormalizeResultInfo | null>(null);
  const [sysNotice, setSysNotice] = useState('');

  async function refreshPushStatus() {
    const [localState, vapidRes] = await Promise.all([
      getCurrentPushState(),
      fetch('/api/admin/push/vapid')
        .then((r) => r.json())
        .catch(() => null),
    ]);
    setPushState(localState);
    if (vapidRes?.ok) {
      setPushDeviceCount(Number(vapidRes.subscribedCount || 0));
    }
  }

  async function loadProtectedAdminData() {
    setLoadingOrders(true);
    setLoadingInq(true);
    setLoadingNotifs(true);
    try {
      const [dbRes, prodsRes, ordRes, inqRes, notifRes] = await Promise.all([
        fetch('/api/db/status').then((r) => r.json()),
        fetch('/api/admin/products').then((r) => r.json()),
        fetch('/api/orders').then((r) => r.json()),
        fetch('/api/inquiries').then((r) => r.json()),
        fetch('/api/admin/notifications').then((r) => r.json()),
      ]);
      if (dbRes?.ok) setDbStatus(dbRes);
      if (prodsRes?.ok && Array.isArray(prodsRes.products)) {
        setAdminProducts(prodsRes.products);
      }
      if (ordRes?.ok && Array.isArray(ordRes.orders)) {
        setOrders(ordRes.orders);
      }
      if (inqRes?.ok && Array.isArray(inqRes.inquiries)) {
        setInquiries(inqRes.inquiries);
      }
      if (notifRes?.ok && Array.isArray(notifRes.items)) {
        setNotifications(notifRes.items);
        const uCount = Number(notifRes.unreadCount || 0);
        setUnreadCount(uCount);
        onUnreadChange?.(uCount);
        onUnreadItemsChange?.(notifRes.items.filter((it: AdminNotificationItem) => !it.isRead));
      }
      refreshPushStatus();
    } catch {
      // ignore
    } finally {
      setLoadingOrders(false);
      setLoadingInq(false);
      setLoadingNotifs(false);
    }
  }

  async function checkAdminSession() {
    setAuthChecked(false);
    setError('');
    try {
      const res = await fetch('/api/admin/me').then((r) => r.json());
      if (res?.authenticated && res.user) {
        setAdminUser(res.user);
        setNewUsernameInput(res.user.username);
        onAdminAuthChange?.(true);
        autoSyncAdminPushSilent();
        if (res.secrets) {
          setAdminSecrets(res.secrets);
          setSheetsWebhookUrl(res.secrets.sheetsWebhookUrl || '');
          setNotifyEmail(res.secrets.notifyEmail || 'mafarender@gmail.com');
          setSmtpUser(res.secrets.smtpUser || res.secrets.notifyEmail || 'mafarender@gmail.com');
        }
        await loadProtectedAdminData();
      } else {
        setAdminUser(null);
        onAdminAuthChange?.(false);
      }
    } catch {
      setAdminUser(null);
      onAdminAuthChange?.(false);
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
    setError('');
    if (open) {
      setTab(initialTab);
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
      setNewUsernameInput(data.user.username);
      onAdminAuthChange?.(true);
      if (data.secrets) {
        setAdminSecrets(data.secrets);
        setSheetsWebhookUrl(data.secrets.sheetsWebhookUrl || '');
        setNotifyEmail(data.secrets.notifyEmail || 'mafarender@gmail.com');
        setSmtpUser(data.secrets.smtpUser || data.secrets.notifyEmail || 'mafarender@gmail.com');
      }
      setLoginPassword('');
      onToast(`Chào mừng ${data.user.displayName} đã đăng nhập!`);
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission !== 'denied') {
        enableAdminWebPush()
          .then(() => refreshPushStatus())
          .catch(() => {});
      }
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
    setOrders([]);
    setInquiries([]);
    setNotifications([]);
    setUnreadCount(0);
    setAdminProducts([]);
    setSystemStatus(null);
    onAdminAuthChange?.(false);
    onUnreadItemsChange?.([]);
    onToast('Đã đăng xuất tài khoản Quản trị.');
  }

  async function handleMarkNotifRead(id: number) {
    try {
      const resp = await fetch('/api/admin/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        setNotifications((prev) => {
          const next = prev.map((n) => (n.id === id ? { ...n, isRead: true } : n));
          onUnreadItemsChange?.(next.filter((it) => !it.isRead));
          return next;
        });
        const uCount = Number(data.unreadCount || 0);
        setUnreadCount(uCount);
        onUnreadChange?.(uCount);
      }
    } catch {
      // ignore
    }
  }

  async function handleMarkAllNotifsRead() {
    try {
      const resp = await fetch('/api/admin/notifications/read', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ all: true }),
      });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
        setUnreadCount(0);
        onUnreadChange?.(0);
        onUnreadItemsChange?.([]);
        onToast('Đã đánh dấu toàn bộ thông báo là đã đọc.');
      }
    } catch {
      // ignore
    }
  }

  async function handleToggleWebPush() {
    setPushBusy(true);
    setError('');
    try {
      if (pushState.mode !== 'off') {
        const res = await disableAdminWebPush();
        setPushDeviceCount(res.subscribedCount);
        await refreshPushStatus();
        onToast('Đã tắt chuông báo trên thiết bị này.');
      } else {
        const res = await enableAdminWebPush();
        if (!res.ok) {
          throw new Error(res.error || 'Không bật được chuông báo.');
        }
        setPushDeviceCount(res.subscribedCount);
        await refreshPushStatus();
        playShopOrderChime();
        if (res.mode === 'local') {
          showLocalOrderNotification(
            '🔔 AIN Shop · Đã bật chuông báo!',
            'Khi có đơn mới, máy sẽ reo chuông & hiện thông báo nổi ngay lập tức.',
          );
          onToast(res.note || 'Đã bật chuông + thông báo nổi trên web!');
        } else {
          onToast('🔔 Đã bật chuông báo đơn mới nền thành công!');
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi thiết lập chuông báo.');
    } finally {
      setPushBusy(false);
    }
  }

  async function handleTestWebPush() {
    setPushBusy(true);
    setError('');
    try {
      playShopOrderChime();
      const resp = await fetch('/api/admin/push/test', { method: 'POST' });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Chưa gửi được chuông báo thử.');
      }
      if (Number(data.sent || 0) > 0) {
        onToast(`🔔 Đã phát chuông & gửi thông báo đẩy tới ${data.sent} thiết bị!`);
      } else {
        const showedLocal = showLocalOrderNotification(
          '🔔 AIN Shop · Chuông báo đang hoạt động!',
          'Đơn hàng mới sẽ reo chuông & bật thông báo nổi ngay lập tức.',
        );
        onToast(
          showedLocal
            ? '🔔 Đã phát chuông & bật thông báo nổi trên trình duyệt!'
            : 'Đã phát chuông trên web! Bấm "Bật chuông báo nền" để bật thêm thông báo nổi.',
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi gửi thử chuông báo.');
    } finally {
      setPushBusy(false);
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
    setFormStores(['oliveyoung', 'daiso']);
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
    setFormStores((p.stores?.length ? p.stores : ['oliveyoung', 'daiso']) as StoreId[]);
    setFormShortDesc(p.shortDesc || '');
    setFormDescription(p.description || '');
    setFormDetailsText((p.details || []).join('\n'));
    setFormTagsText((p.tags || []).join(', '));
    setShowProdEditor(true);
  }

  function toggleFormStore(sid: StoreId) {
    setFormStores((prev) =>
      prev.includes(sid)
        ? prev.length > 1
          ? prev.filter((s) => s !== sid)
          : prev
        : [...prev, sid],
    );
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
      const bodyPayload: Record<string, unknown> = {
        name,
        instagramHandle,
        hours,
        notifyEmail,
        smtpUser,
      };
      if (smtpPassInput.trim()) bodyPayload.smtpPass = smtpPassInput.trim();
      if (resendKeyInput.trim()) bodyPayload.resendApiKey = resendKeyInput.trim();

      const resp = await fetch('/api/shop/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(bodyPayload),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Không lưu được cài đặt.');
      }
      if (data.secrets) setAdminSecrets(data.secrets);
      setSmtpPassInput('');
      setResendKeyInput('');
      onSaved(data.shop);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi khi lưu.');
    } finally {
      setSaving(false);
    }
  }

  async function handleClearEmailSecret(flag: 'clearSmtpPass' | 'clearResendKey') {
    setSaving(true);
    setError('');
    try {
      const resp = await fetch('/api/shop/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [flag]: true }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Không xoá được khoá cũ.');
      if (data.secrets) setAdminSecrets(data.secrets);
      onToast('Đã xoá mật khẩu / khoá kết nối cũ.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi xoá khoá.');
    } finally {
      setSaving(false);
    }
  }

  async function handleTestNotifyEmail() {
    setTestingEmail(true);
    setError('');
    try {
      const resp = await fetch('/api/admin/test-email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notifyEmail }),
      });
      const data = await resp.json();
      if (!resp.ok) {
        throw new Error(data.error || 'Chưa gửi được email thử.');
      }
      if (!data.ok) {
        if (data.clientRelay) {
          const relayRes = await dispatchClientEmailRelay(data.clientRelay);
          if (relayRes.ok) {
            onToast(
              relayRes.info
                ? `Đã gửi tới ${data.targetEmail}: ${relayRes.info}`
                : `Đã gửi email thử nghiệm tới ${data.targetEmail}!`,
            );
            return;
          }
          throw new Error(relayRes.error || data.error || 'Chưa gửi được email thử.');
        }
        throw new Error(data.error || 'Chưa gửi được email thử.');
      }
      onToast(
        data.info
          ? `Đã gửi tới ${data.targetEmail}: ${data.info}`
          : `Đã gửi email thử nghiệm tới ${data.targetEmail}!`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi gửi email thử.');
    } finally {
      setTestingEmail(false);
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
      if (data.secrets) setAdminSecrets(data.secrets);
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
      await loadProtectedAdminData();
      onToast(`Đã xóa đơn ${order.orderCode}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xóa được đơn hàng.');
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
      await loadProtectedAdminData();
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

  const originUrl =
    typeof window !== 'undefined' && window.location.origin
      ? window.location.origin
      : 'https://ain-korea.onrender.com';
  const importDataFormula = adminSecrets.exportToken
    ? `=IMPORTDATA("${originUrl}/api/orders/export.csv?key=${adminSecrets.exportToken}")`
    : `=IMPORTDATA("${originUrl}/api/orders/export.csv")`;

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
              Khu vực dành riêng cho chủ shop đăng mẫu sản phẩm mới, xem đơn đặt hàng &amp; xuất Excel.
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
                          ? `${dbStatus.engineLabel} · ${dbStatus.counts.products} SP · ${dbStatus.counts.orders ?? orders.length} đơn đặt`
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
                  loadProtectedAdminData();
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
                aria-selected={tab === 'orders'}
                className={`admin-tab-btn ${tab === 'orders' ? 'active' : ''}`}
                onClick={() => {
                  setTab('orders');
                  loadProtectedAdminData();
                }}
              >
                <FileSpreadsheet size={14} />
                <span>Đơn đặt &amp; Excel ({orders.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'inquiries'}
                className={`admin-tab-btn ${tab === 'inquiries' ? 'active' : ''}`}
                onClick={() => {
                  setTab('inquiries');
                  loadProtectedAdminData();
                }}
              >
                <span>Đơn hỏi IG ({inquiries.length})</span>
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
                    <div style={{ flex: 1, minWidth: '210px' }}>
                      <strong style={{ fontSize: '13.5px', color: 'var(--ain-burgundy)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                        <BellRing size={15} />
                        <span>Chuông báo đơn mới &amp; Dòng chữ chạy tự động</span>
                      </strong>
                      <div style={{ fontSize: '12px', color: 'var(--ink-muted)', marginTop: '3px', lineHeight: 1.45 }}>
                        {pushState.mode === 'webpush' ? (
                          <span style={{ color: '#13613c', fontWeight: 600 }}>
                            ✓ Tự động bật: Chuông nền (kể cả khi tắt web) + dòng chữ chạy ngang trên đầu trang ({pushDeviceCount} thiết bị).
                          </span>
                        ) : pushState.mode === 'local' ? (
                          <span style={{ color: '#13613c', fontWeight: 600 }}>
                            ✓ Tự động bật: Chuông reo + thông báo nổi + dòng chữ chạy trên đầu trang.
                          </span>
                        ) : pushState.permission === 'denied' ? (
                          <span style={{ color: '#b43c5c', fontWeight: 600 }}>
                            Trình duyệt đang chặn thông báo — mở biểu tượng ổ khóa trên thanh địa chỉ → Cho phép Thông báo.
                          </span>
                        ) : (
                          <span>
                            Tự kích hoạt ngay khi bạn bấm bất kỳ đâu hoặc đăng nhập Admin (dòng chữ chạy báo đơn trên đầu trang vẫn hoạt động sẵn!).
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)', marginTop: '3px' }}>
                        Mẹo iPhone: mở Safari → bấm Chia sẻ → <strong>Thêm vào MH chính</strong> → mở lại app AIN để nhận báo kể cả khi tắt app.
                      </div>
                    </div>
                    <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap' }}>
                      {pushState.mode === 'off' ? (
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ padding: '7px 12px', fontSize: '12.5px' }}
                          disabled={pushBusy}
                          onClick={handleToggleWebPush}
                        >
                          <BellRing size={13} />
                          <span>{pushBusy ? 'Đang bật...' : 'Kích hoạt ngay'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn-pick-card"
                          style={{ padding: '7px 11px', fontSize: '12px' }}
                          disabled={pushBusy}
                          onClick={handleToggleWebPush}
                        >
                          <BellOff size={13} />
                          <span>Tắt trên máy này</span>
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '7px 11px', fontSize: '12.5px' }}
                        disabled={pushBusy}
                        onClick={handleTestWebPush}
                      >
                        <Bell size={13} />
                        <span>Test chuông báo ngay</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="admin-orders-toolbar">
                  <div style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
                    <strong>Hộp thư thông báo 3 kênh</strong> — Chưa đọc:{' '}
                    <strong style={{ color: 'var(--ain-burgundy)' }}>{unreadCount}</strong>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '7px 11px', fontSize: '12.5px' }}
                        onClick={handleMarkAllNotifsRead}
                      >
                        <Check size={13} />
                        <span>Đánh dấu tất cả đã đọc</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-pick-card"
                      style={{ padding: '7px 11px', fontSize: '12.5px' }}
                      onClick={() => loadProtectedAdminData()}
                    >
                      <RefreshCw size={13} />
                      <span>Làm mới</span>
                    </button>
                  </div>
                </div>

                <div className="admin-list-scroll">
                  {loadingNotifs ? (
                    <div style={{ padding: '20px', textAlign: 'center', color: 'var(--ink-muted)' }}>
                      Đang tải hộp thư thông báo...
                    </div>
                  ) : notifications.length === 0 ? (
                    <div style={{ padding: '24px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '13.5px' }}>
                      Chưa có thông báo mới. Khi có khách gửi đơn nhanh hoặc nhắn trực tiếp, thông báo sẽ hiện ngay tại đây, reo chuông báo trên web và chuyển về Gmail/Instagram.
                    </div>
                  ) : (
                    notifications.map((n) => {
                      const cleanCustomerIg = String(n.customerIg || '')
                        .trim()
                        .replace(/^@+/, '')
                        .replace(/[^a-zA-Z0-9._]/g, '');
                      return (
                        <div
                          key={n.id}
                          className={`admin-notif-row ${!n.isRead ? 'admin-notif-unread' : ''}`}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                              {!n.isRead && (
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
                              <span className="sheet-sync-badge" style={{ background: n.type === 'order' ? '#edf9f2' : '#f4eef7', color: n.type === 'order' ? '#13613c' : '#5e2b7a' }}>
                                {n.type === 'order' ? 'Đơn đặt' : 'Tin nhắn'}
                              </span>
                              <strong style={{ fontSize: '13.5px' }}>{n.title}</strong>
                            </div>
                            <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                              {new Date(n.createdAt).toLocaleString('vi-VN')}
                            </span>
                          </div>
                          <div style={{ fontSize: '12.5px', color: 'var(--ink-body)', lineHeight: 1.45 }}>
                            {n.body}
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap', marginTop: '2px' }}>
                            <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                              {n.customerPhone ? `SĐT: ${n.customerPhone}` : ''}
                              {n.customerPhone && n.customerIg ? ' · ' : ''}
                              {n.customerIg ? `IG: ${n.customerIg}` : ''}
                            </span>
                            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                              {cleanCustomerIg && (
                                <a
                                  href={`https://www.instagram.com/${cleanCustomerIg}/`}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="btn-pick-card"
                                  style={{ padding: '4px 9px', fontSize: '11.5px', textDecoration: 'none' }}
                                >
                                  <Instagram size={12} />
                                  <span>Nhắn IG khách</span>
                                </a>
                              )}
                              {!n.isRead && (
                                <button
                                  type="button"
                                  className="btn-pick-card"
                                  style={{ padding: '4px 9px', fontSize: '11.5px' }}
                                  onClick={() => handleMarkNotifRead(n.id)}
                                >
                                  <Check size={12} />
                                  <span>Đánh dấu đã đọc</span>
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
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
                        Cửa hàng chính hãng tại Hàn Quốc:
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
                    onClick={loadProtectedAdminData}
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
                      <strong>Cách 1 (Nhanh 5 giây, có mã bảo mật riêng của shop):</strong> Mở 1 file Google Sheets trống, dán công thức này vào ô <code>A1</code>:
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
                          onToast('Đã sao chép công thức Google Sheets bảo mật!');
                        }}
                      >
                        {copiedFormula ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedFormula ? 'Đã chép' : 'Chép'}</span>
                      </button>
                    </div>

                    <div style={{ fontSize: '12.5px', color: 'var(--ink-muted)', marginBottom: '6px' }}>
                      <strong>Cách 2 (Đẩy tức thì qua Apps Script Webhook):</strong> Dán URL Web App Google Apps Script:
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
                    onClick={loadProtectedAdminData}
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

            {tab === 'settings' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '420px', overflowY: 'auto', paddingRight: '4px' }}>
                <div className="channel-status-strip">
                  <div className="channel-status-pill">
                    <strong style={{ color: 'var(--ain-burgundy)' }}>1. Tài khoản Web (Realtime)</strong>
                    <span style={{ color: '#13613c', fontWeight: 600 }}>Đang hoạt động · Chuông báo góc trên</span>
                  </div>
                  <div className="channel-status-pill">
                    <strong style={{ color: 'var(--ain-burgundy)' }}>2. Instagram (@{instagramHandle || 'rookie_club26'})</strong>
                    <span style={{ color: '#13613c', fontWeight: 600 }}>Đang hoạt động · Nút nhắn khách 1 chạm</span>
                  </div>
                  <div className="channel-status-pill">
                    <strong style={{ color: 'var(--ain-burgundy)' }}>3. Gmail ({notifyEmail || 'mafarender@gmail.com'})</strong>
                    <span style={{ color: adminSecrets.emailMode === 'formsubmit' ? '#92400e' : '#13613c', fontWeight: 600 }}>
                      {adminSecrets.emailMode === 'gmail_smtp'
                        ? 'Gmail SMTP tức thì (~1 giây)'
                        : adminSecrets.emailMode === 'resend'
                          ? 'Resend API tức thì'
                          : adminSecrets.emailMode === 'apps_script'
                            ? 'Google Apps Script MailApp'
                            : 'FormSubmit dự phòng (cài App Password để gửi 1s)'}
                    </span>
                  </div>
                </div>

                <form onSubmit={handleSaveSettings} className="sys-section-card" style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <strong style={{ fontSize: '14px', color: 'var(--ain-burgundy)' }}>
                    Thông tin cửa hàng, Instagram &amp; Kênh gửi Gmail tức thì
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
                    Email nhận thông báo đơn &amp; tin nhắn mới
                    <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '5px' }}>
                      <input
                        type="email"
                        className="chat-input"
                        style={{ flex: 1, minWidth: '200px' }}
                        value={notifyEmail}
                        onChange={(e) => setNotifyEmail(e.target.value)}
                        placeholder="mafarender@gmail.com"
                      />
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '7px 11px', fontSize: '12.5px' }}
                        disabled={testingEmail || !notifyEmail.trim()}
                        onClick={handleTestNotifyEmail}
                      >
                        {testingEmail ? 'Đang gửi...' : 'Gửi email thử'}
                      </button>
                    </div>
                  </label>

                  <div className="admin-form-grid">
                    <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                      Gmail gửi đi (SMTP User)
                      <input
                        type="email"
                        className="chat-input"
                        style={{ marginTop: '4px' }}
                        value={smtpUser}
                        onChange={(e) => setSmtpUser(e.target.value)}
                        placeholder="mafarender@gmail.com"
                      />
                    </label>
                    <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                      Mật khẩu ứng dụng Gmail 16 ký tự{' '}
                      {adminSecrets.hasSmtpPass && (
                        <span style={{ color: '#13613c' }}>(✓ Đã lưu)</span>
                      )}
                      <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                        <input
                          type="password"
                          className="chat-input"
                          style={{ flex: 1 }}
                          value={smtpPassInput}
                          onChange={(e) => setSmtpPassInput(e.target.value)}
                          placeholder={
                            adminSecrets.hasSmtpPass
                              ? 'Đã cấu hình (nhập mới nếu muốn đổi)'
                              : 'abcd efgh ijkl mnop'
                          }
                        />
                        {adminSecrets.hasSmtpPass && (
                          <button
                            type="button"
                            className="btn-pick-card"
                            style={{ padding: '6px 9px', fontSize: '11.5px' }}
                            onClick={() => handleClearEmailSecret('clearSmtpPass')}
                          >
                            Xoá
                          </button>
                        )}
                      </div>
                    </label>
                  </div>

                  <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                    Resend API Key (tuỳ chọn, miễn phí 3.000 mail/tháng){' '}
                    {adminSecrets.hasResendKey && (
                      <span style={{ color: '#13613c' }}>(✓ Đã lưu)</span>
                    )}
                    <div style={{ display: 'flex', gap: '6px', marginTop: '4px' }}>
                      <input
                        type="password"
                        className="chat-input"
                        style={{ flex: 1 }}
                        value={resendKeyInput}
                        onChange={(e) => setResendKeyInput(e.target.value)}
                        placeholder={
                          adminSecrets.hasResendKey
                            ? 'Đã lưu key (nhập mới để thay)'
                            : 're_xxxxxxxxx (nếu không dùng Gmail App Password)'
                        }
                      />
                      {adminSecrets.hasResendKey && (
                        <button
                          type="button"
                          className="btn-pick-card"
                          style={{ padding: '6px 9px', fontSize: '11.5px' }}
                          onClick={() => handleClearEmailSecret('clearResendKey')}
                        >
                          Xoá
                        </button>
                      )}
                    </div>
                  </label>

                  <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)', lineHeight: 1.45 }}>
                    <MailCheck size={13} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                    Để Gmail nhận thông báo <strong>tức thì 1 giây</strong> không phụ thuộc FormSubmit, vào{' '}
                    <a href="https://myaccount.google.com/apppasswords" target="_blank" rel="noopener noreferrer" style={{ color: 'var(--ain-burgundy)', fontWeight: 600 }}>
                      Google App Passwords
                    </a>{' '}
                    tạo 1 mã 16 ký tự rồi dán vào ô trên và bấm Lưu cài đặt.
                  </span>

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
