/**
 * Durable Offline-First POS storage & sync queue for Ring 1 / unstable signal locations.
 * Keeps cashier session, menu catalog, branch tables, QRIS BCA string, and unpaid/paid offline orders
 * safe in localStorage across page reloads until synced to PostgreSQL at closing or reconnect.
 */

const SNAPSHOT_KEY = 'sm_pos_offline_snapshot_v1';
const QUEUE_KEY = 'sm_pos_offline_queue_v1';

function readJson(key, fallback) {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, value) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota errors cleanly
  }
}

export function isNetworkError(err) {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return true;
  if (!err) return false;
  if (typeof err.status === 'number') {
    // 502/503/504 = gateway/upstream unreachable; 4xx = real business/auth error
    return err.status === 0 || err.status === 502 || err.status === 503 || err.status === 504;
  }
  const msg = String(err.message || err).toLowerCase();
  return (
    err.name === 'TypeError' ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('network request failed') ||
    msg.includes('proxy api') ||
    msg.includes('timeout')
  );
}

export function saveOfflineSnapshot(patch) {
  const prev = readJson(SNAPSHOT_KEY, {});
  writeJson(SNAPSHOT_KEY, {
    ...prev,
    ...patch,
    savedAt: new Date().toISOString(),
  });
}

export function loadOfflineSnapshot() {
  return readJson(SNAPSHOT_KEY, null);
}

export function clearOfflineUserSnapshot() {
  const prev = readJson(SNAPSHOT_KEY, null);
  if (!prev) return;
  const next = { ...prev };
  delete next.user;
  writeJson(SNAPSHOT_KEY, next);
}

export function loadOfflineQueue() {
  const list = readJson(QUEUE_KEY, []);
  return Array.isArray(list) ? list : [];
}

export function enqueueOfflineOrder(entry) {
  const list = loadOfflineQueue();
  if (list.some((x) => x.idempotencyKey === entry.idempotencyKey)) return list;
  const next = [entry, ...list];
  writeJson(QUEUE_KEY, next);
  return next;
}

export function removeOfflineOrder(idempotencyKey) {
  const next = loadOfflineQueue().filter((x) => x.idempotencyKey !== idempotencyKey);
  writeJson(QUEUE_KEY, next);
  return next;
}

export function updateOfflineOrderError(idempotencyKey, errorMsg) {
  const next = loadOfflineQueue().map((x) =>
    x.idempotencyKey === idempotencyKey ? { ...x, lastError: errorMsg || '' } : x
  );
  writeJson(QUEUE_KEY, next);
  return next;
}

export function makeIdempotencyKey(prefix = 'pos') {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  return `${prefix}-${rand}`.slice(0, 72);
}

export function createOfflineQueueEntry({
  idempotencyKey,
  outletSlug,
  orderType,
  tableNumber,
  customerName,
  liveCart,
  totals,
  taxEnabled,
  paymentInfo,
}) {
  const now = new Date();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const seq = String((loadOfflineQueue().length % 999) + 1).padStart(3, '0');
  const offlineOrderNumber = `OFF-${hh}${mm}-${seq}`;
  const createdAt = now.toISOString();

  const isStaffTab = paymentInfo?.method === 'staff_tab';
  const payload = {
    idempotencyKey,
    clientCreatedAt: createdAt,
    offlineOrderNumber,
    outletSlug,
    orderType,
    tableNumber,
    customerName: isStaffTab ? paymentInfo.employeeName || customerName : customerName,
    items: liveCart.map(({ id, qty, note, modifiers }) => ({
      id,
      qty,
      note,
      modifiers,
    })),
    discount: totals.discount,
    taxEnabled,
    payment: { ...paymentInfo, paid: !isStaffTab },
  };

  const localOrder = {
    id: `offline:${idempotencyKey}`,
    orderNumber: offlineOrderNumber,
    outletSlug,
    source: 'kasir',
    tableNumber: orderType === 'takeaway' ? '' : tableNumber,
    orderType,
    customerName: payload.customerName,
    status: 'completed',
    subtotal: totals.subtotal,
    discount: totals.discount,
    tax: totals.tax,
    total: totals.total,
    payment: {
      method: paymentInfo.method || 'cash',
      label:
        paymentInfo.label ||
        (isStaffTab
          ? 'Kasbon Staf (Belum Lunas)'
          : paymentInfo.method === 'qris'
            ? 'QRIS BCA'
            : 'Tunai'),
      paid: !isStaffTab,
      cashReceived: paymentInfo.cashReceived,
      change: paymentInfo.change,
      splits: paymentInfo.splits,
      approvalCode: paymentInfo.approvalCode,
      employeeName: isStaffTab ? paymentInfo.employeeName : undefined,
      staffDiscountPct: isStaffTab ? paymentInfo.staffDiscountPct : undefined,
      tabNote: isStaffTab ? paymentInfo.tabNote : undefined,
      offlinePending: true,
    },
    items: liveCart.map((it) => ({
      id: it.id,
      name: it.name,
      qty: it.qty,
      price: it.price,
      note: [it.modifierLabel, it.note].filter(Boolean).join(' · '),
      modifiers: it.modifiers || [],
    })),
    createdAt,
    updatedAt: createdAt,
    offlinePending: true,
    idempotencyKey,
  };

  return {
    idempotencyKey,
    offlineOrderNumber,
    outletSlug,
    createdAt,
    lastError: '',
    payload,
    localOrder,
  };
}
