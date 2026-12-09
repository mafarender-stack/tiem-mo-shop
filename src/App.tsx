import { useEffect, useMemo, useState } from 'react';
import { Settings } from 'lucide-react';
import { AiGiftStudio } from './components/AiGiftStudio';
import { CatalogSection, type BudgetFilter } from './components/CatalogSection';
import { FloatingChatZalo, type ChatTab } from './components/FloatingChatZalo';
import { Hero } from './components/Hero';
import { Navbar } from './components/Navbar';
import { OwnerSettingsModal } from './components/OwnerSettingsModal';
import { ProductModal } from './components/ProductModal';
import type {
  AiStatusResponse,
  InquiryItem,
  Product,
  ShopData,
  ShopInfo,
} from './types';
import { buildZaloOrderMessage, openZaloWithMessage } from './utils/zalo';

const DEFAULT_SHOP: ShopInfo = {
  name: 'Tiệm Mơ',
  tagline: 'Góc nhỏ đồ lưu niệm, hoa quả tươi & trang sức xinh',
  zaloPhone: '0900000000',
  zaloDisplay: '0900 000 000',
  hours: '08:30 – 21:30 mỗi ngày',
  location: 'Giao nhanh nội thành & gói quà theo yêu cầu',
  greeting: 'Chào bạn! Mình muốn hỏi mua đồ xinh tại Tiệm Mơ nhé.',
};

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
      showToast(`Đã thêm "${product.name}" vào danh sách hỏi Zalo`);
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
    showToast(`Đã thêm ${quantity} x ${product.name} vào danh sách hỏi Zalo`);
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
    const msg = buildZaloOrderMessage({
      items: [{ product, quantity }],
      shopName: shopData.shop.name,
    });
    const { copied } = await openZaloWithMessage(shopData.shop.zaloPhone, msg);
    showToast(
      copied
        ? `Đã chép thông tin "${product.name}" và mở Zalo!`
        : `Đang mở Zalo để đặt "${product.name}"!`,
    );
  }

  function handleSendComboToZalo(products: Product[], draftMessage: string) {
    setInquiryItems(products.map((product) => ({ product, quantity: 1 })));
    setDraftNote(draftMessage);
    setChatTab('zalo');
    setChatOpen(true);
    showToast('Đã chuẩn bị sẵn combo quà trong khung gửi Zalo!');
  }

  return (
    <>
      <Navbar
        shopName={shopData.shop.name}
        selectedCount={inquiryItems.length}
        onOpenZalo={() => {
          setChatTab('zalo');
          setChatOpen(true);
        }}
      />

      <main>
        <Hero
          shop={shopData.shop}
          onOpenAiChat={() => {
            setChatTab('ai');
            setChatOpen(true);
          }}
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

        <section id="cach-dat" className="section">
          <div className="container">
            <div className="section-head">
              <div>
                <h2 className="section-title">Mua đồ tại {shopData.shop.name} thật nhẹ nhàng</h2>
                <p className="section-desc">
                  Web chỉ trưng bày sản phẩm và mệnh giá rõ ràng, mọi đơn hàng đều được chốt trực
                  tiếp qua Zalo để bạn xem ảnh thật trước khi gửi.
                </p>
              </div>
            </div>

            <div className="steps-strip">
              <div className="step-card">
                <div className="step-badge">1</div>
                <h3>Xem giá &amp; chọn món ưng</h3>
                <p>
                  Lọc theo đồ lưu niệm, hoa quả tươi, trang sức hoặc nhờ Bé Mơ AI phối sẵn một hộp
                  quà vừa túi tiền.
                </p>
              </div>

              <div className="step-card">
                <div className="step-badge">2</div>
                <h3>Gửi thẳng qua khung chat Zalo</h3>
                <p>
                  Bấm “Mua qua Zalo” hoặc mở ô chat bên góc phải, tin nhắn kèm tên món và giá sẽ tự
                  soạn gọn gàng.
                </p>
              </div>

              <div className="step-card">
                <div className="step-badge">3</div>
                <h3>Nhận ảnh thật &amp; gói quà xinh</h3>
                <p>
                  Tiệm kiểm tra hàng tươi mới, chụp ảnh xác nhận rồi gói nơ kèm thiệp viết tay gửi
                  tới bạn.
                </p>
              </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="footer">
        <div className="container footer-inner">
          <div>
            <strong>{shopData.shop.name}</strong> · {shopData.shop.hours} · Zalo{' '}
            {shopData.shop.zaloDisplay}
          </div>

          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              padding: '7px 12px',
              borderRadius: '999px',
              border: '1px solid var(--border-soft)',
              background: '#ffffff',
              color: 'var(--ink-muted)',
              fontSize: '12.5px',
            }}
          >
            <Settings size={13} />
            <span>Cài đặt Zalo shop</span>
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
          showToast(`Đã cập nhật Zalo nhận đơn: ${updated.zaloDisplay}`);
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
