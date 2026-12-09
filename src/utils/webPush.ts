export function isWebPushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    'PushManager' in window
  );
}

export function playShopOrderChime(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [
      { freq: 880, start: 0, dur: 0.14 },
      { freq: 1174.66, start: 0.14, dur: 0.16 },
      { freq: 1396.91, start: 0.3, dur: 0.24 },
    ];
    for (const n of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.freq, ctx.currentTime + n.start);
      gain.gain.setValueAtTime(0.08, ctx.currentTime + n.start);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + n.start + n.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + n.start);
      osc.stop(ctx.currentTime + n.start + n.dur);
    }
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 750);
  } catch {
    // Ignore Web Audio blocks before first user gesture
  }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export interface LocalPushState {
  supported: boolean;
  permission: NotificationPermission | 'unsupported';
  subscribed: boolean;
  endpoint: string;
}

export async function getCurrentPushState(): Promise<LocalPushState> {
  if (!isWebPushSupported()) {
    return {
      supported: false,
      permission: 'unsupported',
      subscribed: false,
      endpoint: '',
    };
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    return {
      supported: true,
      permission: Notification.permission,
      subscribed: Boolean(sub?.endpoint),
      endpoint: sub?.endpoint || '',
    };
  } catch {
    return {
      supported: true,
      permission: Notification.permission,
      subscribed: false,
      endpoint: '',
    };
  }
}

export async function enableAdminWebPush(): Promise<{
  ok: boolean;
  subscribedCount: number;
  error?: string;
}> {
  if (!isWebPushSupported()) {
    return {
      ok: false,
      subscribedCount: 0,
      error:
        'Trình duyệt này chưa hỗ trợ Web Push (trên iPhone hãy mở bằng Safari → Thêm vào Màn hình chính trước).',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      subscribedCount: 0,
      error: 'Bạn cần bấm "Cho phép (Allow)" thông báo trong trình duyệt để nhận chuông báo nền.',
    };
  }

  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;

  const vapidRes = await fetch('/api/admin/push/vapid').then((r) => r.json());
  if (!vapidRes?.ok || !vapidRes.publicKey) {
    return { ok: false, subscribedCount: 0, error: 'Chưa lấy được khóa VAPID từ máy chủ.' };
  }

  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    const appServerKey = urlBase64ToUint8Array(vapidRes.publicKey);
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: appServerKey.buffer as ArrayBuffer,
    });
  }

  const saveRes = await fetch('/api/admin/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription: sub.toJSON() }),
  }).then((r) => r.json());

  if (!saveRes?.ok) {
    return {
      ok: false,
      subscribedCount: 0,
      error: saveRes?.error || 'Không lưu được đăng ký thiết bị lên máy chủ.',
    };
  }
  return { ok: true, subscribedCount: Number(saveRes.subscribedCount || 1) };
}

export async function disableAdminWebPush(): Promise<{
  ok: boolean;
  subscribedCount: number;
}> {
  if (!isWebPushSupported()) {
    return { ok: true, subscribedCount: 0 };
  }
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    const endpoint = sub?.endpoint || '';
    if (sub) {
      await sub.unsubscribe().catch(() => {});
    }
    const resp = await fetch('/api/admin/push/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ endpoint }),
    }).then((r) => r.json());
    return { ok: true, subscribedCount: Number(resp?.subscribedCount || 0) };
  } catch {
    return { ok: false, subscribedCount: 0 };
  }
}
