import { useCallback, useEffect, useState } from 'react';
import { BarChart3, Eye, MapPin, Package, RefreshCw, RotateCcw, TrendingUp, Truck } from 'lucide-react';
import { formatVnd } from '../utils/instagram';

interface TopViewedProductItem {
  id: string;
  name: string;
  category: string;
  image: string;
  price: number;
  viewCount: number;
}

interface SalesAnalyticsData {
  ok: boolean;
  totalOrders: number;
  totalItems: number;
  totalRevenue: number;
  avgOrderValue: number;
  totalViews?: number;
  topViewed?: TopViewedProductItem[];
  byDate: Array<{ date: string; count: number; revenue: number }>;
  byProvince: Array<{ province: string; count: number; revenue: number }>;
  byDelivery: Array<{ method: string; count: number }>;
  topItems: Array<{ name: string; count: number }>;
}

interface AdminAnalyticsPanelProps {
  refreshTrigger?: number;
  isOwner?: boolean;
}

export function AdminAnalyticsPanel({ refreshTrigger = 0, isOwner = false }: AdminAnalyticsPanelProps) {
  const [data, setData] = useState<SalesAnalyticsData | null>(null);
  const [loading, setLoading] = useState(false);
  const [resettingViews, setResettingViews] = useState(false);

  const loadAnalytics = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/sales/analytics').then((r) => r.json());
      if (res?.ok) setData(res);
    } catch {
      // ignore transient error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics, refreshTrigger]);

  async function handleResetViewCounts() {
    if (!window.confirm('Đặt lại toàn bộ bộ đếm lượt xem sản phẩm về 0? (Không ảnh hưởng đơn đã xác nhận)')) {
      return;
    }
    setResettingViews(true);
    try {
      const res = await fetch('/api/admin/views/reset', { method: 'POST' }).then((r) => r.json());
      if (res?.ok) {
        await loadAnalytics();
      }
    } catch {
      // ignore
    } finally {
      setResettingViews(false);
    }
  }

  if (!data && loading) {
    return (
      <div className="analytics-card" style={{ textAlign: 'center', padding: '18px', color: 'var(--ink-muted)' }}>
        Đang tải biểu đồ thống kê ẩn danh...
      </div>
    );
  }

  if (!data) return null;

  const maxDateRev = Math.max(1, ...data.byDate.map((d) => d.revenue));
  const maxProvCount = Math.max(1, ...data.byProvince.map((p) => p.count));
  const maxItemCount = Math.max(1, ...data.topItems.map((t) => t.count));
  const topViewed = Array.isArray(data.topViewed) ? data.topViewed : [];
  const totalViews = Number(data.totalViews || 0);
  const maxViewCount = Math.max(1, ...topViewed.map((v) => v.viewCount));

  return (
    <div className="analytics-panel">
      <div className="analytics-header">
        <strong style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', color: 'var(--ain-burgundy)', fontSize: '13.5px' }}>
          <BarChart3 size={15} />
          <span>Biểu đồ doanh thu &amp; khu vực giao hàng (100% Ẩn danh)</span>
        </strong>
        <button
          type="button"
          className="btn-pick-card"
          style={{ padding: '4px 9px', fontSize: '11.5px' }}
          onClick={loadAnalytics}
          disabled={loading}
        >
          <RefreshCw size={12} />
          <span>{loading ? 'Đang cập nhật...' : 'Cập nhật'}</span>
        </button>
      </div>

      <div className="analytics-kpi-grid">
        <div className="analytics-kpi">
          <span>Đơn đã chốt</span>
          <strong>{data.totalOrders}</strong>
        </div>
        <div className="analytics-kpi">
          <span>Tổng doanh thu</span>
          <strong>{formatVnd(data.totalRevenue)}</strong>
        </div>
        <div className="analytics-kpi">
          <span>Trung bình / đơn</span>
          <strong>{formatVnd(data.avgOrderValue)}</strong>
        </div>
        <div className="analytics-kpi">
          <span>Tổng số món</span>
          <strong>{data.totalItems}</strong>
        </div>
        <div className="analytics-kpi">
          <span>Lượt xem sản phẩm</span>
          <strong>{totalViews.toLocaleString('vi-VN')}</strong>
        </div>
      </div>

      <div className="analytics-chart-box" style={{ marginTop: '10px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginBottom: '6px' }}>
          <div className="analytics-chart-title" style={{ marginBottom: 0 }}>
            <Eye size={13} />
            <span>Top mẫu khách xem nhiều nhất (Ẩn danh · 0% cookie)</span>
          </div>
          {isOwner && totalViews > 0 && (
            <button
              type="button"
              className="btn-pick-card"
              style={{ padding: '4px 9px', fontSize: '11.5px', color: 'var(--color-danger-ink)' }}
              disabled={resettingViews}
              onClick={handleResetViewCounts}
            >
              <RotateCcw size={11} />
              <span>{resettingViews ? 'Đang đặt lại...' : 'Đặt lại bộ đếm'}</span>
            </button>
          )}
        </div>
        {totalViews === 0 || topViewed.length === 0 ? (
          <p className="analytics-empty" style={{ margin: 0 }}>
            Chưa có lượt bấm xem từ khách (lượt xem khi đăng nhập Chủ shop tự động không tính).
          </p>
        ) : (
          <div className="analytics-hbars">
            {topViewed.slice(0, 8).map((it) => (
              <div key={it.id} className="analytics-hbar-row">
                <div className="analytics-hbar-meta" style={{ alignItems: 'center' }}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '7px', minWidth: 0, overflow: 'hidden' }}>
                    {it.image && (
                      <img
                        src={it.image}
                        alt={it.name}
                        style={{ width: '24px', height: '24px', borderRadius: '6px', objectFit: 'cover', flexShrink: 0 }}
                      />
                    )}
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name}</span>
                  </span>
                  <strong style={{ flexShrink: 0 }}>{it.viewCount} lượt xem</strong>
                </div>
                <div className="analytics-hbar-track">
                  <div
                    className="analytics-hbar-fill is-gold"
                    style={{ width: `${it.viewCount > 0 ? Math.max(8, Math.round((it.viewCount / maxViewCount) * 100)) : 0}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {data.totalOrders > 0 && (
        <div className="analytics-charts-grid">
          <div className="analytics-chart-box">
            <div className="analytics-chart-title">
              <TrendingUp size={13} />
              <span>Doanh thu theo ngày (14 ngày gần nhất có đơn)</span>
            </div>
            {data.byDate.length === 0 ? (
              <p className="analytics-empty">Chưa đủ dữ liệu ngày.</p>
            ) : (
              <div className="analytics-vbars" role="img" aria-label="Biểu đồ doanh thu theo ngày">
                {data.byDate.map((d) => {
                  const pct = Math.max(8, Math.round((d.revenue / maxDateRev) * 100));
                  return (
                    <div key={d.date} className="analytics-vbar-col" title={`${d.date}: ${d.count} đơn · ${formatVnd(d.revenue)}`}>
                      <div className="analytics-vbar-track">
                        <div className="analytics-vbar-fill" style={{ height: `${pct}%` }} />
                      </div>
                      <span className="analytics-vbar-label">{d.date.slice(5)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="analytics-chart-box">
            <div className="analytics-chart-title">
              <MapPin size={13} />
              <span>Top Tỉnh / Thành giao hàng</span>
            </div>
            <div className="analytics-hbars">
              {data.byProvince.slice(0, 5).map((p) => (
                <div key={p.province} className="analytics-hbar-row">
                  <div className="analytics-hbar-meta">
                    <span>{p.province}</span>
                    <strong>{p.count} đơn · {formatVnd(p.revenue)}</strong>
                  </div>
                  <div className="analytics-hbar-track">
                    <div
                      className="analytics-hbar-fill"
                      style={{ width: `${Math.max(10, Math.round((p.count / maxProvCount) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="analytics-chart-box">
            <div className="analytics-chart-title">
              <Package size={13} />
              <span>Món được chốt nhiều nhất</span>
            </div>
            <div className="analytics-hbars">
              {data.topItems.slice(0, 5).map((it) => (
                <div key={it.name} className="analytics-hbar-row">
                  <div className="analytics-hbar-meta">
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.name}</span>
                    <strong>{it.count} lượt</strong>
                  </div>
                  <div className="analytics-hbar-track">
                    <div
                      className="analytics-hbar-fill is-gold"
                      style={{ width: `${Math.max(10, Math.round((it.count / maxItemCount) * 100))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="analytics-chart-box">
            <div className="analytics-chart-title">
              <Truck size={13} />
              <span>Hình thức giao hàng</span>
            </div>
            <div className="analytics-delivery-tags">
              {data.byDelivery.map((m) => (
                <div key={m.method} className="analytics-delivery-pill">
                  <span>{m.method}</span>
                  <strong>{m.count}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
