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

export interface PreparedAiImage {
  id: string;
  name: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes: number;
  visualMeta: string;
}

export interface PreparedAiDocument {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  textContent?: string;
  base64Data?: string;
}

const MAX_AI_DOC_BYTES = 2 * 1024 * 1024;
const ALLOWED_AI_DOC_EXT = ['txt', 'md', 'csv', 'json', 'docx', 'xlsx', 'pdf'];

function describeDominantPalette(ctx: CanvasRenderingContext2D, w: number, h: number): string {
  const sampleSize = 24;
  const off = document.createElement('canvas');
  off.width = sampleSize;
  off.height = sampleSize;
  const octx = off.getContext('2d');
  if (!octx) return '';
  octx.drawImage(ctx.canvas, 0, 0, sampleSize, sampleSize);
  const data = octx.getImageData(0, 0, sampleSize, sampleSize).data;

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let lumSum = 0;
  let warmCount = 0;
  let coolCount = 0;
  let pinkCount = 0;
  let greenCount = 0;
  const count = sampleSize * sampleSize;

  for (let i = 0; i < data.length; i += 4) {
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    rSum += r;
    gSum += g;
    bSum += b;
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lumSum += lum;
    if (r > g + 16 && r > b + 20) pinkCount += 1;
    else if (g > r + 10 && g > b + 8) greenCount += 1;
    else if (r > b + 16) warmCount += 1;
    else if (b > r + 12) coolCount += 1;
  }

  const avgR = rSum / count;
  const avgG = gSum / count;
  const avgB = bSum / count;
  const avgLum = lumSum / count;

  const light = avgLum >= 175 ? 'sáng rõ' : avgLum >= 115 ? 'ánh sáng dịu' : 'hơi tối/ấm';
  let tone = 'trung tính';
  if (avgLum > 190 && Math.max(avgR, avgG, avgB) - Math.min(avgR, avgG, avgB) < 28) {
    tone = 'trắng kem sáng';
  } else if (avgLum < 75) {
    tone = 'trầm tối';
  } else if (pinkCount > count * 0.22) {
    tone = 'hồng pastel / ấm';
  } else if (greenCount > count * 0.22) {
    tone = 'xanh dịu / tự nhiên';
  } else if (warmCount > count * 0.35) {
    tone = 'gỗ ấm / be nâu';
  } else if (coolCount > count * 0.3) {
    tone = 'xanh mát / lạnh';
  }

  const orient = w > h * 1.15 ? 'ảnh ngang' : h > w * 1.15 ? 'ảnh dọc' : 'ảnh vuông';
  return `tông ${tone}, ${light}, ${orient}`;
}

/**
 * Compresses a user-uploaded photo strictly client-side (max 800px, JPEG 0.78, target <= 190KB)
 * and extracts a lightweight color/lighting summary for resilient Vision fallback.
 * Strips EXIF metadata automatically because it re-renders through HTMLCanvasElement.
 */
export async function prepareAiImageAttachment(file: File): Promise<PreparedAiImage> {
  if (!file || !file.type.startsWith('image/')) {
    throw new Error('Bạn chọn tệp hình ảnh (JPG, PNG, WebP) giúp AIN nha.');
  }
  if (file.size > 12 * 1024 * 1024) {
    throw new Error('Ảnh gốc quá lớn (trên 12MB). Bạn chọn ảnh nhẹ hơn chút nha.');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không đọc được ảnh này. Bạn thử ảnh khác nha.'));
      el.src = objectUrl;
    });

    const srcW = img.naturalWidth || img.width;
    const srcH = img.naturalHeight || img.height;
    const scale = Math.min(1, 800 / Math.max(1, srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Trình duyệt không hỗ trợ xử lý ảnh.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);

    let dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    if (estimateDataUrlBytes(dataUrl) > 195_000) {
      dataUrl = canvas.toDataURL('image/jpeg', 0.64);
    }
    if (estimateDataUrlBytes(dataUrl) > 260_000) {
      const scale2 = Math.min(1, 640 / Math.max(1, srcW, srcH));
      const c2 = document.createElement('canvas');
      c2.width = Math.max(1, Math.round(srcW * scale2));
      c2.height = Math.max(1, Math.round(srcH * scale2));
      const ctx2 = c2.getContext('2d');
      if (ctx2) {
        ctx2.fillStyle = '#ffffff';
        ctx2.fillRect(0, 0, c2.width, c2.height);
        ctx2.drawImage(img, 0, 0, c2.width, c2.height);
        dataUrl = c2.toDataURL('image/jpeg', 0.66);
      }
    }

    const visualMeta = describeDominantPalette(ctx, width, height);
    return {
      id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: (file.name || 'anh-chup.jpg').slice(0, 60),
      mimeType: 'image/jpeg',
      dataUrl,
      sizeBytes: estimateDataUrlBytes(dataUrl),
      visualMeta,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export async function prepareAiDocumentAttachment(file: File): Promise<PreparedAiDocument> {
  const safeName = (file?.name || 'tai-lieu').slice(0, 80);
  const extMatch = safeName.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';
  if (!ALLOWED_AI_DOC_EXT.includes(ext)) {
    throw new Error('Chỉ hỗ trợ file .pdf, .docx, .xlsx, .txt, .md, .csv hoặc .json (tối đa 2MB).');
  }
  if (file.size > MAX_AI_DOC_BYTES) {
    throw new Error(`File "${safeName}" lớn hơn 2MB. Bạn rút gọn hoặc chụp màn hình gửi qua "Thêm ảnh" nha!`);
  }

  const isPlain = ['txt', 'md', 'csv', 'json'].includes(ext);
  if (isPlain) {
    const textContent = await file.text();
    return {
      id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: safeName,
      mimeType: file.type || 'text/plain',
      sizeBytes: file.size,
      textContent: textContent.slice(0, 200_000),
    };
  }

  const base64Data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Không đọc được nội dung file này.'));
    reader.readAsDataURL(file);
  });

  return {
    id: `doc-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: safeName,
    mimeType: file.type || 'application/octet-stream',
    sizeBytes: file.size,
    base64Data,
  };
}
