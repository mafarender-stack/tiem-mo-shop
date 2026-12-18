import { useEffect, useState } from 'react';
import { Bell, Download, Lock, Moon, ShoppingBag, Sun } from 'lucide-react';
import type { StoreZone } from '../types';

function formatSeoulClock(): string {
  try {
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Seoul',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date());
  } catch {
    return '--:--';
  }
}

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
  cartCount?: number;
  onOpenCart?: () => void;
  onOpenZalo?: () => void;
}

const ZONE_TABS: Array<{ id: StoreZone; label: string }> = [
  { id: 'shop', label: 'Đồ xinh' },
  { id: 'combos', label: 'Combo' },
  { id: 'calculator', label: 'Tính giá Hàn' },
  { id: 'ai', label: 'AI chọn quà' },
  { id: 'order', label: 'Đặt qua IG' },
];

export function Navbar({
  shopName,
  shopHandle = '@ain2026_',
  shopLogo = '/images/ain-logo.jpg?v=da4',
  activeZone,
  combosCount = 0,
  selectedCount,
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
  cartCount,
  onOpenCart,
  onOpenZalo,
}: NavbarProps) {
  const [seoulTime, setSeoulTime] = useState<string>(() => formatSeoulClock());

  useEffect(() => {
    const id = window.setInterval(() => {
      setSeoulTime(formatSeoulClock());
    }, 30000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <header className="navbar">
      <div className="seoul-dispatch-bar">
        <div className="container seoul-dispatch-inner">
          <span className="seoul-clock-badge">
            <span className="seoul-pulse-dot" aria-hidden="true" />
            <span>SEOUL · {seoulTime} KST</span>
          </span>
          <span className="seoul-dispatch-copy">
            Tuyển chọn chính hãng tại Hàn · Đủ ảnh bill store · Không trung gian giá ảo
          </span>
        </div>
      </div>
      {isAdmin && unreadAlertsCount > 0 && unreadTickerItems.length > 0 && (
        <button
          type="button"
          className="order-marquee-bar"
          onClick={() => onOpenNotifications?.()}
          title="Bấm để mở hộp thông báo tín hiệu khách bấm IG"
        >
          <span className="order-marquee-track">
            {unreadTickerItems.map((item) => (
              <span key={item.id}>
                🔔 {item.title}: {item.body}
              </span>
            ))}
          </span>
        </button>
      )}
      <div className="season-ribbon-bar" aria-hidden="true" />
      <div className="container navbar-inner">
        <a
          href="#top"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            onSelectZone('shop');
          }}
        >
          <span className="brand-mark">
            <img
              src={shopLogo || '/images/ain-logo.jpg?v=da4'}
              alt={`${shopName} Seoul Studio Select Shop`}
              className="brand-logo-img"
            />
          </span>
          <span>{shopName}</span>
          {shopHandle && <span className="brand-handle">{shopHandle}</span>}
        </a>

        <nav className="nav-links" aria-label="Phân khu chức năng chính">
          {ZONE_TABS.map((z) => (
            <button
              key={z.id}
              type="button"
              className={`nav-zone-btn ${activeZone === z.id ? 'active' : ''}`}
              aria-current={activeZone === z.id ? 'page' : undefined}
              onClick={() => onSelectZone(z.id)}
            >
              <span>{z.label}</span>
              {z.id === 'combos' && combosCount > 0 && (
                <span className="nav-zone-mini">{combosCount}</span>
              )}
            </button>
          ))}
        </nav>

        <div className="nav-actions-right">
          {onToggleDarkMode && (
            <button
              type="button"
              className="nav-admin-btn"
              onClick={onToggleDarkMode}
              title={darkMode ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Ban đêm dịu mắt'}
              aria-label={darkMode ? 'Chế độ Sáng' : 'Chế độ Ban đêm'}
              style={{ paddingInline: '10px' }}
            >
              {darkMode ? <Sun size={15} /> : <Moon size={15} />}
            </button>
          )}
          {canInstallApp && onInstallApp && (
            <button
              type="button"
              className="nav-admin-btn"
              onClick={onInstallApp}
              title="Cài AIN Shop thành App trên điện thoại / máy tính"
            >
              <Download size={14} />
              <span className="nav-admin-label">Cài App</span>
            </button>
          )}
          <button
            type="button"
            className="nav-admin-btn"
            onClick={onOpenAdmin}
            title="Quản trị shop & Đăng mẫu"
          >
            <Lock size={14} />
            <span className="nav-admin-label">Quản trị</span>
          </button>

          {isAdmin && (
            <button
              type="button"
              className={`nav-admin-bell ${unreadAlertsCount > 0 ? 'has-unread' : ''}`}
              onClick={() => onOpenNotifications?.()}
              title="Thông báo tín hiệu tin nhắn mới"
              aria-label={`Thông báo tín hiệu (${unreadAlertsCount} chưa đọc)`}
            >
              <Bell size={16} />
              {unreadAlertsCount > 0 && (
                <span className="nav-bell-badge">
                  {unreadAlertsCount > 99 ? '99+' : unreadAlertsCount}
                </span>
              )}
            </button>
          )}

          <button
            type="button"
            className="nav-zalo-btn nav-cart-btn"
            onClick={() => (onOpenCart ? onOpenCart() : onOpenZalo?.())}
            title="Giỏ chọn món tham khảo (không thanh toán / không chốt đơn trên web)"
          >
            <ShoppingBag size={16} />
            <span>Giỏ chọn món</span>
            <span className="nav-count-pill">{cartCount ?? selectedCount}</span>
          </button>
        </div>
      </div>

      <div className="mobile-zone-bar">
        <div className="container mobile-zone-scroll" role="tablist" aria-label="Chọn khu vực mua sắm">
          {ZONE_TABS.map((z) => (
            <button
              key={z.id}
              type="button"
              role="tab"
              aria-selected={activeZone === z.id}
              className={`nav-zone-btn ${activeZone === z.id ? 'active' : ''}`}
              onClick={() => onSelectZone(z.id)}
            >
              <span>{z.label}</span>
              {z.id === 'combos' && combosCount > 0 && (
                <span className="nav-zone-mini">{combosCount}</span>
              )}
            </button>
          ))}
        </div>
      </div>
    </header>
  );
}
