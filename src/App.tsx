import { useEffect, useMemo, useState } from 'react';
import { Settings } from 'lucide-react';
import { AiGiftStudio } from './components/AiGiftStudio';
import { CatalogSection, type BudgetFilter } from './components/CatalogSection';
import { FloatingChatZalo, type ChatTab } from './components/FloatingChatZalo';
import { Hero } from './components/Hero';
import { HowToBuyAndFaq } from './components/HowToBuyAndFaq';
import { Navbar } from './components/Navbar';
import { OwnerSettingsModal } from './components/OwnerSettingsModal';
import { ProductModal } from './components/ProductModal';
import { SeasonalCanvas } from './components/SeasonalCanvas';
import { SeasonalDecorOverlay } from './components/SeasonalDecorOverlay';
import { SeasonalMusicPlayer } from './components/SeasonalMusicPlayer';
import type {
  AiStatusResponse,
  InquiryItem,
  Product,
  SeasonId,
  SeasonMode,
  ShopData,
  ShopInfo,
} from './types';
import { getAutoSeason, SEASON_META } from './utils/seasonalTheme';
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

const VALID_SEASONS: SeasonId[] = ['christmas', 'new_year', 'spring', 'summer', 'autumn'];

export function App() {
  const [shopData, setShopData] = useState<ShopData>({
    shop: DEFAULT_SHOP,
    categories: [],
    products: [],
  });
  const [aiStatus, setAiStatus] = useState<AiStatusResponse | null>(null);

  const [activeCategory, setActiveCategory] = useState('all');
  const [budgetFilter, setBudgetFilter] = useState<BudgetFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  const [inquiryItems, setInquiryItems] = useState<InquiryItem[]>([]);
  const [inspectProduct, setInspectProduct] = useState<Product | null>(null);

  const [chatOpen, setChatOpen] = useState(false);
  const [chatTab, setChatTab] = useState<ChatTab>('zalo');
  const [draftNote, setDraftNote] = useState('');

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  const [seasonMode, setSeasonMode] = useState<SeasonMode>(() => {
    try {
      const saved = localStorage.getItem('ain_season_mode');
      if (saved === 'auto' || (saved && VALID_SEASONS.includes(saved as SeasonId))) {
        return saved as SeasonMode;
      }
    } catch {
      // ignore storage access issues
    }
    return 'auto';
  });

  const [effectsEnabled, setEffectsEnabled] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('ain_season_effects');
      if (saved === 'false') return false;
    } catch {
      // ignore
    }
    return true;
  });

  const resolvedSeason: SeasonId = useMemo(
    () => (seasonMode === 'auto' ? getAutoSeason() : seasonMode),
    [seasonMode],
  );

  useEffect(() => {
    document.documentElement.dataset.season = resolvedSeason;
  }, [resolvedSeason]);

  function handleSeasonModeChange(mode: SeasonMode) {
    setSeasonMode(mode);
    try {
      localStorage.setItem('ain_season_mode', mode);
    } catch {
      // ignore
    }
    if (mode === 'auto') {
      const autoS = getAutoSeason();
      showToast(`Đã bật chế độ tự động theo mùa (${SEASON_META[autoS].shortLabel})`);
    } else {
      showToast(`Đang xem hiệu ứng ${SEASON_META[mode].name}`);
    }
  }

  function handleEffectsToggle(enabled: boolean) {
    setEffectsEnabled(enabled);
    try {
      localStorage.setItem('ain_season_effects', String(enabled));
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    fetch('/api/shop')
      .then((r) => r.json())
      .then((data: ShopData) => {
        if (data?.products) setShopData(data);
      })
      .catch(() => {});

    fetch('/api/ai/status')
      .then((r) => r.json())
      .then((data: AiStatusResponse) => {
        if (data?.ok) setAiStatus(data);
      })
      .catch(() => {});
  }, []);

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
    return shopData.products.filter((p) => {
      if (activeCategory !== 'all' && p.category !== activeCategory) return false;
      if (budgetFilter === 'under200' && p.price >= 200000) return false;
      if (budgetFilter === '200to400' && (p.price < 200000 || p.price > 400000)) return false;
      if (budgetFilter === 'over400' && p.price <= 400000) return false;
      if (q) {
        const hay = `${p.name} ${p.shortDesc} ${p.description} ${(p.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [shopData.products, activeCategory, budgetFilter, searchQuery]);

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

  return (
    <>
      <SeasonalCanvas season={resolvedSeason} enabled={effectsEnabled} />
      <SeasonalDecorOverlay season={resolvedSeason} enabled={effectsEnabled} />
      <SeasonalMusicPlayer season={resolvedSeason} />

      <Navbar
        shopName={shopData.shop.name}
        shopHandle={shopData.shop.handle}
        selectedCount={inquiryItems.length}
        seasonMode={seasonMode}
        resolvedSeason={resolvedSeason}
        effectsEnabled={effectsEnabled}
        onSeasonModeChange={handleSeasonModeChange}
        onEffectsToggle={handleEffectsToggle}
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
          activeCategory={activeCategory}
          budgetFilter={budgetFilter}
          searchQuery={searchQuery}
          pickedIds={pickedIds}
          onCategoryChange={setActiveCategory}
          onBudgetChange={setBudgetFilter}
          onSearchChange={setSearchQuery}
          onInspectProduct={setInspectProduct}
          onQuickZalo={(p) => handleQuickZalo(p, 1)}
          onTogglePick={togglePickProduct}
        />

        <AiGiftStudio
          shopName={shopData.shop.name}
          aiStatus={aiStatus}
          onSendComboToZalo={handleSendComboToZalo}
          onInspectProduct={setInspectProduct}
        />

        <HowToBuyAndFaq
          shopName={shopData.shop.name}
          onOpenCustomPick={handleOpenCustomPick}
        />
      </main>

      <footer className="footer">
        <div className="container footer-inner">
          <div>
            <strong>{shopData.shop.name}</strong> ({shopData.shop.handle || '@rookie_club26'}) ·{' '}
            {shopData.shop.hours} · Instagram {shopData.shop.handle || '@rookie_club26'}
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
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
            <Settings size={13} />
            <span>Cài đặt Instagram shop</span>
          </button>
        </div>
      </footer>

      <ProductModal
        product={inspectProduct}
        onClose={() => setInspectProduct(null)}
        onSendZalo={(p, qty) => {
          handleQuickZalo(p, qty);
          setInspectProduct(null);
        }}
        onAddToInquiry={addProductWithQty}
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
        onInspectProduct={setInspectProduct}
        onToast={showToast}
      />

      <OwnerSettingsModal
        open={settingsOpen}
        shop={shopData.shop}
        onClose={() => setSettingsOpen(false)}
        onSaved={(updated) => {
          setShopData((prev) => ({ ...prev, shop: updated }));
          showToast(`Đã cập nhật Instagram nhận đơn: ${updated.handle || '@rookie_club26'}`);
        }}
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
