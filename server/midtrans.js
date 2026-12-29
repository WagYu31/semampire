import crypto from 'node:crypto';

/**
 * Midtrans Core API — Dynamic QRIS Auto-LUNAS Client.
 * Zero external dependencies (native fetch + node:crypto).
 *
 * Environment variables (.env / Vercel Environment Variables):
 *   - MIDTRANS_SERVER_KEY    (required: SB-Mid-server-... for Sandbox, Mid-server-... for Production)
 *   - MIDTRANS_CLIENT_KEY    (optional: informational / future Snap use)
 *   - MIDTRANS_IS_PRODUCTION (optional: 'true' | 'false'; auto-detected from Server Key prefix if omitted)
 *   - MIDTRANS_QRIS_ACQUIRER (optional: default 'gopay' — works across all Indonesian QRIS apps)
 */

const SANDBOX_BASE_URL = 'https://api.sandbox.midtrans.com';
const PRODUCTION_BASE_URL = 'https://api.midtrans.com';

export function getMidtransConfig(override = null) {
  const ov = override && typeof override === 'object' ? override : {};
  const serverKey = String(ov.serverKey || process.env.MIDTRANS_SERVER_KEY || '').trim();
  const clientKey = String(ov.clientKey || process.env.MIDTRANS_CLIENT_KEY || '').trim();
  const rawProd = String(process.env.MIDTRANS_IS_PRODUCTION || '').trim().toLowerCase();
  const isProduction =
    ov.mode === 'production'
      ? true
      : ov.mode === 'sandbox'
        ? false
        : rawProd === 'true' || rawProd === '1'
          ? true
          : rawProd === 'false' || rawProd === '0'
            ? false
            : Boolean(serverKey) && !serverKey.startsWith('SB-');
  const baseUrl = isProduction ? PRODUCTION_BASE_URL : SANDBOX_BASE_URL;
  const acquirer = String(ov.acquirer || process.env.MIDTRANS_QRIS_ACQUIRER || 'gopay').trim() || 'gopay';

  const missing = [];
  if (!serverKey) missing.push('MIDTRANS_SERVER_KEY');

  return {
    configured: missing.length === 0,
    missing,
    mode: isProduction ? 'production' : 'sandbox',
    isProduction,
    baseUrl,
    serverKey,
    clientKey,
    acquirer,
  };
}

export function getMidtransPublicStatus(override = null) {
  const cfg = getMidtransConfig(override);
  return {
    enabled: cfg.configured,
    mode: cfg.mode,
    missing: cfg.missing,
    webhookPath: '/api/payments/midtrans/notify',
  };
}

function buildAuthHeader(serverKey) {
  return `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`;
}

/**
 * Create a dynamic QRIS transaction via Midtrans Core API POST /v2/charge.
 * Returns standard EMVCo qr_string (renderable via QrCodeSvg) + Midtrans QR image URL.
 */
export async function createMidtransDynamicQris({
  orderId,
  amount,
  customerName = 'Pelanggan Semampire',
  outletSlug = 'blok-m',
  expiryMinutes = 10,
  override = null,
}) {
  const cfg = getMidtransConfig(override);
  if (!cfg.configured) {
    throw Object.assign(
      new Error(`Konfigurasi Midtrans belum lengkap (${cfg.missing.join(', ')}).`),
      { status: 503 }
    );
  }
  const grossAmount = Math.round(Number(amount) || 0);
  if (!Number.isFinite(grossAmount) || grossAmount < 100 || grossAmount > 50000000) {
    throw Object.assign(new Error('Nominal QRIS tidak valid.'), { status: 400 });
  }

  const safeOrderId = String(orderId || '').trim().slice(0, 50);
  const safeCustomer = String(customerName || 'Pelanggan Semampire').trim().slice(0, 50) || 'Pelanggan Semampire';
  const payload = {
    payment_type: 'qris',
    transaction_details: {
      order_id: safeOrderId,
      gross_amount: grossAmount,
    },
    qris: {
      acquirer: cfg.acquirer,
    },
    custom_expiry: {
      expiry_duration: Math.max(5, Math.min(60, Math.round(Number(expiryMinutes) || 10))),
      unit: 'minute',
    },
    customer_details: {
      first_name: safeCustomer,
    },
    custom_field1: outletSlug === 'subud' ? 'Wisma Subud' : 'Blok M',
  };

  const res = await fetch(`${cfg.baseUrl}/v2/charge`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      Authorization: buildAuthHeader(cfg.serverKey),
      'User-Agent': 'SemampirePOS/1.0',
    },
    body: JSON.stringify(payload),
  });

  const data = await res.json().catch(() => ({}));
  const statusCode = String(data.status_code || res.status || '');
  const actions = Array.isArray(data.actions) ? data.actions : [];
  const qrAction =
    actions.find((a) => a?.name === 'generate-qr-code-v2') ||
    actions.find((a) => a?.name === 'generate-qr-code') ||
    null;
  const qrString = String(data.qr_string || '').trim();
  const qrCodeUrl = String(qrAction?.url || '').trim();

  if (!res.ok || (statusCode && !statusCode.startsWith('2')) || (!qrString && !qrCodeUrl)) {
    throw Object.assign(
      new Error(data.status_message || `Gagal membuat QRIS Midtrans (${res.status}).`),
      {
        status: res.status === 401 ? 401 : 502,
        midtransCode: statusCode,
        midtransMessage: data.status_message || '',
        raw: data,
      }
    );
  }

  return {
    provider: 'midtrans',
    orderId: String(data.order_id || safeOrderId),
    transactionId: String(data.transaction_id || ''),
    qrContent: qrString,
    qrCodeUrl,
    amount: grossAmount,
    validUntil: String(data.expiry_time || ''),
    mode: cfg.mode,
    raw: data,
  };
}

/**
 * Active inquiry fallback: GET /v2/{order_id}/status
 */
export async function queryMidtransQrisStatus(orderId, override = null) {
  const cfg = getMidtransConfig(override);
  if (!cfg.configured) {
    throw Object.assign(new Error('Midtrans belum dikonfigurasi.'), { status: 503 });
  }
  const res = await fetch(`${cfg.baseUrl}/v2/${encodeURIComponent(orderId)}/status`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: buildAuthHeader(cfg.serverKey),
      'User-Agent': 'SemampirePOS/1.0',
    },
  });
  const data = await res.json().catch(() => ({}));
  const txStatus = String(data.transaction_status || '').toLowerCase();
  const fraudStatus = String(data.fraud_status || '').toLowerCase();
  const paid = txStatus === 'settlement' || (txStatus === 'capture' && fraudStatus !== 'deny');
  const expired = ['expire', 'cancel', 'deny', 'failure'].includes(txStatus);

  return {
    paid,
    expired,
    transactionStatus: txStatus || 'pending',
    transactionId: String(data.transaction_id || ''),
    raw: data,
  };
}

/**
 * Official Midtrans SHA-512 Webhook Signature Verification:
 *   SHA512(order_id + status_code + gross_amount + server_key) === signature_key
 */
export function verifyMidtransSignature({ orderId, statusCode, grossAmount, signatureKey, override = null }) {
  const cfg = getMidtransConfig(override);
  if (!cfg.configured) {
    return { valid: false, reason: 'MIDTRANS_SERVER_KEY belum terpasang di server.' };
  }
  const provided = String(signatureKey || '').trim().toLowerCase();
  if (!provided || !/^[a-f0-9]{128}$/.test(provided)) {
    return { valid: false, reason: 'signature_key kosong atau format tidak valid.' };
  }
  const input = `${String(orderId || '')}${String(statusCode || '')}${String(grossAmount || '')}${cfg.serverKey}`;
  const expected = crypto.createHash('sha512').update(input).digest('hex').toLowerCase();
  const a = Buffer.from(provided, 'hex');
  const b = Buffer.from(expected, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return { valid: false, reason: 'signature_key Midtrans tidak cocok.' };
  }
  return { valid: true, method: 'sha512' };
}

/**
 * Non-destructive live probe to verify Midtrans Server Key & environment (Sandbox vs Production)
 * without creating any dummy transaction in the merchant's Midtrans dashboard.
 */
export async function testMidtransConnection(override = null) {
  const cfg = getMidtransConfig(override);
  if (!cfg.configured) {
    return {
      ok: false,
      mode: cfg.mode,
      message: 'Server Key Midtrans belum diisi.',
    };
  }
  const probeUrl = `${cfg.baseUrl}/v2/SM-CONN-PROBE-000/status`;
  const res = await fetch(probeUrl, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: buildAuthHeader(cfg.serverKey),
      'User-Agent': 'SemampirePOS/1.0',
    },
  });
  const data = await res.json().catch(() => ({}));
  const sc = String(data.status_code || res.status || '');
  if (res.status === 401 || sc === '401') {
    return {
      ok: false,
      mode: cfg.mode,
      httpStatus: res.status,
      message: `Server Key ditolak Midtrans (${cfg.mode === 'production' ? 'Production' : 'Sandbox'}). Cek ulang Server Key dan pastikan mode Sandbox/Live sesuai.`,
    };
  }
  if (sc === '404' || res.status === 404 || (res.ok && sc.startsWith('2'))) {
    return {
      ok: true,
      mode: cfg.mode,
      httpStatus: res.status,
      message: `Terhubung ke Midtrans ${cfg.mode === 'production' ? 'Production (Live)' : 'Sandbox'}! Server Key valid dan siap membuat QRIS otomatis.`,
    };
  }
  return {
    ok: false,
    mode: cfg.mode,
    httpStatus: res.status,
    message: data.status_message || `Midtrans merespons kode ${sc || res.status}.`,
  };
}
