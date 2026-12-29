import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Gift,
  GitCompare,
  Heart,
  Info,
  Instagram,
  Plus,
  Search,
  Share2,
  SlidersHorizontal,
  Store,
  X,
} from 'lucide-react';
import type { CategoryItem, Product, StoreId } from '../types';
import {
  formatPriceRangeOrFixed,
  getPriceNoteLabel,
  isFixedPrice,
} from '../utils/instagram';
import { getStoreMeta, PRESET_STORES } from '../utils/stores';
import { getProductStockDisplay } from '../utils/productSpecs';
import { launchFlyToBag } from '../utils/liquidGlass';

const PAGE_SIZE = 9;

export type BudgetFilter = 'all' | 'under200' | '200to400' | 'over400';
export type SortOption = 'featured' | 'views_desc' | 'price_asc' | 'price_desc' | 'name_asc';
export type StoreFilter = 'all' | StoreId;

interface CatalogSectionProps {
  shopHandle?: string;
  categories: CategoryItem[];
  products: Product[];
  allProducts?: Product[];
  recentProducts: Product[];
  activeCategory: string;
  budgetFilter: BudgetFilter;
  storeFilter: StoreFilter;
  sortBy: SortOption;
  wishlistOnly: boolean;
  inStockOnly?: boolean;
  wishlistCount: number;
  searchQuery: string;
  pickedIds: Set<string>;
  wishlistIds: Set<string>;
  onCategoryChange: (cat: string) => void;
  onBudgetChange: (b: BudgetFilter) => void;
  onStoreFilterChange: (s: StoreFilter) => void;
  onSortChange: (s: SortOption) => void;
  onWishlistOnlyToggle: () => void;
  onInStockOnlyToggle?: () => void;
  onSearchChange: (q: string) => void;
  onInspectProduct: (product: Product) => void;
  onQuickZalo: (product: Product) => void;
  onTogglePick: (product: Product) => void;
  onToggleWishlist: (product: Product) => void;
  onShareWishlist?: () => void;
  onOpenGreetingCard?: () => void;
  onOpenSpotlight?: () => void;
}

const CATEGORY_NAMES: Record<string, string> = {
  snack: 'Đồ ăn vặt',
  cosmetic: 'Mỹ phẩm',
  decor: 'Đồ trang trí',
  souvenir: 'Đồ lưu niệm',
  fashion: 'Quần áo',
  other: 'Khác',
};

const BUDGET_OPTIONS: Array<{ id: BudgetFilter; label: string }> = [
  { id: 'all', label: 'Mọi mức giá' },
  { id: 'under200', label: 'Dưới 200k' },
  { id: '200to400', label: '200k – 400k' },
  { id: 'over400', label: 'Trên 400k' },
];

function formatPriceRange(product: Product): string {
  return formatPriceRangeOrFixed(product.price, product.priceMin, product.priceMax);
}

interface SlideOption {
  id: string;
  label: string;
  count?: number;
}

interface LiquidSlideListProps {
  items: SlideOption[];
  activeId: string;
  onSelect: (id: string) => void;
  ariaLabel: string;
  role?: string;
  itemRole?: string;
}

/**
 * macOS Tahoe 26 Finder-style vertical list with physical GPU-sliding
 * active Ruby Liquid Glass lens + frosted hover lens.
 */
function LiquidSlideList({
  items,
  activeId,
  onSelect,
  ariaLabel,
  role,
  itemRole,
}: LiquidSlideListProps) {
  const listRef = useRef<HTMLDivElement | null>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const [activeRect, setActiveRect] = useState<{ y: number; x: number; w: number; h: number; ready: boolean }>({
    y: 0,
    x: 0,
    w: 0,
    h: 0,
    ready: false,
  });
  const [hoverRect, setHoverRect] = useState<{ y: number; x: number; w: number; h: number; visible: boolean }>({
    y: 0,
    x: 0,
    w: 0,
    h: 0,
    visible: false,
  });

  const measureActive = () => {
    const btn = btnRefs.current[activeId];
    if (!btn) return;
    setActiveRect({
      y: btn.offsetTop,
      x: btn.offsetLeft,
      w: btn.offsetWidth,
      h: btn.offsetHeight,
      ready: true,
    });
  };

  useLayoutEffect(() => {
    measureActive();
  }, [activeId, items.length]);

  useEffect(() => {
    const onResize = () => measureActive();
    window.addEventListener('resize', onResize);
    const ro = listRef.current && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => measureActive())
      : null;
    if (ro && listRef.current) ro.observe(listRef.current);
    return () => {
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
    };
  }, [activeId, items.length]);

  return (
    <div
      ref={listRef}
      className="flagship-rail-list macos-slide-list"
      role={role}
      aria-label={ariaLabel}
      onMouseLeave={() => setHoverRect((r) => ({ ...r, visible: false }))}
    >
      <span
        className={`macos-rail-hover-lens ${hoverRect.visible ? 'is-visible' : ''}`}
        aria-hidden="true"
        style={{
          transform: `translate3d(${hoverRect.x}px, ${hoverRect.y}px, 0)`,
          width: `${hoverRect.w}px`,
          height: `${hoverRect.h}px`,
        }}
      />
      {activeRect.ready && (
        <span
          className="macos-rail-active-lens"
          aria-hidden="true"
          style={{
            transform: `translate3d(${activeRect.x}px, ${activeRect.y}px, 0)`,
            width: `${activeRect.w}px`,
            height: `${activeRect.h}px`,
          }}
        />
      )}
      {items.map((item) => {
        const isActive = item.id === activeId;
        return (
          <button
            key={item.id}
            ref={(el) => {
              btnRefs.current[item.id] = el;
            }}
            type="button"
            role={itemRole}
            aria-selected={itemRole === 'tab' ? isActive : undefined}
            className={`flagship-rail-item ${isActive ? 'is-active' : ''}`}
            onMouseEnter={(e) => {
              const t = e.currentTarget;
              setHoverRect({
                y: t.offsetTop,
                x: t.offsetLeft,
                w: t.offsetWidth,
                h: t.offsetHeight,
                visible: true,
              });
            }}
            onClick={() => onSelect(item.id)}
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span className="flagship-rail-count">{item.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

export function CatalogSection({
  shopHandle = '@ain2026_',
  categories,
  products,
  allProducts,
  recentProducts,
  activeCategory,
  budgetFilter,
  storeFilter,
  sortBy,
  wishlistOnly,
  inStockOnly = false,
  wishlistCount,
  searchQuery,
  pickedIds,
  wishlistIds,
  onCategoryChange,
  onBudgetChange,
  onStoreFilterChange,
  onSortChange,
  onWishlistOnlyToggle,
  onInStockOnlyToggle,
  onSearchChange,
  onInspectProduct,
  onQuickZalo,
  onTogglePick,
  onToggleWishlist,
  onShareWishlist,
  onOpenGreetingCard,
  onOpenSpotlight,
}: CatalogSectionProps) {
  const [currentPage, setCurrentPage] = useState(1);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase() || '';
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const compareProducts = (allProducts || products).filter((p) => compareIds.includes(p.id));

  function toggleCompareProduct(productId: string) {
    setCompareIds((prev) => {
      if (prev.includes(productId)) return prev.filter((id) => id !== productId);
      if (prev.length >= 3) {
        return [...prev.slice(1), productId];
      }
      return [...prev, productId];
    });
  }

  useEffect(() => {
    setCurrentPage(1);
  }, [activeCategory, budgetFilter, storeFilter, sortBy, wishlistOnly, inStockOnly, searchQuery, products.length]);

  const totalPages = Math.max(1, Math.ceil(products.length / PAGE_SIZE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = (safePage - 1) * PAGE_SIZE;
  const visibleProducts = products.slice(startIdx, startIdx + PAGE_SIZE);

  function goToPage(page: number) {
    const next = Math.max(1, Math.min(totalPages, page));
    setCurrentPage(next);
  }

  const hasActiveFilter =
    activeCategory !== 'all' ||
    budgetFilter !== 'all' ||
    storeFilter !== 'all' ||
    wishlistOnly ||
    inStockOnly ||
    searchQuery.trim().length > 0;

  const extraFilterCount =
    (budgetFilter !== 'all' ? 1 : 0) +
    (storeFilter !== 'all' ? 1 : 0) +
    (sortBy !== 'featured' ? 1 : 0) +
    (wishlistOnly ? 1 : 0) +
    (inStockOnly ? 1 : 0);

  function resetAllFilters() {
    onCategoryChange('all');
    onBudgetChange('all');
    onStoreFilterChange('all');
    if (wishlistOnly) onWishlistOnlyToggle();
    if (inStockOnly && onInStockOnlyToggle) onInStockOnlyToggle();
    onSearchChange('');
  }

  return (
    <section id="san-pham" className="section flagship-catalog-section">
      <div className="container">
        <div className="macos-finder-window liquid-glass">
          {/* Authentic macOS Tahoe Finder Unified Toolbar */}
          <div className="macos-finder-toolbar">
            <div className="macos-finder-toolbar-left">
              <h2 className="flagship-catalog-title macos-finder-title">
                Góc nhỏ Seoul dành riêng cho bạn
              </h2>
            </div>

            <div className="macos-finder-toolbar-right">
              <span className="flagship-count-label">
                {products.length} / {(allProducts || products).length} sản phẩm
              </span>
              {hasActiveFilter && (
                <button type="button" className="flagship-reset-btn" onClick={resetAllFilters}>
                  <X size={13} />
                  <span>Xóa bộ lọc</span>
                </button>
              )}
              {onOpenSpotlight && (
                <button
                  type="button"
                  className="macos-finder-spotlight-btn"
                  onClick={onOpenSpotlight}
                  title="Tìm kiếm nhanh Spotlight (⌘K)"
                >
                  <Search size={13} />
                  <span>Tìm nhanh</span>
                  <kbd>⌘K</kbd>
                </button>
              )}
            </div>
          </div>

          <p className="macos-finder-subtitle">
            Từng món xinh được AIN tuyển chọn tại store Hàn — cho vào túi tham khảo hoặc nhắn thẳng <strong>{shopHandle}</strong> để tụi mình tư vấn &amp; gói quà miễn phí nhé.
          </p>

          {/* Compact Mobile Search + Collapsible Filter Bar + Horizontal Categories */}
          <div className="mobile-catalog-controls" aria-label="Tìm kiếm và lọc nhanh trên di động">
            <div className="mobile-filter-bar">
              <div className="mobile-search-box">
                <Search size={15} aria-hidden="true" />
                <input
                  type="search"
                  className="search-input"
                  placeholder="Tìm món xinh..."
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  aria-label="Tìm sản phẩm"
                />
                {searchQuery.trim().length > 0 && (
                  <button
                    type="button"
                    className="mobile-search-clear"
                    onClick={() => onSearchChange('')}
                    aria-label="Xóa từ khóa"
                  >
                    <X size={13} />
                  </button>
                )}
              </div>
              <button
                type="button"
                className={`mobile-filter-toggle ${mobileFiltersOpen || extraFilterCount > 0 ? 'is-active' : ''}`}
                aria-expanded={mobileFiltersOpen}
                aria-controls="mobile-filter-drawer"
                onClick={() => setMobileFiltersOpen((v) => !v)}
              >
                <SlidersHorizontal size={14} />
                <span>Bộ lọc</span>
                {extraFilterCount > 0 && <span className="mobile-filter-badge">{extraFilterCount}</span>}
                <ChevronDown
                  size={13}
                  className={`mobile-filter-chevron ${mobileFiltersOpen ? 'is-open' : ''}`}
                />
              </button>
            </div>

            <div className="mobile-cat-strip" role="tablist" aria-label="Danh mục sản phẩm">
              {categories.map((cat) => {
                const count =
                  cat.id === 'all'
                    ? (allProducts || products).length
                    : (allProducts || products).filter((p) => p.category === cat.id).length;
                const isActive = cat.id === activeCategory;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    className={`mobile-cat-pill ${isActive ? 'is-active' : ''}`}
                    onClick={() => onCategoryChange(cat.id)}
                  >
                    <span>{cat.label}</span>
                    <span className="mobile-cat-count">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flagship-catalog-layout">
            {/* Left Sticky macOS Vibrancy Sidebar (NO data-liquid so sticky & scroll never clip search input) */}
            <aside
              id="mobile-filter-drawer"
              className={`flagship-filter-rail ${mobileFiltersOpen ? 'is-mobile-open' : ''}`}
              aria-label="Bộ lọc sản phẩm"
            >
            <div className="flagship-rail-block flagship-desktop-filter-only">
              <div className="flagship-rail-search">
                <Search size={15} aria-hidden="true" />
                <input
                  ref={searchInputRef}
                  type="search"
                  className="search-input"
                  placeholder="Tìm món xinh... (phím /)"
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  aria-label="Tìm sản phẩm"
                />
              </div>
            </div>

            <div className="flagship-rail-block flagship-desktop-filter-only">
              <div className="flagship-rail-label">Danh mục</div>
              <LiquidSlideList
                role="tablist"
                itemRole="tab"
                ariaLabel="Danh mục sản phẩm"
                activeId={activeCategory}
                onSelect={onCategoryChange}
                items={categories.map((cat) => ({
                  id: cat.id,
                  label: cat.label,
                  count:
                    cat.id === 'all'
                      ? (allProducts || products).length
                      : (allProducts || products).filter((p) => p.category === cat.id).length,
                }))}
              />
            </div>

            <div className="flagship-rail-block">
              <div className="flagship-rail-label">Ngân sách</div>
              <LiquidSlideList
                ariaLabel="Lọc theo mức giá"
                activeId={budgetFilter}
                onSelect={(id) => onBudgetChange(id as BudgetFilter)}
                items={BUDGET_OPTIONS}
              />
            </div>

            <div className="flagship-rail-block">
              <div className="flagship-rail-label">Tùy chọn nhanh</div>
              <div className="flagship-rail-toggles">
                {onInStockOnlyToggle && (
                  <button
                    type="button"
                    className={`flagship-toggle-btn ${inStockOnly ? 'is-active' : ''}`}
                    onClick={onInStockOnlyToggle}
                    aria-pressed={inStockOnly}
                  >
                    <Check size={13} />
                    <span>Có sẵn giao ngay</span>
                  </button>
                )}
                <button
                  type="button"
                  className={`flagship-toggle-btn ${wishlistOnly ? 'is-active' : ''}`}
                  onClick={onWishlistOnlyToggle}
                  aria-pressed={wishlistOnly}
                >
                  <Heart size={13} fill={wishlistOnly ? 'currentColor' : 'none'} />
                  <span>Yêu thích ({wishlistCount})</span>
                </button>
                {wishlistCount > 0 && onShareWishlist && (
                  <button
                    type="button"
                    className="flagship-toggle-btn"
                    onClick={onShareWishlist}
                  >
                    <Share2 size={13} />
                    <span>Chia sẻ Wishlist</span>
                  </button>
                )}
              </div>
            </div>

            <div className="flagship-rail-block">
              <div className="flagship-rail-label">Cửa hàng &amp; Sắp xếp</div>
              <div className="flagship-rail-selects">
                <select
                  className="catalog-select"
                  aria-label="Lọc theo cửa hàng Hàn Quốc"
                  value={storeFilter}
                  onChange={(e) => onStoreFilterChange(e.target.value as StoreFilter)}
                >
                  <option value="all">Tất cả cửa hàng Hàn</option>
                  {Object.entries(PRESET_STORES).map(([sid, meta]) => (
                    <option key={sid} value={sid}>
                      {meta.name}
                    </option>
                  ))}
                  {Array.from(
                    new Set(
                      (allProducts || products)
                        .flatMap((p) => (Array.isArray(p.stores) ? p.stores : []))
                        .filter((sid) => sid && !PRESET_STORES[sid.toLowerCase()]),
                    ),
                  ).map((customSid) => (
                    <option key={customSid} value={customSid}>
                      {customSid}
                    </option>
                  ))}
                </select>

                <select
                  className="catalog-select"
                  aria-label="Sắp xếp sản phẩm"
                  value={sortBy}
                  onChange={(e) => onSortChange(e.target.value as SortOption)}
                >
                  <option value="featured">Sắp xếp: Nổi bật</option>
                  <option value="views_desc">Xem nhiều nhất</option>
                  <option value="price_asc">Giá: Thấp → Cao</option>
                  <option value="price_desc">Giá: Cao → Thấp</option>
                  <option value="name_asc">Tên A → Z</option>
                </select>
              </div>
            </div>

            {onOpenGreetingCard && (
              <button
                type="button"
                className="macos-rail-gift-btn"
                onClick={onOpenGreetingCard}
              >
                <Gift size={14} />
                <span>Thiết kế thiệp miễn phí</span>
              </button>
            )}

            <div className="flagship-rail-legal" role="note">
              <Info size={13} />
              <span>
                Dịch vụ mua hộ &amp; vận chuyển trung gian theo yêu cầu — không phải cửa hàng phân phối chính thức.
              </span>
            </div>
          </aside>

          {/* Right Product Gallery Column */}
          <div className="flagship-gallery-col">

        {products.length === 0 ? (
          <div
            style={{
              background: 'var(--surface-cloud)',
              border: '1px solid var(--border-soft)',
              borderRadius: '16px',
              padding: '36px 20px',
              textAlign: 'center',
              color: 'var(--ink-muted)',
            }}
          >
            Chưa thấy món nào khớp bộ lọc này. Bạn thử đổi danh mục hoặc xóa từ khóa tìm kiếm nhé!
          </div>
        ) : (
          <div className="product-grid">
            {visibleProducts.map((product) => {
              const isPicked = pickedIds.has(product.id);
              const isWishlisted = wishlistIds.has(product.id);
              const isCompared = compareIds.includes(product.id);
              const storeIds: StoreId[] = Array.isArray(product.stores) ? product.stores : [];
              const stockMeta = getProductStockDisplay(product);
              const photoFlag = product.isRealPhoto ?? 0;
              const variantsCount = Array.isArray(product.variants) ? product.variants.length : 0;
              const altImg = Array.isArray(product.images)
                ? product.images.find((u) => u && u !== product.image)
                : undefined;

              return (
                <article
                  key={product.id}
                  className={`product-card ${stockMeta.isOutOfStock ? 'is-out-of-stock' : ''}`}
                  data-liquid=""
                  data-tilt="soft"
                  data-reveal=""
                >
                  <div className="product-card-media">
                    <button
                      type="button"
                      className="product-thumb-btn"
                      onClick={() => onInspectProduct(product)}
                      aria-label={`Xem chi tiết ${product.name}`}
                    >
                      <div className="product-thumb-frame">
                        <img src={product.image} alt={product.name} loading="lazy" />
                        {altImg && (
                          <img
                            src={altImg}
                            alt=""
                            aria-hidden="true"
                            loading="lazy"
                            className="product-thumb-alt"
                          />
                        )}
                        {stockMeta.isOutOfStock && (
                          <span className="product-soldout-ribbon">Hết hàng</span>
                        )}
                        {photoFlag === 1 ? (
                          <span className="illus-caption-tag is-real-photo">
                            <Camera size={11} /> Ảnh thực tế từ AIN
                          </span>
                        ) : photoFlag === 0 ? (
                          <span className="illus-caption-tag">✨ Ảnh mang tính minh họa</span>
                        ) : null}
                      </div>
                      {product.badge && <span className="product-badge">{product.badge}</span>}
                    </button>
                    <button
                      type="button"
                      className={`wishlist-heart-btn ${isWishlisted ? 'active' : ''}`}
                      onClick={() => onToggleWishlist(product)}
                      aria-label={isWishlisted ? `Bỏ yêu thích ${product.name}` : `Lưu yêu thích ${product.name}`}
                      aria-pressed={isWishlisted}
                      title={isWishlisted ? 'Bỏ yêu thích' : 'Lưu vào Yêu thích'}
                    >
                      <Heart size={15} fill={isWishlisted ? 'currentColor' : 'none'} />
                    </button>
                  </div>

                  <div className="product-body">
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
                      <span className={`product-cat-label ${product.category}`}>
                        {CATEGORY_NAMES[product.category] || product.category}
                      </span>
                      <span className={`stock-status-pill ${stockMeta.cls}`}>{stockMeta.label}</span>
                    </div>

                    <button
                      type="button"
                      className="product-name-btn"
                      onClick={() => onInspectProduct(product)}
                    >
                      {product.name}
                    </button>

                    {variantsCount > 0 && (
                      <div className="variant-count-chip">
                        Có {variantsCount} phân loại ({product.variants!.slice(0, 3).map((v) => v.label).join(', ')}
                        {variantsCount > 3 ? '...' : ''})
                      </div>
                    )}

                    <p className="product-short">{product.shortDesc}</p>

                    {(product.dimensions || product.shelfLife) && (
                      <div className="product-spec-mini-row">
                        {product.dimensions && (
                          <span className="product-spec-mini-pill">Size: {product.dimensions}</span>
                        )}
                        {product.shelfLife && (
                          <span className="product-spec-mini-pill">HSD: {product.shelfLife}</span>
                        )}
                      </div>
                    )}

                    <div className="product-price-block">
                      <div className="product-price-row">
                        <span className="product-price-range">{formatPriceRange(product)}</span>
                        <span className="product-unit">/ {product.unit}</span>
                      </div>
                      <span
                        className={`product-price-note ${
                          isFixedPrice(product.price, product.priceMin, product.priceMax) ? 'is-fixed' : ''
                        }`}
                      >
                        {getPriceNoteLabel(product.price, product.priceMin, product.priceMax)}
                      </span>
                    </div>

                    {storeIds.length > 0 && (
                      <div className="product-stores-row" aria-label="Nơi mua hộ tại Hàn Quốc">
                        <span className="stores-label">
                          <Store size={12} />
                          <span>Mua hộ tại:</span>
                        </span>
                        {storeIds.map((sid) => {
                          const meta = getStoreMeta(sid);
                          return (
                            <span
                              key={sid}
                              className="store-badge"
                              style={{
                                backgroundColor: meta.bg,
                                color: meta.color,
                                borderColor: meta.border,
                              }}
                            >
                              <span
                                className="store-logo-dot"
                                style={{ backgroundColor: meta.dot }}
                                aria-hidden="true"
                              >
                                {meta.shortMark}
                              </span>
                              <span>{meta.name}</span>
                            </span>
                          );
                        })}
                      </div>
                    )}

                    <div className="product-actions">
                      <button
                        type="button"
                        className="btn-zalo-card"
                        onClick={() => onQuickZalo(product)}
                      >
                        <Instagram size={15} />
                        <span>{stockMeta.isOutOfStock ? 'Hỏi đợt về' : 'Mua qua IG'}</span>
                      </button>

                      <button
                        type="button"
                        className={`btn-pick-card ${isPicked ? 'picked' : ''}`}
                        onClick={(e) => {
                          if (!isPicked) launchFlyToBag(e.currentTarget);
                          onTogglePick(product);
                        }}
                        disabled={stockMeta.isOutOfStock}
                        aria-pressed={isPicked}
                      >
                        {stockMeta.isOutOfStock ? (
                          <span>Hết hàng</span>
                        ) : (
                          <>
                            {isPicked ? <Check size={14} /> : <Plus size={14} />}
                            <span>{isPicked ? 'Đã chọn' : 'Chọn món'}</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        className={`btn-compare-card ${isCompared ? 'active' : ''}`}
                        onClick={() => toggleCompareProduct(product.id)}
                        title="So sánh tối đa 3 món cạnh nhau"
                        aria-pressed={isCompared}
                      >
                        <GitCompare size={14} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {products.length > PAGE_SIZE && (
          <div className="catalog-pagination-bar">
            <span className="pagination-info">
              Đang xem {startIdx + 1}–{Math.min(startIdx + visibleProducts.length, products.length)} /{' '}
              {products.length} món
            </span>
            <nav className="pagination-pages" aria-label="Phân trang sản phẩm">
              <button
                type="button"
                className="page-num-btn"
                onClick={() => goToPage(safePage - 1)}
                disabled={safePage <= 1}
                aria-label="Trang trước"
              >
                <ChevronLeft size={14} />
              </button>
              {Array.from({ length: totalPages }, (_, idx) => idx + 1).map((pageNum) => (
                <button
                  key={pageNum}
                  type="button"
                  className={`page-num-btn ${pageNum === safePage ? 'active' : ''}`}
                  onClick={() => goToPage(pageNum)}
                  aria-current={pageNum === safePage ? 'page' : undefined}
                >
                  {pageNum}
                </button>
              ))}
              <button
                type="button"
                className="page-num-btn"
                onClick={() => goToPage(safePage + 1)}
                disabled={safePage >= totalPages}
                aria-label="Trang sau"
              >
                <ChevronRight size={14} />
              </button>
            </nav>
          </div>
        )}

        {recentProducts.length > 0 && (
          <div className="recent-viewed-strip" aria-label="Sản phẩm bạn vừa xem">
            <div className="recent-viewed-head">
              <Clock size={14} />
              <span>Sản phẩm bạn vừa xem</span>
            </div>
            <div className="recent-viewed-list">
              {recentProducts.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="recent-viewed-chip"
                  onClick={() => onInspectProduct(item)}
                >
                  <img src={item.image} alt={item.name} />
                  <div>
                    <div className="recent-viewed-name">{item.name}</div>
                    <div className="recent-viewed-price">{formatPriceRange(item)}</div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        {compareProducts.length > 0 && (
          <div className="compare-float-bar" role="region" aria-label="Thanh so sánh sản phẩm">
            <div className="compare-float-items">
              <GitCompare size={15} style={{ color: 'var(--ain-burgundy)' }} />
              <strong>Đang so sánh ({compareProducts.length}/3):</strong>
              {compareProducts.map((cp) => (
                <span key={cp.id} className="compare-chip-mini">
                  {cp.name}
                  <button type="button" onClick={() => toggleCompareProduct(cp.id)} aria-label={`Bỏ ${cp.name}`}>
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="btn-pick-card"
                style={{ padding: '6px 10px', fontSize: '12px' }}
                onClick={() => setCompareIds([])}
              >
                Xoá
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ padding: '7px 14px', fontSize: '12.5px' }}
                disabled={compareProducts.length < 2}
                onClick={() => setCompareOpen(true)}
              >
                So sánh ngay
              </button>
            </div>
          </div>
        )}

        {compareOpen && compareProducts.length >= 2 && (
          <div
            className="modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Bảng so sánh sản phẩm"
            onClick={(e) => {
              if (e.target === e.currentTarget) setCompareOpen(false);
            }}
          >
            <div className="modal-card compare-modal-card">
              <button type="button" className="modal-close" onClick={() => setCompareOpen(false)} aria-label="Đóng">
                <X size={18} />
              </button>
              <h3 style={{ margin: '0 0 14px', paddingRight: '36px', fontFamily: 'var(--font-display)', color: 'var(--ain-burgundy)' }}>
                So sánh chi tiết ({compareProducts.length} sản phẩm)
              </h3>
              <div className="compare-table-wrap">
                <table className="compare-table">
                  <thead>
                    <tr>
                      <th>Tiêu chí</th>
                      {compareProducts.map((cp) => (
                        <th key={cp.id}>
                          <img src={cp.image} alt={cp.name} />
                          <div>{cp.name}</div>
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><strong>Giá</strong></td>
                      {compareProducts.map((cp) => (
                        <td key={cp.id}>
                          <strong>{formatPriceRange(cp)}</strong> / {cp.unit}
                          <div style={{ fontSize: '11px', color: 'var(--ink-muted)' }}>
                            {getPriceNoteLabel(cp.price, cp.priceMin, cp.priceMax)}
                          </div>
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td><strong>Trạng thái</strong></td>
                      {compareProducts.map((cp) => (
                        <td key={cp.id}>{getProductStockDisplay(cp).label}</td>
                      ))}
                    </tr>
                    <tr>
                      <td><strong>Mua hộ tại</strong></td>
                      {compareProducts.map((cp) => (
                        <td key={cp.id}>
                          {(cp.stores || []).map((sid) => getStoreMeta(sid).name).join(', ') || 'Store chính hãng Hàn'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td><strong>Mô tả nhanh</strong></td>
                      {compareProducts.map((cp) => (
                        <td key={cp.id}>{cp.shortDesc}</td>
                      ))}
                    </tr>
                    <tr>
                      <td><strong>Thao tác</strong></td>
                      {compareProducts.map((cp) => (
                        <td key={cp.id}>
                          <button
                            type="button"
                            className="btn-zalo-card"
                            style={{ width: '100%', justifyContent: 'center', fontSize: '12px' }}
                            onClick={() => {
                              setCompareOpen(false);
                              onQuickZalo(cp);
                            }}
                          >
                            <Instagram size={13} />
                            <span>Đặt món này</span>
                          </button>
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
        </div>
        {/* End flagship-gallery-col */}
        </div>
        {/* End flagship-catalog-layout */}
        </div>
        {/* End macos-finder-window */}
      </div>
    </section>
  );
}
