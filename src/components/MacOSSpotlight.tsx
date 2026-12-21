import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Calculator,
  CornerDownLeft,
  Gift,
  Instagram,
  Moon,
  Search,
  Sun,
} from 'lucide-react';
import type { Product, StoreZone } from '../types';
import { formatPriceRangeOrFixed } from '../utils/instagram';

interface MacOSSpotlightProps {
  open: boolean;
  products: Product[];
  shopHandle?: string;
  darkMode: boolean;
  onClose: () => void;
  onInspectProduct: (product: Product) => void;
  onSelectZone: (zone: StoreZone) => void;
  onOpenGreetingCard: () => void;
  onOpenCustomPick: () => void;
  onToggleDarkMode: () => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  snack: 'Đồ ăn vặt',
  cosmetic: 'Mỹ phẩm',
  decor: 'Đồ trang trí',
  souvenir: 'Đồ lưu niệm',
  fashion: 'Quần áo',
  other: 'Khác',
};

type SpotlightEntry =
  | {
      kind: 'product';
      id: string;
      product: Product;
    }
  | {
      kind: 'action';
      id: string;
      label: string;
      hint: string;
      keywords: string;
      icon: 'pick' | 'calc' | 'card' | 'theme';
      run: () => void;
    };

export function MacOSSpotlight({
  open,
  products,
  shopHandle = '@ain2026_',
  darkMode,
  onClose,
  onInspectProduct,
  onSelectZone,
  onOpenGreetingCard,
  onOpenCustomPick,
  onToggleDarkMode,
}: MacOSSpotlightProps) {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActiveIndex(0);
      return;
    }
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 30);
    return () => window.clearTimeout(t);
  }, [open]);

  const actions = useMemo<SpotlightEntry[]>(
    () => [
      {
        kind: 'action',
        id: 'act-pick',
        label: 'Gửi link store Hàn nhờ AIN pick',
        hint: `Nhắn nhanh tới ${shopHandle}`,
        keywords: 'pick link store han quoc mua ho olive young musinsa instagram ig',
        icon: 'pick',
        run: () => {
          onClose();
          onOpenCustomPick();
        },
      },
      {
        kind: 'action',
        id: 'act-calc',
        label: 'Tính giá Won Hàn Quốc',
        hint: 'Ước tính nhanh sang VND',
        keywords: 'tinh gia won krw vnd quy doi ty gia',
        icon: 'calc',
        run: () => {
          onClose();
          onSelectZone('calculator');
        },
      },
      {
        kind: 'action',
        id: 'act-card',
        label: 'Thiết kế thiệp miễn phí 0đ',
        hint: '9 mẫu thiệp Hàn Quốc viết tay',
        keywords: 'thiep chuc mung ecard qua tang viet tay mien phi',
        icon: 'card',
        run: () => {
          onClose();
          onOpenGreetingCard();
        },
      },
      {
        kind: 'action',
        id: 'act-theme',
        label: darkMode ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối',
        hint: darkMode ? 'Porcelain Red–White macOS Tahoe' : 'Ruby-Velvet Dark Mode',
        keywords: 'theme sang toi dark light giao dien',
        icon: 'theme',
        run: () => {
          onToggleDarkMode();
          onClose();
        },
      },
    ],
    [darkMode, onClose, onOpenCustomPick, onOpenGreetingCard, onSelectZone, onToggleDarkMode, shopHandle],
  );

  const entries = useMemo<SpotlightEntry[]>(() => {
    const q = query.trim().toLowerCase();
    const matchedProducts: SpotlightEntry[] = products
      .filter((p) => {
        if (!q) return true;
        const hay = `${p.name} ${p.shortDesc} ${p.description} ${CATEGORY_LABELS[p.category] || ''} ${(p.tags || []).join(' ')}`.toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 6)
      .map((product) => ({
        kind: 'product' as const,
        id: `prod-${product.id}`,
        product,
      }));

    const matchedActions = !q
      ? actions
      : actions.filter(
          (a) =>
            a.kind === 'action' &&
            `${a.label} ${a.hint} ${a.keywords}`.toLowerCase().includes(q),
        );

    return [...matchedProducts, ...matchedActions];
  }, [actions, products, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, entries.length]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) => (entries.length > 0 ? (idx + 1) % entries.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) => (entries.length > 0 ? (idx - 1 + entries.length) % entries.length : 0));
      } else if (e.key === 'Enter' && entries[activeIndex]) {
        e.preventDefault();
        const entry = entries[activeIndex];
        if (entry.kind === 'product') {
          onClose();
          onInspectProduct(entry.product);
        } else {
          entry.run();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, entries, onClose, onInspectProduct, open]);

  if (!open) return null;

  const productEntries = entries.filter((e): e is Extract<SpotlightEntry, { kind: 'product' }> => e.kind === 'product');
  const actionEntries = entries.filter((e): e is Extract<SpotlightEntry, { kind: 'action' }> => e.kind === 'action');

  return (
    <div
      className="macos-spotlight-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Tìm kiếm nhanh Spotlight"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="macos-spotlight-card">
        <div className="macos-spotlight-input-row">
          <Search size={19} className="macos-spotlight-search-icon" aria-hidden="true" />
          <input
            ref={inputRef}
            type="search"
            className="macos-spotlight-input"
            placeholder="Tìm món Hàn, mỹ phẩm, đồ ăn vặt hoặc thao tác nhanh..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Nhập từ khóa tìm nhanh"
          />
          <kbd className="macos-keycap" onClick={onClose} role="button" tabIndex={0}>
            ESC
          </kbd>
        </div>

        <div className="macos-spotlight-results">
          {entries.length === 0 ? (
            <div className="macos-spotlight-empty">
              Chưa tìm thấy món nào khớp “{query}”. Bạn thử gõ tên khác hoặc chọn <strong>Nhờ AIN pick riêng</strong> nhé.
            </div>
          ) : (
            <>
              {productEntries.length > 0 && (
                <div className="macos-spotlight-group">
                  <div className="macos-spotlight-group-label">
                    {query.trim() ? 'Sản phẩm phù hợp' : 'Gợi ý nổi bật tại AIN'}
                  </div>
                  {productEntries.map((entry) => {
                    const flatIdx = entries.indexOf(entry);
                    const p = entry.product;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        className={`macos-spotlight-row ${flatIdx === activeIndex ? 'is-active' : ''}`}
                        onMouseEnter={() => setActiveIndex(flatIdx)}
                        onClick={() => {
                          onClose();
                          onInspectProduct(p);
                        }}
                      >
                        <img src={p.image} alt={p.name} className="macos-spotlight-thumb" />
                        <div className="macos-spotlight-row-copy">
                          <strong>{p.name}</strong>
                          <span>
                            {CATEGORY_LABELS[p.category] || p.category} ·{' '}
                            {formatPriceRangeOrFixed(p.price, p.priceMin, p.priceMax)}
                          </span>
                        </div>
                        <CornerDownLeft size={14} className="macos-spotlight-enter-icon" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              )}

              {actionEntries.length > 0 && (
                <div className="macos-spotlight-group">
                  <div className="macos-spotlight-group-label">Thao tác nhanh</div>
                  {actionEntries.map((entry) => {
                    const flatIdx = entries.indexOf(entry);
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        className={`macos-spotlight-row ${flatIdx === activeIndex ? 'is-active' : ''}`}
                        onMouseEnter={() => setActiveIndex(flatIdx)}
                        onClick={entry.run}
                      >
                        <span className="macos-spotlight-action-icon" aria-hidden="true">
                          {entry.icon === 'pick' && <Instagram size={16} />}
                          {entry.icon === 'calc' && <Calculator size={16} />}
                          {entry.icon === 'card' && <Gift size={16} />}
                          {entry.icon === 'theme' && (darkMode ? <Sun size={16} /> : <Moon size={16} />)}
                        </span>
                        <div className="macos-spotlight-row-copy">
                          <strong>{entry.label}</strong>
                          <span>{entry.hint}</span>
                        </div>
                        <ArrowUpRight size={14} className="macos-spotlight-enter-icon" aria-hidden="true" />
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>

        <div className="macos-spotlight-foot">
          <span>↑↓ di chuyển</span>
          <span>↵ mở</span>
          <span>ESC đóng</span>
        </div>
      </div>
    </div>
  );
}
