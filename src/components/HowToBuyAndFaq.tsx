import { useState } from 'react';
import { ChevronDown, Instagram } from 'lucide-react';

interface HowToBuyAndFaqProps {
  shopName: string;
  shopHandle?: string;
  onOpenCustomPick: () => void;
}

export function HowToBuyAndFaq({
  shopName,
  shopHandle = '@ain2026_',
  onOpenCustomPick,
}: HowToBuyAndFaqProps) {
  const [openIdx, setOpenIdx] = useState<number | null>(0);

  const BUY_STEPS = [
    {
      num: '1',
      title: 'Nhắn gửi món bạn muốn mua',
      desc: `Chọn đồ trưng bày trên web hoặc gửi tên/ảnh món Hàn muốn pick sang ô nhắn tin để chuyển thẳng tới Instagram ${shopHandle}.`,
    },
    {
      num: '2',
      title: 'Shop tìm hàng, gửi ảnh & báo giá',
      desc: `${shopName} kiểm tra trực tiếp tại store Hàn Quốc, gửi ảnh xác nhận mẫu và báo giá trọn gói rõ ràng.`,
    },
    {
      num: '3',
      title: 'Chốt đơn & lên đơn ngay',
      desc: 'Sau khi ưng ý, bạn chuyển khoản cọc hoặc full qua hướng dẫn trên Instagram DM để shop tiến hành lên đơn.',
    },
    {
      num: '4',
      title: 'Nhận hàng & kiểm tra (7–14 ngày)',
      desc: 'Hàng về Việt Nam sau 7–14 ngày kể từ Thứ 2 tiếp theo, kèm ảnh bill store gốc để bạn kiểm tra an tâm.',
    },
  ];

  const FAQ_ITEMS = [
    {
      q: '1. Giá của sản phẩm có được công khai không?',
      a: `Có ạ! Mọi sản phẩm trưng bày trên web đều ghi rõ Giá cố định (nếu đã niêm yết sẵn) hoặc Khoảng giá VND tham khảo (nếu giá store Hàn biến động theo đợt/tỷ giá). Với các món pick theo yêu cầu, ${shopName} luôn gửi ảnh tại store và báo giá mua hộ + vận chuyển trọn gói trước khi chốt đơn.`,
    },
    {
      q: '2. Gửi hàng về thì bao lâu nhận được? Phí ship phải trả là bao nhiêu?',
      a: `Đơn pick từ Hàn Quốc về Việt Nam dự kiến trong 7–14 ngày kể từ Thứ 2 tiếp theo. Các món có sẵn được gửi nhanh nội thành. Phí ship nội địa được báo chính xác qua Instagram ${shopHandle} theo địa chỉ của bạn.`,
    },
    {
      q: '3. Chính sách hỗ trợ khách hàng như thế nào?',
      a: `${shopName} hỗ trợ khách hàng liên tục: Ngày thường từ 9h – 2h sáng, Cuối tuần từ 9h – 3h sáng. Shop luôn kiểm tra hàng, chụp ảnh thực tế trước khi gói quà hoặc giao đi để bạn an tâm kiểm tra trước khi nhận.`,
    },
    {
      q: '4. Có thể lấy bill của store được không?',
      a: `Hoàn toàn được ạ! ${shopName} cam kết mua hộ trực tiếp tại store chính hãng và hỗ trợ gửi ảnh bill mua lẻ tại Hàn Quốc để khách đối chiếu khi nhận hàng.`,
    },
    {
      q: `5. ${shopName} có phải cửa hàng phân phối chính thức của các thương hiệu Hàn Quốc không?`,
      a: `Không ạ! Trang web ${shopName} chỉ cung cấp dịch vụ mua hộ (personal shopper) và vận chuyển trung gian từ Hàn Quốc về Việt Nam theo yêu cầu của khách hàng — chúng tôi KHÔNG phải cửa hàng phân phối chính thức, đại lý ủy quyền hay đối tác trực thuộc của các thương hiệu/hệ thống bán lẻ được nhắc tên.`,
    },
  ];

  return (
    <>
      <section id="cach-mua" className="section">
        <div className="container">
          <div className="section-head">
            <div>
              <h2 className="section-title">How to buy · Cách mua hàng tại {shopName}</h2>
              <p className="section-desc">
                Web chỉ trưng bày sản phẩm và khoảng giá tham khảo — toàn bộ bước tìm đồ, xác nhận bill và
                chốt đơn đều thực hiện trực tiếp qua Instagram ({shopHandle}).
              </p>
            </div>

            <button type="button" className="btn-zalo-card" onClick={onOpenCustomPick}>
              <Instagram size={15} />
              <span>Nhờ {shopName} pick đồ Hàn qua IG</span>
            </button>
          </div>

          <div className="how-to-buy-grid">
            {BUY_STEPS.map((step) => (
              <div key={step.num} className="how-step-card" data-liquid="" data-tilt="soft" data-reveal="">
                <div className="step-badge">{step.num}</div>
                <h3>{step.title}</h3>
                <p>{step.desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section id="hoi-dap" className="section" style={{ paddingTop: '10px' }}>
        <div className="container">
          <div className="faq-card" data-liquid="" data-reveal="">
            <div className="section-head" style={{ marginBottom: '18px' }}>
              <div>
                <h2 className="section-title">From {shopName} · Q&amp;A?</h2>
                <p className="section-desc">
                  Những câu hỏi khách hay nhắn hỏi tụi mình trước khi đặt đồ Hàn &amp; quà tặng.
                </p>
              </div>
            </div>

            <div className="faq-list">
              {FAQ_ITEMS.map((item, idx) => {
                const isOpen = openIdx === idx;
                return (
                  <div key={item.q} className={`faq-item ${isOpen ? 'is-open' : ''}`}>
                    <button
                      type="button"
                      className="faq-trigger"
                      aria-expanded={isOpen}
                      onClick={() => setOpenIdx(isOpen ? null : idx)}
                    >
                      <span>{item.q}</span>
                      <ChevronDown size={17} className={`faq-chevron ${isOpen ? 'is-open' : ''}`} />
                    </button>
                    <div className={`faq-accordion ${isOpen ? 'is-open' : ''}`} aria-hidden={!isOpen}>
                      <div className="faq-accordion-inner">
                        <div className="faq-answer">{item.a}</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
