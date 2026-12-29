import { Award, Clock, Gift, Receipt } from 'lucide-react';

interface TrustHighlightsSectionProps {
  shopName?: string;
}

const PROMISES = [
  {
    icon: Receipt,
    title: 'Đủ bill store Hàn Quốc',
    desc: 'Mua trực tiếp tại Olive Young, Daiso, Musinsa, Lotte Mart… kèm ảnh bill store gốc để kiểm tra.',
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

export function TrustHighlightsSection(_props: TrustHighlightsSectionProps) {
  return (
    <section className="section trust-section" aria-label="Cam kết dịch vụ tại AIN">
      <div className="container">
        <div className="trust-pillars-grid">
          {PROMISES.map((item) => {
            const IconComp = item.icon;
            return (
              <div key={item.title} className="trust-pillar-card" data-liquid="" data-tilt="soft" data-reveal="">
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
      </div>
    </section>
  );
}
