import { Bell, Instagram, Lock } from 'lucide-react';

export interface UnreadTickerItem {
  id: number;
  refCode: string;
  title: string;
  body: string;
}

interface NavbarProps {
  shopName: string;
  shopHandle?: string;
  selectedCount: number;
  isAdminLoggedIn?: boolean;
  adminUnreadCount?: number;
  unreadTickerItems?: UnreadTickerItem[];
  onOpenAdmin: () => void;
  onOpenAdminNotifications: () => void;
  onOpenZalo: () => void;
}

export function Navbar({
  shopName,
  shopHandle = '@rookie_club26',
  selectedCount,
  isAdminLoggedIn = false,
  adminUnreadCount = 0,
  unreadTickerItems = [],
  onOpenAdmin,
  onOpenAdminNotifications,
  onOpenZalo,
}: NavbarProps) {
  const showTicker = isAdminLoggedIn && unreadTickerItems.length > 0;
  const tickerText = showTicker
    ? unreadTickerItems
        .map((item) => `🔔 ${item.title}${item.body ? ` · ${item.body}` : ''}`)
        .join('   ✦   ')
    : '';

  return (
    <header className="navbar">
      <div className="season-ribbon-bar" aria-hidden="true" />
      {showTicker && (
        <button
          type="button"
          className="order-marquee-bar"
          onClick={onOpenAdminNotifications}
          title="Bấm để mở danh sách đơn hàng / tin nhắn mới"
        >
          <span className="order-marquee-track">
            <span>{tickerText}</span>
            <span aria-hidden="true">✦</span>
            <span aria-hidden="true">{tickerText}</span>
          </span>
        </button>
      )}
      <div className="container navbar-inner">
        <a href="#top" className="brand">
          <span className="brand-mark">
            <img
              src="/images/ain-logo.jpg?v=ad2"
              alt={`${shopName} Seoul Studio Select Shop`}
              className="brand-logo-img"
            />
          </span>
          <span>{shopName}</span>
          {shopHandle && <span className="brand-handle">{shopHandle}</span>}
        </a>

        <nav className="nav-links" aria-label="Điều hướng chính">
          <a href="#san-pham">Đồ xinh</a>
          <a href="#goi-y-ai">AI chọn quà</a>
          <a href="#dat-hang-nhanh">Đặt đơn nhanh</a>
          <a href="#cach-mua">Cách mua</a>
          <a href="#hoi-dap">Q&amp;A</a>
        </nav>

        <div className="nav-actions-right">
          <button
            type="button"
            className={`nav-admin-bell ${isAdminLoggedIn && adminUnreadCount > 0 ? 'has-unread' : ''}`}
            onClick={onOpenAdminNotifications}
            title={
              isAdminLoggedIn
                ? 'Hộp thư & Chuông báo đơn mới Admin'
                : 'Chuông báo đơn mới (Đăng nhập Admin để tự động bật chuông)'
            }
            aria-label="Hộp thư thông báo Admin"
          >
            <Bell size={16} />
            {isAdminLoggedIn && adminUnreadCount > 0 && (
              <span className="nav-bell-badge">
                {adminUnreadCount > 99 ? '99+' : adminUnreadCount}
              </span>
            )}
          </button>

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
