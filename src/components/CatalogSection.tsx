import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  GitCompare,
  Heart,
  Info,
  Instagram,
  Plus,
  Search,
  Share2,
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

const PAGE_SIZE = 3;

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
}: CatalogSectionProps) {
  const [currentPage, setCurrentPage] = useState(1);
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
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

  return (
    <section id="san-pham" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <h2 className="section-title">Kệ đồ xinh hôm nay</h2>
            <p className="section-desc">
              Bấm vào từng món để xem chi tiết, chọn vào giỏ tham khảo hoặc nhắn thẳng sang Instagram{' '}
              {shopHandle} để chốt đơn nhanh.
            </p>
          </div>
          <span className="section-count-chip">{products.length} mẫu đang mở chọn</span>
        </div>

        <div className="catalog-controls">
          <div className="controls-row">
            <div className="pill-group" role="tablist" aria-label="Danh mục sản phẩm">
              {categories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={activeCategory === cat.id}
                  className={`pill-btn ${activeCategory === cat.id ? 'active' : ''}`}
                  onClick={() => onCategoryChange(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>

            <div className="search-box">
              <Search size={15} />
              <input
                ref={searchInputRef}
                type="search"
                className="search-input"
                placeholder="Tìm ăn vặt, son tint, cardigan... (gõ / để tìm nhanh)"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                aria-label="Tìm sản phẩm"
              />
            </div>
          </div>

          <div className="catalog-tools-row">
            <div className="pill-group" aria-label="Lọc theo mức giá">
              {BUDGET_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`pill-btn subtle ${budgetFilter === opt.id ? 'active' : ''}`}
                  onClick={() => onBudgetChange(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
              <button
                type="button"
                className={`pill-btn subtle wishlist-filter-pill ${wishlistOnly ? 'active' : ''}`}
                onClick={onWishlistOnlyToggle}
                aria-pressed={wishlistOnly}
              >
                <Heart size={13} fill={wishlistOnly ? 'currentColor' : 'none'} />
                <span>Yêu thích ({wishlistCount})</span>
              </button>
              {onInStockOnlyToggle && (
                <button
                  type="button"
                  className={`pill-btn subtle ${inStockOnly ? 'active' : ''}`}
                  onClick={onInStockOnlyToggle}
                  aria-pressed={inStockOnly}
                  title="Lọc nhanh các mẫu đang có sẵn giao ngay tại VN"
                >
                  <Check size={13} />
                  <span>Có sẵn giao ngay</span>
                </button>
              )}
              {wishlistCount > 0 && onShareWishlist && (
                <button
                  type="button"
                  className="pill-btn subtle"
                  onClick={onShareWishlist}
                  title="Tạo link chia sẻ danh sách Yêu thích (không lưu dữ liệu cá nhân)"
                >
                  <Share2 size={13} />
                  <span>Chia sẻ Wishlist</span>
                </button>
              )}
            </div>

            <div className="catalog-selects">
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
        </div>

        <div className="intermediary-notice-bar" role="note" aria-label="Thông báo dịch vụ mua hộ trung gian">
          <Info size={16} style={{ flexShrink: 0, color: 'var(--ain-burgundy)' }} />
          <span>
            <strong>Vai trò trung gian &amp; Miễn trừ trách nhiệm:</strong> Website chỉ cung cấp{' '}
            <strong>dịch vụ mua hộ và vận chuyển trung gian</strong> từ Hàn Quốc theo yêu cầu —{' '}
            <strong>không phải là cửa hàng phân phối chính thức</strong> hay đại lý ủy quyền của các thương hiệu hiển thị.
          </span>
        </div>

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

              return (
                <article
                  key={product.id}
                  className={`product-card ${stockMeta.isOutOfStock ? 'is-out-of-stock' : ''}`}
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
                        <span>{stockMeta.isOutOfStock ? 'Hỏi đợt về mới' : 'Mua qua Instagram'}</span>
                      </button>

                      <button
                        type="button"
                        className={`btn-pick-card ${isPicked ? 'picked' : ''}`}
                        onClick={() => onTogglePick(product)}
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
    </section>
  );
}
