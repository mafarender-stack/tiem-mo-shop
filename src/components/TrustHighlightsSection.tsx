import { Award, Clock, Gift, Quote, Receipt } from 'lucide-react';

interface TrustHighlightsSectionProps {
  shopName: string;
}

const PROMISES = [
  {
    icon: Receipt,
    title: 'Đủ bill store Hàn Quốc',
    desc: 'Cam kết 100% hàng chính hãng tại Olive Young, Daiso, Musinsa, Lotte Mart… kèm ảnh bill gốc.',
  },
  {
    icon: Gift,
    title: 'Đóng gói quà & viết thiệp',
    desc: 'Hỗ trợ gói quà xinh tông kem đỏ & viết tay lời chúc theo yêu cầu hoàn toàn miễn phí.',
  },
  {
    icon: Clock,
    title: 'Trực hỗ trợ xuyên đêm',
    desc: 'Tư vấn & chụp mẫu liên tục 09:00 – 02:00 ngày thường và 09:00 – 03:00 cuối tuần.',
  },
  {
    icon: Award,
    title: 'Về Việt Nam đều mỗi tuần',
    desc: 'Đơn pick từ Seoul về tay khách sau 7–14 ngày kể từ Thứ 2 tiếp theo, cập nhật tiến độ rõ ràng.',
  },
];

const FEEDBACKS = [
  {
    quote:
      '“Mình đặt son Rom&nd với set hạnh nhân tặng sinh nhật bạn thân, AIN chụp sẵn ảnh bill Olive Young rồi gói kèm thiệp cực kỳ chỉn chu.”',
    author: 'Khánh Vy · Q.3, TP.HCM',
    tag: 'Pick mỹ phẩm & snack',
  },
  {
    quote:
      '“Lúc khuya 1h nhắn qua Instagram @rookie_club26 vẫn được tư vấn chọn size cardigan, có hẳn form đặt nhanh phòng lúc IG bị lag rất tiện.”',
    author: 'Minh Anh · Cầu Giấy, Hà Nội',
    tag: 'Pick áo cardigan & khăn len',
  },
  {
    quote:
      '“Nhờ AI chọn combo nến thơm đào sữa với dâu sấy, bạn gái mình thích mê luôn vì đồ nhẹ nhàng mà nhìn sang lắm.”',
    author: 'Hoàng Nam · Hải Châu, Đà Nẵng',
    tag: 'Combo quà tặng',
  },
];

export function TrustHighlightsSection({ shopName }: TrustHighlightsSectionProps) {
  return (
    <section className="section trust-section" aria-label="Cam kết và đánh giá khách hàng">
      <div className="container">
        <div className="trust-pillars-grid">
          {PROMISES.map((item) => {
            const IconComp = item.icon;
            return (
              <div key={item.title} className="trust-pillar-card">
                <span className="trust-pillar-icon" aria-hidden="true">
                  <IconComp size={18} />
                </span>
                <div>
                  <h3>{item.title}</h3>
                  <p>{item.desc}</p>
                </div>
              </div>
            );
          })}
        </div>

        <div className="feedback-wrap">
          <div className="feedback-head">
            <span className="feedback-kicker">Góc cảm nhận · Khách nhà {shopName}</span>
            <h2 className="section-title" style={{ margin: '6px 0 0', fontSize: 'clamp(21px, 2.6vw, 27px)' }}>
              Khách hàng nói gì sau khi nhận hàng Hàn?
            </h2>
          </div>

          <div className="feedback-grid">
            {FEEDBACKS.map((fb) => (
              <blockquote key={fb.author} className="feedback-card">
                <Quote size={16} className="feedback-quote-icon" aria-hidden="true" />
                <p>{fb.quote}</p>
                <footer>
                  <strong>{fb.author}</strong>
                  <span>{fb.tag}</span>
                </footer>
              </blockquote>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
