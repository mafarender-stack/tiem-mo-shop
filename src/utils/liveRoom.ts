export const LIVE_ROOM_STORAGE_KEY = 'ain_live_chat_room_v1';

export function getOrCreateLiveRoomId(): string {
  try {
    const existing = sessionStorage.getItem(LIVE_ROOM_STORAGE_KEY) || '';
    if (/^[a-zA-Z0-9_-]{8,48}$/.test(existing.trim())) {
      return existing.trim();
    }
    let hex = '';
    if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
      const buf = new Uint8Array(8);
      crypto.getRandomValues(buf);
      hex = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
    } else {
      hex = `${Date.now().toString(16)}${Math.random().toString(16).slice(2, 10)}`.slice(0, 16);
    }
    const nextId = `chat_${hex}`;
    sessionStorage.setItem(LIVE_ROOM_STORAGE_KEY, nextId);
    return nextId;
  } catch {
    return '';
  }
}
