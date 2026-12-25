import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRightLeft,
  Copy,
  FileText,
  ImagePlus,
  Instagram,
  MessageCircle,
  Paperclip,
  QrCode,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { AiDocumentAttachment, AiImageAttachment, AiStatusResponse, AiVisualImage, InquiryItem, Product, ShopInfo } from '../types';
import { prepareAiDocumentAttachment, prepareAiImageAttachment } from '../utils/imageCompress';
import { tryBrowserKeylessAiChat } from '../utils/browserFreeAi';
import { getOrCreateLiveRoomId, LIVE_ROOM_STORAGE_KEY } from '../utils/liveRoom';
import {
  buildInstagramOrderMessage,
  buildInstagramProfileUrl,
  cleanHandle,
  copyTextSafely,
  formatHandleDisplay,
  formatPriceRangeOrFixed,
  formatVnd,
  openInstagramWithMessage,
  sendAnonymousIgPing,
} from '../utils/instagram';

export type ChatTab = 'live' | 'zalo' | 'ai';

interface LiveChatMessage {
  id: string;
  sender: 'buyer' | 'seller';
  text: string;
  createdAt: string;
}

interface AdminFloatingRoom {
  roomId: string;
  label: string;
  unreadForAdmin: number;
  lastMessageText: string;
  messages: LiveChatMessage[];
}

const QUICK_LIVE_CHIPS = [
  'Shop ơi, mẫu này còn nhận pick không ạ?',
  'Tư vấn giúp mình chọn quà tặng nhé!',
  'Hàng Hàn về khoảng mấy ngày ạ?',
];

const OWNER_QUICK_REPLY_CHIPS = [
  'Còn nhận pick nha bạn! Nhắn IG @ain2026_ để shop gửi ảnh bill & chốt nhé.',
  'Hàng Hàn về đợt thứ 2 khoảng 7–14 ngày ạ!',
  'Bạn muốn tầm giá hoặc món gì để shop tư vấn thêm nha?',
];

interface FloatingChatZaloProps {
  open: boolean;
  activeTab: ChatTab;
  shop: ShopInfo;
  products: Product[];
  aiStatus: AiStatusResponse | null;
  inquiryItems: InquiryItem[];
  aiCartItems?: InquiryItem[];
  draftNote: string;
  livePrefillText?: string;
  onOpenChange: (open: boolean) => void;
  onTabChange: (tab: ChatTab) => void;
  onDraftNoteChange: (val: string) => void;
  onUpdateQty: (productId: string, delta: number) => void;
  onRemoveItem: (productId: string) => void;
  onClearItems: () => void;
  onInspectProduct: (product: Product) => void;
  onGoToQuickOrder?: (productSummary: string) => void;
  isAdmin?: boolean;
  hideLauncher?: boolean;
  onPingSent?: () => void;
  onOpenAdminChat?: () => void;
  onToast: (msg: string) => void;
}

interface AiMessage {
  id: string;
  role: 'user' | 'bot';
  text: string;
  matchedProducts?: Product[];
  visualImages?: AiVisualImage[];
  attachmentNotices?: string[];
  attachedImageUrls?: string[];
  attachedDocName?: string;
  model?: string;
}

const QUICK_ZALO_CHIPS = [
  'Kiểm tra giúp mình còn hàng không ạ?',
  'Nhờ shop gói quà và viết thiệp giúp mình nhé!',
  'Tư vấn ship nhanh nội thành hôm nay nha.',
];

const QUICK_AI_PROMPTS = [
  'Decor bàn học pastel, cho xem ảnh mẫu',
  'Nhìn giỏ hàng của mình & phối thêm',
  'Kể câu đùa vui hoặc thả thính nhẹ đi!',
];

const ADMIN_QUICK_AI_PROMPTS = [
  'Hế lô, tóm tắt nhanh tình trạng shop hôm nay',
  'Viết caption Instagram cho combo ăn vặt Hàn 250k',
  'Soạn mẫu trả lời khách hỏi hàng Hàn về mấy ngày',
];

function buildWelcomeAiMessage(adminMode: boolean, shopName: string, shopHandle: string): AiMessage {
  if (adminMode) {
    return {
      id: 'welcome',
      role: 'bot',
      text: `Chào Chủ shop (${shopName})! Em là Trợ lý AI nội bộ — hiện đang ở chế độ Chủ shop. Anh/chị cần em tóm tắt tình trạng kho & tin nhắn chờ, viết caption Instagram hay soạn mẫu trả lời khách thì nhắn em nha!`,
    };
  }
  return {
    id: 'welcome',
    role: 'bot',
    text: `Chào bạn, mình là trợ lý AI của ${shopName} (${shopHandle || '@ain2026_'})! Bạn muốn tìm đồ ăn vặt, mỹ phẩm, đồ trang trí, lưu niệm, quần áo hay nhờ pick đồ chính hãng từ Hàn Quốc để mình tư vấn rồi chuyển thẳng sang Instagram bà chủ nha?`,
  };
}

export function FloatingChatZalo({
  open,
  activeTab,
  shop,
  products,
  aiStatus,
  inquiryItems,
  aiCartItems,
  draftNote,
  livePrefillText,
  onOpenChange,
  onTabChange,
  onDraftNoteChange,
  onUpdateQty,
  onRemoveItem,
  onClearItems,
  onInspectProduct,
  onGoToQuickOrder,
  isAdmin = false,
  hideLauncher = false,
  onPingSent,
  onOpenAdminChat,
  onToast,
}: FloatingChatZaloProps) {
  const [showQr, setShowQr] = useState(false);

  const [liveRoomId, setLiveRoomId] = useState<string>(() => getOrCreateLiveRoomId());
  const [liveMessages, setLiveMessages] = useState<LiveChatMessage[]>([]);
  const [liveInput, setLiveInput] = useState('');
  const [liveSending, setLiveSending] = useState(false);
  const [liveUnread, setLiveUnread] = useState(0);
  const [adminRooms, setAdminRooms] = useState<AdminFloatingRoom[]>([]);
  const [adminSelectedRoomId, setAdminSelectedRoomId] = useState('');
  const [adminUnreadTotal, setAdminUnreadTotal] = useState(0);
  const liveEndRef = useRef<HTMLDivElement | null>(null);
  const lastSellerMsgIdRef = useRef('');

  const [aiMessages, setAiMessages] = useState<AiMessage[]>(() => [
    buildWelcomeAiMessage(isAdmin, shop.name, shop.handle || '@ain2026_'),
  ]);
  const [aiInput, setAiInput] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [liveModel, setLiveModel] = useState('');
  const [zoomImage, setZoomImage] = useState<AiVisualImage | null>(null);
  const [aiPendingImages, setAiPendingImages] = useState<AiImageAttachment[]>([]);
  const [aiPendingDoc, setAiPendingDoc] = useState<AiDocumentAttachment | null>(null);
  const [aiAttachBusy, setAiAttachBusy] = useState(false);
  const aiImageInputRef = useRef<HTMLInputElement | null>(null);
  const aiDocInputRef = useRef<HTMLInputElement | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!zoomImage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setZoomImage(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [zoomImage]);
  const qrRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setAiMessages([buildWelcomeAiMessage(isAdmin, shop.name, shop.handle || '@ain2026_')]);
  }, [isAdmin, shop.name, shop.handle]);

  useEffect(() => {
    if (livePrefillText && livePrefillText.trim()) {
      setLiveInput(livePrefillText.trim());
    }
  }, [livePrefillText]);
  const igUsername = cleanHandle(shop.instagramHandle || shop.handle);
  const igDisplay = formatHandleDisplay(igUsername);
  const igProfileHref =
    shop.instagramUrl && /^https:\/\//i.test(shop.instagramUrl)
      ? shop.instagramUrl
      : buildInstagramProfileUrl(igUsername);
  const baseQr = shop.instagramQrImage || '/api/instagram-qr.svg';
  const qrChatMsg = getComposedMessage().trim().slice(0, 900);
  const igQrSrc = baseQr.startsWith('/api/instagram-qr.svg')
    ? `/api/instagram-qr.svg?m=${encodeURIComponent(qrChatMsg)}`
    : baseQr;
  const qrBridgeHref = `/qr-order?m=${encodeURIComponent(qrChatMsg)}`;

  useEffect(() => {
    if (aiStatus?.active_model && !liveModel) {
      setLiveModel(aiStatus.active_model);
    }
  }, [aiStatus?.active_model, liveModel]);

  useEffect(() => {
    if (!showQr) return;
    requestAnimationFrame(() => {
      qrRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }, [showQr]);

  useEffect(() => {
    if (activeTab === 'ai' && open) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
    if (activeTab === 'live' && open) {
      liveEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [aiMessages, liveMessages, activeTab, open]);

  useEffect(() => {
    if (isAdmin) return;
    if (!liveRoomId) return;
    let active = true;
    const isViewingLive = open && activeTab === 'live';

    async function pollLiveMessages() {
      try {
        const res = await fetch(
          `/api/live-chat/messages?roomId=${encodeURIComponent(liveRoomId)}&markRead=${isViewingLive ? '1' : '0'}`,
        ).then((r) => r.json());
        if (!active || !res?.ok) return;
        const msgs: LiveChatMessage[] = Array.isArray(res.messages) ? res.messages : [];
        setLiveMessages(msgs);
        setLiveUnread(isViewingLive ? 0 : Number(res.unreadForBuyer || 0));
        const newestSeller = [...msgs].reverse().find((m) => m.sender === 'seller');
        if (newestSeller && newestSeller.id !== lastSellerMsgIdRef.current) {
          if (!isViewingLive && (lastSellerMsgIdRef.current || Number(res.unreadForBuyer || 0) > 0)) {
            onToast(`💬 Chủ shop ${shop.name} vừa nhắn tin cho bạn!`);
          }
          lastSellerMsgIdRef.current = newestSeller.id;
        }
      } catch {
        // ignore transient poll errors
      }
    }

    pollLiveMessages();
    const timer = setInterval(pollLiveMessages, isViewingLive ? 2500 : 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isAdmin, liveRoomId, open, activeTab, shop.name, onToast]);

  useEffect(() => {
    if (!isAdmin) {
      setAdminRooms([]);
      setAdminUnreadTotal(0);
      return;
    }
    let active = true;
    const isViewingAdminLive = open && activeTab === 'live';

    async function pollAdminRooms() {
      try {
        const res = await fetch('/api/admin/live-chat/rooms').then((r) => r.json());
        if (!active || !res?.ok) return;
        const list: AdminFloatingRoom[] = Array.isArray(res.rooms) ? res.rooms : [];
        setAdminRooms(list);
        setAdminUnreadTotal(Number(res.totalUnreadForAdmin || 0));
        setAdminSelectedRoomId((prev) => {
          if (prev && list.some((r) => r.roomId === prev)) return prev;
          return list[0]?.roomId || '';
        });
      } catch {
        // ignore
      }
    }

    pollAdminRooms();
    const timer = setInterval(pollAdminRooms, isViewingAdminLive ? 3000 : 8000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [isAdmin, open, activeTab]);

  async function selectAdminRoom(roomId: string) {
    setAdminSelectedRoomId(roomId);
    try {
      const res = await fetch(`/api/admin/live-chat/rooms/${encodeURIComponent(roomId)}/read`, {
        method: 'POST',
      }).then((r) => r.json());
      if (res?.ok && Array.isArray(res.rooms)) {
        setAdminRooms(res.rooms);
        setAdminUnreadTotal(Number(res.totalUnreadForAdmin || 0));
        onPingSent?.();
      }
    } catch {
      // ignore
    }
  }

  async function sendSellerReplyFromFloating(rawText: string) {
    const clean = rawText.trim();
    const targetRoomId = adminSelectedRoomId || adminRooms[0]?.roomId || '';
    if (!clean || !targetRoomId || liveSending) return;
    setLiveSending(true);
    try {
      const resp = await fetch(`/api/admin/live-chat/rooms/${encodeURIComponent(targetRoomId)}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: clean }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Chưa gửi được trả lời.');
      }
      if (data.room) {
        setAdminRooms((prev) =>
          prev.map((r) => (r.roomId === data.room.roomId ? data.room : r)),
        );
      }
      setLiveInput('');
      onPingSent?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Chưa gửi được trả lời.');
    } finally {
      setLiveSending(false);
    }
  }

  async function sendLiveMessage(rawText: string, includeInquiry = false) {
    const clean = rawText.trim();
    if (!clean || liveSending) return;
    setLiveSending(true);
    try {
      const resp = await fetch('/api/live-chat/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          roomId: liveRoomId || undefined,
          text: clean,
          productNames: includeInquiry ? inquiryItems.slice(0, 3).map((i) => i.product.name) : [],
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Chưa gửi được tin nhắn.');
      }
      if (data.roomId && data.roomId !== liveRoomId) {
        setLiveRoomId(data.roomId);
        try {
          sessionStorage.setItem(LIVE_ROOM_STORAGE_KEY, data.roomId);
        } catch {
          // ignore
        }
      }
      if (data.message) {
        setLiveMessages((prev) => [...prev, data.message]);
      }
      setLiveInput('');
      if (data.hadPii) {
        onToast('SĐT/Email đã tự che ẩn bảo mật — hãy chuyển sang IG @ain2026_ để gửi thông tin giao nhận nha!');
      } else if (!isAdmin) {
        onToast(`Đã gửi tới ${shop.name} & bắn thông báo Email cho chủ shop!`);
      }
      onPingSent?.();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Chưa gửi được tin nhắn.');
    } finally {
      setLiveSending(false);
    }
  }

  const totalEstimate = inquiryItems.reduce(
    (sum, item) => sum + item.product.price * item.quantity,
    0,
  );

  function getComposedMessage(): string {
    return buildInstagramOrderMessage({
      items: inquiryItems,
      customMessage: draftNote,
      shopName: shop.name,
      handle: igUsername,
    });
  }

  async function handleCopyDraftOnly() {
    const fullMessage = getComposedMessage();
    const ok = await copyTextSafely(fullMessage);
    onToast(ok ? 'Đã chép nội dung tin nhắn — chỉ cần dán vào IG DM!' : 'Không sao chép được tự động, bạn copy thủ công giúp mình nhé.');
  }

  async function handleSendToZalo() {
    if (!isAdmin) {
      sendAnonymousIgPing('chat_ig', inquiryItems).then(() => onPingSent?.());
    }
    const fullMessage = getComposedMessage();
    const { copied } = await openInstagramWithMessage(igUsername, fullMessage, igProfileHref);
    onToast(
      copied
        ? `Đã chép tin nhắn & mở Instagram ${igDisplay} — bấm nút 'Nhắn tin' rồi dán (Ctrl+V) gửi shop nha!`
        : `Đang mở Instagram ${igDisplay} — bấm 'Nhắn tin' để chat với ${shop.name}!`,
    );
  }

  async function handleChatPickImages(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setAiAttachBusy(true);
    try {
      const remaining = Math.max(0, 2 - aiPendingImages.length);
      if (remaining === 0) {
        onToast('Gửi tối đa 2 ảnh mỗi lượt nha.');
        return;
      }
      const next: AiImageAttachment[] = [];
      for (const file of Array.from(fileList).slice(0, remaining)) {
        next.push(await prepareAiImageAttachment(file));
      }
      setAiPendingImages((prev) => [...prev, ...next].slice(0, 2));
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không xử lý được ảnh.');
    } finally {
      setAiAttachBusy(false);
      if (aiImageInputRef.current) aiImageInputRef.current.value = '';
    }
  }

  async function handleChatPickDoc(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setAiAttachBusy(true);
    try {
      const prepared = await prepareAiDocumentAttachment(fileList[0]);
      setAiPendingDoc(prepared);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Không đọc được tài liệu.');
    } finally {
      setAiAttachBusy(false);
      if (aiDocInputRef.current) aiDocInputRef.current.value = '';
    }
  }

  async function sendAiPrompt(promptText: string) {
    const clean = promptText.trim();
    const sentImages = aiPendingImages;
    const sentDoc = aiPendingDoc;
    const hasUpload = sentImages.length > 0 || Boolean(sentDoc);
    if ((!clean && !hasUpload) || aiLoading) return;

    const displayText =
      clean ||
      (sentImages.length > 0 && sentDoc
        ? `Xem ${sentImages.length} ảnh & file "${sentDoc.name}" tư vấn giúp mình nhé.`
        : sentImages.length > 0
          ? `Xem ${sentImages.length} ảnh này, tư vấn decor hoặc tìm mẫu tương tự giúp mình nhé.`
          : `Đọc file "${sentDoc?.name}" và tư vấn giúp mình nhé.`);

    const userMsg: AiMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      text: displayText,
      attachedImageUrls: sentImages.map((i) => i.dataUrl),
      attachedDocName: sentDoc?.name,
    };
    const nextHistory = [...aiMessages, userMsg];
    setAiMessages(nextHistory);
    setAiInput('');
    setAiPendingImages([]);
    setAiPendingDoc(null);
    setAiLoading(true);

    const cartForAi = aiCartItems || inquiryItems;
    try {
      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          message: clean,
          images: sentImages.map((img) => ({
            name: img.name,
            dataUrl: img.dataUrl,
            visualMeta: img.visualMeta,
          })),
          document: sentDoc
            ? {
                name: sentDoc.name,
                mimeType: sentDoc.mimeType,
                textContent: sentDoc.textContent,
                base64Data: sentDoc.base64Data,
              }
            : null,
          history: nextHistory.slice(-8).map((m) => ({ role: m.role, text: m.text })),
          cartItems: isAdmin
            ? []
            : cartForAi.map((i) => ({
                id: i.product.id,
                name: i.product.name,
                category: i.product.category,
                price: i.product.price,
                quantity: i.quantity,
              })),
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        throw new Error(data.error || 'Trợ lý AIN chưa phản hồi được.');
      }
      let finalReply: string = data.reply;
      let finalMatched: Product[] = data.matchedProducts || [];
      let finalModel: string = data.model || '';
      const isServerAdmin = isAdmin || data.role === 'admin';

      if (!isServerAdmin && !hasUpload && data.provider === 'tiemmo_local_rag') {
        const browserAi = await tryBrowserKeylessAiChat({
          message: displayText,
          history: nextHistory.slice(-8).map((m) => ({ role: m.role, text: m.text })),
          products,
          cartItems: cartForAi,
          shopName: shop.name,
        });
        if (browserAi) {
          finalReply = browserAi.reply;
          if (browserAi.matchedProducts.length > 0) {
            finalMatched = browserAi.matchedProducts;
          }
          finalModel = browserAi.model;
        }
      }

      if (finalModel) setLiveModel(finalModel);
      setAiMessages((prev) => [
        ...prev,
        {
          id: `b-${Date.now()}`,
          role: 'bot',
          text: finalReply,
          matchedProducts: finalMatched,
          visualImages: Array.isArray(data.visualImages) ? data.visualImages : [],
          attachmentNotices: Array.isArray(data.attachmentNotices) ? data.attachmentNotices : [],
          model: finalModel,
        },
      ]);
    } catch (err) {
      setAiMessages((prev) => [
        ...prev,
        {
          id: `b-err-${Date.now()}`,
          role: 'bot',
          text:
            err instanceof Error
              ? err.message
              : 'Trợ lý AIN đang bận một chút, bạn bấm sang tab Nhắn thẳng IG hoặc điền Form đặt nhanh nha.',
        },
      ]);
    } finally {
      setAiLoading(false);
    }
  }

  function handleTransferAiReplyToZalo(msg: AiMessage) {
    const itemsText =
      msg.matchedProducts && msg.matchedProducts.length > 0
        ? msg.matchedProducts
            .map((p) => `- ${p.name} (${formatPriceRangeOrFixed(p.price, p.priceMin, p.priceMax)})`)
            .join('\n')
        : '';
    const drafted = itemsText
      ? `AI nhà AIN gợi ý giúp mình các món này:\n${itemsText}\n\nNhờ ${igDisplay} tìm hàng, gửi ảnh bill và báo giá giúp mình nhé!`
      : `Mình vừa hỏi AI nhà ${shop.name}:\n${msg.text}\n\nNhờ ${igDisplay} tư vấn thêm qua Instagram nhé!`;
    onDraftNoteChange(drafted);
    onTabChange('zalo');
    onToast('Đã đưa gợi ý AI sang khung gửi Instagram!');
  }

  if (!open) {
    if (hideLauncher) return null;
    return (
      <button
        type="button"
        className="floating-launcher"
        onClick={() => onOpenChange(true)}
        aria-label="Mở hộp chat Instagram và trợ lý AI"
      >
        <img src={shop.avatarImage || '/images/ain-avatar.jpg'} alt={`Trợ lý ${shop.name}`} />
        <span className="launcher-label">{isAdmin ? 'Trả lời khách' : 'Chat Shop & AI'}</span>
        {(isAdmin ? adminUnreadTotal : inquiryItems.length + liveUnread) > 0 && (
          <span className="nav-count-pill">{isAdmin ? adminUnreadTotal : inquiryItems.length + liveUnread}</span>
        )}
      </button>
    );
  }

  return (
    <aside className="chatbox-panel" aria-label="Hộp chat Instagram và trợ lý AI">
      <div className="chatbox-head">
        <div className="chatbox-head-info">
          <img src={shop.avatarImage || '/images/ain-avatar.jpg'} alt={shop.name} />
          <div>
            <div style={{ fontFamily: 'var(--font-display)', fontWeight: 700, fontSize: '15px' }}>
              {shop.name} · Instagram &amp; Trợ lý AI
            </div>
            <small style={{ fontSize: '12px' }}>
              IG {igDisplay} · Trả lời nhanh
            </small>
          </div>
        </div>
        <button
          type="button"
          className="modal-close"
          style={{ position: 'static', width: '32px', height: '32px' }}
          onClick={() => onOpenChange(false)}
          aria-label="Thu gọn hộp chat"
        >
          <X size={16} />
        </button>
      </div>

      <div className="chatbox-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'live'}
          className={`chat-tab-btn ${activeTab === 'live' ? 'active' : ''}`}
          onClick={() => onTabChange('live')}
        >
          <MessageCircle size={14} />
          <span>
            {isAdmin
              ? `Trả lời${adminUnreadTotal > 0 ? ` (${adminUnreadTotal})` : ''}`
              : `Chat Shop${liveUnread > 0 ? ` (${liveUnread})` : ''}`}
          </span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'zalo'}
          className={`chat-tab-btn ${activeTab === 'zalo' ? 'active' : ''}`}
          onClick={() => onTabChange('zalo')}
        >
          <Instagram size={14} />
          <span>Nhắn IG</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'ai'}
          className={`chat-tab-btn ${activeTab === 'ai' ? 'active' : ''}`}
          onClick={() => onTabChange('ai')}
        >
          <Sparkles size={14} />
          <span>Trợ lý AI</span>
        </button>
      </div>

      {activeTab === 'live' ? (
        isAdmin ? (
          (() => {
            const activeRoom =
              adminRooms.find((r) => r.roomId === adminSelectedRoomId) || adminRooms[0] || null;
            return (
              <>
                <div className="chatbox-body" style={{ flex: 1 }}>
                  <div className="admin-role-banner">
                    <span>
                      Chế độ <strong>Chủ shop ({shop.name})</strong>
                    </span>
                    {onOpenAdminChat && (
                      <button
                        type="button"
                        onClick={onOpenAdminChat}
                        style={{
                          border: '1px solid var(--border-tint-rose)',
                          background: 'var(--surface-chip)',
                          color: 'var(--ain-burgundy)',
                          borderRadius: '999px',
                          padding: '3px 9px',
                          fontSize: '11.5px',
                          fontWeight: 700,
                        }}
                      >
                        Mở bảng lớn
                      </button>
                    )}
                  </div>

                  {adminRooms.length > 0 && (
                    <div className="admin-floating-rooms">
                      {adminRooms.map((r) => (
                        <button
                          key={r.roomId}
                          type="button"
                          className={`admin-floating-room-pill ${activeRoom?.roomId === r.roomId ? 'active' : ''}`}
                          onClick={() => selectAdminRoom(r.roomId)}
                        >
                          <span>{r.label}</span>
                          {r.unreadForAdmin > 0 && (
                            <span style={{ fontWeight: 800 }}>({r.unreadForAdmin})</span>
                          )}
                        </button>
                      ))}
                    </div>
                  )}

                  {activeRoom ? (
                    <>
                      <div className="quick-msg-chips">
                        {(shop.quickReplies && shop.quickReplies.length > 0
                          ? shop.quickReplies
                          : OWNER_QUICK_REPLY_CHIPS
                        ).map((chip) => (
                          <button
                            key={chip}
                            type="button"
                            className="quick-msg-chip"
                            disabled={liveSending}
                            onClick={() => sendSellerReplyFromFloating(chip)}
                          >
                            {chip.slice(0, 34)}...
                          </button>
                        ))}
                      </div>

                      <div className="live-chat-box">
                        {activeRoom.messages.map((m) => (
                          <div
                            key={m.id}
                            className={`live-msg-row ${m.sender === 'seller' ? 'buyer' : 'seller'}`}
                          >
                            <div
                              className={`live-msg-bubble ${m.sender === 'seller' ? 'buyer' : 'seller'}`}
                            >
                              <div className="live-msg-meta">
                                {m.sender === 'seller'
                                  ? `Chủ shop (${shop.name})`
                                  : `${activeRoom.label} (Khách)`}{' '}
                                ·{' '}
                                {new Date(m.createdAt).toLocaleTimeString('vi-VN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </div>
                              <div>{m.text}</div>
                            </div>
                          </div>
                        ))}
                        <div ref={liveEndRef} />
                      </div>
                    </>
                  ) : (
                    <div className="live-chat-box">
                      <div className="live-chat-empty">
                        Chưa có khách nào nhắn trên web lúc này. Bạn có thể mở tab <strong>Ẩn danh (Incognito)</strong> để thử đóng vai khách nhắn vào nhé!
                      </div>
                    </div>
                  )}
                </div>

                <form
                  className="ai-chat-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    sendSellerReplyFromFloating(liveInput);
                  }}
                >
                  <input
                    type="text"
                    className="chat-input"
                    placeholder={
                      activeRoom
                        ? `Trả lời ${activeRoom.label} với tư cách Chủ shop...`
                        : 'Chờ khách nhắn vào để trả lời...'
                    }
                    value={liveInput}
                    disabled={!activeRoom}
                    onChange={(e) => setLiveInput(e.target.value)}
                    aria-label="Nhập câu trả lời của chủ shop"
                  />
                  <button
                    type="submit"
                    className="btn-primary"
                    style={{ padding: '10px 14px', borderRadius: '13px' }}
                    disabled={liveSending || !activeRoom || !liveInput.trim()}
                    aria-label="Gửi trả lời cho khách"
                  >
                    <Send size={15} />
                  </button>
                </form>
              </>
            );
          })()
        ) : (
          <>
            <div className="chatbox-body" style={{ flex: 1 }}>
              <div className="live-privacy-note">
                <ShieldCheck size={14} style={{ flexShrink: 0, color: 'var(--color-success-ink)' }} />
                <span>
                  Nhắn tin trực tiếp với chủ shop trên web (tự xoá sau 2 giờ). Cần gửi địa chỉ/SĐT chốt đơn hãy bấm sang <strong>Nhắn IG</strong>.
                </span>
              </div>

              {inquiryItems.length > 0 && (
                <button
                  type="button"
                  className="btn-pick-card"
                  style={{ width: '100%', justifyContent: 'center', fontSize: '12px', padding: '7px 10px' }}
                  disabled={liveSending}
                  onClick={() =>
                    sendLiveMessage(
                      `Mình đang quan tâm ${inquiryItems.length} món đã chọn, shop kiểm tra hàng giúp mình nhé!`,
                      true,
                    )
                  }
                >
                  <Send size={13} />
                  <span>Gửi danh sách {inquiryItems.length} món vào chat ngay</span>
                </button>
              )}

              <div className="quick-msg-chips">
                {QUICK_LIVE_CHIPS.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    className="quick-msg-chip"
                    disabled={liveSending}
                    onClick={() => sendLiveMessage(chip)}
                  >
                    {chip}
                  </button>
                ))}
              </div>

              <div className="live-chat-box">
                {liveMessages.length === 0 ? (
                  <div className="live-chat-empty">
                    Chào bạn! Nhắn câu hỏi bên dưới — chủ shop {shop.name} sẽ nhận thông báo qua Email tức thì và trả lời lại ngay tại khung này nha.
                  </div>
                ) : (
                  liveMessages.map((m) => (
                    <div key={m.id} className={`live-msg-row ${m.sender}`}>
                      <div className={`live-msg-bubble ${m.sender}`}>
                        <div className="live-msg-meta">
                          {m.sender === 'buyer' ? 'Bạn (Khách)' : `Chủ shop ${shop.name}`} ·{' '}
                          {new Date(m.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                        </div>
                        <div>{m.text}</div>
                      </div>
                    </div>
                  ))
                )}
                <div ref={liveEndRef} />
              </div>
            </div>

            <form
              className="ai-chat-form"
              onSubmit={(e) => {
                e.preventDefault();
                sendLiveMessage(liveInput);
              }}
            >
              <input
                type="text"
                className="chat-input"
                placeholder="Nhắn trực tiếp cho chủ shop (không ghi SĐT)..."
                value={liveInput}
                onChange={(e) => setLiveInput(e.target.value)}
                aria-label="Nhập tin nhắn trực tiếp cho shop"
              />
              <button
                type="submit"
                className="btn-primary"
                style={{ padding: '10px 14px', borderRadius: '13px' }}
                disabled={liveSending || !liveInput.trim()}
                aria-label="Gửi tin nhắn cho shop"
              >
                <Send size={15} />
              </button>
            </form>
          </>
        )
      ) : activeTab === 'zalo' ? (
        <div className="chatbox-body">
          {inquiryItems.length > 0 && (
            <div className="zalo-items-box">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: '12.5px',
                  fontWeight: 600,
                }}
              >
                <span>Món bạn đang chọn hỏi ({inquiryItems.length})</span>
                <button
                  type="button"
                  onClick={onClearItems}
                  style={{
                    border: 'none',
                    background: 'none',
                    color: 'var(--ink-muted)',
                    fontSize: '12px',
                  }}
                >
                  Xóa hết
                </button>
              </div>

              {inquiryItems.map((entry) => (
                <div key={entry.product.id} className="zalo-item-row">
                  <span style={{ flex: 1, fontWeight: 500 }}>{entry.product.name}</span>
                  <div className="qty-stepper" style={{ transform: 'scale(0.88)' }}>
                    <button
                      type="button"
                      onClick={() => onUpdateQty(entry.product.id, -1)}
                      aria-label="Giảm"
                    >
                      −
                    </button>
                    <span>{entry.quantity}</span>
                    <button
                      type="button"
                      onClick={() => onUpdateQty(entry.product.id, 1)}
                      aria-label="Tăng"
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(entry.product.id)}
                    aria-label={`Bỏ ${entry.product.name}`}
                    style={{ border: 'none', background: 'none', color: 'var(--ink-soft)' }}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}

              <div
                style={{
                  borderTop: '1px dashed var(--border-warm)',
                  paddingTop: '6px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '13px',
                  fontWeight: 700,
                }}
              >
                <span>Tổng tạm tính</span>
                <span>{formatVnd(totalEstimate)}</span>
              </div>
            </div>
          )}

          <div>
            <div style={{ fontSize: '12.5px', fontWeight: 600, marginBottom: '6px' }}>
              Mẫu câu hỏi nhanh
            </div>
            <div className="quick-msg-chips">
              {QUICK_ZALO_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  className="quick-msg-chip"
                  onClick={() =>
                    onDraftNoteChange(draftNote ? `${draftNote}\n${chip}` : chip)
                  }
                >
                  + {chip}
                </button>
              ))}
            </div>
          </div>

          <textarea
            className="chat-textarea"
            placeholder={`Nhập lời nhắn hoặc món cần pick gửi tới ${shop.name} (${igDisplay}) — tin nhắn chỉ tạo trên máy bạn, không lưu trên web...`}
            value={draftNote}
            onChange={(e) => {
              onDraftNoteChange(e.target.value);
            }}
            aria-label="Lời nhắn gửi tới shop"
          />

          <div className="chat-sent-banner" style={{ fontWeight: 500 }}>
            <ShieldCheck size={14} />
            <span>Tin nhắn chỉ tạo trên trình duyệt của bạn, không lưu dữ liệu cá nhân trên web.</span>
          </div>

          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              type="button"
              className="btn-primary"
              style={{ flex: 1, minHeight: '42px', justifyContent: 'center' }}
              onClick={handleSendToZalo}
            >
              <Instagram size={16} />
              <span>Sao chép &amp; Mở DM {igDisplay}</span>
            </button>

            <button
              type="button"
              className="btn-pick-card"
              onClick={handleCopyDraftOnly}
              title="Sao chép nội dung tin nhắn"
              aria-label="Sao chép nội dung tin nhắn"
            >
              <Copy size={15} />
            </button>

            <button
              type="button"
              className="btn-pick-card"
              onClick={() => setShowQr((v) => !v)}
              aria-expanded={showQr}
              title={`Hiện mã QR Instagram ${igDisplay}`}
            >
              <QrCode size={16} />
              <span>QR</span>
            </button>
          </div>

          {showQr && (
            <div ref={qrRef} className="qr-card">
              <img
                src={igQrSrc}
                alt={`Mã QR đặt hàng & mở Instagram ${igDisplay}`}
                className="ig-qr-photo"
              />
              <span>
                Quét mã QR bằng điện thoại để <strong>tự sao chép tin nhắn đang soạn</strong> &amp; chuyển thẳng tới{' '}
                <strong>{igDisplay}</strong>
              </span>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', justifyContent: 'center' }}>
                <a
                  href={qrBridgeHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: '12px', fontWeight: 700, color: 'var(--ain-burgundy)' }}
                >
                  Thử trang quét QR ↗
                </a>
                <a
                  href={igProfileHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ fontSize: '12px', fontWeight: 600, color: 'var(--ink-muted)' }}
                >
                  Mở Instagram {igDisplay} →
                </a>
              </div>
            </div>
          )}

          {onGoToQuickOrder && (
            <button
              type="button"
              className="chat-backup-order-link"
              onClick={() => {
                const summary =
                  inquiryItems.length > 0
                    ? inquiryItems.map((e) => `${e.quantity}x ${e.product.name}`).join(', ')
                    : draftNote.trim();
                onOpenChange(false);
                onGoToQuickOrder(summary);
              }}
            >
              Muốn chọn nhiều món ghép đơn? Mở khung soạn đơn gửi IG →
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="chatbox-body">
            <div className="admin-role-banner" style={{ marginBottom: '8px' }}>
              <span>
                {isAdmin ? (
                  <>
                    🛡️ Trợ lý AI · Chế độ <strong>Chủ shop (Admin)</strong>
                  </>
                ) : (
                  <>
                    🛍️ Trợ lý AI · Chế độ <strong>Khách hàng</strong>
                  </>
                )}
              </span>
            </div>
            {!isAdmin && (aiCartItems || inquiryItems).length > 0 && (
              <div
                style={{
                  marginBottom: '8px',
                  padding: '6px 10px',
                  borderRadius: '9px',
                  border: '1px solid var(--border-tint-rose)',
                  background: 'var(--surface-tint-rose)',
                  fontSize: '12px',
                  color: 'var(--ain-burgundy)',
                  fontWeight: 600,
                }}
              >
                🛍️ AI thấy {(aiCartItems || inquiryItems).reduce((s, i) => s + i.quantity, 0)} món trong giỏ (~
                {formatVnd((aiCartItems || inquiryItems).reduce((s, i) => s + i.product.price * i.quantity, 0))})
              </div>
            )}
            <div className="quick-msg-chips">
              {(isAdmin ? ADMIN_QUICK_AI_PROMPTS : QUICK_AI_PROMPTS).map((q) => (
                <button
                  key={q}
                  type="button"
                  className="quick-msg-chip"
                  onClick={() => sendAiPrompt(q)}
                >
                  {q}
                </button>
              ))}
            </div>

            <div className="ai-messages">
              {aiMessages.map((msg) => (
                <div key={msg.id} className={`ai-bubble ${msg.role}`}>
                  {msg.role === 'user' && ((msg.attachedImageUrls && msg.attachedImageUrls.length > 0) || msg.attachedDocName) && (
                    <div className="ai-chat-sent-attach">
                      {msg.attachedImageUrls?.map((u, idx) => (
                        <img key={`${msg.id}-img-${idx}`} src={u} alt="Ảnh bạn gửi" className="ai-chat-sent-thumb" />
                      ))}
                      {msg.attachedDocName && (
                        <span className="ai-chat-sent-doc">
                          <FileText size={11} />
                          <span>{msg.attachedDocName}</span>
                        </span>
                      )}
                    </div>
                  )}
                  {msg.role === 'bot' && Array.isArray(msg.attachmentNotices) && msg.attachmentNotices.length > 0 && (
                    <div className="ai-chat-notices">
                      {msg.attachmentNotices.map((n, idx) => (
                        <span key={`${idx}-${n}`}>{n}</span>
                      ))}
                    </div>
                  )}
                  <div>{msg.text}</div>

                  {msg.role === 'bot' && Array.isArray(msg.visualImages) && msg.visualImages.length > 0 && (
                    <div className="ai-chat-visual-grid">
                      {msg.visualImages.map((img, idx) => (
                        <button
                          key={`${img.url}-${idx}`}
                          type="button"
                          className="ai-chat-visual-btn"
                          onClick={() => setZoomImage(img)}
                          aria-label={`Phóng to ${img.caption || `ảnh gợi ý ${idx + 1}`}`}
                        >
                          <img
                            src={img.url}
                            alt={img.caption || `Ảnh gợi ý ${idx + 1}`}
                            loading="lazy"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              const el = e.currentTarget;
                              if (!el.dataset.fb) {
                                el.dataset.fb = '1';
                                el.src = '/images/prod-tulip-lamp.jpg';
                              }
                            }}
                          />
                        </button>
                      ))}
                    </div>
                  )}

                  {msg.role === 'bot' && msg.matchedProducts && msg.matchedProducts.length > 0 && (
                    <div className="ai-matched-products">
                      {msg.matchedProducts.map((p) => (
                        <div
                          key={p.id}
                          className="ai-mini-card"
                          style={{ cursor: 'pointer' }}
                          onClick={() => onInspectProduct(p)}
                        >
                          <img src={p.image} alt={p.name} />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div
                              style={{
                                fontWeight: 600,
                                fontSize: '12.5px',
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {p.name}
                            </div>
                            <div style={{ fontSize: '12px', color: 'var(--ink-muted)' }}>
                              {formatVnd(p.price)} / {p.unit}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {msg.role === 'bot' && msg.id !== 'welcome' && (
                    isAdmin ? (
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextSafely(msg.text);
                          onToast(
                            ok
                              ? 'Đã sao chép nội dung từ Trợ lý AI!'
                              : 'Không sao chép tự động được, bạn copy thủ công giúp mình nhé.',
                          );
                        }}
                        style={{
                          marginTop: '8px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '5px 10px',
                          borderRadius: '8px',
                          border: '1px solid var(--border-tint-rose)',
                          background: 'var(--surface-chip)',
                          color: 'var(--ain-burgundy)',
                          fontSize: '12px',
                          fontWeight: 600,
                        }}
                      >
                        <Copy size={12} />
                        <span>Sao chép nội dung</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleTransferAiReplyToZalo(msg)}
                        style={{
                          marginTop: '8px',
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: '5px',
                          padding: '5px 10px',
                          borderRadius: '8px',
                          border: '1px solid var(--border-tint-rose)',
                          background: 'var(--surface-chip)',
                          color: 'var(--ain-burgundy)',
                          fontSize: '12px',
                          fontWeight: 600,
                        }}
                      >
                        <ArrowRightLeft size={12} />
                        <span>Chuyển sang Instagram</span>
                      </button>
                    )
                  )}
                </div>
              ))}

              {aiLoading && (
                <div className="ai-bubble bot ain-typing-bubble" role="status" aria-live="polite">
                  <span className="ain-typing-indicator" aria-hidden="true">
                    <span className="ain-typing-dot" />
                    <span className="ain-typing-dot" />
                    <span className="ain-typing-dot" />
                  </span>
                  <span className="ain-typing-label">
                    {isAdmin ? 'AIN đang xử lý cho Chủ shop...' : 'AIN đang gõ...'}
                  </span>
                </div>
              )}
              <div ref={messagesEndRef} />
            </div>
          </div>

          {(aiPendingImages.length > 0 || aiPendingDoc) && (
            <div className="ai-chat-attach-strip">
              {aiPendingImages.map((img) => (
                <div key={img.id} className="ai-attach-thumb is-mini">
                  <img src={img.dataUrl} alt={img.name} />
                  <button
                    type="button"
                    className="ai-attach-remove"
                    aria-label={`Xóa ảnh ${img.name}`}
                    onClick={() => setAiPendingImages((prev) => prev.filter((x) => x.id !== img.id))}
                  >
                    <X size={10} />
                  </button>
                </div>
              ))}
              {aiPendingDoc && (
                <span className="ai-attach-doc-chip is-mini">
                  <FileText size={12} />
                  <span>{aiPendingDoc.name}</span>
                  <button
                    type="button"
                    className="ai-attach-doc-remove"
                    aria-label={`Xóa file ${aiPendingDoc.name}`}
                    onClick={() => setAiPendingDoc(null)}
                  >
                    <X size={10} />
                  </button>
                </span>
              )}
            </div>
          )}

          <form
            className="ai-chat-form"
            onSubmit={(e) => {
              e.preventDefault();
              sendAiPrompt(aiInput);
            }}
          >
            <input
              ref={aiImageInputRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              onChange={(e) => void handleChatPickImages(e.target.files)}
            />
            <input
              ref={aiDocInputRef}
              type="file"
              accept=".pdf,.docx,.xlsx,.txt,.md,.csv,.json"
              hidden
              onChange={(e) => void handleChatPickDoc(e.target.files)}
            />
            <button
              type="button"
              className="ai-chat-icon-btn"
              onClick={() => aiImageInputRef.current?.click()}
              disabled={aiAttachBusy || aiPendingImages.length >= 2}
              title="Thêm ảnh chụp (tối đa 2)"
              aria-label="Thêm ảnh chụp cho AI"
            >
              <ImagePlus size={16} />
            </button>
            <button
              type="button"
              className="ai-chat-icon-btn"
              onClick={() => aiDocInputRef.current?.click()}
              disabled={aiAttachBusy}
              title="Thêm tài liệu (.pdf, .docx, .xlsx, .txt)"
              aria-label="Thêm tài liệu cho AI"
            >
              <Paperclip size={15} />
            </button>
            <input
              type="text"
              className="chat-input"
              placeholder={
                isAdmin
                  ? 'Hỏi AI, gửi ảnh hoặc file...'
                  : 'Hỏi gì cũng đáp, gửi ảnh decor...'
              }
              value={aiInput}
              onChange={(e) => setAiInput(e.target.value)}
              aria-label="Nhập câu hỏi cho trợ lý AI"
            />
            <button
              type="submit"
              className="btn-primary"
              style={{ padding: '10px 12px', borderRadius: '13px', flexShrink: 0 }}
              disabled={aiLoading || aiAttachBusy || (!aiInput.trim() && aiPendingImages.length === 0 && !aiPendingDoc)}
              aria-label="Gửi cho AI"
            >
              <Send size={15} />
            </button>
          </form>
        </>
      )}

      {zoomImage && typeof document !== 'undefined' && createPortal(
        <div
          className="lightbox-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Phóng to ảnh gợi ý"
          onClick={(e) => {
            if (e.target === e.currentTarget) setZoomImage(null);
          }}
        >
          <div className="ai-lightbox-card">
            <button
              type="button"
              className="modal-close"
              onClick={() => setZoomImage(null)}
              aria-label="Đóng ảnh"
            >
              <X size={18} />
            </button>
            <img
              src={zoomImage.url}
              alt={zoomImage.caption || 'Ảnh gợi ý tham khảo'}
              className="ai-lightbox-img"
              referrerPolicy="no-referrer"
            />
            <div className="ai-lightbox-foot">
              <span>{zoomImage.caption || 'Ảnh gợi ý tham khảo ý tưởng'}</span>
              <button
                type="button"
                className="btn-zalo-card"
                onClick={() => {
                  const cap = zoomImage.caption || 'mẫu tham khảo';
                  setZoomImage(null);
                  onDraftNoteChange(`Mình thích mẫu "${cap}" từ Trợ lý AI — nhờ ${igDisplay} tìm & pick đồ tương tự tại Hàn giúp mình nhé!`);
                  onTabChange('zalo');
                  onToast('Đã chuyển yêu cầu tìm mẫu sang khung gửi Instagram!');
                }}
              >
                <Instagram size={15} />
                <span>Nhờ AIN tìm &amp; pick mẫu giống ảnh này</span>
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </aside>
  );
}
