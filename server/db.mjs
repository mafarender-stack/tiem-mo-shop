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
      smtp_user TEXT,
      smtp_pass TEXT,
      resend_api_key TEXT,
      brevo_api_key TEXT,
      email_alerts_enabled INTEGER NOT NULL DEFAULT 1,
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
      view_count INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS admin_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      display_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner',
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
    `CREATE TABLE IF NOT EXISTS confirmed_sales_stats (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sale_code TEXT UNIQUE NOT NULL,
      product_summary TEXT NOT NULL,
      total_quantity INTEGER NOT NULL DEFAULT 1,
      total_amount INTEGER NOT NULL DEFAULT 0,
      province TEXT NOT NULL,
      delivery_method TEXT NOT NULL DEFAULT '',
      delivery_area TEXT NOT NULL DEFAULT '',
      staff_note TEXT NOT NULL DEFAULT '',
      confirmed_by TEXT NOT NULL DEFAULT 'admin',
      confirmed_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS gift_combos (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      tagline TEXT NOT NULL DEFAULT '',
      description TEXT NOT NULL DEFAULT '',
      product_ids_json TEXT NOT NULL DEFAULT '[]',
      original_price INTEGER NOT NULL DEFAULT 0,
      combo_price_min INTEGER NOT NULL DEFAULT 0,
      combo_price_max INTEGER NOT NULL DEFAULT 0,
      badge TEXT NOT NULL DEFAULT 'Set quà ưu đãi',
      image_url TEXT NOT NULL DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS admin_audit_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      actor TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'owner',
      action TEXT NOT NULL,
      target TEXT NOT NULL DEFAULT '',
      detail TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    )`,
  ];

  await execBatch(ddl);

  // Zero User-Data Compliance: purge any legacy customer PII / notification tables
  for (const legacyTable of [
    'orders',
    'inquiries',
    'admin_notifications',
    'ai_logs',
    'push_subscriptions',
  ]) {
    try {
      await exec(`DROP TABLE IF EXISTS ${legacyTable}`);
    } catch {
      // ignore
    }
  }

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
    await exec('ALTER TABLE shop_settings ADD COLUMN brevo_api_key TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN email_alerts_enabled INTEGER NOT NULL DEFAULT 1');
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
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN external_order_url TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN logo_image TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN avatar_image TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN contact_note TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN hero_image TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  try {
    await exec('ALTER TABLE shop_settings ADD COLUMN hero_image_position TEXT');
  } catch {
    // Column already exists on fresh DB or previously migrated DB
  }
  for (const colSql of [
    'ALTER TABLE shop_settings ADD COLUMN krw_rate REAL',
    'ALTER TABLE shop_settings ADD COLUMN pick_fee_percent REAL',
    'ALTER TABLE shop_settings ADD COLUMN pick_fixed_fee INTEGER',
    'ALTER TABLE shop_settings ADD COLUMN promo_banner_enabled INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE shop_settings ADD COLUMN promo_banner_text TEXT',
    'ALTER TABLE shop_settings ADD COLUMN cutoff_enabled INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE shop_settings ADD COLUMN cutoff_weekday INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE shop_settings ADD COLUMN cutoff_hour INTEGER NOT NULL DEFAULT 21',
    'ALTER TABLE shop_settings ADD COLUMN cutoff_label TEXT',
    'ALTER TABLE shop_settings ADD COLUMN quick_replies_json TEXT',
    'ALTER TABLE shop_settings ADD COLUMN vacation_enabled INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE shop_settings ADD COLUMN vacation_message TEXT',
    'ALTER TABLE shop_settings ADD COLUMN krw_margin REAL',
    'ALTER TABLE shop_settings ADD COLUMN proof_gallery_json TEXT',
    "ALTER TABLE products ADD COLUMN stock_status TEXT NOT NULL DEFAULT 'pick'",
    'ALTER TABLE products ADD COLUMN is_real_photo INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE products ADD COLUMN variants_json TEXT',
    'ALTER TABLE products ADD COLUMN shelf_life TEXT',
    'ALTER TABLE products ADD COLUMN dimensions TEXT',
    'ALTER TABLE products ADD COLUMN stock_qty INTEGER',
    'ALTER TABLE products ADD COLUMN view_count INTEGER NOT NULL DEFAULT 0',
    'ALTER TABLE shop_settings ADD COLUMN perk_enabled INTEGER NOT NULL DEFAULT 1',
    'ALTER TABLE shop_settings ADD COLUMN perk_threshold INTEGER NOT NULL DEFAULT 500000',
    'ALTER TABLE shop_settings ADD COLUMN perk_label TEXT',
    "ALTER TABLE admin_users ADD COLUMN role TEXT NOT NULL DEFAULT 'owner'",
    'ALTER TABLE admin_users ADD COLUMN updated_at TEXT',
  ]) {
    try {
      await exec(colSql);
    } catch {
      // Column already exists on fresh DB or previously migrated DB
    }
  }

  const seed = readSeedJson();
  const now = new Date().toISOString();

  const existingShop = await queryOne(
    'SELECT id, instagram_handle, instagram_qr_image FROM shop_settings WHERE id = 1',
  );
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
        s.handle || '@ain2026_',
        s.instagramHandle || 'ain2026_',
        s.instagramUrl || 'https://www.instagram.com/ain2026_?avpt=MWVmbTF2bjAzdGV4eA%3D%3D',
        s.instagramQrImage || '/api/instagram-qr.svg',
        s.tagline || '',
        s.zaloPhone || '0900000000',
        s.zaloDisplay || '@ain2026_',
        s.hours || 'Ngày thường 9h–2h · Cuối tuần 9h–3h',
        s.hoursWeekday || '9h – 2h',
        s.hoursWeekend || '9h – 3h',
        s.location || '',
        s.greeting || '',
        now,
      ],
    );
  } else if (
    String(existingShop.instagram_handle || '') === 'rookie_club26' ||
    String(existingShop.instagram_qr_image || '') === '/images/ain-instagram-qr.jpg'
  ) {
    await exec(
      `UPDATE shop_settings
       SET handle = ?, instagram_handle = ?, instagram_url = ?, instagram_qr_image = ?,
           zalo_display = ?, greeting = ?, updated_at = ?
       WHERE id = 1`,
      [
        '@ain2026_',
        'ain2026_',
        'https://www.instagram.com/ain2026_?avpt=MWVmbTF2bjAzdGV4eA%3D%3D',
        '/api/instagram-qr.svg',
        '@ain2026_',
        'Chào AIN (@ain2026_), mình muốn hỏi mua / nhờ pick đồ Hàn qua Instagram nhé!',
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

  // Seed 2 curated default Gift Combos once when empty
  const comboCountRow = await queryOne('SELECT COUNT(*) AS cnt FROM gift_combos');
  if (Number(comboCountRow?.cnt || 0) === 0) {
    const prodList = await queryAll(
      'SELECT id, name, category, price, price_min, price_max, image FROM products WHERE is_active = 1 ORDER BY sort_order ASC',
    );
    if (prodList.length >= 2) {
      const snackItem = prodList.find((p) => p.category === 'snack') || prodList[0];
      const beautyItem = prodList.find((p) => p.category === 'cosmetic' && p.id !== snackItem.id) || prodList[1];
      const decorItem = prodList.find((p) => p.category === 'decor' && p.id !== snackItem.id && p.id !== beautyItem.id) || prodList[Math.min(2, prodList.length - 1)];
      const souvItem = prodList.find((p) => ['souvenir', 'fashion'].includes(String(p.category)) && p.id !== decorItem.id) || prodList[prodList.length - 1];

      const orig1 = Number(snackItem.price || 0) + Number(beautyItem.price || 0);
      const min1 = Math.max(50000, Math.round((orig1 * 0.88) / 5000) * 5000);
      const max1 = Math.max(min1, Math.round((orig1 * 0.96) / 5000) * 5000);

      const combosToSeed = [
        {
          id: 'combo-sweet-beauty-han',
          name: 'Set Ăn Vặt & Skincare Chuẩn Hàn',
          tagline: 'Vừa nhâm nhi đồ Hàn vừa dưỡng xinh nhẹ nhàng — hợp tặng bạn gái hoặc tự thưởng',
          description: `Gồm ${snackItem.name} kết hợp cùng ${beautyItem.name}, gói sẵn hộp nơ kèm thiệp viết tay nhà AIN.`,
          productIds: [snackItem.id, beautyItem.id],
          originalPrice: orig1,
          comboPriceMin: min1,
          comboPriceMax: max1,
          badge: 'Best Seller Combo',
          imageUrl: String(beautyItem.image || snackItem.image || '/images/prod-gift-box.jpg'),
          sortOrder: 0,
        },
      ];

      if (decorItem && souvItem && decorItem.id !== souvItem.id) {
        const orig2 = Number(decorItem.price || 0) + Number(souvItem.price || 0);
        const min2 = Math.max(50000, Math.round((orig2 * 0.88) / 5000) * 5000);
        const max2 = Math.max(min2, Math.round((orig2 * 0.96) / 5000) * 5000);
        combosToSeed.push({
          id: 'combo-desk-cozy-seoul',
          name: 'Combo Góc Bàn Học Xinh Xắn Seoul',
          tagline: 'Tông kem pastel ấm áp, tặng bạn thân hay decor góc học tập cực cưng',
          description: `Phối sẵn ${decorItem.name} cùng ${souvItem.name}, mua trực tiếp tại store Hàn kèm ảnh bill gốc.`,
          productIds: [decorItem.id, souvItem.id],
          originalPrice: orig2,
          comboPriceMin: min2,
          comboPriceMax: max2,
          badge: 'Tiết kiệm ~10%',
          imageUrl: String(decorItem.image || souvItem.image || '/images/prod-gift-box.jpg'),
          sortOrder: 1,
        });
      }

      await execBatch(
        combosToSeed.map((c) => ({
          sql: `INSERT OR IGNORE INTO gift_combos (
            id, name, tagline, description, product_ids_json,
            original_price, combo_price_min, combo_price_max,
            badge, image_url, is_active, sort_order, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`,
          args: [
            c.id,
            c.name,
            c.tagline,
            c.description,
            JSON.stringify(c.productIds),
            c.originalPrice,
            c.comboPriceMin,
            c.comboPriceMax,
            c.badge,
            c.imageUrl,
            c.sortOrder,
            now,
            now,
          ],
        })),
      );
    }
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

function verifyPasswordFlexible(rawPassword, storedHash) {
  const raw = String(rawPassword || '');
  if (!raw) return false;
  if (verifyPassword(raw, storedHash)) return true;
  const trimmed = raw.trim();
  if (trimmed && trimmed !== raw) {
    return verifyPassword(trimmed, storedHash);
  }
  return false;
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

const DEFAULT_QUICK_REPLIES = [
  'Còn nhận pick nha bạn ơi! Bạn nhắn sang IG @ain2026_ để shop gửi ảnh thật & chốt bill nhé.',
  'Hàng pick trực tiếp tại Hàn, đợt thứ 2 về sau 7–14 ngày ạ!',
  'Bạn thích mẫu nào hoặc ngân sách bao nhiêu để shop tư vấn thêm nha?',
];

function clampNum(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeQuickReplies(raw, fallback = DEFAULT_QUICK_REPLIES) {
  if (!Array.isArray(raw)) return fallback;
  const out = raw
    .map((x) => String(x || '').trim().slice(0, 180))
    .filter(Boolean)
    .slice(0, 10);
  return out.length > 0 ? out : fallback;
}

function sanitizeVariants(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let idx = 0; idx < raw.length && out.length < 12; idx += 1) {
    const item = raw[idx];
    if (!item || typeof item !== 'object') continue;
    const label = String(item.label || item.name || '').trim().slice(0, 60);
    if (!label) continue;
    const id = toSlug(item.id || label || `var-${idx + 1}`).slice(0, 40);
    const rawPrice = Number(item.price || 0);
    const size = String(item.size || '').trim().slice(0, 40);
    const entry = { id: id || `var-${idx + 1}`, label };
    if (size) entry.size = size;
    if (rawPrice > 0) entry.price = Math.round(rawPrice);
    if (!out.some((x) => x.label.toLowerCase() === label.toLowerCase())) {
      out.push(entry);
    }
  }
  return out;
}

function sanitizeStockStatus(val, fallback = 'pick') {
  const s = String(val || '').trim();
  return s === 'in_stock' || s === 'out_of_stock' || s === 'pick' ? s : fallback;
}

function sanitizeStockQty(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(99999, Math.round(n)));
}

function sanitizeIsRealPhoto(val, fallback = 0) {
  const n = Number(val);
  if (n === 1) return 1;
  if (n === -1) return -1;
  if (n === 0) return 0;
  return fallback;
}

function sanitizeProofGallery(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (let idx = 0; idx < raw.length && out.length < 16; idx += 1) {
    const item = raw[idx];
    if (!item || typeof item !== 'object') continue;
    const imageUrl = String(item.imageUrl || '').trim().slice(0, 500);
    if (!/^(\/images\/|\/api\/images\/|https:\/\/)/i.test(imageUrl)) continue;
    const id = String(item.id || `proof-${Date.now().toString(36)}-${idx}`).trim().slice(0, 60);
    out.push({
      id,
      imageUrl,
      caption: String(item.caption || '').trim().slice(0, 140),
      storeName: String(item.storeName || '').trim().slice(0, 40),
      dateLabel: String(item.dateLabel || '').trim().slice(0, 40),
    });
  }
  return out;
}

function rowToShop(row) {
  const envName = String(process.env.SHOP_NAME || '').trim();
  const envIg = String(process.env.SHOP_INSTAGRAM_HANDLE || '')
    .trim()
    .replace(/^@+/, '')
    .replace(/[^a-zA-Z0-9._]/g, '');

  const igHandle =
    String(row.instagram_handle || '').trim() ||
    (envIg.length >= 2 && envIg !== 'rookie_club26' ? envIg : 'ain2026_');

  const parsedReplies = sanitizeQuickReplies(
    typeof row.quick_replies_json === 'string'
      ? safeJsonParse(row.quick_replies_json, DEFAULT_QUICK_REPLIES)
      : row.quick_replies_json,
    DEFAULT_QUICK_REPLIES,
  );

  const shop = {
    name: String(row.name || '').trim() || envName || 'AIN',
    handle: String(row.handle || `@${igHandle}`),
    instagramHandle: igHandle,
    instagramUrl: String(
      row.instagram_url ||
        (igHandle === 'ain2026_'
          ? 'https://www.instagram.com/ain2026_?avpt=MWVmbTF2bjAzdGV4eA%3D%3D'
          : `https://www.instagram.com/${igHandle}/`),
    ),
    instagramQrImage: String(row.instagram_qr_image || '/api/instagram-qr.svg'),
    logoImage: String(row.logo_image || '').trim() || '/images/ain-logo.jpg?v=da4',
    avatarImage: String(row.avatar_image || '').trim() || '/images/ain-avatar.jpg',
    heroImage: String(row.hero_image || '').trim() || '/images/hero-boutique.jpg',
    heroImagePosition: sanitizeObjectPosition(row.hero_image_position, '50% 50%'),
    tagline: String(row.tagline || ''),
    zaloPhone: String(row.zalo_phone || '0900000000'),
    zaloDisplay: String(row.zalo_display || `@${igHandle}`),
    hours: String(row.hours || 'Ngày thường 9h–2h · Cuối tuần 9h–3h'),
    hoursWeekday: row.hours_weekday ? String(row.hours_weekday) : '9h – 2h',
    hoursWeekend: row.hours_weekend ? String(row.hours_weekend) : '9h – 3h',
    location: String(row.location || ''),
    contactNote: String(row.contact_note || '').trim(),
    greeting: String(row.greeting || ''),
    externalOrderUrl: String(row.external_order_url || '').trim(),
    krwRate: clampNum(row.krw_rate, 5, 100, 19.5),
    pickFeePercent: clampNum(row.pick_fee_percent, 0, 50, 10),
    pickFixedFee: Math.round(clampNum(row.pick_fixed_fee, 0, 500000, 25000)),
    promoBannerEnabled: Number(row.promo_banner_enabled || 0) === 1,
    promoBannerText:
      String(row.promo_banner_text || '').trim() ||
      'Olive Young & Daiso Korea đang nhiều mẫu xinh — chốt đơn pick Thứ 2 hàng tuần!',
    cutoffEnabled: row.cutoff_enabled == null ? true : Number(row.cutoff_enabled) === 1,
    cutoffWeekday: Math.round(clampNum(row.cutoff_weekday, 0, 6, 1)),
    cutoffHour: Math.round(clampNum(row.cutoff_hour, 0, 23, 21)),
    cutoffLabel: String(row.cutoff_label || '').trim() || 'Đợt pick Hàn kế tiếp',
    quickReplies: parsedReplies,
    vacationEnabled: Number(row.vacation_enabled || 0) === 1,
    vacationMessage:
      String(row.vacation_message || '').trim() ||
      'Shop tạm nghỉ nhận đợt vài ngày — khách vẫn xem mẫu & nhắn giữ đơn cho đợt sau nhé!',
    krwMargin: clampNum(row.krw_margin, 0, 5, 0.5),
    perkEnabled: row.perk_enabled == null ? true : Number(row.perk_enabled) === 1,
    perkThreshold: Math.round(clampNum(row.perk_threshold, 50000, 20000000, 500000)),
    perkLabel:
      String(row.perk_label || '').trim() || 'Miễn phí gói quà & viết thiệp tay chuẩn Hàn',
    proofGallery: sanitizeProofGallery(
      typeof row.proof_gallery_json === 'string'
        ? safeJsonParse(row.proof_gallery_json, [])
        : row.proof_gallery_json,
    ),
  };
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
    stockStatus: sanitizeStockStatus(row.stock_status, 'pick'),
    stockQty:
      row.stock_qty === null || row.stock_qty === undefined || row.stock_qty === ''
        ? null
        : Math.max(0, Math.round(Number(row.stock_qty))),
    isRealPhoto: sanitizeIsRealPhoto(row.is_real_photo, 0),
    variants: sanitizeVariants(safeJsonParse(row.variants_json, [])),
    shelfLife: row.shelf_life ? String(row.shelf_life).trim() : undefined,
    dimensions: row.dimensions ? String(row.dimensions).trim() : undefined,
    viewCount: Math.max(0, Number(row.view_count || 0)),
    isActive: Number(row.is_active ?? 1) === 1,
  };
}

function hydrateComboRow(row, productMap) {
  const productIds = safeJsonParse(row.product_ids_json, []);
  const cleanIds = Array.isArray(productIds) ? productIds.map((x) => String(x)) : [];
  const matchedProducts = cleanIds
    .map((pid) => productMap.get(pid))
    .filter(Boolean)
    .map((p) => ({
      id: p.id,
      name: p.name,
      category: p.category,
      price: p.price,
      priceMin: p.priceMin,
      priceMax: p.priceMax,
      image: p.image,
      unit: p.unit,
    }));

  const computedOrig = matchedProducts.reduce((s, p) => s + Number(p.price || 0), 0);
  const originalPrice = Number(row.original_price || 0) > 0 ? Number(row.original_price) : computedOrig;
  const minP = Number(row.combo_price_min || 0) > 0 ? Number(row.combo_price_min) : Math.max(0, Math.round(originalPrice * 0.9));
  const maxP = Number(row.combo_price_max || 0) >= minP ? Number(row.combo_price_max) : minP;
  const fallbackImg = matchedProducts[0]?.image || '/images/prod-gift-box.jpg';

  return {
    id: String(row.id),
    name: String(row.name),
    tagline: String(row.tagline || ''),
    description: String(row.description || ''),
    productIds: cleanIds,
    products: matchedProducts,
    originalPrice,
    comboPriceMin: minP,
    comboPriceMax: maxP,
    badge: String(row.badge || '').trim() || 'Set quà ưu đãi',
    imageUrl: String(row.image_url || '').trim() || fallbackImg,
    isActive: Number(row.is_active ?? 1) === 1,
    sortOrder: Number(row.sort_order || 0),
  };
}

export async function getShopBundle() {
  await initDb();
  const [shopRow, catRows, prodRows, comboRows] = await Promise.all([
    queryOne('SELECT * FROM shop_settings WHERE id = 1'),
    queryAll('SELECT id, label FROM categories ORDER BY sort_order ASC'),
    queryAll('SELECT * FROM products WHERE is_active = 1 ORDER BY sort_order ASC, created_at ASC'),
    queryAll('SELECT * FROM gift_combos WHERE is_active = 1 ORDER BY sort_order ASC, created_at DESC'),
  ]);

  const products = prodRows.map(rowToProduct);
  const prodMap = new Map(products.map((p) => [p.id, p]));
  const combos = comboRows.map((c) => hydrateComboRow(c, prodMap));

  return {
    shop: rowToShop(shopRow || {}),
    categories: catRows.map((c) => ({ id: String(c.id), label: String(c.label) })),
    products,
    combos,
  };
}

export async function listCombosAdmin() {
  await initDb();
  const [prodRows, comboRows] = await Promise.all([
    queryAll('SELECT * FROM products ORDER BY sort_order ASC'),
    queryAll('SELECT * FROM gift_combos ORDER BY is_active DESC, sort_order ASC, created_at DESC'),
  ]);
  const prodMap = new Map(prodRows.map(rowToProduct).map((p) => [p.id, p]));
  return comboRows.map((c) => hydrateComboRow(c, prodMap));
}

export async function createCombo(input) {
  await initDb();
  const name = String(input?.name || '').trim().slice(0, 90);
  if (!name) throw new Error('Vui lòng nhập tên Combo / Set quà.');

  const allProds = await listAllProductsAdmin();
  const prodMap = new Map(allProds.map((p) => [p.id, p]));
  const rawIds = Array.isArray(input?.productIds) ? input.productIds : [];
  const productIds = rawIds.map((x) => String(x || '').trim()).filter((id) => prodMap.has(id)).slice(0, 6);

  const computedOrig = productIds.reduce((s, id) => s + Number(prodMap.get(id)?.price || 0), 0);
  const originalPrice = Number(input?.originalPrice) > 0 ? Math.round(Number(input.originalPrice)) : computedOrig;

  let comboPriceMin = Math.round(Number(input?.comboPriceMin || 0));
  let comboPriceMax = Math.round(Number(input?.comboPriceMax || 0));
  if (comboPriceMin <= 0 && comboPriceMax > 0) comboPriceMin = comboPriceMax;
  if (comboPriceMax <= 0 && comboPriceMin > 0) comboPriceMax = comboPriceMin;
  if (comboPriceMin <= 0 && comboPriceMax <= 0) {
    throw new Error('Vui lòng nhập giá tham khảo cho Combo (> 0).');
  }
  if (comboPriceMin > comboPriceMax) [comboPriceMin, comboPriceMax] = [comboPriceMax, comboPriceMin];

  let id = toSlug(`combo-${name}`);
  const dup = await queryOne('SELECT id FROM gift_combos WHERE id = ?', [id]);
  if (dup) id = `${id}-${Date.now().toString().slice(-4)}`;

  const maxSortRow = await queryOne('SELECT COALESCE(MAX(sort_order), -1) AS m FROM gift_combos');
  const sortOrder = Number(maxSortRow?.m ?? -1) + 1;
  const now = new Date().toISOString();
  const tagline = String(input?.tagline || '').trim().slice(0, 160);
  const description = String(input?.description || '').trim().slice(0, 420);
  const badge = String(input?.badge || 'Set quà ưu đãi').trim().slice(0, 40) || 'Set quà ưu đãi';
  const fallbackImg = productIds.length > 0 ? prodMap.get(productIds[0])?.image : '/images/prod-gift-box.jpg';
  const imageUrl = String(input?.imageUrl || '').trim().slice(0, 500) || fallbackImg || '/images/prod-gift-box.jpg';
  const isActive = input?.isActive === false ? 0 : 1;

  await exec(
    `INSERT INTO gift_combos (
      id, name, tagline, description, product_ids_json,
      original_price, combo_price_min, combo_price_max,
      badge, image_url, is_active, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      id,
      name,
      tagline,
      description,
      JSON.stringify(productIds),
      originalPrice,
      comboPriceMin,
      comboPriceMax,
      badge,
      imageUrl,
      isActive,
      sortOrder,
      now,
      now,
    ],
  );

  const created = await queryOne('SELECT * FROM gift_combos WHERE id = ?', [id]);
  return hydrateComboRow(created, prodMap);
}

export async function updateCombo(id, input) {
  await initDb();
  const existingRow = await queryOne('SELECT * FROM gift_combos WHERE id = ?', [String(id || '')]);
  if (!existingRow) throw new Error('Không tìm thấy Combo để cập nhật.');

  const allProds = await listAllProductsAdmin();
  const prodMap = new Map(allProds.map((p) => [p.id, p]));
  const existing = hydrateComboRow(existingRow, prodMap);

  const name = typeof input?.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 90) : existing.name;
  const tagline = typeof input?.tagline === 'string' ? input.tagline.trim().slice(0, 160) : existing.tagline;
  const description = typeof input?.description === 'string' ? input.description.trim().slice(0, 420) : existing.description;
  const productIds = Array.isArray(input?.productIds)
    ? input.productIds.map((x) => String(x || '').trim()).filter((pid) => prodMap.has(pid)).slice(0, 6)
    : existing.productIds;
  const computedOrig = productIds.reduce((s, pid) => s + Number(prodMap.get(pid)?.price || 0), 0);
  const originalPrice = input?.originalPrice != null && Number(input.originalPrice) >= 0
    ? Math.round(Number(input.originalPrice))
    : computedOrig > 0
      ? computedOrig
      : existing.originalPrice;

  let comboPriceMin = input?.comboPriceMin != null && Number(input.comboPriceMin) > 0
    ? Math.round(Number(input.comboPriceMin))
    : existing.comboPriceMin;
  const hasExplicitMax = Object.prototype.hasOwnProperty.call(input || {}, 'comboPriceMax');
  let comboPriceMax = hasExplicitMax
    ? (input.comboPriceMax === '' || input.comboPriceMax === null || Number(input.comboPriceMax) <= 0
        ? comboPriceMin
        : Math.round(Number(input.comboPriceMax)))
    : existing.comboPriceMax;
  if (comboPriceMin > comboPriceMax) [comboPriceMin, comboPriceMax] = [comboPriceMax, comboPriceMin];

  const badge = typeof input?.badge === 'string' ? input.badge.trim().slice(0, 40) || 'Set quà ưu đãi' : existing.badge;
  const imageUrl = typeof input?.imageUrl === 'string' && input.imageUrl.trim()
    ? input.imageUrl.trim().slice(0, 500)
    : existing.imageUrl;
  const isActive = typeof input?.isActive === 'boolean' ? (input.isActive ? 1 : 0) : existing.isActive ? 1 : 0;

  await exec(
    `UPDATE gift_combos
     SET name = ?, tagline = ?, description = ?, product_ids_json = ?,
         original_price = ?, combo_price_min = ?, combo_price_max = ?,
         badge = ?, image_url = ?, is_active = ?, updated_at = ?
     WHERE id = ?`,
    [
      name,
      tagline,
      description,
      JSON.stringify(productIds),
      originalPrice,
      comboPriceMin,
      comboPriceMax,
      badge,
      imageUrl,
      isActive,
      new Date().toISOString(),
      existing.id,
    ],
  );

  const updated = await queryOne('SELECT * FROM gift_combos WHERE id = ?', [existing.id]);
  return hydrateComboRow(updated, prodMap);
}

export async function deleteCombo(id) {
  await initDb();
  const res = await exec('DELETE FROM gift_combos WHERE id = ?', [String(id || '')]);
  if (res.changes === 0) throw new Error('Không tìm thấy Combo để xoá.');
  return { deletedId: String(id || '') };
}

function sanitizeBrandImageUrl(val, fallback) {
  const trimmed = String(val || '').trim().slice(0, 500);
  if (!trimmed) return fallback;
  if (/^(\/images\/|\/api\/images\/|https:\/\/)/i.test(trimmed)) return trimmed;
  throw new Error('Link ảnh Logo / AVT / Hero phải bắt đầu bằng /images/, /api/images/ hoặc https://');
}

function sanitizeObjectPosition(val, fallback = '50% 50%') {
  const raw = String(val || '').trim();
  const m = raw.match(/^(\d{1,3})%\s+(\d{1,3})%$/);
  if (!m) return fallback;
  const x = Math.max(0, Math.min(100, Number(m[1])));
  const y = Math.max(0, Math.min(100, Number(m[2])));
  return `${x}% ${y}%`;
}

export async function updateShopSettings(payload) {
  await initDb();
  const currentRow = await queryOne('SELECT * FROM shop_settings WHERE id = 1');
  const next = rowToShop(currentRow || {});
  const prevHandle = next.instagramHandle;

  if (typeof payload.name === 'string' && payload.name.trim()) {
    next.name = payload.name.trim().slice(0, 60);
  }
  if (typeof payload.tagline === 'string' && payload.tagline.trim()) {
    next.tagline = payload.tagline.trim().slice(0, 220);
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
    next.instagramQrImage = '/api/instagram-qr.svg';
    next.zaloDisplay = `@${cleanIg}`;
    if (cleanIg !== prevHandle) {
      next.instagramUrl =
        cleanIg === 'ain2026_'
          ? 'https://www.instagram.com/ain2026_?avpt=MWVmbTF2bjAzdGV4eA%3D%3D'
          : `https://www.instagram.com/${cleanIg}/`;
    }
  }
  if (typeof payload.instagramUrl === 'string') {
    const trimmedUrl = payload.instagramUrl.trim().slice(0, 400);
    if (trimmedUrl) {
      if (!/^https:\/\//i.test(trimmedUrl)) {
        throw new Error('Đường dẫn trang cá nhân Instagram phải bắt đầu bằng https://');
      }
      next.instagramUrl = trimmedUrl;
    } else {
      next.instagramUrl =
        next.instagramHandle === 'ain2026_'
          ? 'https://www.instagram.com/ain2026_?avpt=MWVmbTF2bjAzdGV4eA%3D%3D'
          : `https://www.instagram.com/${next.instagramHandle}/`;
    }
  }
  if (typeof payload.logoImage === 'string') {
    next.logoImage = sanitizeBrandImageUrl(payload.logoImage, '/images/ain-logo.jpg?v=da4');
  }
  if (typeof payload.avatarImage === 'string') {
    next.avatarImage = sanitizeBrandImageUrl(payload.avatarImage, '/images/ain-avatar.jpg');
  }
  if (typeof payload.heroImage === 'string') {
    next.heroImage = sanitizeBrandImageUrl(payload.heroImage, '/images/hero-boutique.jpg');
  }
  if (typeof payload.heroImagePosition === 'string') {
    next.heroImagePosition = sanitizeObjectPosition(payload.heroImagePosition, '50% 50%');
  }
  if (typeof payload.hours === 'string' && payload.hours.trim()) {
    next.hours = payload.hours.trim().slice(0, 100);
  }
  if (typeof payload.location === 'string' && payload.location.trim()) {
    next.location = payload.location.trim().slice(0, 160);
  }
  if (typeof payload.contactNote === 'string') {
    next.contactNote = payload.contactNote.trim().slice(0, 220);
  }
  if (typeof payload.greeting === 'string' && payload.greeting.trim()) {
    next.greeting = payload.greeting.trim().slice(0, 260);
  }
  if (typeof payload.externalOrderUrl === 'string') {
    const trimmedExt = payload.externalOrderUrl.trim().slice(0, 400);
    if (trimmedExt && !/^https:\/\//i.test(trimmedExt)) {
      throw new Error('Link biểu mẫu đặt hàng ngoài phải bắt đầu bằng https://');
    }
    next.externalOrderUrl = trimmedExt;
  }
  if (payload.krwRate != null) {
    next.krwRate = Number(clampNum(payload.krwRate, 5, 100, next.krwRate).toFixed(2));
  }
  if (payload.pickFeePercent != null) {
    next.pickFeePercent = Number(clampNum(payload.pickFeePercent, 0, 50, next.pickFeePercent).toFixed(1));
  }
  if (payload.pickFixedFee != null) {
    next.pickFixedFee = Math.round(clampNum(payload.pickFixedFee, 0, 500000, next.pickFixedFee));
  }
  if (typeof payload.promoBannerEnabled === 'boolean') {
    next.promoBannerEnabled = payload.promoBannerEnabled;
  }
  if (typeof payload.promoBannerText === 'string') {
    const cleanBanner = payload.promoBannerText.trim().slice(0, 220);
    if (cleanBanner) next.promoBannerText = cleanBanner;
  }
  if (typeof payload.cutoffEnabled === 'boolean') {
    next.cutoffEnabled = payload.cutoffEnabled;
  }
  if (payload.cutoffWeekday != null) {
    next.cutoffWeekday = Math.round(clampNum(payload.cutoffWeekday, 0, 6, next.cutoffWeekday));
  }
  if (payload.cutoffHour != null) {
    next.cutoffHour = Math.round(clampNum(payload.cutoffHour, 0, 23, next.cutoffHour));
  }
  if (typeof payload.cutoffLabel === 'string' && payload.cutoffLabel.trim()) {
    next.cutoffLabel = payload.cutoffLabel.trim().slice(0, 80);
  }
  if (Array.isArray(payload.quickReplies)) {
    next.quickReplies = sanitizeQuickReplies(payload.quickReplies, next.quickReplies);
  }
  if (typeof payload.vacationEnabled === 'boolean') {
    next.vacationEnabled = payload.vacationEnabled;
  }
  if (typeof payload.vacationMessage === 'string' && payload.vacationMessage.trim()) {
    next.vacationMessage = payload.vacationMessage.trim().slice(0, 220);
  }
  if (payload.krwMargin != null) {
    next.krwMargin = Number(clampNum(payload.krwMargin, 0, 5, next.krwMargin).toFixed(2));
  }
  if (typeof payload.perkEnabled === 'boolean') {
    next.perkEnabled = payload.perkEnabled;
  }
  if (payload.perkThreshold != null) {
    next.perkThreshold = Math.round(
      clampNum(payload.perkThreshold, 50000, 20000000, next.perkThreshold),
    );
  }
  if (typeof payload.perkLabel === 'string') {
    const cleanPerkLabel = payload.perkLabel.trim().slice(0, 140);
    if (cleanPerkLabel) next.perkLabel = cleanPerkLabel;
  }
  if (Array.isArray(payload.proofGallery)) {
    next.proofGallery = sanitizeProofGallery(payload.proofGallery);
  }

  const emailRe = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  let nextEmailAlertsEnabled =
    currentRow?.email_alerts_enabled == null ? 1 : Number(currentRow.email_alerts_enabled) ? 1 : 0;
  if (typeof payload.emailAlertsEnabled === 'boolean') {
    nextEmailAlertsEnabled = payload.emailAlertsEnabled ? 1 : 0;
  }

  let nextNotifyEmail = String(currentRow?.notify_email || '').trim();
  if (typeof payload.notifyEmail === 'string') {
    const cleanNotify = payload.notifyEmail.trim().slice(0, 120);
    if (cleanNotify && !emailRe.test(cleanNotify)) {
      throw new Error('Email nhận thông báo chưa đúng định dạng.');
    }
    nextNotifyEmail = cleanNotify;
  }

  let nextSmtpUser = String(currentRow?.smtp_user || '').trim();
  if (typeof payload.smtpUser === 'string') {
    const cleanSmtpUser = payload.smtpUser.trim().slice(0, 120);
    if (cleanSmtpUser && !emailRe.test(cleanSmtpUser)) {
      throw new Error('Gmail gửi thông báo (SMTP User) chưa đúng định dạng.');
    }
    nextSmtpUser = cleanSmtpUser;
  }

  let nextSmtpPass = String(currentRow?.smtp_pass || '');
  if (payload.clearSmtpPass === true) {
    nextSmtpPass = '';
  } else if (typeof payload.smtpPass === 'string' && payload.smtpPass.trim()) {
    nextSmtpPass = payload.smtpPass.replace(/\s+/g, '').slice(0, 120);
  }

  let nextResendApiKey = String(currentRow?.resend_api_key || '');
  if (payload.clearResendApiKey === true) {
    nextResendApiKey = '';
  } else if (typeof payload.resendApiKey === 'string' && payload.resendApiKey.trim()) {
    nextResendApiKey = payload.resendApiKey.trim().slice(0, 200);
  }

  let nextBrevoApiKey = String(currentRow?.brevo_api_key || '');
  if (payload.clearBrevoApiKey === true) {
    nextBrevoApiKey = '';
  } else if (typeof payload.brevoApiKey === 'string' && payload.brevoApiKey.trim()) {
    nextBrevoApiKey = payload.brevoApiKey.trim().slice(0, 200);
  }

  await exec(
    `UPDATE shop_settings
     SET name = ?, handle = ?, instagram_handle = ?, instagram_url = ?, instagram_qr_image = ?,
         logo_image = ?, avatar_image = ?, hero_image = ?, hero_image_position = ?,
         tagline = ?, zalo_display = ?, hours = ?,
         location = ?, contact_note = ?, greeting = ?, external_order_url = ?,
         email_alerts_enabled = ?, notify_email = ?, smtp_user = ?, smtp_pass = ?,
         resend_api_key = ?, brevo_api_key = ?,
         krw_rate = ?, pick_fee_percent = ?, pick_fixed_fee = ?,
         promo_banner_enabled = ?, promo_banner_text = ?,
         cutoff_enabled = ?, cutoff_weekday = ?, cutoff_hour = ?, cutoff_label = ?,
         quick_replies_json = ?,
         vacation_enabled = ?, vacation_message = ?, krw_margin = ?,
         perk_enabled = ?, perk_threshold = ?, perk_label = ?, proof_gallery_json = ?,
         updated_at = ?
     WHERE id = 1`,
    [
      next.name,
      next.handle,
      next.instagramHandle,
      next.instagramUrl,
      next.instagramQrImage || '/api/instagram-qr.svg',
      next.logoImage || '/images/ain-logo.jpg?v=da4',
      next.avatarImage || '/images/ain-avatar.jpg',
      next.heroImage || '/images/hero-boutique.jpg',
      sanitizeObjectPosition(next.heroImagePosition, '50% 50%'),
      next.tagline,
      next.zaloDisplay,
      next.hours,
      next.location,
      next.contactNote || '',
      next.greeting || '',
      next.externalOrderUrl || '',
      nextEmailAlertsEnabled,
      nextNotifyEmail,
      nextSmtpUser,
      nextSmtpPass,
      nextResendApiKey,
      nextBrevoApiKey,
      next.krwRate,
      next.pickFeePercent,
      next.pickFixedFee,
      next.promoBannerEnabled ? 1 : 0,
      next.promoBannerText,
      next.cutoffEnabled ? 1 : 0,
      next.cutoffWeekday,
      next.cutoffHour,
      next.cutoffLabel,
      JSON.stringify(sanitizeQuickReplies(next.quickReplies, DEFAULT_QUICK_REPLIES)),
      next.vacationEnabled ? 1 : 0,
      next.vacationMessage,
      next.krwMargin,
      next.perkEnabled ? 1 : 0,
      next.perkThreshold,
      next.perkLabel,
      JSON.stringify(next.proofGallery || []),
      new Date().toISOString(),
    ],
  );

  return next;
}

function sanitizeStores(rawStores, fallback = []) {
  if (!Array.isArray(rawStores)) return fallback;
  const out = [];
  for (const s of rawStores) {
    const clean = String(s || '').trim().slice(0, 40);
    if (clean && !out.some((x) => x.toLowerCase() === clean.toLowerCase())) {
      out.push(clean);
      if (out.length >= 8) break;
    }
  }
  return out;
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
  const stores = sanitizeStores(input.stores, []);
  const details =
    Array.isArray(input.details) && input.details.length > 0
      ? input.details
      : [
          'Mua trực tiếp tại store Hàn Quốc, hỗ trợ gửi ảnh bill gốc',
          'Nhắn Instagram @ain2026_ để kiểm tra mẫu thực tế & báo phí ship',
        ];
  const tags =
    Array.isArray(input.tags) && input.tags.length > 0
      ? input.tags
      : [category, ...name.toLowerCase().split(/\s+/).filter((w) => w.length >= 2)];

  let stockStatus = sanitizeStockStatus(input.stockStatus, 'pick');
  let stockQty = sanitizeStockQty(input.stockQty);
  if (stockQty === 0) {
    stockStatus = 'out_of_stock';
  } else if (stockQty !== null && stockQty > 0 && stockStatus === 'out_of_stock') {
    stockStatus = 'in_stock';
  } else if (stockStatus === 'out_of_stock' && stockQty !== null && stockQty > 0) {
    stockQty = 0;
  }
  const isRealPhoto = sanitizeIsRealPhoto(input.isRealPhoto, 0);
  const variants = sanitizeVariants(input.variants);
  const shelfLife = String(input.shelfLife || '').trim().slice(0, 80);
  const dimensions = String(input.dimensions || '').trim().slice(0, 80);

  await exec(
    `INSERT INTO products (
      id, name, category, price, price_min, price_max, stores_json,
      unit, badge, short_desc, description, details_json, tags_json,
      image, images_json, stock_status, stock_qty, is_real_photo, variants_json,
      shelf_life, dimensions, sort_order, is_active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`,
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
      stockStatus,
      stockQty,
      isRealPhoto,
      JSON.stringify(variants),
      shelfLife,
      dimensions,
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

export async function getEmailAlertConfig() {
  await initDb();
  const row = await queryOne(
    `SELECT notify_email, smtp_user, smtp_pass, resend_api_key, brevo_api_key, email_alerts_enabled
     FROM shop_settings WHERE id = 1`,
  );
  const enabled =
    row?.email_alerts_enabled == null ? true : Boolean(Number(row.email_alerts_enabled));
  const notifyEmail = String(
    row?.notify_email || process.env.NOTIFY_EMAIL || 'mafarender@gmail.com',
  ).trim();
  const smtpUser = String(
    row?.smtp_user || process.env.SMTP_USER || notifyEmail || '',
  ).trim();
  const smtpPass = String(row?.smtp_pass || process.env.SMTP_PASS || '').replace(/\s+/g, '');
  const resendApiKey = String(row?.resend_api_key || process.env.RESEND_API_KEY || '').trim();
  const brevoApiKey = String(row?.brevo_api_key || process.env.BREVO_API_KEY || '').trim();

  let activeChannel = 'none';
  if (brevoApiKey) activeChannel = 'brevo';
  else if (resendApiKey) activeChannel = 'resend';
  else if (smtpUser && smtpPass) activeChannel = 'gmail_smtp';

  return {
    enabled,
    notifyEmail,
    smtpUser,
    smtpPass,
    resendApiKey,
    brevoApiKey,
    activeChannel,
  };
}

export async function getAdminShopSecrets() {
  await initDb();
  const [row, emailCfg] = await Promise.all([
    queryOne('SELECT external_order_url FROM shop_settings WHERE id = 1'),
    getEmailAlertConfig(),
  ]);
  return {
    externalOrderUrl: String(row?.external_order_url || '').trim(),
    emailAlertsEnabled: emailCfg.enabled,
    notifyEmail: emailCfg.notifyEmail,
    smtpUser: emailCfg.smtpUser,
    hasSmtpPass: Boolean(emailCfg.smtpPass),
    hasResendApiKey: Boolean(emailCfg.resendApiKey),
    hasBrevoApiKey: Boolean(emailCfg.brevoApiKey),
    activeEmailChannel: emailCfg.activeChannel,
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
  if (!user || !verifyPasswordFlexible(cleanPass, user.password_hash)) {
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
      role: String(user.role || 'owner'),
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
  const user = await queryOne('SELECT id, username, display_name, role FROM admin_users WHERE id = ?', [
    Number(row.user_id),
  ]);
  if (!user) return null;
  return {
    userId: Number(user.id),
    username: String(user.username),
    displayName: String(user.display_name || 'Chủ shop AIN'),
    role: String(user.role || 'owner'),
    expiresAt: String(row.expires_at),
  };
}

export async function revokeAdminSession(token) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) return;
  await initDb();
  await exec('DELETE FROM admin_sessions WHERE token = ?', [cleanToken]);
}

export async function changeAdminPassword(userId, currentPassword, newPassword, newUsername, currentToken = '') {
  await initDb();
  const user = await queryOne('SELECT * FROM admin_users WHERE id = ?', [Number(userId)]);
  if (!user || !verifyPasswordFlexible(currentPassword, user.password_hash)) {
    throw new Error('Mật khẩu hiện tại không đúng.');
  }

  const previousUsername = String(user.username);
  let nextUsername = previousUsername;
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
  const usernameChanged = nextUsername !== previousUsername;
  const passwordChanged = Boolean(cleanNewPass);
  if (!passwordChanged && !usernameChanged) {
    throw new Error('Vui lòng nhập Tên đăng nhập mới hoặc Mật khẩu mới.');
  }
  if (passwordChanged && cleanNewPass.length < 6) {
    throw new Error('Mật khẩu mới cần tối thiểu 6 ký tự.');
  }
  if (passwordChanged && verifyPasswordFlexible(cleanNewPass, user.password_hash)) {
    throw new Error('Mật khẩu mới không được trùng với mật khẩu cũ. Vui lòng chọn mật khẩu khác.');
  }

  const nextHash = passwordChanged ? hashPassword(cleanNewPass) : user.password_hash;
  const now = new Date().toISOString();
  await exec(
    'UPDATE admin_users SET username = ?, password_hash = ?, updated_at = ? WHERE id = ?',
    [nextUsername, nextHash, now, Number(userId)],
  );
  let rotatedToken = '';
  if (passwordChanged) {
    const persisted = await queryOne('SELECT password_hash FROM admin_users WHERE id = ?', [Number(userId)]);
    if (!persisted || !verifyPassword(cleanNewPass, persisted.password_hash)) {
      throw new Error('Chưa xác nhận được mật khẩu mới trong cơ sở dữ liệu. Vui lòng thử lại.');
    }
    await exec('DELETE FROM admin_sessions WHERE user_id = ?', [Number(userId)]);
    rotatedToken = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 14 * 86_400_000).toISOString();
    await exec(
      `INSERT INTO admin_sessions (token, user_id, username, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [rotatedToken, Number(userId), nextUsername, expiresAt, now],
    );
  } else {
    await exec('UPDATE admin_sessions SET username = ? WHERE user_id = ?', [
      nextUsername,
      Number(userId),
    ]);
  }
  return { ok: true, username: nextUsername, previousUsername, passwordChanged, usernameChanged, rotatedToken };
}

export async function findOwnerAccountForReset(username = '') {
  await initDb();
  const cleanUser = String(username || '').trim().toLowerCase();
  if (cleanUser) {
    const row = await queryOne(
      'SELECT id, username, display_name, role FROM admin_users WHERE LOWER(username) = ?',
      [cleanUser],
    );
    if (!row) {
      throw new Error(
        'Không tìm thấy tài khoản Chủ shop tương ứng. Hãy để trống ô tài khoản hoặc nhập đúng tên đăng nhập Admin.',
      );
    }
    if (String(row.role || 'owner') !== 'owner') {
      throw new Error(
        'Tài khoản nhân viên (CTV) không tự khôi phục qua Gmail. Vui lòng liên hệ Chủ shop để cấp lại mật khẩu.',
      );
    }
    return {
      id: Number(row.id),
      username: String(row.username),
      displayName: String(row.display_name || 'Chủ shop AIN'),
      role: 'owner',
    };
  }
  const owner = await queryOne(
    `SELECT id, username, display_name, role FROM admin_users
     WHERE COALESCE(role, 'owner') = 'owner'
     ORDER BY id ASC LIMIT 1`,
  );
  if (!owner) {
    throw new Error('Không tìm thấy tài khoản Chủ shop (Owner) trong cơ sở dữ liệu.');
  }
  return {
    id: Number(owner.id),
    username: String(owner.username),
    displayName: String(owner.display_name || 'Chủ shop AIN'),
    role: 'owner',
  };
}

export async function resetAdminPasswordByRecovery(userId, newPassword) {
  await initDb();
  const user = await queryOne('SELECT * FROM admin_users WHERE id = ?', [Number(userId)]);
  if (!user || String(user.role || 'owner') !== 'owner') {
    throw new Error('Không tìm thấy tài khoản Chủ shop hợp lệ.');
  }
  const cleanNewPass = String(newPassword || '').trim();
  if (cleanNewPass.length < 6) {
    throw new Error('Mật khẩu mới cần tối thiểu 6 ký tự.');
  }
  if (verifyPasswordFlexible(cleanNewPass, user.password_hash)) {
    throw new Error('Mật khẩu mới không được trùng với mật khẩu cũ. Vui lòng chọn mật khẩu khác.');
  }

  const nextHash = hashPassword(cleanNewPass);
  const now = new Date();
  const nowIso = now.toISOString();
  await exec('UPDATE admin_users SET password_hash = ?, updated_at = ? WHERE id = ?', [
    nextHash,
    nowIso,
    Number(user.id),
  ]);

  const persisted = await queryOne('SELECT password_hash FROM admin_users WHERE id = ?', [
    Number(user.id),
  ]);
  if (!persisted || !verifyPassword(cleanNewPass, persisted.password_hash)) {
    throw new Error('Chưa xác nhận được mật khẩu mới trong cơ sở dữ liệu. Vui lòng thử lại.');
  }

  await exec('DELETE FROM admin_sessions WHERE user_id = ?', [Number(user.id)]);
  const expiresAt = new Date(now.getTime() + 14 * 86_400_000).toISOString();
  const token = crypto.randomBytes(32).toString('hex');
  await exec(
    `INSERT INTO admin_sessions (token, user_id, username, expires_at, created_at)
     VALUES (?, ?, ?, ?, ?)`,
    [token, Number(user.id), String(user.username), expiresAt, nowIso],
  );

  return {
    token,
    expiresAt,
    user: {
      id: Number(user.id),
      username: String(user.username),
      displayName: String(user.display_name || 'Chủ shop AIN'),
      role: 'owner',
    },
  };
}

export async function createAdminSessionByUserId(userId) {
  await initDb();
  const user = await queryOne(
    'SELECT id, username, display_name, role FROM admin_users WHERE id = ?',
    [Number(userId)],
  );
  if (!user || String(user.role || 'owner') !== 'owner') {
    throw new Error('Không tìm thấy tài khoản Chủ shop hợp lệ.');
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
      role: 'owner',
    },
  };
}

export async function saveUploadedImage({ mimeType, dataBase64 }) {
  await initDb();
  const allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowed.includes(mimeType)) {
    throw new Error('Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.');
  }
  const buf = Buffer.from(String(dataBase64 || ''), 'base64');
  if (buf.length === 0 || buf.length > 2_500_000) {
    throw new Error('Ảnh tải lên phải nhỏ hơn 2.5 MB.');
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
  const hasExplicitPriceMax = Object.prototype.hasOwnProperty.call(input || {}, 'priceMax');
  let priceMax = hasExplicitPriceMax
    ? (input.priceMax === '' || input.priceMax === null || Number(input.priceMax) <= 0
        ? priceMin
        : Number(input.priceMax))
    : existing.priceMax;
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
  const stores = Array.isArray(input.stores) ? sanitizeStores(input.stores, existing.stores) : existing.stores;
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
  const hasExplicitStockQty = Object.prototype.hasOwnProperty.call(input || {}, 'stockQty');
  const hasExplicitStockStatus = Object.prototype.hasOwnProperty.call(input || {}, 'stockStatus');
  let stockStatus = sanitizeStockStatus(input.stockStatus, existing.stockStatus || 'pick');
  let stockQty = hasExplicitStockQty ? sanitizeStockQty(input.stockQty) : (existing.stockQty ?? null);

  if (stockQty === 0) {
    stockStatus = 'out_of_stock';
  } else if (hasExplicitStockQty && stockQty !== null && stockQty > 0 && stockStatus === 'out_of_stock') {
    stockStatus = 'in_stock';
  } else if (hasExplicitStockStatus && stockStatus === 'out_of_stock' && stockQty !== null && stockQty > 0) {
    stockQty = 0;
  } else if (stockQty !== null && stockQty > 0 && stockStatus === 'out_of_stock') {
    stockStatus = 'in_stock';
  }

  const isRealPhoto =
    input.isRealPhoto !== undefined
      ? sanitizeIsRealPhoto(input.isRealPhoto, existing.isRealPhoto ?? 0)
      : existing.isRealPhoto ?? 0;
  const variants = Array.isArray(input.variants) ? sanitizeVariants(input.variants) : existing.variants || [];
  const shelfLife = Object.prototype.hasOwnProperty.call(input || {}, 'shelfLife')
    ? String(input.shelfLife || '').trim().slice(0, 80)
    : existing.shelfLife || '';
  const dimensions = Object.prototype.hasOwnProperty.call(input || {}, 'dimensions')
    ? String(input.dimensions || '').trim().slice(0, 80)
    : existing.dimensions || '';

  await exec(
    `UPDATE products
     SET name = ?, category = ?, price = ?, price_min = ?, price_max = ?,
         stores_json = ?, unit = ?, badge = ?, short_desc = ?, description = ?,
         details_json = ?, tags_json = ?, image = ?, images_json = ?,
         stock_status = ?, stock_qty = ?, is_real_photo = ?, variants_json = ?,
         shelf_life = ?, dimensions = ?, is_active = ?, updated_at = ?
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
      stockStatus,
      stockQty,
      isRealPhoto,
      JSON.stringify(variants),
      shelfLife,
      dimensions,
      isActive,
      new Date().toISOString(),
      id,
    ],
  );

  const updated = await queryOne('SELECT * FROM products WHERE id = ?', [id]);
  return rowToProduct(updated);
}

export async function updateProductStock(id, input = {}) {
  await initDb();
  const existingRow = await queryOne('SELECT * FROM products WHERE id = ?', [id]);
  if (!existingRow) {
    throw new Error('Không tìm thấy sản phẩm để cập nhật kho.');
  }
  const existing = rowToProduct(existingRow);

  const hasExplicitStatus = Object.prototype.hasOwnProperty.call(input || {}, 'stockStatus');
  const hasExplicitQty = Object.prototype.hasOwnProperty.call(input || {}, 'stockQty');
  const hasDelta = input && input.delta !== undefined && input.delta !== null && Number.isFinite(Number(input.delta));

  let nextStatus = hasExplicitStatus
    ? sanitizeStockStatus(input.stockStatus, existing.stockStatus || 'pick')
    : existing.stockStatus || 'pick';
  let nextQty = existing.stockQty ?? null;

  if (hasDelta) {
    const delta = Math.round(Number(input.delta));
    const baseQty = nextQty === null ? 0 : nextQty;
    nextQty = Math.max(0, Math.min(99999, baseQty + delta));
  } else if (hasExplicitQty) {
    nextQty = sanitizeStockQty(input.stockQty);
  }

  if (nextQty === 0) {
    nextStatus = 'out_of_stock';
  } else if (hasDelta && nextQty !== null && nextQty > 0 && nextStatus === 'out_of_stock') {
    nextStatus = 'in_stock';
  } else if (hasExplicitQty && nextQty !== null && nextQty > 0 && nextStatus === 'out_of_stock') {
    nextStatus = 'in_stock';
  } else if (hasExplicitStatus && nextStatus === 'out_of_stock' && nextQty !== null && nextQty > 0 && !hasDelta && !hasExplicitQty) {
    nextQty = 0;
  } else if (hasExplicitStatus && nextStatus !== 'out_of_stock' && nextQty === 0 && !hasDelta && !hasExplicitQty) {
    nextQty = null;
  }

  await exec(
    `UPDATE products
     SET stock_status = ?, stock_qty = ?, updated_at = ?
     WHERE id = ?`,
    [nextStatus, nextQty, new Date().toISOString(), id],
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

function containsPersonalContact(text) {
  const s = String(text || '');
  if (/(?<!\d)(?:\+84|0)(?:[\s.-]?\d){8,9}(?!\d)/.test(s)) return true;
  if (/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/.test(s)) return true;
  return false;
}

export async function createConfirmedSale(input, adminUsername = 'admin') {
  await initDb();
  if (input?.confirmed !== true) {
    throw new Error('Vui lòng tick xác nhận khách đã mua hàng trước khi ghi sổ.');
  }

  const productSummary = String(input.productSummary || '').trim().slice(0, 320);
  if (!productSummary) {
    throw new Error('Vui lòng chọn hoặc nhập món khách đã mua.');
  }
  const province = String(input.province || '').trim().slice(0, 90);
  if (!province) {
    throw new Error('Vui lòng chọn Tỉnh / Thành phố giao hàng.');
  }

  const deliveryMethod = String(input.deliveryMethod || '').trim().slice(0, 80);
  const deliveryArea = String(input.deliveryArea || '').trim().slice(0, 120);
  const staffNote = String(input.staffNote || '').trim().slice(0, 200);

  if (
    containsPersonalContact(productSummary) ||
    containsPersonalContact(deliveryArea) ||
    containsPersonalContact(staffNote)
  ) {
    throw new Error(
      "Để đảm bảo 0% dữ liệu cá nhân trên Cloud, không nhập SĐT/email vào ô lưu Cloud — hãy ghi vào ô 'Chi tiết giao hàng (chỉ xuất Excel trên máy)'.",
    );
  }

  const totalQuantity = Math.max(1, Math.min(999, Math.round(Number(input.totalQuantity) || 1)));
  const totalAmount = Math.max(0, Math.min(500_000_000, Math.round(Number(input.totalAmount) || 0)));

  const d = new Date();
  const ymd = `${String(d.getFullYear()).slice(-2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = crypto.randomInt(1000, 9999);
  const saleCode = `AIN-SL-${ymd}-${rand}`;
  const confirmedAt = d.toISOString();
  const confirmedBy = String(adminUsername || 'admin').slice(0, 40);

  const res = await exec(
    `INSERT INTO confirmed_sales_stats (
      sale_code, product_summary, total_quantity, total_amount,
      province, delivery_method, delivery_area, staff_note, confirmed_by, confirmed_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      saleCode,
      productSummary,
      totalQuantity,
      totalAmount,
      province,
      deliveryMethod,
      deliveryArea,
      staffNote,
      confirmedBy,
      confirmedAt,
    ],
  );

  const inserted = await queryOne('SELECT * FROM confirmed_sales_stats WHERE id = ?', [
    Number(res.lastInsertRowid || 0),
  ]);
  const row = inserted || {
    id: Number(res.lastInsertRowid || 0),
    sale_code: saleCode,
    product_summary: productSummary,
    total_quantity: totalQuantity,
    total_amount: totalAmount,
    province,
    delivery_method: deliveryMethod,
    delivery_area: deliveryArea,
    staff_note: staffNote,
    confirmed_by: confirmedBy,
    confirmed_at: confirmedAt,
  };
  return {
    id: Number(row.id),
    saleCode: String(row.sale_code),
    productSummary: String(row.product_summary),
    totalQuantity: Number(row.total_quantity || 1),
    totalAmount: Number(row.total_amount || 0),
    province: String(row.province),
    deliveryMethod: String(row.delivery_method || ''),
    deliveryArea: String(row.delivery_area || ''),
    staffNote: String(row.staff_note || ''),
    confirmedBy: String(row.confirmed_by || 'admin'),
    confirmedAt: String(row.confirmed_at),
  };
}

export async function listConfirmedSales() {
  await initDb();
  const rows = await queryAll(
    'SELECT * FROM confirmed_sales_stats ORDER BY confirmed_at DESC, id DESC LIMIT 500',
  );
  const sales = rows.map((row) => ({
    id: Number(row.id),
    saleCode: String(row.sale_code),
    productSummary: String(row.product_summary),
    totalQuantity: Number(row.total_quantity || 1),
    totalAmount: Number(row.total_amount || 0),
    province: String(row.province),
    deliveryMethod: String(row.delivery_method || ''),
    deliveryArea: String(row.delivery_area || ''),
    staffNote: String(row.staff_note || ''),
    confirmedBy: String(row.confirmed_by || 'admin'),
    confirmedAt: String(row.confirmed_at),
  }));

  const byProvinceMap = new Map();
  let totalItems = 0;
  let totalRevenue = 0;
  for (const s of sales) {
    totalItems += s.totalQuantity;
    totalRevenue += s.totalAmount;
    const prev = byProvinceMap.get(s.province) || { province: s.province, count: 0, revenue: 0 };
    prev.count += 1;
    prev.revenue += s.totalAmount;
    byProvinceMap.set(s.province, prev);
  }
  const byProvince = Array.from(byProvinceMap.values()).sort(
    (a, b) => b.count - a.count || b.revenue - a.revenue,
  );

  return {
    sales,
    summary: {
      totalOrders: sales.length,
      totalItems,
      totalRevenue,
      byProvince,
    },
  };
}

export async function deleteConfirmedSale(id) {
  await initDb();
  const res = await exec('DELETE FROM confirmed_sales_stats WHERE id = ?', [Number(id)]);
  if (res.changes === 0) {
    throw new Error('Không tìm thấy bản ghi thống kê này.');
  }
  return { deletedId: Number(id) };
}

export async function getDataHealthSummary() {
  await initDb();
  const status = await getDbStatus();
  return {
    dbEngine: status.engine,
    engineLabel: status.engineLabel,
    connected: status.connected,
    zeroUserDataMode: true,
    customerDataStored: false,
    counts: status.counts,
  };
}

export async function getDbStatus() {
  await initDb();
  const [prodRow, catRow, salesRow] = await Promise.all([
    queryOne('SELECT COUNT(*) AS cnt FROM products WHERE is_active = 1'),
    queryOne('SELECT COUNT(*) AS cnt FROM categories'),
    queryOne('SELECT COUNT(*) AS cnt FROM confirmed_sales_stats'),
  ]);

  return {
    ok: true,
    connected: true,
    zeroUserDataMode: true,
    customerDataStored: false,
    engine: mode,
    engineLabel: mode === 'turso' ? 'Turso Cloud (LibSQL)' : 'SQLite Local (chưa gắn Turso env)',
    target: sanitizedTarget,
    counts: {
      products: Number(prodRow?.cnt || 0),
      categories: Number(catRow?.cnt || 0),
      confirmedSales: Number(salesRow?.cnt || 0),
    },
  };
}

export async function updateProofGallery(items) {
  await initDb();
  const clean = sanitizeProofGallery(items);
  await exec('UPDATE shop_settings SET proof_gallery_json = ?, updated_at = ? WHERE id = 1', [
    JSON.stringify(clean),
    new Date().toISOString(),
  ]);
  return clean;
}

export async function bulkUpdateProducts({ category = 'all', mode, value }) {
  await initDb();
  const all = await listAllProductsAdmin();
  const targetList = category && category !== 'all' ? all.filter((p) => p.category === category) : all;
  const now = new Date().toISOString();
  let updatedCount = 0;

  if (mode === 'stock_status') {
    const nextStatus = sanitizeStockStatus(value, 'pick');
    for (const p of targetList) {
      await exec('UPDATE products SET stock_status = ?, updated_at = ? WHERE id = ?', [
        nextStatus,
        now,
        p.id,
      ]);
      updatedCount += 1;
    }
    return { updatedCount, mode, value: nextStatus };
  }

  if (mode === 'percent') {
    const pct = clampNum(value, -50, 100, 0);
    if (pct === 0) return { updatedCount: 0, mode, value: 0 };
    const factor = 1 + pct / 100;
    for (const p of targetList) {
      const nextMin = Math.max(10000, Math.round(((p.priceMin || p.price) * factor) / 1000) * 1000);
      const nextMax = Math.max(nextMin, Math.round(((p.priceMax || p.price) * factor) / 1000) * 1000);
      const nextPrice = Math.round((nextMin + nextMax) / 2);
      await exec(
        'UPDATE products SET price = ?, price_min = ?, price_max = ?, updated_at = ? WHERE id = ?',
        [nextPrice, nextMin, nextMax, now, p.id],
      );
      updatedCount += 1;
    }
    return { updatedCount, mode, value: pct };
  }

  if (mode === 'fixed_delta') {
    const delta = Math.round(clampNum(value, -5_000_000, 5_000_000, 0));
    if (delta === 0) return { updatedCount: 0, mode, value: 0 };
    for (const p of targetList) {
      const nextMin = Math.max(10000, Math.round(((p.priceMin || p.price) + delta) / 1000) * 1000);
      const nextMax = Math.max(nextMin, Math.round(((p.priceMax || p.price) + delta) / 1000) * 1000);
      const nextPrice = Math.round((nextMin + nextMax) / 2);
      await exec(
        'UPDATE products SET price = ?, price_min = ?, price_max = ?, updated_at = ? WHERE id = ?',
        [nextPrice, nextMin, nextMax, now, p.id],
      );
      updatedCount += 1;
    }
    return { updatedCount, mode, value: delta };
  }

  throw new Error('Chế độ cập nhật hàng loạt không hợp lệ.');
}

export async function listAdminUsers() {
  await initDb();
  const rows = await queryAll(
    'SELECT id, username, display_name, role, created_at FROM admin_users ORDER BY id ASC',
  );
  return rows.map((r) => ({
    id: Number(r.id),
    username: String(r.username),
    displayName: String(r.display_name || ''),
    role: String(r.role || 'owner'),
    createdAt: String(r.created_at),
  }));
}

export async function createStaffUser({ username, password, displayName }) {
  await initDb();
  const cleanUser = String(username || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  if (cleanUser.length < 3 || cleanUser.length > 32) {
    throw new Error('Tên đăng nhập nhân viên cần 3–32 ký tự (a-z, 0-9, ., _, -).');
  }
  const cleanPass = String(password || '').trim();
  if (cleanPass.length < 6) {
    throw new Error('Mật khẩu nhân viên cần tối thiểu 6 ký tự.');
  }
  const exists = await queryOne('SELECT id FROM admin_users WHERE LOWER(username) = ?', [cleanUser]);
  if (exists) {
    throw new Error('Tên đăng nhập này đã tồn tại.');
  }
  const cleanName = String(displayName || '').trim().slice(0, 60) || `Nhân viên (${cleanUser})`;
  const now = new Date().toISOString();
  const res = await exec(
    `INSERT INTO admin_users (username, password_hash, display_name, role, created_at, updated_at)
     VALUES (?, ?, ?, 'staff', ?, ?)`,
    [cleanUser, hashPassword(cleanPass), cleanName, now, now],
  );
  return {
    id: Number(res.lastInsertRowid || 0),
    username: cleanUser,
    displayName: cleanName,
    role: 'staff',
    createdAt: now,
  };
}

export async function deleteStaffUser(id) {
  await initDb();
  const user = await queryOne('SELECT id, username, role FROM admin_users WHERE id = ?', [Number(id)]);
  if (!user) throw new Error('Không tìm thấy tài khoản này.');
  if (String(user.role || 'owner') === 'owner') {
    throw new Error('Không thể xoá tài khoản Chủ shop (Owner).');
  }
  await exec('DELETE FROM admin_sessions WHERE user_id = ?', [Number(id)]);
  await exec('DELETE FROM admin_users WHERE id = ?', [Number(id)]);
  return { deletedId: Number(id), username: String(user.username) };
}

export async function recordAdminAudit({ actor = 'admin', role = 'owner', action, target = '', detail = '' }) {
  try {
    await initDb();
    await exec(
      `INSERT INTO admin_audit_logs (actor, role, action, target, detail, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        String(actor || 'admin').slice(0, 40),
        String(role || 'owner').slice(0, 20),
        String(action || 'UPDATE').slice(0, 60),
        String(target || '').slice(0, 120),
        String(detail || '').slice(0, 220),
        new Date().toISOString(),
      ],
    );
    await exec(
      `DELETE FROM admin_audit_logs
       WHERE id NOT IN (SELECT id FROM admin_audit_logs ORDER BY id DESC LIMIT 200)`,
    );
  } catch {
    // Audit logging is non-blocking
  }
}

export async function listAdminAuditLogs(limit = 60) {
  await initDb();
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 60));
  const rows = await queryAll(
    `SELECT id, actor, role, action, target, detail, created_at
     FROM admin_audit_logs ORDER BY id DESC LIMIT ?`,
    [safeLimit],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    actor: String(r.actor),
    role: String(r.role || 'owner'),
    action: String(r.action),
    target: String(r.target || ''),
    detail: String(r.detail || ''),
    createdAt: String(r.created_at),
  }));
}

export async function restoreBackupSnapshot(backup, mode = 'merge') {
  await initDb();
  if (!backup || typeof backup !== 'object') {
    throw new Error('Dữ liệu file sao lưu JSON không hợp lệ.');
  }
  const overwrite = mode === 'overwrite';
  let restoredProducts = 0;
  let restoredCombos = 0;
  let restoredSettings = false;

  if (backup.shop && typeof backup.shop === 'object' && overwrite) {
    const safeShop = { ...backup.shop };
    for (const secretKey of ['smtpPass', 'resendApiKey', 'brevoApiKey', 'smtpUser', 'notifyEmail']) {
      delete safeShop[secretKey];
    }
    await updateShopSettings(safeShop);
    restoredSettings = true;
  }

  if (Array.isArray(backup.products)) {
    const existingAll = await listAllProductsAdmin();
    const existingMap = new Map(existingAll.map((p) => [p.id, p]));
    for (const item of backup.products.slice(0, 300)) {
      if (!item || typeof item !== 'object' || !item.name) continue;
      const itemId = String(item.id || '').trim();
      if (itemId && existingMap.has(itemId)) {
        if (overwrite) {
          await updateProduct(itemId, item);
          restoredProducts += 1;
        }
      } else {
        await createProduct(item);
        restoredProducts += 1;
      }
    }
  }

  if (Array.isArray(backup.combos)) {
    const existingCombos = await listCombosAdmin();
    const comboMap = new Map(existingCombos.map((c) => [c.id, c]));
    for (const c of backup.combos.slice(0, 100)) {
      if (!c || typeof c !== 'object' || !c.name) continue;
      const cid = String(c.id || '').trim();
      if (cid && comboMap.has(cid)) {
        if (overwrite) {
          await updateCombo(cid, c);
          restoredCombos += 1;
        }
      } else {
        await createCombo(c);
        restoredCombos += 1;
      }
    }
  }

  return { restoredProducts, restoredCombos, restoredSettings, mode: overwrite ? 'overwrite' : 'merge' };
}

export async function incrementProductView(id) {
  const cleanId = String(id || '').trim();
  if (!cleanId) return null;
  const res = await exec(
    'UPDATE products SET view_count = COALESCE(view_count, 0) + 1 WHERE id = ? AND is_active = 1',
    [cleanId],
  );
  if (!res.changes) return null;
  const row = await queryOne(
    'SELECT COALESCE(view_count, 0) AS view_count FROM products WHERE id = ? AND is_active = 1',
    [cleanId],
  );
  if (!row) return null;
  return { ok: true, viewCount: Math.max(0, Number(row.view_count || 0)) };
}

export async function getTopViewedProducts(limit = 10) {
  const safeLimit = Math.min(50, Math.max(1, Number(limit) || 10));
  const [sumRow, rows] = await Promise.all([
    queryOne('SELECT COALESCE(SUM(COALESCE(view_count, 0)), 0) AS total_views FROM products'),
    queryAll(
      'SELECT id, name, category, image, price, COALESCE(view_count, 0) AS view_count FROM products ORDER BY COALESCE(view_count, 0) DESC, sort_order ASC LIMIT ?',
      [safeLimit],
    ),
  ]);
  return {
    totalViews: Math.max(0, Number(sumRow?.total_views || 0)),
    items: (rows || []).map((r) => ({
      id: String(r.id),
      name: String(r.name),
      category: String(r.category),
      image: String(r.image || ''),
      price: Number(r.price || 0),
      viewCount: Math.max(0, Number(r.view_count || 0)),
    })),
  };
}

export async function resetProductViewCounts() {
  await exec('UPDATE products SET view_count = 0');
  return { ok: true };
}
