import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { posts } from '../src/data/posts.js';
import { products } from '../src/data/products.js';
import { homeData, siteConfig } from '../src/data/site.js';
import { DEFAULT_TABLES, getDefaultPrice } from '../src/utils/pos.js';

const { Pool } = pg;
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

// Load .env if present (zero extra dependency)
const envPath = path.join(ROOT_DIR, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
    if (!(key in process.env)) process.env[key] = val;
  }
}

const DATABASE_URL =
  process.env.DATABASE_URL || 'postgres://cwcoffee:cwcoffee_dev_pass@127.0.0.1:5432/cwcoffee_pos';

const isLocalDb = /@(localhost|127\.0\.0\.1|postgres)(:|\/|$)/i.test(DATABASE_URL);
const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

export const pool = new Pool({
  connectionString: DATABASE_URL,
  ssl: isLocalDb ? false : { rejectUnauthorized: false },
  max: isServerless ? 3 : 10,
  idleTimeoutMillis: isServerless ? 15000 : 30000,
  connectionTimeoutMillis: 10000,
});

export function hashPin(pin) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(pin), salt, 32).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPin(pin, storedHash) {
  const parts = String(storedHash || '').split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  const derived = crypto.scryptSync(String(pin), salt, 32);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function getDefaultHpp(product) {
  if (Number.isFinite(Number(product?.hpp)) && Number(product.hpp) > 0) {
    return Math.round(Number(product.hpp));
  }
  const price = getDefaultPrice(product);
  const name = (product?.name || '').toLowerCase();
  if (name.includes('1 liter')) return 32000;
  if (name.includes('matcha') || name.includes('paket')) {
    return Math.round((price * 0.44) / 500) * 500;
  }
  if (name.includes('americano') || name.includes('v60') || name.includes('tea')) {
    return Math.round((price * 0.32) / 500) * 500;
  }
  return Math.round((price * 0.4) / 500) * 500;
}

export function getDefaultPortionStock(product) {
  const name = (product?.name || '').toLowerCase();
  // Ready-baked pastries & bundling sets track daily portion stock; made-to-order drinks default to NULL (unlimited unless toggled)
  if (
    name.includes('banana cake') ||
    name.includes('donat') ||
    name.includes('paket') ||
    name.includes('terjangkau 1') ||
    name.includes('terjangkau 2')
  ) {
    return 24;
  }
  return null;
}

/**
 * Standard raw-material recipe consumption per 1 cup/portion sold.
 */
export function getRecipeDeductions(productName, categorySlug, qty) {
  const n = (productName || '').toLowerCase();
  const isHot = n.includes('hot') || n.includes('tubruk');
  const isPastryOnly = (n.includes('banana cake') || n.includes('donat')) && !n.includes('terjangkau') && !n.includes('mampire');
  const items = [];

  if (!isPastryOnly) {
    items.push({ sku: 'ING-CUP', amount: 1 * qty });
    if (!isHot) items.push({ sku: 'ING-ICE', amount: 150 * qty });
  }

  if (
    categorySlug === 'coffee' ||
    n.includes('coffee') ||
    n.includes('kopi') ||
    n.includes('latte') ||
    n.includes('cappuccino') ||
    n.includes('americano') ||
    n.includes('mont blanc') ||
    n.includes('mocha') ||
    n.includes('v60') ||
    n.includes('terjangkau') ||
    n.includes('mampire')
  ) {
    items.push({ sku: 'ING-ARABICA', amount: (n.includes('mampire') ? 54 : 18) * qty });
  }

  if (
    n.includes('latte') ||
    n.includes('milk') ||
    n.includes('cappuccino') ||
    n.includes('susu') ||
    n.includes('mont blanc') ||
    n.includes('mocha') ||
    n.includes('matcha') ||
    n.includes('chocolate') ||
    n.includes('terjangkau') ||
    n.includes('mampire')
  ) {
    items.push({ sku: 'ING-MILK', amount: (n.includes('mampire') ? 450 : 150) * qty });
  }

  if (n.includes('terjangkau') || n.includes('kopi susu') || n.includes('mampire')) {
    items.push({ sku: 'ING-AREN', amount: 25 * qty });
  }
  if (n.includes('matcha')) {
    items.push({ sku: 'ING-MATCHA', amount: 12 * qty });
  }
  if (n.includes('choco') || n.includes('mocha') || n.includes('cocoa')) {
    items.push({ sku: 'ING-CHOCO', amount: 20 * qty });
  }
  if (n.includes('butterscotch') || n.includes('mont blanc') || n.includes('refreshment') || n.includes('butterfly')) {
    items.push({ sku: 'ING-SYRUP', amount: 20 * qty });
  }
  if (n.includes('terjangkau 1') || n.includes('terjangkau 2') || n.includes('mampire')) {
    items.push({ sku: 'ING-TOPPING', amount: 15 * qty });
  }

  return items;
}

const DEFAULT_INGREDIENTS = [
  { sku: 'ING-ARABICA', name: 'Biji Kopi Arabica', category: 'Kopi', unit: 'gram', stock_qty: 3000, min_stock: 600, unit_cost: 280 },
  { sku: 'ING-ROBUSTA', name: 'Biji Kopi Robusta', category: 'Kopi', unit: 'gram', stock_qty: 2500, min_stock: 500, unit_cost: 160 },
  { sku: 'ING-MILK', name: 'Susu UHT Full Cream', category: 'Dairy', unit: 'ml', stock_qty: 12000, min_stock: 3000, unit_cost: 22 },
  { sku: 'ING-AREN', name: 'Gula Aren Cair', category: 'Pemanis', unit: 'ml', stock_qty: 4000, min_stock: 800, unit_cost: 45 },
  { sku: 'ING-MATCHA', name: 'Bubuk Matcha Premium', category: 'Powder', unit: 'gram', stock_qty: 800, min_stock: 200, unit_cost: 420 },
  { sku: 'ING-CHOCO', name: 'Powder Cokelat & Velvet', category: 'Powder', unit: 'gram', stock_qty: 1500, min_stock: 300, unit_cost: 210 },
  { sku: 'ING-SYRUP', name: 'Sirup Flavor Assorted', category: 'Sirup', unit: 'ml', stock_qty: 5000, min_stock: 1000, unit_cost: 65 },
  { sku: 'ING-TOPPING', name: 'Sago, Jelly Pearl & Oreo', category: 'Topping', unit: 'gram', stock_qty: 2000, min_stock: 400, unit_cost: 110 },
  { sku: 'ING-CUP', name: 'Cup 16oz + Tutup + Sedotan', category: 'Kemasan', unit: 'pcs', stock_qty: 300, min_stock: 60, unit_cost: 950 },
  { sku: 'ING-ICE', name: 'Es Batu Kristal', category: 'Bahan Baku', unit: 'gram', stock_qty: 15000, min_stock: 3000, unit_cost: 6 },
];

export function getDefaultCmsSettings() {
  return {
    landing: {
      hero: {
        eyebrow: homeData.hero.eyebrow,
        title: homeData.hero.title,
        subtitle: homeData.hero.subtitle,
        image: homeData.hero.image,
        imageAlt: homeData.hero.imageAlt,
        primaryCtaLabel: homeData.hero.primaryCta.label,
        secondaryCtaLabel: homeData.hero.secondaryCta.label,
        stats: homeData.hero.stats,
      },
      tickerItems: [
        'SEMAMPIRE.',
        'BLOK M COFFEE TRAILER',
        'WISMA SUBUD CILANDAK',
        'KOPI SUSU TERJANGKAU',
        'MONT BLANC',
        'MATCHA CEREMONIAL KYOTO',
        'BANANA CAKE & DONAT',
        'JAKARTA SELATAN',
      ],
      experience: {
        eyebrow: 'Semampire Experience · Jakarta Selatan',
        title: 'Ngopi Santai di Jalanan, atau Hadirkan Semampire ke Acaramu',
        desc: 'Baik mampir sore di Coffee Trailer Blok M, kerja santai di halaman rindang Wisma Subud, maupun menghadirkan coffee bar Semampire untuk pop-up dan gathering — setiap gelas selalu diracik segar dengan rasa yang jujur.',
        ctaLabel: 'Booking Event & Pop-Up',
        highlights: homeData.brandHighlights,
      },
    },
    outlets: siteConfig.outlets,
    journal: posts
      .filter((p) => p.categories.includes('article'))
      .map((p) => ({
        id: p.id,
        slug: p.slug,
        title: p.title,
        date: p.date,
        dateFormatted: p.dateFormatted,
        excerpt: p.excerpt,
        featuredImage: p.featuredImage,
        paragraphs: p.blocks
          .filter((b) => b.type === 'p')
          .map((b) => b.runs.map((r) => r.text).join('')),
      })),
    features: {
      loyaltyPointsEnabled: true,
      pointsPerAmount: 10000,
      qrisStaticBlokM: '',
      qrisStaticSubud: '',
    },
  };
}

let schemaReadyPromise = null;

/**
 * Fast serverless-friendly schema check: returns in 1 tiny query (~15ms)
 * when Neon / PostgreSQL is already migrated & seeded; runs full DDL + seed
 * automatically on a brand-new database.
 */
export function ensureSchemaReady() {
  if (!schemaReadyPromise) {
    schemaReadyPromise = (async () => {
      try {
        const { rows } = await pool.query(`
          SELECT
            to_regclass('public.uploaded_assets') IS NOT NULL AS has_assets,
            to_regclass('public.customers') IS NOT NULL AS has_customers,
            to_regclass('public.product_recipes') IS NOT NULL AS has_recipes,
            to_regclass('public.qris_payments') IS NOT NULL AS has_qris_payments,
            to_regclass('public.approval_requests') IS NOT NULL AS has_approvals,
            EXISTS (
              SELECT 1 FROM pg_constraint
              WHERE conname = 'orders_payment_method_check'
                AND pg_get_constraintdef(oid) LIKE '%staff_tab%'
            ) AS has_staff_tab,
            EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'orders' AND column_name = 'idempotency_key'
            ) AS has_idem,
            EXISTS (
              SELECT 1 FROM information_schema.columns
              WHERE table_schema = 'public' AND table_name = 'product_catalog' AND column_name = 'hpp_mode'
            ) AS has_hpp_mode
        `);
        const r = rows[0];
        if (r?.has_assets && r?.has_customers && r?.has_recipes && r?.has_qris_payments && r?.has_approvals && r?.has_staff_tab && r?.has_idem && r?.has_hpp_mode) {
          const { rows: counts } = await pool.query(
            'SELECT (SELECT COUNT(*)::int FROM users) AS u, (SELECT COUNT(*)::int FROM product_catalog) AS p'
          );
          if (counts[0]?.u > 0 && counts[0]?.p > 0) {
            await pool.query(
              "UPDATE orders SET status = 'preparing', updated_at = NOW() WHERE source = 'table' AND payment_paid = TRUE AND status = 'new'"
            );
            return true;
          }
        }
        await ensureSchemaAndSeed();
        return true;
      } catch (err) {
        schemaReadyPromise = null;
        throw err;
      }
    })();
  }
  return schemaReadyPromise;
}

export async function ensureSchemaAndSeed() {
  const initSql = fs.readFileSync(path.join(ROOT_DIR, 'db/init.sql'), 'utf8');
  await pool.query(initSql);

  // Non-destructive column & constraint upgrades for existing Docker/Neon DBs
  await pool.query("ALTER TABLE product_catalog ADD COLUMN IF NOT EXISTS slug TEXT NOT NULL DEFAULT ''");
  await pool.query("ALTER TABLE product_catalog ADD COLUMN IF NOT EXISTS description TEXT NOT NULL DEFAULT ''");
  await pool.query("ALTER TABLE product_catalog ADD COLUMN IF NOT EXISTS image_url TEXT NOT NULL DEFAULT ''");
  await pool.query("ALTER TABLE product_catalog ADD COLUMN IF NOT EXISTS hpp_mode TEXT NOT NULL DEFAULT 'manual'");
  await pool.query('ALTER TABLE product_catalog DROP CONSTRAINT IF EXISTS product_catalog_hpp_mode_check');
  await pool.query(
    "ALTER TABLE product_catalog ADD CONSTRAINT product_catalog_hpp_mode_check CHECK (hpp_mode IN ('manual', 'recipe'))"
  );

  await pool.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS outlet_slug TEXT NOT NULL DEFAULT 'blok-m'");
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS shift_id INTEGER REFERENCES shifts(id) ON DELETE SET NULL');
  await pool.query("ALTER TABLE orders ADD COLUMN IF NOT EXISTS void_reason TEXT NOT NULL DEFAULT ''");
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS voided_by INTEGER REFERENCES users(id) ON DELETE SET NULL');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS voided_at TIMESTAMPTZ');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL');
  await pool.query('ALTER TABLE orders ADD COLUMN IF NOT EXISTS idempotency_key TEXT');
  await pool.query('CREATE INDEX IF NOT EXISTS idx_orders_customer ON orders(customer_id, created_at DESC)');
  await pool.query(
    'CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_idempotency ON orders(idempotency_key) WHERE idempotency_key IS NOT NULL'
  );
  await pool.query("ALTER TABLE order_items ADD COLUMN IF NOT EXISTS modifiers JSONB NOT NULL DEFAULT '[]'::jsonb");
  await pool.query("ALTER TABLE expenses ADD COLUMN IF NOT EXISTS outlet_slug TEXT NOT NULL DEFAULT 'blok-m'");
  await pool.query('CREATE INDEX IF NOT EXISTS idx_orders_outlet ON orders(outlet_slug, created_at DESC)');

  // Upgrade orders CHECK constraints safely to allow open_bill, voided, refunded, and split payments
  await pool.query('ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_status_check');
  await pool.query(
    "ALTER TABLE orders ADD CONSTRAINT orders_status_check CHECK (status IN ('open_bill', 'new', 'preparing', 'ready', 'completed', 'voided', 'refunded'))"
  );
  await pool.query('ALTER TABLE orders DROP CONSTRAINT IF EXISTS orders_payment_method_check');
  await pool.query(
    "ALTER TABLE orders ADD CONSTRAINT orders_payment_method_check CHECK (payment_method IN ('qris', 'edc_bca', 'cash', 'split', 'staff_tab'))"
  );
  // Promote any existing paid table/pickup orders from 'new' straight into 'preparing' (Sedang Diracik)
  await pool.query(
    "UPDATE orders SET status = 'preparing', updated_at = NOW() WHERE source = 'table' AND payment_paid = TRUE AND status = 'new'"
  );

  // Upgrade users table with branch assignment (outlet_slug)
  await pool.query("ALTER TABLE users ADD COLUMN IF NOT EXISTS outlet_slug TEXT NOT NULL DEFAULT 'all'");
  await pool.query('ALTER TABLE users DROP CONSTRAINT IF EXISTS users_outlet_slug_check');
  await pool.query(
    "ALTER TABLE users ADD CONSTRAINT users_outlet_slug_check CHECK (outlet_slug IN ('all', 'blok-m', 'subud'))"
  );

  // 1. Seed default branch-separated cashier accounts + manager + owner
  const { rows: userCountRows } = await pool.query('SELECT COUNT(*)::int AS cnt FROM users');
  if (userCountRows[0].cnt === 0) {
    const defaults = [
      { username: 'kasir_blokm', displayName: 'Kasir Blok M', role: 'kasir', outletSlug: 'blok-m', pin: '111111' },
      { username: 'kasir_subud', displayName: 'Kasir Wisma Subud', role: 'kasir', outletSlug: 'subud', pin: '112233' },
      { username: 'kepala', displayName: 'Kepala Cafe (PIC)', role: 'manager', outletSlug: 'all', pin: '222222' },
      { username: 'owner', displayName: 'Owner Semampire', role: 'owner', outletSlug: 'all', pin: '123456' },
    ];
    for (const u of defaults) {
      await pool.query(
        'INSERT INTO users (username, display_name, role, outlet_slug, pin_hash) VALUES ($1, $2, $3, $4, $5) ON CONFLICT (username) DO NOTHING',
        [u.username, u.displayName, u.role, u.outletSlug, hashPin(u.pin)]
      );
    }
  } else {
    await pool.query(
      "UPDATE users SET display_name = 'Owner Semampire' WHERE username = 'owner' AND display_name = 'Owner CW Coffee'"
    );
    // Migrate legacy single 'kasir' account into branch-specific 'kasir_blokm' + ensure 'kasir_subud' exists
    const { rows: legacyKasir } = await pool.query(
      "SELECT id FROM users WHERE username = 'kasir' AND role = 'kasir'"
    );
    const { rows: blokmExists } = await pool.query(
      "SELECT id FROM users WHERE username = 'kasir_blokm'"
    );
    if (legacyKasir[0] && !blokmExists[0]) {
      await pool.query(
        "UPDATE users SET username = 'kasir_blokm', display_name = 'Kasir Blok M', outlet_slug = 'blok-m' WHERE id = $1",
        [legacyKasir[0].id]
      );
    } else if (!blokmExists[0]) {
      await pool.query(
        "INSERT INTO users (username, display_name, role, outlet_slug, pin_hash) VALUES ('kasir_blokm', 'Kasir Blok M', 'kasir', 'blok-m', $1) ON CONFLICT (username) DO NOTHING",
        [hashPin('111111')]
      );
    }
    await pool.query(
      "INSERT INTO users (username, display_name, role, outlet_slug, pin_hash) VALUES ('kasir_subud', 'Kasir Wisma Subud', 'kasir', 'subud', $1) ON CONFLICT (username) DO NOTHING",
      [hashPin('112233')]
    );
    // Ensure any cashier account is locked to a specific branch (default blok-m if previously 'all')
    await pool.query("UPDATE users SET outlet_slug = 'blok-m' WHERE role = 'kasir' AND outlet_slug = 'all'");
  }

  // 2. Sync Semampire menu catalog (preserve custom admin-added items >= 1021, remove legacy CW IDs >= 5000)
  await pool.query('DELETE FROM product_catalog WHERE product_id >= 5000');
  const { rows: currentProdRows } = await pool.query(
    'SELECT product_id, slug, description, image_url FROM product_catalog'
  );
  const existingMap = new Map(currentProdRows.map((r) => [r.product_id, r]));

  for (const p of products) {
    const catSlug = p.categories?.[0]?.slug || 'coffee';
    const existing = existingMap.get(p.id);
    if (!existing) {
      await pool.query(
        `INSERT INTO product_catalog (product_id, slug, name, category_slug, price, hpp, description, image_url, stock_qty, is_available)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, TRUE)
         ON CONFLICT (product_id) DO NOTHING`,
        [
          p.id,
          p.slug,
          p.name,
          catSlug,
          getDefaultPrice(p),
          getDefaultHpp(p),
          p.description || '',
          p.image || '',
          getDefaultPortionStock(p),
        ]
      );
    } else if (!existing.slug || !existing.image_url) {
      await pool.query(
        `UPDATE product_catalog
         SET slug = CASE WHEN slug = '' THEN $1 ELSE slug END,
             description = CASE WHEN description = '' THEN $2 ELSE description END,
             image_url = CASE WHEN image_url = '' THEN $3 ELSE image_url END
         WHERE product_id = $4`,
        [p.slug, p.description || '', p.image || '', p.id]
      );
    }
  }

  // 5. Seed editable CMS site_settings (landing, outlets, journal) if missing
  const defaults = getDefaultCmsSettings();
  for (const [key, value] of Object.entries(defaults)) {
    await pool.query(
      'INSERT INTO site_settings (key, value) VALUES ($1, $2::jsonb) ON CONFLICT (key) DO NOTHING',
      [key, JSON.stringify(value)]
    );
  }

  // 3. Seed 12 cafe tables
  const { rows: tableCountRows } = await pool.query('SELECT COUNT(*)::int AS cnt FROM cafe_tables');
  if (tableCountRows[0].cnt === 0) {
    for (const t of DEFAULT_TABLES) {
      await pool.query(
        'INSERT INTO cafe_tables (table_number, area) VALUES ($1, $2) ON CONFLICT (table_number) DO NOTHING',
        [t.number, t.area]
      );
    }
  }

  // 4. Seed default raw ingredients
  const { rows: ingCountRows } = await pool.query('SELECT COUNT(*)::int AS cnt FROM ingredients');
  if (ingCountRows[0].cnt === 0) {
    for (const ing of DEFAULT_INGREDIENTS) {
      await pool.query(
        `INSERT INTO ingredients (sku, name, category, unit, stock_qty, min_stock, unit_cost)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (sku) DO NOTHING`,
        [ing.sku, ing.name, ing.category, ing.unit, ing.stock_qty, ing.min_stock, ing.unit_cost]
      );
    }
  }

  // 6. Seed default drink BOM recipes (once when product_recipes is empty) so Auto-HPP & stock deduction work out of the box
  const { rows: recipeCountRows } = await pool.query('SELECT COUNT(*)::int AS cnt FROM product_recipes');
  if (recipeCountRows[0].cnt === 0) {
    const [{ rows: allIngs }, { rows: allProds }] = await Promise.all([
      pool.query('SELECT id, sku, unit_cost FROM ingredients'),
      pool.query('SELECT product_id, name, category_slug FROM product_catalog'),
    ]);
    const ingBySku = new Map(allIngs.map((i) => [i.sku, i]));
    for (const prod of allProds) {
      const items = getRecipeDeductions(prod.name, prod.category_slug, 1);
      if (items.length === 0) continue;
      let recipeCost = 0;
      let inserted = 0;
      for (const d of items) {
        const ing = ingBySku.get(d.sku);
        if (!ing || d.amount <= 0) continue;
        await pool.query(
          `INSERT INTO product_recipes (product_id, ingredient_id, qty)
           VALUES ($1, $2, $3)
           ON CONFLICT (product_id, ingredient_id) DO NOTHING`,
          [prod.product_id, ing.id, d.amount]
        );
        recipeCost += d.amount * Number(ing.unit_cost || 0);
        inserted += 1;
      }
      if (inserted > 0 && recipeCost >= 3000) {
        await pool.query(
          "UPDATE product_catalog SET hpp = $1, hpp_mode = 'recipe', updated_at = NOW() WHERE product_id = $2",
          [Math.round(recipeCost), prod.product_id]
        );
      }
    }
  }
}
