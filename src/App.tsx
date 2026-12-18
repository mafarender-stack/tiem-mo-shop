import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Calculator, ChevronRight, Gift, Heart, Instagram, Lock, ShieldCheck, Sparkles, X } from 'lucide-react';
import { AiGiftStudio } from './components/AiGiftStudio';
import { CartDrawer } from './components/CartDrawer';
import {
  CatalogSection,
  type BudgetFilter,
  type SortOption,
  type StoreFilter,
} from './components/CatalogSection';
import { ComboShowcaseSection } from './components/ComboShowcaseSection';
import { FloatingChatZalo, type ChatTab } from './components/FloatingChatZalo';
import { GreetingCardModal } from './components/GreetingCardModal';
import { Hero } from './components/Hero';
import { HowToBuyAndFaq } from './components/HowToBuyAndFaq';
import { KrwCalculatorSection } from './components/KrwCalculatorSection';
import { Navbar } from './components/Navbar';
import { OwnerSettingsModal, type AdminTab } from './components/OwnerSettingsModal';
import { ProductModal } from './components/ProductModal';
import { PromoCutoffBar } from './components/PromoCutoffBar';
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
import { getAutoSeason } from './utils/seasonalTheme';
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
    'From Korea, with love 🇰🇷 – 🇻🇳 · Pick đồ theo yêu cầu: đồ ăn vặt, mỹ phẩm, đồ trang trí, đồ lưu niệm, quần áo chính hãng 100%',
  zaloPhone: '0900000000',
  zaloDisplay: '@ain2026_',
  hours: 'Ngày thường 9h–2h · Cuối tuần 9h–3h',
  hoursWeekday: '9h – 2h',
  hoursWeekend: '9h – 3h',
  location: 'Pick trực tiếp từ Hàn Quốc · Chính hãng 100% có bill store',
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

  const resolvedSeason: SeasonId = useMemo(() => getAutoSeason(), []);

  useEffect(() => {
    document.documentElement.dataset.season = resolvedSeason;
  }, [resolvedSeason]);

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
    document.title = `${s.name} (${h}) — From Korea, with love · Seoul Porcelain Atelier`;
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
      refreshAdminAlerts(false);
    }, 8000);

    const requestPermOnFirstClick = () => {
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    };
    window.addEventListener('click', requestPermOnFirstClick, { once: true });

    return () => {
      clearInterval(timer);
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
    const onScroll = () => setShowBackToTop(window.scrollY > 520);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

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
    setInquiryItems(products.map((product) => ({ product, quantity: 1 })));
    setDraftNote(draftMessage);
    setChatTab('zalo');
    setChatOpen(true);
    showToast('Đã chuẩn bị sẵn combo quà trong khung gửi Instagram!');
  }

  function handleOpenCustomPick() {
    setDraftNote(
      `Chào ${shopData.shop.name} (${shopData.shop.handle || '@ain2026_'}), mình muốn nhờ pick đồ Hàn Quốc (tên món / link / ảnh): ...\nNhờ shop kiểm tra hàng, gửi ảnh xác nhận và báo giá giúp mình nha!`,
    );
    setChatTab('zalo');
    setChatOpen(true);
    showToast('Đã mở khung gửi yêu cầu pick đồ Hàn qua Instagram!');
  }

  function navigateToZone(zone: StoreZone, targetSectionId?: string) {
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
    setDraftNote(msg);
    setChatTab('zalo');
    setChatOpen(true);
    showToast(`Đã chuẩn bị combo "${combo.name}" trong khung gửi Instagram!`);
  }

  function handleAskLiveFromSection(prefillMessage: string) {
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
    setDraftNote(quoteMessage);
    setChatTab('zalo');
    setChatOpen(true);
    showToast('Đã đưa báo giá ước tính sang khung gửi Instagram!');
  }

  return (
    <>
      <SeasonalCanvas season={resolvedSeason} enabled={true} />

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
          setAdminInitialTab('products');
          setSettingsOpen(true);
        }}
        onOpenNotifications={() => {
          setAdminInitialTab('notifications');
          setSettingsOpen(true);
        }}
        cartCount={cartTotalQty}
        onOpenCart={() => setCartOpen(true)}
        onOpenZalo={() => {
          setCartOpen(true);
        }}
      />

      <PromoCutoffBar shop={shopData.shop} />

      <main>
        <div key={activeZone} className="zone-stage">
          {activeZone === 'shop' && (
            <>
              <Hero
                shop={shopData.shop}
                resolvedSeason={resolvedSeason}
                featuredProducts={shopData.products.slice(0, 2)}
                onInspectProduct={handleInspectProduct}
                onExploreCatalog={() => navigateToZone('shop', 'san-pham')}
                onOpenAiChat={() => navigateToZone('ai')}
                onOpenCustomPick={handleOpenCustomPick}
              />

              <div className="ain-silk-marquee" role="note" aria-label="Cam kết tuyển chọn AIN Korea">
                <div className="ain-silk-marquee-inner">
                  <span className="ain-silk-marquee-track">
                    <span>Tuyển chọn chính hãng tại Seoul</span>
                    <span className="marquee-star" aria-hidden="true">✦</span>
                    <span>Đủ ảnh bill store</span>
                    <span className="marquee-star" aria-hidden="true">✦</span>
                    <span>Đồ ăn vặt · Mỹ phẩm · Decor Hàn</span>
                    <span className="marquee-star" aria-hidden="true">✦</span>
                    <span>Gói quà &amp; viết thiệp tay miễn phí</span>
                    <span className="marquee-star" aria-hidden="true">✦</span>
                    <span>Nhắn đặt trực tiếp Instagram {shopData.shop.handle || '@ain2026_'}</span>
                    <span className="marquee-star" aria-hidden="true">✦</span>
                  </span>
                  <span className="ain-silk-marquee-track" aria-hidden="true">
                    <span>Tuyển chọn chính hãng tại Seoul</span>
                    <span className="marquee-star">✦</span>
                    <span>Đủ ảnh bill store</span>
                    <span className="marquee-star">✦</span>
                    <span>Đồ ăn vặt · Mỹ phẩm · Decor Hàn</span>
                    <span className="marquee-star">✦</span>
                    <span>Gói quà &amp; viết thiệp tay miễn phí</span>
                    <span className="marquee-star">✦</span>
                    <span>Nhắn đặt trực tiếp Instagram {shopData.shop.handle || '@ain2026_'}</span>
                    <span className="marquee-star">✦</span>
                  </span>
                </div>
              </div>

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
              />

              <section className="container zone-shortcuts-strip" aria-label="Khám phá thêm phân khu chức năng">
                <div className="zone-shortcuts-head">
                  <strong>Khám phá các khu tiện ích riêng</strong>
                  <span>Tách gọn từng mục để bạn xem nhanh, không phải cuộn dài</span>
                </div>
                <div className="zone-shortcuts-grid">
                  <button type="button" className="zone-shortcut-card" onClick={() => navigateToZone('combos')}>
                    <Gift size={18} />
                    <div>
                      <strong>Combo Quà &amp; Ảnh Bill Thật</strong>
                      <span>{(shopData.combos || []).length} set phối sẵn · Ảnh thực tế từ store</span>
                    </div>
                    <ChevronRight size={15} />
                  </button>
                  <button type="button" className="zone-shortcut-card" onClick={() => navigateToZone('calculator')}>
                    <Calculator size={18} />
                    <div>
                      <strong>Máy Tính Giá Hàn &amp; Quét Link</strong>
                      <span>Ước tính KRW → VND · Lịch săn Sale Hàn</span>
                    </div>
                    <ChevronRight size={15} />
                  </button>
                  <button type="button" className="zone-shortcut-card" onClick={() => navigateToZone('ai')}>
                    <Sparkles size={18} />
                    <div>
                      <strong>AI Chọn Quà &amp; Viết Thiệp E-Card</strong>
                      <span>Gợi ý theo ngân sách · 9 mẫu thiệp Hàn</span>
                    </div>
                    <ChevronRight size={15} />
                  </button>
                  <button type="button" className="zone-shortcut-card" onClick={() => navigateToZone('order')}>
                    <Instagram size={18} />
                    <div>
                      <strong>Đặt Qua IG · Quy Trình &amp; Hỏi Đáp</strong>
                      <span>Tạo tin nhắn chốt đơn · Cam kết minh bạch</span>
                    </div>
                    <ChevronRight size={15} />
                  </button>
                </div>
              </section>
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
                <div className="ecard-cta-strip">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Heart size={18} style={{ color: 'var(--ain-burgundy)', flexShrink: 0 }} />
                    <div>
                      <strong>Tặng quà kèm thiệp riêng?</strong> Chọn ngay trong 9 mẫu thiệp Hàn Quốc &amp; nhờ {shopData.shop.name} viết tay kèm hộp quà miễn phí!
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-pick-card"
                    onClick={() => setCardModalOpen(true)}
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
                <div className="ecard-cta-strip">
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <Heart size={18} style={{ color: 'var(--ain-burgundy)', flexShrink: 0 }} />
                    <div>
                      <strong>Tặng quà cho người thương?</strong> Tạo ngay 1 chiếc thiệp trong 9 mẫu E-Card Hàn Quốc &amp; nhờ {shopData.shop.name} chép tay miễn phí!
                    </div>
                  </div>
                  <button
                    type="button"
                    className="btn-pick-card"
                    onClick={() => setCardModalOpen(true)}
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
          </div>
        </div>

        <div className="container" style={{ marginBottom: '12px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {(
            [
              { id: 'shop', label: 'Đồ xinh' },
              { id: 'combos', label: 'Combo & Bill thật' },
              { id: 'calculator', label: 'Tính giá Hàn' },
              { id: 'ai', label: 'AI chọn quà' },
              { id: 'order', label: 'Đặt qua IG & Hỏi đáp' },
            ] as const
          ).map((z) => (
            <button
              key={z.id}
              type="button"
              className={`nav-zone-btn ${activeZone === z.id ? 'active' : ''}`}
              onClick={() => navigateToZone(z.id)}
            >
              {z.label}
            </button>
          ))}
        </div>

        <div className="container footer-inner">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <img
              src={shopData.shop.logoImage || '/images/ain-logo.jpg?v=da4'}
              alt={`${shopData.shop.name} Seoul Studio`}
              className="footer-logo-img"
            />
            <span>
              <strong>{shopData.shop.name} · Seoul Studio</strong> ({shopData.shop.handle || '@ain2026_'}) ·{' '}
              {shopData.shop.hours} · Instagram {shopData.shop.handle || '@ain2026_'}
              {shopData.shop.contactNote ? ` · ${shopData.shop.contactNote}` : ''} · Website trưng bày sản phẩm thuần túy, không thu thập và không lưu dữ liệu cá nhân người dùng.
            </span>
          </div>

          <button
            type="button"
            className="btn-pick-card"
            onClick={() => setSettingsOpen(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: '8px',
              fontSize: '12.5px',
            }}
          >
            <Lock size={13} />
            <span>Quản trị shop &amp; Đăng mẫu</span>
          </button>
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
          setChatOpen(false);
          setAdminInitialTab('chat');
          setSettingsOpen(true);
        }}
        onToast={showToast}
      />

      <GreetingCardModal
        open={cardModalOpen}
        shopName={shopData.shop.name}
        shopHandle={shopData.shop.handle}
        onClose={() => setCardModalOpen(false)}
        onAttachToIg={(note) => {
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

      {toastMsg && (
        <div className="toast" role="status" aria-live="polite">
          {toastMsg}
        </div>
      )}
    </>
  );
}

export default App;
