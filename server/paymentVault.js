import crypto from 'node:crypto';

/**
 * Encrypted Payment Gateway Credential Vault (AES-256-GCM at rest in PostgreSQL site_settings).
 * Allows Owner to configure Midtrans or BCA SNAP directly from Admin Studio while keeping
 * secret keys encrypted at rest and strictly write-only (never returned raw to any client).
 *
 * Falls back cleanly to Vercel Environment Variables whenever an Owner UI secret is unset.
 */

const VAULT_SETTING_KEY = 'payment_gateways';
const CACHE_TTL_MS = 5000;

let vaultCache = { value: null, loadedAt: 0 };

function deriveVaultKey() {
  const material =
    process.env.PAYMENT_ENCRYPTION_KEY ||
    process.env.DATABASE_URL ||
    'semampire-local-dev-vault-key';
  return crypto.createHash('sha256').update(`semampire-payment-vault-v1:${material}`).digest();
}

export function encryptSecret(plaintext) {
  const clean = String(plaintext || '').trim();
  if (!clean) return '';
  const key = deriveVaultKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${enc.toString('hex')}`;
}

export function decryptSecret(stored) {
  const raw = String(stored || '').trim();
  if (!raw) return '';
  if (!raw.startsWith('enc:v1:')) return '';
  const parts = raw.split(':');
  if (parts.length !== 5) return '';
  try {
    const iv = Buffer.from(parts[2], 'hex');
    const tag = Buffer.from(parts[3], 'hex');
    const data = Buffer.from(parts[4], 'hex');
    const decipher = crypto.createDecipheriv('aes-256-gcm', deriveVaultKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function maskSecret(plaintext, kind = 'key') {
  const clean = String(plaintext || '').trim();
  if (!clean) return '';
  if (kind === 'pem') {
    const kb = (Buffer.byteLength(clean, 'utf8') / 1024).toFixed(1);
    return `PEM Key terenkripsi (${kb} KB)`;
  }
  if (clean.length <= 8) return '••••••••';
  const prefix = clean.startsWith('SB-Mid-server-')
    ? 'SB-Mid-••••'
    : clean.startsWith('Mid-server-')
      ? 'Mid-••••'
      : '••••••••';
  return `${prefix}${clean.slice(-4)}`;
}

export function invalidatePaymentVaultCache() {
  vaultCache = { value: null, loadedAt: 0 };
}

function normalizeRawVault(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const allowedProviders = new Set(['auto', 'midtrans', 'bca_snap', 'static_qris']);
  const mt = src.midtrans && typeof src.midtrans === 'object' ? src.midtrans : {};
  const bca = src.bcaSnap && typeof src.bcaSnap === 'object' ? src.bcaSnap : {};
  return {
    activeProvider: allowedProviders.has(src.activeProvider) ? src.activeProvider : 'auto',
    midtrans: {
      mode: mt.mode === 'production' ? 'production' : mt.mode === 'sandbox' ? 'sandbox' : '',
      serverKeyEnc: String(mt.serverKeyEnc || ''),
      serverKeyMask: String(mt.serverKeyMask || ''),
      clientKey: String(mt.clientKey || '').trim().slice(0, 120),
      acquirer: String(mt.acquirer || 'gopay').trim().slice(0, 40) || 'gopay',
    },
    bcaSnap: {
      mode: bca.mode === 'production' ? 'production' : bca.mode === 'sandbox' ? 'sandbox' : '',
      baseUrl: String(bca.baseUrl || '').trim().slice(0, 200),
      clientId: String(bca.clientId || '').trim().slice(0, 120),
      clientSecretEnc: String(bca.clientSecretEnc || ''),
      clientSecretMask: String(bca.clientSecretMask || ''),
      privateKeyEnc: String(bca.privateKeyEnc || ''),
      privateKeyMask: String(bca.privateKeyMask || ''),
      webhookPublicKeyEnc: String(bca.webhookPublicKeyEnc || ''),
      webhookPublicKeyMask: String(bca.webhookPublicKeyMask || ''),
      merchantId: String(bca.merchantId || '').trim().slice(0, 60),
      partnerId: String(bca.partnerId || '').trim().slice(0, 60),
      channelId: String(bca.channelId || '').trim().slice(0, 30),
      terminalId: String(bca.terminalId || '').trim().slice(0, 30),
    },
    updatedAt: src.updatedAt || null,
  };
}

export async function readRawPaymentVault(pool, { bypassCache = false } = {}) {
  const now = Date.now();
  if (!bypassCache && vaultCache.value && now - vaultCache.loadedAt < CACHE_TTL_MS) {
    return vaultCache.value;
  }
  const { rows } = await pool.query('SELECT value FROM site_settings WHERE key = $1 LIMIT 1', [
    VAULT_SETTING_KEY,
  ]);
  const normalized = normalizeRawVault(rows[0]?.value);
  vaultCache = { value: normalized, loadedAt: now };
  return normalized;
}

export function buildGatewayOverrides(rawVault) {
  const v = normalizeRawVault(rawVault);
  const mtServerKey = decryptSecret(v.midtrans.serverKeyEnc);
  const bcaClientSecret = decryptSecret(v.bcaSnap.clientSecretEnc);
  const bcaPrivateKey = decryptSecret(v.bcaSnap.privateKeyEnc);
  const bcaWebhookPublicKey = decryptSecret(v.bcaSnap.webhookPublicKeyEnc);

  const midtransOverride = {
    ...(v.midtrans.mode ? { mode: v.midtrans.mode } : {}),
    ...(mtServerKey ? { serverKey: mtServerKey } : {}),
    ...(v.midtrans.clientKey ? { clientKey: v.midtrans.clientKey } : {}),
    ...(v.midtrans.acquirer ? { acquirer: v.midtrans.acquirer } : {}),
  };

  const bcaSnapOverride = {
    ...(v.bcaSnap.mode ? { mode: v.bcaSnap.mode } : {}),
    ...(v.bcaSnap.baseUrl ? { baseUrl: v.bcaSnap.baseUrl } : {}),
    ...(v.bcaSnap.clientId ? { clientId: v.bcaSnap.clientId } : {}),
    ...(bcaClientSecret ? { clientSecret: bcaClientSecret } : {}),
    ...(bcaPrivateKey ? { privateKey: bcaPrivateKey } : {}),
    ...(bcaWebhookPublicKey ? { webhookPublicKey: bcaWebhookPublicKey } : {}),
    ...(v.bcaSnap.merchantId ? { merchantId: v.bcaSnap.merchantId } : {}),
    ...(v.bcaSnap.partnerId ? { partnerId: v.bcaSnap.partnerId } : {}),
    ...(v.bcaSnap.channelId ? { channelId: v.bcaSnap.channelId } : {}),
    ...(v.bcaSnap.terminalId ? { terminalId: v.bcaSnap.terminalId } : {}),
  };

  return {
    activeProvider: v.activeProvider,
    midtransOverride,
    bcaSnapOverride,
    rawVault: v,
  };
}

export async function loadPaymentGatewayRuntime(pool, opts) {
  const raw = await readRawPaymentVault(pool, opts);
  return buildGatewayOverrides(raw);
}

export async function savePaymentVault(pool, input, userId) {
  const prev = await readRawPaymentVault(pool, { bypassCache: true });
  const allowedProviders = new Set(['auto', 'midtrans', 'bca_snap', 'static_qris']);
  const nextActive = allowedProviders.has(input?.activeProvider)
    ? input.activeProvider
    : prev.activeProvider;

  const mtIn = input?.midtrans && typeof input.midtrans === 'object' ? input.midtrans : {};
  const bcaIn = input?.bcaSnap && typeof input.bcaSnap === 'object' ? input.bcaSnap : {};

  let mtServerKeyEnc = prev.midtrans.serverKeyEnc;
  let mtServerKeyMask = prev.midtrans.serverKeyMask;
  if (mtIn.clearServerKey) {
    mtServerKeyEnc = '';
    mtServerKeyMask = '';
  } else if (typeof mtIn.serverKey === 'string' && mtIn.serverKey.trim()) {
    const clean = mtIn.serverKey.trim().slice(0, 200);
    mtServerKeyEnc = encryptSecret(clean);
    mtServerKeyMask = maskSecret(clean, 'key');
  }

  let bcaSecretEnc = prev.bcaSnap.clientSecretEnc;
  let bcaSecretMask = prev.bcaSnap.clientSecretMask;
  if (bcaIn.clearClientSecret) {
    bcaSecretEnc = '';
    bcaSecretMask = '';
  } else if (typeof bcaIn.clientSecret === 'string' && bcaIn.clientSecret.trim()) {
    const clean = bcaIn.clientSecret.trim().slice(0, 200);
    bcaSecretEnc = encryptSecret(clean);
    bcaSecretMask = maskSecret(clean, 'key');
  }

  let bcaPrivEnc = prev.bcaSnap.privateKeyEnc;
  let bcaPrivMask = prev.bcaSnap.privateKeyMask;
  if (bcaIn.clearPrivateKey) {
    bcaPrivEnc = '';
    bcaPrivMask = '';
  } else if (typeof bcaIn.privateKey === 'string' && bcaIn.privateKey.trim()) {
    const clean = bcaIn.privateKey.trim().slice(0, 8000);
    bcaPrivEnc = encryptSecret(clean);
    bcaPrivMask = maskSecret(clean, 'pem');
  }

  let bcaPubEnc = prev.bcaSnap.webhookPublicKeyEnc;
  let bcaPubMask = prev.bcaSnap.webhookPublicKeyMask;
  if (bcaIn.clearWebhookPublicKey) {
    bcaPubEnc = '';
    bcaPubMask = '';
  } else if (typeof bcaIn.webhookPublicKey === 'string' && bcaIn.webhookPublicKey.trim()) {
    const clean = bcaIn.webhookPublicKey.trim().slice(0, 8000);
    bcaPubEnc = encryptSecret(clean);
    bcaPubMask = maskSecret(clean, 'pem');
  }

  const nextVault = {
    activeProvider: nextActive,
    midtrans: {
      mode:
        mtIn.mode === 'production' || mtIn.mode === 'sandbox'
          ? mtIn.mode
          : mtIn.mode === ''
            ? ''
            : prev.midtrans.mode,
      serverKeyEnc: mtServerKeyEnc,
      serverKeyMask: mtServerKeyMask,
      clientKey:
        mtIn.clientKey !== undefined
          ? String(mtIn.clientKey || '').trim().slice(0, 120)
          : prev.midtrans.clientKey,
      acquirer:
        mtIn.acquirer !== undefined
          ? String(mtIn.acquirer || 'gopay').trim().slice(0, 40) || 'gopay'
          : prev.midtrans.acquirer,
    },
    bcaSnap: {
      mode:
        bcaIn.mode === 'production' || bcaIn.mode === 'sandbox'
          ? bcaIn.mode
          : bcaIn.mode === ''
            ? ''
            : prev.bcaSnap.mode,
      baseUrl:
        bcaIn.baseUrl !== undefined
          ? String(bcaIn.baseUrl || '').trim().slice(0, 200)
          : prev.bcaSnap.baseUrl,
      clientId:
        bcaIn.clientId !== undefined
          ? String(bcaIn.clientId || '').trim().slice(0, 120)
          : prev.bcaSnap.clientId,
      clientSecretEnc: bcaSecretEnc,
      clientSecretMask: bcaSecretMask,
      privateKeyEnc: bcaPrivEnc,
      privateKeyMask: bcaPrivMask,
      webhookPublicKeyEnc: bcaPubEnc,
      webhookPublicKeyMask: bcaPubMask,
      merchantId:
        bcaIn.merchantId !== undefined
          ? String(bcaIn.merchantId || '').trim().slice(0, 60)
          : prev.bcaSnap.merchantId,
      partnerId:
        bcaIn.partnerId !== undefined
          ? String(bcaIn.partnerId || '').trim().slice(0, 60)
          : prev.bcaSnap.partnerId,
      channelId:
        bcaIn.channelId !== undefined
          ? String(bcaIn.channelId || '').trim().slice(0, 30)
          : prev.bcaSnap.channelId,
      terminalId:
        bcaIn.terminalId !== undefined
          ? String(bcaIn.terminalId || '').trim().slice(0, 30)
          : prev.bcaSnap.terminalId,
    },
    updatedAt: new Date().toISOString(),
  };

  await pool.query(
    `INSERT INTO site_settings (key, value, updated_by, updated_at)
     VALUES ($1, $2::jsonb, $3, NOW())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by, updated_at = NOW()`,
    [VAULT_SETTING_KEY, JSON.stringify(nextVault), userId || null]
  );
  invalidatePaymentVaultCache();
  return buildGatewayOverrides(nextVault);
}

export function sanitizePaymentVaultForOwner(runtime, midtransCfg, bcaSnapCfg) {
  const v = runtime.rawVault;
  const hasDbMtKey = Boolean(v.midtrans.serverKeyEnc);
  const hasEnvMtKey = Boolean(String(process.env.MIDTRANS_SERVER_KEY || '').trim());
  const hasDbBcaSecret = Boolean(v.bcaSnap.clientSecretEnc);
  const hasEnvBcaSecret = Boolean(String(process.env.BCA_SNAP_CLIENT_SECRET || '').trim());
  const hasDbBcaPriv = Boolean(v.bcaSnap.privateKeyEnc);
  const hasEnvBcaPriv = Boolean(String(process.env.BCA_SNAP_PRIVATE_KEY || '').trim());
  const hasDbBcaPub = Boolean(v.bcaSnap.webhookPublicKeyEnc);
  const hasEnvBcaPub = Boolean(String(process.env.BCA_SNAP_WEBHOOK_PUBLIC_KEY || '').trim());

  return {
    activeProvider: v.activeProvider,
    updatedAt: v.updatedAt,
    midtrans: {
      enabled: midtransCfg.configured,
      mode: midtransCfg.mode,
      selectedMode: v.midtrans.mode || midtransCfg.mode,
      source: hasDbMtKey ? 'owner_db' : hasEnvMtKey ? 'env' : 'none',
      hasServerKey: midtransCfg.configured,
      serverKeyMask: hasDbMtKey
        ? v.midtrans.serverKeyMask || '••••••••'
        : hasEnvMtKey
          ? maskSecret(process.env.MIDTRANS_SERVER_KEY, 'key')
          : '',
      clientKey: v.midtrans.clientKey || midtransCfg.clientKey || '',
      acquirer: v.midtrans.acquirer || midtransCfg.acquirer || 'gopay',
      webhookPath: '/api/payments/midtrans/notify',
      missing: midtransCfg.missing,
    },
    bcaSnap: {
      enabled: bcaSnapCfg.configured,
      mode: bcaSnapCfg.mode,
      selectedMode: v.bcaSnap.mode || bcaSnapCfg.mode,
      source:
        hasDbBcaSecret || hasDbBcaPriv || v.bcaSnap.clientId
          ? 'owner_db'
          : hasEnvBcaSecret || hasEnvBcaPriv
            ? 'env'
            : 'none',
      baseUrl: v.bcaSnap.baseUrl || bcaSnapCfg.baseUrl || '',
      clientId: v.bcaSnap.clientId || bcaSnapCfg.clientId || '',
      hasClientSecret: Boolean(bcaSnapCfg.clientSecret),
      clientSecretMask: hasDbBcaSecret
        ? v.bcaSnap.clientSecretMask || '••••••••'
        : hasEnvBcaSecret
          ? maskSecret(process.env.BCA_SNAP_CLIENT_SECRET, 'key')
          : '',
      hasPrivateKey: Boolean(bcaSnapCfg.privateKey),
      privateKeyMask: hasDbBcaPriv
        ? v.bcaSnap.privateKeyMask || 'PEM Key terenkripsi'
        : hasEnvBcaPriv
          ? maskSecret(process.env.BCA_SNAP_PRIVATE_KEY, 'pem')
          : '',
      hasWebhookPublicKey: Boolean(bcaSnapCfg.webhookPublicKey),
      webhookPublicKeyMask: hasDbBcaPub
        ? v.bcaSnap.webhookPublicKeyMask || 'PEM Key terenkripsi'
        : hasEnvBcaPub
          ? maskSecret(process.env.BCA_SNAP_WEBHOOK_PUBLIC_KEY, 'pem')
          : '',
      merchantId: v.bcaSnap.merchantId || bcaSnapCfg.merchantId || '',
      partnerId: v.bcaSnap.partnerId || bcaSnapCfg.partnerId || '',
      channelId: v.bcaSnap.channelId || bcaSnapCfg.channelId || '95251',
      terminalId: v.bcaSnap.terminalId || bcaSnapCfg.terminalId || 'A1234567',
      webhookPath: '/api/v1.0/qr/qr-mpm-notify',
      missing: bcaSnapCfg.missing,
    },
  };
}
