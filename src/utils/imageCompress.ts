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
