/**
 * AIN Korea Shop — Traffic Lane Router & Volatile RAM Read-Cache
 *
 * Guarantees:
 * 1. Priority lane isolation (`orders` > `catalog_admin` > `ai`) so heavy AI traffic
 *    NEVER blocks or slows down customer orders.
 * 2. Volatile 60s RAM cache for read-heavy catalog bundles, auto-invalidated on writes
 *    and safely clearable on demand without touching any persistent Turso/SQLite data.
 */

import { recordStrike, resolveClientIp } from './ddosShield.mjs';

const STARTED_AT = Date.now();
const CATALOG_CACHE_TTL_MS = 60_000;

export const LANE_CONFIG = {
  orders: {
    id: 'orders',
    label: 'Luồng Đơn hàng (Ưu tiên cao)',
    maxConcurrent: 40,
    maxQueue: 80,
    queueTimeoutMs: 12_000,
    rpmPerIp: 60,
  },
  ai: {
    id: 'ai',
    label: 'Luồng AI Tư vấn (Giới hạn luồng)',
    maxConcurrent: 4,
    maxQueue: 16,
    queueTimeoutMs: 15_000,
    rpmPerIp: 15,
  },
  catalog_admin: {
    id: 'catalog_admin',
    label: 'Luồng Kho hàng & Quản trị',
    maxConcurrent: 30,
    maxQueue: 60,
    queueTimeoutMs: 10_000,
    rpmPerIp: 120,
  },
  inspect: {
    id: 'inspect',
    label: 'Luồng đọc link Hàn (Giới hạn)',
    maxConcurrent: 6,
    maxQueue: 12,
    queueTimeoutMs: 8_000,
    rpmPerIp: 15,
  },
};

function createLaneState(spec) {
  return {
    id: spec.id,
    label: spec.label,
    maxConcurrent: spec.maxConcurrent,
    rpmPerIp: spec.rpmPerIp,
    active: 0,
    waiters: [],
    ipHits: new Map(),
    totalRequests: 0,
    peakConcurrent: 0,
    queuedCount: 0,
    rateLimited: 0,
    rejectedBusy: 0,
    errors: 0,
    totalLatencyMs: 0,
  };
}

const laneStates = {
  orders: createLaneState(LANE_CONFIG.orders),
  ai: createLaneState(LANE_CONFIG.ai),
  catalog_admin: createLaneState(LANE_CONFIG.catalog_admin),
  inspect: createLaneState(LANE_CONFIG.inspect),
};

const shopBundleCache = {
  data: null,
  updatedAt: 0,
  inflight: null,
  hits: 0,
  misses: 0,
  sizeBytes: 0,
};

function getClientIp(req) {
  return resolveClientIp(req);
}

function allowIpRate(st, ip, limit) {
  const now = Date.now();
  const prev = st.ipHits.get(ip) || [];
  const recent = prev.filter((ts) => now - ts <= 60_000);
  if (recent.length >= limit) {
    st.ipHits.set(ip, recent);
    return false;
  }
  recent.push(now);
  st.ipHits.set(ip, recent);
  if (st.ipHits.size > 500) {
    for (const [k, list] of st.ipHits.entries()) {
      if (list.every((ts) => now - ts > 60_000)) {
        st.ipHits.delete(k);
      }
    }
  }
  return true;
}

function acquireLaneSlot(st, spec) {
  if (st.active < spec.maxConcurrent) {
    st.active += 1;
    if (st.active > st.peakConcurrent) st.peakConcurrent = st.active;
    return Promise.resolve(true);
  }
  if (st.waiters.length >= spec.maxQueue) {
    st.rejectedBusy += 1;
    return Promise.resolve(false);
  }
  st.queuedCount += 1;
  return new Promise((resolve) => {
    const entry = {
      resolve: (granted) => {
        clearTimeout(timer);
        resolve(granted);
      },
    };
    const timer = setTimeout(() => {
      const idx = st.waiters.indexOf(entry);
      if (idx >= 0) st.waiters.splice(idx, 1);
      st.rejectedBusy += 1;
      resolve(false);
    }, spec.queueTimeoutMs);
    st.waiters.push(entry);
  });
}

function releaseLaneSlot(st) {
  if (st.waiters.length > 0) {
    const nextWaiter = st.waiters.shift();
    nextWaiter.resolve(true);
    return;
  }
  st.active = Math.max(0, st.active - 1);
}

export function laneMiddleware(laneName) {
  const spec = LANE_CONFIG[laneName] || LANE_CONFIG.catalog_admin;
  const st = laneStates[spec.id];

  return async (req, res, next) => {
    st.totalRequests += 1;
    res.setHeader('X-AIN-Lane', spec.id);

    const ip = getClientIp(req);
    if (!allowIpRate(st, ip, spec.rpmPerIp)) {
      st.rateLimited += 1;
      recordStrike(ip, 1, `lane_${spec.id}_429`);
      return res.status(429).json({
        ok: false,
        lane: spec.id,
        error:
          spec.id === 'ai'
            ? 'Trợ lý AI đang nhận nhiều câu hỏi cùng lúc, bạn chờ vài giây rồi thử lại nha (đơn đặt hàng vẫn hoạt động bình thường!).'
            : 'Bạn thao tác hơi nhanh, vui lòng đợi một chút rồi thử lại nhé.',
      });
    }

    const granted = await acquireLaneSlot(st, spec);
    if (!granted) {
      return res.status(503).json({
        ok: false,
        lane: spec.id,
        error: 'Hệ thống đang xử lý nhiều yêu cầu cùng lúc, bạn thử lại sau vài giây nhé!',
      });
    }

    const t0 = performance.now();
    let released = false;
    const done = () => {
      if (released) return;
      released = true;
      const elapsed = performance.now() - t0;
      st.totalLatencyMs += elapsed;
      if (res.statusCode >= 500) st.errors += 1;
      releaseLaneSlot(st);
    };

    res.once('finish', done);
    res.once('close', done);
    next();
  };
}

export async function getCachedShopBundle(loaderFn) {
  const now = Date.now();
  if (shopBundleCache.data && now - shopBundleCache.updatedAt < CATALOG_CACHE_TTL_MS) {
    shopBundleCache.hits += 1;
    return { bundle: shopBundleCache.data, cacheStatus: 'HIT' };
  }

  shopBundleCache.misses += 1;
  if (!shopBundleCache.inflight) {
    shopBundleCache.inflight = Promise.resolve()
      .then(() => loaderFn())
      .then((fresh) => {
        shopBundleCache.data = fresh;
        shopBundleCache.updatedAt = Date.now();
        try {
          shopBundleCache.sizeBytes = Buffer.byteLength(JSON.stringify(fresh), 'utf8');
        } catch {
          shopBundleCache.sizeBytes = 0;
        }
        return fresh;
      })
      .finally(() => {
        shopBundleCache.inflight = null;
      });
  }

  const bundle = await shopBundleCache.inflight;
  return { bundle, cacheStatus: 'MISS' };
}

export function invalidateShopCache() {
  const hadData = Boolean(shopBundleCache.data);
  const clearedBytes = shopBundleCache.sizeBytes;
  shopBundleCache.data = null;
  shopBundleCache.updatedAt = 0;
  shopBundleCache.sizeBytes = 0;
  return { cleared: hadData ? 1 : 0, clearedBytes };
}

export function getShopCacheStats() {
  const now = Date.now();
  const active =
    Boolean(shopBundleCache.data) && now - shopBundleCache.updatedAt < CATALOG_CACHE_TTL_MS;
  return {
    active,
    ttlMs: CATALOG_CACHE_TTL_MS,
    hits: shopBundleCache.hits,
    misses: shopBundleCache.misses,
    sizeBytes: active ? shopBundleCache.sizeBytes : 0,
    lastUpdatedAt: shopBundleCache.updatedAt
      ? new Date(shopBundleCache.updatedAt).toISOString()
      : null,
  };
}

export function getTrafficMetrics() {
  const mem = process.memoryUsage();
  const lanes = {};
  for (const [id, st] of Object.entries(laneStates)) {
    const avgLatencyMs =
      st.totalRequests > 0
        ? Math.round((st.totalLatencyMs / st.totalRequests) * 10) / 10
        : 0;
    lanes[id] = {
      id: st.id,
      label: st.label,
      active: st.active,
      queued: st.waiters.length,
      maxConcurrent: st.maxConcurrent,
      peakConcurrent: st.peakConcurrent,
      totalRequests: st.totalRequests,
      queuedTotal: st.queuedCount,
      rateLimited: st.rateLimited,
      rejectedBusy: st.rejectedBusy,
      errors: st.errors,
      avgLatencyMs,
    };
  }

  return {
    startedAt: new Date(STARTED_AT).toISOString(),
    uptimeSeconds: Math.round((Date.now() - STARTED_AT) / 1000),
    memoryMb: {
      rss: Math.round((mem.rss / 1024 / 1024) * 10) / 10,
      heapUsed: Math.round((mem.heapUsed / 1024 / 1024) * 10) / 10,
    },
    lanes,
  };
}

export function resetTrafficMetrics() {
  for (const st of Object.values(laneStates)) {
    st.totalRequests = 0;
    st.peakConcurrent = st.active;
    st.queuedCount = 0;
    st.rateLimited = 0;
    st.rejectedBusy = 0;
    st.errors = 0;
    st.totalLatencyMs = 0;
  }
}
