import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveModifiers } from '../src/utils/modifiers.js';
import { parseQrisPayload } from '../src/utils/pos.js';
import {
  ensureSchemaAndSeed,
  ensureSchemaReady,
  getDefaultCmsSettings,
  getRecipeDeductions,
  hashPin,
  pool,
  verifyPin,
} from './db.js';
import { getMailerStatus, isValidEmail, sendInquiryReplyEmail } from './mailer.js';
import {
  generateBcaDynamicQris,
  getBcaSnapConfig,
  getBcaSnapPublicStatus,
  queryBcaQrisStatus,
  testBcaSnapConnection,
  verifyBcaNotifySignature,
} from './bcaSnap.js';
import {
  createMidtransDynamicQris,
  getMidtransConfig,
  getMidtransPublicStatus,
  queryMidtransQrisStatus,
  testMidtransConnection,
  verifyMidtransSignature,
} from './midtrans.js';
import {
  loadPaymentGatewayRuntime,
  sanitizePaymentVaultForOwner,
  savePaymentVault,
} from './paymentVault.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const UPLOADS_DIR = path.resolve(__dirname, '../public/uploads');

const PORT = Number(process.env.API_PORT || 4000);
const SESSION_COOKIE = 'cw_pos_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours shift session
const CUSTOMER_COOKIE = 'sm_cust_session';
const CUSTOMER_SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days customer member session
const MAX_BODY_BYTES = 256 * 1024;
const MAX_UPLOAD_BODY_BYTES = 7 * 1024 * 1024;
const MAX_UPLOAD_DECODED_BYTES = 5 * 1024 * 1024;

// Connected SSE clients (authenticated POS screens)
const sseClients = new Set();

function broadcastSse(type, payload = {}) {
  const msg = `event: pos\ndata: ${JSON.stringify({ type, payload, ts: Date.now() })}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(msg);
    } catch {
      sseClients.delete(res);
    }
  }
}

function getCorsHeaders(req) {
  const origin = req.headers.origin || '';
  if (
    /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+)(:\d+)?$/.test(origin)
  ) {
    return {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      Vary: 'Origin',
    };
  }
  return {};
}

function isSecureRequest(req) {
  return (
    process.env.VERCEL === '1' ||
    String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https'
  );
}

function buildCookie(req, name, value, maxAgeSec) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax${secure}; Max-Age=${maxAgeSec}`;
}

function sendJson(req, res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...getCorsHeaders(req),
    ...extraHeaders,
  });
  res.end(body);
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx <= 0) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

function readBody(req, maxBytes = MAX_BODY_BYTES) {
  // Handle pre-parsed bodies in serverless runtimes (e.g. Vercel Node.js Functions)
  if (req.body !== undefined) {
    if (typeof req.body === 'object' && req.body !== null && !Buffer.isBuffer(req.body)) {
      return Promise.resolve(req.body);
    }
    if (typeof req.body === 'string') {
      const trimmed = req.body.trim();
      if (!trimmed) return Promise.resolve({});
      try {
        return Promise.resolve(JSON.parse(trimmed));
      } catch {
        return Promise.reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }));
      }
    }
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8').trim();
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(Object.assign(new Error('Invalid JSON body'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function readRawBody(req, maxBytes = 1024 * 1024) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'string') return Promise.resolve(req.body);
    if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body.toString('utf8'));
    if (typeof req.body === 'object') return Promise.resolve(JSON.stringify(req.body));
  }
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function slugifyText(input) {
  return (
    String(input || '')
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 64) || `item-${Date.now().toString(36)}`
  );
}

const MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};

const EXT_BY_MIME = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

async function loadCmsSettingsMap() {
  const defaults = getDefaultCmsSettings();
  const { rows } = await pool.query('SELECT key, value FROM site_settings');
  const map = { ...defaults };
  for (const r of rows) {
    if (r.key && r.value !== null && r.value !== undefined) {
      map[r.key] = r.value;
    }
  }
  return map;
}

function normalizeBranchServiceModes(raw) {
  const allowed = new Set(['pickup_only', 'table_only', 'both']);
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    'blok-m': allowed.has(src['blok-m']) ? src['blok-m'] : 'both',
    subud: allowed.has(src.subud) ? src.subud : 'both',
  };
}

async function getFeatureFlags(clientOrPool = pool) {
  const { rows } = await clientOrPool.query(
    "SELECT value FROM site_settings WHERE key = 'features' LIMIT 1"
  );
  const raw = rows[0]?.value && typeof rows[0].value === 'object' ? rows[0].value : {};
  return {
    loyaltyPointsEnabled: raw.loyaltyPointsEnabled !== false,
    pointsPerAmount: Math.max(1000, Math.round(Number(raw.pointsPerAmount) || 10000)),
    pointsRewardTarget: Math.min(500, Math.max(1, Math.round(Number(raw.pointsRewardTarget) || 10))),
    pointsRewardLabel: String(raw.pointsRewardLabel || '1 Minuman Gratis').trim().slice(0, 60) || '1 Minuman Gratis',
    qrisStaticBlokM: String(raw.qrisStaticBlokM || '').trim().slice(0, 600),
    qrisStaticSubud: String(raw.qrisStaticSubud || '').trim().slice(0, 600),
    branchServiceModes: normalizeBranchServiceModes(raw.branchServiceModes),
  };
}

async function getSessionUser(req) {
  const cookies = parseCookies(req);
  const authHeader = req.headers.authorization || '';
  const bearer = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  const token = cookies[SESSION_COOKIE] || bearer;
  if (!token) return null;

  const { rows } = await pool.query(
    `SELECT s.token, u.id, u.username, u.display_name, u.role, u.outlet_slug, u.active
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token = $1 AND s.expires_at > NOW() AND u.active = TRUE`,
    [token]
  );
  return rows[0] || null;
}

async function getSessionCustomer(req) {
  const cookies = parseCookies(req);
  const token = cookies[CUSTOMER_COOKIE];
  if (!token) return null;
  const { rows } = await pool.query(
    `SELECT c.id, c.phone, c.name, c.points, c.created_at
     FROM customer_sessions cs
     JOIN customers c ON c.id = cs.customer_id
     WHERE cs.token = $1 AND cs.expires_at > NOW()`,
    [token]
  );
  return rows[0] || null;
}

function normalizePhone(raw) {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('62')) digits = `0${digits.slice(2)}`;
  return digits.slice(0, 15);
}

function resolveUserOutlet(user, requested, allowAll = false) {
  const assigned = user?.outlet_slug || 'all';
  if (assigned === 'blok-m' || assigned === 'subud') return assigned;
  return allowAll ? normalizeOutletFilter(requested) : normalizeOutletSlug(requested);
}

function requireBranchMatch(user, targetOutlet, req, res) {
  const assigned = user?.outlet_slug || 'all';
  if ((assigned === 'blok-m' || assigned === 'subud') && targetOutlet !== assigned) {
    const label = assigned === 'subud' ? 'Wisma Subud' : 'Blok M';
    sendJson(req, res, 403, { error: `Akses ditolak: akun Anda khusus cabang ${label}.` });
    return false;
  }
  return true;
}

function requireRole(user, allowedRoles, req, res) {
  if (!user) {
    sendJson(req, res, 401, { error: 'Silakan login terlebih dahulu.' });
    return false;
  }
  if (!allowedRoles.includes(user.role)) {
    sendJson(req, res, 403, { error: 'Hak akses tidak mencukupi untuk fitur ini.' });
    return false;
  }
  return true;
}

function normalizeOutletSlug(raw) {
  return String(raw || '').trim().toLowerCase() === 'subud' ? 'subud' : 'blok-m';
}

function normalizeOutletFilter(raw) {
  const v = String(raw || '').trim().toLowerCase();
  if (v === 'blok-m' || v === 'subud') return v;
  return 'all';
}

function formatOrderRow(row, items, includeHpp) {
  const effectiveStatus =
    row.source === 'table' && row.payment_paid && row.status === 'new' ? 'preparing' : row.status;
  const base = {
    id: row.id,
    orderNumber: row.order_number,
    outletSlug: row.outlet_slug || 'blok-m',
    shiftId: row.shift_id || null,
    source: row.source,
    tableNumber: row.table_number,
    orderType: row.order_type,
    customerName: row.customer_name,
    status: effectiveStatus,
    subtotal: row.subtotal,
    discount: row.discount,
    tax: row.tax,
    total: row.total,
    voidReason: row.void_reason || '',
    voidedAt: row.voided_at || null,
    payment: {
      method: row.payment_method,
      label: row.payment_label,
      paid: row.payment_paid,
      ...(row.payment_meta || {}),
    },
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    items: items.map((it) => ({
      itemId: it.id,
      id: it.product_id,
      name: it.product_name,
      qty: it.qty,
      price: it.unit_price,
      note: it.note,
      modifiers: Array.isArray(it.modifiers) ? it.modifiers : [],
      ...(includeHpp ? { hpp: it.unit_hpp } : {}),
    })),
  };
  if (includeHpp) base.totalHpp = row.total_hpp;
  return base;
}

function validateAndFormatPayment(payment, total, source) {
  const payMethod = ['qris', 'edc_bca', 'cash', 'split', 'staff_tab'].includes(payment?.method)
    ? payment.method
    : 'qris';
  let payPaid = payment?.paid !== false;
  const payMeta = {};
  let payLabel = String(payment?.label || '').trim().slice(0, 48);

  if (payMethod === 'staff_tab') {
    const employeeName = String(payment?.employeeName || '').trim().slice(0, 60);
    if (employeeName.length < 2) {
      throw Object.assign(new Error('Nama karyawan wajib diisi untuk Kasbon Staf.'), { status: 400 });
    }
    payPaid = false;
    payMeta.staffTab = true;
    payMeta.employeeName = employeeName;
    if (payment?.employeeUserId) payMeta.employeeUserId = Number(payment.employeeUserId) || null;
    if (payment?.staffDiscountPct) {
      payMeta.staffDiscountPct = Math.min(100, Math.max(0, Math.round(Number(payment.staffDiscountPct) || 0)));
    }
    if (payment?.tabNote) payMeta.tabNote = String(payment.tabNote).trim().slice(0, 120);
    if (!payLabel) payLabel = 'Kasbon Staf (Belum Lunas)';
  } else if (payMethod === 'split' && payPaid) {
    const rawSplits = Array.isArray(payment?.splits) ? payment.splits : [];
    const cleanSplits = rawSplits
      .slice(0, 12)
      .map((s) => ({
        method: ['qris', 'edc_bca', 'cash'].includes(s?.method) ? s.method : null,
        amount: Math.max(0, Math.round(Number(s?.amount) || 0)),
        ...(s?.label ? { label: String(s.label).trim().slice(0, 28) } : {}),
      }))
      .filter((s) => s.method && s.amount > 0);
    const sum = cleanSplits.reduce((acc, s) => acc + s.amount, 0);
    if (cleanSplits.length < 2 || sum < total) {
      throw Object.assign(
        new Error('Split Bill butuh minimal 2 bagian pembayaran dengan total >= tagihan.'),
        { status: 400 }
      );
    }
    payMeta.splits = cleanSplits;
    if (sum > total) payMeta.change = sum - total;
    const methodNames = { qris: 'QRIS', edc_bca: 'EDC', cash: 'Tunai' };
    if (!payLabel) {
      if (cleanSplits.length <= 2) {
        payLabel = `Split (${cleanSplits.map((s) => methodNames[s.method]).join(' + ')})`;
      } else {
        payLabel = `Split ${cleanSplits.length} Bagian`;
      }
    }
  } else if (payMethod === 'cash' && payPaid) {
    const received = Math.round(Number(payment?.cashReceived) || 0);
    if (received < total) {
      throw Object.assign(new Error('Uang tunai diterima kurang dari total tagihan.'), {
        status: 400,
      });
    }
    payMeta.cashReceived = received;
    payMeta.change = received - total;
  }

  if (payment?.approvalCode) payMeta.approvalCode = String(payment.approvalCode).slice(0, 24);
  if (payment?.traceNo) payMeta.traceNo = String(payment.traceNo).slice(0, 24);
  if (payment?.rrn) payMeta.rrn = String(payment.rrn).slice(0, 24);
  if (payment?.channelLabel) payMeta.channelLabel = String(payment.channelLabel).slice(0, 24);
  if (payment?.refId) payMeta.refId = String(payment.refId).slice(0, 32);
  if (payment?.simulated) payMeta.simulated = true;

  if (!payLabel) {
    payLabel =
      payMethod === 'qris'
        ? source === 'table'
          ? 'QRIS Meja'
          : 'QRIS Dinamis'
        : payMethod === 'edc_bca'
          ? 'EDC BCA'
          : payMethod === 'split'
            ? 'Split Bill'
            : payPaid
              ? 'Tunai'
              : 'Bayar di Kasir';
  }

  return { payMethod, payPaid, payMeta, payLabel };
}

function accumulatePaymentBreakdown(orderRows) {
  const totals = { qris: 0, edc_bca: 0, cash: 0 };
  for (const o of orderRows) {
    if (!o.payment_paid || ['voided', 'refunded', 'open_bill'].includes(o.status)) continue;
    if (o.payment_method === 'split' && Array.isArray(o.payment_meta?.splits)) {
      let remaining = Number(o.total) || 0;
      for (const s of o.payment_meta.splits) {
        const slice = Math.min(remaining, Math.max(0, Number(s.amount) || 0));
        if (s.method in totals) totals[s.method] += slice;
        remaining = Math.max(0, remaining - slice);
      }
    } else if (o.payment_method in totals) {
      totals[o.payment_method] += Number(o.total) || 0;
    }
  }
  return totals;
}

async function computeShiftSummary(shiftRow) {
  const [orderRes, eventRes] = await Promise.all([
    pool.query(
      'SELECT status, total, payment_method, payment_paid, payment_meta FROM orders WHERE shift_id = $1',
      [shiftRow.id]
    ),
    pool.query(
      `SELECT e.id, e.type, e.amount, e.note, e.created_at, u.display_name AS actor_name
       FROM shift_cash_events e
       LEFT JOIN users u ON u.id = e.created_by
       WHERE e.shift_id = $1
       ORDER BY e.created_at DESC`,
      [shiftRow.id]
    ),
  ]);

  const paidOrders = orderRes.rows.filter(
    (o) => o.payment_paid && !['voided', 'refunded', 'open_bill'].includes(o.status)
  );
  const voidCount = orderRes.rows.filter((o) => ['voided', 'refunded'].includes(o.status)).length;
  const openBillCount = orderRes.rows.filter((o) => o.status === 'open_bill').length;
  const staffTabOrders = orderRes.rows.filter(
    (o) => o.payment_method === 'staff_tab' && !o.payment_paid && !['voided', 'refunded', 'open_bill'].includes(o.status)
  );
  const staffTabCount = staffTabOrders.length;
  const staffTabTotal = staffTabOrders.reduce((acc, o) => acc + Number(o.total || 0), 0);
  const breakdown = accumulatePaymentBreakdown(orderRes.rows);

  const cashIn = eventRes.rows
    .filter((e) => e.type === 'in')
    .reduce((acc, e) => acc + Number(e.amount || 0), 0);
  const cashOut = eventRes.rows
    .filter((e) => e.type === 'out')
    .reduce((acc, e) => acc + Number(e.amount || 0), 0);

  const expectedCash = Number(shiftRow.opening_cash || 0) + breakdown.cash + cashIn - cashOut;

  return {
    id: shiftRow.id,
    outletSlug: shiftRow.outlet_slug,
    status: shiftRow.status,
    cashierName: shiftRow.cashier_name || 'Kasir',
    openingCash: Number(shiftRow.opening_cash || 0),
    cashSales: breakdown.cash,
    qrisSales: breakdown.qris,
    edcSales: breakdown.edc_bca,
    totalSales: breakdown.cash + breakdown.qris + breakdown.edc_bca,
    totalOrders: paidOrders.length,
    voidCount,
    openBillCount,
    staffTabCount,
    staffTabTotal,
    cashIn,
    cashOut,
    expectedCash: shiftRow.status === 'closed' && shiftRow.expected_cash !== null ? Number(shiftRow.expected_cash) : expectedCash,
    closingCash: shiftRow.closing_cash !== null ? Number(shiftRow.closing_cash) : null,
    cashDiff: shiftRow.cash_diff !== null ? Number(shiftRow.cash_diff) : null,
    notes: shiftRow.notes || '',
    openedAt: shiftRow.opened_at,
    closedAt: shiftRow.closed_at,
    events: eventRes.rows,
  };
}

function sanitizeIngredientRow(row, includeCost) {
  if (!row) return row;
  if (includeCost) return row;
  const copy = { ...row };
  delete copy.unit_cost;
  return copy;
}

function normalizeRecipeItems(rawRecipe) {
  if (!Array.isArray(rawRecipe)) return [];
  const merged = new Map();
  for (const item of rawRecipe) {
    const ingredientId = Number(item?.ingredientId ?? item?.ingredient_id);
    const qty = Number(item?.qty);
    if (!Number.isInteger(ingredientId) || ingredientId <= 0) continue;
    if (!Number.isFinite(qty) || qty <= 0) continue;
    const cleanQty = Math.round(qty * 1000) / 1000;
    merged.set(ingredientId, (merged.get(ingredientId) || 0) + cleanQty);
  }
  return Array.from(merged.entries()).map(([ingredientId, qty]) => ({
    ingredientId,
    qty: Math.round(qty * 1000) / 1000,
  }));
}

async function attachRecipeSummaries(productsRows, includeHpp) {
  if (!productsRows || productsRows.length === 0) return productsRows;
  const ids = productsRows.map((p) => p.product_id);
  const { rows } = await pool.query(
    `SELECT r.product_id,
            COUNT(*)::int AS recipe_count,
            COALESCE(ROUND(SUM(r.qty * i.unit_cost))::int, 0) AS recipe_hpp
     FROM product_recipes r
     JOIN ingredients i ON i.id = r.ingredient_id
     WHERE r.product_id = ANY($1::int[])
     GROUP BY r.product_id`,
    [ids]
  );
  const map = new Map(rows.map((r) => [r.product_id, r]));
  return productsRows.map((p) => {
    const summary = map.get(p.product_id);
    const out = {
      ...p,
      recipe_count: summary?.recipe_count || 0,
    };
    if (includeHpp) {
      out.recipe_hpp = summary?.recipe_hpp || 0;
    } else {
      delete out.hpp;
      delete out.hpp_mode;
    }
    return out;
  });
}

async function saveProductRecipeTx(client, productId, recipeItems) {
  if (recipeItems.length > 0) {
    const ingIds = recipeItems.map((r) => r.ingredientId);
    const { rows: foundIngs } = await client.query(
      'SELECT id, unit_cost FROM ingredients WHERE id = ANY($1::int[])',
      [ingIds]
    );
    if (foundIngs.length !== ingIds.length) {
      throw Object.assign(new Error('Salah satu bahan baku di resep tidak ditemukan.'), { status: 400 });
    }
    const costById = new Map(foundIngs.map((i) => [i.id, Number(i.unit_cost || 0)]));
    await client.query('DELETE FROM product_recipes WHERE product_id = $1', [productId]);
    let recipeCost = 0;
    for (const r of recipeItems) {
      await client.query(
        'INSERT INTO product_recipes (product_id, ingredient_id, qty) VALUES ($1, $2, $3)',
        [productId, r.ingredientId, r.qty]
      );
      recipeCost += r.qty * (costById.get(r.ingredientId) || 0);
    }
    return { count: recipeItems.length, recipeHpp: Math.round(recipeCost) };
  }
  await client.query('DELETE FROM product_recipes WHERE product_id = $1', [productId]);
  return { count: 0, recipeHpp: 0 };
}

async function recalcRecipeHppForIngredientTx(client, ingredientId) {
  const { rows } = await client.query(
    `UPDATE product_catalog p
     SET hpp = sub.calc_hpp, updated_at = NOW()
     FROM (
       SELECT r.product_id, COALESCE(ROUND(SUM(r.qty * i.unit_cost))::int, 0) AS calc_hpp
       FROM product_recipes r
       JOIN ingredients i ON i.id = r.ingredient_id
       WHERE r.product_id IN (
         SELECT product_id FROM product_recipes WHERE ingredient_id = $1
       )
       GROUP BY r.product_id
     ) sub
     WHERE p.product_id = sub.product_id AND p.hpp_mode = 'recipe'
     RETURNING p.product_id`,
    [ingredientId]
  );
  return rows.length;
}

async function generateNextOrderNumberTx(client, effectiveNow = new Date()) {
  const wibParts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(effectiveNow);
  const yPart = wibParts.find((p) => p.type === 'year')?.value || String(effectiveNow.getFullYear());
  const mPart = wibParts.find((p) => p.type === 'month')?.value || String(effectiveNow.getMonth() + 1).padStart(2, '0');
  const dPart = wibParts.find((p) => p.type === 'day')?.value || String(effectiveNow.getDate()).padStart(2, '0');
  const prefix = `SM-${yPart}${mPart}${dPart}-`;
  const { rows } = await client.query(
    `SELECT COALESCE(MAX(
       CASE WHEN split_part(order_number, '-', 3) ~ '^[0-9]+$'
            THEN split_part(order_number, '-', 3)::int
            ELSE 0 END
     ), 0)::int AS max_seq
     FROM orders
     WHERE order_number LIKE $1`,
    [`${prefix}%`]
  );
  return `${prefix}${String((rows[0]?.max_seq || 0) + 1).padStart(3, '0')}`;
}

function stripSensitiveApprovalObj(obj, isOwner) {
  if (!obj || typeof obj !== 'object') return obj || {};
  if (isOwner) return obj;
  const copy = { ...obj };
  delete copy.hpp;
  delete copy.hppMode;
  delete copy.hpp_mode;
  delete copy.unitCost;
  delete copy.unit_cost;
  delete copy.totalHpp;
  return copy;
}

function formatApprovalRow(row, isOwner) {
  return {
    id: row.id,
    actionType: row.action_type,
    targetId: row.target_id,
    targetLabel: row.target_label,
    outletSlug: row.outlet_slug || 'all',
    payload: stripSensitiveApprovalObj(row.payload, isOwner),
    beforeSnapshot: stripSensitiveApprovalObj(row.before_snapshot, isOwner),
    reason: row.reason || '',
    status: row.status,
    requestedBy: row.requested_by,
    requestedByName: row.requested_by_name || '',
    requestedByRole: row.requested_by_role || '',
    reviewedBy: row.reviewed_by,
    reviewedByName: row.reviewed_by_name || '',
    reviewNote: row.review_note || '',
    reviewedAt: row.reviewed_at || null,
    createdAt: row.created_at,
  };
}

async function applyProductEditTx(client, pid, body, isOwner) {
  const { rows: existingRows } = await client.query(
    'SELECT * FROM product_catalog WHERE product_id = $1 FOR UPDATE',
    [pid]
  );
  const cur = existingRows[0];
  if (!cur) throw Object.assign(new Error('Menu tidak ditemukan.'), { status: 404 });

  const name = body.name !== undefined ? String(body.name).trim().slice(0, 100) : cur.name;
  const categorySlug = ['coffee', 'non-coffee', 'pastry'].includes(body.categorySlug)
    ? body.categorySlug
    : cur.category_slug;
  const price = body.price !== undefined ? Math.max(0, Math.round(Number(body.price) || 0)) : cur.price;
  const description =
    body.description !== undefined ? String(body.description).trim().slice(0, 400) : cur.description;
  const imageUrl =
    body.imageUrl !== undefined ? String(body.imageUrl).trim().slice(0, 300) : cur.image_url;
  const stockQty =
    body.stockQty === undefined
      ? cur.stock_qty
      : body.stockQty === null || body.stockQty === ''
        ? null
        : Math.max(0, Math.floor(Number(body.stockQty)));
  const isAvailable = typeof body.isAvailable === 'boolean' ? body.isAvailable : cur.is_available;

  if (!name || price <= 0) {
    throw Object.assign(new Error('Nama menu dan harga (> 0) wajib valid.'), { status: 400 });
  }

  let recipeSummary = null;
  if (Array.isArray(body.recipe)) {
    const recipeItems = normalizeRecipeItems(body.recipe);
    recipeSummary = await saveProductRecipeTx(client, pid, recipeItems);
  } else {
    const { rows: rSum } = await client.query(
      `SELECT COUNT(*)::int AS cnt, COALESCE(ROUND(SUM(r.qty * i.unit_cost))::int, 0) AS recipe_hpp
       FROM product_recipes r JOIN ingredients i ON i.id = r.ingredient_id
       WHERE r.product_id = $1`,
      [pid]
    );
    recipeSummary = { count: rSum[0]?.cnt || 0, recipeHpp: rSum[0]?.recipe_hpp || 0 };
  }

  let hppMode = cur.hpp_mode || 'manual';
  let hpp = cur.hpp;

  if (isOwner) {
    const requestedMode =
      body.hppMode === 'recipe' || body.hppMode === 'manual' ? body.hppMode : hppMode;
    if (requestedMode === 'recipe' && recipeSummary.count > 0) {
      hppMode = 'recipe';
      hpp = recipeSummary.recipeHpp;
    } else {
      hppMode = 'manual';
      hpp =
        body.hpp !== undefined && body.hpp !== ''
          ? Math.max(0, Math.round(Number(body.hpp) || 0))
          : cur.hpp;
    }
  } else if (Array.isArray(body.recipe)) {
    if (hppMode === 'recipe' && recipeSummary.count > 0) {
      hpp = recipeSummary.recipeHpp;
    } else if (recipeSummary.count === 0) {
      hppMode = 'manual';
    }
  }

  const { rows } = await client.query(
    `UPDATE product_catalog
     SET name = $1, category_slug = $2, price = $3, hpp = $4, hpp_mode = $5, description = $6, image_url = $7, stock_qty = $8, is_available = $9, updated_at = NOW()
     WHERE product_id = $10
     RETURNING *`,
    [name, categorySlug, price, hpp, hppMode, description, imageUrl, stockQty, isAvailable, pid]
  );
  const updatedProduct = {
    ...rows[0],
    recipe_count: recipeSummary.count,
    ...(isOwner ? { recipe_hpp: recipeSummary.recipeHpp } : {}),
  };
  if (!isOwner) {
    delete updatedProduct.hpp;
    delete updatedProduct.hpp_mode;
  }
  return updatedProduct;
}

async function applyProductDeleteTx(client, pid) {
  const { rows } = await client.query(
    'DELETE FROM product_catalog WHERE product_id = $1 RETURNING product_id, name',
    [pid]
  );
  if (!rows[0]) throw Object.assign(new Error('Menu tidak ditemukan atau sudah dihapus.'), { status: 404 });
  return rows[0];
}

async function applyIngredientEditTx(client, id, body, isOwner) {
  const { rows: existing } = await client.query('SELECT * FROM ingredients WHERE id = $1 FOR UPDATE', [id]);
  const cur = existing[0];
  if (!cur) throw Object.assign(new Error('Bahan baku tidak ditemukan.'), { status: 404 });

  const name = body.name !== undefined ? String(body.name).trim().slice(0, 60) : cur.name;
  const category = body.category !== undefined ? String(body.category).trim().slice(0, 30) : cur.category;
  const unit = body.unit !== undefined ? String(body.unit).trim().slice(0, 16) : cur.unit;
  const minStock = body.minStock !== undefined ? Math.max(0, Number(body.minStock) || 0) : Number(cur.min_stock);
  const unitCost =
    isOwner && body.unitCost !== undefined
      ? Math.max(0, Math.round(Number(body.unitCost) || 0))
      : Number(cur.unit_cost || 0);
  if (!name || !unit) {
    throw Object.assign(new Error('Nama bahan dan satuan wajib diisi.'), { status: 400 });
  }
  const { rows } = await client.query(
    `UPDATE ingredients
     SET name = $1, category = $2, unit = $3, min_stock = $4, unit_cost = $5, updated_at = NOW()
     WHERE id = $6
     RETURNING *`,
    [name, category, unit, minStock, unitCost, id]
  );
  let updatedProductsCount = 0;
  if (isOwner && unitCost !== Number(cur.unit_cost || 0)) {
    updatedProductsCount = await recalcRecipeHppForIngredientTx(client, id);
  }
  return { ingredient: sanitizeIngredientRow(rows[0], isOwner), updatedProductsCount };
}

async function applyIngredientDeleteTx(client, id) {
  const { rows: found } = await client.query('SELECT id, name FROM ingredients WHERE id = $1 FOR UPDATE', [id]);
  if (!found[0]) throw Object.assign(new Error('Bahan baku tidak ditemukan atau sudah dihapus.'), { status: 404 });
  const { rows: linked } = await client.query(
    'SELECT product_id FROM product_recipes WHERE ingredient_id = $1',
    [id]
  );
  const affectedProductIds = linked.map((r) => r.product_id);
  await client.query('DELETE FROM ingredients WHERE id = $1', [id]);

  if (affectedProductIds.length > 0) {
    await client.query(
      `UPDATE product_catalog p
       SET hpp = COALESCE(sub.calc_hpp, p.hpp),
           hpp_mode = CASE WHEN sub.cnt IS NULL OR sub.cnt = 0 THEN 'manual' ELSE p.hpp_mode END,
           updated_at = NOW()
       FROM (
         SELECT pid,
                COUNT(r.id)::int AS cnt,
                CASE WHEN COUNT(r.id) > 0 THEN ROUND(SUM(r.qty * i.unit_cost))::int ELSE NULL END AS calc_hpp
         FROM unnest($1::int[]) AS pid
         LEFT JOIN product_recipes r ON r.product_id = pid
         LEFT JOIN ingredients i ON i.id = r.ingredient_id
         GROUP BY pid
       ) sub
       WHERE p.product_id = sub.pid AND p.hpp_mode = 'recipe'`,
      [affectedProductIds]
    );
  }
  return { ok: true, name: found[0].name, affectedRecipesCount: affectedProductIds.length };
}

async function applyOrderVoidTx(client, orderId, { nextStatus, reason, approverId }) {
  const { rows: existing } = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
  const cur = existing[0];
  if (!cur) throw Object.assign(new Error('Pesanan tidak ditemukan.'), { status: 404 });
  if (['voided', 'refunded'].includes(cur.status)) {
    throw Object.assign(new Error('Transaksi ini sudah dibatalkan sebelumnya.'), { status: 409 });
  }
  await client.query(
    `UPDATE orders
     SET status = $1, payment_paid = FALSE, void_reason = $2, voided_by = $3, voided_at = NOW(), updated_at = NOW()
     WHERE id = $4`,
    [nextStatus, reason, approverId, orderId]
  );
  const { rows: items } = await client.query('SELECT product_id, qty FROM order_items WHERE order_id = $1', [orderId]);
  for (const it of items) {
    await client.query(
      'UPDATE product_catalog SET stock_qty = stock_qty + $1, is_available = TRUE, updated_at = NOW() WHERE product_id = $2 AND stock_qty IS NOT NULL',
      [it.qty, it.product_id]
    );
  }
  return { ok: true, status: nextStatus, orderNumber: cur.order_number };
}

async function createOrderTx(
  client,
  {
    source,
    outletSlug,
    openBill = false,
    tableNumber,
    orderType,
    customerName,
    customerId = null,
    idempotencyKey = '',
    clientCreatedAt = null,
    offlineOrderNumber = '',
    items,
    discountInput,
    taxEnabled,
    payment,
    cashierUserId,
  }
) {
  const cleanIdemKey = String(idempotencyKey || '').trim().slice(0, 80) || null;
  if (cleanIdemKey) {
    const { rows: existingOrders } = await client.query(
      'SELECT * FROM orders WHERE idempotency_key = $1',
      [cleanIdemKey]
    );
    if (existingOrders[0]) {
      const { rows: existingItems } = await client.query(
        'SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC',
        [existingOrders[0].id]
      );
      return { orderRow: existingOrders[0], itemRows: existingItems, deduplicated: true };
    }
  }

  if (!Array.isArray(items) || items.length === 0) {
    throw Object.assign(new Error('Keranjang pesanan kosong.'), { status: 400 });
  }

  // Resolve outlet slug (table orders honor explicit outletSlug, or auto-detect from table area)
  const explicitOutlet =
    String(outletSlug || '').trim().toLowerCase() === 'subud'
      ? 'subud'
      : String(outletSlug || '').trim().toLowerCase() === 'blok-m'
        ? 'blok-m'
        : '';
  let resolvedOutlet = explicitOutlet || 'blok-m';
  const cleanTable = String(tableNumber || '').trim().slice(0, 12);
  if (source === 'table' && !explicitOutlet && cleanTable) {
    const { rows: tblRows } = await client.query(
      'SELECT area FROM cafe_tables WHERE table_number = $1',
      [cleanTable]
    );
    if (tblRows[0]?.area && /subud/i.test(tblRows[0].area)) {
      resolvedOutlet = 'subud';
    }
  }

  // Attach active open shift for this outlet if one exists
  const { rows: shiftRows } = await client.query(
    "SELECT id FROM shifts WHERE outlet_slug = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1",
    [resolvedOutlet]
  );
  const activeShiftId = shiftRows[0]?.id || null;

  // Lock referenced products from PostgreSQL so server controls prices, HPP, & stock
  const productIds = [...new Set(items.map((i) => Number(i.id)).filter(Number.isInteger))];
  if (productIds.length === 0) {
    throw Object.assign(new Error('Item produk tidak valid.'), { status: 400 });
  }

  const { rows: catalogRows } = await client.query(
    'SELECT product_id, name, category_slug, price, hpp, stock_qty, is_available FROM product_catalog WHERE product_id = ANY($1::int[]) FOR UPDATE',
    [productIds]
  );
  const catalogById = new Map(catalogRows.map((r) => [r.product_id, r]));

  // Load BOM recipes for ordered products (falls back to heuristic deductions only if a menu has no custom recipe)
  const { rows: recipeRows } = await client.query(
    'SELECT product_id, ingredient_id, qty FROM product_recipes WHERE product_id = ANY($1::int[])',
    [productIds]
  );
  const recipesByProduct = new Map();
  for (const r of recipeRows) {
    if (!recipesByProduct.has(r.product_id)) recipesByProduct.set(r.product_id, []);
    recipesByProduct.get(r.product_id).push(r);
  }

  const normalizedItems = [];
  let subtotal = 0;
  let totalHpp = 0;
  const ingredientTotalsById = new Map();
  const ingredientTotalsBySku = new Map();

  const isOfflineSync = source === 'kasir' && Boolean(String(offlineOrderNumber || '').trim());

  for (const raw of items) {
    const pid = Number(raw.id);
    const qty = Math.floor(Number(raw.qty));
    if (!Number.isInteger(qty) || qty <= 0 || qty > 99) {
      throw Object.assign(new Error('Jumlah item tidak valid.'), { status: 400 });
    }
    const prod = catalogById.get(pid);
    if (!prod) {
      throw Object.assign(new Error(`Produk ID ${pid} tidak ditemukan.`), { status: 400 });
    }
    // Never reject already-paid offline cashier sales on later stock toggles so closing revenue is never lost
    if (!isOfflineSync && !prod.is_available) {
      throw Object.assign(new Error(`Menu "${prod.name}" sedang habis.`), { status: 409 });
    }
    if (!isOfflineSync && prod.stock_qty !== null && prod.stock_qty < qty) {
      throw Object.assign(new Error(`Stok "${prod.name}" tersisa ${prod.stock_qty} porsi.`), { status: 409 });
    }

    const mod = resolveModifiers(raw.modifiers);
    const unitPrice = prod.price + mod.priceDelta;
    const unitHpp = prod.hpp + mod.hppDelta;
    const customNote = String(raw.note || '').trim().slice(0, 80);
    const combinedNote = [mod.summary, customNote].filter(Boolean).join(' · ').slice(0, 140);

    subtotal += unitPrice * qty;
    totalHpp += unitHpp * qty;
    normalizedItems.push({
      productId: prod.product_id,
      name: prod.name,
      categorySlug: prod.category_slug,
      qty,
      unitPrice,
      unitHpp,
      note: combinedNote,
      modifiers: mod.list,
    });

    // Aggregate raw ingredient recipe usage (DB BOM recipe first, fallback heuristic if unset)
    const customRecipe = recipesByProduct.get(prod.product_id);
    if (customRecipe && customRecipe.length > 0) {
      for (const r of customRecipe) {
        const amt = Number(r.qty) * qty;
        ingredientTotalsById.set(r.ingredient_id, (ingredientTotalsById.get(r.ingredient_id) || 0) + amt);
      }
    } else {
      for (const d of getRecipeDeductions(prod.name, prod.category_slug, qty)) {
        ingredientTotalsBySku.set(d.sku, (ingredientTotalsBySku.get(d.sku) || 0) + d.amount);
      }
    }
  }

  // Only cashier orders can apply manual discount
  const safeDiscount =
    source === 'kasir'
      ? Math.max(0, Math.min(subtotal, Math.round(Number(discountInput) || 0)))
      : 0;
  const taxable = subtotal - safeDiscount;
  const tax = taxEnabled === false ? 0 : Math.round(taxable * 0.1);
  const total = taxable + tax;

  const isOpenBill = source === 'kasir' && Boolean(openBill);
  const { payMethod, payPaid, payMeta, payLabel } = isOpenBill
    ? { payMethod: 'cash', payPaid: false, payMeta: {}, payLabel: 'Open Bill' }
    : validateAndFormatPayment(payment, total, source);

  // Preserve original transaction time for offline-synced orders (bounded safely to <= 7 days past)
  let effectiveNow = new Date();
  if (isOfflineSync && clientCreatedAt) {
    const parsedTs = new Date(clientCreatedAt);
    const diffMs = Date.now() - parsedTs.getTime();
    if (Number.isFinite(parsedTs.getTime()) && diffMs >= -300000 && diffMs <= 7 * 86400000) {
      effectiveNow = parsedTs;
    }
  }
  const finalPayMeta = isOfflineSync
    ? { ...payMeta, offlineSynced: true, offlineOrderNumber: String(offlineOrderNumber).slice(0, 32) }
    : payMeta;

  // Generate sequential daily order number safely inside transaction (WIB calendar date)
  const orderNumber = await generateNextOrderNumberTx(client, effectiveNow);
  const orderId = crypto.randomUUID();

  const status = isOpenBill
    ? 'open_bill'
    : source === 'table'
      ? payPaid
        ? 'preparing'
        : 'new'
      : 'completed';
  let cleanOrderType = orderType === 'takeaway' ? 'takeaway' : 'dine-in';
  let finalTable =
    cleanOrderType === 'takeaway' ? '' : source === 'table' ? cleanTable || '01' : cleanTable;
  if (source === 'table') {
    const branchFlags = await getFeatureFlags(client);
    const branchMode = branchFlags.branchServiceModes?.[resolvedOutlet] || 'both';
    if (branchMode === 'pickup_only') {
      cleanOrderType = 'takeaway';
      finalTable = '';
    } else if (branchMode === 'table_only' && cleanOrderType === 'takeaway') {
      throw Object.assign(
        new Error('Cabang ini khusus layanan antar ke meja. Silakan scan QR meja Anda terlebih dahulu.'),
        { status: 400 }
      );
    }
  }
  const cleanCustomer = String(customerName || '').trim().slice(0, 60);
  if (source === 'table' && cleanOrderType === 'takeaway' && !cleanCustomer) {
    throw Object.assign(
      new Error('Masukkan nama Anda agar barista bisa memanggil saat pesanan siap di bar.'),
      { status: 400 }
    );
  }

  const { rows: insertedOrders } = await client.query(
    `INSERT INTO orders (
       id, order_number, outlet_slug, shift_id, source, table_number, order_type, customer_name, customer_id, idempotency_key, status,
       subtotal, discount, tax, total, total_hpp,
       payment_method, payment_label, payment_paid, payment_meta, cashier_user_id, created_at, updated_at
     )
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$22)
     RETURNING *`,
    [
      orderId,
      orderNumber,
      resolvedOutlet,
      activeShiftId,
      source,
      finalTable,
      cleanOrderType,
      cleanCustomer,
      customerId || null,
      cleanIdemKey,
      status,
      subtotal,
      safeDiscount,
      tax,
      total,
      totalHpp,
      payMethod,
      payLabel,
      payPaid,
      JSON.stringify(finalPayMeta),
      cashierUserId || null,
      effectiveNow.toISOString(),
    ]
  );

  // Award loyalty points only when Owner enables the Loyalty Points feature
  if (customerId && payPaid && total > 0) {
    const flags = await getFeatureFlags(client);
    if (flags.loyaltyPointsEnabled) {
      const earnedPoints = Math.max(1, Math.floor(total / flags.pointsPerAmount));
      await client.query('UPDATE customers SET points = points + $1 WHERE id = $2', [
        earnedPoints,
        customerId,
      ]);
    }
  }

  const insertedItems = [];
  for (const it of normalizedItems) {
    const { rows } = await client.query(
      `INSERT INTO order_items (order_id, product_id, product_name, qty, unit_price, unit_hpp, note, modifiers)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
       RETURNING *`,
      [orderId, it.productId, it.name, it.qty, it.unitPrice, it.unitHpp, it.note, JSON.stringify(it.modifiers)]
    );
    insertedItems.push(rows[0]);

    // Decrement limited portion stock if enabled
    const prod = catalogById.get(it.productId);
    if (prod.stock_qty !== null) {
      const nextStock = Math.max(0, prod.stock_qty - it.qty);
      await client.query(
        'UPDATE product_catalog SET stock_qty = $1, is_available = CASE WHEN $1 <= 0 THEN FALSE ELSE is_available END, updated_at = NOW() WHERE product_id = $2',
        [nextStock, it.productId]
      );
    }
  }

  // Deduct raw ingredients from BOM recipes (by ID) & fallback SKUs, recording stock movements
  for (const [ingId, amount] of ingredientTotalsById.entries()) {
    const cleanAmt = Math.round(amount * 1000) / 1000;
    const { rows: ingRows } = await client.query(
      'UPDATE ingredients SET stock_qty = GREATEST(0, stock_qty - $1), updated_at = NOW() WHERE id = $2 RETURNING id',
      [cleanAmt, ingId]
    );
    if (ingRows[0]) {
      await client.query(
        'INSERT INTO stock_movements (ingredient_id, type, qty_delta, note, created_by) VALUES ($1, $2, $3, $4, $5)',
        [ingRows[0].id, 'sale', -cleanAmt, `Penjualan ${orderNumber}`, cashierUserId || null]
      );
    }
  }
  for (const [sku, amount] of ingredientTotalsBySku.entries()) {
    const cleanAmt = Math.round(amount * 1000) / 1000;
    const { rows: ingRows } = await client.query(
      'UPDATE ingredients SET stock_qty = GREATEST(0, stock_qty - $1), updated_at = NOW() WHERE sku = $2 RETURNING id',
      [cleanAmt, sku]
    );
    if (ingRows[0]) {
      await client.query(
        'INSERT INTO stock_movements (ingredient_id, type, qty_delta, note, created_by) VALUES ($1, $2, $3, $4, $5)',
        [ingRows[0].id, 'sale', -cleanAmt, `Penjualan ${orderNumber}`, cashierUserId || null]
      );
    }
  }

  return { orderRow: insertedOrders[0], itemRows: insertedItems };
}

function getDateRangeFilter(range) {
  if (range === 'today') return "created_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'";
  if (range === '7d') return "created_at >= NOW() - INTERVAL '7 days'";
  if (range === '30d') return "created_at >= NOW() - INTERVAL '30 days'";
  if (range === '90d') return "created_at >= NOW() - INTERVAL '90 days'";
  return 'TRUE';
}

function getExpenseRangeFilter(range) {
  if (range === 'today') return "expense_date >= (NOW() AT TIME ZONE 'Asia/Jakarta')::date";
  if (range === '7d') return "expense_date >= ((NOW() AT TIME ZONE 'Asia/Jakarta')::date - INTERVAL '6 days')";
  if (range === '30d') return "expense_date >= ((NOW() AT TIME ZONE 'Asia/Jakarta')::date - INTERVAL '29 days')";
  if (range === '90d') return "expense_date >= ((NOW() AT TIME ZONE 'Asia/Jakarta')::date - INTERVAL '89 days')";
  return 'TRUE';
}

const GOOGLE_REVIEWS_CACHE = new Map();
const GOOGLE_REVIEWS_TTL_MS = 60 * 60 * 1000;
const OUTLET_PLACES = {
  'semampire-blok-m': {
    envPlaceId: 'GOOGLE_PLACE_ID_BLOK_M',
    textQuery: 'Semampire Blok M Jl Palatehan II Melawai Jakarta Selatan',
  },
  'semampire-subud': {
    envPlaceId: 'GOOGLE_PLACE_ID_SUBUD',
    textQuery: 'Semampire Subud Wisma Subud Cilandak Jakarta Selatan',
  },
};

async function fetchGooglePlaceReviews(slug) {
  const cfg = OUTLET_PLACES[slug];
  if (!cfg) return null;

  const apiKey = (process.env.GOOGLE_PLACES_API_KEY || '').trim();
  if (!apiKey) {
    return { connected: false, reason: 'missing_api_key', reviews: [] };
  }

  const cached = GOOGLE_REVIEWS_CACHE.get(slug);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.payload;
  }

  const explicitPlaceId = (process.env[cfg.envPlaceId] || '').trim();
  let place = null;

  if (explicitPlaceId) {
    const resp = await fetch(
      `https://places.googleapis.com/v1/places/${encodeURIComponent(explicitPlaceId)}?languageCode=id`,
      {
        headers: {
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'id,displayName,rating,userRatingCount,googleMapsUri,reviews',
        },
      }
    );
    if (!resp.ok) throw new Error(`Google Places HTTP ${resp.status}`);
    place = await resp.json();
  } else {
    const resp = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.rating,places.userRatingCount,places.googleMapsUri,places.reviews',
      },
      body: JSON.stringify({
        textQuery: cfg.textQuery,
        languageCode: 'id',
        maxResultCount: 1,
      }),
    });
    if (!resp.ok) throw new Error(`Google Places Search HTTP ${resp.status}`);
    const data = await resp.json();
    place = data.places?.[0] || null;
  }

  if (!place) {
    return { connected: false, reason: 'place_not_found', reviews: [] };
  }

  const payload = {
    connected: true,
    placeId: place.id || explicitPlaceId || '',
    placeName: place.displayName?.text || '',
    rating: typeof place.rating === 'number' ? place.rating : null,
    userRatingCount: typeof place.userRatingCount === 'number' ? place.userRatingCount : 0,
    googleMapsUri: place.googleMapsUri || '',
    reviews: (place.reviews || []).slice(0, 5).map((r) => ({
      author: r.authorAttribution?.displayName || 'Pengunjung Google',
      authorPhoto: r.authorAttribution?.photoUri || '',
      authorUrl: r.authorAttribution?.uri || '',
      rating: r.rating || 5,
      relativeTime: r.relativePublishTimeDescription || '',
      text: r.text?.text || r.originalText?.text || '',
    })),
  };

  GOOGLE_REVIEWS_CACHE.set(slug, { payload, expiresAt: Date.now() + GOOGLE_REVIEWS_TTL_MS });
  return payload;
}

export async function handleRequest(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const { pathname, searchParams } = url;
  const method = req.method;

  if (method === 'OPTIONS') {
    res.writeHead(204, { ...getCorsHeaders(req) });
    return res.end();
  }

  // Static uploaded images (local disk first in dev, PostgreSQL uploaded_assets in serverless/Neon)
  const uploadGetMatch = pathname.match(/^\/uploads\/([a-zA-Z0-9._-]+)$/);
  if (method === 'GET' && uploadGetMatch) {
    const safeName = path.basename(uploadGetMatch[1]);
    const filePath = path.join(UPLOADS_DIR, safeName);
    const ext = path.extname(safeName).toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!mime) {
      return sendJson(req, res, 404, { error: 'File tidak ditemukan.' });
    }
    let buf = null;
    let resolvedMime = mime;
    if (fs.existsSync(filePath)) {
      buf = fs.readFileSync(filePath);
    } else {
      const { rows } = await pool.query(
        'SELECT mime, data FROM uploaded_assets WHERE filename = $1',
        [safeName]
      );
      if (rows[0]) {
        buf = rows[0].data;
        resolvedMime = rows[0].mime || mime;
      }
    }
    if (!buf) {
      return sendJson(req, res, 404, { error: 'File tidak ditemukan.' });
    }
    res.writeHead(200, {
      'Content-Type': resolvedMime,
      'Cache-Control': 'public, max-age=31536000, s-maxage=31536000, immutable',
      ...getCorsHeaders(req),
    });
    return res.end(buf);
  }

  // Health check
  if (method === 'GET' && pathname === '/api/health') {
    await pool.query('SELECT 1');
    return sendJson(req, res, 200, { ok: true, database: 'postgresql' });
  }

  // --- AUTH ---
  if (method === 'POST' && pathname === '/api/auth/login') {
    const body = await readBody(req);
    const username = String(body.username || '').trim().toLowerCase();
    const pin = String(body.pin || '').trim();
    if (!username || !pin) {
      return sendJson(req, res, 400, { error: 'Username dan PIN wajib diisi.' });
    }
    const { rows } = await pool.query(
      'SELECT id, username, display_name, role, outlet_slug, pin_hash, active FROM users WHERE LOWER(username) = $1',
      [username]
    );
    const user = rows[0];
    if (!user || !user.active || !verifyPin(pin, user.pin_hash)) {
      return sendJson(req, res, 401, { error: 'Username atau PIN salah.' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
    await pool.query(
      'INSERT INTO sessions (token, user_id, expires_at) VALUES ($1, $2, $3)',
      [token, user.id, expiresAt]
    );
    const cookie = buildCookie(req, SESSION_COOKIE, token, Math.floor(SESSION_TTL_MS / 1000));
    return sendJson(
      req,
      res,
      200,
      {
        user: {
          id: user.id,
          username: user.username,
          displayName: user.display_name,
          role: user.role,
          outletSlug: user.outlet_slug || 'all',
        },
      },
      { 'Set-Cookie': cookie }
    );
  }

  if (method === 'POST' && pathname === '/api/auth/logout') {
    const cookies = parseCookies(req);
    if (cookies[SESSION_COOKIE]) {
      await pool.query('DELETE FROM sessions WHERE token = $1', [cookies[SESSION_COOKIE]]);
    }
    return sendJson(
      req,
      res,
      200,
      { ok: true },
      { 'Set-Cookie': buildCookie(req, SESSION_COOKIE, '', 0) }
    );
  }

  if (method === 'GET' && pathname === '/api/auth/me') {
    const user = await getSessionUser(req);
    if (!user) return sendJson(req, res, 200, { user: null });
    return sendJson(req, res, 200, {
      user: {
        id: user.id,
        username: user.username,
        displayName: user.display_name,
        role: user.role,
        outletSlug: user.outlet_slug || 'all',
      },
    });
  }

  // --- PUBLIC ENDPOINTS FOR CUSTOMER WEBSITE & TABLE ORDERING ---
  if (method === 'GET' && pathname === '/api/public/cms') {
    const [settings, prodRes] = await Promise.all([
      loadCmsSettingsMap(),
      pool.query(
        'SELECT product_id, slug, name, category_slug, price, description, image_url, stock_qty, is_available FROM product_catalog ORDER BY name ASC'
      ),
    ]);
    return sendJson(
      req,
      res,
      200,
      {
        landing: settings.landing,
        outlets: settings.outlets,
        journal: settings.journal,
        features: settings.features,
        products: prodRes.rows,
      },
      { 'Cache-Control': 'no-store' }
    );
  }

  if (method === 'POST' && pathname === '/api/public/inquiries') {
    const body = await readBody(req);
    const name = String(body.name || '').trim().slice(0, 120);
    const contact = String(body.contact || '').trim().slice(0, 160);
    const topic = String(body.topic || 'general').trim().slice(0, 40);
    const topicLabel = String(body.topicLabel || 'Pertanyaan Umum').trim().slice(0, 80);
    const eventDate = String(body.date || '').trim().slice(0, 40);
    const guests = String(body.guests || '').trim().slice(0, 60);
    const message = String(body.message || '').trim().slice(0, 2000);
    if (!name || !contact) {
      return sendJson(req, res, 400, { error: 'Nama dan kontak wajib diisi.' });
    }
    const { rows } = await pool.query(
      `INSERT INTO contact_inquiries (topic, topic_label, name, contact, event_date, guests, message)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       RETURNING *`,
      [topic, topicLabel, name, contact, eventDate, guests, message]
    );
    broadcastSse('new-inquiry', { id: rows[0].id, name });
    return sendJson(req, res, 201, { inquiry: rows[0] });
  }

  // Fast combined catalog + tables + feature flags + BCA SNAP status endpoint for /order & /kasir
  if (method === 'GET' && pathname === '/api/public/order-catalog') {
    const [menuRes, tablesRes, features] = await Promise.all([
      pool.query(
        'SELECT product_id, slug, name, category_slug, price, description, image_url, stock_qty, is_available FROM product_catalog ORDER BY name ASC'
      ),
      pool.query(
        'SELECT table_number AS number, area FROM cafe_tables WHERE active = TRUE ORDER BY table_number ASC'
      ),
      getFeatureFlags(pool),
    ]);
    const gw = await loadPaymentGatewayRuntime(pool);
    const bcaSnap = getBcaSnapPublicStatus(gw.bcaSnapOverride);
    const midtrans = getMidtransPublicStatus(gw.midtransOverride);
    const allowMidtrans = gw.activeProvider === 'auto' || gw.activeProvider === 'midtrans';
    const allowBcaSnap = gw.activeProvider === 'auto' || gw.activeProvider === 'bca_snap';
    return sendJson(
      req,
      res,
      200,
      {
        products: menuRes.rows,
        tables: tablesRes.rows,
        features,
        paymentProvider: gw.activeProvider,
        midtrans: { enabled: allowMidtrans && midtrans.enabled, mode: midtrans.mode },
        bcaSnap: { enabled: allowBcaSnap && bcaSnap.enabled, mode: bcaSnap.mode },
      },
      { 'Cache-Control': 'no-store' }
    );
  }

  // --- MIDTRANS CORE API: DYNAMIC QRIS GENERATE, STATUS POLL & AUTO-LUNAS WEBHOOK ---
  if (method === 'GET' && pathname === '/api/payments/midtrans/status') {
    const gw = await loadPaymentGatewayRuntime(pool);
    const st = getMidtransPublicStatus(gw.midtransOverride);
    return sendJson(req, res, 200, { enabled: st.enabled, mode: st.mode }, { 'Cache-Control': 'no-store' });
  }

  if (method === 'POST' && pathname === '/api/payments/midtrans/qris') {
    const gw = await loadPaymentGatewayRuntime(pool);
    const st = getMidtransPublicStatus(gw.midtransOverride);
    if (!st.enabled) {
      return sendJson(req, res, 503, {
        error: 'Midtrans belum dikonfigurasi. Isi Server Key di menu Owner → Pembayaran & QRIS.',
        code: 'MIDTRANS_NOT_CONFIGURED',
      });
    }
    const body = await readBody(req);
    const amount = Math.round(Number(body.amount) || 0);
    const outletSlug = normalizeOutletSlug(body.outletSlug);
    const customerName = String(body.customerName || 'Pelanggan Semampire').trim().slice(0, 50);
    if (!Number.isFinite(amount) || amount < 100 || amount > 50000000) {
      return sendJson(req, res, 400, { error: 'Nominal QRIS tidak valid.' });
    }
    const partnerRef = `SMQR-${Date.now().toString().slice(-8)}-${crypto.randomInt(1000, 9999)}`;
    let qr;
    try {
      qr = await createMidtransDynamicQris({
        orderId: partnerRef,
        amount,
        customerName,
        outletSlug,
        expiryMinutes: 10,
        override: gw.midtransOverride,
      });
    } catch (err) {
      return sendJson(
        req,
        res,
        err?.status || 502,
        {
          error: err?.midtransMessage || err?.message || 'Gagal menghubungi Midtrans Core API.',
          code: 'MIDTRANS_UPSTREAM_ERROR',
          midtransCode: err?.midtransCode || '',
        },
        { 'Cache-Control': 'no-store' }
      );
    }
    await pool.query(
      `INSERT INTO qris_payments (partner_ref, bca_ref, outlet_slug, amount, qr_content, provider, status, meta)
       VALUES ($1, $2, $3, $4, $5, 'midtrans', 'pending', $6::jsonb)`,
      [
        qr.orderId,
        qr.transactionId,
        outletSlug,
        amount,
        qr.qrContent || qr.qrCodeUrl,
        JSON.stringify({ mode: qr.mode, validUntil: qr.validUntil, qrCodeUrl: qr.qrCodeUrl }),
      ]
    );
    return sendJson(
      req,
      res,
      201,
      {
        provider: 'midtrans',
        partnerRef: qr.orderId,
        bcaRef: qr.transactionId,
        transactionId: qr.transactionId,
        qrContent: qr.qrContent,
        qrCodeUrl: qr.qrCodeUrl,
        amount,
        validUntil: qr.validUntil,
        mode: qr.mode,
      },
      { 'Cache-Control': 'no-store' }
    );
  }

  const midtransQrisStatusMatch = pathname.match(/^\/api\/payments\/midtrans\/qris\/([A-Za-z0-9_-]{6,64})$/);
  if (method === 'GET' && midtransQrisStatusMatch) {
    const partnerRef = midtransQrisStatusMatch[1];
    const { rows } = await pool.query('SELECT * FROM qris_payments WHERE partner_ref = $1', [partnerRef]);
    const rec = rows[0];
    if (!rec) return sendJson(req, res, 404, { error: 'Referensi QRIS Midtrans tidak ditemukan.' });
    if (rec.status === 'paid') {
      return sendJson(
        req,
        res,
        200,
        {
          provider: 'midtrans',
          partnerRef: rec.partner_ref,
          bcaRef: rec.bca_ref,
          status: 'paid',
          paid: true,
          expired: false,
          paidAt: rec.paid_at,
          amount: rec.amount,
        },
        { 'Cache-Control': 'no-store' }
      );
    }

    // Active Midtrans GET /v2/{order_id}/status inquiry fallback (works even if webhook is delayed or on localhost)
    const gw = await loadPaymentGatewayRuntime(pool);
    if (getMidtransPublicStatus(gw.midtransOverride).enabled && rec.status === 'pending') {
      try {
        const q = await queryMidtransQrisStatus(rec.partner_ref, gw.midtransOverride);
        if (q.paid) {
          const { rows: updated } = await pool.query(
            `UPDATE qris_payments
             SET status = 'paid',
                 paid_at = COALESCE(paid_at, NOW()),
                 bca_ref = COALESCE(NULLIF($2, ''), bca_ref),
                 meta = meta || $3::jsonb,
                 updated_at = NOW()
             WHERE partner_ref = $1
             RETURNING *`,
            [rec.partner_ref, q.transactionId || '', JSON.stringify({ queryResult: q.raw })]
          );
          if (updated[0]?.order_id) {
            await pool.query(
              `UPDATE orders
               SET payment_paid = TRUE,
                   status = CASE WHEN status = 'new' THEN 'preparing' ELSE status END,
                   updated_at = NOW()
               WHERE id = $1`,
              [updated[0].order_id]
            );
          }
          broadcastSse('payment-paid', {
            provider: 'midtrans',
            partnerRef: rec.partner_ref,
            amount: rec.amount,
          });
          return sendJson(
            req,
            res,
            200,
            {
              provider: 'midtrans',
              partnerRef: rec.partner_ref,
              bcaRef: updated[0]?.bca_ref || rec.bca_ref,
              status: 'paid',
              paid: true,
              expired: false,
              paidAt: updated[0]?.paid_at,
              amount: rec.amount,
            },
            { 'Cache-Control': 'no-store' }
          );
        }
        if (q.expired) {
          await pool.query(
            "UPDATE qris_payments SET status = 'expired', meta = meta || $2::jsonb, updated_at = NOW() WHERE partner_ref = $1",
            [rec.partner_ref, JSON.stringify({ queryResult: q.raw })]
          );
          return sendJson(
            req,
            res,
            200,
            {
              provider: 'midtrans',
              partnerRef: rec.partner_ref,
              bcaRef: rec.bca_ref,
              status: 'expired',
              paid: false,
              expired: true,
              amount: rec.amount,
            },
            { 'Cache-Control': 'no-store' }
          );
        }
      } catch {
        // Keep status pending on transient upstream hiccup
      }
    }

    return sendJson(
      req,
      res,
      200,
      {
        provider: 'midtrans',
        partnerRef: rec.partner_ref,
        bcaRef: rec.bca_ref,
        status: rec.status,
        paid: false,
        expired: rec.status === 'expired' || rec.status === 'failed',
        amount: rec.amount,
      },
      { 'Cache-Control': 'no-store' }
    );
  }

  // Official Midtrans Payment Notification Webhook (SHA-512 signature verified)
  if (method === 'POST' && pathname === '/api/payments/midtrans/notify') {
    const gw = await loadPaymentGatewayRuntime(pool);
    const body = await readBody(req);
    const orderId = String(body.order_id || '').trim();
    const statusCode = String(body.status_code || '').trim();
    const grossAmount = String(body.gross_amount || '').trim();
    const signatureKey = String(body.signature_key || '').trim();
    const sigCheck = verifyMidtransSignature({
      orderId,
      statusCode,
      grossAmount,
      signatureKey,
      override: gw.midtransOverride,
    });
    if (!sigCheck.valid) {
      return sendJson(req, res, 403, { ok: false, error: sigCheck.reason });
    }

    const txStatus = String(body.transaction_status || '').toLowerCase();
    const fraudStatus = String(body.fraud_status || '').toLowerCase();
    const txId = String(body.transaction_id || '').trim();
    const isPaid = txStatus === 'settlement' || (txStatus === 'capture' && fraudStatus !== 'deny');
    const isExpired = ['expire', 'cancel', 'deny', 'failure'].includes(txStatus);

    if (isPaid) {
      const { rows } = await pool.query(
        `UPDATE qris_payments
         SET status = 'paid',
             paid_at = COALESCE(paid_at, NOW()),
             bca_ref = COALESCE(NULLIF($2, ''), bca_ref),
             meta = meta || $3::jsonb,
             updated_at = NOW()
         WHERE partner_ref = $1
         RETURNING *`,
        [orderId, txId, JSON.stringify({ webhook: body, verifiedBy: 'midtrans_sha512' })]
      );
      if (rows[0]?.order_id) {
        await pool.query(
          `UPDATE orders
           SET payment_paid = TRUE,
               status = CASE WHEN status = 'new' THEN 'preparing' ELSE status END,
               updated_at = NOW()
           WHERE id = $1`,
          [rows[0].order_id]
        );
      }
      broadcastSse('payment-paid', {
        provider: 'midtrans',
        partnerRef: orderId,
        amount: rows[0]?.amount || Math.round(Number(grossAmount) || 0),
      });
    } else if (isExpired) {
      await pool.query(
        `UPDATE qris_payments
         SET status = 'expired',
             meta = meta || $2::jsonb,
             updated_at = NOW()
         WHERE partner_ref = $1 AND status = 'pending'`,
        [orderId, JSON.stringify({ webhook: body })]
      );
    }
    return sendJson(req, res, 200, { ok: true, orderId, transactionStatus: txStatus });
  }

  // --- BCA OPEN API SNAP BI: QRIS MPM GENERATE, QUERY & AUTO-LUNAS WEBHOOK ---
  if (method === 'GET' && pathname === '/api/payments/bca/status') {
    const gw = await loadPaymentGatewayRuntime(pool);
    const st = getBcaSnapPublicStatus(gw.bcaSnapOverride);
    return sendJson(req, res, 200, { enabled: st.enabled, mode: st.mode }, { 'Cache-Control': 'no-store' });
  }

  if (method === 'POST' && pathname === '/api/payments/bca/qris') {
    const gw = await loadPaymentGatewayRuntime(pool);
    const st = getBcaSnapPublicStatus(gw.bcaSnapOverride);
    if (!st.enabled) {
      return sendJson(req, res, 503, {
        error: 'BCA SNAP BI belum dikonfigurasi. Isi kredensial di menu Owner → Pembayaran & QRIS.',
        code: 'BCA_SNAP_NOT_CONFIGURED',
      });
    }
    const body = await readBody(req);
    const amount = Math.round(Number(body.amount) || 0);
    const outletSlug = normalizeOutletSlug(body.outletSlug);
    if (!Number.isFinite(amount) || amount < 100 || amount > 50000000) {
      return sendJson(req, res, 400, { error: 'Nominal QRIS tidak valid.' });
    }
    // BCA SNAP BI QRIS MPM requires pure numeric partnerReferenceNo (12 digits, ISO-8583 RRN compatible)
    const partnerRef = `${Date.now().toString().slice(-8)}${crypto.randomInt(1000, 9999)}`;
    let qr;
    try {
      qr = await generateBcaDynamicQris({
        partnerReferenceNo: partnerRef,
        amount,
        validityMinutes: 10,
        outletSlug,
        override: gw.bcaSnapOverride,
      });
    } catch (err) {
      return sendJson(
        req,
        res,
        err?.status || 502,
        {
          error: err?.bcaMessage || err?.message || 'Gagal menghubungi BCA SNAP BI.',
          code: 'BCA_SNAP_UPSTREAM_ERROR',
          stage: err?.stage || 'unknown',
          bcaHttpStatus: err?.bcaHttpStatus || null,
          bcaCode: err?.bcaCode || '',
          bcaMessage: err?.bcaMessage || '',
          ...(err?.sandboxDebug ? { sandboxDebug: err.sandboxDebug } : {}),
        },
        { 'Cache-Control': 'no-store' }
      );
    }
    await pool.query(
      `INSERT INTO qris_payments (partner_ref, bca_ref, outlet_slug, amount, qr_content, provider, status, meta)
       VALUES ($1, $2, $3, $4, $5, 'bca_snap', 'pending', $6::jsonb)`,
      [
        qr.partnerReferenceNo,
        qr.referenceNo,
        outletSlug,
        amount,
        qr.qrContent,
        JSON.stringify({ mode: qr.mode, validUntil: qr.validUntil }),
      ]
    );
    return sendJson(
      req,
      res,
      201,
      {
        partnerRef: qr.partnerReferenceNo,
        bcaRef: qr.referenceNo,
        qrContent: qr.qrContent,
        amount,
        validUntil: qr.validUntil,
        mode: qr.mode,
      },
      { 'Cache-Control': 'no-store' }
    );
  }

  const bcaQrisStatusMatch = pathname.match(/^\/api\/payments\/bca\/qris\/([A-Za-z0-9_-]{6,64})$/);
  if (method === 'GET' && bcaQrisStatusMatch) {
    const partnerRef = bcaQrisStatusMatch[1];
    const { rows } = await pool.query('SELECT * FROM qris_payments WHERE partner_ref = $1', [partnerRef]);
    const rec = rows[0];
    if (!rec) return sendJson(req, res, 404, { error: 'Referensi QRIS tidak ditemukan.' });
    if (rec.status === 'paid') {
      return sendJson(
        req,
        res,
        200,
        {
          partnerRef: rec.partner_ref,
          bcaRef: rec.bca_ref,
          status: 'paid',
          paid: true,
          paidAt: rec.paid_at,
          amount: rec.amount,
        },
        { 'Cache-Control': 'no-store' }
      );
    }

    // Active SNAP Inquiry fallback when webhook has not arrived yet
    const gw = await loadPaymentGatewayRuntime(pool);
    if (getBcaSnapPublicStatus(gw.bcaSnapOverride).enabled) {
      try {
        const q = await queryBcaQrisStatus({
          originalPartnerReferenceNo: rec.partner_ref,
          originalReferenceNo: rec.bca_ref,
          override: gw.bcaSnapOverride,
        });
        if (q.paid) {
          const { rows: updated } = await pool.query(
            `UPDATE qris_payments
             SET status = 'paid', paid_at = NOW(), bca_ref = COALESCE(NULLIF($2, ''), bca_ref),
                 meta = meta || $3::jsonb, updated_at = NOW()
             WHERE partner_ref = $1
             RETURNING *`,
            [rec.partner_ref, q.referenceNo || '', JSON.stringify({ queryResult: q.raw })]
          );
          broadcastSse('payment-paid', { partnerRef: rec.partner_ref, amount: rec.amount });
          return sendJson(
            req,
            res,
            200,
            {
              partnerRef: rec.partner_ref,
              bcaRef: updated[0]?.bca_ref || rec.bca_ref,
              status: 'paid',
              paid: true,
              paidAt: updated[0]?.paid_at,
              amount: rec.amount,
            },
            { 'Cache-Control': 'no-store' }
          );
        }
      } catch {
        // Keep status pending if transient sandbox/network hiccup occurs during poll
      }
    }

    return sendJson(
      req,
      res,
      200,
      {
        partnerRef: rec.partner_ref,
        bcaRef: rec.bca_ref,
        status: rec.status,
        paid: false,
        amount: rec.amount,
      },
      { 'Cache-Control': 'no-store' }
    );
  }

  // Official BCA SNAP BI QRIS MPM Payment Notification Webhook
  if (
    method === 'POST' &&
    (pathname === '/api/v1.0/qr/qr-mpm-notify' || pathname === '/openapi/v1.0/qr/qr-mpm-notify')
  ) {
    const gw = await loadPaymentGatewayRuntime(pool);
    const rawBody = await readRawBody(req);
    const sigCheck = verifyBcaNotifySignature({
      req,
      rawBody,
      endpointPath: pathname,
      override: gw.bcaSnapOverride,
    });
    if (!sigCheck.valid) {
      return sendJson(req, res, 401, {
        responseCode: '4015200',
        responseMessage: `Unauthorized. ${sigCheck.reason}`,
      });
    }
    let body = {};
    try {
      body = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      return sendJson(req, res, 400, { responseCode: '4005200', responseMessage: 'Invalid JSON payload' });
    }
    const partnerRef = String(body.originalPartnerReferenceNo || body.partnerReferenceNo || '').trim();
    const bcaRef = String(body.originalReferenceNo || body.referenceNo || '').trim();
    const txStatus = String(body.latestTransactionStatus || '');
    const isPaid = txStatus === '00' || String(body.transactionStatusDesc || '').toLowerCase() === 'success';
    if (!partnerRef) {
      return sendJson(req, res, 400, {
        responseCode: '4005202',
        responseMessage: 'Missing Mandatory Field originalPartnerReferenceNo',
      });
    }
    if (isPaid) {
      const { rows } = await pool.query(
        `UPDATE qris_payments
         SET status = 'paid',
             paid_at = COALESCE(paid_at, NOW()),
             bca_ref = COALESCE(NULLIF($2, ''), bca_ref),
             meta = meta || $3::jsonb,
             updated_at = NOW()
         WHERE partner_ref = $1
         RETURNING *`,
        [partnerRef, bcaRef, JSON.stringify({ webhook: body, verifiedBy: sigCheck.method })]
      );
      if (rows[0]?.order_id) {
        await pool.query(
          "UPDATE orders SET payment_paid = TRUE, updated_at = NOW() WHERE id = $1",
          [rows[0].order_id]
        );
      }
      broadcastSse('payment-paid', { partnerRef, bcaRef, amount: rows[0]?.amount || null });
    }
    return sendJson(req, res, 200, {
      responseCode: '2005200',
      responseMessage: 'Successful',
    });
  }

  if (method === 'GET' && pathname === '/api/public/menu') {
    const { rows } = await pool.query(
      'SELECT product_id, slug, name, category_slug, price, description, image_url, stock_qty, is_available FROM product_catalog ORDER BY name ASC'
    );
    return sendJson(
      req,
      res,
      200,
      { products: rows },
      { 'Cache-Control': 'no-store' }
    );
  }

  if (method === 'GET' && pathname === '/api/public/tables') {
    const { rows } = await pool.query(
      'SELECT table_number AS number, area FROM cafe_tables WHERE active = TRUE ORDER BY table_number ASC'
    );
    return sendJson(
      req,
      res,
      200,
      { tables: rows },
      { 'Cache-Control': 'no-store' }
    );
  }

  // --- ISOLATED CUSTOMER MEMBER AUTH & ORDER HISTORY (/api/customer/*) ---
  if (method === 'GET' && pathname === '/api/customer/me') {
    const [cust, features] = await Promise.all([getSessionCustomer(req), getFeatureFlags(pool)]);
    if (!cust) {
      return sendJson(req, res, 200, { customer: null, features }, { 'Cache-Control': 'no-store' });
    }
    const { rows: cntRows } = await pool.query(
      "SELECT COUNT(*)::int AS cnt FROM orders WHERE customer_id = $1 AND status NOT IN ('voided', 'refunded')",
      [cust.id]
    );
    return sendJson(
      req,
      res,
      200,
      {
        customer: {
          id: cust.id,
          phone: cust.phone,
          name: cust.name,
          points: cust.points,
          totalOrders: cntRows[0]?.cnt || 0,
        },
        features,
      },
      { 'Cache-Control': 'no-store' }
    );
  }

  if (method === 'POST' && pathname === '/api/customer/register') {
    const body = await readBody(req);
    const phone = normalizePhone(body.phone);
    const name = String(body.name || '').trim().slice(0, 60);
    const pin = String(body.pin || '').trim();
    if (phone.length < 9 || !name || !/^\d{4,6}$/.test(pin)) {
      return sendJson(req, res, 400, {
        error: 'Masukkan No. WhatsApp (min 9 digit), Nama, dan PIN 4–6 digit.',
      });
    }
    const { rows: dup } = await pool.query('SELECT id FROM customers WHERE phone = $1', [phone]);
    if (dup[0]) {
      return sendJson(req, res, 409, {
        error: 'Nomor WhatsApp ini sudah terdaftar. Silakan masuk menggunakan PIN Anda.',
      });
    }
    const { rows } = await pool.query(
      'INSERT INTO customers (phone, name, pin_hash) VALUES ($1, $2, $3) RETURNING id, phone, name, points',
      [phone, name, hashPin(pin)]
    );
    const cust = rows[0];
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + CUSTOMER_SESSION_TTL_MS);
    await pool.query(
      'INSERT INTO customer_sessions (token, customer_id, expires_at) VALUES ($1, $2, $3)',
      [token, cust.id, expiresAt]
    );
    const cookie = buildCookie(req, CUSTOMER_COOKIE, token, Math.floor(CUSTOMER_SESSION_TTL_MS / 1000));
    return sendJson(
      req,
      res,
      201,
      { customer: { id: cust.id, phone: cust.phone, name: cust.name, points: cust.points, totalOrders: 0 } },
      { 'Set-Cookie': cookie }
    );
  }

  if (method === 'POST' && pathname === '/api/customer/login') {
    const body = await readBody(req);
    const phone = normalizePhone(body.phone);
    const pin = String(body.pin || '').trim();
    if (phone.length < 9 || !pin) {
      return sendJson(req, res, 400, { error: 'Nomor WhatsApp dan PIN wajib diisi.' });
    }
    const { rows } = await pool.query(
      'SELECT id, phone, name, points, pin_hash FROM customers WHERE phone = $1',
      [phone]
    );
    const cust = rows[0];
    if (!cust || !verifyPin(pin, cust.pin_hash)) {
      return sendJson(req, res, 401, { error: 'Nomor WhatsApp atau PIN salah.' });
    }
    const token = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + CUSTOMER_SESSION_TTL_MS);
    await pool.query(
      'INSERT INTO customer_sessions (token, customer_id, expires_at) VALUES ($1, $2, $3)',
      [token, cust.id, expiresAt]
    );
    const { rows: cntRows } = await pool.query(
      "SELECT COUNT(*)::int AS cnt FROM orders WHERE customer_id = $1 AND status NOT IN ('voided', 'refunded')",
      [cust.id]
    );
    const cookie = buildCookie(req, CUSTOMER_COOKIE, token, Math.floor(CUSTOMER_SESSION_TTL_MS / 1000));
    return sendJson(
      req,
      res,
      200,
      {
        customer: {
          id: cust.id,
          phone: cust.phone,
          name: cust.name,
          points: cust.points,
          totalOrders: cntRows[0]?.cnt || 0,
        },
      },
      { 'Set-Cookie': cookie }
    );
  }

  if (method === 'POST' && pathname === '/api/customer/logout') {
    const cookies = parseCookies(req);
    if (cookies[CUSTOMER_COOKIE]) {
      await pool.query('DELETE FROM customer_sessions WHERE token = $1', [cookies[CUSTOMER_COOKIE]]);
    }
    return sendJson(
      req,
      res,
      200,
      { ok: true },
      { 'Set-Cookie': buildCookie(req, CUSTOMER_COOKIE, '', 0) }
    );
  }

  if (method === 'GET' && pathname === '/api/customer/orders') {
    const cust = await getSessionCustomer(req);
    if (!cust) return sendJson(req, res, 401, { error: 'Silakan masuk sebagai member terlebih dahulu.' });
    const { rows: oRows } = await pool.query(
      'SELECT * FROM orders WHERE customer_id = $1 ORDER BY created_at DESC LIMIT 50',
      [cust.id]
    );
    const orderIds = oRows.map((o) => o.id);
    const itemsByOrder = new Map();
    if (orderIds.length > 0) {
      const { rows: iRows } = await pool.query(
        'SELECT * FROM order_items WHERE order_id = ANY($1::text[]) ORDER BY id ASC',
        [orderIds]
      );
      for (const it of iRows) {
        if (!itemsByOrder.has(it.order_id)) itemsByOrder.set(it.order_id, []);
        itemsByOrder.get(it.order_id).push(it);
      }
    }
    return sendJson(req, res, 200, {
      orders: oRows.map((o) => formatOrderRow(o, itemsByOrder.get(o.id) || [], false)),
    });
  }

  if (method === 'POST' && pathname === '/api/public/orders') {
    const body = await readBody(req);
    const requestedMethod = String(body?.payment?.method || '').trim().toLowerCase();
    if (requestedMethod !== 'qris') {
      return sendJson(req, res, 400, {
        error: 'Pesanan dari aplikasi pelanggan wajib dibayar via QRIS. Untuk pembayaran tunai atau kartu, silakan pesan langsung di kasir.',
      });
    }
    const cust = await getSessionCustomer(req);
    const idempotencyKey = String(body.idempotencyKey || req.headers['idempotency-key'] || '').trim().slice(0, 80);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { orderRow, itemRows, deduplicated } = await createOrderTx(client, {
        source: 'table',
        outletSlug: body.outletSlug || '',
        tableNumber: body.orderType === 'takeaway' ? '' : body.tableNumber,
        orderType: body.orderType === 'takeaway' ? 'takeaway' : 'dine-in',
        customerName: body.customerName || cust?.name || '',
        customerId: cust?.id || null,
        idempotencyKey,
        items: body.items,
        discountInput: 0,
        taxEnabled: true,
        payment: body.payment,
        cashierUserId: null,
      });
      await client.query('COMMIT');
      const formatted = formatOrderRow(orderRow, itemRows, false);
      if (!deduplicated) {
        broadcastSse('new-table-order', {
          orderId: formatted.id,
          outletSlug: formatted.outletSlug,
          tableNumber: formatted.tableNumber,
          orderNumber: formatted.orderNumber,
        });
      }
      return sendJson(req, res, deduplicated ? 200 : 201, { order: formatted, deduplicated: Boolean(deduplicated) });
    } catch (err) {
      await client.query('ROLLBACK');
      // Concurrent identical double-tap race on unique idempotency_key -> return existing order cleanly
      if (err?.code === '23505' && idempotencyKey) {
        const { rows: existing } = await pool.query('SELECT * FROM orders WHERE idempotency_key = $1', [idempotencyKey]);
        if (existing[0]) {
          const { rows: existingItems } = await pool.query(
            'SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC',
            [existing[0].id]
          );
          return sendJson(req, res, 200, {
            order: formatOrderRow(existing[0], existingItems, false),
            deduplicated: true,
          });
        }
      }
      throw err;
    } finally {
      client.release();
    }
  }

  if (method === 'GET' && pathname === '/api/public/orders/batch') {
    const rawIds = String(searchParams.get('ids') || '');
    const ids = rawIds
      .split(',')
      .map((s) => s.trim())
      .filter((s) => /^[a-zA-Z0-9-]{8,64}$/.test(s))
      .slice(0, 30);
    if (ids.length === 0) return sendJson(req, res, 200, { orders: [] });
    const { rows: oRows } = await pool.query(
      'SELECT * FROM orders WHERE id = ANY($1::text[]) ORDER BY created_at DESC',
      [ids]
    );
    const orderIds = oRows.map((o) => o.id);
    const itemsByOrder = new Map();
    if (orderIds.length > 0) {
      const { rows: iRows } = await pool.query(
        'SELECT * FROM order_items WHERE order_id = ANY($1::text[]) ORDER BY id ASC',
        [orderIds]
      );
      for (const it of iRows) {
        if (!itemsByOrder.has(it.order_id)) itemsByOrder.set(it.order_id, []);
        itemsByOrder.get(it.order_id).push(it);
      }
    }
    return sendJson(req, res, 200, {
      orders: oRows.map((o) => formatOrderRow(o, itemsByOrder.get(o.id) || [], false)),
    });
  }

  const googleReviewsMatch = pathname.match(/^\/api\/public\/google-reviews\/([^/]+)$/);
  if (method === 'GET' && googleReviewsMatch) {
    const slug = decodeURIComponent(googleReviewsMatch[1]);
    if (!OUTLET_PLACES[slug]) {
      return sendJson(req, res, 404, { error: 'Outlet tidak ditemukan.' });
    }
    try {
      const payload = await fetchGooglePlaceReviews(slug);
      return sendJson(req, res, 200, payload);
    } catch (err) {
      return sendJson(req, res, 200, {
        connected: false,
        reason: 'fetch_error',
        error: err.message,
        reviews: [],
      });
    }
  }

  const publicOrderCancelMatch = pathname.match(/^\/api\/public\/orders\/([^/]+)\/cancel-pending$/);
  if (method === 'POST' && publicOrderCancelMatch) {
    const orderId = decodeURIComponent(publicOrderCancelMatch[1]);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: oRows } = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
      const cur = oRows[0];
      if (!cur) {
        await client.query('ROLLBACK');
        return sendJson(req, res, 404, { error: 'Pesanan tidak ditemukan.' });
      }
      if (cur.payment_paid) {
        const { rows: iRows } = await client.query(
          'SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC',
          [orderId]
        );
        await client.query('ROLLBACK');
        return sendJson(req, res, 200, {
          ok: false,
          alreadyPaid: true,
          order: formatOrderRow(cur, iRows, false),
        });
      }
      if (cur.source !== 'table' || cur.payment_method !== 'qris' || cur.status !== 'new') {
        await client.query('ROLLBACK');
        return sendJson(req, res, 409, { error: 'Pesanan tidak dapat dibatalkan otomatis.' });
      }
      await applyOrderVoidTx(client, orderId, {
        nextStatus: 'voided',
        reason: 'Dibatalkan pelanggan sebelum pembayaran QRIS selesai',
        approverId: null,
      });
      await client.query('COMMIT');
      broadcastSse('orders-updated', { orderId, status: 'voided' });
      return sendJson(req, res, 200, { ok: true, cancelled: true });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  const publicOrderMatch = pathname.match(/^\/api\/public\/orders\/([^/]+)$/);
  if (method === 'GET' && publicOrderMatch) {
    const orderId = decodeURIComponent(publicOrderMatch[1]);
    const { rows: oRows } = await pool.query('SELECT * FROM orders WHERE id = $1', [orderId]);
    if (!oRows[0]) return sendJson(req, res, 404, { error: 'Pesanan tidak ditemukan.' });
    const { rows: iRows } = await pool.query('SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC', [orderId]);
    return sendJson(req, res, 200, { order: formatOrderRow(oRows[0], iRows, false) });
  }

  // --- AUTHENTICATED POS & BACKOFFICE ROUTES ---
  const user = await getSessionUser(req);

  // Real-time SSE stream for Kasir / Manager / Owner (on Vercel Serverless, return 204 so client uses fast polling)
  if (method === 'GET' && pathname === '/api/events') {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    if (process.env.VERCEL === '1') {
      res.writeHead(204, { 'Cache-Control': 'no-store', ...getCorsHeaders(req) });
      return res.end();
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      ...getCorsHeaders(req),
    });
    res.write(`event: connected\ndata: ${JSON.stringify({ role: user.role })}\n\n`);
    sseClients.add(res);
    const keepAlive = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        clearInterval(keepAlive);
      }
    }, 25000);
    req.on('close', () => {
      clearInterval(keepAlive);
      sseClients.delete(res);
    });
    return;
  }

  // Products catalog (includes HPP & HPP mode only for owner)
  if (method === 'GET' && pathname === '/api/products') {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const isOwner = user.role === 'owner';
    const cols = isOwner
      ? 'product_id, slug, name, category_slug, price, hpp, hpp_mode, description, image_url, stock_qty, is_available, updated_at'
      : 'product_id, slug, name, category_slug, price, description, image_url, stock_qty, is_available, updated_at';
    const { rows } = await pool.query(`SELECT ${cols} FROM product_catalog ORDER BY name ASC`);
    const enriched = await attachRecipeSummaries(rows, isOwner);
    return sendJson(req, res, 200, { products: enriched });
  }

  // Product BOM recipe detail (Manager sees ingredients & qty; Owner also sees unit_cost & recipeHpp)
  const recipeDetailMatch = pathname.match(/^\/api\/products\/(\d+)\/recipe$/);
  if (method === 'GET' && recipeDetailMatch) {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const pid = Number(recipeDetailMatch[1]);
    const isOwner = user.role === 'owner';
    const { rows: prodRows } = await pool.query(
      'SELECT product_id, hpp, hpp_mode FROM product_catalog WHERE product_id = $1',
      [pid]
    );
    if (!prodRows[0]) return sendJson(req, res, 404, { error: 'Menu tidak ditemukan.' });
    const { rows: items } = await pool.query(
      `SELECT r.ingredient_id, r.qty, i.sku, i.name, i.unit, i.category, i.unit_cost
       FROM product_recipes r
       JOIN ingredients i ON i.id = r.ingredient_id
       WHERE r.product_id = $1
       ORDER BY i.category ASC, i.name ASC`,
      [pid]
    );
    const formatted = items.map((r) => {
      const qty = Number(r.qty);
      const base = {
        ingredientId: r.ingredient_id,
        sku: r.sku,
        name: r.name,
        unit: r.unit,
        category: r.category,
        qty,
      };
      if (isOwner) {
        const unitCost = Number(r.unit_cost || 0);
        base.unitCost = unitCost;
        base.lineCost = Math.round(qty * unitCost);
      }
      return base;
    });
    const recipeHpp = isOwner
      ? Math.round(items.reduce((acc, r) => acc + Number(r.qty) * Number(r.unit_cost || 0), 0))
      : undefined;
    return sendJson(req, res, 200, {
      productId: pid,
      ...(isOwner ? { hppMode: prodRows[0].hpp_mode || 'manual', recipeHpp, hpp: prodRows[0].hpp } : {}),
      items: formatted,
    });
  }

  // --- ADMIN CMS ROUTES (Manager + Owner Only) ---
  if (method === 'GET' && pathname === '/api/admin/overview') {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const isOwner = user.role === 'owner';
    const [settings, prodRes, inqRes, revRes, ingRes, apprCountRes, staffTabRes] = await Promise.all([
      loadCmsSettingsMap(),
      pool.query(
        isOwner
          ? 'SELECT product_id, slug, name, category_slug, price, hpp, hpp_mode, description, image_url, stock_qty, is_available, updated_at FROM product_catalog ORDER BY product_id ASC'
          : 'SELECT product_id, slug, name, category_slug, price, description, image_url, stock_qty, is_available, updated_at FROM product_catalog ORDER BY product_id ASC'
      ),
      pool.query('SELECT * FROM contact_inquiries ORDER BY created_at DESC LIMIT 100'),
      pool.query(
        "SELECT COUNT(*)::int AS orders_today, COALESCE(SUM(total), 0)::int AS revenue_today FROM orders WHERE payment_paid = TRUE AND status NOT IN ('voided', 'refunded', 'open_bill') AND created_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'"
      ),
      pool.query('SELECT * FROM ingredients ORDER BY category ASC, name ASC'),
      isOwner
        ? pool.query("SELECT COUNT(*)::int AS cnt FROM approval_requests WHERE status = 'pending'")
        : pool.query(
            "SELECT COUNT(*)::int AS cnt FROM approval_requests WHERE status = 'pending' AND requested_by = $1",
            [user.id]
          ),
      pool.query(
        "SELECT COUNT(*)::int AS cnt, COALESCE(SUM(total), 0)::int AS total FROM orders WHERE payment_method = 'staff_tab' AND payment_paid = FALSE AND status NOT IN ('voided', 'refunded', 'open_bill')"
      ),
    ]);
    const [enrichedProducts, gw] = await Promise.all([
      attachRecipeSummaries(prodRes.rows, isOwner),
      loadPaymentGatewayRuntime(pool),
    ]);
    const mtCfg = getMidtransConfig(gw.midtransOverride);
    const bcaCfg = getBcaSnapConfig(gw.bcaSnapOverride);
    const mtPub = getMidtransPublicStatus(gw.midtransOverride);
    const bcaPub = getBcaSnapPublicStatus(gw.bcaSnapOverride);
    return sendJson(req, res, 200, {
      landing: settings.landing,
      outlets: settings.outlets,
      journal: settings.journal,
      features: settings.features,
      products: enrichedProducts,
      ingredients: ingRes.rows.map((i) => sanitizeIngredientRow(i, isOwner)),
      inquiries: inqRes.rows,
      emailDelivery: getMailerStatus(),
      paymentGateways: isOwner ? sanitizePaymentVaultForOwner(gw, mtCfg, bcaCfg) : null,
      midtransStatus: isOwner ? mtPub : { enabled: mtPub.enabled, mode: mtPub.mode },
      bcaSnapStatus: isOwner ? bcaPub : { enabled: bcaPub.enabled, mode: bcaPub.mode },
      stats: {
        ordersToday: revRes.rows[0]?.orders_today || 0,
        revenueToday: isOwner ? revRes.rows[0]?.revenue_today || 0 : null,
        newInquiries: inqRes.rows.filter((i) => i.status === 'new').length,
        pendingApprovals: apprCountRes.rows[0]?.cnt || 0,
        unpaidStaffTabCount: staffTabRes.rows[0]?.cnt || 0,
        unpaidStaffTabTotal: staffTabRes.rows[0]?.total || 0,
        activeProducts: prodRes.rows.filter((p) => p.is_available).length,
        totalProducts: prodRes.rows.length,
        totalOutlets: Array.isArray(settings.outlets) ? settings.outlets.length : 0,
        totalJournal: Array.isArray(settings.journal) ? settings.journal.length : 0,
      },
    });
  }

  // --- OWNER-ONLY ENCRYPTED PAYMENT GATEWAY VAULT (Midtrans & BCA SNAP) ---
  if (method === 'GET' && pathname === '/api/admin/payment-gateways') {
    if (!requireRole(user, ['owner'], req, res)) return;
    const gw = await loadPaymentGatewayRuntime(pool, { bypassCache: true });
    const mtCfg = getMidtransConfig(gw.midtransOverride);
    const bcaCfg = getBcaSnapConfig(gw.bcaSnapOverride);
    return sendJson(req, res, 200, {
      paymentGateways: sanitizePaymentVaultForOwner(gw, mtCfg, bcaCfg),
    });
  }

  if (method === 'PUT' && pathname === '/api/admin/payment-gateways') {
    if (!requireRole(user, ['owner'], req, res)) return;
    const body = await readBody(req);
    const gw = await savePaymentVault(pool, body || {}, user.id);
    const mtCfg = getMidtransConfig(gw.midtransOverride);
    const bcaCfg = getBcaSnapConfig(gw.bcaSnapOverride);
    broadcastSse('cms-updated', { key: 'payment_gateways' });
    return sendJson(req, res, 200, {
      ok: true,
      paymentGateways: sanitizePaymentVaultForOwner(gw, mtCfg, bcaCfg),
    });
  }

  if (method === 'POST' && pathname === '/api/admin/payment-gateways/test') {
    if (!requireRole(user, ['owner'], req, res)) return;
    const body = await readBody(req);
    const provider = body?.provider === 'bca_snap' ? 'bca_snap' : 'midtrans';
    const gw = await loadPaymentGatewayRuntime(pool, { bypassCache: true });
    const result =
      provider === 'bca_snap'
        ? await testBcaSnapConnection(gw.bcaSnapOverride)
        : await testMidtransConnection(gw.midtransOverride);
    return sendJson(req, res, 200, { provider, ...result });
  }

  const adminSettingsMatch = pathname.match(/^\/api\/admin\/settings\/(landing|outlets|journal|features)$/);
  if (method === 'PUT' && adminSettingsMatch) {
    const key = adminSettingsMatch[1];
    if (key === 'features') {
      if (!requireRole(user, ['owner'], req, res)) return;
    } else if (!requireRole(user, ['manager', 'owner'], req, res)) {
      return;
    }
    const body = await readBody(req);
    if (!body || typeof body.value !== 'object' || body.value === null) {
      return sendJson(req, res, 400, { error: 'Nilai pengaturan tidak valid.' });
    }
    if ((key === 'outlets' || key === 'journal') && !Array.isArray(body.value)) {
      return sendJson(req, res, 400, { error: `Data ${key} harus berupa daftar.` });
    }
    let valueToSave = body.value;
    if (key === 'features') {
      const prevFeatures = await getFeatureFlags(pool);
      const qrisBlokM =
        body.value.qrisStaticBlokM !== undefined
          ? String(body.value.qrisStaticBlokM || '').replace(/[\r\n\t]+/g, '').trim().slice(0, 600)
          : prevFeatures.qrisStaticBlokM;
      const qrisSubud =
        body.value.qrisStaticSubud !== undefined
          ? String(body.value.qrisStaticSubud || '').replace(/[\r\n\t]+/g, '').trim().slice(0, 600)
          : prevFeatures.qrisStaticSubud;
      if (qrisBlokM) {
        const chk = parseQrisPayload(qrisBlokM);
        if (!chk.valid) {
          return sendJson(req, res, 400, { error: `QRIS Utama / Blok M tidak valid: ${chk.error}` });
        }
      }
      if (qrisSubud) {
        const chk = parseQrisPayload(qrisSubud);
        if (!chk.valid) {
          return sendJson(req, res, 400, { error: `QRIS Wisma Subud tidak valid: ${chk.error}` });
        }
      }
      valueToSave = {
        loyaltyPointsEnabled:
          body.value.loyaltyPointsEnabled !== undefined
            ? body.value.loyaltyPointsEnabled !== false
            : prevFeatures.loyaltyPointsEnabled,
        pointsPerAmount:
          body.value.pointsPerAmount !== undefined
            ? Math.max(1000, Math.round(Number(body.value.pointsPerAmount) || 10000))
            : prevFeatures.pointsPerAmount,
        pointsRewardTarget:
          body.value.pointsRewardTarget !== undefined
            ? Math.min(500, Math.max(1, Math.round(Number(body.value.pointsRewardTarget) || 10)))
            : prevFeatures.pointsRewardTarget,
        pointsRewardLabel:
          body.value.pointsRewardLabel !== undefined
            ? String(body.value.pointsRewardLabel || '').trim().slice(0, 60) || '1 Minuman Gratis'
            : prevFeatures.pointsRewardLabel,
        qrisStaticBlokM: qrisBlokM,
        qrisStaticSubud: qrisSubud,
        branchServiceModes:
          body.value.branchServiceModes !== undefined
            ? normalizeBranchServiceModes({
                ...prevFeatures.branchServiceModes,
                ...body.value.branchServiceModes,
              })
            : prevFeatures.branchServiceModes,
      };
    }
    await pool.query(
      `INSERT INTO site_settings (key, value, updated_by, updated_at)
       VALUES ($1, $2::jsonb, $3, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
      [key, JSON.stringify(valueToSave), user.id]
    );
    broadcastSse('cms-updated', { key });
    return sendJson(req, res, 200, { ok: true, key, value: valueToSave });
  }

  // --- OWNER LOYALTY MEMBER & POINTS MANAGEMENT ---
  if (method === 'GET' && pathname === '/api/admin/customers') {
    if (!requireRole(user, ['owner'], req, res)) return;
    const { rows } = await pool.query(
      `SELECT c.id, c.name, c.phone, c.points, c.created_at,
              COUNT(o.id) FILTER (WHERE o.payment_paid = TRUE AND o.status NOT IN ('voided', 'refunded'))::int AS order_count,
              COALESCE(SUM(o.total) FILTER (WHERE o.payment_paid = TRUE AND o.status NOT IN ('voided', 'refunded')), 0)::int AS total_spent
       FROM customers c
       LEFT JOIN orders o ON o.customer_id = c.id
       GROUP BY c.id
       ORDER BY c.points DESC, c.created_at DESC
       LIMIT 200`
    );
    const totalPoints = rows.reduce((s, r) => s + (Number(r.points) || 0), 0);
    return sendJson(req, res, 200, {
      summary: { totalMembers: rows.length, totalPoints },
      customers: rows.map((r) => ({
        id: r.id,
        name: r.name,
        phone: r.phone,
        points: Number(r.points) || 0,
        orderCount: Number(r.order_count) || 0,
        totalSpent: Number(r.total_spent) || 0,
        createdAt: r.created_at,
      })),
    });
  }

  const custPointsMatch = pathname.match(/^\/api\/admin\/customers\/(\d+)\/points$/);
  if (method === 'POST' && custPointsMatch) {
    if (!requireRole(user, ['owner'], req, res)) return;
    const custId = Number(custPointsMatch[1]);
    const body = await readBody(req);
    const delta = Math.round(Number(body.delta));
    if (!Number.isFinite(delta) || delta === 0 || Math.abs(delta) > 10000) {
      return sendJson(req, res, 400, { error: 'Jumlah perubahan poin tidak valid.' });
    }
    const { rows: exists } = await pool.query('SELECT id, name, phone, points FROM customers WHERE id = $1', [custId]);
    if (!exists[0]) return sendJson(req, res, 404, { error: 'Member tidak ditemukan.' });
    const { rows: updated } = await pool.query(
      'UPDATE customers SET points = points + $1 WHERE id = $2 AND points + $1 >= 0 RETURNING id, name, phone, points',
      [delta, custId]
    );
    if (!updated[0]) {
      return sendJson(req, res, 400, {
        error: `Saldo poin ${exists[0].name} (${exists[0].points} poin) tidak mencukupi.`,
      });
    }
    return sendJson(req, res, 200, {
      ok: true,
      customer: {
        id: updated[0].id,
        name: updated[0].name,
        phone: updated[0].phone,
        points: Number(updated[0].points) || 0,
      },
    });
  }

  if (method === 'POST' && pathname === '/api/admin/products') {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const isOwner = user.role === 'owner';
    const body = await readBody(req);
    const name = String(body.name || '').trim().slice(0, 100);
    const categorySlug = ['coffee', 'non-coffee', 'pastry'].includes(body.categorySlug)
      ? body.categorySlug
      : 'coffee';
    const price = Math.max(0, Math.round(Number(body.price) || 0));
    const description = String(body.description || '').trim().slice(0, 400);
    const imageUrl = String(body.imageUrl || '/images/menu-kopi-susu.jpg').trim().slice(0, 300);
    const stockQty =
      body.stockQty === null || body.stockQty === '' || body.stockQty === undefined
        ? null
        : Math.max(0, Math.floor(Number(body.stockQty)));
    const isAvailable = body.isAvailable !== false;
    const hasRecipeField = Array.isArray(body.recipe);
    const recipeItems = hasRecipeField ? normalizeRecipeItems(body.recipe) : [];
    if (!name || price <= 0) {
      return sendJson(req, res, 400, { error: 'Nama menu dan harga (> 0) wajib diisi.' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: maxRows } = await client.query(
        'SELECT COALESCE(MAX(product_id), 1020)::int AS max_id FROM product_catalog'
      );
      const nextId = maxRows[0].max_id + 1;
      const slug = `${slugifyText(name)}-${nextId}`;
      let hpp =
        isOwner && body.hpp !== undefined && body.hpp !== ''
          ? Math.max(0, Math.round(Number(body.hpp) || 0))
          : Math.round(price * 0.4);
      let hppMode = 'manual';

      await client.query(
        `INSERT INTO product_catalog (product_id, slug, name, category_slug, price, hpp, hpp_mode, description, image_url, stock_qty, is_available)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [nextId, slug, name, categorySlug, price, hpp, hppMode, description, imageUrl, stockQty, isAvailable]
      );

      let recipeSummary = { count: 0, recipeHpp: 0 };
      if (recipeItems.length > 0) {
        recipeSummary = await saveProductRecipeTx(client, nextId, recipeItems);
        const wantsRecipeHpp = isOwner ? body.hppMode !== 'manual' : true;
        if (wantsRecipeHpp) {
          hpp = recipeSummary.recipeHpp;
          hppMode = 'recipe';
          await client.query(
            'UPDATE product_catalog SET hpp = $1, hpp_mode = $2, updated_at = NOW() WHERE product_id = $3',
            [hpp, hppMode, nextId]
          );
        }
      }

      const { rows } = await client.query('SELECT * FROM product_catalog WHERE product_id = $1', [nextId]);
      await client.query('COMMIT');
      broadcastSse('catalog-updated', { productId: nextId });
      const createdProduct = {
        ...rows[0],
        recipe_count: recipeSummary.count,
        ...(isOwner ? { recipe_hpp: recipeSummary.recipeHpp } : {}),
      };
      if (!isOwner) {
        delete createdProduct.hpp;
        delete createdProduct.hpp_mode;
      }
      return sendJson(req, res, 201, { product: createdProduct });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  const adminProdMatch = pathname.match(/^\/api\/admin\/products\/(\d+)$/);
  if (method === 'PATCH' && adminProdMatch) {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const isOwner = user.role === 'owner';
    const pid = Number(adminProdMatch[1]);
    const body = await readBody(req);

    // Manager edits require Owner approval before mutating product catalog
    if (!isOwner) {
      const { rows: existingRows } = await pool.query(
        'SELECT product_id, name, category_slug, price, description, image_url, stock_qty, is_available FROM product_catalog WHERE product_id = $1',
        [pid]
      );
      const cur = existingRows[0];
      if (!cur) return sendJson(req, res, 404, { error: 'Menu tidak ditemukan.' });
      const reqName = body.name !== undefined ? String(body.name).trim().slice(0, 100) : cur.name;
      const reqPrice = body.price !== undefined ? Math.max(0, Math.round(Number(body.price) || 0)) : cur.price;
      if (!reqName || reqPrice <= 0) {
        return sendJson(req, res, 400, { error: 'Nama menu dan harga (> 0) wajib valid.' });
      }
      const { rows: curRecipeRows } = await pool.query(
        'SELECT COUNT(*)::int AS cnt FROM product_recipes WHERE product_id = $1',
        [pid]
      );
      const cleanPayload = {
        name: reqName,
        categorySlug: ['coffee', 'non-coffee', 'pastry'].includes(body.categorySlug)
          ? body.categorySlug
          : cur.category_slug,
        price: reqPrice,
        description: body.description !== undefined ? String(body.description).trim().slice(0, 400) : cur.description,
        imageUrl: body.imageUrl !== undefined ? String(body.imageUrl).trim().slice(0, 300) : cur.image_url,
        stockQty:
          body.stockQty === undefined
            ? cur.stock_qty
            : body.stockQty === null || body.stockQty === ''
              ? null
              : Math.max(0, Math.floor(Number(body.stockQty))),
        isAvailable: typeof body.isAvailable === 'boolean' ? body.isAvailable : cur.is_available,
        ...(Array.isArray(body.recipe) ? { recipe: normalizeRecipeItems(body.recipe) } : {}),
      };
      const beforeSnapshot = {
        name: cur.name,
        categorySlug: cur.category_slug,
        price: cur.price,
        description: cur.description,
        stockQty: cur.stock_qty,
        isAvailable: cur.is_available,
        recipeCount: curRecipeRows[0]?.cnt || 0,
      };
      const reason = String(body.approvalReason || 'Pengajuan perubahan detail menu & resep').trim().slice(0, 180);
      const { rows: apprRows } = await pool.query(
        `INSERT INTO approval_requests (
           action_type, target_id, target_label, outlet_slug, payload, before_snapshot, reason,
           status, requested_by, requested_by_name, requested_by_role
         )
         VALUES ('product_edit', $1, $2, 'all', $3::jsonb, $4::jsonb, $5, 'pending', $6, $7, $8)
         RETURNING *`,
        [
          String(pid),
          cur.name,
          JSON.stringify(cleanPayload),
          JSON.stringify(beforeSnapshot),
          reason,
          user.id,
          user.display_name || user.username,
          user.role,
        ]
      );
      broadcastSse('approvals-updated', { approvalId: apprRows[0].id, actionType: 'product_edit' });
      return sendJson(req, res, 202, {
        pendingApproval: true,
        approval: formatApprovalRow(apprRows[0], false),
        message: `Perubahan menu "${cur.name}" diajukan dan menunggu persetujuan Owner.`,
      });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const updatedProduct = await applyProductEditTx(client, pid, body, true);
      await client.query('COMMIT');
      broadcastSse('catalog-updated', { productId: pid });
      return sendJson(req, res, 200, { product: updatedProduct });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  if (method === 'DELETE' && adminProdMatch) {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const pid = Number(adminProdMatch[1]);

    if (user.role !== 'owner') {
      const { rows: existing } = await pool.query(
        'SELECT product_id, name, category_slug, price FROM product_catalog WHERE product_id = $1',
        [pid]
      );
      const cur = existing[0];
      if (!cur) return sendJson(req, res, 404, { error: 'Menu tidak ditemukan.' });
      const { rows: dup } = await pool.query(
        "SELECT id FROM approval_requests WHERE action_type = 'product_delete' AND target_id = $1 AND status = 'pending'",
        [String(pid)]
      );
      if (dup[0]) {
        return sendJson(req, res, 409, { error: `Permintaan hapus menu "${cur.name}" sudah menunggu persetujuan Owner.` });
      }
      const { rows: apprRows } = await pool.query(
        `INSERT INTO approval_requests (
           action_type, target_id, target_label, outlet_slug, payload, before_snapshot, reason,
           status, requested_by, requested_by_name, requested_by_role
         )
         VALUES ('product_delete', $1, $2, 'all', '{}'::jsonb, $3::jsonb, $4, 'pending', $5, $6, $7)
         RETURNING *`,
        [
          String(pid),
          cur.name,
          JSON.stringify({ name: cur.name, categorySlug: cur.category_slug, price: cur.price }),
          'Pengajuan hapus menu dari katalog',
          user.id,
          user.display_name || user.username,
          user.role,
        ]
      );
      broadcastSse('approvals-updated', { approvalId: apprRows[0].id, actionType: 'product_delete' });
      return sendJson(req, res, 202, {
        pendingApproval: true,
        approval: formatApprovalRow(apprRows[0], false),
        message: `Permintaan hapus menu "${cur.name}" dikirim ke Owner untuk disetujui.`,
      });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await applyProductDeleteTx(client, pid);
      await client.query('COMMIT');
      broadcastSse('catalog-updated', { productId: pid });
      return sendJson(req, res, 200, { ok: true });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  if (method === 'POST' && pathname === '/api/admin/upload-image') {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const body = await readBody(req, MAX_UPLOAD_BODY_BYTES);
    const dataUrl = String(body.dataUrl || '');
    const m = dataUrl.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/);
    if (!m) {
      return sendJson(req, res, 400, {
        error: 'Format gambar harus JPG, PNG, atau WebP.',
      });
    }
    const mime = m[1];
    const ext = EXT_BY_MIME[mime];
    const buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
    if (buf.length === 0 || buf.length > MAX_UPLOAD_DECODED_BYTES) {
      return sendJson(req, res, 400, { error: 'Ukuran gambar maksimal 5 MB.' });
    }
    const filename = `semampire-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
    // Store permanently in PostgreSQL (works on Vercel Serverless read-only filesystem & Neon)
    await pool.query(
      'INSERT INTO uploaded_assets (filename, mime, data) VALUES ($1, $2, $3) ON CONFLICT (filename) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data',
      [filename, mime, buf]
    );
    // Also mirror to local public/uploads when running in writable dev environment
    try {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
      fs.writeFileSync(path.join(UPLOADS_DIR, filename), buf);
    } catch {
      // Ignore read-only filesystem on Vercel Serverless
    }
    return sendJson(req, res, 201, { url: `/uploads/${filename}` });
  }

  if (method === 'GET' && pathname === '/api/admin/inquiries') {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const { rows } = await pool.query('SELECT * FROM contact_inquiries ORDER BY created_at DESC LIMIT 100');
    return sendJson(req, res, 200, { inquiries: rows, emailDelivery: getMailerStatus() });
  }

  const adminInqReplyMatch = pathname.match(/^\/api\/admin\/inquiries\/(\d+)\/reply$/);
  if (method === 'POST' && adminInqReplyMatch) {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const id = Number(adminInqReplyMatch[1]);
    const body = await readBody(req);
    const { rows: found } = await pool.query('SELECT * FROM contact_inquiries WHERE id = $1', [id]);
    const inq = found[0];
    if (!inq) return sendJson(req, res, 404, { error: 'Pesan tidak ditemukan.' });

    const recipient = String(body.to || inq.contact || '').trim();
    if (!isValidEmail(recipient)) {
      return sendJson(req, res, 400, { error: 'Kontak pengirim bukan alamat email yang valid.' });
    }
    const subject = String(body.subject || `Re: ${inq.topic_label || 'Permintaan'} — Semampire Coffee`).trim();
    const message = String(body.body || '').trim();
    if (!subject || !message) {
      return sendJson(req, res, 400, { error: 'Subjek dan isi balasan wajib diisi.' });
    }

    try {
      const sent = await sendInquiryReplyEmail({
        to: recipient,
        subject,
        body: message,
        inquiry: inq,
      });

      const stamp = new Intl.DateTimeFormat('id-ID', {
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        timeZone: 'Asia/Jakarta',
      }).format(new Date());
      const auditTag = `Email terkirim (${stamp} WIB oleh ${user.name || user.role})`;
      const existingNote = String(inq.admin_note || '').trim();
      const mergedNote = (existingNote ? `${existingNote} • ${auditTag}` : auditTag).slice(0, 500);
      const nextStatus =
        body.autoMarkInProgress !== false && inq.status === 'new' ? 'in_progress' : inq.status;

      const { rows: updated } = await pool.query(
        `UPDATE contact_inquiries
         SET status = $1,
             admin_note = $2,
             updated_at = NOW()
         WHERE id = $3
         RETURNING *`,
        [nextStatus, mergedNote, id]
      );

      return sendJson(req, res, 200, {
        ok: true,
        inquiry: updated[0] || inq,
        provider: sent.provider,
        sender: sent.sender,
        messageId: sent.messageId,
      });
    } catch (err) {
      return sendJson(req, res, err.statusCode || 500, {
        error: err.message || 'Gagal mengirim email balasan.',
        code: err.code || 'EMAIL_SEND_FAILED',
      });
    }
  }

  const adminInqMatch = pathname.match(/^\/api\/admin\/inquiries\/(\d+)$/);
  if (method === 'PATCH' && adminInqMatch) {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const id = Number(adminInqMatch[1]);
    const body = await readBody(req);
    const nextStatus = ['new', 'in_progress', 'done'].includes(body.status) ? body.status : null;
    const adminNote = body.adminNote !== undefined ? String(body.adminNote).slice(0, 500) : null;
    const { rows } = await pool.query(
      `UPDATE contact_inquiries
       SET status = COALESCE($1, status),
           admin_note = COALESCE($2, admin_note),
           updated_at = NOW()
       WHERE id = $3
       RETURNING *`,
      [nextStatus, adminNote, id]
    );
    if (!rows[0]) return sendJson(req, res, 404, { error: 'Pesan tidak ditemukan.' });
    return sendJson(req, res, 200, { inquiry: rows[0] });
  }

  if (method === 'DELETE' && adminInqMatch) {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const id = Number(adminInqMatch[1]);
    await pool.query('DELETE FROM contact_inquiries WHERE id = $1', [id]);
    return sendJson(req, res, 200, { ok: true });
  }

  // Update product stock & sold-out toggle (Manager + Owner)
  const stockMatch = pathname.match(/^\/api\/products\/(\d+)\/stock$/);
  if (method === 'PATCH' && stockMatch) {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const pid = Number(stockMatch[1]);
    const body = await readBody(req);
    const stockQty =
      body.stockQty === null || body.stockQty === '' ? null : Math.max(0, Math.floor(Number(body.stockQty)));
    const isAvailable = typeof body.isAvailable === 'boolean' ? body.isAvailable : true;
    const { rows } = await pool.query(
      'UPDATE product_catalog SET stock_qty = $1, is_available = $2, updated_at = NOW() WHERE product_id = $3 RETURNING *',
      [stockQty, isAvailable, pid]
    );
    if (!rows[0]) return sendJson(req, res, 404, { error: 'Produk tidak ditemukan.' });
    broadcastSse('catalog-updated', { productId: pid });
    const updatedProduct = { ...rows[0] };
    if (user.role !== 'owner') delete updatedProduct.hpp;
    return sendJson(req, res, 200, { product: updatedProduct });
  }

  // Update product price & HPP (Owner ONLY)
  const pricingMatch = pathname.match(/^\/api\/products\/(\d+)\/pricing$/);
  if (method === 'PATCH' && pricingMatch) {
    if (!requireRole(user, ['owner'], req, res)) return;
    const pid = Number(pricingMatch[1]);
    const body = await readBody(req);
    const price = Math.max(0, Math.round(Number(body.price)));
    const hpp = Math.max(0, Math.round(Number(body.hpp)));
    if (!Number.isFinite(price) || !Number.isFinite(hpp)) {
      return sendJson(req, res, 400, { error: 'Harga dan HPP harus berupa angka valid.' });
    }
    const { rows } = await pool.query(
      "UPDATE product_catalog SET price = $1, hpp = $2, hpp_mode = CASE WHEN hpp <> $2 THEN 'manual' ELSE hpp_mode END, updated_at = NOW() WHERE product_id = $3 RETURNING *",
      [price, hpp, pid]
    );
    if (!rows[0]) return sendJson(req, res, 404, { error: 'Produk tidak ditemukan.' });
    broadcastSse('catalog-updated', { productId: pid });
    const updatedProduct = { ...rows[0] };
    if (user.role !== 'owner') delete updatedProduct.hpp;
    return sendJson(req, res, 200, { product: updatedProduct });
  }

  // Orders list & create (Kasir + Manager + Owner; branch-locked accounts strictly scoped)
  if (method === 'GET' && pathname === '/api/orders') {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const outletFilter = resolveUserOutlet(user, searchParams.get('outlet'), true);
    const { rows: oRows } =
      outletFilter === 'all'
        ? await pool.query('SELECT * FROM orders ORDER BY created_at DESC LIMIT 250')
        : await pool.query(
            'SELECT * FROM orders WHERE outlet_slug = $1 ORDER BY created_at DESC LIMIT 250',
            [outletFilter]
          );
    const orderIds = oRows.map((o) => o.id);
    const itemsByOrder = new Map();
    if (orderIds.length > 0) {
      const { rows: iRows } = await pool.query(
        'SELECT * FROM order_items WHERE order_id = ANY($1::text[]) ORDER BY id ASC',
        [orderIds]
      );
      for (const it of iRows) {
        if (!itemsByOrder.has(it.order_id)) itemsByOrder.set(it.order_id, []);
        itemsByOrder.get(it.order_id).push(it);
      }
    }
    const includeHpp = user.role === 'owner';
    const { rows: pendingVoidRows } = await pool.query(
      "SELECT target_id FROM approval_requests WHERE action_type = 'order_void' AND status = 'pending'"
    );
    return sendJson(req, res, 200, {
      orders: oRows.map((o) => formatOrderRow(o, itemsByOrder.get(o.id) || [], includeHpp)),
      pendingVoidOrderIds: pendingVoidRows.map((r) => r.target_id),
    });
  }

  if (method === 'POST' && pathname === '/api/orders') {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const body = await readBody(req);
    const staffEmpName =
      body.payment?.method === 'staff_tab' ? String(body.payment?.employeeName || '').trim() : '';
    const cleanCust = String(body.customerName || staffEmpName || '').trim();
    const cleanTable = String(body.tableNumber || '').trim();
    if (!cleanCust && !cleanTable) {
      return sendJson(req, res, 400, {
        error: 'Wajib mengisi Nama Pelanggan atau Nomor Meja sebelum transaksi.',
      });
    }
    const enforcedOutlet = resolveUserOutlet(user, body.outletSlug, false);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { orderRow, itemRows, deduplicated } = await createOrderTx(client, {
        source: 'kasir',
        outletSlug: enforcedOutlet,
        openBill: Boolean(body.openBill),
        tableNumber: cleanTable,
        orderType: body.orderType,
        customerName: cleanCust,
        idempotencyKey: body.idempotencyKey,
        clientCreatedAt: body.clientCreatedAt,
        offlineOrderNumber: body.offlineOrderNumber,
        items: body.items,
        discountInput: body.discount,
        taxEnabled: body.taxEnabled,
        payment: body.payment,
        cashierUserId: user.id,
      });
      await client.query('COMMIT');
      const formatted = formatOrderRow(orderRow, itemRows, user.role === 'owner');
      if (!deduplicated) broadcastSse('orders-updated', { orderId: formatted.id });
      return sendJson(req, res, deduplicated ? 200 : 201, { order: formatted, deduplicated: Boolean(deduplicated) });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // Settle Open Bill or Unpaid Order (supports single method & Split Bill)
  const orderSettleMatch = pathname.match(/^\/api\/orders\/([^/]+)\/settle$/);
  if (method === 'POST' && orderSettleMatch) {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const orderId = decodeURIComponent(orderSettleMatch[1]);
    const body = await readBody(req);
    const { rows: existing } = await pool.query('SELECT * FROM orders WHERE id = $1', [orderId]);
    const cur = existing[0];
    if (!cur) return sendJson(req, res, 404, { error: 'Pesanan tidak ditemukan.' });
    if (!requireBranchMatch(user, cur.outlet_slug || 'blok-m', req, res)) return;
    if (['voided', 'refunded'].includes(cur.status)) {
      return sendJson(req, res, 409, { error: 'Pesanan yang sudah di-void tidak bisa dibayar.' });
    }
    const { payMethod, payPaid, payMeta, payLabel } = validateAndFormatPayment(
      { ...(body.payment || {}), paid: body.payment?.method === 'staff_tab' ? false : true },
      cur.total,
      cur.source
    );
    const { rows: sRows } = await pool.query(
      "SELECT id FROM shifts WHERE outlet_slug = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1",
      [cur.outlet_slug || 'blok-m']
    );
    const activeShiftId = sRows[0]?.id || cur.shift_id || null;
    const nextCustomerName =
      payMethod === 'staff_tab' && payMeta.employeeName && !cur.customer_name
        ? payMeta.employeeName
        : cur.customer_name;
    const { rows: updated } = await pool.query(
      `UPDATE orders
       SET status = 'completed',
           customer_name = $6,
           payment_method = $1,
           payment_label = $2,
           payment_paid = $7,
           payment_meta = $3::jsonb,
           shift_id = COALESCE($4, shift_id),
           updated_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [payMethod, payLabel, JSON.stringify(payMeta), activeShiftId, orderId, nextCustomerName, payPaid]
    );
    const { rows: iRows } = await pool.query(
      'SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC',
      [orderId]
    );
    const formatted = formatOrderRow(updated[0], iRows, user.role === 'owner');
    broadcastSse('orders-updated', { orderId, settled: true });
    return sendJson(req, res, 200, { order: formatted });
  }

  // Split Open Bill by Selected Items -> creates paid child order & shrinks remaining Open Bill atomically
  const orderSplitItemsMatch = pathname.match(/^\/api\/orders\/([^/]+)\/split-items$/);
  if (method === 'POST' && orderSplitItemsMatch) {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const orderId = decodeURIComponent(orderSplitItemsMatch[1]);
    const body = await readBody(req);
    const requestedItems = Array.isArray(body.items) ? body.items : [];
    if (requestedItems.length === 0) {
      return sendJson(req, res, 400, { error: 'Pilih minimal 1 item untuk dibayar pada Split Bill.' });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: existing } = await client.query('SELECT * FROM orders WHERE id = $1 FOR UPDATE', [orderId]);
      const cur = existing[0];
      if (!cur) throw Object.assign(new Error('Open Bill tidak ditemukan.'), { status: 404 });
      if (
        (user.outlet_slug === 'blok-m' || user.outlet_slug === 'subud') &&
        (cur.outlet_slug || 'blok-m') !== user.outlet_slug
      ) {
        throw Object.assign(new Error('Akses ditolak: pesanan milik cabang lain.'), { status: 403 });
      }
      if (cur.status !== 'open_bill') {
        throw Object.assign(new Error('Split per item hanya berlaku untuk transaksi Open Bill aktif.'), { status: 409 });
      }
      const { rows: curItems } = await client.query(
        'SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC FOR UPDATE',
        [orderId]
      );
      if (curItems.length === 0) {
        throw Object.assign(new Error('Open Bill tidak memiliki item.'), { status: 400 });
      }

      // Map requested split qty per order_items.id (fallback to product_id if itemId omitted)
      const splitQtyByItemId = new Map();
      for (const reqItem of requestedItems) {
        const qty = Math.max(0, Math.floor(Number(reqItem.qty) || 0));
        if (qty <= 0) continue;
        let matched = null;
        if (reqItem.itemId) {
          matched = curItems.find((ci) => ci.id === Number(reqItem.itemId));
        }
        if (!matched && reqItem.productId) {
          matched = curItems.find(
            (ci) => ci.product_id === Number(reqItem.productId) && (splitQtyByItemId.get(ci.id) || 0) < ci.qty
          );
        }
        if (!matched) {
          throw Object.assign(new Error('Salah satu item yang dipilih tidak ada di Open Bill.'), { status: 400 });
        }
        const nextQty = (splitQtyByItemId.get(matched.id) || 0) + qty;
        if (nextQty > matched.qty) {
          throw Object.assign(new Error(`Jumlah split untuk ${matched.product_name} melebihi sisa Open Bill.`), {
            status: 400,
          });
        }
        splitQtyByItemId.set(matched.id, nextQty);
      }

      if (splitQtyByItemId.size === 0) {
        throw Object.assign(new Error('Pilih minimal 1 item untuk Split Bill.'), { status: 400 });
      }

      const selectedLines = [];
      const remainingLines = [];
      for (const ci of curItems) {
        const take = splitQtyByItemId.get(ci.id) || 0;
        const left = ci.qty - take;
        if (take > 0) selectedLines.push({ ...ci, splitQty: take });
        if (left > 0) remainingLines.push({ ...ci, remainQty: left });
      }

      const { rows: sRows } = await client.query(
        "SELECT id FROM shifts WHERE outlet_slug = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1",
        [cur.outlet_slug || 'blok-m']
      );
      const activeShiftId = sRows[0]?.id || cur.shift_id || null;

      // If cashier selected ALL remaining items, settle the existing Open Bill cleanly in place
      if (remainingLines.length === 0) {
        const { payMethod, payMeta, payLabel } = validateAndFormatPayment(
          { ...(body.payment || {}), paid: true },
          cur.total,
          cur.source
        );
        const { rows: updated } = await client.query(
          `UPDATE orders
           SET status = 'completed',
               payment_method = $1,
               payment_label = $2,
               payment_paid = TRUE,
               payment_meta = $3::jsonb,
               shift_id = COALESCE($4, shift_id),
               updated_at = NOW()
           WHERE id = $5
           RETURNING *`,
          [payMethod, payLabel, JSON.stringify(payMeta), activeShiftId, orderId]
        );
        await client.query('COMMIT');
        const paidOrder = formatOrderRow(updated[0], curItems, user.role === 'owner');
        broadcastSse('orders-updated', { orderId, settled: true });
        return sendJson(req, res, 200, { paidOrder, remainingOrder: null, settledFull: true });
      }

      // Partial split: compute exact proportional discount & PB1 with zero rounding drift
      const splitSubtotal = selectedLines.reduce((acc, l) => acc + l.unit_price * l.splitQty, 0);
      const splitHpp = selectedLines.reduce((acc, l) => acc + l.unit_hpp * l.splitQty, 0);
      const remainSubtotal = remainingLines.reduce((acc, l) => acc + l.unit_price * l.remainQty, 0);
      const remainHpp = remainingLines.reduce((acc, l) => acc + l.unit_hpp * l.remainQty, 0);

      const splitDiscount =
        cur.discount > 0 && cur.subtotal > 0
          ? Math.min(cur.discount, Math.round((cur.discount * splitSubtotal) / cur.subtotal))
          : 0;
      const remainDiscount = Math.max(0, cur.discount - splitDiscount);

      const hasTax = cur.tax > 0;
      const splitTax = hasTax ? Math.round(Math.max(0, splitSubtotal - splitDiscount) * 0.1) : 0;
      const remainTax = hasTax ? Math.max(0, cur.tax - splitTax) : 0;

      const splitTotal = Math.max(0, splitSubtotal - splitDiscount) + splitTax;
      const remainTotal = Math.max(0, remainSubtotal - remainDiscount) + remainTax;

      const { payMethod, payMeta, payLabel } = validateAndFormatPayment(
        { ...(body.payment || {}), paid: true },
        splitTotal,
        cur.source
      );
      const childMeta = { ...payMeta, splitFromOrder: cur.order_number };
      const childOrderNumber = await generateNextOrderNumberTx(client, new Date());
      const childOrderId = crypto.randomUUID();
      const childCustomer =
        String(body.customerName || '').trim().slice(0, 60) ||
        (cur.customer_name ? `${cur.customer_name} (Split)` : `Split ${cur.order_number}`);

      const { rows: insertedChild } = await client.query(
        `INSERT INTO orders (
           id, order_number, outlet_slug, shift_id, source, table_number, order_type, customer_name, status,
           subtotal, discount, tax, total, total_hpp,
           payment_method, payment_label, payment_paid, payment_meta, cashier_user_id, created_at, updated_at
         )
         VALUES ($1,$2,$3,$4,'kasir',$5,$6,$7,'completed',$8,$9,$10,$11,$12,$13,$14,TRUE,$15::jsonb,$16,NOW(),NOW())
         RETURNING *`,
        [
          childOrderId,
          childOrderNumber,
          cur.outlet_slug || 'blok-m',
          activeShiftId,
          cur.table_number || '',
          cur.order_type || 'dine-in',
          childCustomer,
          splitSubtotal,
          splitDiscount,
          splitTax,
          splitTotal,
          splitHpp,
          payMethod,
          payLabel,
          JSON.stringify(childMeta),
          user.id,
        ]
      );

      const insertedChildItems = [];
      for (const l of selectedLines) {
        const { rows: cItem } = await client.query(
          `INSERT INTO order_items (order_id, product_id, product_name, qty, unit_price, unit_hpp, note, modifiers)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
           RETURNING *`,
          [
            childOrderId,
            l.product_id,
            l.product_name,
            l.splitQty,
            l.unit_price,
            l.unit_hpp,
            l.note || '',
            JSON.stringify(Array.isArray(l.modifiers) ? l.modifiers : []),
          ]
        );
        insertedChildItems.push(cItem[0]);
      }

      // Shrink or delete split item rows on the parent Open Bill (stock was already deducted when Open Bill was created)
      for (const ci of curItems) {
        const take = splitQtyByItemId.get(ci.id) || 0;
        if (take <= 0) continue;
        const left = ci.qty - take;
        if (left <= 0) {
          await client.query('DELETE FROM order_items WHERE id = $1', [ci.id]);
        } else {
          await client.query('UPDATE order_items SET qty = $1 WHERE id = $2', [left, ci.id]);
        }
      }

      const { rows: updatedParent } = await client.query(
        `UPDATE orders
         SET subtotal = $1, discount = $2, tax = $3, total = $4, total_hpp = $5, updated_at = NOW()
         WHERE id = $6
         RETURNING *`,
        [remainSubtotal, remainDiscount, remainTax, remainTotal, remainHpp, orderId]
      );
      const { rows: updatedParentItems } = await client.query(
        'SELECT * FROM order_items WHERE order_id = $1 ORDER BY id ASC',
        [orderId]
      );

      await client.query('COMMIT');
      const includeHpp = user.role === 'owner';
      const paidOrder = formatOrderRow(insertedChild[0], insertedChildItems, includeHpp);
      const remainingOrder = formatOrderRow(updatedParent[0], updatedParentItems, includeHpp);
      broadcastSse('orders-updated', { orderId, splitChildId: childOrderId });
      return sendJson(req, res, 201, { paidOrder, remainingOrder, settledFull: false });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // Void or Refund Order (Owner directly; Kasir/Manager require Owner approval OR Owner-only PIN)
  const orderVoidMatch = pathname.match(/^\/api\/orders\/([^/]+)\/void$/);
  if (method === 'POST' && orderVoidMatch) {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const orderId = decodeURIComponent(orderVoidMatch[1]);
    const body = await readBody(req);
    const nextStatus = body.type === 'refunded' ? 'refunded' : 'voided';
    const reason = String(body.reason || '').trim().slice(0, 160);
    if (!reason) {
      return sendJson(req, res, 400, { error: 'Alasan void / refund wajib diisi.' });
    }

    const { rows: targetRows } = await pool.query('SELECT * FROM orders WHERE id = $1', [orderId]);
    const curOrder = targetRows[0];
    if (!curOrder) return sendJson(req, res, 404, { error: 'Pesanan tidak ditemukan.' });
    if (!requireBranchMatch(user, curOrder.outlet_slug || 'blok-m', req, res)) return;
    if (['voided', 'refunded'].includes(curOrder.status)) {
      return sendJson(req, res, 409, { error: 'Transaksi ini sudah dibatalkan sebelumnya.' });
    }

    let approverId = user.id;
    let approvedViaOwnerPin = null;

    if (user.role !== 'owner') {
      const ownerPin = String(body.ownerPin || body.managerPin || '').trim();
      if (!ownerPin) {
        // Remote Owner approval flow: queue request for Owner in Admin Studio
        const { rows: dup } = await pool.query(
          "SELECT id FROM approval_requests WHERE action_type = 'order_void' AND target_id = $1 AND status = 'pending'",
          [orderId]
        );
        if (dup[0]) {
          return sendJson(req, res, 409, {
            error: `Permintaan Void/Refund untuk ${curOrder.order_number} sudah menunggu persetujuan Owner.`,
          });
        }
        const { rows: itemRows } = await pool.query(
          'SELECT product_name, qty, unit_price FROM order_items WHERE order_id = $1 ORDER BY id ASC',
          [orderId]
        );
        const { rows: apprRows } = await pool.query(
          `INSERT INTO approval_requests (
             action_type, target_id, target_label, outlet_slug, payload, before_snapshot, reason,
             status, requested_by, requested_by_name, requested_by_role
           )
           VALUES ('order_void', $1, $2, $3, $4::jsonb, $5::jsonb, $6, 'pending', $7, $8, $9)
           RETURNING *`,
          [
            orderId,
            curOrder.order_number,
            curOrder.outlet_slug || 'blok-m',
            JSON.stringify({ type: nextStatus, reason }),
            JSON.stringify({
              orderNumber: curOrder.order_number,
              outletSlug: curOrder.outlet_slug || 'blok-m',
              customerName: curOrder.customer_name || '',
              tableNumber: curOrder.table_number || '',
              total: curOrder.total,
              paymentLabel: curOrder.payment_label,
              status: curOrder.status,
              items: itemRows.map((it) => ({
                name: it.product_name,
                qty: it.qty,
                price: it.unit_price,
              })),
            }),
            reason,
            user.id,
            user.display_name || user.username,
            user.role,
          ]
        );
        broadcastSse('approvals-updated', { approvalId: apprRows[0].id, actionType: 'order_void', orderId });
        return sendJson(req, res, 202, {
          pendingApproval: true,
          approval: formatApprovalRow(apprRows[0], false),
          message: `Permintaan ${nextStatus === 'refunded' ? 'Refund' : 'Void'} ${curOrder.order_number} dikirim ke Owner untuk disetujui.`,
        });
      }

      // Direct on-the-spot PIN authorization: STRICTLY Owner PIN only (Manager PIN rejected)
      const { rows: owners } = await pool.query(
        "SELECT id, display_name, username, pin_hash FROM users WHERE role = 'owner' AND active = TRUE"
      );
      const matchedOwner = owners.find((o) => verifyPin(ownerPin, o.pin_hash));
      if (!matchedOwner) {
        return sendJson(req, res, 403, {
          error: 'PIN Owner salah. Void/Refund hanya dapat disetujui oleh Owner (atau ajukan persetujuan tanpa PIN).',
        });
      }
      approverId = matchedOwner.id;
      approvedViaOwnerPin = matchedOwner;
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await applyOrderVoidTx(client, orderId, { nextStatus, reason, approverId });
      // Auto-resolve any pending void request for this order & record audit trail when authorized by Owner PIN
      await client.query(
        `UPDATE approval_requests
         SET status = 'approved', reviewed_by = $1, reviewed_by_name = $2,
             review_note = COALESCE(NULLIF(review_note, ''), $3), reviewed_at = NOW()
         WHERE action_type = 'order_void' AND target_id = $4 AND status = 'pending'`,
        [
          approverId,
          approvedViaOwnerPin?.display_name || user.display_name || 'Owner',
          approvedViaOwnerPin ? 'Disetujui langsung via PIN Owner di kasir' : 'Dieksekusi langsung oleh Owner',
          orderId,
        ]
      );
      if (approvedViaOwnerPin) {
        await client.query(
          `INSERT INTO approval_requests (
             action_type, target_id, target_label, outlet_slug, payload, before_snapshot, reason,
             status, requested_by, requested_by_name, requested_by_role,
             reviewed_by, reviewed_by_name, review_note, reviewed_at
           )
           VALUES ('order_void', $1, $2, $3, $4::jsonb, $5::jsonb, $6, 'approved', $7, $8, $9, $10, $11, 'Disetujui langsung via PIN Owner di kasir', NOW())`,
          [
            orderId,
            curOrder.order_number,
            curOrder.outlet_slug || 'blok-m',
            JSON.stringify({ type: nextStatus, reason }),
            JSON.stringify({ orderNumber: curOrder.order_number, total: curOrder.total, paymentLabel: curOrder.payment_label }),
            reason,
            user.id,
            user.display_name || user.username,
            user.role,
            approvedViaOwnerPin.id,
            approvedViaOwnerPin.display_name || approvedViaOwnerPin.username,
          ]
        );
      }
      await client.query('COMMIT');
      broadcastSse('orders-updated', { orderId, status: nextStatus });
      broadcastSse('approvals-updated', { orderId });
      return sendJson(req, res, 200, { ok: true, status: nextStatus });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // --- SHIFTS & CASH DRAWER (Buka / Tutup Shift, Kas Masuk/Keluar) ---
  if (method === 'GET' && pathname === '/api/shifts/current') {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const outlet = resolveUserOutlet(user, searchParams.get('outlet'), false);
    const { rows } = await pool.query(
      `SELECT s.*, u.display_name AS cashier_name
       FROM shifts s
       LEFT JOIN users u ON u.id = s.user_id
       WHERE s.outlet_slug = $1 AND s.status = 'open'
       ORDER BY s.opened_at DESC
       LIMIT 1`,
      [outlet]
    );
    if (!rows[0]) return sendJson(req, res, 200, { shift: null });
    const summary = await computeShiftSummary(rows[0]);
    return sendJson(req, res, 200, { shift: summary });
  }

  if (method === 'GET' && pathname === '/api/shifts') {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const outletFilter = resolveUserOutlet(user, searchParams.get('outlet'), true);
    const { rows } =
      outletFilter === 'all'
        ? await pool.query(
            `SELECT s.*, u.display_name AS cashier_name
             FROM shifts s
             LEFT JOIN users u ON u.id = s.user_id
             ORDER BY s.opened_at DESC
             LIMIT 40`
          )
        : await pool.query(
            `SELECT s.*, u.display_name AS cashier_name
             FROM shifts s
             LEFT JOIN users u ON u.id = s.user_id
             WHERE s.outlet_slug = $1
             ORDER BY s.opened_at DESC
             LIMIT 40`,
            [outletFilter]
          );
    const list = await Promise.all(rows.map((r) => computeShiftSummary(r)));
    return sendJson(req, res, 200, { shifts: list });
  }

  if (method === 'POST' && pathname === '/api/shifts/open') {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const body = await readBody(req);
    const outlet = resolveUserOutlet(user, body.outletSlug, false);
    const openingCash = Math.max(0, Math.round(Number(body.openingCash) || 0));
    const notes = String(body.notes || '').trim().slice(0, 200);
    const { rows: existing } = await pool.query(
      "SELECT id FROM shifts WHERE outlet_slug = $1 AND status = 'open' LIMIT 1",
      [outlet]
    );
    if (existing[0]) {
      return sendJson(req, res, 409, { error: 'Masih ada shift aktif di outlet ini. Tutup shift terlebih dahulu.' });
    }
    const { rows } = await pool.query(
      `INSERT INTO shifts (outlet_slug, user_id, opening_cash, notes)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [outlet, user.id, openingCash, notes]
    );
    const summary = await computeShiftSummary({ ...rows[0], cashier_name: user.display_name });
    broadcastSse('shift-updated', { shiftId: summary.id, outletSlug: outlet });
    return sendJson(req, res, 201, { shift: summary });
  }

  const shiftCashMatch = pathname.match(/^\/api\/shifts\/(\d+)\/cash$/);
  if (method === 'POST' && shiftCashMatch) {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const shiftId = Number(shiftCashMatch[1]);
    const body = await readBody(req);
    const type = body.type === 'out' ? 'out' : 'in';
    const amount = Math.round(Number(body.amount) || 0);
    const note = String(body.note || '').trim().slice(0, 140);
    if (amount <= 0 || !note) {
      return sendJson(req, res, 400, { error: 'Nominal (> 0) dan keterangan kas wajib diisi.' });
    }
    const { rows: sRows } = await pool.query(
      "SELECT s.*, u.display_name AS cashier_name FROM shifts s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = $1 AND s.status = 'open'",
      [shiftId]
    );
    if (!sRows[0]) return sendJson(req, res, 404, { error: 'Shift aktif tidak ditemukan.' });
    if (!requireBranchMatch(user, sRows[0].outlet_slug || 'blok-m', req, res)) return;
    await pool.query(
      'INSERT INTO shift_cash_events (shift_id, type, amount, note, created_by) VALUES ($1,$2,$3,$4,$5)',
      [shiftId, type, amount, note, user.id]
    );
    const summary = await computeShiftSummary(sRows[0]);
    broadcastSse('shift-updated', { shiftId });
    return sendJson(req, res, 201, { shift: summary });
  }

  const shiftCloseMatch = pathname.match(/^\/api\/shifts\/(\d+)\/close$/);
  if (method === 'POST' && shiftCloseMatch) {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const shiftId = Number(shiftCloseMatch[1]);
    const body = await readBody(req);
    const closingCash = Math.max(0, Math.round(Number(body.closingCash) || 0));
    const notes = String(body.notes || '').trim().slice(0, 240);
    const { rows: sRows } = await pool.query(
      "SELECT s.*, u.display_name AS cashier_name FROM shifts s LEFT JOIN users u ON u.id = s.user_id WHERE s.id = $1 AND s.status = 'open'",
      [shiftId]
    );
    if (!sRows[0]) return sendJson(req, res, 404, { error: 'Shift aktif tidak ditemukan.' });
    if (!requireBranchMatch(user, sRows[0].outlet_slug || 'blok-m', req, res)) return;
    const live = await computeShiftSummary(sRows[0]);
    const cashDiff = closingCash - live.expectedCash;
    const { rows: closed } = await pool.query(
      `UPDATE shifts
       SET status = 'closed',
           expected_cash = $1,
           closing_cash = $2,
           cash_diff = $3,
           notes = CASE WHEN $4 = '' THEN notes ELSE $4 END,
           closed_at = NOW()
       WHERE id = $5
       RETURNING *`,
      [live.expectedCash, closingCash, cashDiff, notes, shiftId]
    );
    const summary = await computeShiftSummary({ ...closed[0], cashier_name: sRows[0].cashier_name });
    broadcastSse('shift-updated', { shiftId, closed: true });
    return sendJson(req, res, 200, { shift: summary });
  }

  const orderStatusMatch = pathname.match(/^\/api\/orders\/([^/]+)\/status$/);
  if (method === 'PATCH' && orderStatusMatch) {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const orderId = decodeURIComponent(orderStatusMatch[1]);
    const body = await readBody(req);
    if (!['new', 'preparing', 'ready', 'completed'].includes(body.status)) {
      return sendJson(req, res, 400, { error: 'Status tidak valid.' });
    }
    const { rows: found } = await pool.query('SELECT outlet_slug FROM orders WHERE id = $1', [orderId]);
    if (!found[0]) return sendJson(req, res, 404, { error: 'Pesanan tidak ditemukan.' });
    if (!requireBranchMatch(user, found[0].outlet_slug || 'blok-m', req, res)) return;
    await pool.query(
      'UPDATE orders SET status = $1, updated_at = NOW() WHERE id = $2',
      [body.status, orderId]
    );
    broadcastSse('order-status-updated', { orderId, status: body.status });
    return sendJson(req, res, 200, { ok: true, status: body.status });
  }

  const orderPayMatch = pathname.match(/^\/api\/orders\/([^/]+)\/pay$/);
  if (method === 'PATCH' && orderPayMatch) {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const orderId = decodeURIComponent(orderPayMatch[1]);
    const { rows: found } = await pool.query(
      'SELECT outlet_slug, payment_method, payment_paid, customer_id, total FROM orders WHERE id = $1',
      [orderId]
    );
    if (!found[0]) return sendJson(req, res, 404, { error: 'Pesanan tidak ditemukan.' });
    if (found[0].payment_method === 'staff_tab') {
      return sendJson(req, res, 403, {
        error: 'Pelunasan Kasbon Karyawan hanya boleh dilakukan Owner melalui menu Kasbon Karyawan.',
      });
    }
    if (!requireBranchMatch(user, found[0].outlet_slug || 'blok-m', req, res)) return;
    const { rows: activeShiftRows } = await pool.query(
      "SELECT id FROM shifts WHERE outlet_slug = $1 AND status = 'open' ORDER BY opened_at DESC LIMIT 1",
      [found[0].outlet_slug || 'blok-m']
    );
    const activeShiftId = activeShiftRows[0]?.id || null;
    const isQrisOrder = found[0].payment_method === 'qris';
    await pool.query(
      `UPDATE orders
       SET payment_paid = TRUE,
           payment_method = $3,
           payment_label = $4,
           status = CASE WHEN status = 'new' THEN 'preparing' ELSE status END,
           shift_id = COALESCE($2, shift_id),
           updated_at = NOW()
       WHERE id = $1`,
      [
        orderId,
        activeShiftId,
        isQrisOrder ? 'qris' : 'cash',
        isQrisOrder ? 'QRIS BCA (Lunas)' : 'Tunai (Lunas di Kasir)',
      ]
    );
    if (!found[0].payment_paid && found[0].customer_id && Number(found[0].total) > 0) {
      const flags = await getFeatureFlags(pool);
      if (flags.loyaltyPointsEnabled) {
        const earned = Math.max(1, Math.floor(Number(found[0].total) / flags.pointsPerAmount));
        await pool.query('UPDATE customers SET points = points + $1 WHERE id = $2', [
          earned,
          found[0].customer_id,
        ]);
      }
    }
    broadcastSse('order-status-updated', { orderId, paid: true, status: 'preparing' });
    return sendJson(req, res, 200, { ok: true, status: 'preparing' });
  }

  // --- TABLES (Manager + Owner) ---
  if (method === 'POST' && pathname === '/api/tables') {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const body = await readBody(req);
    const num = String(body.number || '').trim().slice(0, 10);
    const area = String(body.area || 'Blok M Slow Bar').trim().slice(0, 32);
    if (!num) return sendJson(req, res, 400, { error: 'Nomor meja wajib diisi.' });
    await pool.query(
      'INSERT INTO cafe_tables (table_number, area, active) VALUES ($1, $2, TRUE) ON CONFLICT (table_number) DO UPDATE SET area = EXCLUDED.area, active = TRUE',
      [num, area]
    );
    broadcastSse('tables-updated');
    return sendJson(req, res, 201, { ok: true });
  }

  const tableDelMatch = pathname.match(/^\/api\/tables\/([^/]+)$/);
  if (method === 'DELETE' && tableDelMatch) {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const num = decodeURIComponent(tableDelMatch[1]);
    await pool.query('DELETE FROM cafe_tables WHERE table_number = $1', [num]);
    broadcastSse('tables-updated');
    return sendJson(req, res, 200, { ok: true });
  }

  // --- INGREDIENTS & STOCK MOVEMENTS (Manager + Owner; unit_cost Owner ONLY) ---
  if (method === 'GET' && pathname === '/api/ingredients') {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const isOwner = user.role === 'owner';
    const { rows: ingredients } = await pool.query(
      `SELECT i.*, COALESCE(r.usage_count, 0)::int AS recipe_usage_count
       FROM ingredients i
       LEFT JOIN (
         SELECT ingredient_id, COUNT(*)::int AS usage_count
         FROM product_recipes
         GROUP BY ingredient_id
       ) r ON r.ingredient_id = i.id
       ORDER BY i.category ASC, i.name ASC`
    );
    const { rows: movements } = await pool.query(
      `SELECT m.id, m.type, m.qty_delta, m.note, m.created_at, i.name AS ingredient_name, i.unit, u.display_name AS actor_name
       FROM stock_movements m
       JOIN ingredients i ON i.id = m.ingredient_id
       LEFT JOIN users u ON u.id = m.created_by
       ORDER BY m.created_at DESC
       LIMIT 40`
    );
    return sendJson(req, res, 200, {
      ingredients: ingredients.map((i) => sanitizeIngredientRow(i, isOwner)),
      movements,
    });
  }

  if (method === 'POST' && pathname === '/api/ingredients') {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const isOwner = user.role === 'owner';
    const body = await readBody(req);
    const name = String(body.name || '').trim().slice(0, 60);
    const unit = String(body.unit || 'gram').trim().slice(0, 16);
    const category = String(body.category || 'Bahan Baku').trim().slice(0, 30);
    const stockQty = Math.max(0, Number(body.stockQty) || 0);
    const minStock = Math.max(0, Number(body.minStock) || 0);
    const unitCost = isOwner ? Math.max(0, Math.round(Number(body.unitCost) || 0)) : 0;
    if (!name) return sendJson(req, res, 400, { error: 'Nama bahan baku wajib diisi.' });
    const sku = `ING-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    const { rows } = await pool.query(
      `INSERT INTO ingredients (sku, name, category, unit, stock_qty, min_stock, unit_cost)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [sku, name, category, unit, stockQty, minStock, unitCost]
    );
    broadcastSse('stock-updated');
    return sendJson(req, res, 201, { ingredient: sanitizeIngredientRow(rows[0], isOwner) });
  }

  const ingUpdateMatch = pathname.match(/^\/api\/ingredients\/(\d+)$/);
  if (method === 'PATCH' && ingUpdateMatch) {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const isOwner = user.role === 'owner';
    const id = Number(ingUpdateMatch[1]);
    const body = await readBody(req);

    if (!isOwner) {
      const { rows: existing } = await pool.query('SELECT * FROM ingredients WHERE id = $1', [id]);
      const cur = existing[0];
      if (!cur) return sendJson(req, res, 404, { error: 'Bahan baku tidak ditemukan.' });
      const name = body.name !== undefined ? String(body.name).trim().slice(0, 60) : cur.name;
      const category = body.category !== undefined ? String(body.category).trim().slice(0, 30) : cur.category;
      const unit = body.unit !== undefined ? String(body.unit).trim().slice(0, 16) : cur.unit;
      const minStock = body.minStock !== undefined ? Math.max(0, Number(body.minStock) || 0) : Number(cur.min_stock);
      if (!name || !unit) {
        return sendJson(req, res, 400, { error: 'Nama bahan dan satuan wajib diisi.' });
      }
      const { rows: apprRows } = await pool.query(
        `INSERT INTO approval_requests (
           action_type, target_id, target_label, outlet_slug, payload, before_snapshot, reason,
           status, requested_by, requested_by_name, requested_by_role
         )
         VALUES ('ingredient_edit', $1, $2, 'all', $3::jsonb, $4::jsonb, $5, 'pending', $6, $7, $8)
         RETURNING *`,
        [
          String(id),
          cur.name,
          JSON.stringify({ name, category, unit, minStock }),
          JSON.stringify({ name: cur.name, category: cur.category, unit: cur.unit, minStock: Number(cur.min_stock) }),
          String(body.approvalReason || 'Pengajuan perubahan detail bahan baku').trim().slice(0, 180),
          user.id,
          user.display_name || user.username,
          user.role,
        ]
      );
      broadcastSse('approvals-updated', { approvalId: apprRows[0].id, actionType: 'ingredient_edit' });
      return sendJson(req, res, 202, {
        pendingApproval: true,
        approval: formatApprovalRow(apprRows[0], false),
        message: `Perubahan bahan baku "${cur.name}" diajukan dan menunggu persetujuan Owner.`,
      });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await applyIngredientEditTx(client, id, body, true);
      await client.query('COMMIT');
      broadcastSse('stock-updated');
      if (result.updatedProductsCount > 0) broadcastSse('catalog-updated');
      return sendJson(req, res, 200, result);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  if (method === 'DELETE' && ingUpdateMatch) {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const id = Number(ingUpdateMatch[1]);

    if (user.role !== 'owner') {
      const { rows: found } = await pool.query(
        `SELECT i.id, i.name, i.category, i.unit, i.stock_qty,
                (SELECT COUNT(*)::int FROM product_recipes WHERE ingredient_id = i.id) AS usage_count
         FROM ingredients i WHERE i.id = $1`,
        [id]
      );
      const cur = found[0];
      if (!cur) return sendJson(req, res, 404, { error: 'Bahan baku tidak ditemukan.' });
      const { rows: dup } = await pool.query(
        "SELECT id FROM approval_requests WHERE action_type = 'ingredient_delete' AND target_id = $1 AND status = 'pending'",
        [String(id)]
      );
      if (dup[0]) {
        return sendJson(req, res, 409, {
          error: `Permintaan hapus bahan "${cur.name}" sudah menunggu persetujuan Owner.`,
        });
      }
      const { rows: apprRows } = await pool.query(
        `INSERT INTO approval_requests (
           action_type, target_id, target_label, outlet_slug, payload, before_snapshot, reason,
           status, requested_by, requested_by_name, requested_by_role
         )
         VALUES ('ingredient_delete', $1, $2, 'all', '{}'::jsonb, $3::jsonb, $4, 'pending', $5, $6, $7)
         RETURNING *`,
        [
          String(id),
          cur.name,
          JSON.stringify({
            name: cur.name,
            category: cur.category,
            unit: cur.unit,
            stockQty: Number(cur.stock_qty),
            recipeUsageCount: cur.usage_count || 0,
          }),
          'Pengajuan hapus bahan baku dari inventori',
          user.id,
          user.display_name || user.username,
          user.role,
        ]
      );
      broadcastSse('approvals-updated', { approvalId: apprRows[0].id, actionType: 'ingredient_delete' });
      return sendJson(req, res, 202, {
        pendingApproval: true,
        approval: formatApprovalRow(apprRows[0], false),
        message: `Permintaan hapus bahan "${cur.name}" dikirim ke Owner untuk disetujui.`,
      });
    }

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await applyIngredientDeleteTx(client, id);
      await client.query('COMMIT');
      broadcastSse('stock-updated');
      if (result.affectedRecipesCount > 0) broadcastSse('catalog-updated');
      return sendJson(req, res, 200, result);
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // --- OWNER APPROVAL QUEUE (Edit/Hapus Menu & Bahan, Void/Refund Transaksi) ---
  if (method === 'GET' && pathname === '/api/approvals') {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const isOwner = user.role === 'owner';
    const statusParam = String(searchParams.get('status') || 'all').toLowerCase();
    const validStatus = ['pending', 'approved', 'rejected'].includes(statusParam) ? statusParam : null;
    const conditions = [];
    const params = [];
    if (!isOwner) {
      params.push(user.id);
      conditions.push(`requested_by = $${params.length}`);
    }
    if (validStatus) {
      params.push(validStatus);
      conditions.push(`status = $${params.length}`);
    }
    const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const [{ rows }, { rows: cntRows }] = await Promise.all([
      pool.query(
        `SELECT * FROM approval_requests ${whereSql} ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, created_at DESC LIMIT 120`,
        params
      ),
      isOwner
        ? pool.query("SELECT COUNT(*)::int AS cnt FROM approval_requests WHERE status = 'pending'")
        : pool.query(
            "SELECT COUNT(*)::int AS cnt FROM approval_requests WHERE status = 'pending' AND requested_by = $1",
            [user.id]
          ),
    ]);
    return sendJson(req, res, 200, {
      approvals: rows.map((r) => formatApprovalRow(r, isOwner)),
      pendingCount: cntRows[0]?.cnt || 0,
    });
  }

  const approvalApproveMatch = pathname.match(/^\/api\/approvals\/(\d+)\/approve$/);
  if (method === 'POST' && approvalApproveMatch) {
    if (!requireRole(user, ['owner'], req, res)) return;
    const id = Number(approvalApproveMatch[1]);
    const body = await readBody(req);
    const reviewNote = String(body.note || '').trim().slice(0, 180);

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows: found } = await client.query(
        'SELECT * FROM approval_requests WHERE id = $1 FOR UPDATE',
        [id]
      );
      const reqRow = found[0];
      if (!reqRow) throw Object.assign(new Error('Permintaan persetujuan tidak ditemukan.'), { status: 404 });
      if (reqRow.status !== 'pending') {
        throw Object.assign(new Error('Permintaan ini sudah diproses sebelumnya.'), { status: 409 });
      }

      let execResult = null;
      const payload = reqRow.payload && typeof reqRow.payload === 'object' ? reqRow.payload : {};
      if (reqRow.action_type === 'product_edit') {
        execResult = await applyProductEditTx(client, Number(reqRow.target_id), payload, false);
      } else if (reqRow.action_type === 'product_delete') {
        execResult = await applyProductDeleteTx(client, Number(reqRow.target_id));
      } else if (reqRow.action_type === 'ingredient_edit') {
        execResult = await applyIngredientEditTx(client, Number(reqRow.target_id), payload, false);
      } else if (reqRow.action_type === 'ingredient_delete') {
        execResult = await applyIngredientDeleteTx(client, Number(reqRow.target_id));
      } else if (reqRow.action_type === 'order_void') {
        execResult = await applyOrderVoidTx(client, reqRow.target_id, {
          nextStatus: payload.type === 'refunded' ? 'refunded' : 'voided',
          reason: payload.reason || reqRow.reason || 'Disetujui Owner',
          approverId: user.id,
        });
      }

      const { rows: updated } = await client.query(
        `UPDATE approval_requests
         SET status = 'approved', reviewed_by = $1, reviewed_by_name = $2, review_note = $3, reviewed_at = NOW()
         WHERE id = $4
         RETURNING *`,
        [user.id, user.display_name || user.username, reviewNote, id]
      );
      await client.query('COMMIT');

      broadcastSse('approvals-updated', { approvalId: id, status: 'approved' });
      if (reqRow.action_type === 'product_edit' || reqRow.action_type === 'product_delete') {
        broadcastSse('catalog-updated', { productId: Number(reqRow.target_id) });
      } else if (reqRow.action_type === 'ingredient_edit' || reqRow.action_type === 'ingredient_delete') {
        broadcastSse('stock-updated');
        broadcastSse('catalog-updated');
      } else if (reqRow.action_type === 'order_void') {
        broadcastSse('orders-updated', { orderId: reqRow.target_id, status: execResult?.status });
      }

      return sendJson(req, res, 200, {
        ok: true,
        approval: formatApprovalRow(updated[0], true),
        result: execResult,
      });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  const approvalRejectMatch = pathname.match(/^\/api\/approvals\/(\d+)\/reject$/);
  if (method === 'POST' && approvalRejectMatch) {
    if (!requireRole(user, ['owner'], req, res)) return;
    const id = Number(approvalRejectMatch[1]);
    const body = await readBody(req);
    const reviewNote = String(body.note || '').trim().slice(0, 180) || 'Ditolak oleh Owner';

    const { rows } = await pool.query(
      `UPDATE approval_requests
       SET status = 'rejected', reviewed_by = $1, reviewed_by_name = $2, review_note = $3, reviewed_at = NOW()
       WHERE id = $4 AND status = 'pending'
       RETURNING *`,
      [user.id, user.display_name || user.username, reviewNote, id]
    );
    if (!rows[0]) {
      return sendJson(req, res, 404, { error: 'Permintaan tidak ditemukan atau sudah diproses.' });
    }
    broadcastSse('approvals-updated', { approvalId: id, status: 'rejected' });
    return sendJson(req, res, 200, { ok: true, approval: formatApprovalRow(rows[0], true) });
  }

  // --- KASBON KARYAWAN / STAFF TAB (Piutang Staf & Pelunasan Potong Gaji) ---
  if (method === 'GET' && pathname === '/api/staff-tabs') {
    if (!requireRole(user, ['kasir', 'manager', 'owner'], req, res)) return;
    const outletFilter = resolveUserOutlet(user, searchParams.get('outlet'), true);
    const statusParam = String(searchParams.get('status') || 'all').toLowerCase();
    const conditions = [
      "payment_method = 'staff_tab'",
      "status NOT IN ('voided', 'refunded', 'open_bill')",
    ];
    const params = [];
    if (outletFilter !== 'all') {
      params.push(outletFilter);
      conditions.push(`outlet_slug = $${params.length}`);
    }
    if (statusParam === 'unpaid') conditions.push('payment_paid = FALSE');
    else if (statusParam === 'paid') conditions.push('payment_paid = TRUE');

    const [{ rows: oRows }, { rows: userRows }] = await Promise.all([
      pool.query(
        `SELECT * FROM orders WHERE ${conditions.join(' AND ')} ORDER BY payment_paid ASC, created_at DESC LIMIT 300`,
        params
      ),
      pool.query('SELECT id, display_name, username, role, outlet_slug FROM users WHERE active = TRUE ORDER BY display_name ASC'),
    ]);

    const orderIds = oRows.map((o) => o.id);
    const itemsByOrder = new Map();
    if (orderIds.length > 0) {
      const { rows: iRows } = await pool.query(
        'SELECT * FROM order_items WHERE order_id = ANY($1::text[]) ORDER BY id ASC',
        [orderIds]
      );
      for (const it of iRows) {
        if (!itemsByOrder.has(it.order_id)) itemsByOrder.set(it.order_id, []);
        itemsByOrder.get(it.order_id).push(it);
      }
    }

    const includeHpp = user.role === 'owner';
    const formattedOrders = oRows.map((o) => formatOrderRow(o, itemsByOrder.get(o.id) || [], includeHpp));

    const byEmployee = new Map();
    let unpaidTotal = 0;
    let unpaidCount = 0;
    let paidTotal = 0;
    let paidCount = 0;
    const SYSTEM_DEFAULT_USERNAMES = new Set(['kasir_blokm', 'kasir_subud', 'kepala', 'owner']);
    const staffNameSet = new Set(
      userRows
        .filter((u) => !SYSTEM_DEFAULT_USERNAMES.has(String(u.username || '').toLowerCase()))
        .map((u) => String(u.display_name || u.username || '').trim())
        .filter(Boolean)
    );

    for (const o of formattedOrders) {
      const rawName = String(o.payment?.employeeName || o.customerName || 'Karyawan').trim();
      if (rawName) staffNameSet.add(rawName);
      const key = rawName.toLowerCase();
      if (!byEmployee.has(key)) {
        byEmployee.set(key, {
          key,
          employeeName: rawName,
          outlets: new Set(),
          unpaidCount: 0,
          unpaidTotal: 0,
          paidCount: 0,
          paidTotal: 0,
          lastOrderAt: o.createdAt,
          unpaidOrderIds: [],
          orders: [],
        });
      }
      const g = byEmployee.get(key);
      g.outlets.add(o.outletSlug || 'blok-m');
      if (new Date(o.createdAt) > new Date(g.lastOrderAt)) g.lastOrderAt = o.createdAt;
      if (o.payment?.paid) {
        g.paidCount += 1;
        g.paidTotal += Number(o.total) || 0;
        paidCount += 1;
        paidTotal += Number(o.total) || 0;
      } else {
        g.unpaidCount += 1;
        g.unpaidTotal += Number(o.total) || 0;
        g.unpaidOrderIds.push(o.id);
        unpaidCount += 1;
        unpaidTotal += Number(o.total) || 0;
      }
      g.orders.push(o);
    }

    const employees = Array.from(byEmployee.values())
      .map((g) => ({
        ...g,
        outlets: Array.from(g.outlets),
      }))
      .sort((a, b) => b.unpaidTotal - a.unpaidTotal || b.paidTotal - a.paidTotal);

    return sendJson(req, res, 200, {
      summary: {
        unpaidTotal,
        unpaidCount,
        paidTotal,
        paidCount,
        employeeCount: employees.filter((e) => e.unpaidCount > 0).length,
      },
      employees,
      orders: formattedOrders,
      staffNames: Array.from(staffNameSet).sort((a, b) => a.localeCompare(b)),
    });
  }

  if (method === 'POST' && pathname === '/api/staff-tabs/settle') {
    if (!requireRole(user, ['owner'], req, res)) return;
    const body = await readBody(req);
    const settlementMethod = ['payroll_deduction', 'cash', 'transfer'].includes(body.settlementMethod)
      ? body.settlementMethod
      : 'payroll_deduction';
    const note = String(body.note || '').trim().slice(0, 160);
    const labelMap = {
      payroll_deduction: 'Kasbon Staf · Potong Gaji',
      cash: 'Kasbon Staf · Lunas Tunai',
      transfer: 'Kasbon Staf · Lunas Transfer',
    };
    const nextLabel = labelMap[settlementMethod];
    const orderIds = Array.isArray(body.orderIds)
      ? body.orderIds.map((s) => String(s).trim()).filter(Boolean)
      : [];
    const employeeName = String(body.employeeName || '').trim();
    if (orderIds.length === 0 && !employeeName) {
      return sendJson(req, res, 400, { error: 'Pilih transaksi atau nama karyawan yang akan dilunasi.' });
    }

    const settlementPatch = {
      settledAt: new Date().toISOString(),
      settledBy: user.id,
      settledByName: user.display_name || user.username,
      settlementMethod,
      settlementNote: note || (settlementMethod === 'payroll_deduction' ? 'Dipotong saat gajian' : 'Pelunasan kasbon'),
    };

    let updatedRows;
    if (orderIds.length > 0) {
      const resDb = await pool.query(
        `UPDATE orders
         SET payment_paid = TRUE,
             payment_label = $1,
             payment_meta = payment_meta || $2::jsonb,
             updated_at = NOW()
         WHERE id = ANY($3::text[])
           AND payment_method = 'staff_tab'
           AND payment_paid = FALSE
           AND status NOT IN ('voided', 'refunded', 'open_bill')
         RETURNING id, total`,
        [nextLabel, JSON.stringify(settlementPatch), orderIds]
      );
      updatedRows = resDb.rows;
    } else {
      const outletFilter = normalizeOutletFilter(body.outletSlug);
      const resDb = await pool.query(
        `UPDATE orders
         SET payment_paid = TRUE,
             payment_label = $1,
             payment_meta = payment_meta || $2::jsonb,
             updated_at = NOW()
         WHERE payment_method = 'staff_tab'
           AND payment_paid = FALSE
           AND status NOT IN ('voided', 'refunded', 'open_bill')
           AND LOWER(TRIM(COALESCE(payment_meta->>'employeeName', customer_name, ''))) = LOWER($3)
           AND ($4 = 'all' OR outlet_slug = $4)
         RETURNING id, total`,
        [nextLabel, JSON.stringify(settlementPatch), employeeName, outletFilter]
      );
      updatedRows = resDb.rows;
    }

    if (updatedRows.length === 0) {
      return sendJson(req, res, 404, { error: 'Tidak ada kasbon belum lunas yang cocok untuk dilunasi.' });
    }
    const settledTotal = updatedRows.reduce((acc, r) => acc + Number(r.total || 0), 0);
    broadcastSse('orders-updated', { staffTabSettled: updatedRows.length });
    return sendJson(req, res, 200, {
      ok: true,
      settledCount: updatedRows.length,
      settledTotal,
      settlementMethod,
      label: nextLabel,
    });
  }

  const ingAdjustMatch = pathname.match(/^\/api\/ingredients\/(\d+)\/adjust$/);
  if (method === 'POST' && ingAdjustMatch) {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const id = Number(ingAdjustMatch[1]);
    const body = await readBody(req);
    const type = ['in', 'out', 'waste'].includes(body.type) ? body.type : 'in';
    const qty = Math.abs(Number(body.qty) || 0);
    const note = String(body.note || '').trim().slice(0, 100);
    if (qty <= 0) return sendJson(req, res, 400, { error: 'Jumlah perubahan harus lebih dari 0.' });
    const delta = type === 'in' ? qty : -qty;

    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'UPDATE ingredients SET stock_qty = GREATEST(0, stock_qty + $1), updated_at = NOW() WHERE id = $2 RETURNING *',
        [delta, id]
      );
      if (!rows[0]) {
        throw Object.assign(new Error('Bahan baku tidak ditemukan.'), { status: 404 });
      }
      await client.query(
        'INSERT INTO stock_movements (ingredient_id, type, qty_delta, note, created_by) VALUES ($1,$2,$3,$4,$5)',
        [id, type, delta, note || (type === 'in' ? 'Stok masuk' : type === 'waste' ? 'Waste / rusak' : 'Pemakaian'), user.id]
      );
      await client.query('COMMIT');
      broadcastSse('stock-updated');
      return sendJson(req, res, 200, { ingredient: sanitizeIngredientRow(rows[0], user.role === 'owner') });
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  // --- OPERATIONAL EXPENSES (Manager can record, Owner can view/delete) ---
  if (method === 'GET' && pathname === '/api/expenses') {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const outletFilter = normalizeOutletFilter(searchParams.get('outlet'));
    const { rows } =
      outletFilter === 'all'
        ? await pool.query(
            `SELECT e.*, u.display_name AS actor_name
             FROM expenses e
             LEFT JOIN users u ON u.id = e.created_by
             ORDER BY e.expense_date DESC, e.created_at DESC
             LIMIT 100`
          )
        : await pool.query(
            `SELECT e.*, u.display_name AS actor_name
             FROM expenses e
             LEFT JOIN users u ON u.id = e.created_by
             WHERE e.outlet_slug = $1
             ORDER BY e.expense_date DESC, e.created_at DESC
             LIMIT 100`,
            [outletFilter]
          );
    return sendJson(req, res, 200, { expenses: rows });
  }

  if (method === 'POST' && pathname === '/api/expenses') {
    if (!requireRole(user, ['manager', 'owner'], req, res)) return;
    const body = await readBody(req);
    const outletSlug = normalizeOutletSlug(body.outletSlug);
    const category = String(body.category || 'Lainnya').trim().slice(0, 40);
    const description = String(body.description || '').trim().slice(0, 120);
    const amount = Math.round(Number(body.amount) || 0);
    const expenseDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.expenseDate || ''))
      ? body.expenseDate
      : new Date().toISOString().slice(0, 10);
    if (!description || amount <= 0) {
      return sendJson(req, res, 400, { error: 'Keterangan dan nominal biaya wajib diisi.' });
    }
    const { rows } = await pool.query(
      'INSERT INTO expenses (outlet_slug, expense_date, category, description, amount, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *',
      [outletSlug, expenseDate, category, description, amount, user.id]
    );
    return sendJson(req, res, 201, { expense: rows[0] });
  }

  const expDelMatch = pathname.match(/^\/api\/expenses\/(\d+)$/);
  if (method === 'DELETE' && expDelMatch) {
    if (!requireRole(user, ['owner'], req, res)) return;
    await pool.query('DELETE FROM expenses WHERE id = $1', [Number(expDelMatch[1])]);
    return sendJson(req, res, 200, { ok: true });
  }

  // --- OWNER PROFIT & LOSS REPORT (Power BI-grade P&L, Trends, Peak Hours, Mix & Multi-Outlet) ---
  if (method === 'GET' && pathname === '/api/reports/profit') {
    if (!requireRole(user, ['owner'], req, res)) return;
    const rawRange = searchParams.get('range') || '7d';
    const range = ['today', '7d', '30d', '90d', 'all', 'custom'].includes(rawRange) ? rawRange : '7d';
    const outletFilter = normalizeOutletFilter(searchParams.get('outlet'));
    const rawPay = searchParams.get('payment') || 'all';
    const paymentFilter = ['qris', 'edc_bca', 'cash', 'split'].includes(rawPay) ? rawPay : 'all';
    const rawSource = searchParams.get('source') || 'all';
    const sourceFilter = ['kasir', 'table'].includes(rawSource) ? rawSource : 'all';
    const rawOrderType = searchParams.get('orderType') || 'all';
    const orderTypeFilter = ['dine-in', 'takeaway'].includes(rawOrderType) ? rawOrderType : 'all';
    const rawCat = searchParams.get('category') || 'all';
    const categoryFilter = ['coffee', 'non-coffee', 'pastry'].includes(rawCat) ? rawCat : 'all';

    const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
    let startDate = isoDateRe.test(searchParams.get('startDate') || '') ? searchParams.get('startDate') : '';
    let endDate = isoDateRe.test(searchParams.get('endDate') || '') ? searchParams.get('endDate') : '';
    if (startDate && endDate && startDate > endDate) {
      [startDate, endDate] = [endDate, startDate];
    }
    const useCustomRange = range === 'custom' && Boolean(startDate || endDate);

    // Parameterized order filter builder
    const buildOrderWhere = ({ alias = '', includeOutlet = true, dateSqlOverride = null } = {}) => {
      const p = alias ? `${alias}.` : '';
      const clauses = [];
      const params = [];
      const push = (val) => {
        params.push(val);
        return `$${params.length}`;
      };

      if (dateSqlOverride) {
        clauses.push(dateSqlOverride.replace(/created_at/g, `${p}created_at`));
      } else if (useCustomRange) {
        if (startDate) clauses.push(`(${p}created_at AT TIME ZONE 'Asia/Jakarta')::date >= ${push(startDate)}::date`);
        if (endDate) clauses.push(`(${p}created_at AT TIME ZONE 'Asia/Jakarta')::date <= ${push(endDate)}::date`);
      } else {
        clauses.push(getDateRangeFilter(range).replace(/created_at/g, `${p}created_at`));
      }

      if (includeOutlet && outletFilter !== 'all') clauses.push(`${p}outlet_slug = ${push(outletFilter)}`);
      if (paymentFilter !== 'all') clauses.push(`${p}payment_method = ${push(paymentFilter)}`);
      if (sourceFilter !== 'all') clauses.push(`${p}source = ${push(sourceFilter)}`);
      if (orderTypeFilter !== 'all') clauses.push(`${p}order_type = ${push(orderTypeFilter)}`);
      if (categoryFilter !== 'all') {
        clauses.push(
          `EXISTS (SELECT 1 FROM order_items oi_f LEFT JOIN product_catalog pc_f ON pc_f.product_id = oi_f.product_id WHERE oi_f.order_id = ${p}id AND COALESCE(pc_f.category_slug, 'coffee') = ${push(categoryFilter)})`
        );
      }
      return { sql: clauses.join(' AND '), params };
    };

    const buildExpenseWhere = ({ includeOutlet = true, dateSqlOverride = null } = {}) => {
      const clauses = [];
      const params = [];
      const push = (val) => {
        params.push(val);
        return `$${params.length}`;
      };
      if (dateSqlOverride) {
        clauses.push(dateSqlOverride);
      } else if (useCustomRange) {
        if (startDate) clauses.push(`expense_date >= ${push(startDate)}::date`);
        if (endDate) clauses.push(`expense_date <= ${push(endDate)}::date`);
      } else {
        clauses.push(getExpenseRangeFilter(range));
      }
      if (includeOutlet && outletFilter !== 'all') clauses.push(`outlet_slug = ${push(outletFilter)}`);
      return { sql: clauses.join(' AND '), params };
    };

    // Previous period filter for period-over-period delta badges
    let prevOrderFilter = null;
    let prevExpFilter = null;
    if (range === 'today') {
      prevOrderFilter =
        "created_at >= (date_trunc('day', NOW() AT TIME ZONE 'Asia/Jakarta') - INTERVAL '1 day') AT TIME ZONE 'Asia/Jakarta' AND created_at < date_trunc('day', NOW() AT TIME ZONE 'Asia/Jakarta') AT TIME ZONE 'Asia/Jakarta'";
      prevExpFilter = "expense_date = ((NOW() AT TIME ZONE 'Asia/Jakarta')::date - INTERVAL '1 day')";
    } else if (range === '7d') {
      prevOrderFilter =
        "created_at >= NOW() - INTERVAL '14 days' AND created_at < NOW() - INTERVAL '7 days'";
      prevExpFilter =
        "expense_date >= ((NOW() AT TIME ZONE 'Asia/Jakarta')::date - INTERVAL '13 days') AND expense_date < ((NOW() AT TIME ZONE 'Asia/Jakarta')::date - INTERVAL '6 days')";
    } else if (range === '30d') {
      prevOrderFilter =
        "created_at >= NOW() - INTERVAL '60 days' AND created_at < NOW() - INTERVAL '30 days'";
      prevExpFilter =
        "expense_date >= ((NOW() AT TIME ZONE 'Asia/Jakarta')::date - INTERVAL '59 days') AND expense_date < ((NOW() AT TIME ZONE 'Asia/Jakarta')::date - INTERVAL '29 days')";
    } else if (range === '90d') {
      prevOrderFilter =
        "created_at >= NOW() - INTERVAL '180 days' AND created_at < NOW() - INTERVAL '90 days'";
      prevExpFilter =
        "expense_date >= ((NOW() AT TIME ZONE 'Asia/Jakarta')::date - INTERVAL '179 days') AND expense_date < ((NOW() AT TIME ZONE 'Asia/Jakarta')::date - INTERVAL '89 days')";
    }

    const qOrders = buildOrderWhere();
    const qExp = buildExpenseWhere();
    const qTopMenus = buildOrderWhere({ alias: 'o' });
    const topMenusCatSql =
      categoryFilter !== 'all'
        ? ` AND COALESCE(pc.category_slug, 'coffee') = $${qTopMenus.params.push(categoryFilter)}`
        : '';
    const qCatMix = buildOrderWhere({ alias: 'o' });
    const qByOutletOrd = buildOrderWhere({ includeOutlet: false });
    const qByOutletExp = buildExpenseWhere({ includeOutlet: false });
    const qPrevOrd = prevOrderFilter ? buildOrderWhere({ dateSqlOverride: prevOrderFilter }) : null;
    const qPrevExp = prevExpFilter ? buildExpenseWhere({ dateSqlOverride: prevExpFilter }) : null;

    const [
      ordersRes,
      expRowsRes,
      topMenusRes,
      categoryMixRes,
      byOutletOrdersRes,
      byOutletExpRes,
      prevOrdersRes,
      prevExpRes,
    ] = await Promise.all([
      pool.query(
        `SELECT status, outlet_slug, source, order_type, subtotal, discount, tax, total, total_hpp, payment_method, payment_paid, payment_meta,
                to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS jkt_day,
                EXTRACT(HOUR FROM created_at AT TIME ZONE 'Asia/Jakarta')::int AS jkt_hour
         FROM orders
         WHERE ${qOrders.sql}
         ORDER BY created_at ASC`,
        qOrders.params
      ),
      pool.query(
        `SELECT category, outlet_slug, amount, to_char(expense_date, 'YYYY-MM-DD') AS exp_day
         FROM expenses
         WHERE ${qExp.sql}`,
        qExp.params
      ),
      pool.query(
        `SELECT
           oi.product_name AS name,
           COALESCE(pc.category_slug, 'coffee') AS category_slug,
           SUM(oi.qty)::int AS qty_sold,
           SUM(oi.qty * oi.unit_price)::bigint AS revenue,
           SUM(oi.qty * oi.unit_hpp)::bigint AS hpp,
           SUM(oi.qty * (oi.unit_price - oi.unit_hpp))::bigint AS gross_profit
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         LEFT JOIN product_catalog pc ON pc.product_id = oi.product_id
         WHERE o.payment_paid = TRUE
           AND o.status NOT IN ('voided', 'refunded', 'open_bill')
           AND ${qTopMenus.sql}${topMenusCatSql}
         GROUP BY oi.product_name, COALESCE(pc.category_slug, 'coffee')
         ORDER BY gross_profit DESC
         LIMIT 20`,
        qTopMenus.params
      ),
      pool.query(
        `SELECT
           COALESCE(pc.category_slug, 'coffee') AS category_slug,
           SUM(oi.qty)::int AS qty_sold,
           SUM(oi.qty * oi.unit_price)::bigint AS revenue,
           SUM(oi.qty * oi.unit_hpp)::bigint AS hpp,
           SUM(oi.qty * (oi.unit_price - oi.unit_hpp))::bigint AS gross_profit
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         LEFT JOIN product_catalog pc ON pc.product_id = oi.product_id
         WHERE o.payment_paid = TRUE
           AND o.status NOT IN ('voided', 'refunded', 'open_bill')
           AND ${qCatMix.sql}
         GROUP BY COALESCE(pc.category_slug, 'coffee')
         ORDER BY revenue DESC`,
        qCatMix.params
      ),
      pool.query(
        `SELECT
           outlet_slug,
           COUNT(*)::int AS paid_orders,
           COALESCE(SUM(subtotal - discount), 0)::bigint AS net_sales,
           COALESCE(SUM(total_hpp), 0)::bigint AS total_hpp,
           COALESCE(SUM(total), 0)::bigint AS total_collected
         FROM orders
         WHERE payment_paid = TRUE
           AND status NOT IN ('voided', 'refunded', 'open_bill')
           AND ${qByOutletOrd.sql}
         GROUP BY outlet_slug`,
        qByOutletOrd.params
      ),
      pool.query(
        `SELECT outlet_slug, COALESCE(SUM(amount), 0)::bigint AS total_expenses
         FROM expenses
         WHERE ${qByOutletExp.sql}
         GROUP BY outlet_slug`,
        qByOutletExp.params
      ),
      qPrevOrd
        ? pool.query(
            `SELECT
               COUNT(*)::int AS paid_orders,
               COALESCE(SUM(subtotal - discount), 0)::bigint AS net_sales,
               COALESCE(SUM(total_hpp), 0)::bigint AS total_hpp
             FROM orders
             WHERE payment_paid = TRUE
               AND status NOT IN ('voided', 'refunded', 'open_bill')
               AND ${qPrevOrd.sql}`,
            qPrevOrd.params
          )
        : Promise.resolve({ rows: [] }),
      qPrevExp
        ? pool.query(
            `SELECT COALESCE(SUM(amount), 0)::bigint AS total_expenses FROM expenses WHERE ${qPrevExp.sql}`,
            qPrevExp.params
          )
        : Promise.resolve({ rows: [] }),
    ]);

    const paidOrders = ordersRes.rows.filter(
      (o) => o.payment_paid && !['voided', 'refunded', 'open_bill'].includes(o.status)
    );
    const voidOrders = ordersRes.rows.filter((o) => ['voided', 'refunded'].includes(o.status));
    const grossSales = paidOrders.reduce((acc, o) => acc + Number(o.subtotal || 0), 0);
    const totalDiscount = paidOrders.reduce((acc, o) => acc + Number(o.discount || 0), 0);
    const netSales = grossSales - totalDiscount;
    const totalTax = paidOrders.reduce((acc, o) => acc + Number(o.tax || 0), 0);
    const totalCollected = paidOrders.reduce((acc, o) => acc + Number(o.total || 0), 0);
    const totalHpp = paidOrders.reduce((acc, o) => acc + Number(o.total_hpp || 0), 0);
    const grossProfit = netSales - totalHpp;
    const totalExpenses = expRowsRes.rows.reduce((acc, e) => acc + Number(e.amount || 0), 0);
    const netProfit = grossProfit - totalExpenses;
    const grossMarginPct = netSales > 0 ? Number(((grossProfit / netSales) * 100).toFixed(1)) : 0;
    const netMarginPct = netSales > 0 ? Number(((netProfit / netSales) * 100).toFixed(1)) : 0;
    const avgOrderValue = paidOrders.length > 0 ? Math.round(netSales / paidOrders.length) : 0;
    const cogsRatioPct = netSales > 0 ? Number(((totalHpp / netSales) * 100).toFixed(1)) : 0;
    const expenseRatioPct = netSales > 0 ? Number(((totalExpenses / netSales) * 100).toFixed(1)) : 0;
    const breakEvenPct =
      totalExpenses > 0 ? Math.round((grossProfit / totalExpenses) * 100) : grossProfit > 0 ? 100 : 0;
    const paymentBreakdown = accumulatePaymentBreakdown(paidOrders);

    // Build timeSeries (hourly for 'today', daily for '7d'/'30d'/'all')
    const shortDayLabel = (isoDay) => {
      const parts = String(isoDay).split('-');
      if (parts.length !== 3) return isoDay;
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
      return `${Number(parts[2])} ${months[Number(parts[1]) - 1] || parts[1]}`;
    };

    const timeMap = new Map();
    if (range === 'today') {
      for (let h = 7; h <= 23; h += 1) {
        const key = String(h).padStart(2, '0');
        timeMap.set(key, {
          key,
          label: `${key}:00`,
          netSales: 0,
          totalHpp: 0,
          grossProfit: 0,
          expenses: 0,
          netProfit: 0,
          orders: 0,
        });
      }
      for (const o of paidOrders) {
        const h = Math.max(7, Math.min(23, Number(o.jkt_hour) || 7));
        const key = String(h).padStart(2, '0');
        const b = timeMap.get(key);
        const ns = Number(o.subtotal || 0) - Number(o.discount || 0);
        const hpp = Number(o.total_hpp || 0);
        b.netSales += ns;
        b.totalHpp += hpp;
        b.grossProfit += ns - hpp;
        b.orders += 1;
      }
      // Spread today's daily expense smoothly on the latest active/closing bucket or evenly so netProfit reflects cost
      const activeBuckets = [...timeMap.values()].filter((b) => b.orders > 0);
      if (totalExpenses > 0 && activeBuckets.length > 0) {
        const perBucket = Math.round(totalExpenses / activeBuckets.length);
        for (const b of activeBuckets) b.expenses += perBucket;
      }
      for (const b of timeMap.values()) b.netProfit = b.grossProfit - b.expenses;
    } else {
      const daysBack = range === '7d' ? 7 : range === '30d' ? 30 : range === '90d' ? 90 : 0;
      if (useCustomRange && startDate && endDate) {
        const startMs = Date.parse(`${startDate}T00:00:00Z`);
        const endMs = Date.parse(`${endDate}T00:00:00Z`);
        const spanDays = Math.floor((endMs - startMs) / 86400000) + 1;
        if (Number.isFinite(spanDays) && spanDays >= 1 && spanDays <= 92) {
          for (let i = 0; i < spanDays; i += 1) {
            const key = new Date(startMs + i * 86400000).toISOString().slice(0, 10);
            timeMap.set(key, {
              key,
              label: shortDayLabel(key),
              netSales: 0,
              totalHpp: 0,
              grossProfit: 0,
              expenses: 0,
              netProfit: 0,
              orders: 0,
            });
          }
        }
      } else if (daysBack > 0) {
        const nowJkt = new Date(Date.now() + 7 * 3600 * 1000);
        for (let i = daysBack - 1; i >= 0; i -= 1) {
          const d = new Date(nowJkt.getTime() - i * 86400000);
          const key = d.toISOString().slice(0, 10);
          timeMap.set(key, {
            key,
            label: shortDayLabel(key),
            netSales: 0,
            totalHpp: 0,
            grossProfit: 0,
            expenses: 0,
            netProfit: 0,
            orders: 0,
          });
        }
      }
      const ensureDay = (key) => {
        if (!timeMap.has(key)) {
          timeMap.set(key, {
            key,
            label: shortDayLabel(key),
            netSales: 0,
            totalHpp: 0,
            grossProfit: 0,
            expenses: 0,
            netProfit: 0,
            orders: 0,
          });
        }
        return timeMap.get(key);
      };
      for (const o of paidOrders) {
        const b = ensureDay(o.jkt_day);
        const ns = Number(o.subtotal || 0) - Number(o.discount || 0);
        const hpp = Number(o.total_hpp || 0);
        b.netSales += ns;
        b.totalHpp += hpp;
        b.grossProfit += ns - hpp;
        b.orders += 1;
      }
      for (const e of expRowsRes.rows) {
        const b = ensureDay(e.exp_day);
        b.expenses += Number(e.amount || 0);
      }
      for (const b of timeMap.values()) b.netProfit = b.grossProfit - b.expenses;
    }

    const timeSeries = [...timeMap.values()].sort((a, b) => a.key.localeCompare(b.key));

    // Peak Hours (07:00 - 23:00 WIB)
    const hourBuckets = Array.from({ length: 17 }, (_, idx) => {
      const h = idx + 7;
      return { hour: h, label: `${String(h).padStart(2, '0')}:00`, orders: 0, netSales: 0 };
    });
    for (const o of paidOrders) {
      const h = Number(o.jkt_hour);
      if (h >= 7 && h <= 23) {
        const b = hourBuckets[h - 7];
        b.orders += 1;
        b.netSales += Number(o.subtotal || 0) - Number(o.discount || 0);
      }
    }

    // Expense breakdown by category
    const expCatMap = new Map();
    for (const e of expRowsRes.rows) {
      const cat = e.category || 'Lainnya';
      expCatMap.set(cat, (expCatMap.get(cat) || 0) + Number(e.amount || 0));
    }
    const expenseBreakdown = [...expCatMap.entries()]
      .map(([category, amount]) => ({ category, amount }))
      .sort((a, b) => b.amount - a.amount);

    // By-outlet complete P&L (with expenses & netProfit)
    const expByOutletMap = new Map(
      byOutletExpRes.rows.map((r) => [r.outlet_slug, Number(r.total_expenses || 0)])
    );
    const byOutletMap = new Map(byOutletOrdersRes.rows.map((r) => [r.outlet_slug, r]));
    const outletSlugs = [...new Set(['blok-m', 'subud', ...byOutletMap.keys(), ...expByOutletMap.keys()])];
    const byOutlet = outletSlugs.map((slug) => {
      const row = byOutletMap.get(slug);
      const oNet = Number(row?.net_sales || 0);
      const oHpp = Number(row?.total_hpp || 0);
      const oGross = oNet - oHpp;
      const oExp = expByOutletMap.get(slug) || 0;
      return {
        outletSlug: slug,
        paidOrders: Number(row?.paid_orders || 0),
        netSales: oNet,
        totalHpp: oHpp,
        grossProfit: oGross,
        expenses: oExp,
        netProfit: oGross - oExp,
        totalCollected: Number(row?.total_collected || 0),
      };
    });

    // Period-over-period comparison
    let prevPeriod = null;
    if (prevOrdersRes.rows[0]) {
      const pNetSales = Number(prevOrdersRes.rows[0].net_sales || 0);
      const pHpp = Number(prevOrdersRes.rows[0].total_hpp || 0);
      const pGross = pNetSales - pHpp;
      const pExp = Number(prevExpRes.rows[0]?.total_expenses || 0);
      prevPeriod = {
        paidOrders: Number(prevOrdersRes.rows[0].paid_orders || 0),
        netSales: pNetSales,
        grossProfit: pGross,
        netProfit: pGross - pExp,
      };
    }

    // Channel & Service breakdown
    const channelMix = { kasir: { orders: 0, netSales: 0 }, table: { orders: 0, netSales: 0 } };
    const serviceMix = { dineIn: { orders: 0, netSales: 0 }, takeaway: { orders: 0, netSales: 0 } };
    for (const o of paidOrders) {
      const ns = Number(o.subtotal || 0) - Number(o.discount || 0);
      if (o.source === 'table') {
        channelMix.table.orders += 1;
        channelMix.table.netSales += ns;
      } else {
        channelMix.kasir.orders += 1;
        channelMix.kasir.netSales += ns;
      }
      if (o.order_type === 'takeaway') {
        serviceMix.takeaway.orders += 1;
        serviceMix.takeaway.netSales += ns;
      } else {
        serviceMix.dineIn.orders += 1;
        serviceMix.dineIn.netSales += ns;
      }
    }

    return sendJson(req, res, 200, {
      range,
      outlet: outletFilter,
      filters: {
        range,
        startDate,
        endDate,
        outlet: outletFilter,
        payment: paymentFilter,
        source: sourceFilter,
        orderType: orderTypeFilter,
        category: categoryFilter,
      },
      channelMix,
      serviceMix,
      paidOrders: paidOrders.length,
      voidCount: voidOrders.length,
      voidAmount: voidOrders.reduce((acc, o) => acc + Number(o.total || 0), 0),
      grossSales,
      totalDiscount,
      netSales,
      totalTax,
      totalCollected,
      totalHpp,
      grossProfit,
      grossMarginPct,
      totalExpenses,
      netProfit,
      netMarginPct,
      avgOrderValue,
      cogsRatioPct,
      expenseRatioPct,
      breakEvenPct,
      prevPeriod,
      paymentBreakdown,
      timeSeries,
      hourlySales: hourBuckets,
      categoryMix: categoryMixRes.rows.map((c) => ({
        categorySlug: c.category_slug,
        qtySold: c.qty_sold,
        revenue: Number(c.revenue),
        hpp: Number(c.hpp),
        grossProfit: Number(c.gross_profit),
      })),
      expenseBreakdown,
      byOutlet,
      topMenus: topMenusRes.rows.map((m) => ({
        name: m.name,
        categorySlug: m.category_slug || 'coffee',
        qtySold: m.qty_sold,
        revenue: Number(m.revenue),
        hpp: Number(m.hpp),
        grossProfit: Number(m.gross_profit),
      })),
    });
  }

  // --- OWNER STAFF / ROLE MANAGEMENT ---
  if (method === 'GET' && pathname === '/api/users') {
    if (!requireRole(user, ['owner'], req, res)) return;
    const { rows } = await pool.query(
      'SELECT id, username, display_name, role, outlet_slug, active, created_at FROM users ORDER BY id ASC'
    );
    return sendJson(req, res, 200, { users: rows });
  }

  if (method === 'POST' && pathname === '/api/users') {
    if (!requireRole(user, ['owner'], req, res)) return;
    const body = await readBody(req);
    const username = String(body.username || '').trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
    const displayName = String(body.displayName || '').trim().slice(0, 50);
    const role = ['kasir', 'manager', 'owner'].includes(body.role) ? body.role : 'kasir';
    const rawOutlet = String(body.outletSlug || '').trim().toLowerCase();
    // Kasir accounts are strictly locked to a specific branch (blok-m or subud)
    const outletSlug =
      role === 'kasir'
        ? rawOutlet === 'subud'
          ? 'subud'
          : 'blok-m'
        : ['all', 'blok-m', 'subud'].includes(rawOutlet)
          ? rawOutlet
          : 'all';
    const pin = String(body.pin || '').trim();
    if (!username || !displayName || !/^\d{4,6}$/.test(pin)) {
      return sendJson(req, res, 400, { error: 'Username, nama, dan PIN 4–6 digit wajib diisi.' });
    }
    const { rows } = await pool.query(
      'INSERT INTO users (username, display_name, role, outlet_slug, pin_hash) VALUES ($1,$2,$3,$4,$5) RETURNING id, username, display_name, role, outlet_slug, active, created_at',
      [username, displayName, role, outletSlug, hashPin(pin)]
    );
    return sendJson(req, res, 201, { user: rows[0] });
  }

  const userPatchMatch = pathname.match(/^\/api\/users\/(\d+)$/);
  if (method === 'PATCH' && userPatchMatch) {
    if (!requireRole(user, ['owner'], req, res)) return;
    const targetId = Number(userPatchMatch[1]);
    const body = await readBody(req);
    if (body.active === false && targetId === user.id) {
      return sendJson(req, res, 400, { error: 'Tidak dapat menonaktifkan akun Anda sendiri.' });
    }
    if (body.outletSlug !== undefined) {
      const { rows: targetRows } = await pool.query('SELECT role FROM users WHERE id = $1', [targetId]);
      const targetRole = targetRows[0]?.role;
      const rawOutlet = String(body.outletSlug || '').trim().toLowerCase();
      const nextOutlet =
        targetRole === 'kasir'
          ? rawOutlet === 'subud'
            ? 'subud'
            : 'blok-m'
          : ['all', 'blok-m', 'subud'].includes(rawOutlet)
            ? rawOutlet
            : 'all';
      await pool.query('UPDATE users SET outlet_slug = $1 WHERE id = $2', [nextOutlet, targetId]);
    }
    if (body.pin) {
      const pin = String(body.pin).trim();
      if (!/^\d{4,6}$/.test(pin)) {
        return sendJson(req, res, 400, { error: 'PIN baru harus 4–6 digit angka.' });
      }
      await pool.query('UPDATE users SET pin_hash = $1 WHERE id = $2', [hashPin(pin), targetId]);
    }
    if (typeof body.active === 'boolean') {
      await pool.query('UPDATE users SET active = $1 WHERE id = $2', [body.active, targetId]);
      if (!body.active) {
        await pool.query('DELETE FROM sessions WHERE user_id = $1', [targetId]);
      }
    }
    const { rows } = await pool.query(
      'SELECT id, username, display_name, role, outlet_slug, active, created_at FROM users WHERE id = $1',
      [targetId]
    );
    return sendJson(req, res, 200, { user: rows[0] });
  }

  return sendJson(req, res, 404, { error: 'Endpoint tidak ditemukan.' });
}

export async function handleApiRequest(req, res) {
  try {
    await ensureSchemaReady();
    await handleRequest(req, res);
  } catch (err) {
    const status = err?.status || (err?.code === '23505' ? 409 : 500);
    const message =
      err?.code === '23505'
        ? 'Data sudah ada (duplikat).'
        : status >= 500
          ? 'Terjadi kesalahan pada server database.'
          : err.message;
    if (status >= 500) console.error('[Semampire POS API]', err);
    if (!res.headersSent) sendJson(req, res, status, { error: message });
  }
}

async function start() {
  const server = http.createServer(handleApiRequest);
  try {
    await ensureSchemaAndSeed();
    server.listen(PORT, () => {
      console.log(`Semampire POS API listening on http://localhost:${PORT} (PostgreSQL connected)`);
    });
  } catch (err) {
    console.error('[Semampire POS API] Gagal konek ke PostgreSQL:', err.message);
    console.error('Pastikan DATABASE_URL benar atau container Docker jalan: docker compose up -d');
    process.exit(1);
  }
}

const isDirectEntry =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectEntry) {
  start();
}
