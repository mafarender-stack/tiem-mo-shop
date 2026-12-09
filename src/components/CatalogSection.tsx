import { Check, MessageCircle, Plus, Search } from 'lucide-react';
import type { CategoryItem, Product } from '../types';
import { formatVnd } from '../utils/zalo';

export type BudgetFilter = 'all' | 'under200' | '200to400' | 'over400';

interface CatalogSectionProps {
  categories: CategoryItem[];
  products: Product[];
  activeCategory: string;
  budgetFilter: BudgetFilter;
  searchQuery: string;
  pickedIds: Set<string>;
  onCategoryChange: (cat: string) => void;
  onBudgetChange: (b: BudgetFilter) => void;
  onSearchChange: (q: string) => void;
  onInspectProduct: (product: Product) => void;
  onQuickZalo: (product: Product) => void;
  onTogglePick: (product: Product) => void;
}

const CATEGORY_NAMES: Record<string, string> = {
  souvenir: 'Đồ lưu niệm',
  fruit: 'Hoa quả tươi',
  jewelry: 'Trang sức',
  combo: 'Hộp quà',
};

const BUDGET_OPTIONS: Array<{ id: BudgetFilter; label: string }> = [
  { id: 'all', label: 'Mọi mức giá' },
  { id: 'under200', label: 'Dưới 200k' },
  { id: '200to400', label: '200k – 400k' },
  { id: 'over400', label: 'Trên 400k' },
];

export function CatalogSection({
  categories,
  products,
  activeCategory,
  budgetFilter,
  searchQuery,
  pickedIds,
  onCategoryChange,
  onBudgetChange,
  onSearchChange,
  onInspectProduct,
  onQuickZalo,
  onTogglePick,
}: CatalogSectionProps) {
  return (
    <section id="san-pham" className="section">
      <div className="container">
        <div className="section-head">
          <div>
            <h2 className="section-title">Kệ đồ xinh hôm nay</h2>
            <p className="section-desc">
              Bấm vào từng món để xem chi tiết, chọn vào danh sách hỏi hoặc nhắn thẳng sang Zalo
              của tiệm để chốt đơn nhanh.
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
                placeholder="Tìm dâu tây, nến thơm, bạc..."
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                aria-label="Tìm sản phẩm"
              />
            </div>
          </div>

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
            {products.map((product) => {
              const isPicked = pickedIds.has(product.id);
              return (
                <article key={product.id} className="product-card">
                  <button
                    type="button"
                    className="product-thumb-btn"
                    onClick={() => onInspectProduct(product)}
                    aria-label={`Xem chi tiết ${product.name}`}
                  >
                    <img src={product.image} alt={product.name} loading="lazy" />
                    {product.badge && <span className="product-badge">{product.badge}</span>}
                  </button>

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

                    <div className="product-price-row">
                      <span className="product-price">{formatVnd(product.price)}</span>
                      <span className="product-unit">/ {product.unit}</span>
                    </div>

                    <div className="product-actions">
                      <button
                        type="button"
                        className="btn-zalo-card"
                        onClick={() => onQuickZalo(product)}
                      >
                        <MessageCircle size={15} />
                        <span>Mua qua Zalo</span>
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
      </div>
    </section>
  );
}
