import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import type { ShopInfo } from '../types';

interface OwnerSettingsModalProps {
  open: boolean;
  shop: ShopInfo;
  onClose: () => void;
  onSaved: (updated: ShopInfo) => void;
}

export function OwnerSettingsModal({ open, shop, onClose, onSaved }: OwnerSettingsModalProps) {
  const [name, setName] = useState(shop.name);
  const [instagramHandle, setInstagramHandle] = useState(
    shop.instagramHandle || (shop.handle || 'rookie_club26').replace(/^@+/, ''),
  );
  const [hours, setHours] = useState(shop.hours);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setName(shop.name);
    setInstagramHandle(
      shop.instagramHandle || (shop.handle || 'rookie_club26').replace(/^@+/, ''),
    );
    setHours(shop.hours);
    setError('');
  }, [shop, open]);

  if (!open) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const resp = await fetch('/api/shop/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, instagramHandle, hours }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Không lưu được cài đặt.');
      }
      onSaved(data.shop);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi khi lưu.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="owner-settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card" style={{ width: 'min(440px, 100%)', padding: '24px' }}>
        <button type="button" className="modal-close" onClick={onClose} aria-label="Đóng">
          <X size={18} />
        </button>

        <h3
          id="owner-settings-title"
          style={{ margin: '0 0 6px', fontFamily: 'var(--font-display)', fontSize: '20px' }}
        >
          Cài đặt Instagram của chủ shop
        </h3>
        <p style={{ margin: '0 0 18px', fontSize: '13.5px', color: 'var(--ink-muted)' }}>
          Cập nhật username Instagram nhận đơn để mọi nút “Mua qua Instagram” mở đúng hộp thư của bà chủ.
        </p>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          <label style={{ fontSize: '13px', fontWeight: 600 }}>
            Tên cửa hàng
            <input
              type="text"
              className="chat-input"
              style={{ marginTop: '6px' }}
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </label>

          <label style={{ fontSize: '13px', fontWeight: 600 }}>
            Tài khoản Instagram nhận đơn (không cần @)
            <input
              type="text"
              className="chat-input"
              style={{ marginTop: '6px' }}
              value={instagramHandle}
              onChange={(e) => setInstagramHandle(e.target.value)}
              placeholder="rookie_club26"
              required
            />
          </label>

          <label style={{ fontSize: '13px', fontWeight: 600 }}>
            Giờ hỗ trợ khách hàng
            <input
              type="text"
              className="chat-input"
              style={{ marginTop: '6px' }}
              value={hours}
              onChange={(e) => setHours(e.target.value)}
            />
          </label>

          {error && <div style={{ color: '#b43c5c', fontSize: '13px' }}>{error}</div>}

          <button type="submit" className="btn-primary" disabled={saving}>
            {saving ? 'Đang lưu...' : 'Lưu cài đặt Instagram'}
          </button>
        </form>
      </div>
    </div>
  );
}
