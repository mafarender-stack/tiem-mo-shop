import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Lock } from 'lucide-react';
import { AiGiftStudio } from './components/AiGiftStudio';
import {
  CatalogSection,
  type BudgetFilter,
  type SortOption,
  type StoreFilter,
} from './components/CatalogSection';
import { FloatingChatZalo, type ChatTab } from './components/FloatingChatZalo';
import { Hero } from './components/Hero';
import { HowToBuyAndFaq } from './components/HowToBuyAndFaq';
import { Navbar } from './components/Navbar';
import { OwnerSettingsModal } from './components/OwnerSettingsModal';
import { ProductModal } from './components/ProductModal';
import { QuickOrderForm } from './components/QuickOrderForm';
import { SeasonalCanvas } from './components/SeasonalCanvas';
import { SeasonalMusicPlayer } from './components/SeasonalMusicPlayer';
import { TrustHighlightsSection } from './components/TrustHighlightsSection';
import type {
  AiStatusResponse,
  InquiryItem,
  Product,
  SeasonId,
  ShopData,
  ShopInfo,
} from './types';
import { getAutoSeason } from './utils/seasonalTheme';
import { buildInstagramOrderMessage, openInstagramWithMessage } from './utils/instagram';

const DEFAULT_SHOP: ShopInfo = {
  name: 'AIN',
  handle: '@rookie_club26',
  instagramHandle: 'rookie_club26',
  instagramUrl: 'https://www.instagram.com/rookie_club26/',
  instagramQrImage: '/images/ain-instagram-qr.jpg',
  tagline:
    'From Korea, with love 🇰🇷 – 🇻🇳 · Pick đồ theo yêu cầu: đồ ăn vặt, mỹ phẩm, đồ trang trí, đồ lưu niệm, quần áo chính hãng 100%',
  zaloPhone: '0900000000',
  zaloDisplay: '@rookie_club26',
  hours: 'Ngày thường 9h–2h · Cuối tuần 9h–3h',
  hoursWeekday: '9h – 2h',
  hoursWeekend: '9h – 3h',
  location: 'Pick trực tiếp từ Hàn Quốc · Chính hãng 100% có bill store',
  greeting: 'Chào AIN (@rookie_club26), mình muốn hỏi mua / nhờ pick đồ Hàn qua Instagram nhé!',
};

function playAdminNotifChime() {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const playNote = (freq: number, start: number, dur: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, ctx.currentTime + start);
      gain.gain.setValueAtTime(0.06, ctx.currentTime + start);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + start);
      osc.stop(ctx.currentTime + start + dur);
    };
    playNote(880, 0, 0.14);
    playNote(1174.66, 0.14, 0.22);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 600);
  } catch {
    // ignore Web Audio block prior to gesture
  }
}

export function App() {
  const [shopData, setShopData] = useState<ShopData>({
    shop: DEFAULT_SHOP,
    categories: [],
    products: [],
  });
  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);

  const [activeCategory, setActiveCategory] = useState('all');
  const [budgetFilter, setBudgetFilter] = useState<BudgetFilter>('all');
  const [storeFilter, setStoreFilter] = useState<StoreFilter>('all');
  const [sortBy, setSortBy] = useState<SortOption>('featured');
  const [wishlistOnly, setWishlistOnly] = useState(false);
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

  const [inquiryItems, setInquiryItems] = useState<InquiryItem[]>([]);
  const [inspectProduct, setInspectProduct] = useState<Product | null>(null);

  const [chatOpen, setChatOpen] = useState(false);
  const [chatTab, setChatTab] = useState<ChatTab>('zalo');
  const [draftNote, setDraftNote] = useState('');
  const [orderPrefillText, setOrderPrefillText] = useState('');

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [adminInitialTab, setAdminInitialTab] = useState<'notifications' | 'products'>('products');
  const [isAdminLoggedIn, setIsAdminLoggedIn] = useState(false);
  const [adminUnreadCount, setAdminUnreadCount] = useState(0);
  const prevUnreadRef = useRef<number | null>(null);
  const [toastMsg, setToastMsg] = useState('');

  const resolvedSeason: SeasonId = useMemo(() => getAutoSeason(), []);

  useEffect(() => {
    document.documentElement.dataset.season = resolvedSeason;
  }, [resolvedSeason]);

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

    fetch('/api/ai/status')
      .then((r) => r.json())
      .then((data: AiStatusResponse) => {
        if (data?.ok) setAiStatus(data);
      })
      .catch(() => {});

    fetch('/api/admin/me')
      .then((r) => r.json())
      .then((res) => {
        if (res?.authenticated) {
          setIsAdminLoggedIn(true);
          const count = Number(res.unreadNotifications || 0);
          prevUnreadRef.current = count;
          setAdminUnreadCount(count);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isAdminLoggedIn) return;
    let active = true;
    const poll = () => {
      fetch('/api/admin/notifications')
        .then((r) => r.json())
        .then((res) => {
          if (!active || !res?.ok) return;
          const next = Number(res.unreadCount || 0);
          if (prevUnreadRef.current !== null && next > prevUnreadRef.current) {
            playAdminNotifChime();
            showToast(`Có ${next} thông báo đơn hàng / tin nhắn mới!`);
          }
          prevUnreadRef.current = next;
          setAdminUnreadCount(next);
        })
        .catch(() => {});
    };
    const timer = window.setInterval(poll, 25_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [isAdminLoggedIn]);

  useEffect(() => {
    if (shopData.products.length === 0) return;
    const spParam = new URLSearchParams(window.location.search).get('sp');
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

  function handleInspectProduct(product: Product) {
    setInspectProduct(product);
    if (!product.isCustomPick) {
      setRecentIds((prev) => [product.id, ...prev.filter((id) => id !== product.id)].slice(0, 6));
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
      if (q) {
        const hay = `${p.name} ${p.shortDesc} ${p.description} ${(p.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (sortBy === 'price_asc') return [...list].sort((a, b) => a.price - b.price);
    if (sortBy === 'price_desc') return [...list].sort((a, b) => b.price - a.price);
    if (sortBy === 'name_asc') return [...list].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    return list;
  }, [shopData.products, activeCategory, budgetFilter, storeFilter, wishlistOnly, wishlistIds, searchQuery, sortBy]);

  const pickedIds = useMemo(
    () => new Set(inquiryItems.map((i) => i.product.id)),
    [inquiryItems],
  );

  function togglePickProduct(product: Product) {
    setInquiryItems((prev) => {
      const exists = prev.some((i) => i.product.id === product.id);
      if (exists) {
        showToast(`Đã bỏ "${product.name}" khỏi danh sách hỏi`);
        return prev.filter((i) => i.product.id !== product.id);
      }
      showToast(`Đã thêm "${product.name}" vào danh sách hỏi qua IG`);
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
    showToast(`Đã thêm ${quantity} x ${product.name} vào danh sách hỏi qua IG`);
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
    const igTarget = shopData.shop.instagramHandle || shopData.shop.handle || 'rookie_club26';
    const msg = buildInstagramOrderMessage({
      items: [{ product, quantity }],
      shopName: shopData.shop.name,
      handle: igTarget,
    });
    fetch('/api/inquiries', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: '',
        message: msg,
        items: [{ id: product.id, name: product.name, quantity, price: product.price }],
        totalEstimate: product.price * quantity,
        source: product.isCustomPick ? 'custom_pick_dm' : 'product_card_dm',
      }),
    }).catch(() => {});
    const { copied, handle } = await openInstagramWithMessage(igTarget, msg);
    showToast(
      copied
        ? `Đã chép thông tin "${product.name}" & mở Instagram ${handle}!`
        : `Đang mở Instagram ${handle} để đặt "${product.name}"!`,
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
      `Chào ${shopData.shop.name} (${shopData.shop.handle || '@rookie_club26'}), mình muốn nhờ pick đồ Hàn Quốc (tên món / link / ảnh): ...\nNhờ shop kiểm tra hàng, gửi ảnh xác nhận và báo giá giúp mình nha!`,
    );
    setChatTab('zalo');
    setChatOpen(true);
    showToast('Đã mở khung gửi yêu cầu pick đồ Hàn qua Instagram!');
  }

  function handlePrefillQuickOrder(productSummary: string) {
    if (productSummary.trim()) {
      setOrderPrefillText(productSummary.trim());
    }
    const el = document.getElementById('dat-hang-nhanh');
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  return (
    <>
      <SeasonalCanvas season={resolvedSeason} enabled={true} />
      <SeasonalMusicPlayer season={resolvedSeason} />

      <Navbar
        shopName={shopData.shop.name}
        shopHandle={shopData.shop.handle}
        selectedCount={inquiryItems.length}
        adminUnreadCount={isAdminLoggedIn ? adminUnreadCount : null}
        onOpenAdminNotifications={() => {
          setAdminInitialTab('notifications');
          setSettingsOpen(true);
        }}
        onOpenZalo={() => {
          setChatTab('zalo');
          setChatOpen(true);
        }}
      />

      <main>
        <Hero
          shop={shopData.shop}
          resolvedSeason={resolvedSeason}
          onOpenAiChat={() => {
            setChatTab('ai');
            setChatOpen(true);
          }}
          onOpenCustomPick={handleOpenCustomPick}
        />

        <CatalogSection
          categories={shopData.categories}
          products={filteredProducts}
          recentProducts={recentProducts}
          activeCategory={activeCategory}
          budgetFilter={budgetFilter}
          storeFilter={storeFilter}
          sortBy={sortBy}
          wishlistOnly={wishlistOnly}
          wishlistCount={wishlistList.length}
          searchQuery={searchQuery}
          pickedIds={pickedIds}
          wishlistIds={wishlistIds}
          onCategoryChange={setActiveCategory}
          onBudgetChange={setBudgetFilter}
          onStoreFilterChange={setStoreFilter}
          onSortChange={setSortBy}
          onWishlistOnlyToggle={() => setWishlistOnly((v) => !v)}
          onSearchChange={setSearchQuery}
          onInspectProduct={handleInspectProduct}
          onQuickZalo={(p) => handleQuickZalo(p, 1)}
          onTogglePick={togglePickProduct}
          onToggleWishlist={handleToggleWishlist}
        />

        <AiGiftStudio
          shopName={shopData.shop.name}
          aiStatus={aiStatus}
          onSendComboToZalo={handleSendComboToZalo}
          onPrefillOrderForm={handlePrefillQuickOrder}
          onInspectProduct={handleInspectProduct}
        />

        <QuickOrderForm
          shop={shopData.shop}
          products={shopData.products}
          inquiryItems={inquiryItems}
          prefillProductText={orderPrefillText}
          onToast={showToast}
        />

        <TrustHighlightsSection shopName={shopData.shop.name} />

        <HowToBuyAndFaq
          shopName={shopData.shop.name}
          onOpenCustomPick={handleOpenCustomPick}
        />
      </main>

      <footer className="footer">
        <div className="container footer-inner">
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <img
              src="/images/ain-logo.jpg?v=ad2"
              alt="AIN Seoul Studio"
              className="footer-logo-img"
            />
            <span>
              <strong>{shopData.shop.name} · Seoul Studio</strong> ({shopData.shop.handle || '@rookie_club26'}) ·{' '}
              {shopData.shop.hours} · Instagram {shopData.shop.handle || '@rookie_club26'}
            </span>
          </div>

          <button
            type="button"
            onClick={() => {
              setAdminInitialTab('products');
              setSettingsOpen(true);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: '8px',
              border: '1px solid var(--border-soft)',
              background: '#ffffff',
              color: 'var(--ink-muted)',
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

      <FloatingChatZalo
        open={chatOpen}
        activeTab={chatTab}
        shop={shopData.shop}
        products={shopData.products}
        aiStatus={aiStatus}
        inquiryItems={inquiryItems}
        draftNote={draftNote}
        onOpenChange={setChatOpen}
        onTabChange={setChatTab}
        onDraftNoteChange={setDraftNote}
        onUpdateQty={updateInquiryQty}
        onRemoveItem={removeInquiryItem}
        onClearItems={() => setInquiryItems([])}
        onInspectProduct={handleInspectProduct}
        onGoToQuickOrder={handlePrefillQuickOrder}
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
        shop={shopData.shop}
        products={shopData.products}
        categories={shopData.categories}
        initialTab={adminInitialTab}
        onClose={() => setSettingsOpen(false)}
        onSaved={(updated) => {
          setShopData((prev) => ({ ...prev, shop: updated }));
          showToast(`Đã cập nhật cài đặt shop: ${updated.handle || '@rookie_club26'}`);
        }}
        onCatalogRefresh={reloadCatalog}
        onAdminAuthChange={(loggedIn) => {
          setIsAdminLoggedIn(loggedIn);
          if (!loggedIn) {
            prevUnreadRef.current = 0;
            setAdminUnreadCount(0);
          }
        }}
        onUnreadChange={(count) => {
          prevUnreadRef.current = count;
          setAdminUnreadCount(count);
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
