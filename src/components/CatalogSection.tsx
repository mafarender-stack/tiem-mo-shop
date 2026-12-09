import { useEffect, useState } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Heart,
  Instagram,
  Plus,
  Search,
  Store,
} from 'lucide-react';
import type { CategoryItem, Product, StoreId } from '../types';

const PAGE_SIZE = 3;

export type BudgetFilter = 'all' | 'under200' | '200to400' | 'over400';
export type SortOption = 'featured' | 'price_asc' | 'price_desc' | 'name_asc';
export type StoreFilter = 'all' | StoreId;

interface CatalogSectionProps {
  categories: CategoryItem[];
  products: Product[];
  recentProducts: Product[];
  activeCategory: string;
  budgetFilter: BudgetFilter;
  storeFilter: StoreFilter;
  sortBy: SortOption;
  wishlistOnly: boolean;
  wishlistCount: number;
  searchQuery: string;
  pickedIds: Set<string>;
  wishlistIds: Set<string>;
  onCategoryChange: (cat: string) => void;
  onBudgetChange: (b: BudgetFilter) => void;
  onStoreFilterChange: (s: StoreFilter) => void;
  onSortChange: (s: SortOption) => void;
  onWishlistOnlyToggle: () => void;
  onSearchChange: (q: string) => void;
  onInspectProduct: (product: Product) => void;
  onQuickZalo: (product: Product) => void;
  onTogglePick: (product: Product) => void;
  onToggleWishlist: (product: Product) => void;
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

interface StoreMeta {
  name: string;
  shortMark: string;
  bg: string;
  color: string;
  border: string;
  dot: string;
}

const STORE_META: Record<StoreId, StoreMeta> = {
  daiso: {
    name: 'Daiso Korea',
    shortMark: 'D',
    bg: '#FFF0F2',
    color: '#C8102E',
    border: '#F7C9D0',
    dot: '#E60023',
  },
  oliveyoung: {
    name: 'Olive Young',
    shortMark: 'OY',
    bg: '#F1F9E8',
    color: '#467418',
    border: '#CBE3B1',
    dot: '#7FB82D',
  },
  artbox: {
    name: 'ARTBOX',
    shortMark: 'AB',
    bg: '#FFF6E8',
    color: '#B45309',
    border: '#F7DAA9',
    dot: '#F59E0B',
  },
  lottemart: {
    name: 'Lotte Mart',
    shortMark: 'L',
    bg: '#FEF0F1',
    color: '#B91C1C',
    border: '#F5C6CA',
    dot: '#DC2626',
  },
  emart: {
    name: 'E-Mart',
    shortMark: 'e',
    bg: '#FFFBEB',
    color: '#92400E',
    border: '#FDE68A',
    dot: '#FBBF24',
  },
  clue: {
    name: 'CLUE',
    shortMark: 'C',
    bg: '#F6F1FF',
    color: '#6D28D9',
    border: '#DDD6FE',
    dot: '#8B5CF6',
  },
  ost: {
    name: 'O.S.T',
    shortMark: 'O',
    bg: '#EFF6FF',
    color: '#1D4ED8',
    border: '#BFDBFE',
    dot: '#3B82F6',
  },
  butter: {
    name: 'Butter Shop',
    shortMark: 'B',
    bg: '#FFF8E1',
    color: '#A16207',
    border: '#FDE047',
    dot: '#EAB308',
  },
  musinsa: {
    name: 'MUSINSA',
    shortMark: 'M',
    bg: '#F3F4F6',
    color: '#1F2937',
    border: '#D1D5DB',
    dot: '#111827',
  },
  spao: {
    name: 'SPAO Korea',
    shortMark: 'S',
    bg: '#EFF6FF',
    color: '#1E40AF',
    border: '#BFDBFE',
    dot: '#2563EB',
  },
};

function formatPriceShort(amount: number): string {
  return `${Math.round(amount || 0).toLocaleString('vi-VN')}đ`;
}

function formatPriceRange(product: Product): string {
  const minVal = product.priceMin ?? Math.max(10000, Math.round((product.price * 0.9) / 5000) * 5000);
  const maxVal = product.priceMax ?? Math.round((product.price * 1.15) / 5000) * 5000;
  return `~${formatPriceShort(minVal)} – ${formatPriceShort(maxVal)}`;
}

export function CatalogSection({
  categories,
  products,
  recentProducts,
  activeCategory,
  budgetFilter,
  storeFilter,
  sortBy,
  wishlistOnly,
  wishlistCount,
  searchQuery,
  pickedIds,
  wishlistIds,
  onCategoryChange,
  onBudgetChange,
  onStoreFilterChange,
  onSortChange,
  onWishlistOnlyToggle,
  onSearchChange,
  onInspectProduct,
  onQuickZalo,
  onTogglePick,
  onToggleWishlist,
}: CatalogSectionProps) {
  const [currentPage, setCurrentPage] = useState(1);

  useEffect(() => {
    setCurrentPage(1);
  }, [activeCategory, budgetFilter, storeFilter, sortBy, wishlistOnly, searchQuery, products.length]);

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
              Bấm vào từng món để xem chi tiết, chọn vào danh sách hỏi hoặc nhắn thẳng sang Instagram
              @rookie_club26 để chốt đơn nhanh.
            </p>
          </div>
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
                type="search"
                className="search-input"
                placeholder="Tìm ăn vặt, son tint, cardigan, nến thơm..."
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
            </div>

            <div className="catalog-selects">
              <select
                className="catalog-select"
                aria-label="Lọc theo cửa hàng Hàn Quốc"
                value={storeFilter}
                onChange={(e) => onStoreFilterChange(e.target.value as StoreFilter)}
              >
                <option value="all">Tất cả cửa hàng Hàn</option>
                {Object.entries(STORE_META).map(([sid, meta]) => (
                  <option key={sid} value={sid}>
                    {meta.name}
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
                <option value="price_asc">Giá: Thấp → Cao</option>
                <option value="price_desc">Giá: Cao → Thấp</option>
                <option value="name_asc">Tên A → Z</option>
              </select>
            </div>
          </div>
        </div>

        {products.length === 0 ? (
          <div
            style={{
              background: '#ffffff',
              border: '1px solid var(--border-soft)',
              borderRadius: '20px',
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
              const storeIds: StoreId[] = product.stores?.length
                ? product.stores
                : ['daiso', 'oliveyoung'];

              return (
                <article key={product.id} className="product-card">
                  <div className="product-card-media">
                    <button
                      type="button"
                      className="product-thumb-btn"
                      onClick={() => onInspectProduct(product)}
                      aria-label={`Xem chi tiết ${product.name}`}
                    >
                      <div className="product-thumb-frame">
                        <img src={product.image} alt={product.name} loading="lazy" />
                        <span className="illus-caption-tag">✨ Ảnh mang tính minh họa</span>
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
                    <span className={`product-cat-label ${product.category}`}>
                      {CATEGORY_NAMES[product.category] || product.category}
                    </span>

                    <button
                      type="button"
                      className="product-name-btn"
                      onClick={() => onInspectProduct(product)}
                    >
                      {product.name}
                    </button>

                    <p className="product-short">{product.shortDesc}</p>

                    <div className="product-price-block">
                      <div className="product-price-row">
                        <span className="product-price-range">{formatPriceRange(product)}</span>
                        <span className="product-unit">/ {product.unit}</span>
                      </div>
                      <span className="product-price-note">*Giá mang tính chất tham khảo</span>
                    </div>

                    <div className="product-stores-row" aria-label="Chuỗi cửa hàng phân phối">
                      <span className="stores-label">
                        <Store size={12} />
                        <span>Nơi mua:</span>
                      </span>
                      {storeIds.map((sid) => {
                        const meta = STORE_META[sid];
                        if (!meta) return null;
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

                    <div className="product-actions">
                      <button
                        type="button"
                        className="btn-zalo-card"
                        onClick={() => onQuickZalo(product)}
                      >
                        <Instagram size={15} />
                        <span>Mua qua Instagram</span>
                      </button>

                      <button
                        type="button"
                        className={`btn-pick-card ${isPicked ? 'picked' : ''}`}
                        onClick={() => onTogglePick(product)}
                        aria-pressed={isPicked}
                      >
                        {isPicked ? <Check size={14} /> : <Plus size={14} />}
                        <span>{isPicked ? 'Đã chọn' : 'Chọn hỏi'}</span>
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
      </div>
    </section>
  );
}
