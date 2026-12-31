const ALLOW_COPY_SELECTOR =
  '.allow-copy, .order-preview-box, .quick-order-preview, .chat-msg-text, .live-msg-bubble, .admin-modal';

function isAuthorizedHost(host: string): boolean {
  const h = host.toLowerCase().trim();
  if (!h || h === 'localhost' || h === '127.0.0.1' || h.endsWith('.local')) return true;
  if (h === 'ain-korea.onrender.com' || h.endsWith('.onrender.com')) return true;
  if (/^ain-korea[a-z0-9-]*\.[a-z0-9-]+\.workers\.dev$/i.test(h)) return true;
  return false;
}

function isEditableOrCopyAllowed(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.getAttribute('contenteditable') === 'true') return true;
  return Boolean(target.closest(ALLOW_COPY_SELECTOR));
}

/**
 * Multi-layer client-side anti-copy / anti-iframe deterrence for AIN Korea.
 * Keeps inputs, order message copy buttons, chat bubbles, and admin modal 100% usable.
 */
export function installAntiCopyProtection(onWarn?: (msg: string) => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  // Frame-buster: prevent rival shops from embedding AIN inside an iframe
  if (window.top !== window.self) {
    document.documentElement.style.display = 'none';
    return () => {};
  }

  // Domain clone attribution guard: flags unauthorized mirrored domains
  let cloneBanner: HTMLDivElement | null = null;
  if (!isAuthorizedHost(window.location.hostname)) {
    cloneBanner = document.createElement('div');
    cloneBanner.className = 'ain-clone-warning-bar';
    cloneBanner.textContent = '⚠️ Giao diện bản quyền thuộc AIN Korea (@ain2026_)';
    document.body.prepend(cloneBanner);
  }

  let lastWarnAt = 0;
  const warn = () => {
    if (!onWarn) return;
    const now = Date.now();
    if (now - lastWarnAt < 4000) return;
    lastWarnAt = now;
    onWarn('🔒 Giao diện & hình ảnh độc quyền của AIN Korea');
  };

  const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;

  const onContextMenu = (e: MouseEvent) => {
    if (isEditableOrCopyAllowed(e.target)) return;
    if (isCoarsePointer) {
      // On mobile touch, only block long-press save on images — never spam toast on taps!
      if (e.target instanceof HTMLImageElement) {
        e.preventDefault();
      }
      return;
    }
    e.preventDefault();
    warn();
  };

  const onDragStart = (e: DragEvent) => {
    const t = e.target;
    if (t instanceof HTMLImageElement) {
      e.preventDefault();
      return;
    }
    if (t instanceof Element && t.closest('.story-mascot-actor, .blindbag-pouch-art, .story-arch-window')) {
      e.preventDefault();
    }
  };

  const onCopy = (e: ClipboardEvent) => {
    if (isEditableOrCopyAllowed(e.target)) return;
    const sel = window.getSelection()?.toString() || '';
    if (sel.trim().length > 0) {
      e.preventDefault();
      warn();
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    const ctrlOrMeta = e.ctrlKey || e.metaKey;

    const isDevtoolsKey =
      e.key === 'F12' ||
      (ctrlOrMeta && e.shiftKey && (key === 'i' || key === 'j' || key === 'c')) ||
      (e.metaKey && e.altKey && (key === 'i' || key === 'j' || key === 'u'));

    const isViewSourceOrSave = ctrlOrMeta && !e.shiftKey && (key === 'u' || key === 's' || key === 'p');

    if (isDevtoolsKey || isViewSourceOrSave) {
      e.preventDefault();
      warn();
    }
  };

  document.addEventListener('contextmenu', onContextMenu);
  document.addEventListener('dragstart', onDragStart);
  document.addEventListener('copy', onCopy);
  document.addEventListener('keydown', onKeyDown);

  console.info(
    '%c© AIN Korea (@ain2026_) — Giao diện & hình ảnh độc quyền. Vui lòng không sao chép.',
    'color:#C9384F;font-weight:700;font-size:12px;',
  );

  return () => {
    document.removeEventListener('contextmenu', onContextMenu);
    document.removeEventListener('dragstart', onDragStart);
    document.removeEventListener('copy', onCopy);
    document.removeEventListener('keydown', onKeyDown);
    if (cloneBanner) cloneBanner.remove();
  };
}
