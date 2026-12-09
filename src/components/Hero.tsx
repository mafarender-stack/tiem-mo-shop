import { Sparkles, MessageCircle, ShieldCheck, Gift } from 'lucide-react';
import type { ShopInfo } from '../types';

interface HeroProps {
  shop: ShopInfo;
  onOpenAiChat: () => void;
}

export function Hero({ shop, onOpenZalo, onOpenAiChat }: HeroProps & { onOpenZalo?: () => void }) {
  void onOpenZalo;
  return (
    <section id="top" className="hero">
      <div className="container hero-grid">
        <div>
          <div className="hero-note">
            <Sparkles size={14} />
            <span>Trưng bày đồ xinh · Chốt đơn trực tiếp qua Zalo</span>
          </div>

          <h1 className="hero-title">Những món nhỏ xinh cho ngày thêm ngọt.</h1>

          <p className="hero-sub">
            {shop.tagline}. Mọi món đều niêm yết mệnh giá rõ ràng, không cần giỏ hàng rườm rà trên
            web — chỉ cần chọn món bạn ưng hoặc hỏi bé Mơ AI rồi gửi thẳng sang Zalo của tiệm.
          </p>

          <div className="hero-actions">
            <a href="#san-pham" className="btn-primary">
              Khám phá đồ xinh
            </a>
            <button type="button" className="btn-soft" onClick={onOpenAiChat}>
              <Sparkles size={16} />
              <span>Nhờ AI gợi ý quà</span>
            </button>
          </div>

          <div className="hero-trust">
            <span>
              <MessageCircle size={15} />
              Nhắn Zalo trả lời nhanh
            </span>
            <span>
              <Gift size={15} />
              Gói quà &amp; viết thiệp miễn phí
            </span>
            <span>
              <ShieldCheck size={15} />
              Giá niêm yết rõ ràng
            </span>
          </div>
        </div>

        <div className="hero-media">
          <div className="hero-frame">
            <img
              src="/images/hero-boutique.jpg"
              alt="Góc trưng bày ly sứ, dâu tây tươi và trang sức xinh tại Tiệm Mơ"
            />
          </div>
          <div className="hero-status-chip">
            <span className="status-dot" aria-hidden="true" />
            <span>Zalo {shop.zaloDisplay} đang mở · {shop.hours}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
