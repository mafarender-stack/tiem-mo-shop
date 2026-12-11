import { Bell, Download, Instagram, Lock, Moon, Sun } from 'lucide-react';

interface UnreadTickerItem {
  id: number;
  title: string;
  body: string;
}

interface NavbarProps {
  shopName: string;
  shopHandle?: string;
  shopLogo?: string;
  selectedCount: number;
  isAdmin?: boolean;
  darkMode?: boolean;
  onToggleDarkMode?: () => void;
  canInstallApp?: boolean;
  onInstallApp?: () => void;
  unreadAlertsCount?: number;
  unreadTickerItems?: UnreadTickerItem[];
  onOpenAdmin: () => void;
  onOpenNotifications?: () => void;
  onOpenZalo: () => void;
}

export function Navbar({
  shopName,
  shopHandle = '@ain2026_',
  shopLogo = '/images/ain-logo.jpg?v=da4',
  selectedCount,
  isAdmin = false,
  darkMode = false,
  onToggleDarkMode,
  canInstallApp = false,
  onInstallApp,
  unreadAlertsCount = 0,
  unreadTickerItems = [],
  onOpenAdmin,
  onOpenNotifications,
  onOpenZalo,
}: NavbarProps) {
  return (
    <header className="navbar">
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
        <a href="#top" className="brand">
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

        <nav className="nav-links" aria-label="Điều hướng chính">
          <a href="#san-pham">Đồ xinh</a>
          <a href="#combo-qua">Combo</a>
          <a href="#tinh-gia-han">Tính giá Hàn</a>
          <a href="#goi-y-ai">AI chọn quà</a>
          <a href="#dat-hang-nhanh">Đặt qua IG</a>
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
            className="nav-admin-btn"
            onClick={onOpenAdmin}
            title="Quản trị shop & Đăng mẫu"
          >
            <Lock size={14} />
            <span className="nav-admin-label">Quản trị</span>
          </button>

          <button type="button" className="nav-zalo-btn" onClick={onOpenZalo}>
            <Instagram size={16} />
            <span>Hỏi qua IG</span>
            <span className="nav-count-pill">{selectedCount}</span>
          </button>
        </div>
      </div>
    </header>
  );
}
