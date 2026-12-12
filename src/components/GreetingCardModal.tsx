import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Heart, Instagram, X } from 'lucide-react';

interface GreetingCardModalProps {
  open: boolean;
  shopName?: string;
  shopHandle?: string;
  initialMessage?: string;
  onClose: () => void;
  onAttachToIg: (formattedNote: string) => void;
  onToast: (msg: string) => void;
}

type CardTemplateId =
  | 'seoul_blush'
  | 'cozy_crimson'
  | 'minimal_cream'
  | 'birthday_peach'
  | 'cafe_latte'
  | 'lavender_dream'
  | 'matcha_jeju'
  | 'love_rose'
  | 'lunar_gold';

type MotifKind = 'sakura' | 'snow' | 'minimal' | 'confetti' | 'latte' | 'lavender' | 'matcha' | 'hearts' | 'lunar';

const TEMPLATES: Record<
  CardTemplateId,
  {
    label: string;
    bgTop: string;
    bgBot: string;
    cardBg: string;
    accent: string;
    text: string;
    motif: MotifKind;
    badgeText: string;
  }
> = {
  seoul_blush: {
    label: 'Hoa Đào Seoul',
    bgTop: '#fff4f6',
    bgBot: '#fbdce4',
    cardBg: '#ffffff',
    accent: '#a1233d',
    text: '#3c1f24',
    motif: 'sakura',
    badgeText: 'SEOUL BLOSSOM GIFT CARD',
  },
  cozy_crimson: {
    label: 'Noel Kem Đỏ',
    bgTop: '#7c1222',
    bgBot: '#460812',
    cardBg: '#fffaf8',
    accent: '#8f1526',
    text: '#3a1b20',
    motif: 'snow',
    badgeText: 'WINTER HOLIDAY WISHES',
  },
  minimal_cream: {
    label: 'Minimalist Cream',
    bgTop: '#fcf8f2',
    bgBot: '#ede0ce',
    cardBg: '#ffffff',
    accent: '#6f4b28',
    text: '#3a2b1d',
    motif: 'minimal',
    badgeText: 'SPECIAL GIFT CARD',
  },
  birthday_peach: {
    label: 'Sinh Nhật Pastel',
    bgTop: '#fff3eb',
    bgBot: '#ffdcc8',
    cardBg: '#fffdfc',
    accent: '#c44d34',
    text: '#3d241c',
    motif: 'confetti',
    badgeText: 'HAPPY BIRTHDAY WISH',
  },
  cafe_latte: {
    label: 'Gấu Nâu Latte',
    bgTop: '#f6ede4',
    bgBot: '#dfc9b4',
    cardBg: '#fffdf9',
    accent: '#7a4f30',
    text: '#3a2719',
    motif: 'latte',
    badgeText: 'COZY SEOUL CAFE NOTE',
  },
  lavender_dream: {
    label: 'Hoa Oải Hương',
    bgTop: '#f6f1fc',
    bgBot: '#e3d4f5',
    cardBg: '#ffffff',
    accent: '#6b4796',
    text: '#2e1e42',
    motif: 'lavender',
    badgeText: 'DREAMY LAVENDER CARD',
  },
  matcha_jeju: {
    label: 'Matcha Jeju',
    bgTop: '#eef8f1',
    bgBot: '#cde6d6',
    cardBg: '#fcfefd',
    accent: '#276846',
    text: '#1b3626',
    motif: 'matcha',
    badgeText: 'JEJU GREEN GARDEN NOTE',
  },
  love_rose: {
    label: 'Tình Yêu Rose',
    bgTop: '#fde9ee',
    bgBot: '#f5b8c7',
    cardBg: '#fffafb',
    accent: '#b52246',
    text: '#421421',
    motif: 'hearts',
    badgeText: 'WITH ALL MY LOVE',
  },
  lunar_gold: {
    label: 'Tết Đỏ Vàng',
    bgTop: '#9c1424',
    bgBot: '#650914',
    cardBg: '#fff9ef',
    accent: '#a86b14',
    text: '#3e1a16',
    motif: 'lunar',
    badgeText: 'HAPPY NEW YEAR · CHÚC MỪNG',
  },
};

const QUICK_WISH_PRESETS = [
  {
    id: 'bday',
    label: 'Sinh nhật',
    recipient: 'Chúc mừng sinh nhật thật rực rỡ!',
    wish: 'Chúc cậu tuổi mới luôn xinh đẹp, rạng rỡ, gặp thật nhiều điều may mắn và thích mê món quà chuẩn Hàn này nha!',
  },
  {
    id: 'love',
    label: 'Người yêu',
    recipient: 'Gửi người thương của mình',
    wish: 'Cảm ơn em đã luôn ở bên anh. Mong món quà nhỏ xinh này sẽ làm nụ cười của em thật ấm áp hôm nay!',
  },
  {
    id: 'bestie',
    label: 'Bạn thân',
    recipient: 'Tặng nhỏ bạn thân siêu xịn',
    wish: 'Không cần dịp gì đặc biệt, thấy món Hàn này hợp gu cậu quá nên chọn ngay tặng cậu nè — mãi keo nha!',
  },
  {
    id: 'thanks',
    label: 'Cảm ơn',
    recipient: 'Lời cảm ơn chân thành',
    wish: 'Chân thành cảm ơn sự đồng hành và giúp đỡ quý giá của bạn thời gian qua. Chúc bạn luôn bình an & thành công!',
  },
  {
    id: 'festive',
    label: 'Lễ / Tết',
    recipient: 'Mùa lễ ấm áp & an lành',
    wish: 'Chúc gia đình và bạn một mùa lễ mới ngập tràn niềm vui, hạnh phúc, sức khỏe dồi dào và vạn sự như ý!',
  },
];

function drawTemplateMotifs(ctx: CanvasRenderingContext2D, W: number, H: number, motif: MotifKind, accent: string) {
  ctx.save();
  if (motif === 'sakura') {
    const spots = [
      [190, 210, 14],
      [880, 230, 16],
      [210, 1110, 15],
      [875, 1080, 13],
      [830, 320, 9],
      [245, 990, 9],
    ];
    ctx.fillStyle = 'rgba(235, 132, 162, 0.25)';
    for (const [cx, cy, r] of spots) {
      for (let i = 0; i < 5; i++) {
        const ang = (i * Math.PI * 2) / 5;
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r, r * 0.65, r * 0.36, ang, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (motif === 'snow') {
    ctx.fillStyle = 'rgba(255, 224, 175, 0.45)';
    for (const [x, y, r] of [[190, 220, 7], [890, 220, 7], [190, 1120, 6], [890, 1120, 6], [540, 200, 9]]) {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (motif === 'confetti') {
    const palette = ['#f58b6c', '#f4b961', '#88c9a1', '#e78fb3', '#8fb6f2'];
    const dots = [
      [185, 220], [235, 245], [885, 215], [845, 265],
      [195, 1120], [240, 1090], [880, 1115], [840, 1075],
    ];
    dots.forEach(([x, y], idx) => {
      ctx.fillStyle = palette[idx % palette.length];
      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.arc(x, y, 8 + (idx % 3) * 3, 0, Math.PI * 2);
      ctx.fill();
    });
  } else if (motif === 'hearts') {
    ctx.fillStyle = 'rgba(210, 48, 92, 0.2)';
    for (const [x, y, s] of [[200, 230, 18], [880, 230, 18], [200, 1105, 15], [880, 1105, 15]]) {
      ctx.beginPath();
      ctx.arc(x - s * 0.45, y - s * 0.25, s * 0.5, 0, Math.PI * 2);
      ctx.arc(x + s * 0.45, y - s * 0.25, s * 0.5, 0, Math.PI * 2);
      ctx.lineTo(x, y + s * 0.85);
      ctx.closePath();
      ctx.fill();
    }
  } else if (motif === 'lunar') {
    ctx.strokeStyle = 'rgba(202, 138, 28, 0.52)';
    ctx.lineWidth = 4;
    ctx.strokeRect(142, 166, W - 284, H - 332);
    for (const [x, y] of [[142, 166], [W - 142, 166], [142, H - 166], [W - 142, H - 166]]) {
      ctx.fillStyle = 'rgba(202, 138, 28, 0.48)';
      ctx.fillRect(x - 10, y - 10, 20, 20);
    }
  } else if (motif === 'matcha' || motif === 'lavender') {
    ctx.strokeStyle = accent;
    ctx.globalAlpha = 0.22;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(170, 195, 48, 0, Math.PI * 0.5);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(W - 170, H - 195, 48, Math.PI, Math.PI * 1.5);
    ctx.stroke();
  } else if (motif === 'latte') {
    ctx.fillStyle = 'rgba(138, 92, 54, 0.16)';
    for (const [x, y] of [[190, 215], [890, 215], [190, 1125], [890, 1125]]) {
      ctx.beginPath();
      ctx.arc(x, y, 12, 0, Math.PI * 2);
      ctx.arc(x - 11, y - 10, 6, 0, Math.PI * 2);
      ctx.arc(x + 11, y - 10, 6, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const paragraphs = String(text || '').split('\n');
  const out: string[] = [];
  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) continue;
    let cur = '';
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width > maxW && cur) {
        out.push(cur);
        cur = w;
        if (out.length >= maxLines) return out;
      } else {
        cur = test;
      }
    }
    if (cur && out.length < maxLines) out.push(cur);
    if (out.length >= maxLines) return out;
  }
  return out;
}

export function GreetingCardModal({
  open,
  shopName = 'AIN',
  shopHandle = '@ain2026_',
  initialMessage = '',
  onClose,
  onAttachToIg,
  onToast,
}: GreetingCardModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [templateId, setTemplateId] = useState<CardTemplateId>('seoul_blush');
  const [recipient, setRecipient] = useState('Gửi cậu thật nhiều niềm vui');
  const [wishText, setWishText] = useState(
    () =>
      initialMessage.trim() ||
      'Mong món quà nhỏ chuẩn Hàn này sẽ mang đến thật nhiều nụ cười ấm áp cho bạn hôm nay nhé!',
  );
  const [sender, setSender] = useState('From your special someone');

  const drawCard = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const W = 1080;
    const H = 1350;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const t = TEMPLATES[templateId];
    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, t.bgTop);
    grad.addColorStop(1, t.bgBot);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    // Inner Paper Card
    ctx.save();
    ctx.shadowColor = 'rgba(40, 12, 18, 0.16)';
    ctx.shadowBlur = 40;
    ctx.shadowOffsetY = 16;
    ctx.beginPath();
    ctx.roundRect(96, 120, W - 192, H - 240, 44);
    ctx.fillStyle = t.cardBg;
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.strokeStyle = t.accent;
    ctx.globalAlpha = 0.2;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(126, 150, W - 252, H - 300, 32);
    ctx.stroke();
    ctx.restore();

    drawTemplateMotifs(ctx, W, H, t.motif, t.accent);

    ctx.textAlign = 'center';
    ctx.fillStyle = t.accent;
    ctx.font = '700 26px "Be Vietnam Pro", sans-serif';
    ctx.fillText(`✿ ${shopName.toUpperCase()} · ${t.badgeText} ✿`, W / 2, 260);

    ctx.fillStyle = t.text;
    ctx.font = '700 48px "Playfair Display", Georgia, serif';
    const titleLines = wrapLines(ctx, recipient || 'Dành tặng bạn', W - 320, 2);
    let y = 370;
    for (const line of titleLines) {
      ctx.fillText(line, W / 2, y);
      y += 62;
    }

    ctx.strokeStyle = 'rgba(143, 21, 38, 0.25)';
    ctx.beginPath();
    ctx.moveTo(W / 2 - 120, y + 10);
    ctx.lineTo(W / 2 + 120, y + 10);
    ctx.stroke();

    ctx.font = '500 36px "Be Vietnam Pro", sans-serif';
    const bodyLines = wrapLines(ctx, wishText, W - 320, 8);
    y += 90;
    for (const line of bodyLines) {
      ctx.fillText(line, W / 2, y);
      y += 56;
    }

    ctx.fillStyle = t.accent;
    ctx.font = 'italic 600 34px "Playfair Display", Georgia, serif';
    ctx.fillText(`— ${sender.trim() || 'Thân mến'} —`, W / 2, H - 270);

    ctx.fillStyle = 'rgba(90, 58, 63, 0.65)';
    ctx.font = '500 22px "Be Vietnam Pro", sans-serif';
    ctx.fillText(`Gói quà & viết thiệp bởi ${shopName} (${shopHandle})`, W / 2, H - 195);
  }, [recipient, sender, shopHandle, shopName, templateId, wishText]);

  useEffect(() => {
    if (open) drawCard();
  }, [open, drawCard]);

  if (!open) return null;

  function handleDownloadCard() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const url = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = url;
    a.download = `AIN-Thiep-Chuc-${Date.now()}.png`;
    a.click();
    onToast('Đã tải ảnh thiệp chúc mừng chuẩn Hàn!');
  }

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Thiết kế thiệp chúc mừng online"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal-card ecard-modal-card">
        <button type="button" className="modal-close" onClick={onClose} aria-label="Đóng">
          <X size={18} />
        </button>

        <div className="story-studio-grid ecard-modal-grid" style={{ maxHeight: 'none' }}>
          <div className="story-studio-controls">
            <strong
              style={{
                fontSize: '18px',
                fontFamily: 'var(--font-display)',
                color: 'var(--ain-burgundy)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '7px',
                paddingRight: '34px',
              }}
            >
              <Heart size={18} />
              <span>Tạo thiệp chúc mừng viết tay / E-Card</span>
            </strong>
            <p style={{ margin: 0, fontSize: '13px', color: 'var(--ink-muted)' }}>
              Tải ảnh thiệp gửi online hoặc đính kèm thẳng lời nhắn để {shopName} chép tay vào thiệp giấy khi gói quà nha.
            </p>

            <div style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ink-muted)' }}>
              Chọn mẫu thiệp (9 phong cách Hàn Quốc):
            </div>
            <div className="studio-chips">
              {(Object.keys(TEMPLATES) as CardTemplateId[]).map((tid) => (
                <button
                  key={tid}
                  type="button"
                  className={`studio-chip ${templateId === tid ? 'active' : ''}`}
                  onClick={() => setTemplateId(tid)}
                >
                  {TEMPLATES[tid].label}
                </button>
              ))}
            </div>

            <div className="ecard-wish-presets">
              <span style={{ fontSize: '11.5px', fontWeight: 600, color: 'var(--ink-soft)' }}>Gợi ý nhanh:</span>
              {QUICK_WISH_PRESETS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="quick-msg-chip"
                  onClick={() => {
                    setRecipient(p.recipient);
                    setWishText(p.wish);
                  }}
                >
                  + {p.label}
                </button>
              ))}
            </div>

            <label className="story-field">
              <span>Tiêu đề thiệp / Tên người nhận</span>
              <input
                type="text"
                className="chat-input"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
              />
            </label>

            <label className="story-field">
              <span>Lời chúc</span>
              <textarea
                className="studio-textarea"
                style={{ minHeight: '96px' }}
                value={wishText}
                onChange={(e) => setWishText(e.target.value)}
              />
            </label>

            <label className="story-field">
              <span>Ký tên người gửi</span>
              <input
                type="text"
                className="chat-input"
                value={sender}
                onChange={(e) => setSender(e.target.value)}
              />
            </label>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '4px' }}>
              <button type="button" className="btn-pick-card" onClick={handleDownloadCard}>
                <Download size={14} />
                <span>Tải ảnh thiệp PNG</span>
              </button>
              <button
                type="button"
                className="btn-zalo-card"
                onClick={() => {
                  onAttachToIg(
                    `Gửi thiệp kèm đơn (${TEMPLATES[templateId].label}):\n"${recipient} — ${wishText}" (${sender})`,
                  );
                  onClose();
                }}
              >
                <Instagram size={14} />
                <span>Đính kèm lời chúc vào đơn IG</span>
              </button>
            </div>
          </div>

          <div className="story-preview-wrap">
            <canvas ref={canvasRef} className="story-canvas-preview" style={{ aspectRatio: '4 / 5', maxWidth: '280px' }} />
          </div>
        </div>
      </div>
    </div>
  );
}
