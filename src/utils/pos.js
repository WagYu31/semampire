import { encodeQrMatrix } from './qr.js';

const STORAGE_PRICES_KEY = 'cw_pos_prices_v1';
const STORAGE_ORDERS_KEY = 'cw_pos_orders_v1';
const STORAGE_TABLES_KEY = 'cw_pos_tables_v1';
const SYNC_CHANNEL_NAME = 'cw_pos_sync_v1';

export const ORDER_STATUS_META = {
  open_bill: { label: 'Open Bill', customerText: 'Tagihan terbuka, bayar saat selesai' },
  new: { label: 'Pesanan Baru', customerText: 'Pesanan diterima, menunggu konfirmasi barista' },
  preparing: { label: 'Sedang Diracik', customerText: 'Barista sedang meracik minuman Anda' },
  ready: { label: 'Siap Diantar', customerText: 'Pesanan siap dan segera diantar ke meja Anda' },
  completed: { label: 'Selesai', customerText: 'Pesanan telah diantar. Selamat menikmati!' },
  voided: { label: 'Void / Batal', customerText: 'Pesanan dibatalkan' },
  refunded: { label: 'Refund', customerText: 'Dana transaksi telah dikembalikan' },
};

export const DEFAULT_TABLES = Array.from({ length: 12 }, (_, i) => ({
  number: String(i + 1).padStart(2, '0'),
  area: i < 6 ? 'Blok M Slow Bar' : 'Subud Courtyard',
}));

export const CATEGORY_LABELS = {
  all: 'Semua Menu',
  coffee: 'Coffee',
  'non-coffee': 'Non Coffee',
  pastry: 'Pastry & Paket',
};

export function formatIDR(amount) {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  const formatted = new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    maximumFractionDigits: 0,
  }).format(safe);
  return formatted.replace(/^(-?)Rp\s*/, '$1Rp ');
}

/**
 * Deterministic realistic cafe price (Rp 18.000 - Rp 35.000 for cups, Rp 75.000 for 1L bottle)
 * used as editable baseline because src/data/products.js has no price field.
 */
export function getDefaultPrice(product) {
  if (Number.isFinite(Number(product?.price)) && Number(product.price) > 0) {
    return Math.round(Number(product.price));
  }
  const name = (product?.name || '').toLowerCase();
  const cat = product?.categories?.[0]?.slug || '';

  if (name.includes('1 liter') || name.includes('1l')) return 75000;
  if (name.includes('matcha') && name.includes('kyoto')) return 65000;
  if (name.includes('matcha')) return 50000;
  if (name.includes('mont blanc') || name.includes('butterscotch') || name.includes('mocha')) return 38000;
  if (name.includes('latte') || name.includes('refreshment') || name.includes('butterfly')) return 35000;
  if (name.includes('cappuccino')) return 33000;
  if (name.includes('americano') || name.includes('chocolate')) return 30000;
  if (name.includes('kopi susu') || name.includes('banana cake')) return 28000;
  if (name.includes('donat')) return 16000;
  if (cat === 'pastry') return 28000;
  if (cat === 'coffee') return 32000;
  return 30000;
}

export function loadPriceOverrides() {
  try {
    const raw = localStorage.getItem(STORAGE_PRICES_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function savePriceOverrides(overrides) {
  try {
    localStorage.setItem(STORAGE_PRICES_KEY, JSON.stringify(overrides));
    broadcastPosSync('prices-updated');
  } catch {
    // ignore storage quota errors
  }
}

export function loadTables() {
  try {
    const raw = localStorage.getItem(STORAGE_TABLES_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_TABLES;
  } catch {
    return DEFAULT_TABLES;
  }
}

export function saveTables(tables) {
  try {
    localStorage.setItem(STORAGE_TABLES_KEY, JSON.stringify(tables));
    broadcastPosSync('tables-updated');
  } catch {
    // ignore storage quota errors
  }
}

export function loadOrders() {
  try {
    const raw = localStorage.getItem(STORAGE_ORDERS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOrders(orders, eventType = 'orders-updated') {
  try {
    localStorage.setItem(STORAGE_ORDERS_KEY, JSON.stringify(orders));
    broadcastPosSync(eventType);
  } catch {
    // ignore storage quota errors
  }
}

export function appendOrder(newOrder) {
  const existing = loadOrders();
  const updated = [newOrder, ...existing];
  saveOrders(updated, newOrder.source === 'table' ? 'new-table-order' : 'orders-updated');
  return updated;
}

export function updateOrderStatusById(orderId, nextStatus) {
  const existing = loadOrders();
  const updated = existing.map((o) =>
    o.id === orderId ? { ...o, status: nextStatus, updatedAt: new Date().toISOString() } : o
  );
  saveOrders(updated, 'order-status-updated');
  return updated;
}

export function buildTableOrderUrl(tableNumber, baseOrigin) {
  const cleanOrigin = (baseOrigin || (typeof window !== 'undefined' ? window.location.origin : '')).replace(/\/+$/, '');
  return `${cleanOrigin}/order?meja=${encodeURIComponent(String(tableNumber).trim())}`;
}

export function broadcastPosSync(type) {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') return;
  try {
    const ch = new BroadcastChannel(SYNC_CHANNEL_NAME);
    ch.postMessage({ type, ts: Date.now() });
    ch.close();
  } catch {
    // ignore BroadcastChannel failures in restricted contexts
  }
}

/**
 * Subscribes to live order/price updates across browser tabs (BroadcastChannel + storage event).
 * shortcut: local same-browser sync — swap with Firebase Firestore onSnapshot for cross-device cafe live mode.
 */
export function subscribePosSync(onSync) {
  if (typeof window === 'undefined') return () => {};
  const handleStorage = (e) => {
    if (e.key === STORAGE_ORDERS_KEY || e.key === STORAGE_PRICES_KEY || e.key === STORAGE_TABLES_KEY) {
      onSync({ type: e.key === STORAGE_ORDERS_KEY ? 'orders-updated' : 'storage-updated' });
    }
  };
  window.addEventListener('storage', handleStorage);

  let channel = null;
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(SYNC_CHANNEL_NAME);
      channel.onmessage = (e) => onSync(e.data || { type: 'orders-updated' });
    } catch {
      channel = null;
    }
  }

  return () => {
    window.removeEventListener('storage', handleStorage);
    if (channel) channel.close();
  };
}

export function playOrderChime() {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const notes = [880, 1174.66];
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.14);
      gain.gain.setValueAtTime(0.0001, now + idx * 0.14);
      gain.gain.exponentialRampToValueAtTime(0.14, now + idx * 0.14 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.14 + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.14);
      osc.stop(now + idx * 0.14 + 0.3);
    });
    setTimeout(() => ctx.close().catch(() => {}), 700);
  } catch {
    // ignore autoplay restriction before first user gesture
  }
}

export function computeTotals(items, { discountAmount = 0, taxEnabled = true, taxRate = 0.1 } = {}) {
  const subtotal = items.reduce((sum, item) => sum + Math.round(item.price) * item.qty, 0);
  const safeDiscount = Math.max(0, Math.min(subtotal, Math.round(Number(discountAmount) || 0)));
  const taxable = subtotal - safeDiscount;
  const tax = taxEnabled ? Math.round(taxable * taxRate) : 0;
  const total = taxable + tax;
  return { subtotal, discount: safeDiscount, tax, total };
}

export function generateOrderNumber(existingOrders = [], now = new Date()) {
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const prefix = `SM-${yyyy}${mm}${dd}-`;
  const todayCount = existingOrders.filter((o) => String(o.orderNumber || '').startsWith(prefix)).length;
  return `${prefix}${String(todayCount + 1).padStart(3, '0')}`;
}

export function getQuickCashOptions(total) {
  if (total <= 0) return [];
  const options = new Set([total]);
  const steps = [20000, 50000, 100000, 150000, 200000];
  const roundedUp10k = Math.ceil(total / 10000) * 10000;
  const roundedUp50k = Math.ceil(total / 50000) * 50000;
  if (roundedUp10k > total) options.add(roundedUp10k);
  if (roundedUp50k > total) options.add(roundedUp50k);
  for (const bill of steps) {
    if (bill > total) options.add(bill);
  }
  return Array.from(options)
    .sort((a, b) => a - b)
    .slice(0, 4);
}

// CRC-16/CCITT-FALSE per EMVCo QRIS specification
export function crc16Ccitt(str) {
  let crc = 0xffff;
  for (let i = 0; i < str.length; i += 1) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j += 1) {
      crc = (crc & 0x8000) !== 0 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

function tlv(tag, value) {
  const str = String(value);
  return `${tag}${String(str.length).padStart(2, '0')}${str}`;
}

function parseTlvPairs(raw) {
  const pairs = [];
  let i = 0;
  while (i < raw.length) {
    if (i + 4 > raw.length) return null;
    const tag = raw.slice(i, i + 2);
    const lenStr = raw.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenStr)) return null;
    const len = Number(lenStr);
    const end = i + 4 + len;
    if (end > raw.length) return null;
    pairs.push({ tag, value: raw.slice(i + 4, end) });
    i = end;
  }
  return pairs;
}

function detectQrisAcquirer(tags) {
  const merchantTags = tags.filter((t) => {
    const n = Number(t.tag);
    return (n >= 26 && n <= 45) || n === 51;
  });
  let acquirer = 'QRIS';
  let nmid = '';
  for (const mt of merchantTags) {
    const sub = parseTlvPairs(mt.value) || [];
    const guid = (sub.find((s) => s.tag === '00')?.value || '').toUpperCase();
    const id02 = sub.find((s) => s.tag === '02')?.value || '';
    if (id02 && (!nmid || mt.tag === '51')) nmid = id02;
    if (guid.includes('BCA')) acquirer = 'BCA';
    else if (guid.includes('BRI')) acquirer = 'BRI';
    else if (guid.includes('MANDIRI')) acquirer = 'Mandiri';
    else if (guid.includes('BNI')) acquirer = 'BNI';
    else if (guid.includes('GO-JEK') || guid.includes('GOPAY')) acquirer = 'GoPay';
    else if (guid.includes('DANA')) acquirer = 'DANA';
    else if (guid.includes('OVO')) acquirer = 'OVO';
    else if (guid.includes('SHOPEE') || guid.includes('AIRPAY')) acquirer = 'ShopeePay';
  }
  return { acquirer, nmid };
}

/**
 * Validates and extracts metadata from a real Indonesian EMVCo QRIS string (e.g. Merchant BCA).
 */
export function parseQrisPayload(rawInput) {
  const raw = String(rawInput || '').replace(/[\r\n\t]+/g, '').trim();
  if (!raw) return { valid: false, error: 'String QRIS kosong.' };
  if (!raw.startsWith('000201')) {
    return { valid: false, error: 'Bukan format EMVCo QRIS (harus diawali 000201).' };
  }
  const tags = parseTlvPairs(raw);
  if (!tags || tags.length < 5) {
    return { valid: false, error: 'Struktur TLV QRIS tidak valid atau terpotong.' };
  }
  const last = tags[tags.length - 1];
  if (last.tag !== '63' || last.value.length !== 4) {
    return { valid: false, error: 'Checksum CRC-16 (Tag 63) tidak ditemukan di akhir string.' };
  }
  const expectedCrc = crc16Ccitt(raw.slice(0, -4));
  if (last.value.toUpperCase() !== expectedCrc) {
    return {
      valid: false,
      error: `Checksum CRC-16 tidak cocok (${last.value} ≠ ${expectedCrc}). Pastikan string QRIS tersalin utuh.`,
    };
  }
  const byTag = new Map(tags.map((t) => [t.tag, t.value]));
  if (byTag.get('58') !== 'ID') {
    return { valid: false, error: 'Kode negara QRIS bukan Indonesia (Tag 58 = ID).' };
  }
  const merchantName = byTag.get('59') || 'MERCHANT QRIS';
  const merchantCity = byTag.get('60') || '';
  const { acquirer, nmid } = detectQrisAcquirer(tags);
  return {
    valid: true,
    error: '',
    raw,
    tags,
    merchantName,
    merchantCity,
    acquirer,
    nmid,
    isStatic: byTag.get('01') !== '12',
  };
}

/**
 * Injects locked nominal (Tag 54) into a real static Merchant QRIS string (Tag 01 -> 12 + fresh CRC-16).
 * Preserves all merchant & acquirer tags verbatim for universal Indonesian e-wallet & mobile banking compatibility.
 */
export function convertStaticQrisToDynamic(staticQris, amount) {
  const parsed = parseQrisPayload(staticQris);
  if (!parsed.valid) return null;
  const cleanAmt = Math.max(0, Math.round(Number(amount) || 0));
  const out = [];
  let insertedAmt = false;
  for (const item of parsed.tags) {
    if (item.tag === '54' || item.tag === '63') continue;
    if (item.tag === '01') {
      out.push(tlv('01', cleanAmt > 0 ? '12' : '11'));
      continue;
    }
    if (!insertedAmt && cleanAmt > 0 && Number(item.tag) > 54) {
      out.push(tlv('54', String(cleanAmt)));
      insertedAmt = true;
    }
    out.push(tlv(item.tag, item.value));
    if (!insertedAmt && cleanAmt > 0 && item.tag === '53') {
      out.push(tlv('54', String(cleanAmt)));
      insertedAmt = true;
    }
  }
  if (!insertedAmt && cleanAmt > 0) {
    out.push(tlv('54', String(cleanAmt)));
  }
  const body = `${out.join('')}6304`;
  return body + crc16Ccitt(body);
}

export function resolveBranchQrisStatic(features, outletSlug = 'blok-m') {
  if (!features || typeof features !== 'object') return '';
  const blokM = String(features.qrisStaticBlokM || '').trim();
  const subud = String(features.qrisStaticSubud || '').trim();
  if (outletSlug === 'subud') return subud || blokM;
  return blokM || subud;
}

/**
 * Builds an EMVCo-formatted dynamic QRIS demo payload with locked nominal.
 */
export function buildDemoQrisPayload({ orderNumber, amount, merchantName = 'SEMAMPIRE COFFEE' }) {
  const merchantAccount =
    tlv('00', 'ID.CO.BCA.WWW') +
    tlv('01', '936000140000000001') +
    tlv('02', 'ID1020000000001') +
    tlv('03', 'UME');
  const additionalData = tlv('05', String(orderNumber || 'SM0001').slice(-12));
  const body =
    tlv('00', '01') +
    tlv('01', '12') + // 12 = Dynamic QRIS
    tlv('26', merchantAccount) +
    tlv('52', '5814') + // Fast food / Cafe MCC
    tlv('53', '360') + // IDR
    tlv('54', String(Math.round(amount))) +
    tlv('58', 'ID') +
    tlv('59', merchantName.slice(0, 25)) +
    tlv('60', 'JAKARTA SELATAN') +
    tlv('62', additionalData) +
    '6304';
  return body + crc16Ccitt(body);
}

/**
 * Returns live converted QRIS BCA payload when Owner configured a static QRIS string,
 * falling back cleanly to demo QRIS payload otherwise. Works 100% offline.
 */
export function buildQrisPayload({ staticQris = '', orderNumber, amount, merchantName = 'SEMAMPIRE COFFEE' }) {
  if (staticQris) {
    const parsed = parseQrisPayload(staticQris);
    if (parsed.valid) {
      const dynamic = convertStaticQrisToDynamic(parsed.raw, amount);
      if (dynamic) {
        return {
          payload: dynamic,
          isLive: true,
          merchantName: parsed.merchantName || merchantName,
          merchantCity: parsed.merchantCity || '',
          acquirer: parsed.acquirer || 'QRIS',
          nmid: parsed.nmid || '',
        };
      }
    }
  }
  return {
    payload: buildDemoQrisPayload({ orderNumber, amount, merchantName }),
    isLive: false,
    merchantName,
    merchantCity: 'JAKARTA SELATAN',
    acquirer: 'Simulasi',
    nmid: '',
  };
}

/**
 * Encodes any text (table order URL or EMVCo QRIS payload) into a real ISO/IEC 18004 QR matrix.
 */
export function buildDemoQrGrid(payloadText) {
  try {
    return encodeQrMatrix(payloadText);
  } catch {
    return [];
  }
}

export function generateEdcApproval() {
  const num = (len) =>
    Array.from({ length: len }, () => Math.floor(Math.random() * 10)).join('');
  return {
    approvalCode: num(6),
    traceNo: num(6),
    rrn: `000${num(9)}`,
    mid: '000885001920001',
    tid: 'A8201944',
  };
}
