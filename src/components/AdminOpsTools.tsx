import { useCallback, useEffect, useState } from 'react';
import {
  Camera,
  History,
  ImagePlus,
  Layers,
  ShieldAlert,
  Trash2,
  UploadCloud,
  UserPlus,
  Users,
} from 'lucide-react';
import type { CategoryItem, ProofGalleryItem, ShopInfo } from '../types';
import { compressImageToWebpFile } from '../utils/imageCompress';

interface AdminUserAccount {
  id: number;
  username: string;
  displayName: string;
  role: string;
  createdAt: string;
}

interface AuditLogEntry {
  id: number;
  actor: string;
  role: string;
  action: string;
  target: string;
  detail: string;
  createdAt: string;
}

interface AdminOpsToolsProps {
  isOwner: boolean;
  shop: ShopInfo;
  categories: CategoryItem[];
  onCatalogRefresh: () => void;
  onToast: (msg: string) => void;
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('Không đọc được ảnh.'));
    r.readAsDataURL(file);
  });
}

export function AdminOpsTools({
  isOwner,
  shop,
  categories,
  onCatalogRefresh,
  onToast,
}: AdminOpsToolsProps) {
  // 1) Proof Gallery
  const [proofs, setProofs] = useState<ProofGalleryItem[]>(() => shop.proofGallery || []);
  const [proofCaption, setProofCaption] = useState('');
  const [proofStore, setProofStore] = useState('Olive Young');
  const [proofDate, setProofDate] = useState('');
  const [proofUploading, setProofUploading] = useState(false);

  // 2) Bulk Update (Owner-only)
  const [bulkCat, setBulkCat] = useState('all');
  const [bulkMode, setBulkMode] = useState<'percent' | 'fixed_delta' | 'stock_status'>('percent');
  const [bulkValue, setBulkValue] = useState('5');
  const [bulkStockVal, setBulkStockVal] = useState<'pick' | 'in_stock' | 'out_of_stock'>('pick');
  const [bulking, setBulking] = useState(false);

  // 3) Backup Restore (Owner-only)
  const [restoreMode, setRestoreMode] = useState<'merge' | 'overwrite'>('merge');
  const [restoring, setRestoring] = useState(false);

  // 4) Staff RBAC (Owner-only)
  const [accounts, setAccounts] = useState<AdminUserAccount[]>([]);
  const [staffUser, setStaffUser] = useState('');
  const [staffPass, setStaffPass] = useState('');
  const [staffName, setStaffName] = useState('');
  const [savingStaff, setSavingStaff] = useState(false);

  // 5) Audit Logs (Owner-only)
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [showLogs, setShowLogs] = useState(false);

  useEffect(() => {
    setProofs(shop.proofGallery || []);
  }, [shop.proofGallery]);

  const loadOwnerExtras = useCallback(async () => {
    if (!isOwner) return;
    try {
      const [staffRes, logsRes] = await Promise.all([
        fetch('/api/admin/staff').then((r) => r.json()),
        fetch('/api/admin/audit-logs?limit=40').then((r) => r.json()),
      ]);
      if (staffRes?.ok && Array.isArray(staffRes.users)) setAccounts(staffRes.users);
      if (logsRes?.ok && Array.isArray(logsRes.logs)) setLogs(logsRes.logs);
    } catch {
      // ignore
    }
  }, [isOwner]);

  useEffect(() => {
    void loadOwnerExtras();
  }, [loadOwnerExtras]);

  async function saveProofList(nextList: ProofGalleryItem[], toastMsg: string) {
    const resp = await fetch('/api/admin/proof-gallery', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: nextList }),
    }).then((r) => r.json());
    if (!resp?.ok) throw new Error(resp?.error || 'Không lưu được album bill.');
    setProofs(resp.proofGallery);
    onCatalogRefresh();
    onToast(toastMsg);
  }

  async function handleUploadProofPhoto(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setProofUploading(true);
    try {
      const webp = await compressImageToWebpFile(file, 1400, 0.84);
      const dataUrl = await fileToDataUrl(webp);
      const upRes = await fetch('/api/admin/upload-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ dataUrl }),
      }).then((r) => r.json());
      if (!upRes?.ok || !upRes.url) throw new Error(upRes?.error || 'Không tải ảnh lên được.');

      const entry: ProofGalleryItem = {
        id: `proof-${Date.now().toString(36)}`,
        imageUrl: String(upRes.url),
        caption: proofCaption.trim() || `Mua hộ trực tiếp tại ${proofStore}`,
        storeName: proofStore.trim(),
        dateLabel: proofDate.trim() || new Date().toLocaleDateString('vi-VN'),
      };
      const nextList = [entry, ...proofs].slice(0, 16);
      await saveProofList(nextList, 'Đã đăng ảnh đi pick & bill thật lên trang chủ!');
      setProofCaption('');
      setProofDate('');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi tải ảnh thực tế.');
    } finally {
      setProofUploading(false);
      e.target.value = '';
    }
  }

  async function handleRemoveProof(id: string) {
    try {
      const nextList = proofs.filter((x) => x.id !== id);
      await saveProofList(nextList, 'Đã xoá ảnh khỏi album thực tế.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi xoá ảnh.');
    }
  }

  async function handleBulkUpdate(e: React.FormEvent) {
    e.preventDefault();
    setBulking(true);
    try {
      const payload = {
        category: bulkCat,
        mode: bulkMode,
        value: bulkMode === 'stock_status' ? bulkStockVal : Number(bulkValue || 0),
      };
      const res = await fetch('/api/admin/products/bulk-update', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }).then((r) => r.json());
      if (!res?.ok) throw new Error(res?.error || 'Không cập nhật hàng loạt được.');
      onCatalogRefresh();
      await loadOwnerExtras();
      onToast(`Đã cập nhật đồng loạt ${res.updatedCount} sản phẩm!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi cập nhật hàng loạt.');
    } finally {
      setBulking(false);
    }
  }

  async function handleRestoreJson(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoring(true);
    try {
      const text = await file.text();
      const json = JSON.parse(text);
      const res = await fetch('/api/admin/backup-restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: restoreMode, backup: json }),
      }).then((r) => r.json());
      if (!res?.ok) throw new Error(res?.error || 'Không khôi phục được file sao lưu.');
      onCatalogRefresh();
      await loadOwnerExtras();
      onToast(`Khôi phục xong (+${res.restoredProducts} SP, +${res.restoredCombos} Combo)!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'File JSON không hợp lệ.');
    } finally {
      setRestoring(false);
      e.target.value = '';
    }
  }

  async function handleCreateStaff(e: React.FormEvent) {
    e.preventDefault();
    setSavingStaff(true);
    try {
      const res = await fetch('/api/admin/staff', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: staffUser.trim(),
          password: staffPass.trim(),
          displayName: staffName.trim(),
        }),
      }).then((r) => r.json());
      if (!res?.ok) throw new Error(res?.error || 'Không tạo được tài khoản.');
      setStaffUser('');
      setStaffPass('');
      setStaffName('');
      await loadOwnerExtras();
      onToast(`Đã tạo tài khoản Nhân viên "@${res.user.username}"!`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi tạo tài khoản.');
    } finally {
      setSavingStaff(false);
    }
  }

  async function handleDeleteStaff(id: number, uname: string) {
    try {
      const res = await fetch(`/api/admin/staff/${id}`, { method: 'DELETE' }).then((r) => r.json());
      if (!res?.ok) throw new Error(res?.error || 'Không xoá được.');
      await loadOwnerExtras();
      onToast(`Đã xoá tài khoản nhân viên @${uname}.`);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Lỗi xoá nhân viên.');
    }
  }

  const realCats = categories.filter((c) => c.id !== 'all');

  return (
    <>
      <div className="sys-section-card">
        <div className="sys-section-head">
          <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
            <Camera size={15} />
            <span>4. Album "Khoảnh khắc đi pick &amp; Bill store thật" ({proofs.length}/16)</span>
          </strong>
        </div>
        <p style={{ margin: '0 0 8px', fontSize: '12px', color: 'var(--ink-muted)' }}>
          Ảnh tải lên được tự nén nhẹ sang WebP. Nhớ che thông tin cá nhân nếu chụp bill nhé.
        </p>
        <div className="admin-form-grid" style={{ marginBottom: '8px' }}>
          <input
            type="text"
            className="chat-input"
            placeholder="Store (vd: Olive Young, Daiso)"
            value={proofStore}
            onChange={(e) => setProofStore(e.target.value)}
          />
          <input
            type="text"
            className="chat-input"
            placeholder="Mô tả ngắn (vd: Pick tại Seoul sáng nay)"
            value={proofCaption}
            onChange={(e) => setProofCaption(e.target.value)}
          />
          <input
            type="text"
            className="chat-input"
            placeholder="Ngày (tùy chọn, vd: 11/12)"
            value={proofDate}
            onChange={(e) => setProofDate(e.target.value)}
          />
          <label className="btn-pick-card admin-upload-btn" style={{ justifyContent: 'center' }}>
            <ImagePlus size={14} />
            <span>{proofUploading ? 'Đang nén WebP & tải...' : 'Chọn ảnh bill / kệ hàng'}</span>
            <input
              type="file"
              accept="image/*"
              hidden
              disabled={proofUploading}
              onChange={handleUploadProofPhoto}
            />
          </label>
        </div>

        {proofs.length > 0 && (
          <div className="admin-gallery-strip">
            {proofs.map((item) => (
              <div key={item.id} className="admin-gallery-thumb" title={item.caption}>
                <img src={item.imageUrl} alt={item.caption} />
                <button
                  type="button"
                  className="admin-gallery-remove"
                  onClick={() => void handleRemoveProof(item.id)}
                  aria-label="Xoá ảnh bill"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {!isOwner ? (
        <div className="sys-section-card" style={{ fontSize: '12.5px', color: 'var(--ink-muted)', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <ShieldAlert size={15} style={{ color: 'var(--ain-burgundy)' }} />
          <span>Các công cụ nâng cao (Chỉnh giá hàng loạt, Khôi phục JSON, Phân quyền nhân viên, Nhật ký) chỉ dành cho tài khoản Chủ shop (Owner).</span>
        </div>
      ) : (
        <>
          <form onSubmit={handleBulkUpdate} className="sys-section-card">
            <div className="sys-section-head">
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Layers size={15} />
                <span>5. Chỉnh giá &amp; Trạng thái hàng loạt (Bulk Ops)</span>
              </strong>
            </div>
            <div className="admin-form-grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(145px, 1fr))', marginBottom: '8px' }}>
              <select className="catalog-select" value={bulkCat} onChange={(e) => setBulkCat(e.target.value)}>
                <option value="all">Toàn bộ danh mục</option>
                {realCats.map((c) => (
                  <option key={c.id} value={c.id}>{c.label}</option>
                ))}
              </select>
              <select
                className="catalog-select"
                value={bulkMode}
                onChange={(e) => setBulkMode(e.target.value as 'percent' | 'fixed_delta' | 'stock_status')}
              >
                <option value="percent">Tăng / giảm giá theo %</option>
                <option value="fixed_delta">Cộng / trừ tiền VND</option>
                <option value="stock_status">Đổi trạng thái hàng</option>
              </select>
              {bulkMode === 'stock_status' ? (
                <select
                  className="catalog-select"
                  value={bulkStockVal}
                  onChange={(e) => setBulkStockVal(e.target.value as 'pick' | 'in_stock' | 'out_of_stock')}
                >
                  <option value="pick">Pick Hàn 7–14 ngày</option>
                  <option value="in_stock">Có sẵn giao ngay</option>
                  <option value="out_of_stock">Tạm hết</option>
                </select>
              ) : (
                <input
                  type="number"
                  className="chat-input"
                  value={bulkValue}
                  onChange={(e) => setBulkValue(e.target.value)}
                  placeholder={bulkMode === 'percent' ? 'vd: 5 hoặc -10 (%)' : 'vd: 10000 hoặc -20000'}
                />
              )}
            </div>
            <button type="submit" className="btn-pick-card" disabled={bulking}>
              <span>{bulking ? 'Đang cập nhật...' : 'Áp dụng hàng loạt'}</span>
            </button>
          </form>

          <div className="sys-section-card">
            <div className="sys-section-head">
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <UploadCloud size={15} />
                <span>6. Khôi phục kho hàng từ file Backup JSON (1-Click Restore)</span>
              </strong>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
              <select
                className="catalog-select"
                style={{ maxWidth: '250px' }}
                value={restoreMode}
                onChange={(e) => setRestoreMode(e.target.value as 'merge' | 'overwrite')}
              >
                <option value="merge">Chỉ thêm món/combo còn thiếu (An toàn)</option>
                <option value="overwrite">Ghi đè cả món &amp; cài đặt trùng ID</option>
              </select>
              <label className="btn-pick-card admin-upload-btn">
                <UploadCloud size={14} />
                <span>{restoring ? 'Đang khôi phục...' : 'Chọn file .json sao lưu'}</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  hidden
                  disabled={restoring}
                  onChange={handleRestoreJson}
                />
              </label>
            </div>
          </div>

          <div className="sys-section-card">
            <div className="sys-section-head">
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <Users size={15} />
                <span>7. Phân quyền tài khoản Nhân viên / CTV ({accounts.length})</span>
              </strong>
            </div>
            <p style={{ margin: '0 0 8px', fontSize: '12px', color: 'var(--ink-muted)' }}>
              Nhân viên được phép trả lời Chat Shop, đăng/sửa mẫu và ghi đơn xác nhận — không xóa được sản phẩm hay đổi cài đặt IG / mật khẩu Chủ shop.
            </p>
            <form onSubmit={handleCreateStaff} className="admin-form-grid" style={{ marginBottom: '8px' }}>
              <input
                type="text"
                className="chat-input"
                placeholder="Tên đăng nhập CTV *"
                value={staffUser}
                onChange={(e) => setStaffUser(e.target.value)}
                required
              />
              <input
                type="password"
                className="chat-input"
                placeholder="Mật khẩu (>= 6 ký tự) *"
                value={staffPass}
                onChange={(e) => setStaffPass(e.target.value)}
                required
              />
              <input
                type="text"
                className="chat-input"
                placeholder="Tên hiển thị (vd: Trực ca tối)"
                value={staffName}
                onChange={(e) => setStaffName(e.target.value)}
              />
              <button type="submit" className="btn-pick-card" disabled={savingStaff}>
                <UserPlus size={14} />
                <span>{savingStaff ? 'Đang tạo...' : 'Thêm nhân viên'}</span>
              </button>
            </form>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {accounts.map((acc) => (
                <div
                  key={acc.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '8px',
                    padding: '6px 10px',
                    borderRadius: '9px',
                    background: '#fffafa',
                    border: '1px solid var(--border-soft)',
                    fontSize: '12.5px',
                  }}
                >
                  <span>
                    <strong>@{acc.username}</strong> ({acc.displayName}) ·{' '}
                    <span style={{ color: acc.role === 'owner' ? 'var(--ain-burgundy)' : '#13613c', fontWeight: 700 }}>
                      {acc.role === 'owner' ? 'Chủ shop (Owner)' : 'Nhân viên (Staff)'}
                    </span>
                  </span>
                  {acc.role !== 'owner' && (
                    <button
                      type="button"
                      className="btn-pick-card"
                      style={{ padding: '4px 8px', color: '#a1253a' }}
                      onClick={() => void handleDeleteStaff(acc.id, acc.username)}
                      aria-label={`Xoá @${acc.username}`}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="sys-section-card">
            <div className="sys-section-head">
              <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                <History size={15} />
                <span>8. Nhật ký thao tác nội bộ Admin ({logs.length})</span>
              </strong>
              <button
                type="button"
                className="btn-pick-card"
                style={{ padding: '4px 10px', fontSize: '12px' }}
                onClick={() => setShowLogs((v) => !v)}
              >
                {showLogs ? 'Thu gọn' : 'Xem nhật ký'}
              </button>
            </div>
            {showLogs && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '5px', maxHeight: '180px', overflowY: 'auto' }}>
                {logs.length === 0 ? (
                  <span style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>Chưa có thao tác nào được ghi.</span>
                ) : (
                  logs.map((l) => (
                    <div key={l.id} style={{ fontSize: '12px', padding: '5px 8px', background: '#fffafa', borderRadius: '8px', border: '1px solid var(--border-soft)' }}>
                      <strong>@{l.actor}</strong> [{l.action}] {l.target ? `· ${l.target}` : ''}{' '}
                      {l.detail ? `(${l.detail})` : ''} ·{' '}
                      <span style={{ color: 'var(--ink-muted)' }}>
                        {new Date(l.createdAt).toLocaleString('vi-VN')}
                      </span>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </>
      )}
    </>
  );
}
