import { useEffect, useState } from 'react';
import { Bell, Download, Heart, Lock, Moon, Search, ShoppingBag, Sun } from 'lucide-react';
import type { StoreZone } from '../types';

interface UnreadTickerItem {
  id: number;
  title: string;
  body: string;
}

interface NavbarProps {
  shopName: string;
  shopHandle?: string;
  shopLogo?: string;
  activeZone: StoreZone;
  combosCount?: number;
  selectedCount: number;
  isAdmin?: boolean;
  darkMode?: boolean;
  onSelectZone: (zone: StoreZone) => void;
  onToggleDarkMode?: () => void;
  canInstallApp?: boolean;
  onInstallApp?: () => void;
  unreadAlertsCount?: number;
  unreadTickerItems?: UnreadTickerItem[];
  onOpenAdmin: () => void;
  onOpenNotifications?: () => void;
  onOpenSpotlight?: () => void;
  onOpenGreetingCard?: () => void;
  seasonEmoji?: string;
  seasonLabel?: string;
  seasonTitle?: string;
  cartCount?: number;
  onOpenCart?: () => void;
  onOpenZalo?: () => void;
}

const ZONE_TABS: Array<{ id: StoreZone; label: string }> = [
  { id: 'shop', label: 'Bộ sưu tập' },
  { id: 'combos', label: 'Combo quà' },
  { id: 'calculator', label: 'Tính giá Won' },
  { id: 'ai', label: 'Tư vấn AI' },
  { id: 'order', label: 'Đặt qua IG' },
];

function getSeoulTime(): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Seoul',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    return '';
  }
}

export function Navbar({
  shopName,
  shopHandle: _shopHandle = '@ain2026_',
  shopLogo = '/images/ain-logo.jpg?v=da4',
  activeZone,
  combosCount = 0,
  selectedCount: _selectedCount,
  isAdmin = false,
  darkMode = false,
  onSelectZone,
  onToggleDarkMode,
  canInstallApp = false,
  onInstallApp,
  unreadAlertsCount = 0,
  unreadTickerItems = [],
  onOpenAdmin,
  onOpenNotifications,
  onOpenSpotlight,
  onOpenGreetingCard,
  seasonEmoji = '❄️',
  seasonLabel,
  seasonTitle = 'Hiệu ứng tự động theo mùa',
  cartCount = 0,
  onOpenCart,
  onOpenZalo: _onOpenZalo,
}: NavbarProps) {
  const [seoulTime, setSeoulTime] = useState<string>(() => getSeoulTime());

  useEffect(() => {
    const id = window.setInterval(() => {
      setSeoulTime(getSeoulTime());
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <>
      <header className="macos-menubar" aria-label="Thanh trạng thái macOS">
        <div className="macos-menubar-inner">
          <div className="macos-menubar-left">
            <a
              href="#top"
              className="flagship-brand"
              onClick={(e) => {
                e.preventDefault();
                onSelectZone('shop');
              }}
            >
              <img
                src={shopLogo || '/images/ain-logo.jpg?v=da4'}
                alt={`${shopName} — Gói Trọn Yêu Thương Từ Seoul`}
                className="flagship-brand-logo"
              />
              <span className="flagship-brand-word">{shopName}</span>
              <span className="flagship-brand-love">with love</span>
            </a>
          </div>

          <nav className="macos-menubar-nav" aria-label="Điều hướng khu vực">
            {ZONE_TABS.map((z) => (
              <button
                key={z.id}
                type="button"
                className={`macos-menubar-tab ${activeZone === z.id ? 'is-active' : ''}`}
                aria-current={activeZone === z.id ? 'page' : undefined}
                onClick={() => onSelectZone(z.id)}
              >
                <span>{z.label}</span>
                {z.id === 'combos' && combosCount > 0 && (
                  <span className="macos-menubar-tab-count">{combosCount}</span>
                )}
              </button>
            ))}
          </nav>

          <div className="macos-menubar-right">
            {seasonLabel && (
              <span
                className="macos-menubar-season"
                role="status"
                title={seasonTitle}
                aria-label={seasonTitle}
              >
                <span aria-hidden="true">{seasonEmoji}</span>
                <span className="macos-season-label">{seasonLabel}</span>
              </span>
            )}
            {seoulTime && (
              <span className="macos-menubar-clock" title="Giờ Hàn Quốc (Seoul, KST)">
                Seoul {seoulTime}
              </span>
            )}
            {onOpenSpotlight && (
              <button
                type="button"
                className="macos-menubar-icon"
                onClick={onOpenSpotlight}
                title="Tìm nhanh (⌘K)"
                aria-label="Tìm nhanh sản phẩm"
              >
                <Search size={14} />
              </button>
            )}
            {onOpenGreetingCard && (
              <button
                type="button"
                className="macos-menubar-icon"
                onClick={onOpenGreetingCard}
                title="Tạo thiệp chúc mừng 0đ"
                aria-label="Tạo thiệp miễn phí"
              >
                <Heart size={14} />
              </button>
            )}
            {onOpenCart && (
              <button
                type="button"
                className="macos-menubar-icon"
                onClick={onOpenCart}
                title="Túi chọn món"
                aria-label={`Túi chọn (${cartCount} món)`}
              >
                <ShoppingBag size={14} />
                {cartCount > 0 && (
                  <span className="flagship-bell-dot">
                    {cartCount > 99 ? '99+' : cartCount}
                  </span>
                )}
              </button>
            )}
            {onToggleDarkMode && (
              <button
                type="button"
                className="macos-menubar-icon"
                onClick={onToggleDarkMode}
                title={darkMode ? 'Giao diện Sáng' : 'Giao diện Tối'}
                aria-label={darkMode ? 'Chế độ Sáng' : 'Chế độ Tối'}
              >
                {darkMode ? <Sun size={14} /> : <Moon size={14} />}
              </button>
            )}
            {canInstallApp && onInstallApp && (
              <button
                type="button"
                className="macos-menubar-icon"
                onClick={onInstallApp}
                title="Cài ứng dụng AIN"
                aria-label="Cài ứng dụng"
              >
                <Download size={14} />
              </button>
            )}
            <button
              type="button"
              className="macos-menubar-icon"
              onClick={onOpenAdmin}
              title="Quản trị cửa hàng"
              aria-label="Quản trị cửa hàng"
            >
              <Lock size={13} />
            </button>
            {isAdmin && (
              <button
                type="button"
                className={`macos-menubar-icon ${unreadAlertsCount > 0 ? 'has-unread' : ''}`}
                onClick={() => onOpenNotifications?.()}
                title="Thông báo mới"
                aria-label={`Thông báo (${unreadAlertsCount} chưa đọc)`}
              >
                <Bell size={14} />
                {unreadAlertsCount > 0 && (
                  <span className="flagship-bell-dot">
                    {unreadAlertsCount > 99 ? '99+' : unreadAlertsCount}
                  </span>
                )}
              </button>
            )}
          </div>
        </div>
      </header>

      {isAdmin && unreadAlertsCount > 0 && unreadTickerItems.length > 0 && (
        <button
          type="button"
          className="macos-notif-pill"
          onClick={() => onOpenNotifications?.()}
          title="Bấm để mở hộp thông báo tín hiệu khách bấm IG"
        >
          <span className="macos-notif-dot" aria-hidden="true" />
          <span className="macos-notif-text">
            {unreadTickerItems[0].title}: {unreadTickerItems[0].body}
            {unreadAlertsCount > 1 ? ` (+${unreadAlertsCount - 1})` : ''}
          </span>
        </button>
      )}

      <div className="container flagship-mobile-nav">
        <div className="flagship-mobile-pill liquid-glass" role="tablist" aria-label="Chọn khu vực">
          <div className="flagship-mobile-scroll">
            {ZONE_TABS.map((z) => (
              <button
                key={z.id}
                type="button"
                role="tab"
                aria-selected={activeZone === z.id}
                className={`flagship-nav-link ${activeZone === z.id ? 'is-active' : ''}`}
                onClick={() => onSelectZone(z.id)}
              >
                <span>{z.label}</span>
                {z.id === 'combos' && combosCount > 0 && (
                  <span className="flagship-nav-count">{combosCount}</span>
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
    </>
  );
}
