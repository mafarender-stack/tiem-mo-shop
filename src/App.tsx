import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Gift, Heart, Instagram, Lock, ShieldCheck, X } from 'lucide-react';
import { AiGiftStudio } from './components/AiGiftStudio';
import { CartDrawer } from './components/CartDrawer';
import { CatalogSection, type BudgetFilter, type SortOption, type StoreFilter } from './components/CatalogSection';
import { ComboShowcaseSection } from './components/ComboShowcaseSection';
import { ConsentBanner } from './components/ConsentBanner';
import { FloatingChatZalo, type ChatTab } from './components/FloatingChatZalo';
import { GreetingCardModal } from './components/GreetingCardModal';
import { Hero } from './components/Hero';
import { HowToBuyAndFaq } from './components/HowToBuyAndFaq';
import { KrwCalculatorSection } from './components/KrwCalculatorSection';
import { LegalModal, type LegalDocTab } from './components/LegalModal';
import { MacOSSpotlight } from './components/MacOSSpotlight';
import { Navbar } from './components/Navbar';
import { NewYearCelebration } from './components/NewYearCelebration';
import { OwnerSettingsModal, type AdminTab } from './components/OwnerSettingsModal';
import { ProductModal } from './components/ProductModal';
import { ProofGallerySection } from './components/ProofGallerySection';
import { QuickOrderForm } from './components/QuickOrderForm';
import { SeasonalCanvas } from './components/SeasonalCanvas';
import { TrustHighlightsSection } from './components/TrustHighlightsSection';
import type {
  AiStatusResponse,
  GiftCombo,
  InquiryItem,
  Product,
  SeasonId,
  ShopData,
  ShopInfo,
  StoreZone,
} from './types';
import { getAutoSeason, SEASON_META } from './utils/seasonalTheme';
import { installAntiCopyProtection } from './utils/antiCopy';
import { installLiquidSpecular, installScrollReveal } from './utils/liquidGlass';
import {
  buildInstagramOrderMessage,
  copyTextSafely,
  formatPriceRangeOrFixed,
  isFixedPrice,
  openInstagramWithMessage,
  sendAnonymousIgPing,
} from './utils/instagram';
import { playShopOrderChime, showLocalOrderNotification } from './utils/webPush';

const DEFAULT_SHOP: ShopInfo = {
  name: 'AIN',
  handle: '@ain2026_',
  instagramHandle: 'ain2026_',
  instagramUrl: 'https://www.instagram.com/ain2026_?avpt=MWVmbTF2bjAzdGV4eA%3D%3D',
  instagramQrImage: '/api/instagram-qr.svg',
  logoImage: '/images/ain-logo.jpg?v=da4',
  avatarImage: '/images/ain-avatar.jpg',
  tagline:
    'From Korea, with love 🇰🇷 – 🇻🇳 · Pick đồ theo yêu cầu: đồ ăn vặt, mỹ phẩm, đồ trang trí, đồ lưu niệm, quần áo mua trực tiếp tại store Hàn kèm ảnh bill gốc',
  zaloPhone: '0900000000',
  zaloDisplay: '@ain2026_',
  hours: 'Ngày thường 9h–2h · Cuối tuần 9h–3h',
  hoursWeekday: '9h – 2h',
  hoursWeekend: '9h – 3h',
  location: 'Mua hộ trực tiếp từ Hàn Quốc · Kèm ảnh bill store gốc',
  contactNote: '',
  greeting: 'Chào AIN (@ain2026_), mình muốn hỏi mua / nhờ pick đồ Hàn qua Instagram nhé!',
};

export function App() {
  const [shopData, setShopData] = useState<ShopData>({
    shop: DEFAULT_SHOP,
    categories: [],
    products: [],
    combos: [],
  });
  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);

  const [activeCategory, setActiveCategory] = useState('all');
  const [budgetFilter, setBudgetFilter] = useState<BudgetFilter>('all');
  const [storeFilter, setStoreFilter] = useState<StoreFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [wishlistOnly, setWishlistOnly] = useState(false);
  const [inStockOnly, setInStockOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [wishlistList, setWishlistList] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('ain_wishlist_v1');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [recentIds, setRecentIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('ain_recent_v1');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });
  const [showBackToTop, setShowBackToTop] = useState(false);

  const [inquiryItems, setInquiryItems] = useState<InquiryItem[]>(() => {
    try {
      const raw = localStorage.getItem('ain_cart_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((x) => x?.product?.id) : [];
    } catch {
      return [];
    }
  });
  const [cartOpen, setCartOpen] = useState(false);
  const [quickOrderItems, setQuickOrderItems] = useState<InquiryItem[]>([]);
  const [inspectProduct, setInspectProduct] = useState<Product | null>(null);

  const [chatOpen, setChatOpen] = useState(false);
  const [chatTab, setChatTab] = useState<ChatTab>('live');
  const [draftNote, setDraftNote] = useState('');
  const [livePrefillText, setLivePrefillText] = useState('');
  const [orderPrefillText, setOrderPrefillText] = useState('');

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<AdminTab>('products');
  const [isAdmin, setIsAdmin] = useState(false);
  const [installPromptEvent, setInstallPromptEvent] = useState<Event | null>(null);
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return localStorage.getItem('ain_theme_v1') === 'dark';
    } catch {
      return false;
    }
  });
  const [sharedWishIds, setSharedWishIds] = useState<string[]>(() => {
    try {
      const w = new URLSearchParams(window.location.search).get('wish') || '';
      return w
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean)
        .slice(0, 12);
    } catch {
      return [];
    }
  });
  const [cardModalOpen, setCardModalOpen] = useState(false);
  const [spotlightOpen, setSpotlightOpen] = useState(false);
  const [legalTab, setLegalTab] = useState<LegalDocTab | null>(null);
  const [activeZone, setActiveZone] = useState<StoreZone>(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('khu');
      if (p === 'combos' || p === 'calculator' || p === 'ai' || p === 'order' || p === 'shop') {
        return p;
      }
      const h = window.location.hash.toLowerCase();
      if (h === '#combo-qua') return 'combos';
      if (h === '#tinh-gia-han') return 'calculator';
      if (h === '#goi-y-ai') return 'ai';
      if (h === '#dat-hang-nhanh' || h === '#cach-mua' || h === '#hoi-dap') return 'order';
    } catch {
      // ignore
    }
    return 'shop';
  });
  const [unreadAlertsCount, setUnreadAlertsCount] = useState(0);
  const [unreadTickerItems, setUnreadTickerItems] = useState<Array<{ id: number; title: string; body: string }>>([]);
  const lastSeenAlertIdRef = useRef<number>(0);
  const [toastMsg, setToastMsg] = useState('');
  const [comicSfx, setComicSfx] = useState<{ id: number; text: string } | null>(null);
  const progressBarRef = useRef<HTMLDivElement | null>(null);
  const [cartPulse, setCartPulse] = useState(false);

  function triggerComicSfx(text: string) {
    setComicSfx({ id: Date.now(), text });
  }

  useEffect(() => {
    if (!comicSfx) return;
    const t = setTimeout(() => setComicSfx(null), 1100);
    return () => clearTimeout(t);
  }, [comicSfx]);

  const [resolvedSeason, setResolvedSeason] = useState<SeasonId>(() => getAutoSeason());

  useEffect(() => {
    // Remove any stale manual preview preference so season is always 100% automatic
    try {
      localStorage.removeItem('ain_season_fx_v1');
    } catch {
      // ignore storage errors
    }

    const syncAutoSeason = () => {
      const next = getAutoSeason();
      setResolvedSeason((prev) => (prev === next ? prev : next));
    };

    syncAutoSeason();
    const timer = window.setInterval(syncAutoSeason, 30 * 60 * 1000);
    document.addEventListener('visibilitychange', syncAutoSeason);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', syncAutoSeason);
    };
  }, []);

  useEffect(() => {
    document.documentElement.dataset.season = resolvedSeason;
  }, [resolvedSeason]);

  useEffect(() => {
    return installAntiCopyProtection((msg) => showToast(msg));
  }, []);

  useEffect(() => {
    return installLiquidSpecular();
  }, []);

  useEffect(() => {
    return installScrollReveal();
  }, []);

  function closeAllOverlays(
    except?: 'product' | 'cart' | 'chat' | 'card' | 'settings' | 'spotlight' | 'legal',
  ) {
    if (except !== 'product') setInspectProduct(null);
    if (except !== 'cart') setCartOpen(false);
    if (except !== 'chat') setChatOpen(false);
    if (except !== 'card') setCardModalOpen(false);
    if (except !== 'settings') setSettingsOpen(false);
    if (except !== 'spotlight') setSpotlightOpen(false);
    if (except !== 'legal') setLegalTab(null);
  }

  useEffect(() => {
    const onShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (spotlightOpen) {
          setSpotlightOpen(false);
        } else {
          closeAllOverlays('spotlight');
          setSpotlightOpen(true);
        }
        return;
      }
      if (e.key === 'Escape') {
        const hasOverlay =
          Boolean(inspectProduct) ||
          cartOpen ||
          chatOpen ||
          cardModalOpen ||
          settingsOpen ||
          spotlightOpen ||
          Boolean(legalTab);
        if (hasOverlay) {
          e.preventDefault();
          closeAllOverlays();
        }
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [inspectProduct, cartOpen, chatOpen, cardModalOpen, settingsOpen, spotlightOpen, legalTab]);

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
    try {
      localStorage.setItem('ain_theme_v1', darkMode ? 'dark' : 'light');
    } catch {
      // ignore
    }
  }, [darkMode]);

  useEffect(() => {
    const s = shopData.shop;
    const h = s.handle || '@ain2026_';
    document.title = `${s.name} (${h}) — Gói Trọn Yêu Thương Từ Seoul`;
    const logoHref = s.logoImage || '/images/ain-logo.jpg?v=da4';
    document.querySelectorAll('link[rel="icon"], link[rel="apple-touch-icon"]').forEach((el) => {
      el.setAttribute('href', logoHref);
    });
  }, [shopData.shop]);

  function reloadCatalog() {
    fetch('/api/shop')
      .then((r) => r.json())
      .then((data: ShopData) => {
        if (data?.products) setShopData(data);
      })
      .catch(() => {});
  }

  useEffect(() => {
    reloadCatalog();

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPromptEvent(e);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);

    const params = new URLSearchParams(window.location.search);
    const adminTabParam = params.get('adminTab');
    if (
      adminTabParam === 'chat' ||
      adminTabParam === 'notifications' ||
      adminTabParam === 'products' ||
      adminTabParam === 'combos' ||
      adminTabParam === 'story' ||
      adminTabParam === 'sales' ||
      adminTabParam === 'system' ||
      adminTabParam === 'settings'
    ) {
      setAdminInitialTab(adminTabParam);
      setSettingsOpen(true);
      params.delete('adminTab');
      const qs = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash}`);
    }

    fetch('/api/ai/status')
      .then((r) => r.json())
      .then((data: AiStatusResponse) => {
        if (data?.ok) setAiStatus(data);
      })
      .catch(() => {});

    fetch('/api/admin/me')
      .then((r) => r.json())
      .then((data) => {
        if (data?.authenticated) {
          setIsAdmin(true);
          const count = Number(data.unreadAlertsCount || 0);
          const ticker = Array.isArray(data.unreadTickerItems) ? data.unreadTickerItems : [];
          setUnreadAlertsCount(count);
          setUnreadTickerItems(ticker);
          const maxId = ticker.reduce((m: number, x: { id: number }) => Math.max(m, Number(x.id || 0)), 0);
          if (maxId > 0) lastSeenAlertIdRef.current = maxId;
        }
      })
      .catch(() => {});

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
    };
  }, []);

  async function refreshAdminAlerts(silent = false) {
    if (!isAdmin) return;
    try {
      const res = await fetch('/api/admin/alerts').then((r) => r.json());
      if (!res?.ok) return;
      const count = Number(res.unreadCount || 0);
      const ticker: Array<{ id: number; title: string; body: string }> = Array.isArray(res.tickerItems)
        ? res.tickerItems
        : [];
      setUnreadAlertsCount(count);
      setUnreadTickerItems(ticker);

      const unreadList: Array<{ id: number; title: string; body: string }> = Array.isArray(res.alerts)
        ? res.alerts.filter((a: { isRead: boolean }) => !a.isRead)
        : [];
      const newest = unreadList[0];
      if (newest && newest.id > lastSeenAlertIdRef.current) {
        lastSeenAlertIdRef.current = newest.id;
        if (!silent) {
          playShopOrderChime();
          showLocalOrderNotification(newest.title, newest.body);
          showToast(`🔔 ${newest.title}: ${newest.body}`);
        }
      }
    } catch {
      // ignore network error
    }
  }

  useEffect(() => {
    if (!isAdmin) return;
    refreshAdminAlerts(true);
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      refreshAdminAlerts(false);
    }, 15000);

    const onVisible = () => {
      if (!document.hidden) refreshAdminAlerts(false);
    };
    document.addEventListener('visibilitychange', onVisible);

    const requestPermOnFirstClick = () => {
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    };
    window.addEventListener('click', requestPermOnFirstClick, { once: true });

    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('click', requestPermOnFirstClick);
    };
  }, [isAdmin]);

  useEffect(() => {
    if (shopData.products.length === 0) return;
    const qs = new URLSearchParams(window.location.search);
    const spParam = qs.get('sp') || qs.get('product');
    if (spParam) {
      const found = shopData.products.find((p) => p.id === spParam);
      if (found) handleInspectProduct(found);
    }
  }, [shopData.products]);

  useEffect(() => {
    let rafId = 0;
    const updateScroll = () => {
      rafId = 0;
      const y = window.scrollY;
      const nextShow = y > 520;
      setShowBackToTop((prev) => (prev === nextShow ? prev : nextShow));
      if (progressBarRef.current) {
        const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
        const ratio = Math.max(0, Math.min(1, y / max));
        progressBarRef.current.style.transform = `scaleX(${ratio.toFixed(4)})`;
      }
    };
    const onScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateScroll);
      }
    };
    updateScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, []);

  useEffect(() => {
    if (!cartPulse) return;
    const t = setTimeout(() => setCartPulse(false), 420);
    return () => clearTimeout(t);
  }, [cartPulse]);

  useEffect(() => {
    try {
      localStorage.setItem('ain_wishlist_v1', JSON.stringify(wishlistList));
    } catch {
      // ignore storage quota errors
    }
  }, [wishlistList]);

  useEffect(() => {
    try {
      localStorage.setItem('ain_recent_v1', JSON.stringify(recentIds));
    } catch {
      // ignore storage quota errors
    }
  }, [recentIds]);

  const wishlistIds = useMemo(() => new Set(wishlistList), [wishlistList]);

  function trackAnonymousProductView(productId: string) {
    if (!productId || isAdmin) return;
    try {
      const raw = sessionStorage.getItem('ain_viewed_prods_v1');
      const seen: string[] = raw ? JSON.parse(raw) : [];
      if (Array.isArray(seen) && seen.includes(productId)) return;
      const next = Array.isArray(seen) ? [...seen.slice(-99), productId] : [productId];
      sessionStorage.setItem('ain_viewed_prods_v1', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    fetch(`/api/products/${encodeURIComponent(productId)}/view`, {
      method: 'POST',
      keepalive: true,
    }).catch(() => {});
  }

  function handleInspectProduct(product: Product) {
    closeAllOverlays('product');
    setInspectProduct(product);
    if (!product.isCustomPick) {
      setRecentIds((prev) => [product.id, ...prev.filter((id) => id !== product.id)].slice(0, 6));
      trackAnonymousProductView(product.id);
    }
  }

  function handleToggleWishlist(product: Product) {
    if (product.isCustomPick) return;
    setWishlistList((prev) => {
      const exists = prev.includes(product.id);
      if (!exists) triggerComicSfx('Đã tim ♥');
      showToast(
        exists
          ? `Đã bỏ "${product.name}" khỏi Yêu thích`
          : `Đã lưu "${product.name}" vào danh sách Yêu thích ♥`,
      );
      return exists ? prev.filter((id) => id !== product.id) : [product.id, ...prev];
    });
  }

  const recentProducts = useMemo(() => {
    const map = new Map(shopData.products.map((p) => [p.id, p]));
    return recentIds.map((id) => map.get(id)).filter((p): p is Product => Boolean(p));
  }, [shopData.products, recentIds]);

  function showToast(msg: string) {
    setToastMsg(msg);
  }

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(''), 3200);
    return () => clearTimeout(t);
  }, [toastMsg]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = shopData.products.filter((p) => {
      if (activeCategory !== 'all' && p.category !== activeCategory) return false;
      if (budgetFilter === 'under200' && p.price >= 200000) return false;
      if (budgetFilter === '200to400' && (p.price < 200000 || p.price > 400000)) return false;
      if (budgetFilter === 'over400' && p.price <= 400000) return false;
      if (storeFilter !== 'all' && !(p.stores || []).includes(storeFilter)) return false;
      if (wishlistOnly && !wishlistIds.has(p.id)) return false;
      if (inStockOnly && p.stockStatus !== 'in_stock') return false;
      if (q) {
        const hay = `${p.name} ${p.shortDesc} ${p.description} ${(p.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'views_desc') return [...list].sort((a, b) => (b.viewCount || 0) - (a.viewCount || 0));
    if (sortBy === 'price_asc') return [...list].sort((a, b) => a.price - b.price);
    if (sortBy === 'price_desc') return [...list].sort((a, b) => b.price - a.price);
    if (sortBy === 'name_asc') return [...list].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    return list;
  }, [shopData.products, activeCategory, budgetFilter, storeFilter, wishlistOnly, inStockOnly, wishlistIds, searchQuery, sortBy]);

  const pickedIds = useMemo(
    () => new Set(inquiryItems.map((i) => i.product.id)),
    [inquiryItems],
  );

  const aiVisibleCartItems = useMemo(() => {
    const merged = new Map<string, InquiryItem>();
    for (const item of inquiryItems) {
      merged.set(item.product.id, { ...item });
    }
    for (const item of quickOrderItems) {
      const existing = merged.get(item.product.id);
      if (existing) {
        merged.set(item.product.id, {
          product: existing.product,
          quantity: Math.max(existing.quantity, item.quantity),
        });
      } else {
        merged.set(item.product.id, { ...item });
      }
    }
    return Array.from(merged.values());
  }, [inquiryItems, quickOrderItems]);

  useEffect(() => {
    try {
      localStorage.setItem('ain_cart_v1', JSON.stringify(inquiryItems));
    } catch {
      // ignore quota errors
    }
  }, [inquiryItems]);

  const cartTotalQty = useMemo(
    () => inquiryItems.reduce((sum, it) => sum + (Number(it.quantity) || 1), 0),
    [inquiryItems],
  );

  function togglePickProduct(product: Product) {
    setInquiryItems((prev) => {
      const exists = prev.some((i) => i.product.id === product.id);
      if (exists) {
        showToast(`Đã bỏ "${product.name}" khỏi giỏ chọn món`);
        return prev.filter((i) => i.product.id !== product.id);
      }
      showToast(`Đã thêm "${product.name}" vào giỏ chọn món`);
      triggerComicSfx('+1 món xinh~');
      setCartPulse(true);
      return [...prev, { product, quantity: 1 }];
    });
  }

  function addProductWithQty(product: Product, quantity: number) {
    setInquiryItems((prev) => {
      const idx = prev.findIndex((i) => i.product.id === product.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + quantity };
        return next;
      }
      return [...prev, { product, quantity }];
    });
    showToast(`Đã thêm ${quantity} x ${product.name} vào giỏ chọn món`);
  }

  function updateInquiryQty(productId: string, delta: number) {
    setInquiryItems((prev) =>
      prev
        .map((item) =>
          item.product.id === productId
            ? { ...item, quantity: Math.max(0, item.quantity + delta) }
            : item,
        )
        .filter((item) => item.quantity > 0),
    );
  }

  function removeInquiryItem(productId: string) {
    setInquiryItems((prev) => prev.filter((item) => item.product.id !== productId));
  }

  async function handleQuickZalo(product: Product, quantity = 1) {
    if (!isAdmin) {
      sendAnonymousIgPing('product_card', [{ product, quantity }]).then(() => refreshAdminAlerts(false));
    }
    const igTarget = shopData.shop.instagramHandle || shopData.shop.handle || 'ain2026_';
    const msg = buildInstagramOrderMessage({
      items: [{ product, quantity }],
      shopName: shopData.shop.name,
      handle: igTarget,
    });
    const { copied, handle } = await openInstagramWithMessage(
      igTarget,
      msg,
      shopData.shop.instagramUrl,
    );
    showToast(
      copied
        ? `Đã chép thông tin "${product.name}" & mở Instagram ${handle} — bấm nút 'Nhắn tin' rồi dán (Ctrl+V) gửi shop nha!`
        : `Đang mở Instagram ${handle} — bấm nút 'Nhắn tin' để đặt "${product.name}"!`,
    );
  }

  function handleSendComboToZalo(products: Product[], draftMessage: string) {
    closeAllOverlays('chat');
    setInquiryItems(products.map((product) => ({ product, quantity: 1 })));
    setDraftNote(draftMessage);
    setChatTab('zalo');
    setChatOpen(true);
    showToast('Đã chuẩn bị sẵn combo quà trong khung gửi Instagram!');
  }

  function handleOpenCustomPick() {
    closeAllOverlays('chat');
    setDraftNote(
      `Chào ${shopData.shop.name} (${shopData.shop.handle || '@ain2026_'}), mình muốn nhờ pick đồ Hàn Quốc (tên món / link / ảnh): ...\nNhờ shop kiểm tra hàng, gửi ảnh xác nhận và báo giá giúp mình nha!`,
    );
    setChatTab('zalo');
    setChatOpen(true);
    showToast('Đã mở khung gửi yêu cầu pick đồ Hàn qua Instagram!');
  }

  function navigateToZone(zone: StoreZone, targetSectionId?: string) {
    closeAllOverlays();
    setActiveZone(zone);
    try {
      const params = new URLSearchParams(window.location.search);
      if (zone === 'shop') params.delete('khu');
      else params.set('khu', zone);
      const qs = params.toString();
      window.history.replaceState({}, '', `${window.location.pathname}${qs ? `?${qs}` : ''}`);
    } catch {
      // ignore
    }
    requestAnimationFrame(() => {
      if (targetSectionId) {
        const target = document.getElementById(targetSectionId);
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'start' });
          return;
        }
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  function handlePrefillQuickOrder(productSummary: string) {
    if (productSummary.trim()) {
      setOrderPrefillText(productSummary.trim());
    }
    navigateToZone('order');
  }

  async function handleInstallApp() {
    const evt = installPromptEvent as (Event & { prompt?: () => Promise<void>; userChoice?: Promise<{ outcome: string }> }) | null;
    if (!evt?.prompt) return;
    try {
      await evt.prompt();
      await evt.userChoice;
    } catch {
      // ignore cancelled prompt
    } finally {
      setInstallPromptEvent(null);
    }
  }

  function handleSendComboOfferToIg(combo: GiftCombo) {
    const igHandle = shopData.shop.handle || `@${shopData.shop.instagramHandle || 'ain2026_'}`;
    const itemNames = combo.products.map((p) => p.name);
    const matchedProds = combo.products
      .map((cp) => shopData.products.find((p) => p.id === cp.id))
      .filter((p): p is Product => Boolean(p));
    if (matchedProds.length > 0) {
      setInquiryItems(matchedProds.map((p) => ({ product: p, quantity: 1 })));
    }
    const msg = [
      `Chào ${shopData.shop.name} (${igHandle}), mình muốn đặt "${combo.name}":`,
      ...(itemNames.length > 0 ? [`- Gồm: ${itemNames.join(' + ')}`] : []),
      isFixedPrice(combo.comboPriceMin, combo.comboPriceMin, combo.comboPriceMax)
        ? `- Giá combo: ${formatPriceRangeOrFixed(combo.comboPriceMin, combo.comboPriceMin, combo.comboPriceMax)} (chưa gồm phí vận chuyển)`
        : `- Giá combo tham khảo: ${formatPriceRangeOrFixed(combo.comboPriceMin, combo.comboPriceMin, combo.comboPriceMax)} (*Giá mang tính chất tham khảo)`,
      `Nhờ shop kiểm tra mẫu & xác nhận chốt đơn giúp mình nha!`,
    ].join('\n');
    closeAllOverlays('chat');
    setDraftNote(msg);
    setChatTab('zalo');
    setChatOpen(true);
    showToast(`Đã chuẩn bị combo "${combo.name}" trong khung gửi Instagram!`);
  }

  function handleAskLiveFromSection(prefillMessage: string) {
    closeAllOverlays('chat');
    setLivePrefillText(prefillMessage);
    setDraftNote(prefillMessage);
    setChatTab(isAdmin ? 'zalo' : 'live');
    setChatOpen(true);
    showToast('Đã mở khung chat cùng nội dung câu hỏi!');
  }

  async function handleShareWishlist() {
    if (wishlistList.length === 0) return;
    const url = `${window.location.origin}/?wish=${encodeURIComponent(wishlistList.join(','))}`;
    const ok = await copyTextSafely(url);
    showToast(
      ok
        ? `Đã sao chép link Wishlist (${wishlistList.length} món) — gửi cho người yêu hoặc bạn thân ngay nhé!`
        : `Link Wishlist: ${url}`,
    );
  }

  const sharedWishProducts = useMemo(() => {
    if (sharedWishIds.length === 0 || shopData.products.length === 0) return [];
    const map = new Map(shopData.products.map((p) => [p.id, p]));
    return sharedWishIds.map((id) => map.get(id)).filter((p): p is Product => Boolean(p));
  }, [sharedWishIds, shopData.products]);

  function handleSendQuoteTextToIg(quoteMessage: string) {
    closeAllOverlays('chat');
    setDraftNote(quoteMessage);
    setChatTab('zalo');
    setChatOpen(true);
    showToast('Đã đưa báo giá ước tính sang khung gửi Instagram!');
  }

  const hasMobileSheet = Boolean(
    inspectProduct || cartOpen || cardModalOpen || settingsOpen || spotlightOpen,
  );

  return (
    <div className={`${cartPulse ? 'is-cart-pulsing' : ''}${hasMobileSheet ? ' has-mobile-sheet' : ''}`.trim()}>
      <div className="liquid-ambient-stage" aria-hidden="true">
        <span className="liquid-orb-bg orb-rose" />
        <span className="liquid-orb-bg orb-champagne" />
        <span className="liquid-orb-bg orb-pearl" />
      </div>
      <SeasonalCanvas season={resolvedSeason} enabled />
      <div ref={progressBarRef} className="story-scroll-progress" aria-hidden="true" />

      <Navbar
        shopName={shopData.shop.name}
        shopHandle={shopData.shop.handle}
        shopLogo={shopData.shop.logoImage}
        activeZone={activeZone}
        combosCount={(shopData.combos || []).length}
        selectedCount={inquiryItems.length}
        isAdmin={isAdmin}
        darkMode={darkMode}
        onSelectZone={(z) => navigateToZone(z)}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        canInstallApp={Boolean(installPromptEvent)}
        onInstallApp={handleInstallApp}
        unreadAlertsCount={unreadAlertsCount}
        unreadTickerItems={unreadTickerItems}
        onOpenAdmin={() => {
          closeAllOverlays('settings');
          setAdminInitialTab('products');
          setSettingsOpen(true);
        }}
        onOpenNotifications={() => {
          closeAllOverlays('settings');
          setAdminInitialTab('notifications');
          setSettingsOpen(true);
        }}
        onOpenSpotlight={() => {
          closeAllOverlays('spotlight');
          setSpotlightOpen(true);
        }}
        onOpenGreetingCard={() => {
          closeAllOverlays('card');
          setCardModalOpen(true);
        }}
        seasonEmoji={SEASON_META[resolvedSeason].emoji}
        seasonLabel={SEASON_META[resolvedSeason].shortLabel}
        seasonTitle={`Tự động nhận biết theo giờ địa phương: ${SEASON_META[resolvedSeason].name} (${SEASON_META[resolvedSeason].dateRangeVi}) · ${SEASON_META[resolvedSeason].effectLabel}`}
        cartCount={cartTotalQty}
        onOpenCart={() => {
          closeAllOverlays('cart');
          setCartOpen(true);
        }}
        onOpenZalo={() => {
          closeAllOverlays('cart');
          setCartOpen(true);
        }}
      />

      <NewYearCelebration
        shop={shopData.shop}
        onOpenGreetingCard={() => {
          closeAllOverlays('card');
          setCardModalOpen(true);
        }}
        onToast={showToast}
      />

      <main>
        <div key={activeZone} className="zone-stage">
          {activeZone === 'shop' && (
            <>
              <Hero
                shop={shopData.shop}
                resolvedSeason={resolvedSeason}
                featuredProducts={shopData.products}
                onInspectProduct={handleInspectProduct}
                onExploreCatalog={() => navigateToZone('shop', 'san-pham')}
                onOpenAiChat={() => navigateToZone('ai')}
                onOpenCustomPick={handleOpenCustomPick}
                onSelectCategory={(cat) => {
                  setActiveCategory(cat);
                  navigateToZone('shop', 'san-pham');
                }}
                onSearchSubmit={(q) => {
                  setSearchQuery(q);
                  navigateToZone('shop', 'san-pham');
                }}
              />

              {sharedWishProducts.length > 0 && (
                <section className="container" style={{ marginTop: '14px' }}>
                  <div className="shared-wish-banner" role="region" aria-label="Danh sách gợi ý quà được chia sẻ">
                    <div className="shared-wish-head">
                      <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', color: 'var(--ain-burgundy)' }}>
                        <Gift size={16} />
                        <span>Gợi ý quà từ bạn bè ({sharedWishProducts.length} món được chọn sẵn):</span>
                      </strong>
                      <button
                        type="button"
                        className="btn-pick-card"
                        style={{ padding: '4px 8px', fontSize: '12px' }}
                        onClick={() => setSharedWishIds([])}
                        aria-label="Đóng danh sách chia sẻ"
                      >
                        <X size={13} />
                      </button>
                    </div>
                    <div className="shared-wish-chips">
                      {sharedWishProducts.map((wp) => (
                        <button
                          key={wp.id}
                          type="button"
                          className="shared-wish-item"
                          onClick={() => handleInspectProduct(wp)}
                        >
                          <img src={wp.image} alt={wp.name} />
                          <span>{wp.name}</span>
                        </button>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="btn-zalo-card"
                      style={{ alignSelf: 'flex-start', padding: '8px 14px', fontSize: '13px' }}
                      onClick={() =>
                        handleSendComboToZalo(
                          sharedWishProducts,
                          `Mình muốn đặt theo danh sách Wishlist được chia sẻ (${sharedWishProducts.length} món)!`,
                        )
                      }
                    >
                      <Instagram size={15} />
                      <span>Đặt cả danh sách quà này qua Instagram</span>
                    </button>
                  </div>
                </section>
              )}

              <CatalogSection
                shopHandle={shopData.shop.handle}
                categories={shopData.categories}
                products={filteredProducts}
                allProducts={shopData.products}
                recentProducts={recentProducts}
                activeCategory={activeCategory}
                budgetFilter={budgetFilter}
                storeFilter={storeFilter}
                sortBy={sortBy}
                wishlistOnly={wishlistOnly}
                inStockOnly={inStockOnly}
                wishlistCount={wishlistList.length}
                searchQuery={searchQuery}
                pickedIds={pickedIds}
                wishlistIds={wishlistIds}
                onCategoryChange={setActiveCategory}
                onBudgetChange={setBudgetFilter}
                onStoreFilterChange={setStoreFilter}
                onSortChange={setSortBy}
                onWishlistOnlyToggle={() => setWishlistOnly((v) => !v)}
                onInStockOnlyToggle={() => setInStockOnly((v) => !v)}
                onSearchChange={setSearchQuery}
                onInspectProduct={handleInspectProduct}
                onQuickZalo={(p) => handleQuickZalo(p, 1)}
                onTogglePick={togglePickProduct}
                onToggleWishlist={handleToggleWishlist}
                onShareWishlist={handleShareWishlist}
                onOpenGreetingCard={() => {
                  closeAllOverlays('card');
                  setCardModalOpen(true);
                }}
                onOpenSpotlight={() => {
                  closeAllOverlays('spotlight');
                  setSpotlightOpen(true);
                }}
              />
            </>
          )}

          {activeZone === 'combos' && (
            <>
              <ComboShowcaseSection
                combos={shopData.combos || []}
                shopHandle={shopData.shop.handle}
                onOrderComboIg={handleSendComboOfferToIg}
                onAskComboLive={(c) =>
                  handleAskLiveFromSection(
                    `Shop ơi, combo "${c.name}" còn đủ món để pick đợt tới không ạ?`,
                  )
                }
              />

              <ProofGallerySection
                items={shopData.shop.proofGallery || []}
                shopHandle={shopData.shop.handle}
              />

              <section className="container" style={{ marginBottom: '22px' }}>
                <div className="ecard-cta-strip" data-liquid="" data-reveal="">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Heart size={18} style={{ color: 'var(--ain-burgundy)', flexShrink: 0 }} />
                    <div>
                      <strong>Tặng quà kèm thiệp riêng?</strong> Chọn ngay trong 9 mẫu thiệp Hàn Quốc &amp; nhờ {shopData.shop.name} viết tay kèm hộp quà miễn phí!
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-pick-card"
                    onClick={() => {
                      closeAllOverlays('card');
                      setCardModalOpen(true);
                    }}
                  >
                    <span>✨ Tạo thiệp chúc mừng</span>
                  </button>
                </div>
              </section>
            </>
          )}

          {activeZone === 'calculator' && (
            <KrwCalculatorSection
              shop={shopData.shop}
              onSendQuoteToIg={handleSendQuoteTextToIg}
              onAskQuoteInChat={handleAskLiveFromSection}
            />
          )}

          {activeZone === 'ai' && (
            <>
              <AiGiftStudio
                shopName={shopData.shop.name}
                shopHandle={shopData.shop.handle}
                aiStatus={aiStatus}
                products={shopData.products}
                cartItems={aiVisibleCartItems}
                isAdmin={isAdmin}
                onSendComboToZalo={handleSendComboToZalo}
                onPrefillOrderForm={handlePrefillQuickOrder}
                onInspectProduct={handleInspectProduct}
              />

              <section className="container" style={{ marginBottom: '22px' }}>
                <div className="ecard-cta-strip" data-liquid="" data-reveal="">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Heart size={18} style={{ color: 'var(--ain-burgundy)', flexShrink: 0 }} />
                    <div>
                      <strong>Tặng quà cho người thương?</strong> Tạo ngay 1 chiếc thiệp trong 9 mẫu E-Card Hàn Quốc &amp; nhờ {shopData.shop.name} chép tay miễn phí!
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-pick-card"
                    onClick={() => {
                      closeAllOverlays('card');
                      setCardModalOpen(true);
                    }}
                  >
                    <span>✨ Tạo thiệp chúc mừng</span>
                  </button>
                </div>
              </section>
            </>
          )}

          {activeZone === 'order' && (
            <>
              <QuickOrderForm
                shop={shopData.shop}
                products={shopData.products}
                inquiryItems={inquiryItems}
                prefillProductText={orderPrefillText}
                isAdmin={isAdmin}
                onSelectedItemsChange={setQuickOrderItems}
                onPingSent={() => refreshAdminAlerts(false)}
                onOpenLegal={(t) => {
                  closeAllOverlays('legal');
                  setLegalTab(t);
                }}
                onToast={showToast}
              />

              <TrustHighlightsSection shopName={shopData.shop.name} />

              <HowToBuyAndFaq
                shopName={shopData.shop.name}
                shopHandle={shopData.shop.handle}
                onOpenCustomPick={handleOpenCustomPick}
              />
            </>
          )}
        </div>
      </main>

      <footer className="footer">
        <div className="container">
          <div className="macos-footer-glass liquid-glass" data-liquid="">
            <div className="macos-footer-brand-row">
              <div className="macos-footer-brand">
                <img
                  src={shopData.shop.logoImage || '/images/ain-logo.jpg?v=da4'}
                  alt={`${shopData.shop.name} — Gói Trọn Yêu Thương Từ Seoul`}
                  className="footer-logo-img"
                />
                <div className="macos-footer-brand-copy">
                  <strong>{shopData.shop.name} · Gói Trọn Yêu Thương Từ Seoul</strong>
                  <span>
                    Mỗi đơn hàng là một món quà nhỏ tụi mình gửi trọn tâm ý từ Hàn Quốc về Việt Nam ♡ · {shopData.shop.handle || '@ain2026_'} · {shopData.shop.hours}
                    {shopData.shop.contactNote ? ` · ${shopData.shop.contactNote}` : ''}
                  </span>
                </div>
              </div>

              <button
                type="button"
                className="macos-footer-admin-btn"
                onClick={() => {
                  closeAllOverlays('settings');
                  setSettingsOpen(true);
                }}
              >
                <Lock size={13} />
                <span>Quản trị shop &amp; Đăng mẫu</span>
              </button>
            </div>

            <div className="footer-disclaimer-box" role="note" aria-label="Thông báo miễn trừ trách nhiệm và vai trò trung gian">
              <div className="footer-disclaimer-title">
                <ShieldCheck size={16} />
                <span>Thông báo miễn trừ trách nhiệm &amp; Vai trò trung gian</span>
              </div>
              <p className="footer-disclaimer-text">
                Trang web <strong>{shopData.shop.name} ({shopData.shop.handle || '@ain2026_'})</strong> chỉ cung cấp{' '}
                <strong>dịch vụ mua hộ (personal shopper) và vận chuyển trung gian</strong> từ Hàn Quốc về Việt Nam theo yêu cầu —{' '}
                <strong>KHÔNG phải là cửa hàng phân phối chính thức, đại lý ủy quyền hay đối tác trực thuộc</strong> của bất kỳ thương hiệu hoặc chuỗi bán lẻ nào hiển thị (Olive Young, Daiso Korea, Musinsa, Lotte Mart, SPAO, ARTBOX...). Tên thương hiệu, logo chuỗi và ảnh minh họa chỉ dùng để chú thích nơi mua hộ tại store kèm ảnh bill gốc.
              </p>
              <p className="footer-disclaimer-text" style={{ marginTop: '8px' }}>
                <strong>Mô hình trưng bày &amp; tư vấn (không giao dịch trên web):</strong> Website không có chức năng thanh toán trực tuyến và không tạo đơn hàng ràng buộc; giỏ chọn món chỉ giúp khách gom danh sách sản phẩm tham khảo để nhắn hỏi trực tiếp qua Instagram.{' '}
                <strong>Chính sách bảo vệ dữ liệu Zero-PII:</strong> Không yêu cầu tài khoản khách, không thu thập hay lưu tên, SĐT, email hoặc địa chỉ khách lên cơ sở dữ liệu; tin nhắn hỏi đáp chỉ giữ tạm trên RAM tối đa 2 giờ và tự động che SĐT/Email nếu khách lỡ nhập.
              </p>

              <div className="footer-legal-links" aria-label="Văn bản pháp lý">
                <button type="button" onClick={() => { closeAllOverlays('legal'); setLegalTab('privacy'); }}>
                  Chính sách Bảo mật (NĐ 13/2023)
                </button>
                <span aria-hidden="true">·</span>
                <button type="button" onClick={() => { closeAllOverlays('legal'); setLegalTab('terms'); }}>
                  Điều khoản Sử dụng
                </button>
                <span aria-hidden="true">·</span>
                <button type="button" onClick={() => { closeAllOverlays('legal'); setLegalTab('disclaimer'); }}>
                  Miễn trừ Trách nhiệm
                </button>
              </div>

              {/*
                [FUTURE E-COMMERCE REGISTRATION PLACEHOLDER — Bộ Công Thương / online.gov.vn]
                If direct online checkout/payment is ever enabled on this website:
                1. Register / notify the site at https://online.gov.vn
                2. Fill in official Business Registration / Tax Code (GPKD / MST), owner address & hotline below
                3. Uncomment the verified "Đã thông báo Bộ Công Thương" badge image link
              */}
              <div className="footer-business-meta">
                <span>
                  Đơn vị vận hành dịch vụ mua hộ: <strong>{shopData.shop.name} ({shopData.shop.handle || '@ain2026_'})</strong> · Kênh xác nhận duy nhất: Instagram DM.
                </span>
                <span className="footer-bct-placeholder">
                  Trang trưng bày &amp; tư vấn (không thu thanh toán online — chưa thuộc diện bắt buộc online.gov.vn)
                </span>
              </div>
            </div>
          </div>
        </div>
      </footer>

      <ProductModal
        product={inspectProduct}
        shopName={shopData.shop.name}
        shopHandle={shopData.shop.handle}
        allProducts={shopData.products}
        isWishlisted={inspectProduct ? wishlistIds.has(inspectProduct.id) : false}
        onClose={() => setInspectProduct(null)}
        onSendZalo={(p, qty) => {
          handleQuickZalo(p, qty);
          setInspectProduct(null);
        }}
        onAddToInquiry={addProductWithQty}
        onToggleWishlist={handleToggleWishlist}
        onSelectProduct={handleInspectProduct}
        onPrefillOrderForm={handlePrefillQuickOrder}
        onToast={showToast}
      />

      <CartDrawer
        open={cartOpen}
        shop={shopData.shop}
        items={inquiryItems}
        isAdmin={isAdmin}
        onClose={() => setCartOpen(false)}
        onUpdateQty={updateInquiryQty}
        onRemoveItem={removeInquiryItem}
        onClearItems={() => setInquiryItems([])}
        onInspectProduct={handleInspectProduct}
        onOpenLiveChat={(prefillSummary) => {
          closeAllOverlays('chat');
          setLivePrefillText(prefillSummary);
          setChatTab('live');
          setChatOpen(true);
        }}
        onGoToQuickOrder={handlePrefillQuickOrder}
        onPingSent={() => refreshAdminAlerts(false)}
        onToast={showToast}
      />

      <FloatingChatZalo
        open={chatOpen}
        activeTab={chatTab}
        shop={shopData.shop}
        products={shopData.products}
        aiStatus={aiStatus}
        inquiryItems={inquiryItems}
        aiCartItems={aiVisibleCartItems}
        draftNote={draftNote}
        livePrefillText={livePrefillText}
        onOpenChange={setChatOpen}
        onTabChange={setChatTab}
        onDraftNoteChange={setDraftNote}
        onUpdateQty={updateInquiryQty}
        onRemoveItem={removeInquiryItem}
        onClearItems={() => setInquiryItems([])}
        onInspectProduct={handleInspectProduct}
        onGoToQuickOrder={handlePrefillQuickOrder}
        isAdmin={isAdmin}
        onPingSent={() => refreshAdminAlerts(false)}
        onOpenAdminChat={() => {
          closeAllOverlays('settings');
          setAdminInitialTab('chat');
          setSettingsOpen(true);
        }}
        onOpenLegal={(t) => {
          closeAllOverlays('legal');
          setLegalTab(t);
        }}
        onToast={showToast}
      />

      <GreetingCardModal
        open={cardModalOpen}
        shopName={shopData.shop.name}
        shopHandle={shopData.shop.handle}
        onClose={() => setCardModalOpen(false)}
        onAttachToIg={(note) => {
          closeAllOverlays('chat');
          setDraftNote(note);
          setChatTab('zalo');
          setChatOpen(true);
          showToast('Đã đính kèm lời chúc thiệp vào khung gửi Instagram!');
        }}
        onToast={showToast}
      />

      {showBackToTop && (
        <button
          type="button"
          className="back-to-top-btn"
          aria-label="Quay về đầu trang"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
        >
          <ArrowUp size={18} />
        </button>
      )}

      <OwnerSettingsModal
        open={settingsOpen}
        initialTab={adminInitialTab}
        shop={shopData.shop}
        products={shopData.products}
        combos={shopData.combos || []}
        categories={shopData.categories}
        onClose={() => setSettingsOpen(false)}
        onSaved={(updated) => {
          setShopData((prev) => ({ ...prev, shop: updated }));
          showToast(`Đã cập nhật cài đặt shop: ${updated.handle || '@ain2026_'}`);
        }}
        onCatalogRefresh={reloadCatalog}
        onAdminAuthChange={(auth) => {
          setIsAdmin(auth);
          if (!auth) {
            setUnreadAlertsCount(0);
            setUnreadTickerItems([]);
            lastSeenAlertIdRef.current = 0;
          }
        }}
        onAlertsUpdated={(count, ticker) => {
          setUnreadAlertsCount(count);
          setUnreadTickerItems(ticker);
          const maxId = ticker.reduce((m, x) => Math.max(m, Number(x.id || 0)), 0);
          if (maxId > lastSeenAlertIdRef.current) lastSeenAlertIdRef.current = maxId;
        }}
        onToast={showToast}
      />

      <MacOSSpotlight
        open={spotlightOpen}
        products={shopData.products}
        shopHandle={shopData.shop.handle}
        darkMode={darkMode}
        onClose={() => setSpotlightOpen(false)}
        onInspectProduct={handleInspectProduct}
        onSelectZone={(z) => navigateToZone(z)}
        onOpenGreetingCard={() => {
          closeAllOverlays('card');
          setCardModalOpen(true);
        }}
        onOpenCustomPick={handleOpenCustomPick}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
      />

      <LegalModal
        open={Boolean(legalTab)}
        initialTab={legalTab || 'privacy'}
        shop={shopData.shop}
        onClose={() => setLegalTab(null)}
        onToast={showToast}
      />

      <ConsentBanner
        onOpenPrivacy={() => {
          closeAllOverlays('legal');
          setLegalTab('privacy');
        }}
      />

      {comicSfx && (
        <div key={comicSfx.id} className="comic-floating-sfx" role="status" aria-live="polite">
          {comicSfx.text}
        </div>
      )}

      {toastMsg && (
        <div className="toast" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}
    </div>
  );
}

export default App;
