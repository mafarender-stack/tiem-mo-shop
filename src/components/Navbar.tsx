import { MessageCircle } from 'lucide-react';

interface NavbarProps {
  shopName: string;
  selectedCount: number;
  onOpenZalo: () => void;
}

export function Navbar({ shopName, selectedCount, onOpenZalo }: NavbarProps) {
  return (
    <header className="navbar">
      <div className="container navbar-inner">
        <a href="#top" className="brand">
          <span className="brand-mark" aria-hidden="true">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
              <circle cx="9" cy="9" r="4.5" fill="#F4A5B8" />
              <circle cx="15" cy="9" r="4.5" fill="#F9C5D1" />
              <circle cx="9" cy="15" r="4.5" fill="#FCE1B2" />
              <circle cx="15" cy="15" r="4.5" fill="#BFE3C8" />
              <circle cx="12" cy="12" r="2.6" fill="#FFFDF9" />
            </svg>
          </span>
          <span>{shopName}</span>
        </a>

        <nav className="nav-links" aria-label="Điều hướng chính">
          <a href="#san-pham">Đồ xinh</a>
          <a href="#goi-y-ai">AI chọn quà</a>
          <a href="#cach-dat">Đặt qua Zalo</a>
        </nav>

        <button type="button" className="nav-zalo-btn" onClick={onOpenZalo}>
          <MessageCircle size={16} />
          <span>Danh sách hỏi Zalo</span>
          <span className="nav-count-pill">{selectedCount}</span>
        </button>
      </div>
    </header>
  );
}
