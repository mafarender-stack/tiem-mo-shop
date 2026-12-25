/**
 * Compresses an uploaded image file client-side to lightweight WebP before Base64 upload.
 * Falls back cleanly to the original file if canvas/WebP is unavailable or output is larger.
 */
export async function compressImageToWebpFile(
  file: File,
  maxDim = 1400,
  quality = 0.84,
): Promise<File> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return file;
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) return file;

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width;
        const h = img.naturalHeight || img.height;
        if (!w || !h) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const targetW = Math.max(1, Math.round(w * scale));
        const targetH = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(objectUrl);
          resolve(file);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        canvas.toBlob(
          (blob) => {
            URL.revokeObjectURL(objectUrl);
            if (!blob || blob.size === 0 || (blob.size >= file.size && file.type === 'image/webp')) {
              resolve(file);
              return;
            }
            const baseName = (file.name || 'photo').replace(/\.[^.]+$/, '');
            const webpFile = new File([blob], `${baseName}.webp`, { type: 'image/webp' });
            resolve(webpFile);
          },
          'image/webp',
          quality,
        );
      } catch {
        URL.revokeObjectURL(objectUrl);
        resolve(file);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(file);
    };
    img.src = objectUrl;
  });
}

export function formatBytesCompact(bytes: number): string {
  const safe = Math.max(0, Number(bytes) || 0);
  if (safe < 1024) return `${safe} B`;
  if (safe < 1024 * 1024) return `${Math.round(safe / 1024)} KB`;
  return `${(safe / (1024 * 1024)).toFixed(1)} MB`;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  const b64 = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
  return Math.round((b64.length * 3) / 4);
}

export interface OptimizedWebpResult {
  dataUrl: string;
  originalBytes: number;
  compressedBytes: number;
  savedPercent: number;
  format: 'webp' | 'jpeg';
}

export async function compressImageToOptimizedWebpDataUrl(
  file: File,
  options?: { maxDim?: number; maxBytes?: number; fillBg?: string },
): Promise<OptimizedWebpResult> {
  const maxDim = options?.maxDim ?? 1280;
  const maxBytes = options?.maxBytes ?? 220_000;
  const fillBg = options?.fillBg;
  const objectUrl = URL.createObjectURL(file);

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không đọc được tệp ảnh này.'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const scale = Math.min(1, maxDim / Math.max(1, srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ nén ảnh.');
    if (fillBg) {
      ctx.fillStyle = fillBg;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(img, 0, 0, width, height);

    let chosen = '';
    let format: 'webp' | 'jpeg' = 'webp';
    for (const q of [0.84, 0.76, 0.68, 0.60]) {
      const candidate = canvas.toDataURL('image/webp', q);
      if (!candidate.startsWith('data:image/webp')) {
        format = 'jpeg';
        chosen = canvas.toDataURL('image/jpeg', 0.82);
        break;
      }
      chosen = candidate;
      if (estimateDataUrlBytes(candidate) <= maxBytes) break;
    }

    const compressedBytes = estimateDataUrlBytes(chosen);
    const originalBytes = Math.max(compressedBytes, Number(file.size) || compressedBytes);
    const savedPercent =
      originalBytes > 0
        ? Math.max(0, Math.round((1 - compressedBytes / originalBytes) * 100))
        : 0;

    return {
      dataUrl: chosen,
      originalBytes,
      compressedBytes,
      savedPercent,
      format,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
