import crypto from 'node:crypto';

const CHAT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours RAM-only retention
const MAX_ROOMS = 40;
const MAX_MESSAGES_PER_ROOM = 50;
const EMAIL_NOTIFY_COOLDOWN_MS = 60_000;
const ADMIN_ACTIVE_WINDOW_MS = 45_000;

const PHONE_RE = /(?:\+84|84|0)(?:[\s.-]*\d){8,10}\b/g;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g;

let roomSeq = 100;
const rooms = new Map();

function pruneExpiredRooms() {
  const cutoff = Date.now() - CHAT_TTL_MS;
  for (const [id, room] of rooms.entries()) {
    if (room.updatedAtMs < cutoff) {
      rooms.delete(id);
    }
  }
  while (rooms.size > MAX_ROOMS) {
    let oldestId = null;
    let oldestTs = Infinity;
    for (const [id, room] of rooms.entries()) {
      if (room.updatedAtMs < oldestTs) {
        oldestTs = room.updatedAtMs;
        oldestId = id;
      }
    }
    if (oldestId) rooms.delete(oldestId);
    else break;
  }
}

const ROOM_ID_RE = /^[a-zA-Z0-9_-]{16,48}$/;

function sanitizeRoomId(raw) {
  const clean = String(raw || '').trim();
  if (ROOM_ID_RE.test(clean)) return clean;
  return `chat_${crypto.randomBytes(12).toString('hex')}`;
}

export function redactChatPii(raw) {
  const trimmed = String(raw || '').replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!trimmed) return { text: '', hadPii: false };
  const hasPhone = new RegExp(PHONE_RE.source).test(trimmed);
  const hasEmail = new RegExp(EMAIL_RE.source).test(trimmed);
  const cleaned = trimmed
    .replace(PHONE_RE, '[đã ẩn SĐT]')
    .replace(EMAIL_RE, '[đã ẩn Email]');
  return { text: cleaned, hadPii: hasPhone || hasEmail };
}

function formatMessage(m) {
  return {
    id: m.id,
    sender: m.sender,
    text: m.text,
    createdAt: m.createdAt,
  };
}

function formatAdminRoom(room) {
  const last = room.messages[room.messages.length - 1] || null;
  return {
    roomId: room.roomId,
    label: room.label,
    contextNote: room.contextNote || '',
    unreadForAdmin: room.unreadForAdmin,
    unreadForBuyer: room.unreadForBuyer,
    lastMessageText: last ? last.text : (room.contextNote || 'Khách vừa quan tâm sản phẩm — có thể nhắn trước!'),
    lastSender: last ? last.sender : 'buyer',
    updatedAt: room.updatedAt,
    messages: room.messages.map(formatMessage),
  };
}

export function ensureProactiveRoom({ roomId, summaryText = '', productNames = [] }) {
  pruneExpiredRooms();
  const cleanRaw = String(roomId || '').trim();
  if (!ROOM_ID_RE.test(cleanRaw)) return null;
  const now = Date.now();
  const tagText =
    Array.isArray(productNames) && productNames.length > 0
      ? `Quan tâm: ${productNames.slice(0, 3).map((n) => String(n).trim().slice(0, 48)).filter(Boolean).join(', ')}`
      : '';
  const cleanContext = redactChatPii(summaryText || tagText).text.slice(0, 180);

  let room = rooms.get(cleanRaw);
  if (!room) {
    roomSeq += 1;
    room = {
      roomId: cleanRaw,
      label: `Khách #${roomSeq}`,
      contextNote: cleanContext || 'Khách vừa xem / bấm đặt món trên web',
      unreadForAdmin: 0,
      unreadForBuyer: 0,
      lastEmailNotifiedAt: 0,
      lastAdminReplyAt: 0,
      createdAtMs: now,
      updatedAtMs: now,
      updatedAt: new Date(now).toISOString(),
      messages: [],
    };
    rooms.set(cleanRaw, room);
  } else if (cleanContext) {
    room.contextNote = cleanContext;
    room.updatedAtMs = now;
    room.updatedAt = new Date(now).toISOString();
  }
  return formatAdminRoom(room);
}

export function postBuyerMessage({ roomId, text, productNames = [] }) {
  pruneExpiredRooms();
  const { text: cleanText, hadPii } = redactChatPii(text);
  if (!cleanText) {
    throw new Error('Nội dung tin nhắn không được để trống.');
  }

  const resolvedRoomId = sanitizeRoomId(roomId);
  const now = Date.now();
  let room = rooms.get(resolvedRoomId);
  if (!room) {
    roomSeq += 1;
    room = {
      roomId: resolvedRoomId,
      label: `Khách #${roomSeq}`,
      contextNote: '',
      unreadForAdmin: 0,
      unreadForBuyer: 0,
      lastEmailNotifiedAt: 0,
      lastAdminReplyAt: 0,
      createdAtMs: now,
      updatedAtMs: now,
      updatedAt: new Date(now).toISOString(),
      messages: [],
    };
    rooms.set(resolvedRoomId, room);
  }

  const productTag = Array.isArray(productNames) && productNames.length > 0
    ? ` [Quan tâm: ${productNames.slice(0, 3).map((n) => String(n).trim().slice(0, 48)).filter(Boolean).join(', ')}]`
    : '';
  const finalBody = `${cleanText}${productTag}`.slice(0, 650);

  const msg = {
    id: `m_${now}_${crypto.randomBytes(3).toString('hex')}`,
    sender: 'buyer',
    text: finalBody,
    createdAt: new Date(now).toISOString(),
  };
  room.messages.push(msg);
  if (room.messages.length > MAX_MESSAGES_PER_ROOM) {
    room.messages.splice(0, room.messages.length - MAX_MESSAGES_PER_ROOM);
  }
  room.unreadForAdmin += 1;
  room.updatedAtMs = now;
  room.updatedAt = msg.createdAt;

  const shouldEmailNotify =
    now - room.lastEmailNotifiedAt >= EMAIL_NOTIFY_COOLDOWN_MS &&
    now - room.lastAdminReplyAt >= ADMIN_ACTIVE_WINDOW_MS;
  if (shouldEmailNotify) {
    room.lastEmailNotifiedAt = now;
  }

  return {
    room: formatAdminRoom(room),
    message: formatMessage(msg),
    hadPii,
    shouldEmailNotify,
  };
}

export function getBuyerRoom(roomId, markRead = false) {
  pruneExpiredRooms();
  const cleanId = String(roomId || '').trim();
  if (!ROOM_ID_RE.test(cleanId)) {
    return {
      roomId: '',
      exists: false,
      label: '',
      messages: [],
      unreadForBuyer: 0,
      updatedAt: '',
    };
  }
  const room = rooms.get(cleanId);
  if (!room) {
    return {
      roomId: cleanId,
      exists: false,
      label: '',
      messages: [],
      unreadForBuyer: 0,
      updatedAt: '',
    };
  }
  if (markRead) {
    room.unreadForBuyer = 0;
  }
  return {
    roomId: room.roomId,
    exists: true,
    label: room.label,
    messages: room.messages.map(formatMessage),
    unreadForBuyer: room.unreadForBuyer,
    updatedAt: room.updatedAt,
  };
}

export function listAdminRooms() {
  pruneExpiredRooms();
  const sorted = Array.from(rooms.values())
    .sort((a, b) => b.updatedAtMs - a.updatedAtMs)
    .map(formatAdminRoom);
  const totalUnreadForAdmin = sorted.reduce((acc, r) => acc + r.unreadForAdmin, 0);
  return { rooms: sorted, totalUnreadForAdmin };
}

export function postAdminReply({ roomId, text }) {
  pruneExpiredRooms();
  const cleanId = String(roomId || '').trim();
  let room = rooms.get(cleanId);
  if (!room) {
    if (ROOM_ID_RE.test(cleanId)) {
      ensureProactiveRoom({ roomId: cleanId, summaryText: 'Chủ shop mở chat tư vấn trước' });
      room = rooms.get(cleanId);
    }
  }
  if (!room) {
    throw new Error('Phiên chat này đã hết hạn hoặc mã phòng không hợp lệ.');
  }
  const { text: cleanText } = redactChatPii(text);
  if (!cleanText) {
    throw new Error('Nội dung trả lời không được để trống.');
  }
  const now = Date.now();
  const msg = {
    id: `s_${now}_${crypto.randomBytes(3).toString('hex')}`,
    sender: 'seller',
    text: cleanText,
    createdAt: new Date(now).toISOString(),
  };
  room.messages.push(msg);
  if (room.messages.length > MAX_MESSAGES_PER_ROOM) {
    room.messages.splice(0, room.messages.length - MAX_MESSAGES_PER_ROOM);
  }
  room.unreadForAdmin = 0;
  room.unreadForBuyer += 1;
  room.lastAdminReplyAt = now;
  room.updatedAtMs = now;
  room.updatedAt = msg.createdAt;
  return { room: formatAdminRoom(room), message: formatMessage(msg) };
}

export function markRoomReadByAdmin(roomId) {
  pruneExpiredRooms();
  const room = rooms.get(String(roomId || '').trim());
  if (!room) return false;
  room.unreadForAdmin = 0;
  return true;
}

export function deleteRoom(roomId) {
  return rooms.delete(String(roomId || '').trim());
}

export function clearAllRooms() {
  const count = rooms.size;
  rooms.clear();
  return count;
}

export function getLiveChatStats() {
  pruneExpiredRooms();
  let unreadForAdmin = 0;
  for (const r of rooms.values()) {
    unreadForAdmin += r.unreadForAdmin;
  }
  return {
    activeRooms: rooms.size,
    unreadForAdmin,
    ttlMinutes: Math.round(CHAT_TTL_MS / 60000),
  };
}
