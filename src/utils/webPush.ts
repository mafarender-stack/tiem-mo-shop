const LOCAL_NOTIF_KEY = 'ain_local_notif_v1';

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
      gain.gain.setValueAtTime(0.08, ctx.currentTime + startOffset(n.start));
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

function startOffset(val: number): number {
  return val;
}

export function showLocalOrderNotification(title: string, body: string): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  try {
    const notif = new Notification(title, {
      body,
      icon: '/images/ain-logo.jpg?v=da4',
      tag: 'ain-order-local',
    });
    notif.onclick = () => {
      try {
        window.focus();
        if (!window.location.search.includes('admin=notifications')) {
          window.history.replaceState(null, '', '/?admin=notifications');
        }
      } catch {
        // ignore focus error
      }
      notif.close();
    };
    return true;
  } catch {
    return false;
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
  mode: 'webpush' | 'local' | 'off';
  subscribed: boolean;
  endpoint: string;
}

export async function getCurrentPushState(): Promise<LocalPushState> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      supported: false,
      permission: 'unsupported',
      mode: 'off',
      subscribed: false,
      endpoint: '',
    };
  }
  const perm = Notification.permission;
  const localEnabled =
    perm === 'granted' &&
    (() => {
      try {
        return localStorage.getItem(LOCAL_NOTIF_KEY) === '1';
      } catch {
        return false;
      }
    })();

  if (!isWebPushSupported()) {
    return {
      supported: false,
      permission: perm,
      mode: localEnabled ? 'local' : 'off',
      subscribed: false,
      endpoint: '',
    };
  }

  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = reg ? await reg.pushManager.getSubscription() : null;
    if (sub?.endpoint) {
      return {
        supported: true,
        permission: perm,
        mode: 'webpush',
        subscribed: true,
        endpoint: sub.endpoint,
      };
    }
    return {
      supported: true,
      permission: perm,
      mode: localEnabled ? 'local' : 'off',
      subscribed: false,
      endpoint: '',
    };
  } catch {
    return {
      supported: true,
      permission: perm,
      mode: localEnabled ? 'local' : 'off',
      subscribed: false,
      endpoint: '',
    };
  }
}

export async function enableAdminWebPush(): Promise<{
  ok: boolean;
  mode?: 'webpush' | 'local';
  subscribedCount: number;
  note?: string;
  error?: string;
}> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return {
      ok: false,
      subscribedCount: 0,
      error:
        'Trình duyệt này chưa hỗ trợ Thông báo (trên iPhone hãy mở Safari → Chia sẻ → Thêm vào Màn hình chính trước).',
    };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return {
      ok: false,
      subscribedCount: 0,
      error: 'Bạn cần bấm "Cho phép (Allow)" thông báo trong trình duyệt để nhận chuông báo.',
    };
  }

  try {
    localStorage.setItem(LOCAL_NOTIF_KEY, '1');
  } catch {
    // ignore storage block
  }

  if (!isWebPushSupported()) {
    return {
      ok: true,
      mode: 'local',
      subscribedCount: 0,
      note: 'Đã bật chuông + thông báo nổi! (Trình duyệt đang dùng không hỗ trợ Push nền — hãy mở https://ain-korea.ain2026.workers.dev bằng Chrome, Edge hoặc Safari trên điện thoại để nhận báo kể cả khi tắt hẳn tab.)',
    };
  }

  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;

    const vapidRes = await fetch('/api/admin/push/vapid').then((r) => r.json());
    if (!vapidRes?.ok || !vapidRes.publicKey) {
      return {
        ok: true,
        mode: 'local',
        subscribedCount: 0,
        note: 'Đã bật chuông + thông báo nổi trên web!',
      };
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
        ok: true,
        mode: 'local',
        subscribedCount: 0,
        note: 'Đã bật chuông + thông báo nổi trên web!',
      };
    }
    return {
      ok: true,
      mode: 'webpush',
      subscribedCount: Number(saveRes.subscribedCount || 1),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err || '');
    const isMissingPushService =
      /push service not available|AbortError|NotSupportedError|Registration failed/i.test(msg);
    if (isMissingPushService || Notification.permission === 'granted') {
      return {
        ok: true,
        mode: 'local',
        subscribedCount: 0,
        note: 'Đã bật chuông + thông báo nổi! (Trình duyệt đang dùng không hỗ trợ Push nền — hãy mở https://ain-korea.ain2026.workers.dev bằng Chrome, Edge hoặc Safari trên điện thoại để nhận báo kể cả khi tắt hẳn tab.)',
      };
    }
    return {
      ok: false,
      subscribedCount: 0,
      error: msg || 'Không bật được chuông báo.',
    };
  }
}

export async function disableAdminWebPush(): Promise<{
  ok: boolean;
  subscribedCount: number;
}> {
  try {
    localStorage.removeItem(LOCAL_NOTIF_KEY);
  } catch {
    // ignore
  }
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

/**
 * Automatically ensures Admin push/local notifications stay synced whenever
 * permission is already granted, without prompting or throwing errors.
 */
export async function autoSyncAdminPushSilent(): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    localStorage.setItem(LOCAL_NOTIF_KEY, '1');
  } catch {
    // ignore storage restriction
  }
  if (!isWebPushSupported()) return;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    await navigator.serviceWorker.ready;
    const vapidRes = await fetch('/api/admin/push/vapid').then((r) => r.json());
    if (!vapidRes?.ok || !vapidRes.publicKey) return;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) {
      const appServerKey = urlBase64ToUint8Array(vapidRes.publicKey);
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: appServerKey.buffer as ArrayBuffer,
      });
    }
    await fetch('/api/admin/push/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ subscription: sub.toJSON() }),
    });
  } catch {
    // Silent fallback — local notifications remain active
  }
}

