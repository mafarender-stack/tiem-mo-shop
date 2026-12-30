import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bell,
  BellRing,
  Calculator,
  Check,
  Copy,
  Crop,
  Database,
  Download,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Gift,
  ImagePlus,
  Instagram,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  MessageCircle,
  Monitor,
  Package,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';
import type {
  CategoryItem,
  GiftCombo,
  Product,
  ProductStockStatus,
  ProductVariant,
  ShopInfo,
  StoreId,
} from '../types';
import { formatPriceRangeOrFixed, formatVnd, getPriceNoteLabel } from '../utils/instagram';
import { getProductStockDisplay } from '../utils/productSpecs';
import { compressImageToOptimizedWebpDataUrl, formatBytesCompact } from '../utils/imageCompress';
import { CUSTOM_DELIVERY_OPTION, DELIVERY_METHODS, VIETNAM_PROVINCES } from '../utils/provinces';
import { ADMIN_STORE_OPTIONS, PRESET_STORES } from '../utils/stores';
import { playShopOrderChime, showLocalOrderNotification } from '../utils/webPush';
import { AdminAnalyticsPanel } from './AdminAnalyticsPanel';
import { AdminCombosManager } from './AdminCombosManager';
import { AdminOpsTools } from './AdminOpsTools';
import { AdminStoryStudio } from './AdminStoryStudio';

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
  role?: string;
}

export type AdminTab =
  | 'chat'
  | 'notifications'
  | 'products'
  | 'combos'
  | 'story'
  | 'sales'
  | 'system'
  | 'settings';

const DEFAULT_OWNER_QUICK_REPLIES = [
  'Còn nhận pick nha bạn ơi! Bạn nhắn sang IG @ain2026_ để shop gửi ảnh thật & chốt bill nhé.',
  'Hàng pick trực tiếp tại Hàn, đợt thứ 2 về sau 7–14 ngày ạ!',
  'Bạn thích mẫu nào hoặc ngân sách bao nhiêu để shop tư vấn thêm nha?',
];

interface LiveChatMessageItem {
  id: string;
  sender: 'buyer' | 'seller';
  text: string;
  createdAt: string;
}

interface LiveChatRoom {
  roomId: string;
  label: string;
  unreadForAdmin: number;
  lastMessageText: string;
  contextNote?: string;
  lastSender: 'buyer' | 'seller';
  updatedAt: string;
  messages: LiveChatRoomMessage[];
}

type LiveChatRoomMessage = LiveChatMessageItem;

interface EphemeralAlertItem {
  id: number;
  source: string;
  title: string;
  body: string;
  roomId?: string;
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

function maskPiiForExport(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  return s
    .replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g, '[đã ẩn Email]')
    .replace(/(?:\+84|84|0)(?:[\s.\-]*\d){8,10}/g, '[đã ẩn SĐT]')
    .replace(/\b\d{9,12}\b/g, '[đã ẩn số định danh]');
}

function neutralizeSpreadsheetFormula(raw: string): string {
  const s = String(raw ?? '');
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

function escapeHtmlCell(val: unknown): string {
  const safe = typeof val === 'number' ? String(val) : neutralizeSpreadsheetFormula(String(val ?? ''));
  return safe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function escapeCsvCell(val: unknown): string {
  const raw = typeof val === 'number' ? String(val) : neutralizeSpreadsheetFormula(String(val ?? '').replace(/\r?\n/g, ' '));
  return /[",]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;
}

interface OwnerSettingsModalProps {
  open: boolean;
  initialTab?: AdminTab;
  shop: ShopInfo;
  products: Product[];
  combos?: GiftCombo[];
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
  keepAlive?: {
    enabled: boolean;
    targetUrl: string;
    intervalMinutes: number;
    pingsOk: number;
    pingsFail: number;
    lastPingAt: string;
    lastStatus: number;
    lastLatencyMs: number | null;
  };
  emailNotifier?: {
    sentCount: number;
    failCount: number;
    lastChannel: string;
    lastSuccessAt: string;
    lastLatencyMs: number | null;
    lastError: string;
  };
}

const DEFAULT_HERO_IMAGE = '/images/hero-boutique.jpg';
const DEFAULT_HERO_POSITION = '50% 50%';

function parseObjectPosition(pos?: string): { x: number; y: number } {
  const m = String(pos || '').trim().match(/^(\d{1,3})%\s+(\d{1,3})%$/);
  if (!m) return { x: 50, y: 50 };
  return {
    x: Math.max(0, Math.min(100, Number(m[1]))),
    y: Math.max(0, Math.min(100, Number(m[2]))),
  };
}

async function validateImageMagicBytesClient(file: File): Promise<'image/jpeg' | 'image/png' | 'image/webp'> {
  if (file.size === 0) throw new Error('Tệp ảnh trống.');
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Ảnh gốc vượt quá 10 MB, vui lòng chọn ảnh nhẹ hơn.');
  }
  const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (head.length < 12) {
    throw new Error('Định dạng ảnh không hợp lệ (chỉ hỗ trợ JPG, JPEG, PNG, WebP).');
  }
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'image/jpeg';
  if (
    head[0] === 0x89 &&
    head[1] === 0x50 &&
    head[2] === 0x4e &&
    head[3] === 0x47 &&
    head[4] === 0x0d &&
    head[5] === 0x0a &&
    head[6] === 0x1a &&
    head[7] === 0x0a
  ) {
    return 'image/png';
  }
  const riff = String.fromCharCode(head[0], head[1], head[2], head[3]);
  const webp = String.fromCharCode(head[8], head[9], head[10], head[11]);
  if (riff === 'RIFF' && webp === 'WEBP') return 'image/webp';
  throw new Error('Tệp không đúng định dạng ảnh thật JPG, PNG hoặc WebP.');
}

async function renderCroppedHeroDataUrl(
  srcUrl: string,
  focusX: number,
  focusY: number,
  zoom: number,
  targetMime: 'image/jpeg' | 'image/png' | 'image/webp' = 'image/webp',
): Promise<string> {
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Không xử lý được tệp ảnh để cắt khung hình.'));
    el.src = srcUrl;
  });
  const outW = 1280;
  const outH = 960; // chuẩn khung 4:3 Hero desktop & mobile
  const srcRatio = img.width / Math.max(1, img.height);
  const dstRatio = outW / outH;

  let baseCropW = img.width;
  let baseCropH = img.height;
  if (srcRatio > dstRatio) {
    baseCropW = img.height * dstRatio;
  } else {
    baseCropH = img.width / dstRatio;
  }
  const safeZoom = Math.max(1, Math.min(2.4, zoom));
  const cropW = baseCropW / safeZoom;
  const cropH = baseCropH / safeZoom;
  const sx = Math.max(0, Math.min(img.width - cropW, (focusX / 100) * (img.width - cropW)));
  const sy = Math.max(0, Math.min(img.height - cropH, (focusY / 100) * (img.height - cropH)));

  const canvas = document.createElement('canvas');
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh canvas.');
  ctx.fillStyle = '#faf1f2';
  ctx.fillRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, cropW, cropH, 0, 0, outW, outH);

  const outFormat = targetMime === 'image/png' ? 'image/webp' : targetMime;
  const encoded = canvas.toDataURL(outFormat, 0.88);
  return encoded.startsWith('data:image/') ? encoded : canvas.toDataURL('image/jpeg', 0.86);
}

export function OwnerSettingsModal({
  open,
  initialTab,
  shop,
  products,
  combos = [],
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

  // Forgot-password Gmail 6-digit OTP recovery state (Owner only)
  const [recoveryStep, setRecoveryStep] = useState<'off' | 'request' | 'verify' | 'complete'>('off');
  const [recoveryUsername, setRecoveryUsername] = useState('');
  const [recoveryMaskedEmail, setRecoveryMaskedEmail] = useState('');
  const [recoveryOtp, setRecoveryOtp] = useState('');
  const [recoveryTicket, setRecoveryTicket] = useState('');
  const [recoveryNewPwd, setRecoveryNewPwd] = useState('');
  const [recoveryConfirmPwd, setRecoveryConfirmPwd] = useState('');
  const [showRecNewPwd, setShowRecNewPwd] = useState(false);
  const [showRecConfirmPwd, setShowRecConfirmPwd] = useState(false);
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [recoveryError, setRecoveryError] = useState('');
  const [recoveryInfo, setRecoveryInfo] = useState('');
  const [recoveryCooldown, setRecoveryCooldown] = useState(0);
  const [deferredResetReminder, setDeferredResetReminder] = useState(false);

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
  const [heroImage, setHeroImage] = useState(shop.heroImage || DEFAULT_HERO_IMAGE);
  const [heroImagePosition, setHeroImagePosition] = useState(
    shop.heroImagePosition || DEFAULT_HERO_POSITION,
  );
  const [heroFocusX, setHeroFocusX] = useState(() => parseObjectPosition(shop.heroImagePosition).x);
  const [heroFocusY, setHeroFocusY] = useState(() => parseObjectPosition(shop.heroImagePosition).y);
  const [heroDraftPreviewUrl, setHeroDraftPreviewUrl] = useState<string | null>(null);
  const [heroDraftMime, setHeroDraftMime] = useState<'image/jpeg' | 'image/png' | 'image/webp'>('image/webp');
  const [heroCropZoom, setHeroCropZoom] = useState(1);
  const [heroApplyCrop, setHeroApplyCrop] = useState(false);
  const [heroPreviewDevice, setHeroPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [heroDragActive, setHeroDragActive] = useState(false);
  const [heroUploading, setHeroUploading] = useState(false);
  const [heroNotice, setHeroNotice] = useState('');
  const [heroError, setHeroError] = useState('');
  const [uploadingLogo, setUploadingLogo] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [hours, setHours] = useState(shop.hours);
  const [location, setLocation] = useState(shop.location || '');
  const [contactNote, setContactNote] = useState(shop.contactNote || '');
  const [greeting, setGreeting] = useState(shop.greeting || '');
  const [externalOrderUrl, setExternalOrderUrl] = useState(shop.externalOrderUrl || '');
  const [emailAlertsEnabled, setEmailAlertsEnabled] = useState(true);
  const [notifyEmail, setNotifyEmail] = useState('mafarender@gmail.com');
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPassInput, setSmtpPassInput] = useState('');
  const [resendApiKeyInput, setResendApiKeyInput] = useState('');
  const [brevoApiKeyInput, setBrevoApiKeyInput] = useState('');
  const [hasSmtpPass, setHasSmtpPass] = useState(false);
  const [hasResendApiKey, setHasResendApiKey] = useState(false);
  const [hasBrevoApiKey, setHasBrevoApiKey] = useState(false);
  const [activeEmailChannel, setActiveEmailChannel] = useState<'brevo' | 'resend' | 'gmail_smtp' | 'none'>('none');
  const [testingEmail, setTestingEmail] = useState(false);
  const [emailTestFeedback, setEmailTestFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [copiedHealthUrl, setCopiedHealthUrl] = useState(false);
  const [krwRateInput, setKrwRateInput] = useState(String(shop.krwRate ?? 19.5));
  const [krwMarginInput, setKrwMarginInput] = useState(String(shop.krwMargin ?? 0));
  const [fetchingRate, setFetchingRate] = useState(false);
  const [pickFeePercentInput, setPickFeePercentInput] = useState(String(shop.pickFeePercent ?? 10));
  const [pickFixedFeeInput, setPickFixedFeeInput] = useState(String(shop.pickFixedFee ?? 25000));
  const [vacationEnabled, setVacationEnabled] = useState(Boolean(shop.vacationEnabled));
  const [vacationMessage, setVacationMessage] = useState(
    shop.vacationMessage || 'Shop đang tạm nghỉ đi pick đợt mới tại Hàn — khách vẫn gửi tin nhắn/đặt trước qua IG nhé!',
  );
  const [promoBannerEnabled, setPromoBannerEnabled] = useState(Boolean(shop.promoBannerEnabled));
  const [promoBannerText, setPromoBannerText] = useState(
    shop.promoBannerText || 'Olive Young & Daiso Korea đang nhiều mẫu xinh — chốt đơn pick Thứ 2 hàng tuần!',
  );
  const [cutoffEnabled, setCutoffEnabled] = useState(shop.cutoffEnabled !== false);
  const [cutoffWeekday, setCutoffWeekday] = useState(Number(shop.cutoffWeekday ?? 1));
  const [cutoffHour, setCutoffHour] = useState(Number(shop.cutoffHour ?? 21));
  const [cutoffLabel, setCutoffLabel] = useState(shop.cutoffLabel || 'Đợt pick Hàn kế tiếp');
  const [perkEnabled, setPerkEnabled] = useState(shop.perkEnabled !== false);
  const [perkThresholdInput, setPerkThresholdInput] = useState(String(shop.perkThreshold ?? 500000));
  const [perkLabelInput, setPerkLabelInput] = useState(
    shop.perkLabel || 'Miễn phí gói quà & viết thiệp tay chuẩn Hàn',
  );
  const [quickRepliesText, setQuickRepliesText] = useState(() =>
    (shop.quickReplies && shop.quickReplies.length > 0
      ? shop.quickReplies
      : DEFAULT_OWNER_QUICK_REPLIES
    ).join('\n'),
  );
  const [saving, setSaving] = useState(false);

  const [newUsernameInput, setNewUsernameInput] = useState('');
  const [curPassword, setCurPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [changingPwd, setChangingPwd] = useState(false);
  const [pwdError, setPwdError] = useState('');
  const [pwdSuccess, setPwdSuccess] = useState('');
  const [showLoginPwd, setShowLoginPwd] = useState(false);
  const [showCurPwd, setShowCurPwd] = useState(false);
  const [showNewPwd, setShowNewPwd] = useState(false);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);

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
  const [formStockStatus, setFormStockStatus] = useState<ProductStockStatus>('pick');
  const [formStockQty, setFormStockQty] = useState('');
  const [formIsRealPhoto, setFormIsRealPhoto] = useState<number>(0);
  const [formVariantsText, setFormVariantsText] = useState('');
  const [formShelfLife, setFormShelfLife] = useState('');
  const [formDimensions, setFormDimensions] = useState('');
  const [updatingStockId, setUpdatingStockId] = useState<string | null>(null);
  const [stockDrafts, setStockDrafts] = useState<Record<string, string>>({});
  const [autofillingProd, setAutofillingProd] = useState(false);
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

  // RAM Live Buyer <-> Seller Chat Inbox (Zero-PII)
  const [chatRooms, setChatRooms] = useState<LiveChatRoom[]>([]);
  const [liveChatUnread, setLiveChatUnread] = useState(0);
  const [selectedRoomId, setSelectedRoomId] = useState('');
  const [chatReplyInput, setChatReplyInput] = useState('');
  const [sendingChatReply, setSendingChatReply] = useState(false);
  const [loadingChats, setLoadingChats] = useState(false);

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
  const [exportIncludeLocalNotes, setExportIncludeLocalNotes] = useState(false);
  const [localDeliveryMap, setLocalDeliveryMap] = useState<Record<string, LocalDeliveryDetail>>(() =>
    getLocalDeliveryMap(),
  );

  // System & Safe Cache Control
  const [systemStatus, setSystemStatus] = useState<SystemStatusData | null>(null);
  const [loadingSystem, setLoadingSystem] = useState(false);
  const [clearingScope, setClearingScope] = useState('');
  const [sysNotice, setSysNotice] = useState('');

  async function loadLiveChats(silent = false) {
    if (!silent) setLoadingChats(true);
    try {
      const res = await fetch('/api/admin/live-chat/rooms').then((r) => r.json());
      if (res?.ok) {
        const list: LiveChatRoom[] = Array.isArray(res.rooms) ? res.rooms : [];
        const totalUnread = Number(res.totalUnreadForAdmin || 0);
        setLiveChatUnread((prevUnread) => {
          if (silent && totalUnread > prevUnread) {
            playShopOrderChime();
          }
          return totalUnread;
        });
        setChatRooms(list);
        setSelectedRoomId((prev) => {
          if (prev && list.some((r) => r.roomId === prev)) return prev;
          return list[0]?.roomId || '';
        });
      }
    } catch {
      // ignore
    } finally {
      if (!silent) setLoadingChats(false);
    }
  }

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
      await Promise.all([loadAlerts(), loadConfirmedSales(), loadLiveChats(true)]);
    } catch {
      // ignore
    }
  }

  function applyAdminSecrets(secrets?: Record<string, unknown> | null) {
    if (!secrets) return;
    setExternalOrderUrl(String(secrets.externalOrderUrl || ''));
    setEmailAlertsEnabled(secrets.emailAlertsEnabled !== false);
    setNotifyEmail(String(secrets.notifyEmail || 'mafarender@gmail.com'));
    setSmtpUser(String(secrets.smtpUser || ''));
    setHasSmtpPass(Boolean(secrets.hasSmtpPass));
    setHasResendApiKey(Boolean(secrets.hasResendApiKey));
    setHasBrevoApiKey(Boolean(secrets.hasBrevoApiKey));
    const ch = String(secrets.activeEmailChannel || 'none');
    setActiveEmailChannel(
      ch === 'brevo' || ch === 'resend' || ch === 'gmail_smtp' ? ch : 'none',
    );
    setSmtpPassInput('');
    setResendApiKeyInput('');
    setBrevoApiKeyInput('');
  }

  async function checkAdminSession() {
    setAuthChecked(false);
    setError('');
    try {
      const res = await fetch('/api/admin/me').then((r) => r.json());
      if (res?.authenticated && res.user) {
        setAdminUser(res.user);
        onAdminAuthChange?.(true);
        setNewUsernameInput('');
        applyAdminSecrets(res.secrets);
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
    const savedHeroUrl = shop.heroImage || DEFAULT_HERO_IMAGE;
    const savedHeroPos = shop.heroImagePosition || DEFAULT_HERO_POSITION;
    const parsedPos = parseObjectPosition(savedHeroPos);
    setHeroImage(savedHeroUrl);
    setHeroImagePosition(savedHeroPos);
    setHeroFocusX(parsedPos.x);
    setHeroFocusY(parsedPos.y);
    setHours(shop.hours);
    setLocation(shop.location || '');
    setContactNote(shop.contactNote || '');
    setGreeting(shop.greeting || '');
    setExternalOrderUrl(shop.externalOrderUrl || '');
    setKrwRateInput(String(shop.krwRate ?? 19.5));
    setKrwMarginInput(String(shop.krwMargin ?? 0));
    setPickFeePercentInput(String(shop.pickFeePercent ?? 10));
    setPickFixedFeeInput(String(shop.pickFixedFee ?? 25000));
    setVacationEnabled(Boolean(shop.vacationEnabled));
    setVacationMessage(
      shop.vacationMessage || 'Shop đang tạm nghỉ đi pick đợt mới tại Hàn — khách vẫn gửi tin nhắn/đặt trước qua IG nhé!',
    );
    setPromoBannerEnabled(Boolean(shop.promoBannerEnabled));
    setPromoBannerText(
      shop.promoBannerText || 'Olive Young & Daiso Korea đang nhiều mẫu xinh — chốt đơn pick Thứ 2 hàng tuần!',
    );
    setCutoffEnabled(shop.cutoffEnabled !== false);
    setCutoffWeekday(Number(shop.cutoffWeekday ?? 1));
    setCutoffHour(Number(shop.cutoffHour ?? 21));
    setCutoffLabel(shop.cutoffLabel || 'Đợt pick Hàn kế tiếp');
    setPerkEnabled(shop.perkEnabled !== false);
    setPerkThresholdInput(String(shop.perkThreshold ?? 500000));
    setPerkLabelInput(shop.perkLabel || 'Miễn phí gói quà & viết thiệp tay chuẩn Hàn');
    setQuickRepliesText(
      (shop.quickReplies && shop.quickReplies.length > 0
        ? shop.quickReplies
        : DEFAULT_OWNER_QUICK_REPLIES
      ).join('\n'),
    );
    setError('');
  }, [shop]);

  useEffect(() => {
    if (open) {
      setHeroCropZoom(1);
      setHeroApplyCrop(false);
      setHeroNotice('');
      setHeroError('');
      setHeroDraftPreviewUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return null;
      });
      if (initialTab) setTab(initialTab);
      checkAdminSession();
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open || !adminUser) return;
    const timer = setInterval(() => {
      loadLiveChats(true);
    }, 3000);
    return () => clearInterval(timer);
  }, [open, adminUser]);

  useEffect(() => {
    if (recoveryCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setRecoveryCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [recoveryCooldown]);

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
      setNewUsernameInput('');
      applyAdminSecrets(data.secrets);
      setLoginPassword('');
      setShowLoginPwd(false);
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
    setChatRooms([]);
    setLiveChatUnread(0);
    setSelectedRoomId('');
    setSales([]);
    setSalesSummary({ totalOrders: 0, totalItems: 0, totalRevenue: 0, byProvince: [] });
    setDeferredResetReminder(false);
    setRecoveryStep('off');
    setRecoveryError('');
    setRecoveryInfo('');
    onAlertsUpdated?.(0, []);
    onAdminAuthChange?.(false);
    onToast('Đã đăng xuất tài khoản Quản trị.');
  }

  function resetRecoveryFlow(nextStep: 'off' | 'request' = 'off') {
    setRecoveryStep(nextStep);
    setRecoveryError('');
    setRecoveryInfo('');
    setRecoveryOtp('');
    setRecoveryTicket('');
    setRecoveryNewPwd('');
    setRecoveryConfirmPwd('');
    setShowRecNewPwd(false);
    setShowRecConfirmPwd(false);
    if (nextStep === 'request') {
      setRecoveryUsername(loginUsername.trim());
    }
  }

  async function handleRequestRecoveryOtp(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setRecoveryError('');
    setRecoveryInfo('');
    setRecoveryLoading(true);
    try {
      const resp = await fetch('/api/admin/forgot-password/request', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: recoveryUsername.trim() }),
      });
      const rawText = await resp.text();
      let data: {
        ok?: boolean;
        username?: string;
        maskedEmail?: string;
        cooldownSec?: number;
        retryAfterSec?: number;
        error?: string;
      } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error('Máy chủ phản hồi không hợp lệ, vui lòng thử lại.');
      }
      if (resp.status === 429 && data.retryAfterSec) {
        setRecoveryCooldown(data.retryAfterSec);
      }
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Chưa gửi được mã OTP về Gmail.');
      }
      if (data.username) setRecoveryUsername(data.username);
      setRecoveryMaskedEmail(data.maskedEmail || 'Gmail đã đăng ký');
      setRecoveryCooldown(data.cooldownSec || 60);
      setRecoveryOtp('');
      setRecoveryStep('verify');
      const msg = `Đã gửi mã OTP 6 số về ${data.maskedEmail || 'Gmail chủ shop'}. Mã có hiệu lực trong 10 phút.`;
      setRecoveryInfo(msg);
      onToast(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi gửi mã OTP.';
      setRecoveryError(msg);
      onToast(msg);
    } finally {
      setRecoveryLoading(false);
    }
  }

  async function handleVerifyRecoveryOtp(e: React.FormEvent) {
    e.preventDefault();
    setRecoveryError('');
    setRecoveryInfo('');
    const cleanOtp = recoveryOtp.replace(/\s+/g, '');
    if (!/^\d{6}$/.test(cleanOtp)) {
      setRecoveryError('Vui lòng nhập đủ 6 chữ số OTP trong Gmail.');
      return;
    }
    setRecoveryLoading(true);
    try {
      const resp = await fetch('/api/admin/forgot-password/verify', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: recoveryUsername.trim(), otp: cleanOtp }),
      });
      const rawText = await resp.text();
      let data: { ok?: boolean; resetTicket?: string; username?: string; error?: string } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error('Máy chủ phản hồi không hợp lệ, vui lòng thử lại.');
      }
      if (!resp.ok || !data.ok || !data.resetTicket) {
        throw new Error(data.error || 'Mã OTP chưa đúng hoặc đã hết hạn.');
      }
      setRecoveryTicket(data.resetTicket);
      if (data.username) setRecoveryUsername(data.username);
      setRecoveryStep('complete');
      setRecoveryInfo(
        'Xác minh OTP thành công! Bạn có thể đặt mật khẩu mới ngay bên dưới, hoặc chọn vào Admin ngay và đổi sau.',
      );
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Lỗi xác minh mã OTP.');
    } finally {
      setRecoveryLoading(false);
    }
  }

  async function handleCompleteRecovery(mode: 'reset_password' | 'login_defer', e?: React.FormEvent) {
    if (e) e.preventDefault();
    setRecoveryError('');
    setRecoveryInfo('');

    const nextPass = recoveryNewPwd.trim();
    const nextConfirm = recoveryConfirmPwd.trim();
    if (mode === 'reset_password') {
      if (nextPass.length < 6) {
        setRecoveryError('Mật khẩu mới cần tối thiểu 6 ký tự.');
        return;
      }
      if (nextPass !== nextConfirm) {
        setRecoveryError('Mật khẩu mới nhập lại chưa khớp. Hãy bấm biểu tượng con mắt để kiểm tra lại nhé.');
        return;
      }
    }

    setRecoveryLoading(true);
    try {
      const resp = await fetch('/api/admin/forgot-password/complete', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resetTicket: recoveryTicket,
          mode,
          ...(mode === 'reset_password' ? { newPassword: nextPass } : {}),
        }),
      });
      const rawText = await resp.text();
      let data: {
        ok?: boolean;
        mode?: string;
        deferredPasswordReset?: boolean;
        user?: AdminUser;
        secrets?: Parameters<typeof applyAdminSecrets>[0];
        error?: string;
      } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error('Máy chủ phản hồi không hợp lệ, vui lòng thử lại.');
      }
      if (!resp.ok || !data.ok || !data.user) {
        throw new Error(data.error || 'Chưa hoàn tất được khôi phục tài khoản.');
      }

      setAdminUser(data.user);
      setLoginUsername(data.user.username);
      setLoginPassword('');
      setNewUsernameInput('');
      setShowLoginPwd(false);
      onAdminAuthChange?.(true);
      applyAdminSecrets(data.secrets);
      resetRecoveryFlow('off');

      if (mode === 'login_defer') {
        setDeferredResetReminder(true);
        setTab('settings');
        onToast('Đã đăng nhập bằng mã OTP Gmail! Bạn có thể đổi mật khẩu mới ngay trong tab Cài đặt hoặc để sau.');
      } else {
        setDeferredResetReminder(false);
        onToast('Đã đặt mật khẩu Admin mới và đăng nhập thành công! Các phiên cũ đã được đăng xuất.');
      }
      await loadProtectedAdminData();
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Lỗi hoàn tất khôi phục mật khẩu.');
    } finally {
      setRecoveryLoading(false);
    }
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

  function handleClearLocalDeliveryNotes() {
    try {
      localStorage.removeItem(LOCAL_STAFF_DELIVERY_KEY);
    } catch {
      // ignore
    }
    setLocalDeliveryMap({});
    onToast('Đã xoá sạch toàn bộ ghi chú địa chỉ cục bộ trên máy này.');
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

    const baseHeaders = [
      'STT',
      'Mã đơn ẩn danh',
      'Ngày xác nhận mua',
      'Sản phẩm đã mua',
      'Số lượng',
      'Giá trị tham khảo (VND)',
      'Tỉnh / Thành phố',
      'Hình thức giao',
      'Khu vực chung (ẩn danh)',
    ];
    const headers = exportIncludeLocalNotes
      ? [
          ...baseHeaders,
          'Nơi giao hàng chi tiết (nội bộ máy NV)',
          'Thông tin nội bộ (máy NV)',
        ]
      : baseHeaders;

    const dateTag = new Date().toISOString().slice(0, 10);
    const filePrefix = exportIncludeLocalNotes
      ? 'AIN-thong-ke-noi-bo'
      : 'AIN-thong-ke-an-danh';

    if (format === 'csv') {
      const lines = [headers.map(escapeCsvCell).join(',')];
      rowsToExport.forEach((s, idx) => {
        const local = localDeliveryMap[s.saleCode] || { localDeliveryAddress: '', localStaffInfo: '' };
        const baseCols: Array<string | number> = [
          idx + 1,
          s.saleCode,
          new Date(s.confirmedAt).toLocaleString('vi-VN'),
          s.productSummary,
          s.totalQuantity,
          s.totalAmount,
          s.province,
          s.deliveryMethod,
          maskPiiForExport(s.deliveryArea),
        ];
        const rowCols = exportIncludeLocalNotes
          ? [
              ...baseCols,
              maskPiiForExport(local.localDeliveryAddress),
              maskPiiForExport(local.localStaffInfo),
            ]
          : baseCols;
        lines.push(rowCols.map(escapeCsvCell).join(','));
      });
      const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${filePrefix}-${dateTag}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      onToast(
        exportIncludeLocalNotes
          ? `Đã xuất ${rowsToExport.length} dòng bản nội bộ (đã tự che SĐT/Email/CCCD) ra CSV!`
          : `Đã xuất ${rowsToExport.length} đơn 100% ẩn danh ra CSV!`,
      );
      return;
    }

    const totalAmt = rowsToExport.reduce((sum, s) => sum + s.totalAmount, 0);
    const totalQty = rowsToExport.reduce((sum, s) => sum + s.totalQuantity, 0);
    const bodyRows = rowsToExport
      .map((s, idx) => {
        const local = localDeliveryMap[s.saleCode] || { localDeliveryAddress: '', localStaffInfo: '' };
        const extraCells = exportIncludeLocalNotes
          ? `<td>${escapeHtmlCell(maskPiiForExport(local.localDeliveryAddress))}</td><td>${escapeHtmlCell(maskPiiForExport(local.localStaffInfo))}</td>`
          : '';
        return `<tr>
          <td>${idx + 1}</td>
          <td>${escapeHtmlCell(s.saleCode)}</td>
          <td>${escapeHtmlCell(new Date(s.confirmedAt).toLocaleString('vi-VN'))}</td>
          <td>${escapeHtmlCell(s.productSummary)}</td>
          <td>${s.totalQuantity}</td>
          <td>${s.totalAmount}</td>
          <td>${escapeHtmlCell(s.province)}</td>
          <td>${escapeHtmlCell(s.deliveryMethod)}</td>
          <td>${escapeHtmlCell(maskPiiForExport(s.deliveryArea))}</td>
          ${extraCells}
        </tr>`;
      })
      .join('');

    const totalCols = exportIncludeLocalNotes ? 11 : 9;
    const summaryTailCols = exportIncludeLocalNotes ? 5 : 3;
    const bannerSubtitle = exportIncludeLocalNotes
      ? 'BẢN NỘI BỘ CHỦ SHOP — TỰ BẢO MẬT, KHÔNG CHIA SẺ RA NGOÀI (ĐÃ TỰ CHE SĐT/EMAIL/CCCD)'
      : '100% ẨN DANH — KHÔNG CHỨA DỮ LIỆU CÁ NHÂN (ZERO-PII)';

    const html = `<!doctype html>
<html><head><meta charset="utf-8" /></head><body>
<table border="1" cellspacing="0" cellpadding="6">
  <thead>
    <tr><th colspan="${totalCols}" style="background:#8f1526;color:#ffffff;font-size:14px;">THỐNG KÊ ĐƠN ĐÃ XÁC NHẬN MUA HÀNG — ${escapeHtmlCell(shop.name)} (${escapeHtmlCell(shop.handle || `@${instagramHandle}`)}) · ${bannerSubtitle}</th></tr>
    <tr style="background:#fff2f4;font-weight:bold;">${headers.map((h) => `<th>${escapeHtmlCell(h)}</th>`).join('')}</tr>
  </thead>
  <tbody>
    ${bodyRows}
    <tr style="background:#f9f5f6;font-weight:bold;">
      <td colspan="4">TỔNG CỘNG (${rowsToExport.length} đơn đã mua)</td>
      <td>${totalQty}</td>
      <td>${totalAmt}</td>
      <td colspan="${summaryTailCols}">Xuất ngày ${escapeHtmlCell(new Date().toLocaleString('vi-VN'))}</td>
    </tr>
  </tbody>
</table>
</body></html>`;

    const blob = new Blob([`\uFEFF${html}`], { type: 'application/vnd.ms-excel;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${filePrefix}-${dateTag}.xls`;
    a.click();
    URL.revokeObjectURL(url);
    onToast(
      exportIncludeLocalNotes
        ? `Đã xuất ${rowsToExport.length} dòng bản nội bộ (đã tự che SĐT/Email/CCCD) ra Excel (.xls)!`
        : `Đã xuất ${rowsToExport.length} đơn 100% ẩn danh ra Excel (.xls)!`,
    );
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

  async function handleStartChatFromAlert(al: EphemeralAlertItem) {
    if (!al.roomId) return;
    if (!al.isRead) {
      handleMarkAlertRead(al.id);
    }
    setTab('chat');
    await loadLiveChats(true);
    await handleSelectChatRoom(al.roomId);
  }

  async function handleSelectChatRoom(roomId: string) {
    setSelectedRoomId(roomId);
    try {
      const res = await fetch(`/api/admin/live-chat/rooms/${encodeURIComponent(roomId)}/read`, {
        method: 'POST',
      }).then((r) => r.json());
      if (res?.ok && Array.isArray(res.rooms)) {
        setChatRooms(res.rooms);
        setLiveChatUnread(Number(res.totalUnreadForAdmin || 0));
        await loadAlerts();
      }
    } catch {
      // ignore
    }
  }

  async function handleSendChatReply(presetText?: string) {
    const clean = (presetText ?? chatReplyInput).trim();
    if (!clean || !selectedRoomId || sendingChatReply) return;
    setSendingChatReply(true);
    setError('');
    try {
      const resp = await fetch(`/api/admin/live-chat/rooms/${encodeURIComponent(selectedRoomId)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Không gửi được trả lời.');
      }
      if (!presetText) setChatReplyInput('');
      await Promise.all([loadLiveChats(true), loadAlerts()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không gửi được trả lời.');
    } finally {
      setSendingChatReply(false);
    }
  }

  async function handleDeleteChatRoom(roomId: string) {
    try {
      const res = await fetch(`/api/admin/live-chat/rooms/${encodeURIComponent(roomId)}`, {
        method: 'DELETE',
      }).then((r) => r.json());
      if (res?.ok) {
        const list: LiveChatRoom[] = Array.isArray(res.rooms) ? res.rooms : [];
        setChatRooms(list);
        setLiveChatUnread(Number(res.totalUnreadForAdmin || 0));
        setSelectedRoomId(list[0]?.roomId || '');
        await loadAlerts();
      }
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
        ? 'Mua trực tiếp tại store Hàn kèm ảnh bill gốc\nHỗ trợ đóng gói quà & viết thiệp theo yêu cầu'
        : '',
    );
    setFormTagsText('');
    setFormStockStatus('pick');
    setFormStockQty('');
    setFormIsRealPhoto(0);
    setFormVariantsText('');
    setFormShelfLife('');
    setFormDimensions('');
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
    const minP = p.priceMin || p.price;
    const maxP = p.priceMax || p.price;
    setFormPriceMin(String(minP));
    setFormPriceMax(maxP && maxP !== minP ? String(maxP) : '');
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
    setFormStockStatus(p.stockStatus || 'pick');
    setFormStockQty(p.stockQty != null ? String(p.stockQty) : '');
    setFormIsRealPhoto(typeof p.isRealPhoto === 'number' ? p.isRealPhoto : 0);
    setFormVariantsText(
      Array.isArray(p.variants) && p.variants.length > 0
        ? p.variants
            .map((v) => {
              if (v.size && v.price && v.price > 0) return `${v.label} | ${v.size} | ${v.price}`;
              if (v.size) return `${v.label} | ${v.size}`;
              if (v.price && v.price > 0) return `${v.label} | ${v.price}`;
              return v.label;
            })
            .join('\n')
        : '',
    );
    setFormShelfLife(p.shelfLife || '');
    setFormDimensions(p.dimensions || '');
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
      let totalOrig = 0;
      let totalComp = 0;
      for (const file of files.slice(0, 8)) {
        const opt = await compressImageToOptimizedWebpDataUrl(file, {
          maxDim: 1100,
          maxBytes: 220_000,
          fillBg: '#ffffff',
        });
        totalOrig += opt.originalBytes;
        totalComp += opt.compressedBytes;
        const resp = await fetch('/api/admin/upload-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl: opt.dataUrl }),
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
      const pct = totalOrig > 0 ? Math.max(0, Math.round((1 - totalComp / totalOrig) * 100)) : 0;
      onToast(
        `Đã tối ưu WebP (${formatBytesCompact(totalOrig)} → ${formatBytesCompact(totalComp)}, giảm ${pct}%) và tải ${uploadedUrls.length} ảnh lên Turso Cloud!`,
      );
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

  function parseVariantsInput(text: string): ProductVariant[] {
    return text
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, 20)
      .map((line, idx) => {
        const parts = line.split('|').map((p) => p.trim());
        const label = (parts[0] || '').slice(0, 60);
        let size = '';
        let parsedPrice = 0;

        if (parts.length >= 3) {
          size = (parts[1] || '').slice(0, 40);
          parsedPrice = parts[2] ? Math.round(Number(parts[2].replace(/[^\d]/g, ''))) : 0;
        } else if (parts.length === 2) {
          const second = parts[1] || '';
          const looksPurePrice = /^[\d.,\sđ₫]+$/i.test(second);
          if (looksPurePrice) {
            parsedPrice = Math.round(Number(second.replace(/[^\d]/g, '')));
          } else {
            size = second.slice(0, 40);
          }
        }

        return {
          id: `var-${idx + 1}`,
          label,
          ...(size ? { size } : {}),
          ...(parsedPrice > 0 ? { price: parsedPrice } : {}),
        };
      })
      .filter((v) => v.label.length > 0);
  }

  async function handleAiAutofillProduct() {
    if (!formName.trim()) {
      setError('Nhập tên sản phẩm trước để AI gợi ý mô tả & từ khóa nha.');
      return;
    }
    setAutofillingProd(true);
    setError('');
    try {
      const resp = await fetch('/api/admin/ai/autofill-product', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: formName.trim(),
          category: formCategory,
          stores: formStores,
          unit: formUnit.trim() || 'món',
          priceMin: Number(formPriceMin || 0),
        }),
      });
      const data = await resp.json();
      const d = data?.draft || data;
      if (!resp.ok || !data?.ok || (!d?.shortDesc && !d?.description)) {
        throw new Error(data?.error || 'AI chưa tạo được mô tả mẫu.');
      }
      if (d.shortDesc) setFormShortDesc(d.shortDesc);
      if (d.description) setFormDescription(d.description);
      if (Array.isArray(d.details) && d.details.length > 0) setFormDetailsText(d.details.join('\n'));
      if (Array.isArray(d.tags) && d.tags.length > 0) setFormTagsText(d.tags.join(', '));
      if (!formUnit && d.unit) setFormUnit(d.unit);
      if (!formBadge && d.badge) setFormBadge(d.badge);
      onToast('AI đã viết xong mô tả & từ khóa chuẩn Hàn!');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi AI gợi ý sản phẩm.');
    } finally {
      setAutofillingProd(false);
    }
  }

  async function handleFetchLiveKrwRate() {
    setFetchingRate(true);
    setError('');
    try {
      const resp = await fetch('/api/admin/krw-rate/live');
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Không lấy được tỷ giá KRW trực tuyến.');
      }
      const margin = Number(krwMarginInput || 0);
      const suggested = Number((Number(data.marketRate) + margin).toFixed(2));
      setKrwRateInput(String(suggested));
      onToast(`Tỷ giá thị trường 1 KRW ≈ ${data.marketRate}đ · cộng biên độ ${margin}đ -> ${suggested}đ`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không lấy được tỷ giá KRW.');
    } finally {
      setFetchingRate(false);
    }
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
        priceMax: formPriceMax.trim() === '' ? '' : Number(formPriceMax),
        unit: formUnit.trim() || 'món',
        badge: formBadge.trim(),
        image: finalImages[0],
        images: finalImages,
        stores: formStores,
        stockStatus: formStockStatus,
        stockQty: formStockQty.trim() === '' ? null : Math.max(0, Math.round(Number(formStockQty))),
        isRealPhoto: formIsRealPhoto,
        variants: parseVariantsInput(formVariantsText),
        shelfLife: formShelfLife.trim(),
        dimensions: formDimensions.trim(),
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

  async function handleQuickStockUpdate(
    p: Product,
    payload: { stockStatus?: ProductStockStatus; stockQty?: number | null; delta?: number },
  ) {
    setUpdatingStockId(p.id);
    setError('');
    try {
      const resp = await fetch(`/api/products/${encodeURIComponent(p.id)}/stock`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok || !data.product) {
        throw new Error(data.error || 'Không cập nhật được tồn kho.');
      }
      const updated: Product = data.product;
      setAdminProducts((prev) =>
        (prev.length > 0 ? prev : products).map((item) => (item.id === updated.id ? updated : item)),
      );
      setStockDrafts((prev) => {
        const next = { ...prev };
        delete next[updated.id];
        return next;
      });
      onCatalogRefresh();
      const stockMeta = getProductStockDisplay(updated);
      onToast(`Đã cập nhật kho "${updated.name}": ${stockMeta.shortLabel}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi cập nhật tồn kho.');
    } finally {
      setUpdatingStockId(null);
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
      const opt = await compressImageToOptimizedWebpDataUrl(file, {
        maxDim: 640,
        maxBytes: 150_000,
        fillBg: '#ffffff',
      });
      const resp = await fetch('/api/admin/upload-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl: opt.dataUrl }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok || !data.url) {
        throw new Error(data.error || 'Không tải được ảnh lên.');
      }
      const savingsMsg = `${formatBytesCompact(opt.originalBytes)} → ${formatBytesCompact(opt.compressedBytes)}, giảm ${opt.savedPercent}%`;
      if (kind === 'logo') {
        setLogoImage(data.url);
        onToast(`Đã tối ưu WebP ảnh Logo (${savingsMsg}) — bấm "Lưu cài đặt shop" để áp dụng!`);
      } else {
        setAvatarImage(data.url);
        onToast(`Đã tối ưu WebP ảnh AVT (${savingsMsg}) — bấm "Lưu cài đặt shop" để áp dụng!`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lỗi tải ảnh thương hiệu.');
    } finally {
      if (kind === 'logo') setUploadingLogo(false);
      else setUploadingAvatar(false);
      e.target.value = '';
    }
  }

  async function handleSelectHeroFile(file: File | null | undefined) {
    if (!file) return;
    setHeroError('');
    setHeroNotice('');
    try {
      const detectedMime = await validateImageMagicBytesClient(file);
      const blobUrl = URL.createObjectURL(file);
      setHeroDraftPreviewUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return blobUrl;
      });
      setHeroDraftMime(detectedMime);
      setHeroFocusX(50);
      setHeroFocusY(50);
      setHeroCropZoom(1);
      setHeroApplyCrop(true);
      setHeroNotice(
        `Đã chọn "${file.name}" (${Math.round(file.size / 1024)} KB) — căn vị trí / cắt ảnh rồi bấm "Lưu thay đổi".`,
      );
    } catch (err) {
      setHeroError(err instanceof Error ? err.message : 'Tệp ảnh không hợp lệ.');
    }
  }

  function handleHeroFocusStageClick(e: React.MouseEvent<HTMLDivElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const x = Math.max(0, Math.min(100, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
    const y = Math.max(0, Math.min(100, Math.round(((e.clientY - rect.top) / rect.height) * 100)));
    setHeroFocusX(x);
    setHeroFocusY(y);
    setHeroImagePosition(`${x}% ${y}%`);
  }

  function handleCancelHeroDraft() {
    const savedPos = parseObjectPosition(shop.heroImagePosition || DEFAULT_HERO_POSITION);
    setHeroDraftPreviewUrl((prev) => {
      if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
      return null;
    });
    setHeroImage(shop.heroImage || DEFAULT_HERO_IMAGE);
    setHeroImagePosition(shop.heroImagePosition || DEFAULT_HERO_POSITION);
    setHeroFocusX(savedPos.x);
    setHeroFocusY(savedPos.y);
    setHeroCropZoom(1);
    setHeroApplyCrop(false);
    setHeroError('');
    setHeroNotice('Đã hủy thay đổi chưa lưu và giữ nguyên ảnh giới thiệu hiện tại.');
  }

  async function handleSaveHeroSection() {
    setHeroUploading(true);
    setHeroError('');
    setHeroNotice('');
    try {
      let nextHeroUrl = heroImage || DEFAULT_HERO_IMAGE;
      let nextPosition = `${heroFocusX}% ${heroFocusY}%`;
      const sourceForCrop = heroDraftPreviewUrl || (heroApplyCrop && heroCropZoom > 1 ? heroImage : '');

      if (sourceForCrop) {
        const encodedDataUrl = await renderCroppedHeroDataUrl(
          sourceForCrop,
          heroFocusX,
          heroFocusY,
          heroCropZoom,
          heroDraftMime,
        );
        const upResp = await fetch('/api/admin/upload-image', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ dataUrl: encodedDataUrl }),
        });
        const upData = await upResp.json();
        if (!upResp.ok || !upData.ok || !upData.url) {
          throw new Error(upData.error || 'Không tải ảnh giới thiệu lên được.');
        }
        nextHeroUrl = String(upData.url);
        nextPosition = '50% 50%';
      }

      const saveResp = await fetch('/api/shop/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          heroImage: nextHeroUrl,
          heroImagePosition: nextPosition,
        }),
      });
      const saveData = await saveResp.json();
      if (!saveResp.ok || !saveData.ok) {
        throw new Error(saveData.error || 'Không lưu được ảnh giới thiệu cửa hàng.');
      }

      setHeroDraftPreviewUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return null;
      });
      setHeroImage(saveData.shop.heroImage || nextHeroUrl);
      const finalPos = parseObjectPosition(saveData.shop.heroImagePosition || nextPosition);
      setHeroFocusX(finalPos.x);
      setHeroFocusY(finalPos.y);
      setHeroImagePosition(saveData.shop.heroImagePosition || nextPosition);
      setHeroCropZoom(1);
      setHeroApplyCrop(false);
      onSaved(saveData.shop);
      setHeroNotice('Đã lưu ảnh giới thiệu cửa hàng bền vững trên cơ sở dữ liệu!');
      onToast('Đã cập nhật hình ảnh giới thiệu cửa hàng!');
    } catch (err) {
      setHeroError(err instanceof Error ? err.message : 'Có lỗi khi lưu ảnh giới thiệu.');
    } finally {
      setHeroUploading(false);
    }
  }

  async function handleResetDefaultHero() {
    setHeroUploading(true);
    setHeroError('');
    setHeroNotice('');
    try {
      const saveResp = await fetch('/api/shop/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          heroImage: DEFAULT_HERO_IMAGE,
          heroImagePosition: DEFAULT_HERO_POSITION,
        }),
      });
      const saveData = await saveResp.json();
      if (!saveResp.ok || !saveData.ok) {
        throw new Error(saveData.error || 'Không khôi phục được ảnh mặc định.');
      }
      setHeroDraftPreviewUrl((prev) => {
        if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
        return null;
      });
      setHeroImage(DEFAULT_HERO_IMAGE);
      setHeroImagePosition(DEFAULT_HERO_POSITION);
      setHeroFocusX(50);
      setHeroFocusY(50);
      setHeroCropZoom(1);
      setHeroApplyCrop(false);
      onSaved(saveData.shop);
      setHeroNotice('Đã khôi phục về ảnh giới thiệu mặc định ban đầu.');
      onToast('Đã khôi phục ảnh giới thiệu mặc định!');
    } catch (err) {
      setHeroError(err instanceof Error ? err.message : 'Lỗi khi khôi phục ảnh mặc định.');
    } finally {
      setHeroUploading(false);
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
          heroImage,
          heroImagePosition: `${heroFocusX}% ${heroFocusY}%`,
          hours,
          location,
          contactNote,
          greeting,
          externalOrderUrl,
          krwRate: Number(krwRateInput || 19.5),
          krwMargin: Number(krwMarginInput || 0),
          pickFeePercent: Number(pickFeePercentInput || 10),
          pickFixedFee: Number(pickFixedFeeInput || 25000),
          vacationEnabled,
          vacationMessage: vacationMessage.trim(),
          promoBannerEnabled,
          promoBannerText,
          cutoffEnabled,
          cutoffWeekday,
          cutoffHour,
          cutoffLabel,
          perkEnabled,
          perkThreshold: Number(perkThresholdInput || 500000),
          perkLabel: perkLabelInput.trim(),
          quickReplies: quickRepliesText
            .split('\n')
            .map((x) => x.trim())
            .filter(Boolean),
          emailAlertsEnabled,
          notifyEmail,
          smtpUser,
          ...(smtpPassInput.trim() ? { smtpPass: smtpPassInput.trim() } : {}),
          ...(resendApiKeyInput.trim() ? { resendApiKey: resendApiKeyInput.trim() } : {}),
          ...(brevoApiKeyInput.trim() ? { brevoApiKey: brevoApiKeyInput.trim() } : {}),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Không lưu được cài đặt.');
      }
      if (data.secrets) applyAdminSecrets(data.secrets);
      onSaved(data.shop);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi khi lưu.');
    } finally {
      setSaving(false);
    }
  }

  async function handleClearEmailCredential(field: 'clearSmtpPass' | 'clearResendApiKey' | 'clearBrevoApiKey') {
    setError('');
    try {
      const resp = await fetch('/api/shop/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: true }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || 'Không xóa được khóa.');
      applyAdminSecrets(data.secrets);
      onToast('Đã gỡ khóa gửi email đã lưu.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không xóa được khóa.');
    }
  }

  async function handleTestEmail() {
    setTestingEmail(true);
    setEmailTestFeedback(null);
    try {
      const resp = await fetch('/api/admin/email/test', { method: 'POST' });
      const data = await resp.json();
      if (resp.ok && data.ok) {
        const msg = `Đã gửi mail thử thành công tới ${data.to} qua ${data.channel} (${data.latencyMs}ms)!`;
        setEmailTestFeedback({ ok: true, msg });
        onToast(msg);
      } else {
        setEmailTestFeedback({ ok: false, msg: data.error || 'Chưa gửi được mail thử.' });
      }
    } catch {
      setEmailTestFeedback({ ok: false, msg: 'Lỗi kết nối máy chủ khi gửi mail thử.' });
    } finally {
      setTestingEmail(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwdError('');
    setPwdSuccess('');
    setError('');

    if (!curPassword.trim()) {
      const msg = 'Vui lòng nhập mật khẩu hiện tại.';
      setPwdError(msg);
      onToast(msg);
      return;
    }

    const nextUser = newUsernameInput.trim();
    const nextPass = newPassword.trim();
    const confirmTrimmed = confirmPassword.trim();
    const currentUserLower = String(adminUser?.username || '').toLowerCase();
    const isSameUser = !nextUser || nextUser.toLowerCase() === currentUserLower;

    if (!nextPass && isSameUser) {
      const msg = 'Vui lòng nhập Mật khẩu mới (hoặc Tên đăng nhập mới khác hiện tại).';
      setPwdError(msg);
      onToast(msg);
      return;
    }
    if ((nextPass || confirmTrimmed) && nextPass !== confirmTrimmed) {
      const msg = 'Mật khẩu mới nhập lại chưa khớp. Hãy bấm biểu tượng con mắt để kiểm tra lại nhé.';
      setPwdError(msg);
      onToast(msg);
      return;
    }
    if (nextPass && nextPass.length < 6) {
      const msg = 'Mật khẩu mới cần tối thiểu 6 ký tự.';
      setPwdError(msg);
      onToast(msg);
      return;
    }
    if (nextPass && nextPass === curPassword.trim()) {
      const msg = 'Mật khẩu mới không được trùng với mật khẩu cũ. Vui lòng chọn mật khẩu khác.';
      setPwdError(msg);
      onToast(msg);
      return;
    }

    setChangingPwd(true);
    try {
      const resp = await fetch('/api/admin/change-password', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: curPassword,
          newUsername: nextUser,
          newPassword: nextPass,
        }),
      });
      const rawText = await resp.text();
      let data: {
        ok?: boolean;
        username?: string;
        passwordChanged?: boolean;
        usernameChanged?: boolean;
        error?: string;
      } = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        throw new Error('Máy chủ phản hồi không hợp lệ, vui lòng thử lại sau giây lát.');
      }

      if (resp.status === 401) {
        const msg = 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.';
        setPwdError(msg);
        setError(msg);
        setAdminUser(null);
        onAdminAuthChange?.(false);
        onToast(msg);
        return;
      }
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Không cập nhật được tài khoản.');
      }

      const finalUsername = data.username || adminUser?.username || '';
      if (data.username && adminUser) {
        setAdminUser({ ...adminUser, username: data.username });
      }
      if (data.usernameChanged && data.username) {
        setLoginUsername(data.username);
      }
      setCurPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setNewUsernameInput('');
      setShowCurPwd(false);
      setShowNewPwd(false);
      setShowConfirmPwd(false);

      const msg = data.passwordChanged
        ? data.usernameChanged
          ? `Đã đổi tài khoản sang @${finalUsername} và cập nhật mật khẩu thành công! Các phiên cũ trên thiết bị khác đã được đăng xuất.`
          : `Đã đổi mật khẩu Admin (@${finalUsername}) thành công! Các phiên đăng nhập cũ trên thiết bị khác đã được đăng xuất.`
        : `Đã đổi tên đăng nhập Admin sang @${finalUsername} thành công!`;
      if (data.passwordChanged) setDeferredResetReminder(false);
      setPwdSuccess(msg);
      onToast(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Lỗi cập nhật tài khoản.';
      setPwdError(msg);
      onToast(msg);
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
            <div className="admin-owner-only-badge">
              <Lock size={12} />
              <span>Chỉ dành cho Chủ shop / CTV</span>
            </div>
            <h3
              id="owner-settings-title"
              style={{ margin: '0 0 6px', fontFamily: 'var(--font-display)', fontSize: '22px' }}
            >
              {recoveryStep === 'off'
                ? `Đăng nhập Quản trị ${shop.name}`
                : `Khôi phục mật khẩu ${shop.name}`}
            </h3>
            <p style={{ margin: '0 0 16px', fontSize: '13.5px', color: 'var(--ink-muted)', lineHeight: 1.5 }}>
              {recoveryStep === 'off'
                ? `Nếu bạn là khách hàng, hãy quay lại trang chính để xem đồ & đặt qua IG @${instagramHandle || 'ain2026_'}. Mục này chỉ dành cho Chủ shop quản lý kho & cài đặt.`
                : 'Hệ thống sẽ gửi mã OTP 6 số về Gmail Chủ shop đã cấu hình trong phần Cài đặt.'}
            </p>

            {recoveryStep === 'off' ? (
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
                  <div className="admin-pwd-input-wrap">
                    <input
                      type={showLoginPwd ? 'text' : 'password'}
                      className="chat-input"
                      placeholder="Nhập mật khẩu quản trị"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      autoComplete="current-password"
                      required
                    />
                    <button
                      type="button"
                      className="admin-pwd-eye-btn"
                      onClick={() => setShowLoginPwd((v) => !v)}
                      aria-label={showLoginPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      title={showLoginPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    >
                      {showLoginPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </label>

                {error && (
                  <div className="admin-pwd-feedback is-error" role="alert" style={{ textAlign: 'left' }}>
                    {error}
                  </div>
                )}

                <button type="submit" className="btn-primary" disabled={loggingIn}>
                  <Lock size={15} />
                  <span>{loggingIn ? 'Đang xác thực...' : 'Đăng nhập vào trang Quản trị'}</span>
                </button>

                <button
                  type="button"
                  className="admin-forgot-link"
                  onClick={() => {
                    setError('');
                    resetRecoveryFlow('request');
                  }}
                >
                  <Mail size={14} />
                  <span>Quên mật khẩu? Khôi phục bằng mã Gmail</span>
                </button>

                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ justifyContent: 'center', fontSize: '12.5px', marginTop: '2px' }}
                  onClick={onClose}
                >
                  <span>← Tôi là khách hàng, quay lại mua sắm</span>
                </button>
              </form>
            ) : (
              <div className="admin-login-form" style={{ textAlign: 'left' }}>
                <div className="admin-recovery-steps" aria-label="Tiến trình khôi phục mật khẩu">
                  <span className={`admin-recovery-step-pill ${recoveryStep === 'request' ? 'is-active' : 'is-done'}`}>
                    1. Gửi mã
                  </span>
                  <span className={`admin-recovery-step-pill ${recoveryStep === 'verify' ? 'is-active' : recoveryStep === 'complete' ? 'is-done' : ''}`}>
                    2. Nhập OTP
                  </span>
                  <span className={`admin-recovery-step-pill ${recoveryStep === 'complete' ? 'is-active' : ''}`}>
                    3. Đặt lại
                  </span>
                </div>

                {recoveryStep === 'request' && (
                  <form onSubmit={handleRequestRecoveryOtp} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <label className="quick-field" style={{ textAlign: 'left' }}>
                      <span>Tên đăng nhập Chủ shop (để trống nếu không nhớ)</span>
                      <input
                        type="text"
                        className="chat-input"
                        placeholder="Ví dụ: admin"
                        autoComplete="off"
                        value={recoveryUsername}
                        onChange={(e) => {
                          setRecoveryUsername(e.target.value);
                          if (recoveryError) setRecoveryError('');
                        }}
                      />
                    </label>
                    <p style={{ margin: 0, fontSize: '12px', color: 'var(--ink-muted)', lineHeight: 1.45 }}>
                      Vì lý do bảo mật, mã OTP chỉ gửi về đúng Gmail Chủ shop đã cấu hình sẵn (chỉ hỗ trợ tài khoản Chủ shop / Owner).
                    </p>
                    {recoveryError && (
                      <div className="admin-pwd-feedback is-error" role="alert">{recoveryError}</div>
                    )}
                    <button type="submit" className="btn-primary" disabled={recoveryLoading || recoveryCooldown > 0}>
                      <Mail size={15} />
                      <span>
                        {recoveryLoading
                          ? 'Đang gửi mã về Gmail...'
                          : recoveryCooldown > 0
                            ? `Gửi lại sau ${recoveryCooldown}s`
                            : 'Gửi mã OTP 6 số về Gmail'}
                      </span>
                    </button>
                  </form>
                )}

                {recoveryStep === 'verify' && (
                  <form onSubmit={handleVerifyRecoveryOtp} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    {recoveryInfo && (
                      <div className="admin-pwd-feedback is-ok" role="status">{recoveryInfo}</div>
                    )}
                    <label className="quick-field" style={{ textAlign: 'left' }}>
                      <span>Nhập mã OTP 6 số đã gửi tới <strong>{recoveryMaskedEmail}</strong></span>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        className="chat-input admin-otp-input"
                        placeholder="• • • • • •"
                        autoComplete="one-time-code"
                        value={recoveryOtp}
                        onChange={(e) => {
                          setRecoveryOtp(e.target.value.replace(/\D/g, '').slice(0, 6));
                          if (recoveryError) setRecoveryError('');
                        }}
                        required
                      />
                    </label>
                    {recoveryError && (
                      <div className="admin-pwd-feedback is-error" role="alert">{recoveryError}</div>
                    )}
                    <button type="submit" className="btn-primary" disabled={recoveryLoading || recoveryOtp.length < 6}>
                      <ShieldCheck size={15} />
                      <span>{recoveryLoading ? 'Đang kiểm tra mã...' : 'Xác minh mã OTP'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn-pick-card"
                      style={{ justifyContent: 'center', fontSize: '12.5px' }}
                      disabled={recoveryLoading || recoveryCooldown > 0}
                      onClick={() => void handleRequestRecoveryOtp()}
                    >
                      <RefreshCw size={13} />
                      <span>
                        {recoveryCooldown > 0 ? `Gửi lại mã sau ${recoveryCooldown}s` : 'Gửi lại mã OTP mới'}
                      </span>
                    </button>
                  </form>
                )}

                {recoveryStep === 'complete' && (
                  <form onSubmit={(e) => void handleCompleteRecovery('reset_password', e)} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }} autoComplete="off">
                    {recoveryInfo && (
                      <div className="admin-pwd-feedback is-ok" role="status">{recoveryInfo}</div>
                    )}
                    <label className="quick-field" style={{ textAlign: 'left' }}>
                      <span>Mật khẩu mới cho @{recoveryUsername || 'admin'} (tối thiểu 6 ký tự)</span>
                      <div className="admin-pwd-input-wrap">
                        <input
                          type={showRecNewPwd ? 'text' : 'password'}
                          name="ain_recovery_new_password"
                          className="chat-input"
                          placeholder="Nhập mật khẩu mới (khác mật khẩu cũ)"
                          autoComplete="new-password"
                          value={recoveryNewPwd}
                          onChange={(e) => {
                            setRecoveryNewPwd(e.target.value);
                            if (recoveryError) setRecoveryError('');
                          }}
                        />
                        <button
                          type="button"
                          className="admin-pwd-eye-btn"
                          onClick={() => setShowRecNewPwd((v) => !v)}
                          aria-label={showRecNewPwd ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                        >
                          {showRecNewPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </label>
                    <label className="quick-field" style={{ textAlign: 'left' }}>
                      <span>Nhập lại mật khẩu mới</span>
                      <div className="admin-pwd-input-wrap">
                        <input
                          type={showRecConfirmPwd ? 'text' : 'password'}
                          name="ain_recovery_confirm_password"
                          className="chat-input"
                          placeholder="Nhập lại cho khớp"
                          autoComplete="new-password"
                          value={recoveryConfirmPwd}
                          onChange={(e) => {
                            setRecoveryConfirmPwd(e.target.value);
                            if (recoveryError) setRecoveryError('');
                          }}
                        />
                        <button
                          type="button"
                          className="admin-pwd-eye-btn"
                          onClick={() => setShowRecConfirmPwd((v) => !v)}
                          aria-label={showRecConfirmPwd ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
                        >
                          {showRecConfirmPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </label>
                    {recoveryError && (
                      <div className="admin-pwd-feedback is-error" role="alert">{recoveryError}</div>
                    )}
                    <button type="submit" className="btn-primary" disabled={recoveryLoading}>
                      <KeyRound size={15} />
                      <span>{recoveryLoading ? 'Đang cập nhật...' : 'Cập nhật mật khẩu mới & Vào Admin'}</span>
                    </button>
                    <button
                      type="button"
                      className="btn-pick-card"
                      style={{ justifyContent: 'center', fontSize: '12.5px' }}
                      disabled={recoveryLoading}
                      onClick={() => void handleCompleteRecovery('login_defer')}
                    >
                      <span>Vào Admin ngay, đổi mật khẩu sau</span>
                    </button>
                  </form>
                )}

                <button
                  type="button"
                  className="admin-forgot-link"
                  onClick={() => resetRecoveryFlow('off')}
                >
                  <span>← Quay lại đăng nhập bằng mật khẩu</span>
                </button>
              </div>
            )}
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
                      <span>
                        {adminUser.displayName} (@{adminUser.username} · {adminUser.role === 'staff' ? 'CTV' : 'Chủ shop'})
                      </span>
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
                aria-selected={tab === 'chat'}
                className={`admin-tab-btn ${tab === 'chat' ? 'active' : ''}`}
                onClick={() => {
                  setTab('chat');
                  loadLiveChats(false);
                }}
              >
                <MessageCircle size={14} />
                <span>Chat khách{liveChatUnread > 0 ? ` (${liveChatUnread})` : ''}</span>
              </button>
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
                aria-selected={tab === 'combos'}
                className={`admin-tab-btn ${tab === 'combos' ? 'active' : ''}`}
                onClick={() => setTab('combos')}
              >
                <Gift size={14} />
                <span>Combo Quà ({combos.length})</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'story'}
                className={`admin-tab-btn ${tab === 'story' ? 'active' : ''}`}
                onClick={() => setTab('story')}
              >
                <Sparkles size={14} />
                <span>Tạo Story IG</span>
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
                title="Kho ảnh bill thật, Cập nhật hàng loạt, Sao lưu/Khôi phục JSON, Phân quyền CTV & Nhật ký"
              >
                <Activity size={14} />
                <span>Hệ thống &amp; Vận hành</span>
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
              <div style={{ color: 'var(--color-danger-ink)', fontSize: '13px', marginBottom: '10px', fontWeight: 500 }}>
                {error}
              </div>
            )}

            {tab === 'chat' && (
              <div className="admin-orders-pane">
                <div className="admin-orders-toolbar">
                  <div style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
                    <strong>Chat trực tiếp với khách trên web</strong> (RAM tạm thời · tự xoá sau 2 giờ) — Chưa đọc:{' '}
                    <strong style={{ color: 'var(--ain-burgundy)' }}>{liveChatUnread}</strong>
                  </div>
                  <button
                    type="button"
                    className="btn-pick-card"
                    style={{ padding: '6px 10px', fontSize: '12px' }}
                    onClick={() => loadLiveChats(false)}
                  >
                    <RefreshCw size={13} />
                    <span>{loadingChats ? 'Đang tải...' : 'Làm mới'}</span>
                  </button>
                </div>

                {chatRooms.length === 0 ? (
                  <div style={{ padding: '26px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '13.5px', border: '1px dashed var(--border-soft)', borderRadius: '14px' }}>
                    Chưa có phiên chat nào đang mở. Khi khách mở nút <strong>Chat Shop &amp; AI</strong> góc dưới bên phải để nhắn tin, tin nhắn sẽ hiện ngay ở đây (và báo về Email nếu chủ shop không mở web).
                  </div>
                ) : (
                  (() => {
                    const activeRoom = chatRooms.find((r) => r.roomId === selectedRoomId) || chatRooms[0];
                    return (
                      <div className="admin-chat-grid">
                        <div className="admin-chat-sidebar">
                          {chatRooms.map((r) => (
                            <div
                              key={r.roomId}
                              className={`admin-chat-room-btn ${activeRoom?.roomId === r.roomId ? 'active' : ''}`}
                              onClick={() => handleSelectChatRoom(r.roomId)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' || e.key === ' ') {
                                  e.preventDefault();
                                  handleSelectChatRoom(r.roomId);
                                }
                              }}
                            >
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                                <strong style={{ fontSize: '13px', color: 'var(--ain-burgundy)' }}>{r.label}</strong>
                                <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                  {r.unreadForAdmin > 0 && (
                                    <span className="nav-count-pill" style={{ position: 'static', transform: 'none' }}>
                                      {r.unreadForAdmin}
                                    </span>
                                  )}
                                  <button
                                    type="button"
                                    aria-label={`Đóng ${r.label}`}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      handleDeleteChatRoom(r.roomId);
                                    }}
                                    style={{ border: 'none', background: 'none', color: 'var(--ink-muted)', padding: '2px', cursor: 'pointer' }}
                                  >
                                    <X size={13} />
                                  </button>
                                </div>
                              </div>
                              <div className="admin-chat-preview">{r.lastMessageText}</div>
                            </div>
                          ))}
                        </div>

                        {activeRoom && (
                          <div className="admin-chat-thread">
                            <div className="admin-chat-thread-head">
                              <div>
                                <strong style={{ fontSize: '13.5px', color: 'var(--ain-burgundy)' }}>{activeRoom.label}</strong>
                                <span style={{ marginLeft: '8px', fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                                  Ẩn danh · Tự che SĐT/Email nếu khách lỡ nhập
                                </span>
                                {activeRoom.contextNote && (
                                  <div
                                    style={{
                                      marginTop: '6px',
                                      fontSize: '12px',
                                      color: 'var(--ink-body)',
                                      background: 'var(--bg-milk)',
                                      padding: '6px 9px',
                                      borderRadius: '8px',
                                      border: '1px solid var(--border-soft)',
                                    }}
                                  >
                                    {activeRoom.contextNote}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="admin-chat-messages">
                              {activeRoom.messages.length === 0 && (
                                <div
                                  style={{
                                    padding: '14px',
                                    textAlign: 'center',
                                    fontSize: '12.5px',
                                    color: 'var(--ink-muted)',
                                    background: 'var(--bg-milk)',
                                    borderRadius: '10px',
                                    border: '1px dashed var(--border-soft)',
                                  }}
                                >
                                  Khách vừa bấm quan tâm sản phẩm — shop có thể gõ tin hoặc bấm gợi ý bên dưới để <strong>nhắn trước cho khách</strong> ngay trên web!
                                </div>
                              )}
                              {activeRoom.messages.map((m) => (
                                <div key={m.id} className={`live-msg-row ${m.sender === 'seller' ? 'buyer' : 'seller'}`}>
                                  <div className={`live-msg-bubble ${m.sender === 'seller' ? 'buyer' : 'seller'}`}>
                                    <div className="live-msg-meta">
                                      {m.sender === 'seller' ? `Chủ shop (${shop.name})` : `${activeRoom.label} (Khách)`} ·{' '}
                                      {new Date(m.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                                    </div>
                                    <div>{m.text}</div>
                                  </div>
                                </div>
                              ))}
                            </div>

                            <div className="quick-chips" style={{ padding: '0 2px' }}>
                              {(shop.quickReplies && shop.quickReplies.length > 0
                                ? shop.quickReplies
                                : DEFAULT_OWNER_QUICK_REPLIES
                              ).map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  className="quick-chip-btn"
                                  disabled={sendingChatReply}
                                  onClick={() => handleSendChatReply(preset)}
                                >
                                  {preset.slice(0, 38)}...
                                </button>
                              ))}
                            </div>

                            <form
                              className="ai-chat-form"
                              style={{ padding: 0, borderTop: 'none' }}
                              onSubmit={(e) => {
                                e.preventDefault();
                                handleSendChatReply();
                              }}
                            >
                              <input
                                type="text"
                                className="chat-input"
                                placeholder={`Nhắn trả lời ${activeRoom.label} ngay...`}
                                value={chatReplyInput}
                                onChange={(e) => setChatReplyInput(e.target.value)}
                              />
                              <button
                                type="submit"
                                className="btn-primary"
                                style={{ padding: '9px 14px', borderRadius: '12px' }}
                                disabled={sendingChatReply || !chatReplyInput.trim()}
                              >
                                <Send size={14} />
                                <span>Gửi</span>
                              </button>
                            </form>
                          </div>
                        )}
                      </div>
                    );
                  })()
                )}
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
                        Khi khách bấm đặt/hỏi từ Giỏ hàng hoặc sản phẩm, web báo tín hiệu ngay trong RAM (tự xoá sau 60 phút, không lưu tên/SĐT khách), phát chuông Ting Ting &amp; cho phép shop bấm <strong>Nhắn cho khách trước</strong>.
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
                        style={{ padding: '6px 10px', fontSize: '12px', color: 'var(--color-danger-ink)' }}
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
                                background: al.source === 'test' ? 'var(--color-info-bg)' : 'var(--surface-tint-rose)',
                                color: al.source === 'test' ? 'var(--color-info-ink)' : 'var(--ain-burgundy)',
                              }}
                            >
                              {al.source === 'quick_order'
                                ? 'Đặt IG'
                                : al.source === 'cart_drawer'
                                  ? 'Giỏ hàng'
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
                          {al.roomId && (
                            <button
                              type="button"
                              className="btn-primary"
                              style={{ padding: '4px 10px', fontSize: '11.5px' }}
                              onClick={() => handleStartChatFromAlert(al)}
                            >
                              <MessageCircle size={12} />
                              <span>Nhắn cho khách trước</span>
                            </button>
                          )}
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
                      <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                        <input
                          type="text"
                          className="chat-input"
                          placeholder="Tên sản phẩm *"
                          value={formName}
                          onChange={(e) => setFormName(e.target.value)}
                          required
                        />
                        <button
                          type="button"
                          className="btn-pick-card"
                          style={{ padding: '7px 10px', fontSize: '11.5px', whiteSpace: 'nowrap' }}
                          onClick={handleAiAutofillProduct}
                          disabled={autofillingProd}
                          title="Dùng AI viết nhanh mô tả, điểm nổi bật & từ khóa"
                        >
                          <Sparkles size={13} />
                          <span>{autofillingProd ? 'Đang viết...' : 'AI Tự viết mô tả'}</span>
                        </button>
                      </div>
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
                        placeholder="Giá cố định hoặc thấp nhất (VND) *"
                        value={formPriceMin}
                        onChange={(e) => setFormPriceMin(e.target.value)}
                        required
                      />
                      <input
                        type="number"
                        className="chat-input"
                        placeholder="Giá cao nhất (bỏ trống nếu cố định)"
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
                      <select
                        className="chat-input"
                        value={formStockStatus}
                        onChange={(e) => {
                          const next = e.target.value as ProductStockStatus;
                          setFormStockStatus(next);
                          if (next === 'out_of_stock') setFormStockQty('0');
                          else if (formStockQty === '0') setFormStockQty('');
                        }}
                        title="Trạng thái hàng"
                      >
                        <option value="in_stock">Còn hàng (Có sẵn giao ngay)</option>
                        <option value="pick">Còn nhận Pick tại Hàn</option>
                        <option value="out_of_stock">Hết hàng</option>
                      </select>
                      <input
                        type="number"
                        min={0}
                        max={99999}
                        className="chat-input"
                        placeholder="Số lượng kho (trống = ∞, 0 = Hết)"
                        value={formStockQty}
                        onChange={(e) => {
                          const val = e.target.value;
                          setFormStockQty(val);
                          if (val !== '' && Number(val) === 0) {
                            setFormStockStatus('out_of_stock');
                          } else if (val !== '' && Number(val) > 0 && formStockStatus === 'out_of_stock') {
                            setFormStockStatus('in_stock');
                          }
                        }}
                        title="Số lượng tồn kho thực tế (để trống nếu không giới hạn số lượng)"
                      />
                      <select
                        className="chat-input"
                        value={String(formIsRealPhoto)}
                        onChange={(e) => setFormIsRealPhoto(Number(e.target.value))}
                        title="Nhãn hiển thị trên góc ảnh"
                      >
                        <option value="0">Nhãn góc ảnh: Ảnh mang tính minh họa</option>
                        <option value="1">Nhãn góc ảnh: Ảnh thật shop chụp / có bill</option>
                        <option value="-1">Ẩn nhãn trên góc ảnh</option>
                      </select>
                    </div>

                    {Number(formPriceMin) > 0 && (
                      <div style={{ fontSize: '12px', color: 'var(--color-success-ink)', fontWeight: 600 }}>
                        Hiển thị trên web:{' '}
                        {formatPriceRangeOrFixed(
                          Number(formPriceMin),
                          Number(formPriceMin),
                          formPriceMax.trim() === '' ? Number(formPriceMin) : Number(formPriceMax),
                        )}{' '}
                        / {formUnit.trim() || 'món'} ·{' '}
                        {getPriceNoteLabel(
                          Number(formPriceMin),
                          Number(formPriceMin),
                          formPriceMax.trim() === '' ? Number(formPriceMin) : Number(formPriceMax),
                        )}
                      </div>
                    )}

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
                    <div className="admin-form-grid">
                      <input
                        type="text"
                        className="chat-input"
                        placeholder="Hạn sử dụng (tuỳ chọn, vd: 240 ngày, 12 tháng từ NSX)"
                        value={formShelfLife}
                        onChange={(e) => setFormShelfLife(e.target.value)}
                      />
                      <input
                        type="text"
                        className="chat-input"
                        placeholder="Size / Kích thước chung (tuỳ chọn, vd: 100g, 50ml, 20x15cm, Freesize)"
                        value={formDimensions}
                        onChange={(e) => setFormDimensions(e.target.value)}
                      />
                    </div>
                    <textarea
                      className="studio-textarea"
                      style={{ minHeight: '62px' }}
                      placeholder="Phân loại / Size (mỗi dòng 1 loại):&#10;• Chỉ màu/vị: #06 Figfig&#10;• Có size & giá riêng theo size: Dùng thử | 100g | 115000"
                      value={formVariantsText}
                      onChange={(e) => setFormVariantsText(e.target.value)}
                    />
                    <div style={{ fontSize: '11.5px', color: 'var(--ink-soft)', marginTop: '-4px' }}>
                      Mẹo: chỉ những dòng có ghi size (cột 2 hoặc từ khoá g/ml/cm/size) mới hiển thị bảng <strong>giá tiền theo từng size</strong> ở trang sản phẩm.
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

                <div className="admin-stock-summary" role="status">
                  <div className="admin-stock-summary-counts">
                    <span className="stock-sum-pill is-in">
                      Còn hàng:{' '}
                      <strong>
                        {displayProducts.filter((x) => x.stockStatus === 'in_stock' && x.stockQty !== 0).length}
                      </strong>
                    </span>
                    <span className="stock-sum-pill is-pick">
                      Nhận pick:{' '}
                      <strong>
                        {displayProducts.filter((x) => (x.stockStatus || 'pick') === 'pick' && x.stockQty !== 0).length}
                      </strong>
                    </span>
                    <span className="stock-sum-pill is-out">
                      Hết hàng:{' '}
                      <strong>
                        {displayProducts.filter((x) => x.stockStatus === 'out_of_stock' || x.stockQty === 0).length}
                      </strong>
                    </span>
                  </div>
                  <span className="admin-stock-summary-note">
                    Chủ shop &amp; CTV đều chỉnh nhanh số lượng kho hoặc bật/tắt Còn hàng / Hết hàng ngay từng dòng bên dưới.
                  </span>
                </div>

                <div className="admin-list-scroll">
                  {displayProducts.map((p) => {
                    const isHidden = p.isActive === false;
                    const stockInfo = getProductStockDisplay(p);
                    const isSavingStock = updatingStockId === p.id;
                    const draftVal =
                      stockDrafts[p.id] !== undefined
                        ? stockDrafts[p.id]
                        : p.stockQty != null
                          ? String(p.stockQty)
                          : '';
                    return (
                      <div
                        key={p.id}
                        className={`admin-prod-row ${isHidden ? 'admin-prod-hidden' : ''}`}
                      >
                        <img src={p.image} alt={p.name} />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                            <span style={{ fontWeight: 600, fontSize: '13.5px' }}>{p.name}</span>
                            <span className={`stock-status-pill ${stockInfo.cls}`} style={{ fontSize: '11px', padding: '2px 8px' }}>
                              {stockInfo.shortLabel}
                            </span>
                            {isHidden && <span className="admin-hidden-badge">Đang tạm ẩn</span>}
                          </div>
                          <div style={{ fontSize: '12px', color: 'var(--ink-muted)', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '2px' }}>
                            <span>{formatPriceRangeOrFixed(p.price, p.priceMin, p.priceMax)} / {p.unit}</span>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '11.5px', color: 'var(--ain-burgundy)' }}>
                              <Eye size={12} /> {p.viewCount || 0} lượt xem
                            </span>
                          </div>
                          <div className="admin-stock-inline" aria-label={`Cập nhật số lượng kho ${p.name}`}>
                            <span className="admin-stock-inline-label">Kho:</span>
                            <div className="admin-stock-stepper">
                              <button
                                type="button"
                                disabled={isSavingStock || p.stockQty === 0}
                                onClick={() => handleQuickStockUpdate(p, { delta: -1 })}
                                title="Giảm 1"
                                aria-label={`Giảm số lượng ${p.name}`}
                              >
                                −
                              </button>
                              <input
                                type="number"
                                min={0}
                                max={99999}
                                className="admin-stock-qty-input"
                                placeholder="∞"
                                value={draftVal}
                                disabled={isSavingStock}
                                aria-label={`Số lượng kho ${p.name}`}
                                onChange={(e) =>
                                  setStockDrafts((prev) => ({ ...prev, [p.id]: e.target.value }))
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    const raw = draftVal.trim();
                                    handleQuickStockUpdate(p, {
                                      stockQty: raw === '' ? null : Math.max(0, Math.round(Number(raw))),
                                    });
                                  }
                                }}
                                onBlur={() => {
                                  const raw = draftVal.trim();
                                  const orig = p.stockQty != null ? String(p.stockQty) : '';
                                  if (raw !== orig) {
                                    handleQuickStockUpdate(p, {
                                      stockQty: raw === '' ? null : Math.max(0, Math.round(Number(raw))),
                                    });
                                  }
                                }}
                              />
                              <button
                                type="button"
                                disabled={isSavingStock}
                                onClick={() => handleQuickStockUpdate(p, { delta: 1 })}
                                title="Tăng 1"
                                aria-label={`Tăng số lượng ${p.name}`}
                              >
                                +
                              </button>
                            </div>
                            <button
                              type="button"
                              disabled={isSavingStock}
                              className={`admin-stock-toggle-btn ${stockInfo.isOutOfStock ? 'is-restock' : 'is-mark-out'}`}
                              onClick={() =>
                                handleQuickStockUpdate(
                                  p,
                                  stockInfo.isOutOfStock
                                    ? { stockStatus: 'in_stock', stockQty: null }
                                    : { stockStatus: 'out_of_stock', stockQty: 0 },
                                )
                              }
                            >
                              {isSavingStock
                                ? 'Đang lưu...'
                                : stockInfo.isOutOfStock
                                  ? 'Bật còn hàng'
                                  : 'Hết hàng'}
                            </button>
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
                            style={{ padding: '6px 8px', color: 'var(--color-danger-ink)' }}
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

            {tab === 'combos' && (
              <AdminCombosManager
                products={displayProducts}
                onCatalogRefresh={onCatalogRefresh}
                onToast={onToast}
              />
            )}

            {tab === 'story' && (
              <AdminStoryStudio
                shop={shop}
                products={displayProducts}
                combos={combos}
                onToast={onToast}
              />
            )}

            {tab === 'sales' && (
              <div className="admin-orders-pane" style={{ maxHeight: '460px', overflowY: 'auto', paddingRight: '4px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                <div className="sys-safety-banner">
                  <ShieldCheck size={18} style={{ flexShrink: 0 }} />
                  <div>
                    <strong>Nguyên tắc 0% dữ liệu cá nhân &amp; Chỉ ghi khi ĐÃ MUA:</strong> Tuyệt đối không thu thập người chưa mua. Mặc định file Excel xuất ra là <strong>100% ẩn danh (chỉ theo Tỉnh/TP &amp; sản phẩm)</strong>, tự động che SĐT/Email/CCCD nếu lỡ nhập, và có nút xoá sạch ghi chú cục bộ trên máy nhân viên.
                  </div>
                </div>

                <AdminAnalyticsPanel
                  refreshTrigger={sales.length}
                  isOwner={adminUser?.role !== 'staff'}
                />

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
                    <strong style={{ fontSize: '16px', color: 'var(--color-success-ink)' }}>{formatVnd(salesSummary.totalRevenue)}</strong>
                  </div>
                </div>

                {salesSummary.byProvince.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                    {salesSummary.byProvince.slice(0, 6).map((p) => (
                      <span
                        key={p.province}
                        className="sheet-sync-badge"
                        style={{ background: 'var(--surface-tint-rose)', color: 'var(--ain-burgundy)', border: '1px solid var(--border-tint-rose)' }}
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
                            background: 'var(--surface-tint-soft)',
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
                      border: '1px dashed var(--border-tint-rose)',
                      background: 'var(--surface-tint)',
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
                      color: 'var(--color-success-ink)',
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
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', flex: '1 1 260px' }}>
                    <select
                      className="catalog-select"
                      style={{ maxWidth: '260px' }}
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
                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        fontSize: '12px',
                        color: 'var(--ink-muted)',
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={exportIncludeLocalNotes}
                        onChange={(e) => setExportIncludeLocalNotes(e.target.checked)}
                      />
                      <span>
                        Kèm cột ghi chú cục bộ trên máy này (bản nội bộ — chủ shop tự bảo mật, hệ thống vẫn tự che SĐT/Email/CCCD)
                      </span>
                    </label>
                  </div>
                  <div style={{ display: 'flex', gap: '7px', flexWrap: 'wrap', alignItems: 'center' }}>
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
                    {Object.keys(localDeliveryMap).length > 0 && (
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '7px 10px', fontSize: '12px', color: 'var(--color-danger-ink)' }}
                        onClick={handleClearLocalDeliveryNotes}
                        title="Xoá sạch các ghi chú địa chỉ cục bộ đang lưu trên trình duyệt máy này"
                      >
                        <Trash2 size={13} />
                        <span>Xoá ghi chú cục bộ</span>
                      </button>
                    )}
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
                                style={{ padding: '4px 7px', color: 'var(--color-danger-ink)' }}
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
                                <div style={{ fontSize: '12px', color: 'var(--color-success-ink)' }}>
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

                <div className="sys-section-card">
                  <div className="sys-section-head">
                    <strong>3. Giữ web thức 24/24 (Chống ngủ Render Free) &amp; Mail Alert</strong>
                    <span style={{ fontSize: '12px', color: systemStatus?.keepAlive?.enabled ? 'var(--color-success-ink)' : 'var(--ink-muted)', fontWeight: 600 }}>
                      {systemStatus?.keepAlive?.enabled ? 'Self-Ping 8 phút: ĐANG BẬT' : 'Chờ URL public (Render tự bật)'}
                    </span>
                  </div>
                  <div style={{ fontSize: '12.5px', color: 'var(--ink-cocoa)', lineHeight: 1.55, marginBottom: '10px' }}>
                    <div>
                      • Lớp 1 (Nội bộ): Self-Ping <code>/api/health</code> mỗi 8 phút{' '}
                      {systemStatus?.keepAlive ? `(${systemStatus.keepAlive.pingsOk} OK / ${systemStatus.keepAlive.pingsFail} lỗi)` : ''}
                    </div>
                    <div>
                      • Lớp 2 (GitHub Actions): Workflow tự gọi <code>/api/health</code> mỗi 10 phút
                    </div>
                    <div>
                      • Lớp 3 (Bên ngoài — khuyên dùng để không bao giờ ngủ): Dán link dưới vào <strong>cron-job.org</strong> (miễn phí, chọn mỗi 5 phút):
                    </div>
                    {systemStatus?.emailNotifier && (
                      <div style={{ marginTop: '4px', color: 'var(--ink-muted)' }}>
                        Email tức thì: đã gửi <strong>{systemStatus.emailNotifier.sentCount}</strong> · lỗi {systemStatus.emailNotifier.failCount}
                        {systemStatus.emailNotifier.lastChannel !== 'none' ? ` · kênh gần nhất: ${systemStatus.emailNotifier.lastChannel} (${systemStatus.emailNotifier.lastLatencyMs ?? 0}ms)` : ''}
                      </div>
                    )}
                  </div>
                  <div className="sys-actions-row">
                    <button
                      type="button"
                      className="btn-pick-card"
                      style={{ fontSize: '12.5px', padding: '7px 12px' }}
                      onClick={() => {
                        const origin = typeof window !== 'undefined' && !window.location.hostname.includes('localhost')
                          ? window.location.origin
                          : 'https://ain-korea.onrender.com';
                        const healthUrl = `${origin}/api/health`;
                        navigator.clipboard?.writeText(healthUrl).catch(() => {});
                        setCopiedHealthUrl(true);
                        onToast(`Đã chép link giữ web thức: ${healthUrl}`);
                        setTimeout(() => setCopiedHealthUrl(false), 2500);
                      }}
                    >
                      <Copy size={13} />
                      <span>{copiedHealthUrl ? 'Đã chép link /api/health' : 'Chép link /api/health cho cron-job.org'}</span>
                    </button>
                  </div>
                </div>

                <AdminOpsTools
                  isOwner={adminUser.role !== 'staff'}
                  shop={shop}
                  categories={categories}
                  onCatalogRefresh={() => {
                    onCatalogRefresh();
                    loadProtectedAdminData();
                  }}
                  onToast={onToast}
                />
              </div>
            )}

            {tab === 'settings' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', maxHeight: '450px', overflowY: 'auto', paddingRight: '4px' }}>
                {adminUser.role === 'staff' && (
                  <div
                    className="ai-note-pill"
                    style={{ background: 'var(--color-warn-bg)', borderColor: 'var(--color-warn-border)', color: 'var(--color-warn-ink)' }}
                  >
                    Tài khoản CTV chỉ xem cài đặt chung — chỉ Chủ shop mới có quyền lưu thay đổi Cài đặt cửa hàng.
                  </div>
                )}
                <div className="channel-status-strip">
                  <div className="channel-status-pill">
                    <strong style={{ color: 'var(--ain-burgundy)' }}>1. Chế độ pháp lý</strong>
                    <span style={{ color: 'var(--color-success-ink)', fontWeight: 600 }}>Trưng bày 0% dữ liệu người dùng</span>
                  </div>
                  <div className="channel-status-pill">
                    <strong style={{ color: 'var(--ain-burgundy)' }}>2. Instagram (@{instagramHandle || 'ain2026_'})</strong>
                    <span style={{ color: 'var(--color-success-ink)', fontWeight: 600 }}>Tự cập nhật link DM &amp; mã QR động</span>
                  </div>
                </div>

                {deferredResetReminder && (
                  <div className="admin-recovery-defer-banner" role="status">
                    <span>
                      Bạn vừa đăng nhập bằng mã OTP Gmail và đang tạm hoãn đổi mật khẩu. Nên cập nhật mật khẩu mới ngay bên dưới để lần sau đăng nhập dễ nhớ hơn nhé!
                    </span>
                    <button
                      type="button"
                      className="btn-pick-card"
                      style={{ padding: '4px 9px', fontSize: '11.5px', flexShrink: 0 }}
                      onClick={() => setDeferredResetReminder(false)}
                    >
                      Đã hiểu
                    </button>
                  </div>
                )}

                <form onSubmit={handleChangePassword} className="admin-pwd-card" autoComplete="off">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '6px' }}>
                    <strong style={{ fontSize: '14px', color: 'var(--ain-burgundy)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                      <KeyRound size={15} />
                      <span>Đổi Tài khoản / Mật khẩu Admin (@{adminUser.username})</span>
                    </strong>
                    <span style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                      Đổi xong sẽ tự đăng xuất các phiên cũ trên máy khác
                    </span>
                  </div>
                  <div className="admin-form-grid">
                    <label className="admin-pwd-field">
                      <span>Mật khẩu hiện tại *</span>
                      <div className="admin-pwd-input-wrap">
                        <input
                          type={showCurPwd ? 'text' : 'password'}
                          name="ain_current_password"
                          className="chat-input"
                          placeholder="Nhập mật khẩu đang dùng"
                          autoComplete="current-password"
                          value={curPassword}
                          onChange={(e) => {
                            setCurPassword(e.target.value);
                            if (pwdError) setPwdError('');
                            if (pwdSuccess) setPwdSuccess('');
                          }}
                          required
                        />
                        <button
                          type="button"
                          className="admin-pwd-eye-btn"
                          onClick={() => setShowCurPwd((v) => !v)}
                          aria-label={showCurPwd ? 'Ẩn mật khẩu hiện tại' : 'Hiện mật khẩu hiện tại'}
                          title={showCurPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                        >
                          {showCurPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </label>
                    <label className="admin-pwd-field">
                      <span>Tên đăng nhập mới (để trống nếu giữ nguyên @{adminUser.username})</span>
                      <input
                        type="text"
                        name="ain_new_username"
                        className="chat-input"
                        placeholder="Ví dụ: ain_owner (tùy chọn)"
                        autoComplete="off"
                        spellCheck={false}
                        value={newUsernameInput}
                        onChange={(e) => {
                          setNewUsernameInput(e.target.value);
                          if (pwdError) setPwdError('');
                          if (pwdSuccess) setPwdSuccess('');
                        }}
                      />
                    </label>
                    <label className="admin-pwd-field">
                      <span>Mật khẩu mới (tối thiểu 6 ký tự)</span>
                      <div className="admin-pwd-input-wrap">
                        <input
                          type={showNewPwd ? 'text' : 'password'}
                          name="ain_new_password"
                          className="chat-input"
                          placeholder="Nhập mật khẩu mới"
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => {
                            setNewPassword(e.target.value);
                            if (pwdError) setPwdError('');
                            if (pwdSuccess) setPwdSuccess('');
                          }}
                        />
                        <button
                          type="button"
                          className="admin-pwd-eye-btn"
                          onClick={() => setShowNewPwd((v) => !v)}
                          aria-label={showNewPwd ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                          title={showNewPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                        >
                          {showNewPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </label>
                    <label className="admin-pwd-field">
                      <span>Nhập lại mật khẩu mới</span>
                      <div className="admin-pwd-input-wrap">
                        <input
                          type={showConfirmPwd ? 'text' : 'password'}
                          name="ain_confirm_password"
                          className="chat-input"
                          placeholder="Nhập lại cho khớp"
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => {
                            setConfirmPassword(e.target.value);
                            if (pwdError) setPwdError('');
                            if (pwdSuccess) setPwdSuccess('');
                          }}
                        />
                        <button
                          type="button"
                          className="admin-pwd-eye-btn"
                          onClick={() => setShowConfirmPwd((v) => !v)}
                          aria-label={showConfirmPwd ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
                          title={showConfirmPwd ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                        >
                          {showConfirmPwd ? <EyeOff size={15} /> : <Eye size={15} />}
                        </button>
                      </div>
                    </label>
                  </div>
                  {pwdError && (
                    <div className="admin-pwd-feedback is-error" role="alert">
                      {pwdError}
                    </div>
                  )}
                  {pwdSuccess && (
                    <div className="admin-pwd-feedback is-ok" role="status" style={{ display: 'flex', flexDirection: 'column', gap: '8px', alignItems: 'flex-start' }}>
                      <span>{pwdSuccess}</span>
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '5px 10px', fontSize: '12px' }}
                        onClick={() => void handleAdminLogout()}
                      >
                        <LogOut size={13} />
                        <span>Đăng xuất để thử mật khẩu mới</span>
                      </button>
                    </div>
                  )}
                  <button type="submit" className="btn-pick-card" disabled={changingPwd} style={{ alignSelf: 'flex-start' }}>
                    <KeyRound size={14} />
                    <span>{changingPwd ? 'Đang cập nhật...' : 'Cập nhật tài khoản Admin'}</span>
                  </button>
                </form>

                <div className="sys-section-card hero-admin-manager">
                  <div className="hero-admin-head">
                    <div>
                      <strong style={{ fontSize: '14.5px', color: 'var(--ain-burgundy)' }}>
                        Hình ảnh giới thiệu cửa hàng
                      </strong>
                      <p className="hero-admin-sub">
                        Ảnh đầu trang (tỷ lệ 4:3). Thanh Instagram <strong>@{instagramHandle || 'ain2026_'}</strong> &amp; giờ mở cửa nằm tách rời bên dưới nên không bị che hay mất chữ khi đổi ảnh mới.
                      </p>
                    </div>
                    <div className="hero-device-toggle" role="group" aria-label="Chế độ xem trước thiết bị">
                      <button
                        type="button"
                        className={`hero-device-btn ${heroPreviewDevice === 'desktop' ? 'active' : ''}`}
                        onClick={() => setHeroPreviewDevice('desktop')}
                      >
                        <Monitor size={13} />
                        <span>Desktop</span>
                      </button>
                      <button
                        type="button"
                        className={`hero-device-btn ${heroPreviewDevice === 'mobile' ? 'active' : ''}`}
                        onClick={() => setHeroPreviewDevice('mobile')}
                      >
                        <Smartphone size={13} />
                        <span>Mobile</span>
                      </button>
                    </div>
                  </div>

                  <div className="hero-admin-grid">
                    <div className="hero-preview-col">
                      <div className="hero-preview-label">
                        {heroDraftPreviewUrl ? 'Xem trước ảnh mới (chạm vào ảnh để chọn điểm lấy nét)' : 'Xem trước ảnh đang hiển thị'}
                      </div>
                      <div
                        className={`hero-preview-stage ${heroPreviewDevice === 'mobile' ? 'is-mobile' : 'is-desktop'}`}
                        onClick={handleHeroFocusStageClick}
                        title="Bấm chọn điểm lấy nét hiển thị trên trang chủ"
                      >
                        <img
                          src={heroDraftPreviewUrl || heroImage || DEFAULT_HERO_IMAGE}
                          alt="Xem trước hình ảnh giới thiệu cửa hàng"
                          style={{
                            objectPosition: `${heroFocusX}% ${heroFocusY}%`,
                            transform: heroDraftPreviewUrl || (heroApplyCrop && heroCropZoom > 1)
                              ? `scale(${heroCropZoom})`
                              : undefined,
                            transformOrigin: `${heroFocusX}% ${heroFocusY}%`,
                          }}
                        />
                        <span
                          className="hero-focus-crosshair"
                          style={{ left: `${heroFocusX}%`, top: `${heroFocusY}%` }}
                          aria-hidden="true"
                        />
                        <div className="hero-preview-chip">
                          <span className="status-dot" aria-hidden="true" />
                          <span>
                            Instagram @{instagramHandle || 'ain2026_'} · {hours}
                          </span>
                        </div>
                      </div>
                      <div className="hero-current-mini">
                        <span>Ảnh hiện đang dùng ({heroImagePosition}):</span>
                        <code>{shop.heroImage || DEFAULT_HERO_IMAGE}</code>
                      </div>
                    </div>

                    <div className="hero-controls-col">
                      <div
                        className={`hero-dropzone ${heroDragActive ? 'drag-active' : ''}`}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setHeroDragActive(true);
                        }}
                        onDragLeave={() => setHeroDragActive(false)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setHeroDragActive(false);
                          void handleSelectHeroFile(e.dataTransfer.files?.[0]);
                        }}
                      >
                        <UploadCloud size={22} style={{ color: 'var(--ain-burgundy)' }} />
                        <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--ink-cocoa)' }}>
                          Kéo thả ảnh vào đây hoặc chọn từ máy / điện thoại
                        </div>
                        <div style={{ fontSize: '11.5px', color: 'var(--ink-muted)' }}>
                          Hỗ trợ JPG, JPEG, PNG, WebP · Kiểm tra chữ ký file thật &amp; tự tối ưu sắc nét
                        </div>
                        <label className="btn-pick-card admin-upload-btn" style={{ marginTop: '4px' }}>
                          <ImagePlus size={14} />
                          <span>Chọn ảnh từ thiết bị</span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                            hidden
                            disabled={heroUploading}
                            onChange={(e) => {
                              void handleSelectHeroFile(e.target.files?.[0]);
                              e.target.value = '';
                            }}
                          />
                        </label>
                      </div>

                      <div className="hero-sliders-box">
                        <label className="hero-slider-row">
                          <span>
                            <Crop size={13} /> Cắt / Phóng to khung 4:3 ({heroCropZoom.toFixed(2)}x)
                          </span>
                          <input
                            type="range"
                            min="1"
                            max="2.2"
                            step="0.05"
                            value={heroCropZoom}
                            onChange={(e) => {
                              setHeroCropZoom(Number(e.target.value));
                              setHeroApplyCrop(true);
                            }}
                          />
                        </label>
                        <label className="hero-slider-row">
                          <span>Vị trí ngang ({heroFocusX}%)</span>
                          <input
                            type="range"
                            min="0"
                            max="100"
                            value={heroFocusX}
                            onChange={(e) => {
                              const x = Number(e.target.value);
                              setHeroFocusX(x);
                              setHeroImagePosition(`${x}% ${heroFocusY}%`);
                            }}
                          />
                        </label>
                        <label className="hero-slider-row">
                          <span>Vị trí dọc ({heroFocusY}%)</span>
                          <input
                            type="range"
                            min="0"
                            max="100"
                            value={heroFocusY}
                            onChange={(e) => {
                              const y = Number(e.target.value);
                              setHeroFocusY(y);
                              setHeroImagePosition(`${heroFocusX}% ${y}%`);
                            }}
                          />
                        </label>
                      </div>

                      {heroError && <div className="admin-error">{heroError}</div>}
                      {heroNotice && <div className="sys-notice-ok">{heroNotice}</div>}

                      <div className="hero-action-bar">
                        <button
                          type="button"
                          className="btn-primary"
                          disabled={heroUploading}
                          onClick={handleSaveHeroSection}
                        >
                          <Check size={14} />
                          <span>{heroUploading ? 'Đang lưu ảnh...' : 'Lưu thay đổi'}</span>
                        </button>
                        <button
                          type="button"
                          className="btn-pick-card"
                          disabled={heroUploading}
                          onClick={handleCancelHeroDraft}
                        >
                          <X size={14} />
                          <span>Hủy</span>
                        </button>
                        <button
                          type="button"
                          className="btn-pick-card"
                          disabled={heroUploading}
                          onClick={handleResetDefaultHero}
                        >
                          <RotateCcw size={13} />
                          <span>Khôi phục ảnh mặc định</span>
                        </button>
                      </div>
                    </div>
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
                        background: 'var(--surface-tint-soft)',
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
                        background: 'var(--surface-tint-soft)',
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
                      placeholder="From Korea, with love · Mua hộ tại store Hàn kèm ảnh bill gốc"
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
                        placeholder="Mua tại store Hàn · Có bill gốc"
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

                  <div className="admin-hero-card">
                    <div className="admin-hero-head">
                      <div>
                        <strong style={{ fontSize: '13.5px', color: 'var(--ain-burgundy)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <Mail size={15} />
                          <span>Thông báo Email tức thì (1–3 giây thẳng Gmail, không cần mở web)</span>
                        </strong>
                        <p className="admin-hero-sub">
                          Tự gửi tín hiệu ẩn danh (0% tên/SĐT khách) khi có khách bấm đặt hoặc hỏi tư vấn. Admin đang đăng nhập bấm thử sẽ không gửi mail.
                        </p>
                      </div>
                      <span
                        style={{
                          fontSize: '11.5px',
                          fontWeight: 700,
                          padding: '4px 10px',
                          borderRadius: '999px',
                          background: activeEmailChannel === 'none' ? 'var(--color-warn-bg)' : 'var(--color-success-bg)',
                          color: activeEmailChannel === 'none' ? 'var(--color-warn-ink)' : 'var(--color-success-ink)',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {activeEmailChannel === 'brevo'
                          ? 'Đang bật: Brevo API'
                          : activeEmailChannel === 'resend'
                            ? 'Đang bật: Resend API'
                            : activeEmailChannel === 'gmail_smtp'
                              ? 'Đang bật: Gmail SMTP'
                              : 'Chưa gắn khóa gửi mail'}
                      </span>
                    </div>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={emailAlertsEnabled}
                        onChange={(e) => setEmailAlertsEnabled(e.target.checked)}
                      />
                      <span>Bật gửi email ngay khi có khách bấm nút hỏi / chốt đơn IG</span>
                    </label>

                    <div className="admin-form-grid">
                      <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                        Email nhận thông báo
                        <input
                          type="email"
                          className="chat-input"
                          style={{ marginTop: '4px' }}
                          value={notifyEmail}
                          onChange={(e) => setNotifyEmail(e.target.value)}
                          placeholder="mafarender@gmail.com"
                        />
                      </label>
                      <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                        Gmail gửi đi (SMTP User — mặc định dùng mail nhận)
                        <input
                          type="email"
                          className="chat-input"
                          style={{ marginTop: '4px' }}
                          value={smtpUser}
                          onChange={(e) => setSmtpUser(e.target.value)}
                          placeholder="mafarender@gmail.com"
                        />
                      </label>
                    </div>

                    <div className="admin-form-grid">
                      <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                        Gmail App Password 16 ký tự{' '}
                        {hasSmtpPass && (
                          <button
                            type="button"
                            onClick={() => handleClearEmailCredential('clearSmtpPass')}
                            style={{ marginLeft: '6px', fontSize: '11px', color: 'var(--color-danger-ink)', background: 'none', border: 'none', textDecoration: 'underline', cursor: 'pointer' }}
                          >
                            (Đã lưu ••••• · Xóa)
                          </button>
                        )}
                        <input
                          type="password"
                          autoComplete="new-password"
                          className="chat-input"
                          style={{ marginTop: '4px' }}
                          value={smtpPassInput}
                          onChange={(e) => setSmtpPassInput(e.target.value)}
                          placeholder={hasSmtpPass ? 'Để trống nếu giữ App Password cũ' : 'Nhập 16 ký tự từ myaccount.google.com/apppasswords'}
                        />
                      </label>

                      <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                        Brevo API Key (Khuyên dùng Render Free · 300 mail/ngày){' '}
                        {hasBrevoApiKey && (
                          <button
                            type="button"
                            onClick={() => handleClearEmailCredential('clearBrevoApiKey')}
                            style={{ marginLeft: '6px', fontSize: '11px', color: 'var(--color-danger-ink)', background: 'none', border: 'none', textDecoration: 'underline', cursor: 'pointer' }}
                          >
                            (Đã lưu ••••• · Xóa)
                          </button>
                        )}
                        <input
                          type="password"
                          autoComplete="new-password"
                          className="chat-input"
                          style={{ marginTop: '4px' }}
                          value={brevoApiKeyInput}
                          onChange={(e) => setBrevoApiKeyInput(e.target.value)}
                          placeholder={hasBrevoApiKey ? 'Để trống nếu giữ khóa Brevo cũ' : 'xkeysib-... (tùy chọn, chạy qua HTTPS 443)'}
                        />
                      </label>
                    </div>

                    <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                      Resend API Key (Dự phòng · 100 mail/ngày){' '}
                      {hasResendApiKey && (
                        <button
                          type="button"
                          onClick={() => handleClearEmailCredential('clearResendApiKey')}
                          style={{ marginLeft: '6px', fontSize: '11px', color: 'var(--color-danger-ink)', background: 'none', border: 'none', textDecoration: 'underline', cursor: 'pointer' }}
                        >
                          (Đã lưu ••••• · Xóa)
                        </button>
                      )}
                      <input
                        type="password"
                        autoComplete="new-password"
                        className="chat-input"
                        style={{ marginTop: '4px' }}
                        value={resendApiKeyInput}
                        onChange={(e) => setResendApiKeyInput(e.target.value)}
                        placeholder={hasResendApiKey ? 'Để trống nếu giữ khóa Resend cũ' : 're_... (tùy chọn)'}
                      />
                    </label>

                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '10px' }}>
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ fontSize: '12.5px', padding: '7px 14px' }}
                        disabled={testingEmail}
                        onClick={handleTestEmail}
                      >
                        <Send size={13} />
                        <span>{testingEmail ? 'Đang gửi mail thử...' : 'Gửi email thử ngay (lưu cài đặt trước)'}</span>
                      </button>
                      {emailTestFeedback && (
                        <span style={{ fontSize: '12px', fontWeight: 600, color: emailTestFeedback.ok ? 'var(--color-success-ink)' : 'var(--color-danger-ink)' }}>
                          {emailTestFeedback.msg}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="admin-hero-card">
                    <div className="admin-hero-head">
                      <div>
                        <strong style={{ fontSize: '13.5px', color: 'var(--ain-burgundy)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <Calculator size={15} />
                          <span>Tỷ giá KRW &amp; Phí công Pick đồ Hàn (Máy tính giá cho khách)</span>
                        </strong>
                        <p className="admin-hero-sub">
                          Tự động tính khoảng giá VND tham khảo khi khách nhập tiền Won trên mục Máy tính giá Pick đồ Hàn.
                        </p>
                      </div>
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '7px 11px', fontSize: '12px' }}
                        onClick={handleFetchLiveKrwRate}
                        disabled={fetchingRate}
                      >
                        <RefreshCw size={13} className={fetchingRate ? 'spin' : ''} />
                        <span>{fetchingRate ? 'Đang lấy tỷ giá...' : 'Lấy tỷ giá KRW mới nhất'}</span>
                      </button>
                    </div>
                    <div className="admin-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))' }}>
                      <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                        Tỷ giá (VND / 1 KRW)
                        <input
                          type="number"
                          step="0.05"
                          min="5"
                          max="100"
                          className="chat-input"
                          style={{ marginTop: '4px' }}
                          value={krwRateInput}
                          onChange={(e) => setKrwRateInput(e.target.value)}
                        />
                      </label>
                      <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                        Biên độ cộng (+đ / KRW)
                        <input
                          type="number"
                          step="0.1"
                          min="-5"
                          max="10"
                          className="chat-input"
                          style={{ marginTop: '4px' }}
                          value={krwMarginInput}
                          onChange={(e) => setKrwMarginInput(e.target.value)}
                        />
                      </label>
                      <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                        Phí công (%)
                        <input
                          type="number"
                          step="0.5"
                          min="0"
                          max="50"
                          className="chat-input"
                          style={{ marginTop: '4px' }}
                          value={pickFeePercentInput}
                          onChange={(e) => setPickFeePercentInput(e.target.value)}
                        />
                      </label>
                      <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                        Phụ phí cố định / món (VND)
                        <input
                          type="number"
                          step="1000"
                          min="0"
                          className="chat-input"
                          style={{ marginTop: '4px' }}
                          value={pickFixedFeeInput}
                          onChange={(e) => setPickFixedFeeInput(e.target.value)}
                        />
                      </label>
                    </div>
                  </div>

                  <div className="admin-hero-card">
                    <div className="admin-hero-head">
                      <div>
                        <strong style={{ fontSize: '13.5px', color: 'var(--ain-burgundy)' }}>
                          Chế độ Tạm nghỉ (Vacation Mode)
                        </strong>
                        <p className="admin-hero-sub">
                          Hiện thông báo nhẹ trên thanh đầu trang khi chủ shop bận hoặc đang bay/gom đợt lớn.
                        </p>
                      </div>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: 600 }}>
                        <input
                          type="checkbox"
                          checked={vacationEnabled}
                          onChange={(e) => setVacationEnabled(e.target.checked)}
                        />
                        <span>Bật tạm nghỉ</span>
                      </label>
                    </div>
                    {vacationEnabled && (
                      <input
                        type="text"
                        className="chat-input"
                        placeholder="Nội dung thông báo tạm nghỉ..."
                        value={vacationMessage}
                        onChange={(e) => setVacationMessage(e.target.value)}
                      />
                    )}
                  </div>

                  <div className="admin-hero-card">
                    <div className="admin-hero-head">
                      <div>
                        <strong style={{ fontSize: '13.5px', color: 'var(--ain-burgundy)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <Sparkles size={15} />
                          <span>Banner Sale tự chỉnh &amp; Đếm ngược chốt đợt pick hàng tuần</span>
                        </strong>
                        <p className="admin-hero-sub">
                          Hiển thị thanh nhấn tinh tế ngay dưới menu đầu trang để khách tranh thủ chốt trước giờ đóng đợt.
                        </p>
                      </div>
                    </div>

                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={promoBannerEnabled}
                        onChange={(e) => setPromoBannerEnabled(e.target.checked)}
                      />
                      <span>Bật dòng thông báo ưu đãi / sale (vd: Olive Young Big Sale...)</span>
                    </label>
                    {promoBannerEnabled && (
                      <input
                        type="text"
                        className="chat-input"
                        value={promoBannerText}
                        onChange={(e) => setPromoBannerText(e.target.value)}
                        placeholder="Nhập nội dung thông báo sale nổi bật..."
                      />
                    )}

                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '13px', fontWeight: 600, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={cutoffEnabled}
                        onChange={(e) => setCutoffEnabled(e.target.checked)}
                      />
                      <span>Bật đồng hồ đếm ngược chốt đợt pick Hàn (giờ Việt Nam)</span>
                    </label>

                    {cutoffEnabled && (
                      <div className="admin-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))' }}>
                        <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                          Nhãn hiển thị
                          <input
                            type="text"
                            className="chat-input"
                            style={{ marginTop: '4px' }}
                            value={cutoffLabel}
                            onChange={(e) => setCutoffLabel(e.target.value)}
                          />
                        </label>
                        <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                          Thứ chốt đơn
                          <select
                            className="catalog-select"
                            style={{ marginTop: '4px' }}
                            value={cutoffWeekday}
                            onChange={(e) => setCutoffWeekday(Number(e.target.value))}
                          >
                            <option value={1}>Thứ 2</option>
                            <option value={2}>Thứ 3</option>
                            <option value={3}>Thứ 4</option>
                            <option value={4}>Thứ 5</option>
                            <option value={5}>Thứ 6</option>
                            <option value={6}>Thứ 7</option>
                            <option value={0}>Chủ nhật</option>
                          </select>
                        </label>
                        <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                          Giờ chốt (0–23h)
                          <input
                            type="number"
                            min={0}
                            max={23}
                            className="chat-input"
                            style={{ marginTop: '4px' }}
                            value={cutoffHour}
                            onChange={(e) => setCutoffHour(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  <div className="admin-hero-card">
                    <div className="admin-hero-head">
                      <div>
                        <strong style={{ fontSize: '13.5px', color: 'var(--ain-burgundy)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <Gift size={15} />
                          <span>Mốc ưu đãi trong Giỏ chọn món</span>
                        </strong>
                        <p className="admin-hero-sub">
                          Hiển thị thanh tiến độ khích lệ khách gom đủ mức tham khảo (vd: miễn phí gói quà &amp; viết thiệp tay).
                        </p>
                      </div>
                      <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12.5px', fontWeight: 600 }}>
                        <input
                          type="checkbox"
                          checked={perkEnabled}
                          onChange={(e) => setPerkEnabled(e.target.checked)}
                        />
                        <span>Bật thanh ưu đãi</span>
                      </label>
                    </div>
                    {perkEnabled && (
                      <div className="admin-form-grid">
                        <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                          Mốc giá trị tham khảo (VND)
                          <input
                            type="number"
                            min={50000}
                            step={50000}
                            className="chat-input"
                            style={{ marginTop: '4px' }}
                            value={perkThresholdInput}
                            onChange={(e) => setPerkThresholdInput(e.target.value)}
                          />
                        </label>
                        <label style={{ fontSize: '12.5px', fontWeight: 600 }}>
                          Nội dung quà / ưu đãi kèm theo
                          <input
                            type="text"
                            className="chat-input"
                            style={{ marginTop: '4px' }}
                            value={perkLabelInput}
                            onChange={(e) => setPerkLabelInput(e.target.value)}
                            placeholder="Miễn phí gói quà & viết thiệp tay chuẩn Hàn"
                          />
                        </label>
                      </div>
                    )}
                  </div>

                  <div className="admin-hero-card">
                    <div className="admin-hero-head">
                      <div>
                        <strong style={{ fontSize: '13.5px', color: 'var(--ain-burgundy)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                          <MessageCircle size={15} />
                          <span>Câu trả lời nhanh tùy chỉnh (Quick Replies khi Chat Shop)</span>
                        </strong>
                        <p className="admin-hero-sub">
                          Mỗi dòng là 1 nút bấm trả lời nhanh cho Chủ shop (tối đa 10 câu).
                        </p>
                      </div>
                    </div>
                    <textarea
                      className="studio-textarea"
                      style={{ minHeight: '78px' }}
                      value={quickRepliesText}
                      onChange={(e) => setQuickRepliesText(e.target.value)}
                      placeholder="Mỗi dòng 1 câu trả lời nhanh..."
                    />
                  </div>

                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center' }}>
                    <button type="submit" className="btn-primary" disabled={saving || uploadingLogo || uploadingAvatar}>
                      {saving ? 'Đang lưu vào DB...' : 'Lưu toàn bộ cài đặt shop'}
                    </button>
                    <a
                      href="/api/admin/backup-export"
                      download
                      className="btn-pick-card"
                      style={{ padding: '10px 14px', fontSize: '13px', textDecoration: 'none' }}
                      onClick={() => onToast('Đang tải file sao lưu JSON kho hàng (0% PII)...')}
                    >
                      <Download size={14} />
                      <span>Tải sao lưu kho JSON (1 chạm)</span>
                    </a>
                  </div>
                </form>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
