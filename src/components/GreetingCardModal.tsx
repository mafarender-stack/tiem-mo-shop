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

type CardTemplateId = 'seoul_blush' | 'cozy_crimson' | 'minimal_cream';

const TEMPLATES: Record<
  CardTemplateId,
  { label: string; bgTop: string; bgBot: string; cardBg: string; accent: string; text: string }
> = {
  seoul_blush: {
    label: 'Hoa Đào Seoul',
    bgTop: '#fff4f6',
    bgBot: '#fce0e7',
    cardBg: '#ffffff',
    accent: '#9c233b',
    text: '#3c1f24',
  },
  cozy_crimson: {
    label: 'Noel Kem Đỏ',
    bgTop: '#7c1222',
    bgBot: '#4c0a14',
    cardBg: '#fffaf8',
    accent: '#8f1526',
    text: '#3a1b20',
  },
  minimal_cream: {
    label: 'Minimalist Cream',
    bgTop: '#fcf8f2',
    bgBot: '#efe4d4',
    cardBg: '#ffffff',
    accent: '#6f4b28',
    text: '#3a2b1d',
  },
};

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
    ctx.strokeStyle = 'rgba(143, 21, 38, 0.16)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(126, 150, W - 252, H - 300, 32);
    ctx.stroke();
    ctx.restore();

    ctx.textAlign = 'center';
    ctx.fillStyle = t.accent;
    ctx.font = '700 28px "Be Vietnam Pro", sans-serif';
    ctx.fillText(`✿ ${shopName.toUpperCase()} · SPECIAL GIFT CARD ✿`, W / 2, 260);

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
