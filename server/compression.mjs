/**
 * Zero-dependency HTTP compression middleware (Brotli preferred, Gzip fallback).
 * Skips already-encoded, binary, tiny (<512B), and no-transform responses.
 */
import zlib from 'node:zlib';

const COMPRESSIBLE_RE =
  /^(?:text\/|application\/(?:javascript|json|xml|manifest\+json)|image\/svg\+xml)/i;
const MIN_BYTES = 512;

function appendVaryAcceptEncoding(res) {
  const existing = String(res.getHeader('Vary') || '');
  if (!existing) {
    res.setHeader('Vary', 'Accept-Encoding');
    return;
  }
  if (!/\baccept-encoding\b/i.test(existing)) {
    res.setHeader('Vary', `${existing}, Accept-Encoding`);
  }
}

function pickEncoding(req) {
  const header = String(req.headers['accept-encoding'] || '').toLowerCase();
  if (!header) return '';
  if (/\bbr\b/.test(header)) return 'br';
  if (/\bgzip\b/.test(header)) return 'gzip';
  return '';
}

function compressBuffer(buf, encoding) {
  if (encoding === 'br') {
    return zlib.brotliCompressSync(buf, {
      params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 },
    });
  }
  return zlib.gzipSync(buf, { level: 6 });
}

export function compressionMiddleware(req, res, next) {
  if (req.method === 'HEAD') return next();
  const encoding = pickEncoding(req);
  if (!encoding) return next();

  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  let decided = false;
  let passthrough = false;
  let chunks = [];
  let totalBytes = 0;

  function shouldCompress() {
    if (res.headersSent) return false;
    if (res.statusCode === 204 || res.statusCode === 304) return false;
    if (res.getHeader('Content-Encoding')) return false;
    const cc = String(res.getHeader('Cache-Control') || '');
    if (/\bno-transform\b/i.test(cc)) return false;
    const ct = String(res.getHeader('Content-Type') || '');
    if (!COMPRESSIBLE_RE.test(ct)) return false;
    return true;
  }

  function flushPassthrough() {
    passthrough = true;
    for (const c of chunks) origWrite(c);
    chunks = [];
  }

  res.write = (chunk, enc, cb) => {
    if (passthrough) return origWrite(chunk, enc, cb);
    if (!decided) {
      decided = true;
      if (!shouldCompress()) {
        passthrough = true;
        return origWrite(chunk, enc, cb);
      }
    }
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), typeof enc === 'string' ? enc : 'utf8');
    chunks.push(buf);
    totalBytes += buf.length;
    if (totalBytes > 2_000_000) {
      flushPassthrough();
    }
    if (typeof enc === 'function') enc();
    else if (typeof cb === 'function') cb();
    return true;
  };

  res.end = (chunk, enc, cb) => {
    if (passthrough) return origEnd(chunk, enc, cb);

    if (chunk !== undefined && chunk !== null) {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), typeof enc === 'string' ? enc : 'utf8');
      chunks.push(buf);
      totalBytes += buf.length;
    }

    if (!shouldCompress() || totalBytes < MIN_BYTES) {
      const out = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
      chunks = [];
      if (out.length > 0 && !res.headersSent) {
        res.setHeader('Content-Length', String(out.length));
      }
      return origEnd(out, typeof enc === 'function' ? enc : cb);
    }

    try {
      const raw = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
      chunks = [];
      const compressed = compressBuffer(raw, encoding);
      if (compressed.length >= raw.length) {
        res.setHeader('Content-Length', String(raw.length));
        return origEnd(raw, typeof enc === 'function' ? enc : cb);
      }
      appendVaryAcceptEncoding(res);
      res.setHeader('Content-Encoding', encoding);
      res.setHeader('Content-Length', String(compressed.length));
      res.removeHeader('ETag');
      return origEnd(compressed, typeof enc === 'function' ? enc : cb);
    } catch {
      const fallback = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks);
      chunks = [];
      return origEnd(fallback, typeof enc === 'function' ? enc : cb);
    }
  };

  return next();
}
