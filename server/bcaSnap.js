import crypto from 'node:crypto';

/**
 * Bank Central Asia (BCA) Open API SNAP BI — QRIS MPM Dinamis Client.
 * Implements official Bank Indonesia SNAP BI security:
 *   1. B2B Access Token (/openapi/v1.0/access-token/b2b) signed with SHA256withRSA
 *   2. Transactional APIs (qr-mpm-generate, qr-mpm-query, qr-mpm-refund) signed with HMAC-SHA512
 *   3. Incoming Webhook verification for /api/v1.0/qr/qr-mpm-notify
 *
 * Credentials MUST live strictly in environment variables (.env / Vercel Environment Variables).
 */

const DEFAULT_SANDBOX_URL = 'https://sandbox.bca.co.id';

let tokenCache = { token: '', expiresAt: 0, baseUrl: '', clientId: '' };

export function normalizePem(raw, defaultLabel = 'PRIVATE KEY') {
  const s = String(raw || '').trim().replace(/^["']|["']$/g, '');
  if (!s) return '';
  const unescaped = s.replace(/\\n/g, '\n').replace(/\r\n?/g, '\n').trim();
  const match = unescaped.match(/-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/);
  const label = match ? match[1].trim() : defaultLabel;
  const body = (match ? match[2] : unescaped).replace(/\s+/g, '');
  if (!body) return '';
  const wrapped = body.match(/.{1,64}/g)?.join('\n') || body;
  return `-----BEGIN ${label}-----\n${wrapped}\n-----END ${label}-----`;
}

export function getBcaSnapConfig(override = null) {
  const ov = override && typeof override === 'object' ? override : {};
  const defaultByMode =
    ov.mode === 'production'
      ? 'https://api.klikbca.com'
      : ov.mode === 'sandbox'
        ? DEFAULT_SANDBOX_URL
        : process.env.BCA_SNAP_BASE_URL || DEFAULT_SANDBOX_URL;
  const baseUrl = String(ov.baseUrl || defaultByMode)
    .trim()
    .replace(/\/+$/, '');
  const clientId = String(ov.clientId || process.env.BCA_SNAP_CLIENT_ID || '').trim();
  const clientSecret = String(ov.clientSecret || process.env.BCA_SNAP_CLIENT_SECRET || '').trim();
  const privateKey = normalizePem(ov.privateKey || process.env.BCA_SNAP_PRIVATE_KEY || '', 'PRIVATE KEY');
  const isProduction =
    ov.mode === 'production'
      ? true
      : ov.mode === 'sandbox'
        ? false
        : /api\.klikbca\.com/i.test(baseUrl) && !/devapi|sandbox/i.test(baseUrl);
  const rawChannelId = String(ov.channelId || process.env.BCA_SNAP_CHANNEL_ID || '95251').trim();
  const channelId = !isProduction && rawChannelId === '95221' ? '95251' : rawChannelId;
  const rawMerchantId = String(ov.merchantId || process.env.BCA_SNAP_MERCHANT_ID || '').trim();
  const merchantId = !isProduction && rawMerchantId === '00007100010926' ? '123456789' : rawMerchantId;
  const rawTerminalId = String(ov.terminalId || process.env.BCA_SNAP_TERMINAL_ID || 'A1234567').trim();
  const terminalId = !isProduction && rawTerminalId === 'A01' ? 'A1234567' : rawTerminalId;
  // BCA QRIS MPM Merchant Reguler requires X-PARTNER-ID === merchantId (error 4044718 if mismatched)
  const partnerId = String(ov.partnerId || process.env.BCA_SNAP_PARTNER_ID || merchantId || clientId).trim();
  const webhookPublicKey = normalizePem(
    ov.webhookPublicKey || process.env.BCA_SNAP_WEBHOOK_PUBLIC_KEY || '',
    'PUBLIC KEY'
  );

  const missing = [];
  if (!clientId) missing.push('BCA_SNAP_CLIENT_ID');
  if (!clientSecret) missing.push('BCA_SNAP_CLIENT_SECRET');
  if (!privateKey) missing.push('BCA_SNAP_PRIVATE_KEY');
  if (!merchantId) missing.push('BCA_SNAP_MERCHANT_ID');

  return {
    configured: missing.length === 0,
    missing,
    mode: isProduction ? 'production' : 'sandbox',
    baseUrl,
    clientId,
    clientSecret,
    privateKey,
    partnerId,
    channelId,
    merchantId,
    terminalId,
    webhookPublicKey,
  };
}

export function getBcaSnapPublicStatus(override = null) {
  const cfg = getBcaSnapConfig(override);
  return {
    enabled: cfg.configured,
    mode: cfg.mode,
    missing: cfg.missing,
    webhookPath: '/api/v1.0/qr/qr-mpm-notify',
  };
}

/**
 * ISO-8601 timestamp in Asia/Jakarta (+07:00), e.g. 2026-12-27T19:55:00+07:00
 */
export function formatSnapTimestamp(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const pick = (type) => parts.find((p) => p.type === type)?.value || '00';
  const hour = pick('hour') === '24' ? '00' : pick('hour');
  return `${pick('year')}-${pick('month')}-${pick('day')}T${hour}:${pick('minute')}:${pick('second')}+07:00`;
}

export function signSnapAsymmetric(clientId, timestamp, privateKeyPem) {
  const stringToSign = `${clientId}|${timestamp}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(stringToSign);
  signer.end();
  return signer.sign(privateKeyPem, 'base64');
}

export function signSnapSymmetric({ method, endpointPath, accessToken, bodyStr, timestamp, clientSecret }) {
  const bodyHash = crypto.createHash('sha256').update(bodyStr || '').digest('hex').toLowerCase();
  const stringToSign = `${method.toUpperCase()}:${endpointPath}:${accessToken}:${bodyHash}:${timestamp}`;
  return crypto.createHmac('sha512', clientSecret).update(stringToSign).digest('base64');
}

function makeExternalId() {
  const ts = Date.now().toString();
  const rand = crypto.randomInt(100000, 999999).toString();
  return `${ts}${rand}`.slice(0, 36);
}

export async function getBcaB2bToken(cfg = getBcaSnapConfig()) {
  if (!cfg.configured) {
    throw Object.assign(
      new Error(`Konfigurasi BCA SNAP belum lengkap (${cfg.missing.join(', ')}).`),
      { status: 503 }
    );
  }
  const now = Date.now();
  if (
    tokenCache.token &&
    tokenCache.expiresAt > now + 60000 &&
    tokenCache.baseUrl === cfg.baseUrl &&
    tokenCache.clientId === cfg.clientId
  ) {
    return tokenCache.token;
  }

  const endpointPath = '/openapi/v1.0/access-token/b2b';
  const timestamp = formatSnapTimestamp();
  const signature = signSnapAsymmetric(cfg.clientId, timestamp, cfg.privateKey);
  const bodyStr = JSON.stringify({ grantType: 'client_credentials' });

  const res = await fetch(`${cfg.baseUrl}${endpointPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'SemampirePOS/1.0',
      'X-TIMESTAMP': timestamp,
      'X-CLIENT-KEY': cfg.clientId,
      'X-SIGNATURE': signature,
    },
    body: bodyStr,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.accessToken) {
    throw Object.assign(
      new Error(data.responseMessage || `Gagal mengambil token BCA SNAP (${res.status}).`),
      {
        status: 502,
        stage: 'token',
        bcaHttpStatus: res.status,
        bcaCode: data.responseCode || '',
        bcaMessage: data.responseMessage || '',
        bcaResponse: data,
      }
    );
  }
  const ttlSec = Math.max(60, Number(data.expiresIn) || 900);
  tokenCache = {
    token: data.accessToken,
    expiresAt: now + ttlSec * 1000,
    baseUrl: cfg.baseUrl,
    clientId: cfg.clientId,
  };
  return tokenCache.token;
}

async function callBcaSnapApi(endpointPath, payload, cfg = getBcaSnapConfig()) {
  const accessToken = await getBcaB2bToken(cfg);
  const timestamp = formatSnapTimestamp();
  const externalId = makeExternalId();
  const bodyStr = JSON.stringify(payload);
  const signature = signSnapSymmetric({
    method: 'POST',
    endpointPath,
    accessToken,
    bodyStr,
    timestamp,
    clientSecret: cfg.clientSecret,
  });

  const res = await fetch(`${cfg.baseUrl}${endpointPath}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'SemampirePOS/1.0',
      Authorization: `Bearer ${accessToken}`,
      'X-TIMESTAMP': timestamp,
      'X-SIGNATURE': signature,
      'X-PARTNER-ID': cfg.partnerId,
      'X-EXTERNAL-ID': externalId,
      'CHANNEL-ID': cfg.channelId,
    },
    body: bodyStr,
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

/**
 * Generates an official dynamic QRIS via BCA SNAP BI (Service Code 47).
 */
export async function generateBcaDynamicQris({
  partnerReferenceNo,
  amount,
  validityMinutes = 10,
  override = null,
}) {
  const cfg = getBcaSnapConfig(override);
  const cleanAmount = Math.max(1, Math.round(Number(amount) || 0));
  const validUntilDate = new Date(Date.now() + Math.min(120, Math.max(5, validityMinutes)) * 60000);
  const payload = {
    partnerReferenceNo,
    amount: {
      value: `${cleanAmount}.00`,
      currency: 'IDR',
    },
    merchantId: cfg.merchantId,
    subMerchantId: '',
    terminalId: cfg.terminalId,
    validityPeriod: formatSnapTimestamp(validUntilDate),
    additionalInfo: {
      convenienceFee: '0.00',
      partnerMerchantType: '',
      terminalLocationName: '',
      qrOption: 'C',
    },
  };

  const { ok, status, data } = await callBcaSnapApi('/openapi/v1.0/qr/qr-mpm-generate', payload, cfg);
  if (!ok || !data.qrContent) {
    throw Object.assign(
      new Error(data.responseMessage || `BCA Generate QR gagal (${status}).`),
      {
        status: 502,
        stage: 'generate',
        bcaHttpStatus: status,
        bcaCode: data.responseCode || '',
        bcaMessage: data.responseMessage || '',
        bcaResponse: data,
        sandboxDebug: cfg.mode === 'sandbox'
          ? {
              baseUrl: cfg.baseUrl,
              partnerId: cfg.partnerId,
              merchantId: cfg.merchantId,
              terminalId: cfg.terminalId,
              channelId: cfg.channelId,
              partnerReferenceNo,
            }
          : undefined,
      }
    );
  }
  return {
    partnerReferenceNo: data.partnerReferenceNo || partnerReferenceNo,
    referenceNo: data.referenceNo || '',
    qrContent: data.qrContent,
    merchantName: data.merchantName || '',
    terminalId: data.terminalId || cfg.terminalId,
    validUntil: validUntilDate.toISOString(),
    mode: cfg.mode,
    raw: data,
  };
}

/**
 * Queries real-time payment status of a generated BCA QRIS (Service Code 51).
 * SNAP BI latestTransactionStatus '00' = Paid / Success.
 */
export async function queryBcaQrisStatus({
  originalPartnerReferenceNo,
  originalReferenceNo = '',
  override = null,
}) {
  const cfg = getBcaSnapConfig(override);
  const payload = {
    originalPartnerReferenceNo,
    ...(originalReferenceNo ? { originalReferenceNo } : {}),
    serviceCode: '47',
    merchantId: cfg.merchantId,
    subMerchantId: '',
    additionalInfo: {
      terminalId: cfg.terminalId,
      partnerMerchantType: '',
    },
  };
  const { ok, status, data } = await callBcaSnapApi('/openapi/v1.0/qr/qr-mpm-query', payload, cfg);
  const txStatus = String(data.latestTransactionStatus || '');
  const paid = ok && (txStatus === '00' || String(data.transactionStatusDesc || '').toLowerCase() === 'success');
  return {
    ok,
    status,
    paid,
    latestTransactionStatus: txStatus,
    transactionStatusDesc: data.transactionStatusDesc || '',
    referenceNo: data.originalReferenceNo || originalReferenceNo,
    raw: data,
  };
}

/**
 * Verifies incoming BCA SNAP QRIS Notify webhook signature when a verification key is configured.
 * Supports asymmetric RSA verification (BCA Public Key) or symmetric HMAC-SHA512 fallback.
 */
export function verifyBcaNotifySignature({ req, rawBody, endpointPath, override = null }) {
  const cfg = getBcaSnapConfig(override);
  const incomingSig = String(req.headers['x-signature'] || '').trim();
  const timestamp = String(req.headers['x-timestamp'] || '').trim();
  const authHeader = String(req.headers.authorization || '').trim();
  const accessToken = authHeader.replace(/^Bearer\s+/i, '').trim();

  // If neither webhook public key nor client secret is configured, reject in production but allow local sandbox dev check
  if (!cfg.webhookPublicKey && !cfg.clientSecret) {
    return { valid: false, reason: 'BCA SNAP credentials belum dikonfigurasi di server.' };
  }
  if (!incomingSig || !timestamp) {
    return { valid: false, reason: 'Header X-SIGNATURE atau X-TIMESTAMP tidak lengkap.' };
  }

  // Try HMAC-SHA512 symmetric check if clientSecret is present & Bearer token sent
  if (cfg.clientSecret && accessToken) {
    const expected = signSnapSymmetric({
      method: 'POST',
      endpointPath,
      accessToken,
      bodyStr: rawBody,
      timestamp,
      clientSecret: cfg.clientSecret,
    });
    const a = Buffer.from(incomingSig);
    const b = Buffer.from(expected);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
      return { valid: true, method: 'hmac-sha512' };
    }
  }

  // Try asymmetric RSA-SHA256 verification against BCA Webhook Public Key if provided
  if (cfg.webhookPublicKey) {
    try {
      const bodyHash = crypto.createHash('sha256').update(rawBody || '').digest('hex').toLowerCase();
      const stringToSign = `POST:${endpointPath}:${accessToken}:${bodyHash}:${timestamp}`;
      const verifier = crypto.createVerify('RSA-SHA256');
      verifier.update(stringToSign);
      verifier.end();
      if (verifier.verify(cfg.webhookPublicKey, incomingSig, 'base64')) {
        return { valid: true, method: 'rsa-sha256' };
      }
    } catch {
      // fall through
    }
  }

  return { valid: false, reason: 'Signature X-SIGNATURE webhook BCA tidak valid.' };
}

/**
 * Live connectivity test for BCA SNAP BI: requests a B2B Access Token using RSA-SHA256.
 */
export async function testBcaSnapConnection(override = null) {
  const cfg = getBcaSnapConfig(override);
  if (!cfg.configured) {
    return {
      ok: false,
      mode: cfg.mode,
      message: `Konfigurasi BCA SNAP belum lengkap (${cfg.missing.join(', ')}).`,
    };
  }
  try {
    tokenCache = { token: '', expiresAt: 0, baseUrl: '', clientId: '' };
    await getBcaB2bToken(cfg);
    return {
      ok: true,
      mode: cfg.mode,
      message: `Terhubung ke BCA SNAP ${cfg.mode === 'production' ? 'Production (Live)' : 'Sandbox'}! B2B Access Token berhasil diverifikasi.`,
    };
  } catch (err) {
    return {
      ok: false,
      mode: cfg.mode,
      httpStatus: err?.bcaHttpStatus || err?.status || 502,
      message: err?.bcaMessage || err?.message || 'Gagal mengambil token B2B BCA SNAP.',
    };
  }
}
