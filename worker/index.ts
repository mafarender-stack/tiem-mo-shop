/**
 * AIN Korea Shop — Cloudflare Edge Worker (Static Assets + Same-Origin API Proxy)
 *
 * - Serves HTML, JS, CSS, images, and audio directly from Cloudflare Workers
 *   Static Assets (unlimited free bandwidth, zero Worker invocations, no cold sleep).
 * - Proxies /api/*, /qr-order, /robots.txt, /sitemap.xml, and /health/ready
 *   same-origin to the Render Node.js backend so all relative fetch('/api/...') calls
 *   and first-party Admin cookies (SameSite=Lax; Secure) work seamlessly on iOS/Android/PC.
 * - Caches public immutable GET /api/images/* responses at Cloudflare Edge to cut
 *   Render bandwidth to near zero.
 * - Passes X-CF-Origin-Secret + CF-Connecting-IP when CF_ORIGIN_SECRET is set.
 */

export interface Env {
  ASSETS: Fetcher;
  RENDER_ORIGIN?: string;
  CF_ORIGIN_SECRET?: string;
}

const DEFAULT_RENDER_ORIGIN = 'https://ain-korea.onrender.com';
const PROXY_EXACT_PATHS = new Set(['/qr-order', '/robots.txt', '/sitemap.xml', '/health/ready']);
const UPSTREAM_TIMEOUT_MS = 25_000;

function shouldProxy(pathname: string): boolean {
  if (pathname.startsWith('/api/')) return true;
  return PROXY_EXACT_PATHS.has(pathname);
}

function stripDomainFromSetCookie(cookie: string): string {
  return cookie
    .split(';')
    .filter((part) => !/^\s*domain\s*=/i.test(part))
    .join(';');
}

function isSameOriginHeader(originHeader: string | null, expectedOrigin: string): boolean {
  if (!originHeader) return true;
  try {
    return new URL(originHeader).origin === expectedOrigin;
  } catch {
    return false;
  }
}

function buildSecurityHeaders(headers: Headers): Headers {
  const out = new Headers(headers);
  if (!out.has('X-Content-Type-Options')) out.set('X-Content-Type-Options', 'nosniff');
  if (!out.has('X-Frame-Options')) out.set('X-Frame-Options', 'DENY');
  if (!out.has('Referrer-Policy')) out.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  out.set('X-AIN-Edge', 'cloudflare-worker');
  return out;
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // Non-proxy paths fall through to Workers Static Assets (SPA fallback handles deep links)
    if (!shouldProxy(url.pathname)) {
      return env.ASSETS.fetch(request);
    }

    const renderBase = String(env.RENDER_ORIGIN || DEFAULT_RENDER_ORIGIN).trim().replace(/\/+$/, '');
    let renderOrigin: string;
    let renderHost: string;
    try {
      const parsed = new URL(renderBase);
      renderOrigin = parsed.origin;
      renderHost = parsed.host;
    } catch {
      return Response.json(
        { ok: false, error: 'Cấu hình máy chủ backend chưa hợp lệ.' },
        { status: 500 },
      );
    }

    // Strict same-origin guard on mutating API requests before touching Render
    const incomingOrigin = request.headers.get('origin');
    const isMutating = request.method !== 'GET' && request.method !== 'HEAD' && request.method !== 'OPTIONS';
    if (isMutating && incomingOrigin && !isSameOriginHeader(incomingOrigin, url.origin)) {
      return Response.json(
        { ok: false, error: 'Yêu cầu khác nguồn bị từ chối vì lý do bảo mật.' },
        { status: 403 },
      );
    }

    // Edge cache check for immutable Admin-uploaded product images (/api/images/:id)
    const isCacheableImage = request.method === 'GET' && url.pathname.startsWith('/api/images/');
    const edgeCache = caches.default;
    const cacheKey = isCacheableImage ? new Request(url.toString(), { method: 'GET' }) : null;
    if (cacheKey) {
      const hit = await edgeCache.match(cacheKey);
      if (hit) {
        const hitHeaders = buildSecurityHeaders(hit.headers);
        hitHeaders.set('X-AIN-Edge-Cache', 'HIT');
        return new Response(hit.body, {
          status: hit.status,
          statusText: hit.statusText,
          headers: hitHeaders,
        });
      }
    }

    const upstreamUrl = new URL(`${url.pathname}${url.search}`, renderOrigin);
    const upstreamHeaders = new Headers(request.headers);

    // Let fetch set TLS SNI + Host cleanly to the Render origin
    upstreamHeaders.delete('host');
    upstreamHeaders.set('X-Forwarded-Host', url.host);
    upstreamHeaders.set('X-Forwarded-Proto', 'https');
    upstreamHeaders.set('Host', renderHost);

    // Rewrite verified same-origin browser Origin header to match Render CORS
    if (incomingOrigin && isSameOriginHeader(incomingOrigin, url.origin)) {
      upstreamHeaders.set('Origin', renderOrigin);
    }

    // Attach shared origin secret + authentic visitor IP when CF_ORIGIN_SECRET is configured
    const originSecret = String(env.CF_ORIGIN_SECRET || '').trim();
    if (originSecret) {
      upstreamHeaders.set('X-CF-Origin-Secret', originSecret);
      const visitorIp = request.headers.get('cf-connecting-ip');
      if (visitorIp) {
        upstreamHeaders.set('CF-Connecting-IP', visitorIp);
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

    try {
      const upstreamReq = new Request(upstreamUrl.toString(), {
        method: request.method,
        headers: upstreamHeaders,
        body: request.method === 'GET' || request.method === 'HEAD' ? undefined : request.body,
        redirect: 'manual',
        signal: controller.signal,
      });

      const upstreamResp = await fetch(upstreamReq);
      const respHeaders = buildSecurityHeaders(upstreamResp.headers);

      // Rewrite upstream Set-Cookie headers so sessions stay strictly first-party on *.workers.dev
      const setCookies =
        typeof upstreamResp.headers.getSetCookie === 'function'
          ? upstreamResp.headers.getSetCookie()
          : [];
      if (setCookies.length > 0) {
        respHeaders.delete('set-cookie');
        for (const c of setCookies) {
          respHeaders.append('set-cookie', stripDomainFromSetCookie(c));
        }
      }

      // Rewrite redirects pointing at Render back to the Cloudflare public origin
      const loc = respHeaders.get('location');
      if (loc && loc.startsWith(renderOrigin)) {
        respHeaders.set('location', `${url.origin}${loc.slice(renderOrigin.length)}`);
      }

      // If Render Free is temporarily suspended or waking up, return a clean JSON message for APIs
      if (upstreamResp.status === 503 && url.pathname.startsWith('/api/')) {
        const renderRouting = upstreamResp.headers.get('x-render-routing') || '';
        console.error(
          JSON.stringify({
            event: 'upstream_503',
            path: url.pathname,
            renderRouting,
          }),
        );
        return Response.json(
          {
            ok: false,
            error:
              renderRouting === 'suspend-by-user'
                ? 'Máy chủ dữ liệu (Render) đang tạm nghỉ hoặc chờ reset băng thông. Giao diện vẫn xem bình thường, vui lòng thử lại sau ít phút nhé!'
                : 'Máy chủ dữ liệu đang khởi động lại, bạn chờ vài giây rồi thử lại nha!',
          },
          {
            status: 503,
            headers: {
              'Retry-After': '30',
              'Cache-Control': 'no-store',
              'X-AIN-Edge': 'cloudflare-worker',
            },
          },
        );
      }

      const finalResp = new Response(upstreamResp.body, {
        status: upstreamResp.status,
        statusText: upstreamResp.statusText,
        headers: respHeaders,
      });

      if (cacheKey && upstreamResp.status === 200) {
        const cc = respHeaders.get('cache-control') || '';
        if (/immutable|max-age=\d+/i.test(cc) && !/no-store|private/i.test(cc)) {
          ctx.waitUntil(edgeCache.put(cacheKey, finalResp.clone()));
        }
      }

      return finalResp;
    } catch (err) {
      console.error(
        JSON.stringify({
          event: 'upstream_fetch_error',
          path: url.pathname,
          message: err instanceof Error ? err.message : String(err),
        }),
      );
      return Response.json(
        {
          ok: false,
          error: 'Kết nối máy chủ dữ liệu đang bận hoặc khởi động, bạn thử lại sau vài giây nhé!',
        },
        {
          status: 502,
          headers: {
            'Retry-After': '10',
            'Cache-Control': 'no-store',
            'X-AIN-Edge': 'cloudflare-worker',
          },
        },
      );
    } finally {
      clearTimeout(timer);
    }
  },
} satisfies ExportedHandler<Env>;
