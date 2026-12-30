/**
 * AIN Korea Shop — L7 Application Firewall, Origin Lock & Anti-DDoS Shield
 *
 * Defenses included (zero external dependencies, bounded RAM):
 * 1. Cloudflare Origin Lock (dormant until CF_ORIGIN_SECRET env var is set):
 *    blocks direct origin-bypass traffic with constant-time secret verification
 *    and safely extracts CF-Connecting-IP only when verified.
 * 2. Exploit / Vulnerability Scanner Instant-Drop (WAF Lite):
 *    drops /.env, /.git, /wp-login.php, /phpmyadmin, ../ traversal, etc. at ~0.05ms.
 * 3. Bad Bot / Load-Stresser User-Agent Blocker (preserves Google/Facebook/Zalo/IG bots).
 * 4. Per-IP Sliding-Window Rate Limiter across Static, Page, and API tiers.
 * 5. Strike-Based Auto-Ban Jail (15 min temporary 403 block in bounded RAM Map).
 */

import crypto from 'node:crypto';

const MAX_TRACKED_IPS = 5000;
const BAN_DURATION_MS = Number(process.env.DDOS_BAN_DURATION_MS || 15 * 60 * 1000);
const STRIKE_WINDOW_MS = 2 * 60 * 1000;
const BAN_STRIKE_THRESHOLD = Number(process.env.DDOS_BAN_STRIKES || 6);

const TIER_LIMITS = {
  static: Number(process.env.DDOS_STATIC_RPM || 360),
  page: Number(process.env.DDOS_PAGE_RPM || 120),
  api: Number(process.env.DDOS_API_RPM || 180),
};

const HEALTH_PATHS = new Set(['/api/health', '/health/ready']);

const SCANNER_PATH_RE =
  /(?:^|\/)(?:\.env(?:\.|$)|\.git(?:\/|$)|\.svn(?:\/|$)|\.hg(?:\/|$)|\.aws(?:\/|$)|\.DS_Store$|wp-login\.php|wp-admin|wp-content|xmlrpc\.php|phpmyadmin|pma(?:\/|$)|adminer\.php|cgi-bin(?:\/|$)|actuator(?:\/|$)|vendor\/phpunit|etc\/passwd|server-status|boaform|hudson|solr\/admin|telescope\/requests|eval-stdin\.php|shell\.php|cmd\.php)/i;

const PATH_TRAVERSAL_RE = /(?:\.\.%2f|%2e%2e%2f|%2e%2e\/|\.\.\/|\.\.\\|%00)/i;

const BAD_BOT_UA_RE =
  /\b(?:HTTrack|WebCopy|SiteSucker|Cyotek|Offline Explorer|Teleport Pro|WebZIP|Scrapy|sqlmap|nikto|nmap|masscan|zgrab|dirbuster|gobuster|ffuf|nuclei|acunetix|nessus|openvas|wpscan|havij|slowhttptest|hulk|goldeneye|siege|wrk|locust|hey\/|apachebench|ab\/)\b/i;

const ALLOWED_BOT_UA_RE =
  /facebookexternalhit|instagram|twitterbot|googlebot|zalo|bingbot|applebot|render|uptimerobot|cron-job/i;

const STATIC_EXT_RE = /\.(?:js|css|jpg|jpeg|png|webp|svg|ico|woff2?|mp3|webmanifest)$/i;

const ipBuckets = new Map();
const ipStrikes = new Map();
const ipBans = new Map();

const stats = {
  totalBlockedRequests: 0,
  totalOriginBypassBlocks: 0,
  totalScannerBlocks: 0,
  totalBadBotBlocks: 0,
  totalRateLimited: 0,
  totalJailBlocks: 0,
  totalAutoBansIssued: 0,
  lastBlockedAt: '',
  lastBlockReason: '',
};

function timingSafeMatch(a, b) {
  const bufA = Buffer.from(String(a || ''), 'utf8');
  const bufB = Buffer.from(String(b || ''), 'utf8');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getOriginSecret() {
  return String(process.env.CF_ORIGIN_SECRET || '').trim();
}

export function isVerifiedCloudflareRequest(req) {
  const secret = getOriginSecret();
  if (!secret) return false;
  const headerVal = String(req?.headers?.['x-cf-origin-secret'] || '').trim();
  return timingSafeMatch(headerVal, secret);
}

export function resolveClientIp(req) {
  if (isVerifiedCloudflareRequest(req)) {
    const cfIp = String(req?.headers?.['cf-connecting-ip'] || '').trim();
    if (cfIp && cfIp.length <= 64) return cfIp;
  }
  const raw = String(req?.ip || req?.socket?.remoteAddress || 'anon').trim();
  return (raw.startsWith('::ffff:') ? raw.slice(7) : raw) || 'anon';
}

function isLocalhostIp(ip) {
  return ip === '127.0.0.1' || ip === '::1' || ip === 'localhost';
}

function pruneMapOldest(map, maxEntries, isExpiredFn) {
  const now = Date.now();
  if (map.size > maxEntries) {
    for (const [k, v] of map.entries()) {
      if (isExpiredFn(v, now)) map.delete(k);
    }
  }
  while (map.size > maxEntries) {
    const firstKey = map.keys().next().value;
    if (firstKey === undefined) break;
    map.delete(firstKey);
  }
}

function markBlock(reason, statField) {
  stats.totalBlockedRequests += 1;
  if (statField && typeof stats[statField] === 'number') {
    stats[statField] += 1;
  }
  stats.lastBlockedAt = new Date().toISOString();
  stats.lastBlockReason = reason;
}

export function recordStrike(ip, weight = 1, reason = 'rate_limit') {
  const cleanIp = String(ip || '').trim();
  if (!cleanIp || cleanIp === 'anon') return false;
  if (process.env.DDOS_SHIELD_ENABLED === '0') return false;

  const now = Date.now();
  pruneMapOldest(ipStrikes, MAX_TRACKED_IPS, (v, t) => t - v.windowStart > STRIKE_WINDOW_MS);
  const prev = ipStrikes.get(cleanIp);
  const nextCount =
    prev && now - prev.windowStart <= STRIKE_WINDOW_MS ? prev.count + weight : weight;
  const windowStart =
    prev && now - prev.windowStart <= STRIKE_WINDOW_MS ? prev.windowStart : now;
  ipStrikes.set(cleanIp, { count: nextCount, windowStart, lastAt: now });

  if (nextCount >= BAN_STRIKE_THRESHOLD) {
    pruneMapOldest(ipBans, MAX_TRACKED_IPS, (v, t) => t >= v.until);
    ipBans.set(cleanIp, {
      until: now + BAN_DURATION_MS,
      reason,
      createdAt: now,
    });
    ipStrikes.delete(cleanIp);
    stats.totalAutoBansIssued += 1;
    return true;
  }
  return false;
}

export function originLockMiddleware(req, res, next) {
  const secret = getOriginSecret();
  if (!secret) return next();
  if (HEALTH_PATHS.has(req.path)) return next();

  const rawIp = String(req?.ip || req?.socket?.remoteAddress || '').replace(/^::ffff:/, '');
  if (isLocalhostIp(rawIp) && process.env.CF_ORIGIN_LOCK_LOCAL !== '1') {
    return next();
  }

  if (!isVerifiedCloudflareRequest(req)) {
    markBlock('origin_bypass', 'totalOriginBypassBlocks');
    return res.status(403).type('text/plain').send('Direct origin access denied.');
  }
  return next();
}

function classifyTier(req) {
  const p = String(req.path || '/');
  if (p.startsWith('/api/')) return 'api';
  if (p.startsWith('/assets/') || p.startsWith('/images/') || p.startsWith('/audio/') || STATIC_EXT_RE.test(p)) {
    return 'static';
  }
  return 'page';
}

function checkTierRate(ip, tier, now) {
  pruneMapOldest(ipBuckets, MAX_TRACKED_IPS, (v, t) => t - v.lastAt > 90_000);
  let rec = ipBuckets.get(ip);
  if (!rec) {
    rec = { static: [], page: [], api: [], lastAt: now };
    ipBuckets.set(ip, rec);
  }
  const list = rec[tier].filter((ts) => now - ts <= 60_000);
  const limit = TIER_LIMITS[tier] || TIER_LIMITS.api;
  rec.lastAt = now;
  if (list.length >= limit) {
    rec[tier] = list;
    return false;
  }
  list.push(now);
  rec[tier] = list;
  return true;
}

export function ddosShieldMiddleware(req, res, next) {
  if (process.env.DDOS_SHIELD_ENABLED === '0') return next();
  if (HEALTH_PATHS.has(req.path)) return next();

  const ip = resolveClientIp(req);
  const now = Date.now();

  // 1. Active temporary jail check (O(1) fast-drop before body/DB/AI)
  const ban = ipBans.get(ip);
  if (ban) {
    if (now < ban.until) {
      const retrySec = Math.max(1, Math.ceil((ban.until - now) / 1000));
      markBlock(`jailed:${ban.reason}`, 'totalJailBlocks');
      res.setHeader('Retry-After', String(retrySec));
      if (req.path.startsWith('/api/')) {
        return res.status(403).json({
          ok: false,
          error: 'IP của bạn đang tạm bị giới hạn do gửi yêu cầu bất thường. Vui lòng thử lại sau ít phút.',
          retryAfterSec: retrySec,
        });
      }
      return res.status(403).type('text/plain').send('Too many abusive requests. Please try again later.');
    }
    ipBans.delete(ip);
  }

  // 2. Exploit / Scanner / Traversal path instant-drop (WAF Lite)
  const rawUrl = String(req.originalUrl || req.url || '');
  if (SCANNER_PATH_RE.test(req.path || '') || PATH_TRAVERSAL_RE.test(rawUrl)) {
    markBlock('scanner_probe', 'totalScannerBlocks');
    recordStrike(ip, 3, 'scanner_probe');
    return res.status(403).type('text/plain').send('Forbidden');
  }

  // 3. Aggressive bot / load-stresser User-Agent filter
  const ua = String(req.headers['user-agent'] || '');
  if (BAD_BOT_UA_RE.test(ua) && !ALLOWED_BOT_UA_RE.test(ua)) {
    markBlock('bad_bot_ua', 'totalBadBotBlocks');
    recordStrike(ip, 3, 'bad_bot_ua');
    return res.status(403).type('text/plain').send('Forbidden');
  }

  // 4. Sliding-window rate limit per IP tier
  const tier = classifyTier(req);
  if (!checkTierRate(ip, tier, now)) {
    markBlock(`rate_limit_${tier}`, 'totalRateLimited');
    const bannedNow = recordStrike(ip, 2, `flood_${tier}`);
    const retrySec = bannedNow ? Math.round(BAN_DURATION_MS / 1000) : 30;
    res.setHeader('Retry-After', String(retrySec));
    if (req.path.startsWith('/api/')) {
      return res.status(bannedNow ? 403 : 429).json({
        ok: false,
        error: bannedNow
          ? 'IP của bạn tạm bị khóa bảo vệ do gửi quá nhiều yêu cầu liên tiếp. Vui lòng thử lại sau.'
          : 'Bạn thao tác hơi nhanh, vui lòng đợi vài giây rồi thử lại nhé.',
        retryAfterSec: retrySec,
      });
    }
    return res.status(bannedNow ? 403 : 429).type('text/plain').send('Rate limit exceeded.');
  }

  return next();
}

export function getDdosShieldStats() {
  const now = Date.now();
  let activeBansCount = 0;
  for (const [k, v] of ipBans.entries()) {
    if (now < v.until) activeBansCount += 1;
    else ipBans.delete(k);
  }
  return {
    enabled: process.env.DDOS_SHIELD_ENABLED !== '0',
    originLockActive: Boolean(getOriginSecret()),
    activeBansCount,
    trackedIps: ipBuckets.size,
    limitsPerMinute: { ...TIER_LIMITS },
    banDurationMinutes: Math.round(BAN_DURATION_MS / 60_000),
    ...stats,
  };
}
