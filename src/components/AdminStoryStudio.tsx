import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, RefreshCw, Sparkles } from 'lucide-react';
import type { GiftCombo, Product, ShopInfo } from '../types';
import { formatVnd } from '../utils/instagram';

interface AdminStoryStudioProps {
  shop: ShopInfo;
  products: Product[];
  combos?: GiftCombo[];
  onToast: (msg: string) => void;
}

type StoryThemeId = 'blush_studio' | 'velvet_burgundy' | 'ivory_gold';

const STORY_THEMES: Record<
  StoryThemeId,
  { label: string; bgTop: string; bgBottom: string; cardBg: string; accent: string; textMain: string; textSub: string; pillBg: string }
> = {
  blush_studio: {
    label: 'Seoul Blush Kem Hồng',
    bgTop: '#fff7f8',
    bgBottom: '#fce4ea',
    cardBg: '#ffffff',
    accent: '#8f1526',
    textMain: '#3c1f24',
    textSub: '#7a5259',
    pillBg: '#fdf0f3',
  },
  velvet_burgundy: {
    label: 'Rượu Vang Sang Trọng',
    bgTop: '#72101e',
    bgBottom: '#430912',
    cardBg: '#fffaf8',
    accent: '#8f1526',
    textMain: '#38181d',
    textSub: '#704d52',
    pillBg: '#f9e4e8',
  },
  ivory_gold: {
    label: 'Kem Sữa Champagne',
    bgTop: '#fcf8f2',
    bgBottom: '#f2e6d8',
    cardBg: '#ffffff',
    accent: '#7c4c24',
    textMain: '#3b2b1e',
    textSub: '#7a6554',
    pillBg: '#f8efe4',
  },
};

function loadHtmlImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.closePath();
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = String(text || '').trim().split(/\s+/);
  const lines: string[] = [];
  let cur = '';
  for (const word of words) {
    const test = cur ? `${cur} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && cur) {
      lines.push(cur);
      cur = word;
      if (lines.length >= maxLines) break;
    } else {
      cur = test;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

export function AdminStoryStudio({
  shop,
  products,
  combos = [],
  onToast,
}: AdminStoryStudioProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [sourceType, setSourceType] = useState<'product' | 'combo'>('product');
  const [selectedId, setSelectedId] = useState<string>(() => products[0]?.id || '');
  const [themeId, setThemeId] = useState<StoryThemeId>('blush_studio');
  const [kicker, setKicker] = useState<string>('PICK HÀN CHÍNH HÃNG · CÓ BILL STORE');
  const [noteLine, setNoteLine] = useState<string>('Nhắn Instagram để kiểm tra mẫu & báo phí ship nha!');
  const [rendering, setRendering] = useState(false);

  const itemsList = sourceType === 'combo' && combos.length > 0 ? combos : products;
  const activeItem = itemsList.find((x) => x.id === selectedId) || itemsList[0] || null;

  useEffect(() => {
    if (sourceType === 'combo' && combos.length > 0 && !combos.some((c) => c.id === selectedId)) {
      setSelectedId(combos[0].id);
    } else if (sourceType === 'product' && products.length > 0 && !products.some((p) => p.id === selectedId)) {
      setSelectedId(products[0].id);
    }
  }, [sourceType, combos, products, selectedId]);

  const drawPoster = useCallback(async () => {
    const canvas = canvasRef.current;
    if (!canvas || !activeItem) return;
    setRendering(true);
    try {
      const W = 1080;
      const H = 1920;
      canvas.width = W;
      canvas.height = H;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const theme = STORY_THEMES[themeId];
      const igHandle = shop.handle || `@${shop.instagramHandle || 'ain2026_'}`;

      // 1. Background gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
      bgGrad.addColorStop(0, theme.bgTop);
      bgGrad.addColorStop(1, theme.bgBottom);
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, W, H);

      // Subtle decorative circles
      ctx.fillStyle = themeId === 'velvet_burgundy' ? 'rgba(255,255,255,0.06)' : 'rgba(143,21,38,0.05)';
      ctx.beginPath();
      ctx.arc(170, 220, 260, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(940, 1680, 310, 0, Math.PI * 2);
      ctx.fill();

      // 2. Top Brand Header
      ctx.textAlign = 'center';
      ctx.fillStyle = themeId === 'velvet_burgundy' ? '#fff7f8' : theme.accent;
      ctx.font = '700 44px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText(`${shop.name || 'AIN'} · SEOUL STUDIO`, W / 2, 140);

      ctx.fillStyle = themeId === 'velvet_burgundy' ? '#f7d6dc' : theme.textSub;
      ctx.font = '600 28px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText(kicker.trim() || 'PICK ĐỒ HÀN CHÍNH HÃNG', W / 2, 198);

      // 3. Main Boutique Card
      const cardX = 88;
      const cardY = 250;
      const cardW = W - 176;
      const cardH = 1320;
      ctx.save();
      ctx.shadowColor = 'rgba(40, 12, 18, 0.16)';
      ctx.shadowBlur = 44;
      ctx.shadowOffsetY = 18;
      drawRoundedRect(ctx, cardX, cardY, cardW, cardH, 48);
      ctx.fillStyle = theme.cardBg;
      ctx.fill();
      ctx.restore();

      // 4. Product Image Box inside Card
      const imgPad = 44;
      const imgX = cardX + imgPad;
      const imgY = cardY + imgPad;
      const imgSize = cardW - imgPad * 2;
      const imgUrl =
        'imageUrl' in activeItem
          ? activeItem.imageUrl || '/images/prod-gift-box.jpg'
          : activeItem.image || '/images/prod-gift-box.jpg';

      const [prodImg, qrImg] = await Promise.all([
        loadHtmlImage(imgUrl),
        loadHtmlImage(`/api/instagram-qr.svg?t=${encodeURIComponent(igHandle)}`),
      ]);

      ctx.save();
      drawRoundedRect(ctx, imgX, imgY, imgSize, imgSize, 36);
      ctx.clip();
      ctx.fillStyle = theme.pillBg;
      ctx.fillRect(imgX, imgY, imgSize, imgSize);
      if (prodImg) {
        const ratio = Math.max(imgSize / prodImg.width, imgSize / prodImg.height);
        const dw = prodImg.width * ratio;
        const dh = prodImg.height * ratio;
        ctx.drawImage(prodImg, imgX + (imgSize - dw) / 2, imgY + (imgSize - dh) / 2, dw, dh);
      } else {
        ctx.fillStyle = theme.accent;
        ctx.font = '700 42px "Be Vietnam Pro", sans-serif';
        ctx.fillText(shop.name || 'AIN', W / 2, imgY + imgSize / 2);
      }
      ctx.restore();

      // Small illustration watermark badge
      ctx.save();
      drawRoundedRect(ctx, imgX + 26, imgY + imgSize - 74, 440, 48, 24);
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.fill();
      ctx.fillStyle = theme.textMain;
      ctx.textAlign = 'left';
      ctx.font = '600 22px "Be Vietnam Pro", sans-serif';
      ctx.fillText('✨ Ảnh minh hoạ · Shop gửi ảnh bill thật', imgX + 46, imgY + imgSize - 42);
      ctx.restore();

      // 5. Title + Price + Note inside Card
      let cursorY = imgY + imgSize + 68;
      const badgeText =
        'badge' in activeItem && activeItem.badge
          ? activeItem.badge
          : sourceType === 'combo'
            ? 'Set quà ưu đãi'
            : 'Mới về kệ AIN';

      ctx.save();
      ctx.textAlign = 'center';
      ctx.font = '700 24px "Be Vietnam Pro", sans-serif';
      const badgeW = Math.min(460, ctx.measureText(badgeText).width + 54);
      drawRoundedRect(ctx, (W - badgeW) / 2, cursorY - 36, badgeW, 52, 26);
      ctx.fillStyle = theme.pillBg;
      ctx.fill();
      ctx.fillStyle = theme.accent;
      ctx.fillText(badgeText, W / 2, cursorY - 2);
      ctx.restore();

      cursorY += 68;
      ctx.textAlign = 'center';
      ctx.fillStyle = theme.textMain;
      ctx.font = '700 46px "Playfair Display", Georgia, serif';
      const titleLines = wrapTextLines(ctx, activeItem.name, cardW - 100, 2);
      for (const line of titleLines) {
        ctx.fillText(line, W / 2, cursorY);
        cursorY += 56;
      }

      cursorY += 16;
      const pMin =
        'comboPriceMin' in activeItem
          ? activeItem.comboPriceMin
          : activeItem.priceMin || activeItem.price;
      const pMax =
        'comboPriceMax' in activeItem
          ? activeItem.comboPriceMax
          : activeItem.priceMax || activeItem.price;
      const isFixed = Math.round(pMin || 0) === Math.round(pMax || pMin || 0);
      const priceStr = isFixed ? formatVnd(pMin) : `~${formatVnd(pMin)} – ${formatVnd(pMax)}`;

      ctx.save();
      ctx.font = '700 44px "Be Vietnam Pro", sans-serif';
      const priceW = Math.min(cardW - 100, ctx.measureText(priceStr).width + 76);
      drawRoundedRect(ctx, (W - priceW) / 2, cursorY - 12, priceW, 84, 24);
      ctx.fillStyle = theme.accent;
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(priceStr, W / 2, cursorY + 45);
      ctx.restore();

      cursorY += 108;
      ctx.fillStyle = theme.textSub;
      ctx.font = '500 24px "Be Vietnam Pro", sans-serif';
      ctx.fillText(
        isFixed
          ? 'Giá cố định · Dịch vụ mua hộ tại store Hàn có bill'
          : '*Giá mang tính chất tham khảo · Dịch vụ mua hộ chuẩn Hàn',
        W / 2,
        cursorY,
      );

      cursorY += 46;
      ctx.font = '500 26px "Be Vietnam Pro", sans-serif';
      const noteLines = wrapTextLines(ctx, noteLine, cardW - 120, 2);
      for (const line of noteLines) {
        ctx.fillText(line, W / 2, cursorY);
        cursorY += 36;
      }

      // 6. Bottom Footer CTA + Live QR Code
      const footerY = 1625;
      const boxW = 904;
      const boxX = 88;
      ctx.save();
      drawRoundedRect(ctx, boxX, footerY, boxW, 210, 36);
      ctx.fillStyle = themeId === 'velvet_burgundy' ? 'rgba(255,255,255,0.96)' : '#ffffff';
      ctx.fill();
      ctx.restore();

      if (qrImg) {
        ctx.save();
        drawRoundedRect(ctx, boxX + 28, footerY + 25, 160, 160, 20);
        ctx.clip();
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(boxX + 28, footerY + 25, 160, 160);
        ctx.drawImage(qrImg, boxX + 28, footerY + 25, 160, 160);
        ctx.restore();
      }

      ctx.textAlign = 'left';
      ctx.fillStyle = theme.accent;
      ctx.font = '700 34px "Be Vietnam Pro", sans-serif';
      ctx.fillText(`Chốt đơn trực tiếp qua IG ${igHandle}`, boxX + 216, footerY + 86);

      ctx.fillStyle = theme.textSub;
      ctx.font = '500 25px "Be Vietnam Pro", sans-serif';
      ctx.fillText(`Hỗ trợ: ${shop.hours || '9h–2h (T2–T6) · 9h–3h (Cuối tuần)'}`, boxX + 216, footerY + 132);
      ctx.fillText('Quét QR hoặc bấm link trên Bio để đặt món ngay!', boxX + 216, footerY + 170);
    } finally {
      setRendering(false);
    }
  }, [activeItem, kicker, noteLine, shop, sourceType, themeId]);

  useEffect(() => {
    void drawPoster();
  }, [drawPoster]);

  function handleDownloadPng() {
    const canvas = canvasRef.current;
    if (!canvas || !activeItem) return;
    try {
      const url = canvas.toDataURL('image/png');
      const a = document.createElement('a');
      a.href = url;
      a.download = `AIN-Story-${activeItem.id}.png`;
      a.click();
      onToast(`Đã tải ảnh Story 9:16 cho "${activeItem.name}"!`);
    } catch {
      onToast('Không xuất được ảnh từ trình duyệt — hãy thử chọn mẫu có ảnh nội bộ.');
    }
  }

  return (
    <div className="story-studio-grid">
      <div className="story-studio-controls">
        <strong style={{ fontSize: '14px', color: 'var(--ain-burgundy)', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
          <Sparkles size={15} />
          <span>Studio tạo ảnh Story Instagram (9:16 · 1080×1920)</span>
        </strong>
        <p style={{ margin: 0, fontSize: '12.5px', color: 'var(--ink-muted)' }}>
          Tự xuất ảnh đẹp chuẩn tông {shop.name || 'AIN'} kèm khoảng giá tham khảo &amp; mã QR Instagram — đăng thẳng Story/Reels không cần mở Canva.
        </p>

        <div className="story-type-switch">
          <button
            type="button"
            className={`admin-tab-btn ${sourceType === 'product' ? 'active' : ''}`}
            onClick={() => setSourceType('product')}
          >
            Sản phẩm lẻ ({products.length})
          </button>
          <button
            type="button"
            className={`admin-tab-btn ${sourceType === 'combo' ? 'active' : ''}`}
            onClick={() => setSourceType('combo')}
            disabled={combos.length === 0}
          >
            Set Combo ({combos.length})
          </button>
        </div>

        <label className="story-field">
          <span>Chọn {sourceType === 'combo' ? 'Combo' : 'sản phẩm'} muốn tạo ảnh</span>
          <select
            className="catalog-select"
            value={activeItem?.id || ''}
            onChange={(e) => setSelectedId(e.target.value)}
          >
            {itemsList.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>

        <div className="story-field">
          <span>Màu nền Poster</span>
          <div className="studio-chips">
            {(Object.keys(STORY_THEMES) as StoryThemeId[]).map((tid) => (
              <button
                key={tid}
                type="button"
                className={`studio-chip ${themeId === tid ? 'active' : ''}`}
                onClick={() => setThemeId(tid)}
              >
                {STORY_THEMES[tid].label}
              </button>
            ))}
          </div>
        </div>

        <label className="story-field">
          <span>Dòng tiêu đề nhỏ phía trên</span>
          <input
            type="text"
            className="chat-input"
            value={kicker}
            onChange={(e) => setKicker(e.target.value)}
          />
        </label>

        <label className="story-field">
          <span>Dòng ghi chú kêu gọi nhắn tin</span>
          <input
            type="text"
            className="chat-input"
            value={noteLine}
            onChange={(e) => setNoteLine(e.target.value)}
          />
        </label>

        <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '4px' }}>
          <button
            type="button"
            className="btn-pick-card"
            onClick={() => void drawPoster()}
            disabled={rendering}
          >
            <RefreshCw size={14} />
            <span>{rendering ? 'Đang vẽ...' : 'Làm mới khung'}</span>
          </button>
          <button
            type="button"
            className="btn-primary"
            onClick={handleDownloadPng}
            disabled={!activeItem || rendering}
          >
            <Download size={15} />
            <span>Tải ảnh Story PNG (1080×1920)</span>
          </button>
        </div>
      </div>

      <div className="story-preview-wrap">
        <canvas ref={canvasRef} className="story-canvas-preview" />
      </div>
    </div>
  );
}
