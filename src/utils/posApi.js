/**
 * Thin JSON & SSE client for CW Coffee POS PostgreSQL backend (/api/*).
 * Tries same-origin Vite proxy first, then falls back cleanly to direct port 4000
 * if the dev proxy returns 500/502/503/504 or HTML fallback.
 */

let resolvedBase = '';

function isLocalHost(hostname) {
  return (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    /^192\.168\.\d+\.\d+$/.test(hostname) ||
    /^10\.\d+\.\d+\.\d+$/.test(hostname)
  );
}

function getDirectFallbackBase() {
  if (typeof window === 'undefined') return '';
  const { protocol, hostname, port } = window.location;
  // Never fall back to :4000 in production (Vercel / HTTPS custom domain)
  if (!isLocalHost(hostname) || port === '4000') return '';
  return `${protocol}//${hostname}:4000`;
}

async function fetchJson(base, path, options = {}) {
  const { method = 'GET', body } = options;
  const res = await fetch(`${base}${path}`, {
    method,
    credentials: base ? 'include' : 'same-origin',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const contentType = res.headers.get('content-type') || '';
  const text = await res.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { error: contentType.includes('text/html') ? 'Proxy API /api belum aktif.' : text };
    }
  }
  const isProxyFailure =
    !base &&
    ((res.status >= 500 && !contentType.includes('application/json')) ||
      (res.ok && text && !contentType.includes('application/json')));

  return { res, data, isProxyFailure, contentType, text };
}

async function request(path, options = {}) {
  let result;
  try {
    result = await fetchJson(resolvedBase, path, options);
  } catch (err) {
    if (!resolvedBase) {
      const direct = getDirectFallbackBase();
      if (direct) {
        result = await fetchJson(direct, path, options);
        resolvedBase = direct;
      } else {
        throw err;
      }
    } else {
      throw err;
    }
  }

  if (result.isProxyFailure) {
    const direct = getDirectFallbackBase();
    if (direct) {
      const retry = await fetchJson(direct, path, options);
      if (!retry.isProxyFailure) {
        resolvedBase = direct;
        result = retry;
      }
    }
  }

  if (!result.res.ok || (result.text && !result.contentType.includes('application/json'))) {
    const err = new Error(result.data.error || `Request gagal (${result.res.status})`);
    err.status = result.res.status;
    throw err;
  }
  return result.data;
}

export const posApi = {
  // Health & Auth
  health: () => request('/api/health'),
  me: () => request('/api/auth/me'),
  login: (username, pin) => request('/api/auth/login', { method: 'POST', body: { username, pin } }),
  logout: () => request('/api/auth/logout', { method: 'POST' }),

  // Public customer table ordering, CMS & Google Maps Reviews
  publicCms: () => request('/api/public/cms'),
  submitInquiry: (payload) => request('/api/public/inquiries', { method: 'POST', body: payload }),
  publicMenu: () => request('/api/public/menu'),
  publicTables: () => request('/api/public/tables'),
  publicOrderCatalog: () => request('/api/public/order-catalog'),
  createPublicOrder: (payload) => request('/api/public/orders', { method: 'POST', body: payload }),
  getPublicOrder: (id) => request(`/api/public/orders/${encodeURIComponent(id)}`),
  cancelPendingPublicOrder: (id) =>
    request(`/api/public/orders/${encodeURIComponent(id)}/cancel-pending`, { method: 'POST' }),
  getPublicOrdersBatch: (ids) =>
    request(`/api/public/orders/batch?ids=${encodeURIComponent((ids || []).join(','))}`),
  getGoogleReviews: (slug) => request(`/api/public/google-reviews/${encodeURIComponent(slug)}`),

  // Midtrans Core API — Dynamic QRIS Auto-LUNAS
  getMidtransStatus: () => request('/api/payments/midtrans/status'),
  createMidtransQris: (payload) =>
    request('/api/payments/midtrans/qris', { method: 'POST', body: payload }),
  checkMidtransQrisStatus: (partnerRef) =>
    request(`/api/payments/midtrans/qris/${encodeURIComponent(partnerRef)}`),

  // BCA Open API SNAP BI — Dynamic QRIS Auto-LUNAS
  getBcaSnapStatus: () => request('/api/payments/bca/status'),
  createBcaQris: (payload) => request('/api/payments/bca/qris', { method: 'POST', body: payload }),
  checkBcaQrisStatus: (partnerRef) =>
    request(`/api/payments/bca/qris/${encodeURIComponent(partnerRef)}`),

  // Customer Member App (isolated session & loyalty points)
  customerMe: () => request('/api/customer/me'),
  customerRegister: (payload) =>
    request('/api/customer/register', { method: 'POST', body: payload }),
  customerLogin: (payload) => request('/api/customer/login', { method: 'POST', body: payload }),
  customerLogout: () => request('/api/customer/logout', { method: 'POST' }),
  customerOrders: () => request('/api/customer/orders'),

  // Admin CMS (Manager + Owner)
  getAdminOverview: () => request('/api/admin/overview'),
  getPaymentGateways: () => request('/api/admin/payment-gateways'),
  savePaymentGateways: (payload) =>
    request('/api/admin/payment-gateways', { method: 'PUT', body: payload }),
  testPaymentGateway: (provider) =>
    request('/api/admin/payment-gateways/test', { method: 'POST', body: { provider } }),
  getAdminCustomers: () => request('/api/admin/customers'),
  adjustCustomerPoints: (id, payload) =>
    request(`/api/admin/customers/${id}/points`, { method: 'POST', body: payload }),
  saveAdminSetting: (key, value) =>
    request(`/api/admin/settings/${encodeURIComponent(key)}`, { method: 'PUT', body: { value } }),
  createAdminProduct: (payload) => request('/api/admin/products', { method: 'POST', body: payload }),
  updateAdminProduct: (id, payload) =>
    request(`/api/admin/products/${id}`, { method: 'PATCH', body: payload }),
  deleteAdminProduct: (id) => request(`/api/admin/products/${id}`, { method: 'DELETE' }),
  uploadAdminImage: (dataUrl, filename = 'image.jpg') =>
    request('/api/admin/upload-image', { method: 'POST', body: { dataUrl, filename } }),
  updateInquiry: (id, payload) =>
    request(`/api/admin/inquiries/${id}`, { method: 'PATCH', body: payload }),
  replyInquiryEmail: (id, payload) =>
    request(`/api/admin/inquiries/${id}/reply`, { method: 'POST', body: payload }),
  deleteInquiry: (id) => request(`/api/admin/inquiries/${id}`, { method: 'DELETE' }),

  // Authenticated POS & Backoffice
  getProducts: () => request('/api/products'),
  getProductRecipe: (id) => request(`/api/products/${id}/recipe`),
  updateProductStock: (id, payload) =>
    request(`/api/products/${id}/stock`, { method: 'PATCH', body: payload }),
  updateProductPricing: (id, payload) =>
    request(`/api/products/${id}/pricing`, { method: 'PATCH', body: payload }),

  getOrders: (outlet = 'all') =>
    request(`/api/orders?outlet=${encodeURIComponent(outlet)}`),
  createOrder: (payload) => request('/api/orders', { method: 'POST', body: payload }),
  settleOrder: (id, payment) =>
    request(`/api/orders/${encodeURIComponent(id)}/settle`, { method: 'POST', body: { payment } }),
  splitOpenBillItems: (id, payload) =>
    request(`/api/orders/${encodeURIComponent(id)}/split-items`, { method: 'POST', body: payload }),
  voidOrder: (id, payload) =>
    request(`/api/orders/${encodeURIComponent(id)}/void`, { method: 'POST', body: payload }),
  updateOrderStatus: (id, status) =>
    request(`/api/orders/${encodeURIComponent(id)}/status`, { method: 'PATCH', body: { status } }),
  markOrderPaid: (id) =>
    request(`/api/orders/${encodeURIComponent(id)}/pay`, { method: 'PATCH' }),

  // Shifts & Cash Drawer
  getCurrentShift: (outlet = 'blok-m') =>
    request(`/api/shifts/current?outlet=${encodeURIComponent(outlet)}`),
  getShifts: (outlet = 'all') =>
    request(`/api/shifts?outlet=${encodeURIComponent(outlet)}`),
  openShift: (payload) => request('/api/shifts/open', { method: 'POST', body: payload }),
  recordShiftCash: (shiftId, payload) =>
    request(`/api/shifts/${shiftId}/cash`, { method: 'POST', body: payload }),
  closeShift: (shiftId, payload) =>
    request(`/api/shifts/${shiftId}/close`, { method: 'POST', body: payload }),

  addTable: (payload) => request('/api/tables', { method: 'POST', body: payload }),
  deleteTable: (num) => request(`/api/tables/${encodeURIComponent(num)}`, { method: 'DELETE' }),

  getIngredients: () => request('/api/ingredients'),
  createIngredient: (payload) => request('/api/ingredients', { method: 'POST', body: payload }),
  updateIngredient: (id, payload) =>
    request(`/api/ingredients/${id}`, { method: 'PATCH', body: payload }),
  deleteIngredient: (id) => request(`/api/ingredients/${id}`, { method: 'DELETE' }),
  adjustIngredient: (id, payload) =>
    request(`/api/ingredients/${id}/adjust`, { method: 'POST', body: payload }),

  getExpenses: (outlet = 'all') =>
    request(`/api/expenses?outlet=${encodeURIComponent(outlet)}`),
  createExpense: (payload) => request('/api/expenses', { method: 'POST', body: payload }),
  deleteExpense: (id) => request(`/api/expenses/${id}`, { method: 'DELETE' }),

  getProfitReport: (range = 'today', outlet = 'all', extra = {}) => {
    const params = new URLSearchParams({ range, outlet });
    if (extra.startDate) params.set('startDate', extra.startDate);
    if (extra.endDate) params.set('endDate', extra.endDate);
    if (extra.payment && extra.payment !== 'all') params.set('payment', extra.payment);
    if (extra.source && extra.source !== 'all') params.set('source', extra.source);
    if (extra.orderType && extra.orderType !== 'all') params.set('orderType', extra.orderType);
    if (extra.category && extra.category !== 'all') params.set('category', extra.category);
    return request(`/api/reports/profit?${params.toString()}`);
  },

  getUsers: () => request('/api/users'),
  createUser: (payload) => request('/api/users', { method: 'POST', body: payload }),
  updateUser: (id, payload) => request(`/api/users/${id}`, { method: 'PATCH', body: payload }),

  // Owner Approval Queue (Edit/Delete Menu & Ingredients, Void/Refund)
  getApprovals: (status = 'all') =>
    request(`/api/approvals?status=${encodeURIComponent(status)}`),
  approveRequest: (id, note = '') =>
    request(`/api/approvals/${id}/approve`, { method: 'POST', body: { note } }),
  rejectRequest: (id, note = '') =>
    request(`/api/approvals/${id}/reject`, { method: 'POST', body: { note } }),

  // Kasbon Karyawan / Staff Tab (Potong Gaji)
  getStaffTabs: (outlet = 'all', status = 'all') =>
    request(`/api/staff-tabs?outlet=${encodeURIComponent(outlet)}&status=${encodeURIComponent(status)}`),
  settleStaffTabs: (payload) =>
    request('/api/staff-tabs/settle', { method: 'POST', body: payload }),

  subscribeEvents(onEvent) {
    if (typeof window === 'undefined') return () => {};
    let pollTimer = null;
    let es = null;

    const startPolling = () => {
      if (pollTimer) return;
      pollTimer = window.setInterval(() => {
        if (document.hidden) return;
        onEvent({ type: 'orders-updated' });
      }, 4500);
    };

    const handleVisibility = () => {
      if (!document.hidden) onEvent({ type: 'orders-updated' });
    };
    document.addEventListener('visibilitychange', handleVisibility);

    // On Vercel/production HTTPS, serverless functions don't hold long-lived SSE sockets — use lean polling directly
    const useSse = typeof EventSource !== 'undefined' && isLocalHost(window.location.hostname);
    if (useSse) {
      es = new EventSource(`${resolvedBase}/api/events`, { withCredentials: true });
      es.addEventListener('pos', (evt) => {
        try {
          onEvent(JSON.parse(evt.data));
        } catch {
          onEvent({ type: 'orders-updated' });
        }
      });
      es.onerror = () => {
        if (es) {
          es.close();
          es = null;
        }
        startPolling();
      };
    } else {
      startPolling();
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      if (es) es.close();
      if (pollTimer) window.clearInterval(pollTimer);
    };
  },
};
