import { useEffect, useState } from 'react';
import { FileText, ShieldCheck, Trash2, AlertTriangle, X } from 'lucide-react';
import type { ShopInfo } from '../types';

export type LegalDocTab = 'privacy' | 'terms' | 'disclaimer';

interface LegalModalProps {
  open: boolean;
  initialTab?: LegalDocTab;
  shop: ShopInfo;
  onClose: () => void;
  onToast: (msg: string) => void;
}

const STORAGE_PREFIX = 'ain_';

export function LegalModal({
  open,
  initialTab = 'privacy',
  shop,
  onClose,
  onToast,
}: LegalModalProps) {
  const [tab, setTab] = useState<LegalDocTab>(initialTab);

  useEffect(() => {
    if (open) {
      setTab(initialTab);
    }
  }, [open, initialTab]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const shopName = shop.name || 'AIN';
  const shopHandle = shop.handle || '@ain2026_';

  function handleClearLocalBrowserData() {
    let removed = 0;
    try {
      const lsKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i += 1) {
        const k = localStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) lsKeys.push(k);
      }
      lsKeys.forEach((k) => {
        localStorage.removeItem(k);
        removed += 1;
      });
    } catch {
      // ignore storage restrictions
    }
    try {
      const ssKeys: string[] = [];
      for (let i = 0; i < sessionStorage.length; i += 1) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(STORAGE_PREFIX)) ssKeys.push(k);
      }
      ssKeys.forEach((k) => {
        sessionStorage.removeItem(k);
        removed += 1;
      });
    } catch {
      // ignore storage restrictions
    }
    onToast(
      removed > 0
        ? `Đã xóa sạch ${removed} mục dữ liệu cục bộ trên trình duyệt của bạn!`
        : 'Hiện không có dữ liệu cục bộ nào được lưu trên trình duyệt này.',
    );
  }

  return (
    <div
      className="modal-backdrop legal-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="legal-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card legal-modal-card">
        <div className="legal-modal-head">
          <div>
            <span className="legal-modal-kicker">Minh bạch &amp; Tuân thủ Pháp luật Việt Nam</span>
            <h2 id="legal-modal-title" className="legal-modal-title">
              {tab === 'privacy'
                ? 'Chính sách Bảo mật Dữ liệu'
                : tab === 'terms'
                  ? 'Điều khoản Sử dụng'
                  : 'Tuyên bố Miễn trừ Trách nhiệm'}
            </h2>
          </div>
          <button type="button" className="modal-close legal-close-btn" onClick={onClose} aria-label="Đóng cửa sổ pháp lý">
            <X size={18} />
          </button>
        </div>

        <div className="legal-tabs" role="tablist" aria-label="Chọn văn bản pháp lý">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'privacy'}
            className={`legal-tab-btn ${tab === 'privacy' ? 'is-active' : ''}`}
            onClick={() => setTab('privacy')}
          >
            <ShieldCheck size={14} />
            <span>Chính sách Bảo mật</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'terms'}
            className={`legal-tab-btn ${tab === 'terms' ? 'is-active' : ''}`}
            onClick={() => setTab('terms')}
          >
            <FileText size={14} />
            <span>Điều khoản Sử dụng</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'disclaimer'}
            className={`legal-tab-btn ${tab === 'disclaimer' ? 'is-active' : ''}`}
            onClick={() => setTab('disclaimer')}
          >
            <AlertTriangle size={14} />
            <span>Miễn trừ Trách nhiệm</span>
          </button>
        </div>

        <div className="legal-body allow-copy">
          {tab === 'privacy' && (
            <>
              <p className="legal-updated">Cập nhật lần cuối: Tháng 12/2026 · Tham chiếu Nghị định 13/2023/NĐ-CP &amp; Luật Bảo vệ dữ liệu cá nhân.</p>

              <h3>1. Nguyên tắc Zero-PII (Không thu thập dữ liệu cá nhân khách hàng)</h3>
              <p>
                Website <strong>{shopName} ({shopHandle})</strong> hoạt động theo mô hình trưng bày sản phẩm &amp; tư vấn chọn món. Website <strong>không yêu cầu khách đăng ký tài khoản</strong> và <strong>không thu thập, không lưu trữ</strong> họ tên, số điện thoại, email, địa chỉ nhà, CCCD hay thông tin thanh toán của khách lên cơ sở dữ liệu máy chủ.
              </p>

              <h3>2. Dữ liệu kỹ thuật tạm thời trên trình duyệt (LocalStorage / SessionStorage)</h3>
              <p>Website <strong>không sử dụng cookie quảng cáo hay theo dõi hành vi</strong>. Trình duyệt của bạn chỉ tự lưu cục bộ một số tùy chọn tiện ích:</p>
              <ul>
                <li><code>ain_cart_v1</code>: danh sách món tạm thời trong Túi chọn món để soạn tin gửi Instagram.</li>
                <li><code>ain_wishlist_v1</code> &amp; <code>ain_recent_v1</code>: sản phẩm bạn tự bấm Yêu thích hoặc vừa xem gần đây.</li>
                <li><code>ain_theme_v1</code> &amp; <code>ain_consent_v1</code>: lựa chọn giao diện Sáng/Tối và trạng thái xác nhận thông báo dữ liệu.</li>
                <li><code>ain_nye_seen_*</code>: cờ ghi nhớ để thiệp chúc mừng năm mới chỉ tự mở đúng 1 lần/dịp.</li>
                <li><code>ain_live_room_v1</code> &amp; <code>ain_live_consent_v1</code>: mã phiên chat ẩn danh (xóa khi đóng tab).</li>
              </ul>

              <h3>3. Chat trực tiếp (Live Chat) &amp; Đếm lượt xem ẩn danh</h3>
              <ul>
                <li>Tin nhắn Live Chat chỉ lưu tạm trong <strong>bộ nhớ RAM máy chủ tối đa 2 giờ</strong> rồi tự động xóa vĩnh viễn; hệ thống tự che nếu khách lỡ nhập SĐT/Email/số thẻ.</li>
                <li>Thống kê lượt xem sản phẩm chỉ cộng số đếm ẩn danh (<code>viewCount</code>) cho từng mẫu hàng (giới hạn 10 phút/lượt), không gắn với danh tính người xem.</li>
                <li>Cookie duy nhất trên hệ thống là cookie đăng nhập <code>HttpOnly</code> dành riêng cho Chủ shop / CTV quản trị.</li>
              </ul>

              <h3>4. Quyền của bạn theo Nghị định 13/2023/NĐ-CP</h3>
              <p>
                Bạn có toàn quyền được biết, đồng ý hoặc rút lại sự đồng ý, truy cập và yêu cầu xóa dữ liệu liên quan đến mình. Bạn có thể tự xóa sạch toàn bộ dữ liệu lưu trên trình duyệt ngay bên dưới:
              </p>
              <button type="button" className="legal-delete-btn" onClick={handleClearLocalBrowserData}>
                <Trash2 size={14} />
                <span>Xóa toàn bộ dữ liệu đã lưu trên trình duyệt này</span>
              </button>

              <h3>5. Liên hệ về quyền riêng tư</h3>
              <p>Mọi thắc mắc hoặc yêu cầu hỗ trợ liên quan đến dữ liệu, vui lòng nhắn trực tiếp qua kênh chính thức <strong>Instagram {shopHandle}</strong>.</p>
            </>
          )}

          {tab === 'terms' && (
            <>
              <p className="legal-updated">Cập nhật lần cuối: Tháng 12/2026 · Tham chiếu Nghị định 52/2013/NĐ-CP, Nghị định 85/2021/NĐ-CP &amp; Luật Sở hữu trí tuệ.</p>

              <h3>1. Phạm vi hoạt động của website</h3>
              <p>
                Website <strong>{shopName} ({shopHandle})</strong> là trang trưng bày danh mục tham khảo, công cụ ước tính quy đổi giá KRW → VNĐ và hỗ trợ soạn tin nhắn tư vấn chuyển sang Instagram. Website <strong>không thực hiện giao dịch thanh toán trực tuyến</strong> và <strong>không xác lập đơn hàng có giá trị ràng buộc pháp lý trên web</strong>.
              </p>

              <h3>2. Quy định sử dụng &amp; Hành vi bị nghiêm cấm</h3>
              <ul>
                <li>Không sử dụng công cụ tự động (bot/crawler/scraper) để sao chép mã nguồn, giao diện hoặc làm quá tải hệ thống.</li>
                <li>Không gửi nội dung vi phạm pháp luật, lừa đảo, quấy rối hoặc chứa thông tin cá nhân của người khác vào khung chat/AI.</li>
                <li>Không cố tình dò mật khẩu hoặc truy cập trái phép vào khu vực Quản trị của shop.</li>
              </ul>

              <h3>3. Quyền sở hữu trí tuệ</h3>
              <p>
                Thiết kế giao diện, bố cục, nội dung biên tập gốc và logo thương hiệu <strong>{shopName}</strong> thuộc quyền quản lý của chủ website. Các tên thương hiệu Hàn Quốc (Olive Young, Daiso, Musinsa, Lotte Mart, SPAO, ARTBOX, Tamburins...) chỉ được dẫn chiếu với mục đích thông tin nơi mua hộ tại store gốc kèm hóa đơn mua lẻ.
              </p>
              <p>
                Bản nhạc nền dịp Năm Mới (<em>Auld Lang Syne</em> — Piano, Violin &amp; Cello) thuộc <strong>Phạm vi công cộng (Public Domain)</strong> từ Wikimedia Commons, sử dụng hợp pháp cho mục đích thương mại.
              </p>

              <h3>4. Liên kết bên thứ ba &amp; Giới hạn trách nhiệm</h3>
              <p>
                Khi bạn bấm sang Instagram hoặc dán link cửa hàng Hàn Quốc để ước tính giá, việc sử dụng nền tảng bên thứ ba tuân theo chính sách riêng của nền tảng đó. Mọi giao dịch mua hộ thực tế chỉ được hai bên xác nhận trực tiếp trên <strong>Instagram {shopHandle}</strong>.
              </p>
            </>
          )}

          {tab === 'disclaimer' && (
            <>
              <p className="legal-updated">Cập nhật lần cuối: Tháng 12/2026 · Tham chiếu Luật Quảng cáo &amp; Luật Bảo vệ quyền lợi người tiêu dùng.</p>

              <h3>1. Vai trò dịch vụ mua hộ trung gian (Personal Shopper)</h3>
              <p>
                <strong>{shopName} ({shopHandle})</strong> chỉ cung cấp dịch vụ mua hộ và hỗ trợ vận chuyển trung gian theo yêu cầu từ Hàn Quốc về Việt Nam — <strong>KHÔNG phải là nhà phân phối chính thức, đại lý ủy quyền hay đối tác trực thuộc</strong> của bất kỳ thương hiệu hoặc chuỗi bán lẻ nào được nhắc tới trên website.
              </p>

              <h3>2. Giá tham khảo &amp; Tỷ giá quy đổi</h3>
              <p>
                Các mức giá khoảng (ví dụ <em>từ X đến Y</em>) và kết quả từ công cụ tính giá Won chỉ mang tính chất <strong>tham khảo</strong> tại thời điểm xem, có thể thay đổi theo tỷ giá KRW/VNĐ, chương trình khuyến mãi tại cửa hàng Hàn và phụ phí cân nặng đối với hàng cồng kềnh. Giá chốt cuối cùng được shop báo trực tiếp qua Instagram trước khi mua hàng.
              </p>

              <h3>3. Nguồn hình ảnh sản phẩm</h3>
              <p>
                Mỗi sản phẩm đều có nhãn chú thích rõ: <strong>"Ảnh thực tế từ AIN"</strong> (ảnh tự chụp tại cửa hàng/kho) hoặc <strong>"Ảnh minh họa"</strong> (ảnh tham khảo mẫu mã; shop luôn gửi ảnh thật kèm hóa đơn khi xác nhận đơn).
              </p>

              <h3>4. Tư vấn từ Trợ lý AI</h3>
              <p>
                Trợ lý AI trên website chỉ mang tính chất gợi ý nhanh, không phải tư vấn y khoa, da liễu hay cam kết pháp lý. Với mỹ phẩm, thực phẩm hoặc hàng có yêu cầu dị ứng/kích thước riêng, bạn vui lòng kiểm tra kỹ bảng thành phần và xác nhận trực tiếp với chủ shop qua Instagram <strong>{shopHandle}</strong> trước khi chốt mua.
              </p>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
