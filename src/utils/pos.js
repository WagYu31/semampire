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
function crc16Ccitt(str) {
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

/**
 * Builds an EMVCo-formatted dynamic QRIS demo payload with locked nominal.
 * shortcut: demo payload only — replace with live QR string returned by BCA SNAP / Midtrans / Xendit backend when going live.
 */
export function buildDemoQrisPayload({ orderNumber, amount, merchantName = 'SEMAMPIRE COFFEE' }) {
  const merchantAccount =
    tlv('00', 'ID.CO.BCA.WWW') +
    tlv('01', '936000140000000001') +
    tlv('02', 'ID1020000000001') +
    tlv('03', 'UME');
  const additionalData = tlv('05', orderNumber.slice(-12));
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
