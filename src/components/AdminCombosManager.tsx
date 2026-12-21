import { useCallback, useEffect, useState } from 'react';
import { Check, Edit3, Eye, EyeOff, Gift, Plus, Trash2 } from 'lucide-react';
import type { GiftCombo, Product } from '../types';
import { formatPriceRangeOrFixed, formatVnd } from '../utils/instagram';

interface AdminCombosManagerProps {
  products: Product[];
  onCatalogRefresh: () => void;
  onToast: (msg: string) => void;
}

export function AdminCombosManager({
  products,
  onCatalogRefresh,
  onToast,
}: AdminCombosManagerProps) {
  const [combos, setCombos] = useState<GiftCombo[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [tagline, setTagline] = useState('');
  const [description, setDescription] = useState('');
  const [badge, setBadge] = useState('Set quà ưu đãi');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [imageUrl, setImageUrl] = useState('');

  const loadCombos = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/combos').then((r) => r.json());
      if (res?.ok && Array.isArray(res.combos)) {
        setCombos(res.combos);
      }
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCombos();
  }, [loadCombos]);

  const selectedOriginalPrice = selectedIds.reduce((sum, pid) => {
    const found = products.find((p) => p.id === pid);
    return sum + Number(found?.price || 0);
  }, 0);

  function resetForm() {
    setEditingId(null);
    setName('');
    setTagline('');
    setDescription('');
    setBadge('Set quà ưu đãi');
    setSelectedIds([]);
    setPriceMin('');
    setPriceMax('');
    setImageUrl('');
  }

  function startEdit(combo: GiftCombo) {
    setEditingId(combo.id);
    setName(combo.name);
    setTagline(combo.tagline);
    setDescription(combo.description);
    setBadge(combo.badge || 'Set quà ưu đãi');
    setSelectedIds(combo.productIds || []);
    setPriceMin(String(combo.comboPriceMin || ''));
    setPriceMax(
      combo.comboPriceMax && combo.comboPriceMax !== combo.comboPriceMin
        ? String(combo.comboPriceMax)
        : '',
    );
    setImageUrl(combo.imageUrl || '');
    setShowForm(true);
  }

  function toggleProductId(pid: string) {
    setSelectedIds((prev) => {
      if (prev.includes(pid)) return prev.filter((id) => id !== pid);
      if (prev.length >= 6) {
        onToast('Mỗi Combo chọn tối đa 6 món để trình bày gọn đẹp nhé.');
        return prev;
      }
      const next = [...prev, pid];
      if (!priceMin) {
        const sum = next.reduce((acc, id) => acc + Number(products.find((p) => p.id === id)?.price || 0), 0);
        if (sum > 0) {
          setPriceMin(String(Math.round((sum * 0.9) / 5000) * 5000));
          setPriceMax(String(Math.round((sum * 0.97) / 5000) * 5000));
        }
      }
      return next;
    });
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      const payload = {
        name: name.trim(),
        tagline: tagline.trim(),
        description: description.trim(),
        badge: badge.trim() || 'Set quà ưu đãi',
        productIds: selectedIds,
        originalPrice: selectedOriginalPrice,
        comboPriceMin: Number(priceMin || 0),
        comboPriceMax: priceMax.trim() === '' ? '' : Number(priceMax),
        imageUrl: imageUrl.trim(),
      };
      const url = editingId ? `/api/admin/combos/${editingId}` : '/api/admin/combos';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).then((r) => r.json());

      if (!res?.ok) throw new Error(res?.error || 'Không lưu được Combo.');
      await loadCombos();
      onCatalogRefresh();
      onToast(editingId ? `Đã cập nhật Combo "${res.combo.name}"!` : `Đã thêm Combo "${res.combo.name}" lên trang chủ!`);
      resetForm();
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Có lỗi khi lưu Combo.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleActive(combo: GiftCombo) {
    try {
      const res = await fetch(`/api/admin/combos/${combo.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ isActive: !combo.isActive }),
      }).then((r) => r.json());
      if (res?.ok) {
        await loadCombos();
        onCatalogRefresh();
        onToast(combo.isActive ? `Đã tạm ẩn Combo "${combo.name}".` : `Đã bật hiển thị Combo "${combo.name}".`);
      }
    } catch {
      // ignore
    }
  }

  async function handleDelete(combo: GiftCombo) {
    try {
      const res = await fetch(`/api/admin/combos/${combo.id}`, { method: 'DELETE' }).then((r) => r.json());
      if (res?.ok) {
        await loadCombos();
        onCatalogRefresh();
        onToast(`Đã xoá Combo "${combo.name}".`);
      }
    } catch {
      // ignore
    }
  }

  return (
    <div className="admin-orders-pane">
      <div className="admin-orders-toolbar">
        <div style={{ fontSize: '13px', color: 'var(--ink-muted)' }}>
          <strong style={{ color: 'var(--ain-burgundy)' }}>
            <Gift size={14} style={{ verticalAlign: 'text-bottom', marginRight: '4px' }} />
            Set Quà / Combo Gợi Ý ({combos.length})
          </strong>{' '}
          — Ghép nhiều món thành set ưu đãi để tăng giá trị đơn hàng.
        </div>
        <button
          type="button"
          className="btn-primary"
          style={{ padding: '7px 12px', fontSize: '12.5px' }}
          onClick={() => {
            if (showForm && !editingId) {
              setShowForm(false);
              return;
            }
            resetForm();
            setShowForm(true);
          }}
        >
          <Plus size={14} />
          <span>{showForm && !editingId ? 'Đóng form' : 'Tạo Combo mới'}</span>
        </button>
      </div>

      {error && (
        <div style={{ color: 'var(--color-danger-ink)', fontSize: '12.5px', fontWeight: 600 }}>{error}</div>
      )}

      {showForm && (
        <form onSubmit={handleSubmit} className="admin-add-form">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <strong style={{ fontSize: '13.5px', color: 'var(--ain-burgundy)' }}>
              {editingId ? 'Chỉnh sửa Combo' : 'Ghép Set Quà / Combo mới'}
            </strong>
            <button
              type="button"
              className="btn-pick-card"
              style={{ padding: '4px 8px', fontSize: '11.5px' }}
              onClick={() => {
                setShowForm(false);
                resetForm();
              }}
            >
              Huỷ
            </button>
          </div>

          <div className="admin-form-grid">
            <input
              type="text"
              className="chat-input"
              placeholder="Tên Combo / Set quà *"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
            <input
              type="text"
              className="chat-input"
              placeholder="Nhãn nổi bật (vd: Tiết kiệm 10%, Hot Combo)"
              value={badge}
              onChange={(e) => setBadge(e.target.value)}
            />
          </div>

          <input
            type="text"
            className="chat-input"
            placeholder="Dòng giới thiệu ngắn dưới tên combo"
            value={tagline}
            onChange={(e) => setTagline(e.target.value)}
          />

          <div>
            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ain-burgundy)', marginBottom: '6px' }}>
              Chọn sản phẩm ghép vào Combo ({selectedIds.length}/6 món
              {selectedOriginalPrice > 0 ? ` · Giá lẻ cộng lại ~${formatVnd(selectedOriginalPrice)}` : ''}):
            </div>
            <div className="combo-picker-grid">
              {products.map((p) => {
                const checked = selectedIds.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    className={`combo-picker-chip ${checked ? 'active' : ''}`}
                    onClick={() => toggleProductId(p.id)}
                  >
                    {checked && <Check size={12} />}
                    <span>{p.name}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="admin-form-grid">
            <input
              type="number"
              className="chat-input"
              placeholder="Giá Combo cố định hoặc từ (VND) *"
              value={priceMin}
              onChange={(e) => setPriceMin(e.target.value)}
              required
            />
            <input
              type="number"
              className="chat-input"
              placeholder="Giá Combo đến (bỏ trống nếu cố định)"
              value={priceMax}
              onChange={(e) => setPriceMax(e.target.value)}
            />
          </div>

          <input
            type="text"
            className="chat-input"
            placeholder="Link ảnh bìa Combo (để trống sẽ lấy ảnh món đầu tiên)"
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
          />

          <textarea
            className="studio-textarea"
            style={{ minHeight: '58px' }}
            placeholder="Mô tả chi tiết combo & phụ kiện gói quà..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />

          <button type="submit" className="btn-primary" disabled={saving} style={{ alignSelf: 'flex-start' }}>
            <span>{saving ? 'Đang lưu...' : editingId ? 'Lưu cập nhật Combo' : 'Đăng Combo lên web'}</span>
          </button>
        </form>
      )}

      <div className="admin-list-scroll">
        {loading ? (
          <div style={{ padding: '18px', textAlign: 'center', color: 'var(--ink-muted)' }}>
            Đang tải danh sách Combo...
          </div>
        ) : combos.length === 0 ? (
          <div style={{ padding: '20px', textAlign: 'center', color: 'var(--ink-muted)', fontSize: '13px' }}>
            Chưa có Combo nào. Bấm "Tạo Combo mới" ở trên để ghép các món bán chạy thành set quà nhé!
          </div>
        ) : (
          combos.map((c) => (
            <div key={c.id} className={`admin-prod-row ${!c.isActive ? 'admin-prod-hidden' : ''}`}>
              <img src={c.imageUrl || '/images/prod-gift-box.jpg'} alt={c.name} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                  <span style={{ fontWeight: 600, fontSize: '13.5px' }}>{c.name}</span>
                  {c.badge && <span className="sheet-sync-badge">{c.badge}</span>}
                  {!c.isActive && <span className="admin-hidden-badge">Đang ẩn</span>}
                </div>
                <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                  {formatPriceRangeOrFixed(c.comboPriceMin, c.comboPriceMin, c.comboPriceMax)} · {c.products.length} món
                </div>
              </div>
              <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ padding: '6px 9px', fontSize: '12px' }}
                  onClick={() => handleToggleActive(c)}
                >
                  {c.isActive ? <EyeOff size={13} /> : <Eye size={13} />}
                  <span>{c.isActive ? 'Ẩn' : 'Hiện'}</span>
                </button>
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ padding: '6px 9px', fontSize: '12px' }}
                  onClick={() => startEdit(c)}
                >
                  <Edit3 size={13} />
                  <span>Sửa</span>
                </button>
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ padding: '6px 9px', color: 'var(--color-danger-ink)' }}
                  onClick={() => handleDelete(c)}
                  aria-label={`Xoá ${c.name}`}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
