/**
 * RAM-only ephemeral document text extractor for AIN Korea AI Assistant.
 * Supports: .txt, .md, .csv, .json, .docx, .xlsx (pure Node node:zlib), and .pdf (via unpdf).
 * Strictly enforces size cap (2 MB) and never writes user files to disk or database.
 */

import zlib from 'node:zlib';

const MAX_DOC_BYTES = 2 * 1024 * 1024;
const MAX_EXTRACTED_CHARS = 4500;
const MAX_ZIP_ENTRY_BYTES = 6 * 1024 * 1024;

function decodeXmlEntities(input) {
  return String(input || '')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function normalizeExtractedText(raw) {
  return String(raw || '')
    .replace(/\u0000/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Minimal pure-Node ZIP entry reader supporting STORE (0) and DEFLATE (8).
 * Reads the Central Directory (EOCD) first so data descriptors (bit 3) work reliably.
 */
function readZipEntries(zipBuf, targetPaths) {
  const results = new Map();
  const wanted = new Set(targetPaths.map((p) => p.toLowerCase()));
  const len = zipBuf.length;
  if (len < 22) return results;

  // Locate End of Central Directory signature (0x06054b50) scanning backwards (up to 64KB comment).
  const minPos = Math.max(0, len - 65557);
  let eocdPos = -1;
  for (let i = len - 22; i >= minPos; i -= 1) {
    if (zipBuf.readUInt32LE(i) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos === -1) return results;

  const cdEntries = zipBuf.readUInt16LE(eocdPos + 10);
  const cdOffset = zipBuf.readUInt32LE(eocdPos + 16);
  let cursor = cdOffset;

  for (let idx = 0; idx < cdEntries && cursor + 46 <= len; idx += 1) {
    if (zipBuf.readUInt32LE(cursor) !== 0x02014b50) break;
    const method = zipBuf.readUInt16LE(cursor + 10);
    const compSize = zipBuf.readUInt32LE(cursor + 20);
    const uncompSize = zipBuf.readUInt32LE(cursor + 24);
    const nameLen = zipBuf.readUInt16LE(cursor + 28);
    const extraLen = zipBuf.readUInt16LE(cursor + 30);
    const commentLen = zipBuf.readUInt16LE(cursor + 32);
    const localOffset = zipBuf.readUInt32LE(cursor + 42);

    const nameEnd = cursor + 46 + nameLen;
    if (nameEnd > len) break;
    const entryName = zipBuf.subarray(cursor + 46, nameEnd).toString('utf8');
    cursor = nameEnd + extraLen + commentLen;

    if (!wanted.has(entryName.toLowerCase())) continue;
    if (uncompSize > MAX_ZIP_ENTRY_BYTES || compSize > MAX_DOC_BYTES) continue;
    if (localOffset + 30 > len || zipBuf.readUInt32LE(localOffset) !== 0x04034b50) continue;

    const lNameLen = zipBuf.readUInt16LE(localOffset + 26);
    const lExtraLen = zipBuf.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const dataEnd = dataStart + compSize;
    if (dataEnd > len) continue;

    const slice = zipBuf.subarray(dataStart, dataEnd);
    try {
      let outBuf = null;
      if (method === 0) outBuf = slice;
      else if (method === 8) outBuf = zlib.inflateRawSync(slice, { maxOutputLength: MAX_ZIP_ENTRY_BYTES });
      if (outBuf) results.set(entryName.toLowerCase(), outBuf.toString('utf8'));
    } catch {
      // Skip malformed zip entry cleanly
    }
  }
  return results;
}

function extractDocxText(zipBuf) {
  const entries = readZipEntries(zipBuf, ['word/document.xml', 'word/header1.xml', 'word/footer1.xml']);
  const docXml = entries.get('word/document.xml') || '';
  if (!docXml) return '';

  const withBreaks = docXml
    .replace(/<w:tab[^>]*\/>/gi, '\t')
    .replace(/<w:br[^>]*\/>/gi, '\n')
    .replace(/<\/w:tc>/gi, '\t')
    .replace(/<\/w:tr>/gi, '\n')
    .replace(/<\/w:p>/gi, '\n');

  const parts = [];
  const textTagRe = /<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>|\n|\t/gi;
  let m;
  while ((m = textTagRe.exec(withBreaks)) !== null) {
    if (m[0] === '\n' || m[0] === '\t') {
      parts.push(m[0]);
    } else if (m[1]) {
      parts.push(decodeXmlEntities(m[1]));
    }
  }
  return normalizeExtractedText(parts.join(''));
}

function extractXlsxText(zipBuf) {
  const entries = readZipEntries(zipBuf, ['xl/sharedstrings.xml', 'xl/worksheets/sheet1.xml']);
  const ssXml = entries.get('xl/sharedstrings.xml') || '';
  const sheetXml = entries.get('xl/worksheets/sheet1.xml') || '';
  if (!sheetXml) return '';

  const sharedStrings = [];
  if (ssXml) {
    const siRe = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/gi;
    let si;
    while ((si = siRe.exec(ssXml)) !== null) {
      const tRe = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/gi;
      let t;
      let val = '';
      while ((t = tRe.exec(si[1])) !== null) {
        val += decodeXmlEntities(t[1]);
      }
      sharedStrings.push(val.trim());
    }
  }

  const rows = [];
  const rowRe = /<row(?:\s[^>]*)?>([\s\S]*?)<\/row>/gi;
  let rowMatch;
  while ((rowMatch = rowRe.exec(sheetXml)) !== null && rows.length < 180) {
    const cells = [];
    const cellRe = /<c\b([^>]*)>([\s\S]*?)<\/c>/gi;
    let cellMatch;
    while ((cellMatch = cellRe.exec(rowMatch[1])) !== null) {
      const attrs = cellMatch[1] || '';
      const body = cellMatch[2] || '';
      const typeMatch = attrs.match(/\bt="([^"]+)"/i);
      const cellType = typeMatch ? typeMatch[1] : '';
      let val = '';
      if (cellType === 'inlineStr') {
        const tM = body.match(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/i);
        val = tM ? decodeXmlEntities(tM[1]) : '';
      } else {
        const vM = body.match(/<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/i);
        if (vM) {
          const rawV = decodeXmlEntities(vM[1]).trim();
          if (cellType === 's') {
            const idx = Number.parseInt(rawV, 10);
            val = Number.isFinite(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx] : '';
          } else {
            val = rawV;
          }
        }
      }
      if (val) cells.push(val);
    }
    if (cells.length > 0) rows.push(cells.join('\t'));
  }
  return normalizeExtractedText(rows.join('\n'));
}

async function extractPdfText(pdfBuf) {
  try {
    const { extractText } = await import('unpdf');
    const result = await extractText(new Uint8Array(pdfBuf), { mergePages: true });
    const text = normalizeExtractedText(Array.isArray(result?.text) ? result.text.join('\n\n') : result?.text || '');
    return { text, engine: 'unpdf' };
  } catch {
    // Lightweight fallback: extract literal ASCII text inside PDF content streams if unpdf fails.
    const ascii = pdfBuf.toString('latin1');
    const matches = [];
    const tjRe = /\(([^()\\]{2,200})\)\s*Tj/g;
    let m;
    while ((m = tjRe.exec(ascii)) !== null && matches.length < 200) {
      matches.push(m[1]);
    }
    return { text: normalizeExtractedText(matches.join(' ')), engine: 'fallback' };
  }
}

function safeFileName(raw) {
  return String(raw || 'tai-lieu')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .trim()
    .slice(0, 80) || 'tai-lieu';
}

function decodeBase64Payload(raw) {
  const str = String(raw || '').trim();
  const commaIdx = str.indexOf(',');
  const payload = str.startsWith('data:') && commaIdx !== -1 ? str.slice(commaIdx + 1) : str;
  return Buffer.from(payload, 'base64');
}

export async function extractDocumentText({ name = '', mimeType = '', textContent = '', base64Data = '' } = {}) {
  const fileName = safeFileName(name);
  const extMatch = fileName.toLowerCase().match(/\.([a-z0-9]+)$/);
  const ext = extMatch ? extMatch[1] : '';
  const mime = String(mimeType || '').toLowerCase();

  const isPlain = ['txt', 'md', 'csv', 'json'].includes(ext) || mime.startsWith('text/') || mime === 'application/json';
  const isDocx = ext === 'docx' || mime.includes('wordprocessingml');
  const isXlsx = ext === 'xlsx' || mime.includes('spreadsheetml');
  const isPdf = ext === 'pdf' || mime === 'application/pdf';

  if (!isPlain && !isDocx && !isXlsx && !isPdf) {
    return {
      ok: false,
      fileName,
      kind: 'unsupported',
      text: '',
      charCount: 0,
      scannedPdf: false,
      warning: `Chưa hỗ trợ đọc file "${fileName}". Bạn gửi file .pdf, .docx, .xlsx, .txt, .csv hoặc chụp màn hình qua nút "Thêm ảnh" nha!`,
    };
  }

  let buf = null;
  if (base64Data) {
    buf = decodeBase64Payload(base64Data);
    if (buf.length > MAX_DOC_BYTES) {
      return {
        ok: false,
        fileName,
        kind: ext || 'file',
        text: '',
        charCount: 0,
        scannedPdf: false,
        warning: `File "${fileName}" vượt quá 2MB. Bạn cắt gọn hoặc nén nhẹ rồi tải lại giúp AIN nhé!`,
      };
    }
  }

  let rawText = '';
  let kind = ext || 'doc';
  let scannedPdf = false;
  let warning = '';

  if (isPlain) {
    kind = ext || 'txt';
    if (typeof textContent === 'string' && textContent.trim()) {
      if (Buffer.byteLength(textContent, 'utf8') > MAX_DOC_BYTES) {
        return {
          ok: false,
          fileName,
          kind,
          text: '',
          charCount: 0,
          scannedPdf: false,
          warning: `File "${fileName}" vượt quá 2MB.`,
        };
      }
      rawText = normalizeExtractedText(textContent);
    } else if (buf) {
      rawText = normalizeExtractedText(buf.toString('utf8'));
    }
  } else if (isDocx) {
    kind = 'docx';
    if (buf) rawText = extractDocxText(buf);
  } else if (isXlsx) {
    kind = 'xlsx';
    if (buf) rawText = extractXlsxText(buf);
  } else if (isPdf) {
    kind = 'pdf';
    if (buf) {
      const pdfRes = await extractPdfText(buf);
      rawText = pdfRes.text;
      if (rawText.length < 20) {
        scannedPdf = true;
        warning = `File PDF "${fileName}" có vẻ là bản scan/ảnh chụp không có chữ số. Bạn chụp màn hình trang cần xem rồi gửi qua nút "Thêm ảnh" để AI đọc trực tiếp nhé!`;
      }
    }
  }

  if (!rawText && !warning) {
    warning = `Chưa đọc được nội dung chữ trong "${fileName}". Bạn kiểm tra lại file hoặc gửi qua "Thêm ảnh" giúp AIN nha.`;
  }

  const truncated = rawText.length > MAX_EXTRACTED_CHARS;
  const finalText = truncated ? `${rawText.slice(0, MAX_EXTRACTED_CHARS)}\n...[đã rút gọn nội dung file]` : rawText;

  return {
    ok: finalText.length > 0,
    fileName,
    kind,
    text: finalText,
    charCount: rawText.length,
    truncated,
    scannedPdf,
    warning,
  };
}
