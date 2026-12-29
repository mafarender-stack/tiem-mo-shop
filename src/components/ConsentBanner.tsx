import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';

const CONSENT_STORAGE_KEY = 'ain_consent_v1';

interface ConsentBannerProps {
  onOpenPrivacy: () => void;
}

/**
 * Non-intrusive Decree 13/2023/ND-CP data/storage notice banner.
 * Clarifies zero tracking cookies and lets visitors acknowledge local browser storage.
 */
export function ConsentBanner({ onOpenPrivacy }: ConsentBannerProps) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(CONSENT_STORAGE_KEY);
      if (saved === 'accepted' || saved === 'essential') {
        setVisible(false);
        return;
      }
      setVisible(true);
    } catch {
      setVisible(false);
    }
  }, []);

  if (!visible) return null;

  function choose(value: 'accepted' | 'essential') {
    try {
      localStorage.setItem(CONSENT_STORAGE_KEY, value);
    } catch {
      // ignore storage errors
    }
    setVisible(false);
  }

  return (
    <div
      className="ain-consent-banner liquid-glass"
      role="region"
      aria-label="Thông báo về quyền riêng tư và lưu trữ cục bộ"
    >
      <span className="ain-consent-icon" aria-hidden="true">
        <ShieldCheck size={16} />
      </span>
      <p className="ain-consent-text">
        Web <strong>không dùng cookie theo dõi</strong> &amp; <strong>không lưu thông tin cá nhân</strong> — chỉ lưu tạm giỏ chọn và giao diện trên trình duyệt của bạn.{' '}
        <button type="button" className="ain-consent-link" onClick={onOpenPrivacy}>
          Chính sách Bảo mật
        </button>
      </p>
      <div className="ain-consent-actions">
        <button type="button" className="ain-consent-btn is-secondary" onClick={() => choose('essential')}>
          Chỉ cần thiết
        </button>
        <button type="button" className="ain-consent-btn is-primary" onClick={() => choose('accepted')}>
          Đồng ý
        </button>
      </div>
    </div>
  );
}
