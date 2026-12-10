import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@libsql/client/http';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const SEED_PATH = path.join(DATA_DIR, 'shop-data.json');
const LOCAL_DB_PATH = path.join(DATA_DIR, 'ain.db');

let mode = 'uninitialized'; // 'turso' | 'local_sqlite'
let tursoClient = null;
let sqliteDb = null;
let sanitizedTarget = LOCAL_DB_PATH;
let initPromise = null;

function readSeedJson() {
  const raw = fs.readFileSync(SEED_PATH, 'utf-8').replace(/^\uFEFF/, '');
  return JSON.parse(raw);
}

function safeJsonParse(raw, fallback) {
  try {
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function toSlug(input) {
  const base = String(input || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || `sp-${Date.now()}`;
}

function openConnection() {
  if (tursoClient || sqliteDb) return;
  const rawUrl = String(process.env.TURSO_DATABASE_URL || '').trim();
  const authToken = String(process.env.TURSO_AUTH_TOKEN || '').trim();

  if (rawUrl) {
    const httpUrl = rawUrl.replace(/^libsql:\/\//i, 'https://');
    tursoClient = createClient({
      url: httpUrl,
      authToken: authToken || undefined,
    });
    mode = 'turso';
    try {
      const parsed = new URL(httpUrl);
      sanitizedTarget = `${parsed.protocol}//${parsed.host}`;
    } catch {
      sanitizedTarget = 'turso-remote';
    }
    return;
  }

  fs.mkdirSync(DATA_DIR, { recursive: true });
  sqliteDb = new DatabaseSync(LOCAL_DB_PATH);
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
  mode = 'local_sqlite';
  sanitizedTarget = 'data/ain.db';
}

async function exec(sql, args = []) {
  openConnection();
  if (mode === 'turso') {
    const res = await tursoClient.execute({ sql, args });
    return {
      rows: res.rows || [],
      lastInsertRowid: res.lastInsertRowid != null ? Number(res.lastInsertRowid) : null,
      changes: Number(res.rowsAffected || 0),
    };
  }
  const stmt = sqliteDb.prepare(sql);
  const cleanArgs = args.map((v) => (v === undefined ? null : v));
  if (/^\s*(SELECT|PRAGMA)\b/i.test(sql)) {
    const rows = stmt.all(...cleanArgs);
    return { rows, lastInsertRowid: null, changes: 0 };
  }
  const info = stmt.run(...cleanArgs);
  return {
    rows: [],
    lastInsertRowid: info?.lastInsertRowid != null ? Number(info.lastInsertRowid) : null,
    changes: Number(info?.changes || 0),
  };
}

async function queryAll(sql, args = []) {
  openConnection();
  if (mode === 'turso') {
    const res = await tursoClient.execute({ sql, args });
    return res.rows || [];
  }
  const stmt = sqliteDb.prepare(sql);
  return stmt.all(...args.map((v) => (v === undefined ? null : v)));
}

async function queryOne(sql, args = []) {
  const rows = await queryAll(sql, args);
  return rows[0] || null;
}

async function execBatch(statements) {
  openConnection();
  if (mode === 'turso') {
    await tursoClient.batch(
      statements.map((st) => (typeof st === 'string' ? st : { sql: st.sql, args: st.args || [] })),
      'write',
    );
    return;
  }
  sqliteDb.exec('BEGIN');
  try {
    for (const st of statements) {
      if (typeof st === 'string') {
        sqliteDb.exec(st);
      } else {
        const cleanArgs = (st.args || []).map((v) => (v === undefined ? null : v));
        sqliteDb.prepare(st.sql).run(...cleanArgs);
      }
    }
    sqliteDb.exec('COMMIT');
  } catch (err) {
    sqliteDb.exec('ROLLBACK');
    throw err;
  }
}

async function ensureSchemaAndSeed() {
  openConnection();

  const ddl = [
    `CREATE TABLE IF NOT EXISTS shop_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT NOT NULL,
      handle TEXT NOT NULL,
      instagram_handle TEXT NOT NULL,
      instagram_url TEXT NOT NULL,
      instagram_qr_image TEXT NOT NULL,
      tagline TEXT NOT NULL,
      zalo_phone TEXT NOT NULL,
      zalo_display TEXT NOT NULL,
      hours TEXT NOT NULL,
      hours_weekday TEXT,
      hours_weekend TEXT,
      location TEXT NOT NULL,
      greeting TEXT NOT NULL,
      sheets_webhook_url TEXT,
      export_token TEXT,
      notify_email TEXT,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      label TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0
    )`,
    `CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      price INTEGER NOT NULL,
      price_min INTEGER,
      price_max INTEGER,
      stores_json TEXT NOT NULL,
      unit TEXT NOT NULL,
      badge TEXT,
      short_desc TEXT NOT NULL,
      description TEXT NOT NULL,
      details_json TEXT NOT NULL,
      tags_json TEXT NOT NULL,
      image TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS inquiries (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      customer_name TEXT,
      message TEXT NOT NULL,
      items_json TEXT NOT NULL,
      total_estimate INTEGER NOT NULL DEFAULT 0,
      source TEXT NOT NULL DEFAULT 'instagram_dm',
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS ai_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      description TEXT,
      recipient TEXT,
      budget TEXT,
      categories_json TEXT,
      picked_json TEXT,
      is_custom_pick INTEGER NOT NULL DEFAULT 0,
      provider TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL UNIQUE,
      customer_name TEXT NOT NULL,
      address TEXT NOT NULL,
      phone TEXT NOT NULL,
      customer_ig TEXT NOT NULL,
      product_name TEXT NOT NULL,
      note TEXT,
      status TEXT NOT NULL DEFAULT 'Mới',
      sheet_synced INTEGER NOT NULL DEFAULT 0,
      sheet_error TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS admin_sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      username TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS uploaded_images (
      id TEXT PRIMARY KEY,
      mime_type TEXT NOT NULL,
      data_base64 TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS admin_notifications (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      type TEXT NOT NULL,
      ref_code TEXT NOT NULL DEFAULT '',
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      customer_ig TEXT NOT NULL DEFAULT '',
      customer_phone TEXT NOT NULL DEFAULT '',
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS push_subscriptions (
      endpoint TEXT PRIMARY KEY,
      p256dh TEXT NOT NULL,
      auth TEXT NOT NULL,
      user_agent TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,
  ];

  await execBatch(ddl);

  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN sheets_webhook_url TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN export_token TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN notify_email TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN smtp_user TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN smtp_pass TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN resend_api_key TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN vapid_public_key TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN vapid_private_key TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE products ADD COLUMN images_json TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }

  const seed = readSeedJson();
  const now = new Date().toISOString();

  const existingShop = await queryOne('SELECT id FROM shop_settings WHERE id = 1');
  if (!existingShop) {
    const s = seed.shop;
    await exec(
      `INSERT INTO shop_settings (
        id, name, handle, instagram_handle, instagram_url, instagram_qr_image,
        tagline, zalo_phone, zalo_display, hours, hours_weekday, hours_weekend,
        location, greeting, updated_at
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        s.name || 'AIN',
        s.handle || '@rookie_club26',
        s.instagramHandle || 'rookie_club26',
        s.instagramUrl || 'https://www.instagram.com/rookie_club26/',
        s.instagramQrImage || '/images/ain-instagram-qr.jpg',
        s.tagline || '',
        s.zaloPhone || '0900000000',
        s.zaloDisplay || '@rookie_club26',
        s.hours || 'Ngày thường 9h–2h · Cuối tuần 9h–3h',
        s.hoursWeekday || '9h – 2h',
        s.hoursWeekend || '9h – 3h',
        s.location || '',
        s.greeting || '',
        now,
      ],
    );
  }

  const catCountRow = await queryOne('SELECT COUNT(*) AS cnt FROM categories');
  if (Number(catCountRow?.cnt || 0) === 0 && Array.isArray(seed.categories)) {
    const catStmts = seed.categories.map((cat, idx) => ({
      sql: 'INSERT OR IGNORE INTO categories (id, label, sort_order) VALUES (?, ?, ?)',
      args: [cat.id, cat.label, idx],
    }));
    await execBatch(catStmts);
  }

  const prodCountRow = await queryOne('SELECT COUNT(*) AS cnt FROM products');
  if (Number(prodCountRow?.cnt || 0) === 0 && Array.isArray(seed.products)) {
    const prodStmts = seed.products.map((p, idx) => ({
      sql: `INSERT OR IGNORE INTO products (
        id, name, category, price, price_min, price_max, stores_json,
        unit, badge, short_desc, description, details_json, tags_json,
        image, sort_order, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
      args: [
        p.id,
        p.name,
        p.category,
        Number(p.price || 0),
        p.priceMin != null ? Number(p.priceMin) : Number(p.price || 0),
        p.priceMax != null ? Number(p.priceMax) : Number(p.price || 0),
        JSON.stringify(Array.isArray(p.stores) ? p.stores : ['daiso', 'oliveyoung']),
        p.unit || 'món',
        p.badge || '',
        p.shortDesc || '',
        p.description || '',
        JSON.stringify(Array.isArray(p.details) ? p.details : []),
        JSON.stringify(Array.isArray(p.tags) ? p.tags : []),
        p.image || '/images/prod-gift-box.jpg',
        idx,
        now,
        now,
      ],
    }));
    await execBatch(prodStmts);
  }

  // Ensure shop export_token & default notify_email exist
  const secretRow = await queryOne('SELECT export_token, notify_email FROM shop_settings WHERE id = 1');
  if (secretRow) {
    if (!String(secretRow.export_token || '').trim()) {
      const newExportToken = crypto.randomBytes(12).toString('hex');
      await exec('UPDATE shop_settings SET export_token = ? WHERE id = 1', [newExportToken]);
    }
    if (secretRow.notify_email == null) {
      const defaultEmail = String(process.env.NOTIFY_EMAIL || 'mafarender@gmail.com').trim();
      await exec('UPDATE shop_settings SET notify_email = ? WHERE id = 1', [defaultEmail]);
    }
  }

  // Seed default Admin user on first boot
  const adminCountRow = await queryOne('SELECT COUNT(*) AS cnt FROM admin_users');
  if (Number(adminCountRow?.cnt || 0) === 0) {
    const defaultUser = String(process.env.ADMIN_USERNAME || 'admin')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '') || 'admin';
    const defaultPass = String(process.env.ADMIN_PASSWORD || 'ain2026').trim() || 'ain2026';
    await exec(
      `INSERT INTO admin_users (username, password_hash, display_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      [defaultUser, hashPassword(defaultPass), 'Chủ shop AIN', now, now],
    );
  }
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, storedHash) {
  const parts = String(storedHash || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, hexHash] = parts;
  if (!salt || !hexHash) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hexHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export async function initDb() {
  if (!initPromise) {
    initPromise = ensureSchemaAndSeed().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

function rowToShop(row) {
  const shop = {
    name: String(row.name || 'AIN'),
    handle: String(row.handle || '@rookie_club26'),
    instagramHandle: String(row.instagram_handle || 'rookie_club26'),
    instagramUrl: String(row.instagram_url || 'https://www.instagram.com/rookie_club26/'),
    instagramQrImage: String(row.instagram_qr_image || '/images/ain-instagram-qr.jpg'),
    tagline: String(row.tagline || ''),
    zaloPhone: String(row.zalo_phone || '0900000000'),
    zaloDisplay: String(row.zalo_display || '@rookie_club26'),
    hours: String(row.hours || 'Ngày thường 9h–2h · Cuối tuần 9h–3h'),
    hoursWeekday: row.hours_weekday ? String(row.hours_weekday) : '9h – 2h',
    hoursWeekend: row.hours_weekend ? String(row.hours_weekend) : '9h – 3h',
    location: String(row.location || ''),
    greeting: String(row.greeting || ''),
  };

  if (process.env.SHOP_NAME && String(process.env.SHOP_NAME).trim()) {
    shop.name = String(process.env.SHOP_NAME).trim().slice(0, 60);
  }
  if (process.env.SHOP_INSTAGRAM_HANDLE && String(process.env.SHOP_INSTAGRAM_HANDLE).trim()) {
    const cleanIg = String(process.env.SHOP_INSTAGRAM_HANDLE)
      .trim()
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9._]/g, '');
    if (cleanIg.length >= 2) {
      shop.instagramHandle = cleanIg;
      shop.handle = `@${cleanIg}`;
      shop.instagramUrl = `https://www.instagram.com/${cleanIg}/`;
    }
  }
  return shop;
}

function normalizeProductImages(primaryImage, rawImages) {
  const seen = new Set();
  const out = [];
  const addUrl = (val) => {
    const clean = String(val || '').trim().slice(0, 500);
    if (!clean || seen.has(clean)) return;
    seen.add(clean);
    out.push(clean);
  };
  if (typeof primaryImage === 'string' && primaryImage.trim()) {
    addUrl(primaryImage);
  }
  if (Array.isArray(rawImages)) {
    for (const item of rawImages) {
      if (out.length >= 8) break;
      addUrl(item);
    }
  }
  if (out.length === 0) {
    out.push('/images/prod-gift-box.jpg');
  }
  return out.slice(0, 8);
}

function rowToProduct(row) {
  const parsedImages = safeJsonParse(row.images_json, []);
  const images = normalizeProductImages(row.image, parsedImages);
  return {
    id: String(row.id),
    name: String(row.name),
    category: String(row.category),
    price: Number(row.price || 0),
    priceMin: row.price_min != null ? Number(row.price_min) : Number(row.price || 0),
    priceMax: row.price_max != null ? Number(row.price_max) : Number(row.price || 0),
    stores: safeJsonParse(row.stores_json, ['daiso', 'oliveyoung']),
    unit: String(row.unit || 'món'),
    badge: row.badge ? String(row.badge) : undefined,
    shortDesc: String(row.short_desc || ''),
    description: String(row.description || ''),
    details: safeJsonParse(row.details_json, []),
    tags: safeJsonParse(row.tags_json, []),
    image: images[0],
    images,
    isActive: Number(row.is_active ?? 1) === 1,
  };
}

export async function getShopBundle() {
  await initDb();
  const [shopRow, catRows, prodRows] = await Promise.all([
    queryOne('SELECT * FROM shop_settings WHERE id = 1'),
    queryAll('SELECT id, label FROM categories ORDER BY sort_order ASC'),
    queryAll('SELECT * FROM products WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC'),
  ]);

  return {
    shop: rowToShop(shopRow || {}),
    categories: catRows.map((c) => ({ id: String(c.id), label: String(c.label) })),
    products: prodRows.map(rowToProduct),
  };
}

export async function updateShopSettings(payload) {
  await initDb();
  const currentRow = await queryOne('SELECT * FROM shop_settings WHERE id = 1');
  const next = rowToShop(currentRow || {});
  next.sheetsWebhookUrl = String(currentRow?.sheets_webhook_url || '').trim();
  next.notifyEmail =
    currentRow?.notify_email != null
      ? String(currentRow.notify_email).trim()
      : String(process.env.NOTIFY_EMAIL || 'mafarender@gmail.com').trim();
  let smtpUser = String(currentRow?.smtp_user || '').trim();
  let smtpPass = String(currentRow?.smtp_pass || '').trim();
  let resendApiKey = String(currentRow?.resend_api_key || '').trim();

  if (typeof payload.name === 'string' && payload.name.trim()) {
    next.name = payload.name.trim().slice(0, 60);
  }
  if (typeof payload.tagline === 'string' && payload.tagline.trim()) {
    next.tagline = payload.tagline.trim().slice(0, 180);
  }
  if (typeof payload.instagramHandle === 'string' && payload.instagramHandle.trim()) {
    const cleanIg = payload.instagramHandle
      .trim()
      .replace(/^@+/, '')
      .replace(/[^a-zA-Z0-9._]/g, '')
      .slice(0, 40);
    if (cleanIg.length < 2) {
      throw new Error('Instagram handle cần tối thiểu 2 ký tự hợp lệ.');
    }
    next.instagramHandle = cleanIg;
    next.handle = `@${cleanIg}`;
    next.instagramUrl = `https://www.instagram.com/${cleanIg}/`;
    next.zaloDisplay = `@${cleanIg}`;
  }
  if (typeof payload.hours === 'string' && payload.hours.trim()) {
    next.hours = payload.hours.trim().slice(0, 80);
  }
  if (typeof payload.location === 'string' && payload.location.trim()) {
    next.location = payload.location.trim().slice(0, 140);
  }
  if (typeof payload.sheetsWebhookUrl === 'string') {
    const trimmedHook = payload.sheetsWebhookUrl.trim().slice(0, 400);
    if (trimmedHook && !/^https:\/\//i.test(trimmedHook)) {
      throw new Error('Webhook Google Sheets phải bắt đầu bằng https://');
    }
    next.sheetsWebhookUrl = trimmedHook;
  }
  if (typeof payload.notifyEmail === 'string') {
    const trimmedEmail = payload.notifyEmail.trim().slice(0, 120);
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      throw new Error('Email nhận thông báo chưa đúng định dạng.');
    }
    next.notifyEmail = trimmedEmail;
  }
  if (typeof payload.smtpUser === 'string') {
    const trimmedSmtpUser = payload.smtpUser.trim().slice(0, 120);
    if (trimmedSmtpUser && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedSmtpUser)) {
      throw new Error('Gmail SMTP gửi đi chưa đúng định dạng.');
    }
    smtpUser = trimmedSmtpUser;
  }
  if (payload.clearSmtpPass === true) {
    smtpPass = '';
  } else if (typeof payload.smtpPass === 'string' && payload.smtpPass.trim()) {
    smtpPass = payload.smtpPass.replace(/\s+/g, '').trim().slice(0, 120);
  }
  if (payload.clearResendKey === true) {
    resendApiKey = '';
  } else if (typeof payload.resendApiKey === 'string' && payload.resendApiKey.trim()) {
    resendApiKey = payload.resendApiKey.trim().slice(0, 180);
  }

  await exec(
    `UPDATE shop_settings
     SET name = ?, handle = ?, instagram_handle = ?, instagram_url = ?, tagline = ?,
         zalo_display = ?, hours = ?, location = ?, sheets_webhook_url = ?, notify_email = ?,
         smtp_user = ?, smtp_pass = ?, resend_api_key = ?, updated_at = ?
     WHERE id = 1`,
    [
      next.name,
      next.handle,
      next.instagramHandle,
      next.instagramUrl,
      next.tagline,
      next.zaloDisplay,
      next.hours,
      next.location,
      next.sheetsWebhookUrl || '',
      next.notifyEmail || '',
      smtpUser,
      smtpPass,
      resendApiKey,
      new Date().toISOString(),
    ],
  );

  return next;
}

export async function createProduct(input) {
  await initDb();
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Vui lòng nhập tên sản phẩm.');

  const category = ['snack', 'cosmetic', 'decor', 'souvenir', 'fashion', 'other'].includes(
    String(input.category || ''),
  )
    ? String(input.category)
    : 'other';

  let priceMin = Number(input.priceMin || input.price || 0);
  let priceMax = Number(input.priceMax || input.price || 0);
  if (priceMin <= 0 && priceMax > 0) priceMin = priceMax;
  if (priceMax <= 0 && priceMin > 0) priceMax = priceMin;
  if (priceMin <= 0 && priceMax <= 0) {
    throw new Error('Vui lòng nhập khoảng giá tham khảo hợp lệ (> 0).');
  }
  if (priceMin > priceMax) [priceMin, priceMax] = [priceMax, priceMin];
  const price = Number(input.price) > 0 ? Number(input.price) : Math.round((priceMin + priceMax) / 2);

  let id = toSlug(input.id || name);
  const dup = await queryOne('SELECT id FROM products WHERE id = ?', [id]);
  if (dup) {
    id = `${id}-${Date.now().toString().slice(-4)}`;
  }

  const maxSortRow = await queryOne('SELECT COALESCE(MAX(sort_order), -1) AS m FROM products');
  const sortOrder = Number(maxSortRow?.m ?? -1) + 1;
  const now = new Date().toISOString();

  const unit = String(input.unit || 'món').trim().slice(0, 30) || 'món';
  const images = normalizeProductImages(input.image, input.images);
  const image = images[0];
  const badge = String(input.badge || '').trim().slice(0, 40);
  const shortDesc =
    String(input.shortDesc || '').trim() || `Hàng chính hãng Hàn Quốc do AIN tuyển chọn (${name}).`;
  const description = String(input.description || '').trim() || shortDesc;
  const stores =
    Array.isArray(input.stores) && input.stores.length > 0 ? input.stores : ['oliveyoung', 'daiso'];
  const details =
    Array.isArray(input.details) && input.details.length > 0
      ? input.details
      : [
          'Hàng chính hãng 100%, hỗ trợ gửi ảnh bill store Hàn Quốc',
          'Nhắn Instagram @rookie_club26 để kiểm tra mẫu thực tế & báo phí ship',
        ];
  const tags =
    Array.isArray(input.tags) && input.tags.length > 0
      ? input.tags
      : [category, ...name.toLowerCase().split(/\s+/).filter((w) => w.length >= 2)];

  await exec(
    `INSERT INTO products (
      id, name, category, price, price_min, price_max, stores_json,
      unit, badge, short_desc, description, details_json, tags_json,
      image, images_json, sort_order, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
    [
      id,
      name,
      category,
      price,
      priceMin,
      priceMax,
      JSON.stringify(stores),
      unit,
      badge,
      shortDesc,
      description,
      JSON.stringify(details),
      JSON.stringify(tags),
      image,
      JSON.stringify(images),
      sortOrder,
      now,
      now,
    ],
  );

  const created = await queryOne('SELECT * FROM products WHERE id = ?', [id]);
  return rowToProduct(created);
}

export async function listAllProductsAdmin() {
  await initDb();
  const rows = await queryAll(
    'SELECT * FROM products ORDER BY is_active DESC, sort_order ASC, created_at DESC',
  );
  return rows.map(rowToProduct);
}

export async function getAdminShopSecrets() {
  await initDb();
  const row = await queryOne(
    'SELECT sheets_webhook_url, export_token, notify_email, smtp_user, smtp_pass, resend_api_key FROM shop_settings WHERE id = 1',
  );
  let exportToken = String(row?.export_token || '').trim();
  if (!exportToken) {
    exportToken = crypto.randomBytes(12).toString('hex');
    await exec('UPDATE shop_settings SET export_token = ? WHERE id = 1', [exportToken]);
  }
  const sheetsWebhookUrl =
    (row?.sheets_webhook_url && String(row.sheets_webhook_url).trim()) ||
    String(process.env.GOOGLE_SHEETS_WEBHOOK_URL || '').trim() ||
    '';
  const notifyEmail =
    row?.notify_email != null
      ? String(row.notify_email).trim()
      : String(process.env.NOTIFY_EMAIL || 'mafarender@gmail.com').trim();
  const smtpUser =
    String(row?.smtp_user || '').trim() ||
    String(process.env.SMTP_USER || '').trim() ||
    notifyEmail;
  const smtpPass =
    String(row?.smtp_pass || '').trim() ||
    String(process.env.SMTP_PASS || '').trim() ||
    '';
  const resendApiKey =
    String(row?.resend_api_key || '').trim() ||
    String(process.env.RESEND_API_KEY || '').trim() ||
    '';
  return {
    exportToken,
    sheetsWebhookUrl,
    notifyEmail,
    smtpUser,
    smtpPass,
    resendApiKey,
    hasSmtpPass: Boolean(smtpPass),
    hasResendKey: Boolean(resendApiKey),
  };
}

export async function authenticateAdmin(username, password) {
  await initDb();
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanPass = String(password || '');
  if (!cleanUser || !cleanPass) {
    throw new Error('Vui lòng nhập đầy đủ tên đăng nhập và mật khẩu.');
  }
  const user = await queryOne('SELECT * FROM admin_users WHERE LOWER(username) = ?', [cleanUser]);
  if (!user || !verifyPassword(cleanPass, user.password_hash)) {
    throw new Error('Sai tài khoản hoặc mật khẩu Quản trị.');
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + 14 * 86_400_000).toISOString();
  const token = crypto.randomBytes(32).toString('hex');

  await exec('DELETE FROM admin_sessions WHERE expires_at < ?', [now.toISOString()]);
  await exec(
    `INSERT INTO admin_sessions (token, user_id, username, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [token, Number(user.id), String(user.username), expiresAt, now.toISOString()],
  );

  return {
    token,
    expiresAt,
    user: {
      id: Number(user.id),
      username: String(user.username),
      displayName: String(user.display_name || 'Chủ shop AIN'),
    },
  };
}

export async function getAdminSession(token) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) return null;
  await initDb();
  const row = await queryOne('SELECT * FROM admin_sessions WHERE token = ?', [cleanToken]);
  if (!row) return null;
  if (Date.parse(String(row.expires_at || '')) <= Date.now()) {
    await exec('DELETE FROM admin_sessions WHERE token = ?', [cleanToken]);
    return null;
  }
  const user = await queryOne('SELECT id, username, display_name FROM admin_users WHERE id = ?', [
    Number(row.user_id),
  ]);
  if (!user) return null;
  return {
    userId: Number(user.id),
    username: String(user.username),
    displayName: String(user.display_name || 'Chủ shop AIN'),
    expiresAt: String(row.expires_at),
  };
}

export async function revokeAdminSession(token) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) return;
  await initDb();
  await exec('DELETE FROM admin_sessions WHERE token = ?', [cleanToken]);
}

export async function changeAdminPassword(userId, currentPassword, newPassword, newUsername) {
  await initDb();
  const user = await queryOne('SELECT * FROM admin_users WHERE id = ?', [Number(userId)]);
  if (!user || !verifyPassword(String(currentPassword || ''), user.password_hash)) {
    throw new Error('Mật khẩu hiện tại không đúng.');
  }

  let nextUsername = String(user.username);
  if (typeof newUsername === 'string' && newUsername.trim()) {
    const candidate = newUsername
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9._-]/g, '');
    if (candidate.length < 3 || candidate.length > 32) {
      throw new Error('Tên đăng nhập mới cần 3–32 ký tự (chữ thường, số, ., _, -).');
    }
    if (candidate !== nextUsername) {
      const conflict = await queryOne(
        'SELECT id FROM admin_users WHERE LOWER(username) = ? AND id != ?',
        [candidate, Number(userId)],
      );
      if (conflict) throw new Error('Tên đăng nhập này đã tồn tại.');
      nextUsername = candidate;
    }
  }

  const cleanNewPass = String(newPassword || '').trim();
  if (!cleanNewPass && nextUsername === String(user.username)) {
    throw new Error('Vui lòng nhập Tên đăng nhập mới hoặc Mật khẩu mới.');
  }
  if (cleanNewPass && cleanNewPass.length < 6) {
    throw new Error('Mật khẩu mới cần tối thiểu 6 ký tự.');
  }

  const nextHash = cleanNewPass ? hashPassword(cleanNewPass) : user.password_hash;
  const now = new Date().toISOString();
  await exec(
    'UPDATE admin_users SET username = ?, password_hash = ?, updated_at = ? WHERE id = ?',
    [nextUsername, nextHash, now, Number(userId)],
  );
  await exec('UPDATE admin_sessions SET username = ? WHERE user_id = ?', [
    nextUsername,
    Number(userId),
  ]);
  return { ok: true, username: nextUsername };
}

export async function saveUploadedImage({ mimeType, dataBase64 }) {
  await initDb();
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(mimeType)) {
    throw new Error('Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.');
  }
  const buf = Buffer.from(String(dataBase64 || ''), 'base64');
  if (buf.length === 0 || buf.length > 1_500_000) {
    throw new Error('Ảnh tải lên phải nhỏ hơn 1.5 MB.');
  }
  const id = `img-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  await exec(
    `INSERT INTO uploaded_images (id, mime_type, data_base64, size_bytes, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [id, mimeType, buf.toString('base64'), buf.length, new Date().toISOString()],
  );
  return {
    id,
    url: `/api/images/${id}`,
    sizeBytes: buf.length,
  };
}

export async function getUploadedImage(id) {
  const cleanId = String(id || '').trim();
  if (!/^img-[a-z0-9-]+$/i.test(cleanId)) return null;
  await initDb();
  const row = await queryOne('SELECT mime_type, data_base64 FROM uploaded_images WHERE id = ?', [
    cleanId,
  ]);
  if (!row) return null;
  return {
    mimeType: String(row.mime_type),
    buffer: Buffer.from(String(row.data_base64), 'base64'),
  };
}

export async function updateProduct(id, input) {
  await initDb();
  const existingRow = await queryOne('SELECT * FROM products WHERE id = ?', [id]);
  if (!existingRow) {
    throw new Error('Không tìm thấy sản phẩm để cập nhật.');
  }
  const existing = rowToProduct(existingRow);

  const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim() : existing.name;
  const category = ['snack', 'cosmetic', 'decor', 'souvenir', 'fashion', 'other'].includes(
    String(input.category || ''),
  )
    ? String(input.category)
    : existing.category;

  let priceMin =
    input.priceMin != null && Number(input.priceMin) > 0 ? Number(input.priceMin) : existing.priceMin;
  let priceMax =
    input.priceMax != null && Number(input.priceMax) > 0 ? Number(input.priceMax) : existing.priceMax;
  if (priceMin > priceMax) [priceMin, priceMax] = [priceMax, priceMin];
  const price =
    input.price != null && Number(input.price) > 0
      ? Number(input.price)
      : Math.round((priceMin + priceMax) / 2);

  const unit = typeof input.unit === 'string' && input.unit.trim() ? input.unit.trim() : existing.unit;
  const images = normalizeProductImages(
    typeof input.image === 'string' && input.image.trim() ? input.image.trim() : existing.image,
    Array.isArray(input.images) ? input.images : existing.images,
  );
  const image = images[0];
  const badge = typeof input.badge === 'string' ? input.badge.trim() : existing.badge || '';
  const shortDesc =
    typeof input.shortDesc === 'string' && input.shortDesc.trim()
      ? input.shortDesc.trim()
      : existing.shortDesc;
  const description =
    typeof input.description === 'string' && input.description.trim()
      ? input.description.trim()
      : existing.description;
  const stores =
    Array.isArray(input.stores) && input.stores.length > 0 ? input.stores : existing.stores;
  const details =
    Array.isArray(input.details) && input.details.length > 0
      ? input.details.map((d) => String(d).trim()).filter(Boolean)
      : existing.details;
  const tags =
    Array.isArray(input.tags) && input.tags.length > 0
      ? input.tags.map((t) => String(t).trim()).filter(Boolean)
      : existing.tags;
  const isActive =
    typeof input.isActive === 'boolean' ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0;

  await exec(
    `UPDATE products
     SET name = ?, category = ?, price = ?, price_min = ?, price_max = ?,
         stores_json = ?, unit = ?, badge = ?, short_desc = ?, description = ?,
         details_json = ?, tags_json = ?, image = ?, images_json = ?, is_active = ?, updated_at = ?
     WHERE id = ?`,
    [
      name,
      category,
      price,
      priceMin,
      priceMax,
      JSON.stringify(stores),
      unit,
      badge,
      shortDesc,
      description,
      JSON.stringify(details),
      JSON.stringify(tags),
      image,
      JSON.stringify(images),
      isActive,
      new Date().toISOString(),
      id,
    ],
  );

  const updated = await queryOne('SELECT * FROM products WHERE id = ?', [id]);
  return rowToProduct(updated);
}

export async function deleteProduct(id) {
  await initDb();
  const res = await exec('DELETE FROM products WHERE id = ?', [id]);
  if (res.changes === 0) {
    throw new Error('Không tìm thấy sản phẩm để xóa.');
  }
  return { deletedId: id };
}

export async function logInquiry(input) {
  await initDb();
  const customerName = String(input.customerName || '').trim().slice(0, 80);
  const message = String(input.message || '').trim().slice(0, 1500);
  if (!message) throw new Error('Nội dung hỏi đơn không được trống.');

  const items = Array.isArray(input.items)
    ? input.items.map((it) => ({
        id: it?.id || it?.product?.id || '',
        name: it?.name || it?.product?.name || '',
        quantity: Number(it?.quantity || 1),
        price: Number(it?.price || it?.product?.price || 0),
      }))
    : [];
  const totalEstimate = Number(input.totalEstimate || 0);
  const source = String(input.source || 'instagram_dm').slice(0, 40);
  const createdAt = new Date().toISOString();

  const res = await exec(
    `INSERT INTO inquiries (customer_name, message, items_json, total_estimate, source, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [customerName, message, JSON.stringify(items), totalEstimate, source, createdAt],
  );

  return {
    id: res.lastInsertRowid,
    customerName,
    message,
    items,
    totalEstimate,
    source,
    createdAt,
  };
}

export async function listInquiries(limit = 40) {
  await initDb();
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 40));
  const rows = await queryAll(
    `SELECT * FROM inquiries ORDER BY id DESC LIMIT ${safeLimit}`,
  );
  return rows.map((r) => ({
    id: Number(r.id),
    customerName: r.customer_name ? String(r.customer_name) : '',
    message: String(r.message || ''),
    items: safeJsonParse(r.items_json, []),
    totalEstimate: Number(r.total_estimate || 0),
    source: String(r.source || 'instagram_dm'),
    createdAt: String(r.created_at || ''),
  }));
}

export async function logAiRecommendation(input) {
  try {
    await initDb();
    await exec(
      `INSERT INTO ai_logs (
        description, recipient, budget, categories_json, picked_json,
        is_custom_pick, provider, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        String(input.description || '').slice(0, 400),
        String(input.recipient || '').slice(0, 80),
        String(input.budget || '').slice(0, 60),
        JSON.stringify(Array.isArray(input.categories) ? input.categories : []),
        JSON.stringify(Array.isArray(input.pickedIds) ? input.pickedIds : []),
        input.isCustomPick ? 1 : 0,
        String(input.provider || '').slice(0, 60),
        new Date().toISOString(),
      ],
    );
  } catch {
    // Never let analytics logging break AI recommendations
  }
}

const VALID_ORDER_STATUSES = ['Mới', 'Đã báo giá', 'Đã chốt', 'Đã giao', 'Đã hủy'];

function rowToOrder(r) {
  return {
    id: Number(r.id),
    orderCode: String(r.order_code || ''),
    customerName: String(r.customer_name || ''),
    address: String(r.address || ''),
    phone: String(r.phone || ''),
    customerIg: String(r.customer_ig || ''),
    productName: String(r.product_name || ''),
    note: r.note ? String(r.note) : '',
    status: String(r.status || 'Mới'),
    sheetSynced: Boolean(Number(r.sheet_synced || 0)),
    sheetError: r.sheet_error ? String(r.sheet_error) : '',
    createdAt: String(r.created_at || ''),
  };
}

export async function createOrder(input) {
  await initDb();
  const customerName = String(input.customerName || '').trim().slice(0, 100);
  const address = String(input.address || '').trim().slice(0, 240);
  const rawPhone = String(input.phone || '').trim().slice(0, 32);
  const customerIg = String(input.customerIg || '').trim().slice(0, 80);
  const rawProductName = String(input.productName || '').trim().slice(0, 500);
  const note = String(input.note || '').trim().slice(0, 400);

  if (customerName.length < 2) throw new Error('Vui lòng nhập tên đầy đủ của bạn.');
  if (address.length < 4) throw new Error('Vui lòng nhập địa chỉ nhận hàng rõ ràng.');
  const phoneDigits = rawPhone.replace(/\D/g, '');
  if (phoneDigits.length < 9 || phoneDigits.length > 12) {
    throw new Error('Số điện thoại chưa hợp lệ (cần 9–11 chữ số).');
  }
  const phone = rawPhone.startsWith('+') ? `+${phoneDigits}` : phoneDigits;
  if (!customerIg) throw new Error('Vui lòng nhập Instagram của bạn.');

  // Strictly validate ordered item(s) against active products in shop database
  const activeRows = await queryAll('SELECT id, name FROM products WHERE is_active = 1');
  const byId = new Map(activeRows.map((r) => [String(r.id), String(r.name)]));
  const byNameLower = new Map(activeRows.map((r) => [String(r.name).trim().toLowerCase(), String(r.name)]));

  const resolvedParts = [];
  if (Array.isArray(input.productIds) && input.productIds.length > 0) {
    for (const entry of input.productIds) {
      const pid = typeof entry === 'string' ? entry : String(entry?.id || '');
      const qty = Math.max(1, Math.min(20, Number(typeof entry === 'object' ? entry?.quantity : 1) || 1));
      const matchedName = byId.get(pid);
      if (matchedName) {
        resolvedParts.push(`${qty}x ${matchedName}`);
      }
    }
  } else if (rawProductName) {
    for (const chunk of rawProductName.split(',').map((s) => s.trim()).filter(Boolean)) {
      const qtyMatch = chunk.match(/^(\d+)\s*x\s+(.+)$/i);
      const qty = qtyMatch ? Math.max(1, Math.min(20, Number(qtyMatch[1]) || 1)) : 1;
      const cleanName = (qtyMatch ? qtyMatch[2] : chunk).trim().toLowerCase();
      const matchedName = byNameLower.get(cleanName);
      if (matchedName) {
        resolvedParts.push(`${qty}x ${matchedName}`);
      }
    }
  }

  if (resolvedParts.length === 0) {
    throw new Error('Vui lòng chọn ít nhất 1 sản phẩm có trong danh sách hàng của shop.');
  }
  const productName = resolvedParts.join(', ').slice(0, 500);

  const nowDate = new Date();
  const yymmdd = nowDate.toISOString().slice(2, 10).replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  const orderCode = `AIN-${yymmdd}-${rand}`;
  const createdAt = nowDate.toISOString();

  const res = await exec(
    `INSERT INTO orders (
      order_code, customer_name, address, phone, customer_ig,
      product_name, note, status, sheet_synced, sheet_error, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'Mới', 0, '', ?)`,
    [orderCode, customerName, address, phone, customerIg, productName, note, createdAt],
  );

  const row = await queryOne('SELECT * FROM orders WHERE id = ?', [res.lastInsertRowid]);
  return row ? rowToOrder(row) : {
    id: res.lastInsertRowid,
    orderCode,
    customerName,
    address,
    phone,
    customerIg,
    productName,
    note,
    status: 'Mới',
    sheetSynced: false,
    sheetError: '',
    createdAt,
  };
}

export async function markOrderSheetSync(id, synced, errorMsg = '') {
  await initDb();
  await exec(
    'UPDATE orders SET sheet_synced = ?, sheet_error = ? WHERE id = ?',
    [synced ? 1 : 0, String(errorMsg || '').slice(0, 240), Number(id)],
  );
}

export async function listOrders(limit = 200) {
  await initDb();
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 200));
  const rows = await queryAll(`SELECT * FROM orders ORDER BY id DESC LIMIT ${safeLimit}`);
  return rows.map(rowToOrder);
}

function maskCustomerName(name) {
  const parts = collapseSpaces(name).split(' ').filter(Boolean);
  if (parts.length <= 1) return parts[0] ? `${parts[0][0]}***` : 'Khách hàng';
  const last = parts[parts.length - 1];
  return `${parts[0]} *** ${last[0]}**`;
}

function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 7) return '***';
  return `${digits.slice(0, 3)}****${digits.slice(-3)}`;
}

export async function trackOrdersPublic(rawQuery) {
  await initDb();
  const q = collapseSpaces(rawQuery);
  const exactCodeMatch = /^AIN-\d{6}-\d{4}$/i.test(q);
  const qDigits = q.replace(/\D/g, '');
  const phoneMatch = qDigits.length >= 9;

  if (!exactCodeMatch && !phoneMatch) {
    throw new Error('Vui lòng nhập đúng Mã đơn (vd: AIN-261209-1234) hoặc Số điện thoại đầy đủ.');
  }

  let matchedRows = [];
  if (exactCodeMatch) {
    matchedRows = await queryAll(
      'SELECT * FROM orders WHERE UPPER(order_code) = ? ORDER BY id DESC LIMIT 10',
      [q.toUpperCase()],
    );
  } else {
    const allRows = await queryAll('SELECT * FROM orders ORDER BY id DESC LIMIT 400');
    matchedRows = allRows
      .filter((r) => String(r.phone || '').replace(/\D/g, '') === qDigits)
      .slice(0, 10);
  }

  return matchedRows.map((r) => ({
    orderCode: String(r.order_code || ''),
    status: String(r.status || 'Mới'),
    productName: String(r.product_name || ''),
    createdAt: String(r.created_at || ''),
    customerNameMasked: maskCustomerName(r.customer_name),
    phoneMasked: maskPhone(r.phone),
    customerIg: String(r.customer_ig || ''),
    sheetSynced: Boolean(Number(r.sheet_synced || 0)),
  }));
}

export async function updateOrderStatus(id, status) {
  await initDb();
  const cleanStatus = VALID_ORDER_STATUSES.includes(String(status || ''))
    ? String(status)
    : 'Mới';
  const res = await exec('UPDATE orders SET status = ? WHERE id = ?', [cleanStatus, Number(id)]);
  if (res.changes === 0) {
    throw new Error('Không tìm thấy đơn hàng để cập nhật.');
  }
  const row = await queryOne('SELECT * FROM orders WHERE id = ?', [Number(id)]);
  return row ? rowToOrder(row) : null;
}

export async function deleteOrder(id) {
  await initDb();
  const res = await exec('DELETE FROM orders WHERE id = ?', [Number(id)]);
  if (res.changes === 0) {
    throw new Error('Không tìm thấy đơn hàng để xóa.');
  }
  return { deletedId: Number(id) };
}

function collapseSpaces(val) {
  return String(val ?? '').trim().replace(/\s+/g, ' ');
}

function normalizePhoneDisplay(phone) {
  const raw = collapseSpaces(phone);
  const keepPlus = raw.startsWith('+');
  const digits = raw.replace(/\D/g, '');
  if (digits.length >= 9 && digits.length <= 12) {
    return keepPlus ? `+${digits}` : digits;
  }
  return raw;
}

function normalizeIgDisplay(ig) {
  const raw = collapseSpaces(ig);
  if (!raw) return '';
  if (/^https?:\/\//i.test(raw)) return raw;
  const stripped = raw.replace(/^@+/, '').replace(/\s+/g, '');
  return stripped ? `@${stripped}` : raw;
}

export async function normalizeCustomerRecords() {
  await initDb();
  const [orderRows, inqRows] = await Promise.all([
    queryAll('SELECT * FROM orders ORDER BY id ASC'),
    queryAll('SELECT id FROM inquiries'),
  ]);

  let ordersNormalized = 0;
  const updateStatements = [];
  const normalizedList = [];

  for (const r of orderRows) {
    const cleanName = collapseSpaces(r.customer_name);
    const cleanAddr = collapseSpaces(r.address);
    const cleanPhone = normalizePhoneDisplay(r.phone);
    const cleanIg = normalizeIgDisplay(r.customer_ig);
    const cleanProd = collapseSpaces(r.product_name);
    const cleanNote = collapseSpaces(r.note || '');

    const changed =
      cleanName !== String(r.customer_name || '') ||
      cleanAddr !== String(r.address || '') ||
      cleanPhone !== String(r.phone || '') ||
      cleanIg !== String(r.customer_ig || '') ||
      cleanProd !== String(r.product_name || '') ||
      cleanNote !== String(r.note || '');

    if (changed) {
      ordersNormalized += 1;
      updateStatements.push({
        sql: `UPDATE orders
              SET customer_name = ?, address = ?, phone = ?, customer_ig = ?, product_name = ?, note = ?
              WHERE id = ?`,
        args: [cleanName, cleanAddr, cleanPhone, cleanIg, cleanProd, cleanNote, Number(r.id)],
      });
    }

    normalizedList.push({
      id: Number(r.id),
      orderCode: String(r.order_code || ''),
      customerName: cleanName,
      phone: cleanPhone,
      productName: cleanProd.toLowerCase(),
      createdAtMs: Date.parse(String(r.created_at || '')) || 0,
    });
  }

  if (updateStatements.length > 0) {
    await execBatch(updateStatements);
  }

  // Read-only duplicate detection (NEVER auto-deletes customer orders)
  const duplicateAlerts = [];
  for (let i = 0; i < normalizedList.length; i += 1) {
    for (let j = i + 1; j < normalizedList.length; j += 1) {
      const a = normalizedList[i];
      const b = normalizedList[j];
      const diffMin = Math.abs(b.createdAtMs - a.createdAtMs) / 60_000;
      if (
        a.phone &&
        a.phone === b.phone &&
        a.productName === b.productName &&
        diffMin <= 15
      ) {
        duplicateAlerts.push({
          orderCodeA: a.orderCode,
          orderCodeB: b.orderCode,
          customerName: a.customerName,
          phone: a.phone,
          productName: b.productName,
          minutesApart: Math.round(diffMin * 10) / 10,
        });
      }
    }
  }

  const statusAfter = await getDbStatus();
  return {
    totalOrdersChecked: orderRows.length,
    ordersNormalized,
    totalInquiriesChecked: inqRows.length,
    duplicateAlerts,
    protectedCounts: statusAfter.counts,
  };
}

export async function exportFullBackupSnapshot() {
  await initDb();
  const [bundle, orders, inquiries] = await Promise.all([
    getShopBundle(),
    listOrders(500),
    listInquiries(500),
  ]);

  return {
    exportedAt: new Date().toISOString(),
    dbEngine: mode,
    counts: {
      products: bundle.products.length,
      categories: bundle.categories.length,
      orders: orders.length,
      inquiries: inquiries.length,
    },
    data: {
      shop: bundle.shop,
      categories: bundle.categories,
      products: bundle.products,
      orders,
      inquiries,
    },
  };
}

export async function pruneOldAiLogs(days = 30) {
  await initDb();
  const safeDays = Math.max(7, Math.min(365, Number(days) || 30));
  const cutoffIso = new Date(Date.now() - safeDays * 86_400_000).toISOString();
  const res = await exec('DELETE FROM ai_logs WHERE created_at < ?', [cutoffIso]);
  const statusAfter = await getDbStatus();
  return {
    days: safeDays,
    cutoffIso,
    prunedAiLogs: Number(res.changes || 0),
    remainingAiLogs: statusAfter.counts.aiLogs,
    protectedCounts: statusAfter.counts,
  };
}

export async function getDataHealthSummary() {
  await initDb();
  const [status, orderRows] = await Promise.all([
    getDbStatus(),
    queryAll('SELECT customer_name, address, phone, customer_ig, product_name, note, sheet_synced FROM orders'),
  ]);

  let unsyncedOrders = 0;
  let needsNormalizationCount = 0;
  for (const r of orderRows) {
    if (!Number(r.sheet_synced || 0)) unsyncedOrders += 1;
    const needsClean =
      collapseSpaces(r.customer_name) !== String(r.customer_name || '') ||
      collapseSpaces(r.address) !== String(r.address || '') ||
      normalizePhoneDisplay(r.phone) !== String(r.phone || '') ||
      normalizeIgDisplay(r.customer_ig) !== String(r.customer_ig || '') ||
      collapseSpaces(r.product_name) !== String(r.product_name || '');
    if (needsClean) needsNormalizationCount += 1;
  }

  return {
    dbEngine: status.engine,
    engineLabel: status.engineLabel,
    connected: status.connected,
    counts: status.counts,
    unsyncedOrders,
    needsNormalizationCount,
  };
}

export async function createAdminNotification({
  type = 'order',
  refCode = '',
  title = '',
  body = '',
  customerIg = '',
  customerPhone = '',
}) {
  await initDb();
  const now = new Date().toISOString();
  const res = await exec(
    `INSERT INTO admin_notifications (type, ref_code, title, body, customer_ig, customer_phone, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
    [
      String(type || 'order').slice(0, 24),
      String(refCode || '').slice(0, 40),
      String(title || '').slice(0, 180),
      String(body || '').slice(0, 1200),
      String(customerIg || '').slice(0, 80),
      String(customerPhone || '').slice(0, 40),
      now,
    ],
  );
  const id = Number(res.lastInsertRowid || 0);
  return {
    id,
    type,
    refCode,
    title,
    body,
    customerIg,
    customerPhone,
    isRead: false,
    createdAt: now,
  };
}

export async function listAdminNotifications(limit = 50) {
  await initDb();
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 50));
  const [unreadRow, rows] = await Promise.all([
    queryOne('SELECT COUNT(*) AS cnt FROM admin_notifications WHERE is_read = 0'),
    queryAll('SELECT * FROM admin_notifications ORDER BY id DESC LIMIT ?', [safeLimit]),
  ]);
  return {
    unreadCount: Number(unreadRow?.cnt || 0),
    items: rows.map((r) => ({
      id: Number(r.id),
      type: String(r.type || 'order'),
      refCode: String(r.ref_code || ''),
      title: String(r.title || ''),
      body: String(r.body || ''),
      customerIg: String(r.customer_ig || ''),
      customerPhone: String(r.customer_phone || ''),
      isRead: Number(r.is_read || 0) === 1,
      createdAt: String(r.created_at || ''),
    })),
  };
}

export async function markNotificationsRead({ id = null, all = false } = {}) {
  await initDb();
  if (all) {
    await exec('UPDATE admin_notifications SET is_read = 1 WHERE is_read = 0');
  } else if (id != null && Number.isFinite(Number(id))) {
    await exec('UPDATE admin_notifications SET is_read = 1 WHERE id = ?', [Number(id)]);
  }
  const unreadRow = await queryOne('SELECT COUNT(*) AS cnt FROM admin_notifications WHERE is_read = 0');
  return { unreadCount: Number(unreadRow?.cnt || 0) };
}

export async function getOrInitVapidKeys(generatorFn) {
  await initDb();
  const envPub = String(process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = String(process.env.VAPID_PRIVATE_KEY || '').trim();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv };
  }
  const row = await queryOne(
    'SELECT vapid_public_key, vapid_private_key FROM shop_settings WHERE id = 1',
  );
  let publicKey = String(row?.vapid_public_key || '').trim();
  let privateKey = String(row?.vapid_private_key || '').trim();
  if (!publicKey || !privateKey) {
    const generated = generatorFn();
    publicKey = String(generated.publicKey || '').trim();
    privateKey = String(generated.privateKey || '').trim();
    await exec(
      'UPDATE shop_settings SET vapid_public_key = ?, vapid_private_key = ? WHERE id = 1',
      [publicKey, privateKey],
    );
  }
  return { publicKey, privateKey };
}

export async function savePushSubscription({ endpoint, p256dh, auth, userAgent = '' }) {
  await initDb();
  const cleanEndpoint = String(endpoint || '').trim();
  const cleanP256dh = String(p256dh || '').trim();
  const cleanAuth = String(auth || '').trim();
  if (!cleanEndpoint || !cleanP256dh || !cleanAuth) {
    throw new Error('Subscription Web Push không hợp lệ.');
  }
  await exec(
    `INSERT OR REPLACE INTO push_subscriptions (endpoint, p256dh, auth, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [
      cleanEndpoint.slice(0, 600),
      cleanP256dh.slice(0, 250),
      cleanAuth.slice(0, 120),
      String(userAgent || '').slice(0, 200),
      new Date().toISOString(),
    ],
  );
  const cntRow = await queryOne('SELECT COUNT(*) AS cnt FROM push_subscriptions');
  return Number(cntRow?.cnt || 0);
}

export async function deletePushSubscription(endpoint) {
  await initDb();
  const cleanEndpoint = String(endpoint || '').trim();
  if (cleanEndpoint) {
    await exec('DELETE FROM push_subscriptions WHERE endpoint = ?', [cleanEndpoint]);
  }
  const cntRow = await queryOne('SELECT COUNT(*) AS cnt FROM push_subscriptions');
  return Number(cntRow?.cnt || 0);
}

export async function listPushSubscriptions() {
  await initDb();
  const rows = await queryAll('SELECT * FROM push_subscriptions ORDER BY created_at DESC');
  return rows.map((r) => ({
    endpoint: String(r.endpoint || ''),
    keys: {
      p256dh: String(r.p256dh || ''),
      auth: String(r.auth || ''),
    },
    userAgent: String(r.user_agent || ''),
    createdAt: String(r.created_at || ''),
  }));
}

export async function getDbStatus() {
  await initDb();
  const [prodRow, catRow, inqRow, aiRow, orderRow] = await Promise.all([
    queryOne('SELECT COUNT(*) AS cnt FROM products WHERE is_active = 1'),
    queryOne('SELECT COUNT(*) AS cnt FROM categories'),
    queryOne('SELECT COUNT(*) AS cnt FROM inquiries'),
    queryOne('SELECT COUNT(*) AS cnt FROM ai_logs'),
    queryOne('SELECT COUNT(*) AS cnt FROM orders'),
  ]);

  return {
    ok: true,
    connected: true,
    engine: mode,
    engineLabel: mode === 'turso' ? 'Turso Cloud (LibSQL)' : 'SQLite Local (chưa gắn Turso env)',
    target: sanitizedTarget,
    counts: {
      products: Number(prodRow?.cnt || 0),
      categories: Number(catRow?.cnt || 0),
      inquiries: Number(inqRow?.cnt || 0),
      aiLogs: Number(aiRow?.cnt || 0),
      orders: Number(orderRow?.cnt || 0),
    },
  };
}
