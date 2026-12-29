import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import '../styles/pos.css';
import '../styles/admin.css';
import {
  IconBookOpen,
  IconCheck,
  IconClock,
  IconClose,
  IconCoffee,
  IconDownload,
  IconEdit,
  IconEnvelope,
  IconExternalLink,
  IconInbox,
  IconLayout,
  IconLogOut,
  IconMapPin,
  IconMenu,
  IconPackage,
  IconPlus,
  IconQrCode,
  IconReceipt,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconTrendingUp,
  IconUpload,
  IconUsersOutline,
  IconWhatsApp,
} from '../components/Icons';
import { usePageTitle } from '../components/Layout';
import {
  PosApprovalsView,
  PosInventoryView,
  PosLoginGate,
  PosProfitView,
  PosShiftView,
  PosStaffTabsView,
  PosUsersView,
  PosVoidDialog,
  ROLE_LABELS,
} from '../components/PosBackoffice';
import { ProductThumb } from '../components/ProductThumb';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { useUiFeedback } from '../components/UiFeedback';
import { useCms } from '../context/CmsContext';
import { siteConfig } from '../data/site';
import { downloadCsv, OUTLET_LABELS, OUTLETS } from '../utils/modifiers';
import {
  buildQrisPayload,
  buildTableOrderUrl,
  CATEGORY_LABELS,
  formatIDR,
  ORDER_STATUS_META,
  parseQrisPayload,
} from '../utils/pos';
import { posApi } from '../utils/posApi';
import { buildQrSvgString } from '../utils/qr';

const INQUIRY_STATUS_LABELS = {
  new: 'Baru',
  in_progress: 'Diproses',
  done: 'Selesai',
};

const EMPTY_PRODUCT_FORM = {
  productId: null,
  name: '',
  categorySlug: 'coffee',
  price: 30000,
  hpp: 12000,
  hppMode: 'manual',
  recipe: [],
  stockQty: '',
  isAvailable: true,
  description: '',
  imageUrl: '/images/menu-kopi-susu.jpg',
};

function getDefaultRecipeQty(unit) {
  const u = String(unit || '').toLowerCase();
  if (u === 'pcs' || u === 'buah' || u === 'pack') return '1';
  if (u === 'ml') return '50';
  return '15';
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    reader.readAsDataURL(file);
  });
}

async function decodeQrFromImageFile(file) {
  const dataUrl = await fileToDataUrl(file);
  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('File gambar tidak bisa dibaca.'));
    el.src = dataUrl;
  });

  // 1. Try native hardware BarcodeDetector first (Chrome/Edge/macOS/Android — handles tilted & glossy metallic stickers)
  if (typeof window !== 'undefined' && 'BarcodeDetector' in window) {
    try {
      const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
      const results = await detector.detect(img);
      const hit = results.find((r) => r?.rawValue);
      if (hit?.rawValue) return String(hit.rawValue).trim();
    } catch {
      // Fall through to jsQR
    }
  }

  // 2. Fallback: jsQR with standard + high-contrast grayscale passes for glossy/gold QRIS standees
  const { default: jsQR } = await import('jsqr');
  for (const maxDim of [1100, 760]) {
    const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || 1) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h);
    const direct = jsQR(imgData.data, w, h, { inversionAttempts: 'attemptBoth' });
    if (direct?.data) return direct.data.trim();

    // High-contrast binarization pass for shadowed/metallic gold backgrounds
    const data = imgData.data;
    let sum = 0;
    const gray = new Uint8Array(w * h);
    for (let i = 0, p = 0; i < data.length; i += 4, p += 1) {
      const g = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
      gray[p] = g;
      sum += g;
    }
    const mean = sum / Math.max(1, gray.length);
    for (const offset of [-12, 0, -24]) {
      const thr = mean + offset;
      const bw = new Uint8ClampedArray(data.length);
      for (let p = 0, i = 0; p < gray.length; p += 1, i += 4) {
        const v = gray[p] < thr ? 0 : 255;
        bw[i] = v;
        bw[i + 1] = v;
        bw[i + 2] = v;
        bw[i + 3] = 255;
      }
      const binHit = jsQR(bw, w, h, { inversionAttempts: 'attemptBoth' });
      if (binHit?.data) return binHit.data.trim();
    }
  }
  throw new Error('Kode QR tidak terdeteksi di foto. Coba foto tegak lurus dari depan stiker QRIS atau paste string-nya.');
}

function formatEventDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const [y, m, d] = s.split('-').map(Number);
    try {
      return new Date(y, m - 1, d).toLocaleDateString('id-ID', {
        weekday: 'short',
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return s;
    }
  }
  return s;
}

function formatGuestsLabel(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  return /^\d+$/.test(s) ? `${s} orang` : s;
}

function buildEmailLinks(to, subject, body) {
  const cleanTo = String(to || '').replace(/[\r\n\s]+/g, '');
  return {
    gmailHref: `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(cleanTo)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
    mailtoHref: `mailto:${cleanTo}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`,
  };
}

function buildEmailTemplates(inq) {
  const name = inq?.name || 'Kak';
  const topic = inq?.topic_label || 'permintaan Anda';
  const metaParts = [
    inq?.event_date ? formatEventDate(inq.event_date) : '',
    inq?.guests ? formatGuestsLabel(inq.guests) : '',
  ].filter(Boolean);
  const metaSuffix = metaParts.length ? ` (${metaParts.join(' • ')})` : '';
  return [
    {
      id: 'confirm',
      label: 'Konfirmasi & Detail',
      body: `Halo ${name},\n\nTerima kasih telah menghubungi Semampire Coffee terkait ${topic}${metaSuffix}.\n\nTim kami telah menerima permintaan Anda. Mohon konfirmasi jam mulai serta kebutuhan menu atau fasilitas yang diinginkan agar kami dapat menyiapkan penawaran terbaik.\n\nSalam hangat,\nTim Semampire Coffee\nBlok M & Wisma Subud Cilandak`,
    },
    {
      id: 'available',
      label: 'Slot Tersedia',
      body: `Halo ${name},\n\nKabar baik — slot untuk ${topic}${metaSuffix} saat ini tersedia di Semampire Coffee.\n\nApakah Anda berkenan menjadwalkan diskusi singkat atau lanjut ke tahap konfirmasi DP untuk mengunci tanggal tersebut?\n\nSalam hangat,\nTim Semampire Coffee`,
    },
    {
      id: 'quote',
      label: 'Kirim Penawaran',
      body: `Halo ${name},\n\nMenindaklanjuti permintaan ${topic}${metaSuffix}, berikut kami siapkan estimasi paket kopi, non-kopi, dan pastry dari Semampire Coffee.\n\nSilakan informasikan apabila ada preferensi khusus agar penawaran dapat kami sesuaikan.\n\nSalam hangat,\nTim Semampire Coffee`,
    },
  ];
}

function buildReplyTarget(inq) {
  const contact = String(inq.contact || '').trim();
  if (!contact) return null;
  const greeting = `Halo ${inq.name || 'Kak'}, terima kasih telah menghubungi Semampire Coffee terkait ${inq.topic_label || 'permintaan Anda'}.`;
  if (contact.includes('@')) {
    const cleanTo = contact.replace(/[\r\n\s]+/g, '');
    const subject = `Re: ${inq.topic_label || 'Permintaan'} — Semampire Coffee`;
    const defaultBody = buildEmailTemplates(inq)[0].body;
    const { gmailHref, mailtoHref } = buildEmailLinks(cleanTo, subject, defaultBody);
    return {
      type: 'email',
      label: 'Balas Email',
      to: cleanTo,
      subject,
      body: defaultBody,
      gmailHref,
      mailtoHref,
    };
  }
  const digits = contact.replace(/\D/g, '');
  if (digits.length >= 8) {
    const waNum = digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
    return {
      type: 'whatsapp',
      label: 'Chat WhatsApp',
      href: `https://wa.me/${waNum}?text=${encodeURIComponent(greeting)}`,
    };
  }
  return null;
}

function formatDateTime(iso) {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso || '';
  }
}

const TAB_META = {
  inbox: { label: 'Inbox & Ringkasan', group: 'Operasional' },
  approvals: { label: 'Persetujuan Owner', group: 'Manajemen Kasir & POS' },
  orders: { label: 'Transaksi & Antrean', group: 'Manajemen Kasir & POS' },
  shifts: { label: 'Shift & Kas Laci', group: 'Manajemen Kasir & POS' },
  staffTabs: { label: 'Kasbon Karyawan', group: 'Manajemen Kasir & POS' },
  profit: { label: 'Grafik BI & Laba Rugi', group: 'Manajemen Kasir & POS' },
  menu: { label: 'Menu, Resep & Foto', group: 'Manajemen Kasir & POS' },
  inventory: { label: 'Stok Bahan & Porsi', group: 'Manajemen Kasir & POS' },
  tables: { label: 'QR Meja', group: 'Manajemen Kasir & POS' },
  payments: { label: 'Pembayaran & QRIS', group: 'Manajemen Kasir & POS' },
  staff: { label: 'Akun Staf & Kasir', group: 'Manajemen Kasir & POS' },
  landing: { label: 'Konten Landing Page', group: 'Manajemen Konten' },
  outlets: { label: 'Lokasi & Jam Buka', group: 'Manajemen Konten' },
  journal: { label: 'Journal & Cerita', group: 'Manajemen Konten' },
};

export function AdminPage() {
  usePageTitle('Admin Studio');
  const navigate = useNavigate();
  const prefersReduced = useReducedMotion();
  const { refreshCms } = useCms();
  const { confirm, toast: uiToast } = useUiFeedback();

  const [authChecked, setAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [dbError, setDbError] = useState('');

  const [activeTab, setActiveTab] = useState('inbox');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [toast, setToast] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploadingKey, setUploadingKey] = useState('');

  const [stats, setStats] = useState(null);
  const [landingDraft, setLandingDraft] = useState(null);
  const [outletsDraft, setOutletsDraft] = useState([]);
  const [journalDraft, setJournalDraft] = useState([]);
  const [featuresDraft, setFeaturesDraft] = useState({
    loyaltyPointsEnabled: true,
    pointsPerAmount: 10000,
    pointsRewardTarget: 10,
    pointsRewardLabel: '1 Minuman Gratis',
    qrisStaticBlokM: '',
    qrisStaticSubud: '',
    branchServiceModes: { 'blok-m': 'both', subud: 'both' },
  });
  const [savingServiceMode, setSavingServiceMode] = useState('');
  const [togglingLoyalty, setTogglingLoyalty] = useState(false);
  const [loyaltyPanelOpen, setLoyaltyPanelOpen] = useState(false);
  const [loyaltyRuleDraft, setLoyaltyRuleDraft] = useState({
    pointsPerAmount: '10000',
    pointsRewardTarget: '10',
    pointsRewardLabel: '1 Minuman Gratis',
  });
  const [savingLoyaltyRules, setSavingLoyaltyRules] = useState(false);
  const [loyaltyCustomers, setLoyaltyCustomers] = useState([]);
  const [loyaltySummary, setLoyaltySummary] = useState({ totalMembers: 0, totalPoints: 0 });
  const [loyaltyQuery, setLoyaltyQuery] = useState('');
  const [adjustingCustId, setAdjustingCustId] = useState(null);
  const [qrisPanelOpen, setQrisPanelOpen] = useState(false);
  const [qrisDraftBlokM, setQrisDraftBlokM] = useState('');
  const [qrisDraftSubud, setQrisDraftSubud] = useState('');
  const [savingQris, setSavingQris] = useState(false);
  const [decodingQrSlot, setDecodingQrSlot] = useState('');
  const [productsList, setProductsList] = useState([]);
  const [ingredientsList, setIngredientsList] = useState([]);
  const [inquiries, setInquiries] = useState([]);
  const [orders, setOrders] = useState([]);
  const [tables, setTables] = useState([]);
  const [recipeLoading, setRecipeLoading] = useState(false);
  const recipeReqIdRef = useRef(0);

  // Filters, QR Meja & modal state
  const [inqFilter, setInqFilter] = useState('all');
  const [inqQuery, setInqQuery] = useState('');
  const [inqNoteDrafts, setInqNoteDrafts] = useState({});
  const [savingNoteId, setSavingNoteId] = useState(null);
  const [orderFilter, setOrderFilter] = useState('all');
  const [orderOutletFilter, setOrderOutletFilter] = useState('all');
  const [orderQuery, setOrderQuery] = useState('');
  const [voidTargetOrder, setVoidTargetOrder] = useState(null);
  const [pendingVoidOrderIds, setPendingVoidOrderIds] = useState([]);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const [unpaidStaffTabCount, setUnpaidStaffTabCount] = useState(0);
  const [openShiftsCount, setOpenShiftsCount] = useState(0);
  const [qrBaseOrigin, setQrBaseOrigin] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : 'http://localhost:5173'
  );
  const [newTableNo, setNewTableNo] = useState('');
  const [newTableArea, setNewTableArea] = useState('Blok M Slow Bar');
  const [menuQuery, setMenuQuery] = useState('');
  const [menuCat, setMenuCat] = useState('all');
  const [productModalOpen, setProductModalOpen] = useState(false);
  const [productForm, setProductForm] = useState(EMPTY_PRODUCT_FORM);
  const productDialogRef = useRef(null);
  const [replyModal, setReplyModal] = useState(null);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [replyError, setReplyError] = useState('');
  const [emailDelivery, setEmailDelivery] = useState({
    configured: false,
    provider: null,
    sender: null,
  });
  const [paymentGateways, setPaymentGateways] = useState(null);
  const [gwTab, setGwTab] = useState('midtrans'); // 'midtrans' | 'bca_snap' | 'static_qris'
  const [mtForm, setMtForm] = useState({
    mode: 'sandbox',
    serverKey: '',
    clientKey: '',
    acquirer: 'gopay',
  });
  const [bcaForm, setBcaForm] = useState({
    mode: 'sandbox',
    baseUrl: 'https://sandbox.bca.co.id',
    clientId: '',
    clientSecret: '',
    merchantId: '',
    partnerId: '',
    channelId: '95251',
    terminalId: 'A1234567',
    privateKey: '',
    webhookPublicKey: '',
  });
  const [savingGateway, setSavingGateway] = useState('');
  const [testingGateway, setTestingGateway] = useState('');
  const [gatewayTestResult, setGatewayTestResult] = useState(null);
  const [midtransStatus, setMidtransStatus] = useState({
    enabled: false,
    mode: 'sandbox',
    missing: ['MIDTRANS_SERVER_KEY'],
    webhookPath: '/api/payments/midtrans/notify',
  });
  const [bcaSnapStatus, setBcaSnapStatus] = useState({
    enabled: false,
    mode: 'sandbox',
    missing: [],
    webhookPath: '/api/v1.0/qr/qr-mpm-notify',
  });
  const replyDialogRef = useRef(null);

  const showToast = useCallback(
    (msg, detail = '') => {
      setErrorMsg('');
      uiToast.success(msg, detail);
    },
    [uiToast]
  );

  const checkHealthAndSession = useCallback(async () => {
    try {
      await posApi.health();
      setDbError('');
      const { user } = await posApi.me();
      setCurrentUser(user || null);
    } catch {
      setDbError('Database PostgreSQL Docker / server API belum aktif.');
      setCurrentUser(null);
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    checkHealthAndSession();
  }, [checkHealthAndSession]);

  const canAccessAdmin = currentUser?.role === 'owner' || currentUser?.role === 'manager';
  const isOwner = currentUser?.role === 'owner';

  const applyPaymentGatewaysState = useCallback((gw) => {
    if (!gw || typeof gw !== 'object') return;
    setPaymentGateways(gw);
    if (gw.midtrans) {
      setMidtransStatus({
        enabled: Boolean(gw.midtrans.enabled),
        mode: gw.midtrans.mode || 'sandbox',
        missing: gw.midtrans.missing || [],
        webhookPath: gw.midtrans.webhookPath || '/api/payments/midtrans/notify',
      });
      setMtForm((prev) => ({
        ...prev,
        mode: gw.midtrans.selectedMode || gw.midtrans.mode || 'sandbox',
        clientKey: gw.midtrans.clientKey || '',
        acquirer: gw.midtrans.acquirer || 'gopay',
      }));
    }
    if (gw.bcaSnap) {
      setBcaSnapStatus({
        enabled: Boolean(gw.bcaSnap.enabled),
        mode: gw.bcaSnap.mode || 'sandbox',
        missing: gw.bcaSnap.missing || [],
        webhookPath: gw.bcaSnap.webhookPath || '/api/v1.0/qr/qr-mpm-notify',
      });
      setBcaForm((prev) => ({
        ...prev,
        mode: gw.bcaSnap.selectedMode || gw.bcaSnap.mode || 'sandbox',
        baseUrl: gw.bcaSnap.baseUrl || (gw.bcaSnap.mode === 'production' ? 'https://api.klikbca.com' : 'https://sandbox.bca.co.id'),
        clientId: gw.bcaSnap.clientId || '',
        merchantId: gw.bcaSnap.merchantId || '',
        partnerId: gw.bcaSnap.partnerId || '',
        channelId: gw.bcaSnap.channelId || '95251',
        terminalId: gw.bcaSnap.terminalId || 'A1234567',
      }));
    }
  }, []);

  const loadAdminData = useCallback(async () => {
    if (!canAccessAdmin) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const [data, ordersRes, tablesRes, shiftsRes, custRes] = await Promise.all([
        posApi.getAdminOverview(),
        posApi.getOrders('all'),
        posApi.publicTables(),
        posApi.getShifts('all'),
        isOwner ? posApi.getAdminCustomers().catch(() => null) : Promise.resolve(null),
      ]);
      setStats(data.stats);
      setLandingDraft(data.landing);
      setOutletsDraft(Array.isArray(data.outlets) ? data.outlets : []);
      setJournalDraft(Array.isArray(data.journal) ? data.journal : []);
      if (data.features && typeof data.features === 'object') {
        const qBlokM = String(data.features.qrisStaticBlokM || '');
        const qSubud = String(data.features.qrisStaticSubud || '');
        const perAmt = Number(data.features.pointsPerAmount) || 10000;
        const rewardTarget = Number(data.features.pointsRewardTarget) || 10;
        const rewardLabel = String(data.features.pointsRewardLabel || '1 Minuman Gratis');
        const rawModes =
          data.features.branchServiceModes && typeof data.features.branchServiceModes === 'object'
            ? data.features.branchServiceModes
            : {};
        setFeaturesDraft({
          loyaltyPointsEnabled: data.features.loyaltyPointsEnabled !== false,
          pointsPerAmount: perAmt,
          pointsRewardTarget: rewardTarget,
          pointsRewardLabel: rewardLabel,
          qrisStaticBlokM: qBlokM,
          qrisStaticSubud: qSubud,
          branchServiceModes: {
            'blok-m': rawModes['blok-m'] || 'both',
            subud: rawModes.subud || 'both',
          },
        });
        setLoyaltyRuleDraft({
          pointsPerAmount: String(perAmt),
          pointsRewardTarget: String(rewardTarget),
          pointsRewardLabel: rewardLabel,
        });
        setQrisDraftBlokM(qBlokM);
        setQrisDraftSubud(qSubud);
      }
      if (custRes) {
        setLoyaltyCustomers(Array.isArray(custRes.customers) ? custRes.customers : []);
        setLoyaltySummary(custRes.summary || { totalMembers: 0, totalPoints: 0 });
      }
      setProductsList(Array.isArray(data.products) ? data.products : []);
      setIngredientsList(Array.isArray(data.ingredients) ? data.ingredients : []);
      setInquiries(Array.isArray(data.inquiries) ? data.inquiries : []);
      setEmailDelivery(data.emailDelivery || { configured: false, provider: null, sender: null });
      if (data.paymentGateways) {
        applyPaymentGatewaysState(data.paymentGateways);
      } else {
        if (data.midtransStatus) setMidtransStatus(data.midtransStatus);
        if (data.bcaSnapStatus) setBcaSnapStatus(data.bcaSnapStatus);
      }
      setOrders(Array.isArray(ordersRes.orders) ? ordersRes.orders : []);
      setPendingVoidOrderIds(
        Array.isArray(ordersRes.pendingVoidOrderIds) ? ordersRes.pendingVoidOrderIds : []
      );
      setPendingApprovalsCount(Number(data.stats?.pendingApprovals) || 0);
      setUnpaidStaffTabCount(Number(data.stats?.unpaidStaffTabCount) || 0);
      setTables(Array.isArray(tablesRes.tables) ? tablesRes.tables : []);
      setOpenShiftsCount(
        (shiftsRes.shifts || []).filter((s) => s.status === 'open').length
      );
    } catch (err) {
      setErrorMsg(err.message || 'Gagal memuat data admin.');
    } finally {
      setLoading(false);
    }
  }, [canAccessAdmin, isOwner]);

  useEffect(() => {
    if (canAccessAdmin) loadAdminData();
  }, [canAccessAdmin, loadAdminData]);

  // Real-time SSE sync for cashier orders, table orders, and contact inquiries
  useEffect(() => {
    if (!canAccessAdmin) return undefined;
    return posApi.subscribeEvents(() => {
      loadAdminData();
    });
  }, [canAccessAdmin, loadAdminData]);

  // Prevent non-owner from staying on owner-only tabs when switching accounts
  useEffect(() => {
    if (!isOwner && (activeTab === 'profit' || activeTab === 'staff' || activeTab === 'payments')) {
      setActiveTab('inbox');
    }
  }, [isOwner, activeTab]);

  useEffect(() => {
    const dlg = productDialogRef.current;
    if (!dlg) return;
    if (productModalOpen && !dlg.open) dlg.showModal();
    else if (!productModalOpen && dlg.open) dlg.close();
  }, [productModalOpen]);

  useEffect(() => {
    const dlg = replyDialogRef.current;
    if (!dlg) return;
    if (replyModal && !dlg.open) dlg.showModal();
    else if (!replyModal && dlg.open) dlg.close();
  }, [replyModal]);

  // Light-dismiss fallback for browsers without native <dialog closedby="any"> (e.g. Safari)
  useEffect(() => {
    if ('closedBy' in HTMLDialogElement.prototype) return undefined;
    const dialogs = [productDialogRef.current, replyDialogRef.current].filter(Boolean);
    if (!dialogs.length) return undefined;
    const cleanups = dialogs.map((dlg) => {
      let pressedOutside = false;
      const isOutside = (e) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e) => {
        pressedOutside = isOutside(e);
      };
      const onUp = (e) => {
        if (pressedOutside && isOutside(e)) dlg.close();
      };
      dlg.addEventListener('pointerdown', onDown);
      dlg.addEventListener('pointerup', onUp);
      return () => {
        dlg.removeEventListener('pointerdown', onDown);
        dlg.removeEventListener('pointerup', onUp);
      };
    });
    return () => cleanups.forEach((fn) => fn());
  }, [authChecked, currentUser]);

  const handleLogout = async () => {
    try {
      await posApi.logout();
    } catch {
      // ignore
    }
    setCurrentUser(null);
  };

  const handleUploadFile = async (file, key, onUrl) => {
    if (!file) return;
    setUploadingKey(key);
    setErrorMsg('');
    try {
      const dataUrl = await fileToDataUrl(file);
      const { url } = await posApi.uploadAdminImage(dataUrl, file.name);
      onUrl(url);
      showToast('Foto berhasil diupload.');
    } catch (err) {
      setErrorMsg(err.message || 'Gagal upload gambar (pastikan JPG/PNG/WebP maks 5 MB).');
    } finally {
      setUploadingKey('');
    }
  };

  // --- Save handlers ---
  const handleSaveLanding = async (e) => {
    e.preventDefault();
    if (!landingDraft) return;
    setSaving(true);
    setErrorMsg('');
    try {
      await posApi.saveAdminSetting('landing', landingDraft);
      await refreshCms();
      showToast('Konten Landing Page berhasil dipublikasikan!');
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menyimpan Landing Page.');
    } finally {
      setSaving(false);
    }
  };

  const qrisBlokMParsed = useMemo(
    () => (qrisDraftBlokM.trim() ? parseQrisPayload(qrisDraftBlokM) : null),
    [qrisDraftBlokM]
  );
  const qrisSubudParsed = useMemo(
    () => (qrisDraftSubud.trim() ? parseQrisPayload(qrisDraftSubud) : null),
    [qrisDraftSubud]
  );
  const savedQrisInfo = useMemo(
    () => (featuresDraft.qrisStaticBlokM ? parseQrisPayload(featuresDraft.qrisStaticBlokM) : null),
    [featuresDraft.qrisStaticBlokM]
  );
  const qrisTestPreview = useMemo(() => {
    if (!qrisBlokMParsed?.valid) return null;
    return buildQrisPayload({
      staticQris: qrisBlokMParsed.raw,
      orderNumber: 'TEST01',
      amount: 25000,
    });
  }, [qrisBlokMParsed]);

  const handleDecodeQrisPhoto = async (file, slot) => {
    if (!file) return;
    setDecodingQrSlot(slot);
    try {
      const raw = await decodeQrFromImageFile(file);
      const parsed = parseQrisPayload(raw);
      if (!parsed.valid) {
        uiToast.error('Foto bukan QRIS yang valid', parsed.error);
        return;
      }
      if (slot === 'subud') setQrisDraftSubud(parsed.raw);
      else setQrisDraftBlokM(parsed.raw);
      showToast(
        `QRIS ${parsed.acquirer} berhasil dibaca!`,
        `Merchant: ${parsed.merchantName} · Klik "Simpan QRIS BCA" untuk mengaktifkan.`
      );
    } catch (err) {
      uiToast.error('Gagal membaca foto QRIS', err.message);
    } finally {
      setDecodingQrSlot('');
    }
  };

  const handleChangeBranchServiceMode = async (branchSlug, mode) => {
    if (!isOwner || savingServiceMode) return;
    const prevModes = featuresDraft.branchServiceModes || { 'blok-m': 'both', subud: 'both' };
    if (prevModes[branchSlug] === mode) return;
    const nextModes = { ...prevModes, [branchSlug]: mode };
    setSavingServiceMode(branchSlug);
    try {
      const next = { ...featuresDraft, branchServiceModes: nextModes };
      const res = await posApi.saveAdminSetting('features', next);
      if (res?.value) setFeaturesDraft(res.value);
      else setFeaturesDraft(next);
      const modeLabel =
        mode === 'pickup_only'
          ? 'Ambil di Bar (Tidak Diantar)'
          : mode === 'table_only'
            ? 'Antar ke Meja (Scan QR)'
            : 'Keduanya (Meja & Ambil di Bar)';
      showToast(`Layanan ${OUTLET_LABELS[branchSlug] || branchSlug}: ${modeLabel}`);
    } catch (err) {
      uiToast.error('Gagal menyimpan mode layanan cabang', err.message);
    } finally {
      setSavingServiceMode('');
    }
  };

  const handleSelectActiveGateway = async (activeProvider) => {
    if (!isOwner || savingGateway) return;
    if ((paymentGateways?.activeProvider || 'auto') === activeProvider) return;
    setSavingGateway('provider');
    try {
      const res = await posApi.savePaymentGateways({ activeProvider });
      if (res?.paymentGateways) applyPaymentGatewaysState(res.paymentGateways);
      const label =
        activeProvider === 'midtrans'
          ? 'Midtrans QRIS Auto-LUNAS'
          : activeProvider === 'bca_snap'
            ? 'BCA Open API SNAP BI'
            : activeProvider === 'static_qris'
              ? 'Stiker QRIS BCA (EMVCo)'
              : 'Otomatis (Midtrans → BCA SNAP → Stiker)';
      showToast(`Mode Pembayaran: ${label}`);
    } catch (err) {
      uiToast.error('Gagal mengganti mode pembayaran', err.message);
    } finally {
      setSavingGateway('');
    }
  };

  const handleSaveMidtrans = async (e) => {
    e.preventDefault();
    if (!isOwner || savingGateway) return;
    setSavingGateway('midtrans');
    setGatewayTestResult(null);
    try {
      const payload = {
        midtrans: {
          mode: mtForm.mode,
          clientKey: mtForm.clientKey.trim(),
          acquirer: mtForm.acquirer,
          ...(mtForm.serverKey.trim() ? { serverKey: mtForm.serverKey.trim() } : {}),
        },
      };
      const res = await posApi.savePaymentGateways(payload);
      if (res?.paymentGateways) applyPaymentGatewaysState(res.paymentGateways);
      setMtForm((prev) => ({ ...prev, serverKey: '' }));
      showToast('Konfigurasi Midtrans tersimpan', 'Server Key dienkripsi AES-256-GCM di server.');
    } catch (err) {
      uiToast.error('Gagal menyimpan Midtrans', err.message);
    } finally {
      setSavingGateway('');
    }
  };

  const handleSaveBcaSnap = async (e) => {
    e.preventDefault();
    if (!isOwner || savingGateway) return;
    setSavingGateway('bca_snap');
    setGatewayTestResult(null);
    try {
      const payload = {
        bcaSnap: {
          mode: bcaForm.mode,
          baseUrl: bcaForm.baseUrl.trim(),
          clientId: bcaForm.clientId.trim(),
          merchantId: bcaForm.merchantId.trim(),
          partnerId: bcaForm.partnerId.trim(),
          channelId: bcaForm.channelId.trim(),
          terminalId: bcaForm.terminalId.trim(),
          ...(bcaForm.clientSecret.trim() ? { clientSecret: bcaForm.clientSecret.trim() } : {}),
          ...(bcaForm.privateKey.trim() ? { privateKey: bcaForm.privateKey.trim() } : {}),
          ...(bcaForm.webhookPublicKey.trim() ? { webhookPublicKey: bcaForm.webhookPublicKey.trim() } : {}),
        },
      };
      const res = await posApi.savePaymentGateways(payload);
      if (res?.paymentGateways) applyPaymentGatewaysState(res.paymentGateways);
      setBcaForm((prev) => ({ ...prev, clientSecret: '', privateKey: '', webhookPublicKey: '' }));
      showToast('Konfigurasi BCA SNAP tersimpan', 'Kunci rahasia dienkripsi AES-256-GCM di server.');
    } catch (err) {
      uiToast.error('Gagal menyimpan BCA SNAP', err.message);
    } finally {
      setSavingGateway('');
    }
  };

  const handleClearGatewaySecret = async (provider, fieldKey, label) => {
    if (!isOwner || savingGateway) return;
    const ok = await confirm({
      title: `Hapus ${label}?`,
      message: `${label} yang tersimpan di brankas Owner akan dihapus. Jika variabel Vercel tidak terpasang, gateway ini akan nonaktif sampai Anda memasukkan key baru.`,
      confirmText: 'Ya, Hapus',
      cancelText: 'Batal',
      tone: 'danger',
    });
    if (!ok) return;
    setSavingGateway(provider);
    setGatewayTestResult(null);
    try {
      const body =
        provider === 'midtrans'
          ? { midtrans: { [fieldKey]: true } }
          : { bcaSnap: { [fieldKey]: true } };
      const res = await posApi.savePaymentGateways(body);
      if (res?.paymentGateways) applyPaymentGatewaysState(res.paymentGateways);
      showToast(`${label} dihapus dari brankas.`);
    } catch (err) {
      uiToast.error(`Gagal menghapus ${label}`, err.message);
    } finally {
      setSavingGateway('');
    }
  };

  const handleTestGateway = async (provider) => {
    if (!isOwner || testingGateway) return;
    setTestingGateway(provider);
    setGatewayTestResult(null);
    try {
      const res = await posApi.testPaymentGateway(provider);
      setGatewayTestResult(res);
      if (res?.ok) {
        showToast(`Koneksi ${provider === 'midtrans' ? 'Midtrans' : 'BCA SNAP'} berhasil!`, res.message);
      } else {
        uiToast.error(
          `Tes Koneksi ${provider === 'midtrans' ? 'Midtrans' : 'BCA SNAP'} gagal`,
          res?.message || 'Cek ulang key & mode.'
        );
      }
    } catch (err) {
      const msg = err.message || 'Gagal menghubungi server gateway.';
      setGatewayTestResult({ provider, ok: false, message: msg });
      uiToast.error('Tes Koneksi gagal', msg);
    } finally {
      setTestingGateway('');
    }
  };

  const handleCopyWebhookUrl = async (webhookPath) => {
    const fullUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://semampire.vercel.app'}${webhookPath}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      showToast('Webhook URL disalin', fullUrl);
    } catch {
      showToast('Salin URL manual', fullUrl);
    }
  };

  const handleSaveQrisSettings = async (e) => {
    e.preventDefault();
    if (!isOwner || savingQris) return;
    if (qrisDraftBlokM.trim() && !qrisBlokMParsed?.valid) {
      uiToast.error('QRIS Utama / Blok M tidak valid', qrisBlokMParsed?.error || '');
      return;
    }
    if (qrisDraftSubud.trim() && !qrisSubudParsed?.valid) {
      uiToast.error('QRIS Wisma Subud tidak valid', qrisSubudParsed?.error || '');
      return;
    }
    setSavingQris(true);
    try {
      const next = {
        ...featuresDraft,
        qrisStaticBlokM: qrisBlokMParsed?.valid ? qrisBlokMParsed.raw : '',
        qrisStaticSubud: qrisSubudParsed?.valid ? qrisSubudParsed.raw : '',
      };
      const res = await posApi.saveAdminSetting('features', next);
      if (res?.value) {
        setFeaturesDraft(res.value);
        setQrisDraftBlokM(res.value.qrisStaticBlokM || '');
        setQrisDraftSubud(res.value.qrisStaticSubud || '');
      }
      await refreshCms();
      showToast(
        next.qrisStaticBlokM ? 'QRIS BCA aktif di Kasir & QR Meja!' : 'QRIS dikembalikan ke mode simulasi.',
        next.qrisStaticBlokM
          ? `Merchant: ${qrisBlokMParsed.merchantName} · Nominal otomatis terkunci per transaksi.`
          : ''
      );
      setQrisPanelOpen(false);
    } catch (err) {
      uiToast.error('Gagal menyimpan QRIS BCA', err.message);
    } finally {
      setSavingQris(false);
    }
  };

  const handleResetQrisSettings = async () => {
    const ok = await confirm({
      title: 'Reset QRIS ke Mode Simulasi?',
      message: 'String QRIS BCA akan dihapus dan kasir/pelanggan akan kembali menampilkan QRIS simulasi.',
      confirmLabel: 'Reset ke Simulasi',
      tone: 'warning',
    });
    if (!ok) return;
    setSavingQris(true);
    try {
      const next = { ...featuresDraft, qrisStaticBlokM: '', qrisStaticSubud: '' };
      const res = await posApi.saveAdminSetting('features', next);
      if (res?.value) setFeaturesDraft(res.value);
      setQrisDraftBlokM('');
      setQrisDraftSubud('');
      await refreshCms();
      showToast('QRIS dikembalikan ke mode simulasi.');
      setQrisPanelOpen(false);
    } catch (err) {
      uiToast.error('Gagal mereset QRIS', err.message);
    } finally {
      setSavingQris(false);
    }
  };

  const handleToggleLoyaltyPoints = async () => {
    if (!isOwner || togglingLoyalty) return;
    const prev = featuresDraft;
    const next = {
      ...prev,
      loyaltyPointsEnabled: !prev.loyaltyPointsEnabled,
    };
    setFeaturesDraft(next);
    setTogglingLoyalty(true);
    try {
      const res = await posApi.saveAdminSetting('features', next);
      if (res?.value) setFeaturesDraft(res.value);
      await refreshCms();
      showToast(
        next.loyaltyPointsEnabled
          ? 'Program Poin Member DIAKTIFKAN di aplikasi /order.'
          : 'Program Poin Member DINONAKTIFKAN. Saldo poin lama tetap tersimpan aman.'
      );
    } catch (err) {
      setFeaturesDraft(prev);
      setErrorMsg(err.message || 'Gagal mengubah pengaturan Program Poin.');
    } finally {
      setTogglingLoyalty(false);
    }
  };

  const handleSaveLoyaltyRules = async (e) => {
    e.preventDefault();
    if (!isOwner || savingLoyaltyRules) return;
    const perAmt = Math.max(1000, Math.round(Number(String(loyaltyRuleDraft.pointsPerAmount).replace(/\D/g, '')) || 10000));
    const target = Math.min(500, Math.max(1, Math.round(Number(String(loyaltyRuleDraft.pointsRewardTarget).replace(/\D/g, '')) || 10)));
    const label = String(loyaltyRuleDraft.pointsRewardLabel || '').trim() || '1 Minuman Gratis';
    setSavingLoyaltyRules(true);
    try {
      const next = {
        ...featuresDraft,
        pointsPerAmount: perAmt,
        pointsRewardTarget: target,
        pointsRewardLabel: label,
      };
      const res = await posApi.saveAdminSetting('features', next);
      if (res?.value) setFeaturesDraft(res.value);
      await refreshCms();
      showToast('Aturan Poin Diperbarui', `1 poin tiap ${formatIDR(perAmt)} · Tukar ${target} poin → ${label}`);
    } catch (err) {
      uiToast.error('Gagal menyimpan aturan poin', err.message);
    } finally {
      setSavingLoyaltyRules(false);
    }
  };

  const handleAdjustCustomerPoints = async (cust, delta, actionLabel = '') => {
    if (!isOwner || adjustingCustId) return;
    if (delta < -1) {
      const ok = await confirm({
        title: `Tukar ${Math.abs(delta)} Poin ${cust.name}?`,
        message: `Saldo poin akan berkurang dari ${cust.points} menjadi ${cust.points + delta} poin (${actionLabel || featuresDraft.pointsRewardLabel}).`,
        detail: `${cust.name} · ${cust.phone}`,
        confirmLabel: 'Konfirmasi Tukar',
        tone: 'primary',
      });
      if (!ok) return;
    }
    setAdjustingCustId(cust.id);
    try {
      const res = await posApi.adjustCustomerPoints(cust.id, { delta, reason: actionLabel });
      const nextPts = res?.customer?.points ?? Math.max(0, cust.points + delta);
      setLoyaltyCustomers((prev) =>
        prev.map((c) => (c.id === cust.id ? { ...c, points: nextPts } : c))
      );
      setLoyaltySummary((prev) => ({
        ...prev,
        totalPoints: Math.max(0, prev.totalPoints + delta),
      }));
      showToast(
        delta < 0 ? 'Poin Ditukar' : 'Poin Ditambahkan',
        `${cust.name}: ${delta > 0 ? `+${delta}` : delta} poin (saldo ${nextPts} poin)`
      );
    } catch (err) {
      uiToast.error('Gagal memperbarui poin', err.message);
    } finally {
      setAdjustingCustId(null);
    }
  };

  const filteredLoyaltyCustomers = useMemo(() => {
    const q = loyaltyQuery.trim().toLowerCase();
    if (!q) return loyaltyCustomers;
    return loyaltyCustomers.filter(
      (c) =>
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.phone || '').toLowerCase().includes(q)
    );
  }, [loyaltyCustomers, loyaltyQuery]);

  const handleSaveOutlets = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    try {
      await posApi.saveAdminSetting('outlets', outletsDraft);
      await refreshCms();
      await loadAdminData();
      showToast('Data Lokasi & Jam Buka berhasil diperbarui!');
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menyimpan Lokasi.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveJournal = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    try {
      await posApi.saveAdminSetting('journal', journalDraft);
      await refreshCms();
      await loadAdminData();
      showToast('Daftar Journal / Cerita berhasil diperbarui!');
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menyimpan Journal.');
    } finally {
      setSaving(false);
    }
  };

  const ingredientById = useMemo(
    () => new Map(ingredientsList.map((i) => [Number(i.id), i])),
    [ingredientsList]
  );

  const liveRecipeHpp = useMemo(() => {
    if (!isOwner) return 0;
    return Math.round(
      (productForm.recipe || []).reduce((sum, row) => {
        const ing = ingredientById.get(Number(row.ingredientId));
        const qty = Number(row.qty) || 0;
        if (!ing || qty <= 0) return sum;
        return sum + qty * Number(ing.unit_cost || 0);
      }, 0)
    );
  }, [isOwner, productForm.recipe, ingredientById]);

  const effectiveModalHpp =
    isOwner && productForm.hppMode === 'recipe' && (productForm.recipe || []).length > 0
      ? liveRecipeHpp
      : Number(productForm.hpp) || 0;

  const openCreateProduct = () => {
    recipeReqIdRef.current += 1;
    setRecipeLoading(false);
    setProductForm(EMPTY_PRODUCT_FORM);
    setProductModalOpen(true);
  };

  const openEditProduct = async (p) => {
    const reqId = ++recipeReqIdRef.current;
    setProductForm({
      productId: p.product_id,
      name: p.name || '',
      categorySlug: p.category_slug || 'coffee',
      price: p.price || 0,
      hpp: p.hpp ?? Math.round((p.price || 0) * 0.4),
      hppMode: p.hpp_mode || 'manual',
      recipe: [],
      stockQty: p.stock_qty === null || p.stock_qty === undefined ? '' : String(p.stock_qty),
      isAvailable: p.is_available !== false,
      description: p.description || '',
      imageUrl: p.image_url || '/images/menu-kopi-susu.jpg',
    });
    setProductModalOpen(true);
    setRecipeLoading(true);
    try {
      const res = await posApi.getProductRecipe(p.product_id);
      if (recipeReqIdRef.current !== reqId) return;
      const rows = (res.items || []).map((it) => ({
        ingredientId: Number(it.ingredientId),
        qty: String(it.qty),
      }));
      setProductForm((prev) =>
        prev.productId === p.product_id
          ? {
              ...prev,
              recipe: rows,
              hppMode: res.hppMode || prev.hppMode,
            }
          : prev
      );
    } catch {
      // Keep modal usable even if recipe fetch fails transiently
    } finally {
      if (recipeReqIdRef.current === reqId) setRecipeLoading(false);
    }
  };

  const handleAddRecipeRow = () => {
    if (ingredientsList.length === 0) return;
    const usedIds = new Set((productForm.recipe || []).map((r) => Number(r.ingredientId)));
    const nextIng = ingredientsList.find((i) => !usedIds.has(Number(i.id))) || ingredientsList[0];
    setProductForm((f) => {
      const nextRows = [
        ...(f.recipe || []),
        { ingredientId: Number(nextIng.id), qty: getDefaultRecipeQty(nextIng.unit) },
      ];
      return {
        ...f,
        recipe: nextRows,
        // Auto-activate recipe HPP on newly created menus when adding the first ingredient
        hppMode: !f.productId && (f.recipe || []).length === 0 ? 'recipe' : f.hppMode,
      };
    });
  };

  const handleUpdateRecipeRow = (idx, patch) => {
    setProductForm((f) => ({
      ...f,
      recipe: (f.recipe || []).map((r, i) => (i === idx ? { ...r, ...patch } : r)),
    }));
  };

  const handleRemoveRecipeRow = (idx) => {
    setProductForm((f) => {
      const nextRows = (f.recipe || []).filter((_, i) => i !== idx);
      return {
        ...f,
        recipe: nextRows,
        hppMode: nextRows.length === 0 ? 'manual' : f.hppMode,
      };
    });
  };

  const handleSaveProduct = async (e) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');
    try {
      const cleanRecipe = (productForm.recipe || [])
        .map((r) => ({ ingredientId: Number(r.ingredientId), qty: Number(r.qty) }))
        .filter((r) => Number.isInteger(r.ingredientId) && r.ingredientId > 0 && Number.isFinite(r.qty) && r.qty > 0);
      const effectiveMode =
        isOwner && productForm.hppMode === 'recipe' && cleanRecipe.length > 0 ? 'recipe' : 'manual';
      const payload = {
        name: productForm.name.trim(),
        categorySlug: productForm.categorySlug,
        price: Number(productForm.price),
        hpp: isOwner ? (effectiveMode === 'recipe' ? liveRecipeHpp : Number(productForm.hpp)) : undefined,
        hppMode: isOwner ? effectiveMode : undefined,
        recipe: cleanRecipe,
        stockQty: productForm.stockQty === '' ? null : Number(productForm.stockQty),
        isAvailable: productForm.isAvailable,
        description: productForm.description.trim(),
        imageUrl: productForm.imageUrl.trim() || '/images/menu-kopi-susu.jpg',
      };
      if (productForm.productId) {
        const res = await posApi.updateAdminProduct(productForm.productId, payload);
        if (res?.pendingApproval) {
          uiToast.info('Menunggu Persetujuan Owner', res.message || `Edit menu "${payload.name}" diajukan ke Owner.`);
        } else {
          showToast(`Menu "${payload.name}" & resep bahan baku diperbarui.`);
        }
      } else {
        await posApi.createAdminProduct(payload);
        showToast(`Menu baru "${payload.name}" ditambahkan.`);
      }
      setProductModalOpen(false);
      await Promise.all([loadAdminData(), refreshCms()]);
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menyimpan menu.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (p) => {
    const ok = await confirm({
      title: isOwner ? `Hapus "${p.name}"?` : `Ajukan Hapus "${p.name}" ke Owner?`,
      message: isOwner
        ? 'Menu ini akan dihapus permanen dari katalog website, QR Meja, dan mesin kasir.'
        : 'Penghapusan menu wajib disetujui Owner terlebih dahulu. Permintaan akan masuk ke antrean Persetujuan Owner.',
      detail: `${CATEGORY_LABELS[p.category_slug] || p.category_slug} · ${formatIDR(p.price)}`,
      confirmLabel: isOwner ? 'Hapus Menu' : 'Ajukan ke Owner',
      tone: 'danger',
    });
    if (!ok) return;
    setErrorMsg('');
    try {
      const res = await posApi.deleteAdminProduct(p.product_id);
      await Promise.all([loadAdminData(), refreshCms()]);
      if (res?.pendingApproval) {
        uiToast.info('Pengajuan Hapus Dikirim', res.message || `Menunggu persetujuan Owner untuk menghapus "${p.name}".`);
      } else {
        showToast(`Menu "${p.name}" dihapus.`, 'Katalog website & kasir telah diperbarui.');
      }
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menghapus menu.');
      uiToast.error('Gagal menghapus menu', err.message);
    }
  };

  const handleInquiryStatus = async (inq, nextStatus) => {
    try {
      const { inquiry } = await posApi.updateInquiry(inq.id, { status: nextStatus });
      setInquiries((prev) => prev.map((x) => (x.id === inq.id ? inquiry : x)));
      setStats((s) =>
        s
          ? {
              ...s,
              newInquiries: inquiries.reduce(
                (acc, x) => acc + ((x.id === inq.id ? nextStatus : x.status) === 'new' ? 1 : 0),
                0
              ),
            }
          : s
      );
      showToast(`Status pesan ${inq.name} diubah ke ${INQUIRY_STATUS_LABELS[nextStatus]}.`);
    } catch (err) {
      setErrorMsg(err.message || 'Gagal memperbarui status pesan.');
    }
  };

  const handleSaveInquiryNote = async (inq) => {
    const draft = (inqNoteDrafts[inq.id] ?? inq.admin_note ?? '').trim();
    setSavingNoteId(inq.id);
    try {
      const { inquiry } = await posApi.updateInquiry(inq.id, { adminNote: draft });
      setInquiries((prev) => prev.map((x) => (x.id === inq.id ? inquiry : x)));
      setInqNoteDrafts((prev) => ({ ...prev, [inq.id]: inquiry.admin_note || '' }));
      showToast(`Catatan tim untuk ${inq.name} tersimpan.`);
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menyimpan catatan tim.');
    } finally {
      setSavingNoteId(null);
    }
  };

  const handleCopyContact = async (contact) => {
    try {
      await navigator.clipboard.writeText(contact);
      showToast(`Kontak "${contact}" disalin.`);
    } catch {
      showToast(contact);
    }
  };

  const openReplyModal = (inq, reply) => {
    setReplyError('');
    setReplyModal({
      inquiry: inq,
      to: reply.to,
      subject: reply.subject,
      body: reply.body,
      templateId: 'confirm',
      autoMarkInProgress: inq.status === 'new',
    });
  };

  const handleSendDirectEmail = async (e) => {
    e.preventDefault();
    if (!replyModal || sendingEmail) return;
    setReplyError('');
    setSendingEmail(true);
    try {
      const res = await posApi.replyInquiryEmail(replyModal.inquiry.id, {
        to: replyModal.to,
        subject: replyModal.subject,
        body: replyModal.body,
        autoMarkInProgress: replyModal.autoMarkInProgress,
      });
      if (res.inquiry) {
        setInquiries((prev) => prev.map((x) => (x.id === res.inquiry.id ? res.inquiry : x)));
        setInqNoteDrafts((prev) => ({ ...prev, [res.inquiry.id]: res.inquiry.admin_note || '' }));
        setStats((s) =>
          s
            ? {
                ...s,
                newInquiries: inquiries.reduce(
                  (acc, x) =>
                    acc + ((x.id === res.inquiry.id ? res.inquiry.status : x.status) === 'new' ? 1 : 0),
                  0
                ),
              }
            : s
        );
      }
      showToast(`Email balasan terkirim langsung ke ${replyModal.to}`);
      setReplyModal(null);
    } catch (err) {
      setReplyError(err.message || 'Gagal mengirim email balasan.');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleLaunchEmailReply = (channelLabel) => {
    if (!replyModal) return;
    const { inquiry, to, autoMarkInProgress } = replyModal;
    if (autoMarkInProgress && inquiry.status === 'new') {
      handleInquiryStatus(inquiry, 'in_progress');
    }
    showToast(`Membuka ${channelLabel} untuk ${to}`);
    setTimeout(() => setReplyModal(null), 150);
  };

  const handleCopyEmailReply = async () => {
    if (!replyModal) return;
    const fullText = `Kepada: ${replyModal.to}\nSubjek: ${replyModal.subject}\n\n${replyModal.body}`;
    try {
      await navigator.clipboard.writeText(fullText);
      showToast('Template balasan email disalin ke clipboard.');
    } catch {
      showToast('Gagal menyalin otomatis. Silakan salin manual dari kotak teks.');
    }
  };

  const handleDeleteInquiry = async (inq) => {
    const ok = await confirm({
      title: `Hapus pesan dari ${inq.name}?`,
      message: 'Pesan dan catatan follow-up akan dihapus permanen dari Inbox CRM.',
      detail: `${inq.topic_label || 'Pertanyaan'} · ${inq.contact}`,
      confirmLabel: 'Hapus Pesan',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await posApi.deleteInquiry(inq.id);
      setInquiries((prev) => prev.filter((x) => x.id !== inq.id));
      showToast('Pesan dihapus.', `Dari ${inq.name}`);
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menghapus pesan.');
      uiToast.error('Gagal menghapus pesan', err.message);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = menuQuery.trim().toLowerCase();
    return productsList.filter((p) => {
      if (menuCat !== 'all' && p.category_slug !== menuCat) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [productsList, menuCat, menuQuery]);

  const filteredInquiries = useMemo(() => {
    const q = inqQuery.trim().toLowerCase();
    return inquiries.filter((i) => {
      if (inqFilter !== 'all' && i.status !== inqFilter) return false;
      if (q) {
        const hay = `${i.name || ''} ${i.contact || ''} ${i.topic_label || ''} ${i.message || ''} ${i.admin_note || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [inquiries, inqFilter, inqQuery]);

  // POS & Cashier stats + filters for unified Admin monitoring
  const outletScopedOrders = useMemo(
    () =>
      orderOutletFilter === 'all'
        ? orders
        : orders.filter((o) => (o.outletSlug || 'blok-m') === orderOutletFilter),
    [orders, orderOutletFilter]
  );

  const activeOrdersCount = useMemo(
    () =>
      outletScopedOrders.filter(
        (o) => !['completed', 'voided', 'refunded'].includes(o.status)
      ).length,
    [outletScopedOrders]
  );

  const orderStats = useMemo(() => {
    const paid = outletScopedOrders.filter(
      (o) => o.payment?.paid !== false && !['voided', 'refunded', 'open_bill'].includes(o.status)
    );
    let qrisTotal = 0;
    let edcTotal = 0;
    let cashTotal = 0;
    for (const o of paid) {
      if (o.payment?.method === 'split' && Array.isArray(o.payment?.splits)) {
        let rem = Number(o.total) || 0;
        for (const s of o.payment.splits) {
          const slice = Math.min(rem, Number(s.amount) || 0);
          if (s.method === 'qris') qrisTotal += slice;
          else if (s.method === 'edc_bca') edcTotal += slice;
          else if (s.method === 'cash') cashTotal += slice;
          rem = Math.max(0, rem - slice);
        }
      } else if (o.payment?.method === 'qris') qrisTotal += Number(o.total) || 0;
      else if (o.payment?.method === 'edc_bca') edcTotal += Number(o.total) || 0;
      else if (o.payment?.method === 'cash') cashTotal += Number(o.total) || 0;
    }
    return {
      count: paid.length,
      revenue: paid.reduce((sum, o) => sum + Number(o.total || 0), 0),
      qrisTotal,
      edcTotal,
      cashTotal,
    };
  }, [outletScopedOrders]);

  const filteredOrders = useMemo(() => {
    const q = orderQuery.trim().toLowerCase();
    return outletScopedOrders.filter((o) => {
      if (orderFilter === 'active' && ['completed', 'voided', 'refunded'].includes(o.status)) {
        return false;
      } else if (orderFilter === 'voided' && o.status !== 'voided' && o.status !== 'refunded') {
        return false;
      } else if (
        !['all', 'active', 'voided'].includes(orderFilter) &&
        o.payment?.method !== orderFilter
      ) {
        return false;
      }
      if (!q) return true;
      const itemsText = (o.items || []).map((it) => it.name).join(' ');
      const hay = `${o.orderNumber || ''} ${o.customerName || ''} ${o.tableNumber || ''} ${itemsText} ${o.payment?.label || ''} ${o.payment?.refId || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [outletScopedOrders, orderFilter, orderQuery]);

  const handleExportOrdersCsv = () => {
    downloadCsv(
      `semampire-transaksi-${orderOutletFilter}.csv`,
      ['No Order', 'Cabang', 'Waktu', 'Pelanggan', 'Meja/Tipe', 'Status', 'Pembayaran', 'Subtotal', 'Diskon', 'PB1', 'Total', 'Catatan Void'],
      filteredOrders.map((o) => [
        o.orderNumber,
        OUTLET_LABELS[o.outletSlug] || o.outletSlug || 'Blok M',
        o.createdAt,
        o.customerName || 'Pelanggan',
        o.tableNumber ? `Meja ${o.tableNumber}` : o.orderType,
        o.status,
        o.payment?.label || o.payment?.method,
        o.subtotal,
        o.discount,
        o.tax,
        o.total,
        o.voidReason || '',
      ])
    );
  };

  const inventoryProducts = useMemo(
    () =>
      productsList.map((p) => ({
        id: p.product_id,
        name: p.name,
        price: Number(p.price) || 0,
        hpp: Number(p.hpp) || 0,
        catLabel: CATEGORY_LABELS[p.category_slug] || p.category_slug,
        thumbnail: p.image_url || '/images/menu-kopi-susu.jpg',
        stockQty: p.stock_qty ?? null,
        isAvailable: p.is_available !== false,
      })),
    [productsList]
  );

  const handleOrderStatus = async (order, nextStatus) => {
    try {
      await posApi.updateOrderStatus(order.id, nextStatus);
      showToast(`Order ${order.orderNumber} → ${ORDER_STATUS_META[nextStatus]?.label || nextStatus}`);
      loadAdminData();
    } catch (err) {
      setErrorMsg(err.message || 'Gagal memperbarui status order.');
    }
  };

  const handleMarkPaid = async (order) => {
    try {
      await posApi.markOrderPaid(order.id);
      showToast(`Order ${order.orderNumber} ditandai LUNAS.`);
      loadAdminData();
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menandai lunas.');
    }
  };

  const handleAddTable = async (e) => {
    e.preventDefault();
    const num = (newTableNo.trim() || String(tables.length + 1).padStart(2, '0')).toUpperCase();
    try {
      await posApi.addTable({ number: num, area: newTableArea });
      setNewTableNo('');
      showToast(`Meja ${num} ditambahkan.`);
      loadAdminData();
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menambahkan meja.');
    }
  };

  const handleRemoveTable = async (num) => {
    const ok = await confirm({
      title: `Hapus Meja ${num}?`,
      message: 'QR pemesanan untuk meja ini akan dinonaktifkan dari daftar kasir & QR Meja.',
      detail: `Meja ${num}`,
      confirmLabel: 'Hapus Meja',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await posApi.deleteTable(num);
      showToast(`Meja ${num} dihapus.`, 'Stok QR meja diperbarui.');
      loadAdminData();
    } catch (err) {
      setErrorMsg(err.message || 'Gagal menghapus meja.');
      uiToast.error('Gagal menghapus meja', err.message);
    }
  };

  const handleDownloadTableQr = (tableNumber) => {
    const url = buildTableOrderUrl(tableNumber, qrBaseOrigin);
    const svgStr = buildQrSvgString(url, { darkColor: '#09090b' });
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = `semampire-meja-${tableNumber}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
  };

  // --- Auth screens ---
  if (!authChecked) {
    return (
      <div className="sm-adm-loading">
        <p>Menghubungkan ke Semampire Admin...</p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <PosLoginGate
        mode="admin"
        dbError={dbError}
        onRetryHealth={checkHealthAndSession}
        onLoginSuccess={(u) => {
          if (u?.role === 'kasir') {
            navigate('/kasir', { replace: true });
            return;
          }
          setCurrentUser(u);
        }}
      />
    );
  }

  if (!canAccessAdmin) {
    return (
      <div className="cw-pos-login">
        <div className="cw-pos-login__card" style={{ textAlign: 'center' }}>
          <img
            src={siteConfig.logoWide}
            alt="Semampire"
            width="160"
            height="41"
            className="cw-pos-login__logo"
            style={{ margin: '0 auto 14px' }}
          />
          <h1 style={{ margin: '0 0 8px' }}>Akses Khusus Admin</h1>
          <p style={{ color: 'var(--cw-text-muted)', marginBottom: 20 }}>
            Akun <strong>{currentUser.displayName}</strong> ({ROLE_LABELS[currentUser.role]}) hanya
            memiliki akses operasional Kasir. Masuk sebagai <strong>Owner</strong> atau{' '}
            <strong>Kepala Cafe</strong> untuk mengelola konten website.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <Link to="/kasir" className="cw-btn">
              Buka Mesin Kasir
            </Link>
            <button type="button" className="cw-btn cw-btn--outline" onClick={handleLogout}>
              Ganti Akun
            </button>
          </div>
        </div>
      </div>
    );
  }

  const newInqCount = inquiries.filter((i) => i.status === 'new').length;
  const userInitial = (currentUser.displayName || currentUser.username || 'A').slice(0, 1).toUpperCase();
  const activeTabInfo = TAB_META[activeTab] || TAB_META.inbox;

  const selectTab = (tab) => {
    setActiveTab(tab);
    setMobileNavOpen(false);
    if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="sm-adm">
      {mobileNavOpen && (
        <div
          className="sm-adm-backdrop"
          aria-hidden="true"
          onClick={() => setMobileNavOpen(false)}
        />
      )}

      {/* Executive Obsidian Sidebar (Desktop fixed rail · Mobile iOS slide-over drawer) */}
      <aside
        className={`sm-adm-sidebar${mobileNavOpen ? ' is-open' : ''}`}
        aria-label="Sidebar Admin CMS"
      >
        <div className="sm-adm-sidebar__brand">
          <div className="sm-adm-brand-row">
            <img src={siteConfig.logoWide} alt="Semampire" width="132" height="34" />
            <div className="sm-adm-brand-row__right">
              <span className="sm-adm-studio-tag">CMS</span>
              <button
                type="button"
                className="sm-adm-sidebar-close"
                aria-label="Tutup menu"
                onClick={() => setMobileNavOpen(false)}
              >
                <IconClose size={16} />
              </button>
            </div>
          </div>
          <div className="sm-adm-brand-meta">
            <span className="sm-adm-live-dot">PostgreSQL Live</span>
            <span className="sm-adm-role-pill">{ROLE_LABELS[currentUser.role]}</span>
          </div>
        </div>

        <nav className="sm-adm-nav" aria-label="Menu utama admin">
          <div className="sm-adm-nav-group">
            <p className="sm-adm-nav-group__label">Operasional</p>
            <button
              type="button"
              aria-current={activeTab === 'inbox' ? 'page' : undefined}
              className={`sm-adm-nav__btn${activeTab === 'inbox' ? ' sm-adm-nav__btn--active' : ''}`}
              onClick={() => selectTab('inbox')}
            >
              <span className="sm-adm-nav__left">
                <span className="sm-adm-nav__icon">
                  <IconInbox size={17} />
                </span>
                <span className="sm-adm-nav__label">Inbox &amp; Ringkasan</span>
              </span>
              {newInqCount > 0 ? (
                <span className="sm-adm-badge">{newInqCount}</span>
              ) : (
                <span className="sm-adm-count">{inquiries.length}</span>
              )}
            </button>
          </div>

          <div className="sm-adm-nav-group">
            <p className="sm-adm-nav-group__label">Manajemen Kasir &amp; POS</p>
            <button
              type="button"
              aria-current={activeTab === 'approvals' ? 'page' : undefined}
              className={`sm-adm-nav__btn${activeTab === 'approvals' ? ' sm-adm-nav__btn--active' : ''}`}
              onClick={() => selectTab('approvals')}
            >
              <span className="sm-adm-nav__left">
                <span className="sm-adm-nav__icon">
                  <IconClock size={17} />
                </span>
                <span className="sm-adm-nav__label">
                  {isOwner ? 'Persetujuan Owner' : 'Status Pengajuan'}
                </span>
              </span>
              {pendingApprovalsCount > 0 && (
                <span className="sm-adm-badge">{pendingApprovalsCount}</span>
              )}
            </button>

            <button
              type="button"
              aria-current={activeTab === 'orders' ? 'page' : undefined}
              className={`sm-adm-nav__btn${activeTab === 'orders' ? ' sm-adm-nav__btn--active' : ''}`}
              onClick={() => selectTab('orders')}
            >
              <span className="sm-adm-nav__left">
                <span className="sm-adm-nav__icon">
                  <IconReceipt size={17} />
                </span>
                <span className="sm-adm-nav__label">Transaksi &amp; Antrean</span>
              </span>
              {activeOrdersCount > 0 ? (
                <span className="sm-adm-badge">{activeOrdersCount}</span>
              ) : (
                <span className="sm-adm-count">{orders.length}</span>
              )}
            </button>

            <button
              type="button"
              aria-current={activeTab === 'shifts' ? 'page' : undefined}
              className={`sm-adm-nav__btn${activeTab === 'shifts' ? ' sm-adm-nav__btn--active' : ''}`}
              onClick={() => selectTab('shifts')}
            >
              <span className="sm-adm-nav__left">
                <span className="sm-adm-nav__icon">
                  <IconCheck size={17} />
                </span>
                <span className="sm-adm-nav__label">Shift &amp; Kas Laci</span>
              </span>
              {openShiftsCount > 0 && <span className="sm-adm-badge">{openShiftsCount}</span>}
            </button>

            <button
              type="button"
              aria-current={activeTab === 'staffTabs' ? 'page' : undefined}
              className={`sm-adm-nav__btn${activeTab === 'staffTabs' ? ' sm-adm-nav__btn--active' : ''}`}
              onClick={() => selectTab('staffTabs')}
            >
              <span className="sm-adm-nav__left">
                <span className="sm-adm-nav__icon">
                  <IconUsersOutline size={17} />
                </span>
                <span className="sm-adm-nav__label">Kasbon Karyawan</span>
              </span>
              {unpaidStaffTabCount > 0 && <span className="sm-adm-badge">{unpaidStaffTabCount}</span>}
            </button>

            {isOwner && (
              <button
                type="button"
                aria-current={activeTab === 'profit' ? 'page' : undefined}
                className={`sm-adm-nav__btn${activeTab === 'profit' ? ' sm-adm-nav__btn--active' : ''}`}
                onClick={() => selectTab('profit')}
              >
                <span className="sm-adm-nav__left">
                  <span className="sm-adm-nav__icon">
                    <IconTrendingUp size={17} />
                  </span>
                  <span className="sm-adm-nav__label">Grafik BI &amp; Laba Rugi</span>
                </span>
              </button>
            )}

            <button
              type="button"
              aria-current={activeTab === 'menu' ? 'page' : undefined}
              className={`sm-adm-nav__btn${activeTab === 'menu' ? ' sm-adm-nav__btn--active' : ''}`}
              onClick={() => selectTab('menu')}
            >
              <span className="sm-adm-nav__left">
                <span className="sm-adm-nav__icon">
                  <IconCoffee size={17} />
                </span>
                <span className="sm-adm-nav__label">Menu, Resep &amp; Foto</span>
              </span>
              <span className="sm-adm-count">{productsList.length}</span>
            </button>

            <button
              type="button"
              aria-current={activeTab === 'inventory' ? 'page' : undefined}
              className={`sm-adm-nav__btn${activeTab === 'inventory' ? ' sm-adm-nav__btn--active' : ''}`}
              onClick={() => selectTab('inventory')}
            >
              <span className="sm-adm-nav__left">
                <span className="sm-adm-nav__icon">
                  <IconPackage size={17} />
                </span>
                <span className="sm-adm-nav__label">Stok Bahan &amp; Porsi</span>
              </span>
            </button>

            <button
              type="button"
              aria-current={activeTab === 'tables' ? 'page' : undefined}
              className={`sm-adm-nav__btn${activeTab === 'tables' ? ' sm-adm-nav__btn--active' : ''}`}
              onClick={() => selectTab('tables')}
            >
              <span className="sm-adm-nav__left">
                <span className="sm-adm-nav__icon">
                  <IconQrCode size={17} />
                </span>
                <span className="sm-adm-nav__label">QR Meja</span>
              </span>
              <span className="sm-adm-count">{tables.length}</span>
            </button>

            {isOwner && (
              <button
                type="button"
                aria-current={activeTab === 'payments' ? 'page' : undefined}
                className={`sm-adm-nav__btn${activeTab === 'payments' ? ' sm-adm-nav__btn--active' : ''}`}
                onClick={() => selectTab('payments')}
              >
                <span className="sm-adm-nav__left">
                  <span className="sm-adm-nav__icon">
                    <IconQrCode size={17} />
                  </span>
                  <span className="sm-adm-nav__label">Pembayaran &amp; QRIS</span>
                </span>
                <span className="sm-adm-count">
                  {midtransStatus.enabled ? 'Midtrans' : bcaSnapStatus.enabled ? 'BCA' : 'QRIS'}
                </span>
              </button>
            )}

            {isOwner && (
              <button
                type="button"
                aria-current={activeTab === 'staff' ? 'page' : undefined}
                className={`sm-adm-nav__btn${activeTab === 'staff' ? ' sm-adm-nav__btn--active' : ''}`}
                onClick={() => selectTab('staff')}
              >
                <span className="sm-adm-nav__left">
                  <span className="sm-adm-nav__icon">
                    <IconUsersOutline size={17} />
                  </span>
                  <span className="sm-adm-nav__label">Akun Staf &amp; Kasir</span>
                </span>
              </button>
            )}
          </div>

          <div className="sm-adm-nav-group">
            <p className="sm-adm-nav-group__label">Manajemen Konten</p>
            <button
              type="button"
              aria-current={activeTab === 'landing' ? 'page' : undefined}
              className={`sm-adm-nav__btn${activeTab === 'landing' ? ' sm-adm-nav__btn--active' : ''}`}
              onClick={() => selectTab('landing')}
            >
              <span className="sm-adm-nav__left">
                <span className="sm-adm-nav__icon">
                  <IconLayout size={17} />
                </span>
                <span className="sm-adm-nav__label">Konten Landing Page</span>
              </span>
            </button>

            <button
              type="button"
              aria-current={activeTab === 'outlets' ? 'page' : undefined}
              className={`sm-adm-nav__btn${activeTab === 'outlets' ? ' sm-adm-nav__btn--active' : ''}`}
              onClick={() => selectTab('outlets')}
            >
              <span className="sm-adm-nav__left">
                <span className="sm-adm-nav__icon">
                  <IconMapPin size={17} />
                </span>
                <span className="sm-adm-nav__label">Lokasi &amp; Jam Buka</span>
              </span>
              <span className="sm-adm-count">{outletsDraft.length}</span>
            </button>

            <button
              type="button"
              aria-current={activeTab === 'journal' ? 'page' : undefined}
              className={`sm-adm-nav__btn${activeTab === 'journal' ? ' sm-adm-nav__btn--active' : ''}`}
              onClick={() => selectTab('journal')}
            >
              <span className="sm-adm-nav__left">
                <span className="sm-adm-nav__icon">
                  <IconBookOpen size={17} />
                </span>
                <span className="sm-adm-nav__label">Journal &amp; Cerita</span>
              </span>
              <span className="sm-adm-count">{journalDraft.length}</span>
            </button>
          </div>
        </nav>

        <div className="sm-adm-sidebar__foot">
          <div className="sm-adm-shortcuts">
            <a href="/" target="_blank" rel="noopener noreferrer" className="sm-adm-shortcut">
              <IconExternalLink size={14} />
              <span>Website</span>
            </a>
            <Link to="/kasir" className="sm-adm-shortcut">
              <IconReceipt size={14} />
              <span>Kasir POS</span>
            </Link>
          </div>

          <div className="sm-adm-user-card">
            <div className="sm-adm-avatar" aria-hidden="true">
              {userInitial}
            </div>
            <div className="sm-adm-user-meta">
              <strong>{currentUser.displayName}</strong>
              <span>@{currentUser.username}</span>
            </div>
            <button
              type="button"
              className="sm-adm-logout-btn"
              aria-label="Keluar dari Admin CMS"
              onClick={handleLogout}
            >
              <IconLogOut size={16} />
            </button>
          </div>
        </div>
      </aside>

      {/* Right Workspace Column */}
      <div className="sm-adm-shell">
        <header className="sm-adm-topbar">
          <div className="sm-adm-topbar__left">
            <button
              type="button"
              className="sm-adm-mobile-menu-btn"
              aria-label="Buka menu navigasi"
              aria-expanded={mobileNavOpen}
              onClick={() => setMobileNavOpen(true)}
            >
              <IconMenu size={19} />
            </button>
            <strong className="sm-adm-mobile-title">{activeTabInfo.label}</strong>
            <div className="sm-adm-crumb">
              <span>Semampire Studio</span>
              <span aria-hidden="true">/</span>
              <span>{activeTabInfo.group}</span>
              <span aria-hidden="true">/</span>
              <strong>{activeTabInfo.label}</strong>
            </div>
          </div>
          <div className="sm-adm-topbar__actions">
            <span className="sm-adm-sync-pill">Sinkron ke Web &amp; POS</span>
            <button
              type="button"
              className="sm-adm-icon-btn"
              onClick={loadAdminData}
              aria-label="Muat ulang data admin"
            >
              <IconRefresh size={14} />
              <span>Refresh</span>
            </button>
            <a
              href="/"
              target="_blank"
              rel="noopener noreferrer"
              className="sm-adm-icon-btn sm-adm-icon-btn--web"
            >
              <span>Lihat Web</span>
              <IconExternalLink size={13} />
            </a>
          </div>
        </header>

        <main className="sm-adm-main">
          {toast && (
            <div className="sm-adm-toast" role="status" aria-live="polite">
              <IconCheck size={16} />
              <span>{toast}</span>
            </div>
          )}
          {errorMsg && (
            <div className="sm-adm-error" role="alert">
              <span>{errorMsg}</span>
              <button type="button" onClick={() => setErrorMsg('')} aria-label="Tutup error">
                <IconClose size={15} />
              </button>
            </div>
          )}

          {loading && !landingDraft ? (
            <p className="sm-adm-muted">Memuat data Semampire CMS...</p>
          ) : null}

          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={prefersReduced ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={prefersReduced ? undefined : { opacity: 0, y: -4 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
              {/* TAB 1: OVERVIEW & INBOX PESAN / BOOKING */}
              {activeTab === 'inbox' && (
                <section className="sm-adm-section">
                  <header className="sm-adm-head">
                    <div>
                      <p className="sm-adm-eyebrow">Operasional &amp; Pesan Masuk</p>
                      <h1>Inbox Pesan &amp; Booking Event</h1>
                      <p className="sm-adm-head__desc">
                        Pantau permintaan booking trailer, reservasi Wisma Subud, dan ringkasan performa outlet.
                      </p>
                    </div>
                  </header>

                  {stats && (
                    <div className="sm-ord-kpis">
                      <div className="sm-ord-kpi sm-ord-kpi--hero">
                        <div className="sm-ord-kpi__top">
                          <span>Pesan Baru</span>
                          <span className="sm-ord-kpi__icon">
                            <IconInbox size={15} />
                          </span>
                        </div>
                        <strong className="cw-pos-tabular">{newInqCount}</strong>
                        <small>{newInqCount > 0 ? 'Menunggu tindak lanjut' : 'Semua pesan tertangani'}</small>
                      </div>
                      <div className="sm-ord-kpi">
                        <div className="sm-ord-kpi__top">
                          <span>Katalog Menu</span>
                          <span className="sm-ord-kpi__icon">
                            <IconCoffee size={15} />
                          </span>
                        </div>
                        <strong className="cw-pos-tabular">
                          {stats.activeProducts} / {stats.totalProducts}
                        </strong>
                        <small>Aktif di web, QR meja &amp; kasir</small>
                      </div>
                      <div className="sm-ord-kpi">
                        <div className="sm-ord-kpi__top">
                          <span>Outlet &amp; Cerita</span>
                          <span className="sm-ord-kpi__icon">
                            <IconMapPin size={15} />
                          </span>
                        </div>
                        <strong className="cw-pos-tabular">
                          {stats.totalOutlets} Spot · {stats.totalJournal} Cerita
                        </strong>
                        <small>Profil publik &amp; journal</small>
                      </div>
                      {isOwner && stats.revenueToday !== null && (
                        <div className="sm-ord-kpi">
                          <div className="sm-ord-kpi__top">
                            <span>Omzet Hari Ini</span>
                            <span className="sm-ord-kpi__icon">
                              <IconReceipt size={15} />
                            </span>
                          </div>
                          <strong className="cw-pos-tabular">{formatIDR(stats.revenueToday)}</strong>
                          <small>{stats.ordersToday} transaksi lunas</small>
                        </div>
                      )}
                    </div>
                  )}

                  {isOwner && (
                    <div className="sm-inb-bento">
                      {/* Card 1: Program Poin Member + Expandable Point Management */}
                      <div className={`sm-inb-ctrl-card${loyaltyPanelOpen ? ' is-expanded' : ''}`}>
                        <div className="sm-inb-ctrl-card__top">
                          <div className="sm-inb-ctrl-card__meta">
                            <span className="sm-inb-ctrl-eyebrow">Semampire Club</span>
                            <span className={`sm-inb-dot-pill${featuresDraft.loyaltyPointsEnabled ? ' is-on' : ''}`}>
                              <i aria-hidden="true" />
                              {featuresDraft.loyaltyPointsEnabled ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={featuresDraft.loyaltyPointsEnabled}
                            aria-label="Aktifkan atau nonaktifkan Program Poin Member"
                            className={`sm-adm-switch${
                              featuresDraft.loyaltyPointsEnabled ? ' sm-adm-switch--on' : ''
                            }`}
                            disabled={togglingLoyalty}
                            onClick={handleToggleLoyaltyPoints}
                          >
                            <span className="sm-adm-switch__thumb" />
                          </button>
                        </div>

                        <div className="sm-inb-ctrl-card__body">
                          <h2>Program Poin Member</h2>
                          <p>
                            1 poin tiap <strong>{formatIDR(featuresDraft.pointsPerAmount)}</strong> · Tukar{' '}
                            <strong>{featuresDraft.pointsRewardTarget} poin</strong> → {featuresDraft.pointsRewardLabel}
                          </p>
                        </div>

                        <div className="sm-inb-ctrl-card__foot">
                          <span className="sm-inb-ctrl-stat cw-pos-tabular">
                            {loyaltySummary.totalMembers} member · {loyaltySummary.totalPoints} poin beredar
                          </span>
                          <button
                            type="button"
                            className="sm-ord-btn"
                            onClick={() => setLoyaltyPanelOpen((v) => !v)}
                          >
                            {loyaltyPanelOpen ? 'Tutup' : 'Kelola Poin'}
                          </button>
                        </div>

                        {loyaltyPanelOpen && (
                          <div className="sm-inb-loyalty-drawer">
                            <form className="sm-inb-loyalty-rules" onSubmit={handleSaveLoyaltyRules}>
                              <label className="sm-inv-field">
                                <span>Belanja per 1 Poin (Rp)</span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={loyaltyRuleDraft.pointsPerAmount}
                                  onChange={(e) =>
                                    setLoyaltyRuleDraft((p) => ({
                                      ...p,
                                      pointsPerAmount: e.target.value.replace(/\D/g, ''),
                                    }))
                                  }
                                />
                              </label>
                              <label className="sm-inv-field">
                                <span>Target Tukar (Poin)</span>
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  value={loyaltyRuleDraft.pointsRewardTarget}
                                  onChange={(e) =>
                                    setLoyaltyRuleDraft((p) => ({
                                      ...p,
                                      pointsRewardTarget: e.target.value.replace(/\D/g, ''),
                                    }))
                                  }
                                />
                              </label>
                              <label className="sm-inv-field">
                                <span>Hadiah Penukaran</span>
                                <input
                                  type="text"
                                  value={loyaltyRuleDraft.pointsRewardLabel}
                                  maxLength={60}
                                  placeholder="1 Minuman Gratis"
                                  onChange={(e) =>
                                    setLoyaltyRuleDraft((p) => ({
                                      ...p,
                                      pointsRewardLabel: e.target.value,
                                    }))
                                  }
                                />
                              </label>
                              <button
                                type="submit"
                                className="sm-ord-btn sm-ord-btn--primary"
                                style={{ height: 38 }}
                                disabled={savingLoyaltyRules}
                              >
                                <IconCheck size={14} /> {savingLoyaltyRules ? 'Menyimpan...' : 'Simpan Aturan'}
                              </button>
                            </form>

                            <div className="sm-inb-loyalty-members">
                              <div className="sm-inb-loyalty-members__head">
                                <div>
                                  <strong>Daftar Member &amp; Penukaran Poin</strong>
                                  <small>
                                    Poin masuk otomatis saat member login di /order &amp; transaksi lunas. Tukar atau sesuaikan poin langsung di sini.
                                  </small>
                                </div>
                                {loyaltyCustomers.length > 0 && (
                                  <label className="sm-appr-search" style={{ minWidth: 200 }}>
                                    <IconSearch size={13} />
                                    <input
                                      type="search"
                                      placeholder="Cari nama / HP..."
                                      value={loyaltyQuery}
                                      onChange={(e) => setLoyaltyQuery(e.target.value)}
                                    />
                                  </label>
                                )}
                              </div>

                              {filteredLoyaltyCustomers.length === 0 ? (
                                <p className="sm-inb-loyalty-empty">
                                  {loyaltyCustomers.length === 0
                                    ? 'Belum ada pelanggan yang mendaftar member Semampire Club di /order.'
                                    : 'Member tidak ditemukan.'}
                                </p>
                              ) : (
                                <div className="sm-inb-member-list">
                                  {filteredLoyaltyCustomers.map((c) => {
                                    const target = featuresDraft.pointsRewardTarget || 10;
                                    const canRedeem = c.points >= target;
                                    const busy = adjustingCustId === c.id;
                                    return (
                                      <div key={c.id} className="sm-inb-member-row">
                                        <div className="sm-inb-member-info">
                                          <strong>{c.name}</strong>
                                          <small className="cw-pos-tabular">
                                            {c.phone} · {c.orderCount}× order ({formatIDR(c.totalSpent)})
                                          </small>
                                        </div>
                                        <div className="sm-inb-member-right">
                                          <span className="sm-inb-pts-badge cw-pos-tabular">
                                            {c.points} poin
                                          </span>
                                          <div className="sm-inb-member-actions">
                                            <button
                                              type="button"
                                              className="sm-ord-btn"
                                              disabled={busy}
                                              title="Tambah 1 poin bonus"
                                              onClick={() => handleAdjustCustomerPoints(c, 1, 'Bonus Owner')}
                                            >
                                              +1
                                            </button>
                                            <button
                                              type="button"
                                              className="sm-ord-btn"
                                              disabled={busy || c.points < 1}
                                              title="Kurangi 1 poin"
                                              onClick={() => handleAdjustCustomerPoints(c, -1, 'Koreksi Owner')}
                                            >
                                              -1
                                            </button>
                                            <button
                                              type="button"
                                              className="sm-ord-btn sm-ord-btn--primary"
                                              disabled={busy || !canRedeem}
                                              onClick={() =>
                                                handleAdjustCustomerPoints(
                                                  c,
                                                  -target,
                                                  featuresDraft.pointsRewardLabel
                                                )
                                              }
                                            >
                                              Tukar {target} Poin
                                            </button>
                                          </div>
                                        </div>
                                      </div>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Card 2: Ringkasan Payment Gateway & QRIS (buka menu khusus Pembayaran & QRIS) */}
                      <div className="sm-inb-ctrl-card">
                        <div className="sm-inb-ctrl-card__top">
                          <div className="sm-inb-ctrl-card__meta">
                            <span className="sm-inb-ctrl-eyebrow">Pembayaran &amp; QRIS</span>
                            <span
                              className={`sm-inb-dot-pill${midtransStatus.enabled || bcaSnapStatus.enabled || savedQrisInfo?.valid ? ' is-on' : ''}`}
                            >
                              <i aria-hidden="true" />
                              {midtransStatus.enabled
                                ? `Midtrans ${midtransStatus.mode === 'production' ? 'Live' : 'Sandbox'}`
                                : bcaSnapStatus.enabled
                                  ? `BCA SNAP ${bcaSnapStatus.mode === 'production' ? 'Live' : 'Sandbox'}`
                                  : savedQrisInfo?.valid
                                    ? `Stiker · ${savedQrisInfo.acquirer}`
                                    : 'Belum Diatur'}
                            </span>
                          </div>
                          <button
                            type="button"
                            className="sm-ord-btn"
                            onClick={() => selectTab('payments')}
                          >
                            <IconQrCode size={14} />
                            <span>Atur Gateway</span>
                          </button>
                        </div>

                        <div className="sm-inb-ctrl-card__body">
                          <h2>
                            {midtransStatus.enabled
                              ? `Midtrans QRIS (${midtransStatus.mode === 'production' ? 'Live' : 'Sandbox'})`
                              : bcaSnapStatus.enabled
                                ? `BCA SNAP BI (${bcaSnapStatus.mode === 'production' ? 'Live' : 'Sandbox'})`
                                : savedQrisInfo?.valid
                                  ? savedQrisInfo.merchantName
                                  : 'Hubungkan Midtrans / BCA'}
                          </h2>
                          <p>
                            {midtransStatus.enabled
                              ? 'Scan QR otomatis lunas & langsung masuk proses racik dalam 1–2 detik.'
                              : bcaSnapStatus.enabled
                                ? 'Terhubung langsung ke Open API SNAP BI BCA untuk verifikasi otomatis.'
                                : savedQrisInfo?.valid
                                  ? 'Nominal terkunci otomatis via stiker QRIS BCA. Anda bisa pasang key Midtrans/BCA sendiri kapan saja.'
                                  : 'Masukkan sendiri key Midtrans atau BCA SNAP Anda (terenkripsi AES-256).'}
                          </p>
                        </div>

                        <div className="sm-inb-ctrl-card__foot">
                          <span className="sm-inb-ctrl-stat">
                            Mode aktif:{' '}
                            {paymentGateways?.activeProvider === 'midtrans'
                              ? 'Midtrans QRIS'
                              : paymentGateways?.activeProvider === 'bca_snap'
                                ? 'BCA SNAP BI'
                                : paymentGateways?.activeProvider === 'static_qris'
                                  ? 'Stiker QRIS BCA'
                                  : 'Otomatis (Midtrans → BCA → Stiker)'}
                          </span>
                        </div>
                      </div>

                      {/* Card 3: Mode Layanan Aplikasi per Cabang (Owner Custom) */}
                      <div className="sm-inb-ctrl-card is-expanded">
                        <div className="sm-inb-ctrl-card__top">
                          <div className="sm-inb-ctrl-card__meta">
                            <span className="sm-inb-ctrl-eyebrow">Konsep Layanan Aplikasi (/order)</span>
                            <span className="sm-inb-dot-pill is-on">
                              <i aria-hidden="true" />
                              Custom per Cabang
                            </span>
                          </div>
                        </div>

                        <div className="sm-inb-ctrl-card__body">
                          <h2>Mode Layanan per Cabang</h2>
                          <p>
                            Sesuaikan konsep tiap cabang: khusus ambil sendiri di bar (tidak diantar), khusus
                            diantar ke meja via QR, atau fleksibel keduanya.
                          </p>
                        </div>

                        <div className="sm-inb-svc-grid">
                          {[
                            { slug: 'blok-m', name: 'Semampire Blok M', hint: 'Street Slow Bar · Coffee Trailer' },
                            { slug: 'subud', name: 'Semampire Wisma Subud', hint: 'Indoor Lounge · Cilandak' },
                          ].map((branch) => {
                            const curMode = featuresDraft.branchServiceModes?.[branch.slug] || 'both';
                            const busy = savingServiceMode === branch.slug;
                            return (
                              <div key={branch.slug} className="sm-inb-svc-row">
                                <div className="sm-inb-svc-row__info">
                                  <strong>{branch.name}</strong>
                                  <small>{branch.hint}</small>
                                </div>
                                <div
                                  className="sm-inb-svc-seg"
                                  role="group"
                                  aria-label={`Mode layanan ${branch.name}`}
                                >
                                  {[
                                    { id: 'pickup_only', label: 'Ambil di Bar' },
                                    { id: 'table_only', label: 'Antar Meja' },
                                    { id: 'both', label: 'Keduanya' },
                                  ].map((opt) => (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      disabled={busy}
                                      className={`sm-inb-svc-seg__btn${curMode === opt.id ? ' is-active' : ''}`}
                                      aria-pressed={curMode === opt.id}
                                      onClick={() => handleChangeBranchServiceMode(branch.slug, opt.id)}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  <div className="sm-appr-toolbar">
                    <div className="sm-appr-seg" role="group" aria-label="Filter status pesan">
                      {['all', 'new', 'in_progress', 'done'].map((st) => {
                        const cnt =
                          st === 'all'
                            ? inquiries.length
                            : inquiries.filter((x) => x.status === st).length;
                        return (
                          <button
                            key={st}
                            type="button"
                            className={`sm-appr-seg__btn${inqFilter === st ? ' is-active' : ''}`}
                            onClick={() => setInqFilter(st)}
                          >
                            <span>{st === 'all' ? 'Semua' : INQUIRY_STATUS_LABELS[st]}</span>
                            <span className="sm-appr-seg__cnt cw-pos-tabular">{cnt}</span>
                          </button>
                        );
                      })}
                    </div>

                    {inquiries.length > 0 && (
                      <label className="sm-appr-search">
                        <IconSearch size={14} />
                        <input
                          type="search"
                          placeholder="Cari nama, kontak, atau topik..."
                          value={inqQuery}
                          onChange={(e) => setInqQuery(e.target.value)}
                        />
                      </label>
                    )}
                  </div>

                  {filteredInquiries.length === 0 ? (
                    <div className="sm-adm-empty">
                      <div className="sm-adm-empty__icon">
                        <IconInbox size={20} />
                      </div>
                      <p>Belum ada pesan pada filter ini.</p>
                      <span>Formulir pengunjung dari halaman /kontak otomatis masuk ke sini.</span>
                    </div>
                  ) : (
                    <ul className="sm-inb-list" role="list">
                      {filteredInquiries.map((inq) => {
                        const initial = (inq.name || '?').trim().slice(0, 1).toUpperCase();
                        const reply = buildReplyTarget(inq);
                        const noteValue = inqNoteDrafts[inq.id] ?? inq.admin_note ?? '';
                        const noteDirty = noteValue.trim() !== (inq.admin_note || '').trim();
                        return (
                          <li key={inq.id} className="sm-inb-card">
                            <div className="sm-inb-card__body">
                              <div className="sm-inb-card__top">
                                <div className="sm-inb-sender">
                                  <span className="sm-inb-avatar" aria-hidden="true">
                                    {initial}
                                  </span>
                                  <div className="sm-inb-sender__info">
                                    <div className="sm-inb-sender__row">
                                      <h3>{inq.name}</h3>
                                      <span className="sm-inb-ref cw-pos-tabular">
                                        #INQ-{String(inq.id).padStart(3, '0')}
                                      </span>
                                    </div>
                                    <button
                                      type="button"
                                      className="sm-inb-contact"
                                      onClick={() => handleCopyContact(inq.contact)}
                                      title="Klik untuk menyalin kontak"
                                    >
                                      {reply?.type === 'whatsapp' ? (
                                        <IconWhatsApp size={12} />
                                      ) : (
                                        <IconEnvelope size={12} />
                                      )}
                                      <span>{inq.contact}</span>
                                      <small>Salin</small>
                                    </button>
                                  </div>
                                </div>

                                <div className="sm-inb-card__meta">
                                  <span className={`sm-inb-status sm-inb-status--${inq.status}`}>
                                    <i aria-hidden="true" />
                                    {INQUIRY_STATUS_LABELS[inq.status] || inq.status}
                                  </span>
                                  <time className="sm-inb-time cw-pos-tabular">
                                    {formatDateTime(inq.created_at)} WIB
                                  </time>
                                  <button
                                    type="button"
                                    className="sm-inb-del-btn"
                                    aria-label={`Hapus pesan ${inq.name}`}
                                    onClick={() => handleDeleteInquiry(inq)}
                                  >
                                    <IconTrash size={14} />
                                  </button>
                                </div>
                              </div>

                              <div className="sm-inb-facts">
                                <div>
                                  <span>Kategori</span>
                                  <strong>{inq.topic_label || 'Pertanyaan Umum'}</strong>
                                </div>
                                {inq.event_date && (
                                  <div>
                                    <span>Tanggal Acara</span>
                                    <strong>{formatEventDate(inq.event_date)}</strong>
                                  </div>
                                )}
                                {inq.guests && (
                                  <div>
                                    <span>Estimasi Tamu</span>
                                    <strong>{formatGuestsLabel(inq.guests)}</strong>
                                  </div>
                                )}
                              </div>

                              <div className="sm-inb-grid">
                                <div className="sm-inb-col">
                                  <span className="sm-inb-col__label">Pesan Pengunjung</span>
                                  <p className="sm-inb-msg">
                                    {inq.message || 'Tidak ada catatan tambahan.'}
                                  </p>
                                </div>

                                <div className="sm-inb-col">
                                  <label htmlFor={`inq-note-${inq.id}`} className="sm-inb-col__label">
                                    Catatan Internal
                                  </label>
                                  <div className="sm-inb-note-row">
                                    <input
                                      id={`inq-note-${inq.id}`}
                                      type="text"
                                      className="sm-inb-note-input"
                                      placeholder="Tulis progres follow-up, penawaran, atau DP..."
                                      value={noteValue}
                                      onChange={(e) =>
                                        setInqNoteDrafts((prev) => ({
                                          ...prev,
                                          [inq.id]: e.target.value,
                                        }))
                                      }
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' && noteDirty) {
                                          e.preventDefault();
                                          handleSaveInquiryNote(inq);
                                        }
                                      }}
                                      maxLength={500}
                                    />
                                    <button
                                      type="button"
                                      className="sm-ord-btn sm-ord-btn--primary"
                                      style={{ height: 36 }}
                                      disabled={!noteDirty || savingNoteId === inq.id}
                                      onClick={() => handleSaveInquiryNote(inq)}
                                    >
                                      {savingNoteId === inq.id ? '...' : 'Simpan'}
                                    </button>
                                  </div>
                                </div>
                              </div>
                            </div>

                            <footer className="sm-inb-card__foot">
                              <div className="sm-inb-foot-left">
                                {reply && reply.type === 'email' && (
                                  <button
                                    type="button"
                                    className="sm-ord-btn"
                                    style={{ height: 34, gap: 6, padding: '0 13px' }}
                                    onClick={() => openReplyModal(inq, reply)}
                                  >
                                    <IconEnvelope size={13} />
                                    <span>{reply.label}</span>
                                  </button>
                                )}
                                {reply && reply.type === 'whatsapp' && (
                                  <a
                                    href={reply.href}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="sm-ord-btn"
                                    style={{ height: 34, gap: 6, padding: '0 13px', textDecoration: 'none' }}
                                  >
                                    <IconWhatsApp size={13} />
                                    <span>{reply.label}</span>
                                  </a>
                                )}
                              </div>

                              <div className="sm-inb-foot-right">
                                {inq.status === 'done' && (
                                  <button
                                    type="button"
                                    className="sm-ord-btn"
                                    style={{ height: 34, padding: '0 13px' }}
                                    onClick={() => handleInquiryStatus(inq, 'in_progress')}
                                  >
                                    Buka Kembali
                                  </button>
                                )}
                                {inq.status === 'new' && (
                                  <button
                                    type="button"
                                    className="sm-ord-btn"
                                    style={{ height: 34, padding: '0 13px' }}
                                    onClick={() => handleInquiryStatus(inq, 'in_progress')}
                                  >
                                    Tandai Diproses
                                  </button>
                                )}
                                {inq.status !== 'done' && (
                                  <button
                                    type="button"
                                    className="sm-ord-btn sm-ord-btn--primary"
                                    style={{ height: 34, gap: 6, padding: '0 14px' }}
                                    onClick={() => handleInquiryStatus(inq, 'done')}
                                  >
                                    <IconCheck size={13} /> Tandai Selesai
                                  </button>
                                )}
                              </div>
                            </footer>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              )}

              {/* TAB POS 1: TRANSAKSI & ANTREAN KASIR / MEJA */}
              {activeTab === 'orders' && (
                <section className="sm-adm-section sm-ord-page">
                  <header className="sm-adm-head">
                    <div>
                      <p className="sm-adm-eyebrow">Live Monitor</p>
                      <h1>Transaksi &amp; Antrean</h1>
                      <p className="sm-adm-head__desc">
                        Pantau transaksi kasir, QR meja, dan antrean pesanan secara real-time.
                      </p>
                    </div>
                    <div className="sm-adm-head__actions">
                      <button
                        type="button"
                        className="sm-adm-btn-ghost"
                        disabled={filteredOrders.length === 0}
                        onClick={handleExportOrdersCsv}
                      >
                        <IconDownload size={14} /> Export CSV
                      </button>
                      <Link to="/kasir" className="sm-ord-kasir-btn">
                        <IconReceipt size={15} />
                        <span>Buka Kasir POS</span>
                      </Link>
                    </div>
                  </header>

                  <div className="sm-ord-kpis">
                    <div className="sm-ord-kpi sm-ord-kpi--hero">
                      <div className="sm-ord-kpi__top">
                        <span>Total Omzet Lunas</span>
                        <span className="sm-ord-kpi__icon">
                          <IconTrendingUp size={15} />
                        </span>
                      </div>
                      <strong className="cw-pos-tabular">{formatIDR(orderStats.revenue)}</strong>
                      <small>{orderStats.count} transaksi lunas</small>
                    </div>
                    <div className="sm-ord-kpi">
                      <div className="sm-ord-kpi__top">
                        <span>QRIS</span>
                        {orderStats.revenue > 0 && orderStats.qrisTotal > 0 ? (
                          <span className="sm-ord-share cw-pos-tabular">
                            {Math.round((orderStats.qrisTotal / orderStats.revenue) * 100)}%
                          </span>
                        ) : (
                          <span className="sm-ord-kpi__icon">
                            <IconQrCode size={15} />
                          </span>
                        )}
                      </div>
                      <strong className="cw-pos-tabular">{formatIDR(orderStats.qrisTotal)}</strong>
                      <small>Kasir &amp; QR Meja</small>
                    </div>
                    <div className="sm-ord-kpi">
                      <div className="sm-ord-kpi__top">
                        <span>EDC BCA</span>
                        {orderStats.revenue > 0 && orderStats.edcTotal > 0 ? (
                          <span className="sm-ord-share cw-pos-tabular">
                            {Math.round((orderStats.edcTotal / orderStats.revenue) * 100)}%
                          </span>
                        ) : (
                          <span className="sm-ord-kpi__icon">
                            <IconReceipt size={15} />
                          </span>
                        )}
                      </div>
                      <strong className="cw-pos-tabular">{formatIDR(orderStats.edcTotal)}</strong>
                      <small>Debit &amp; Kartu Kredit</small>
                    </div>
                    <div className="sm-ord-kpi">
                      <div className="sm-ord-kpi__top">
                        <span>Tunai</span>
                        {activeOrdersCount > 0 ? (
                          <span className="sm-ord-live-pill">{activeOrdersCount} aktif</span>
                        ) : (
                          <span className="sm-ord-kpi__icon">
                            <IconCoffee size={15} />
                          </span>
                        )}
                      </div>
                      <strong className="cw-pos-tabular">{formatIDR(orderStats.cashTotal)}</strong>
                      <small>
                        {activeOrdersCount > 0
                          ? `${activeOrdersCount} pesanan diproses`
                          : 'Semua antrean selesai'}
                      </small>
                    </div>
                  </div>

                  <div className="sm-ord-controls">
                    <div className="sm-ord-controls__top">
                      <div className="sm-appr-seg" role="group" aria-label="Filter cabang transaksi">
                        {[
                          { id: 'all', label: 'Semua Cabang' },
                          ...OUTLETS.map((o) => ({ id: o.slug, label: o.short })),
                        ].map((o) => (
                          <button
                            key={o.id}
                            type="button"
                            className={`sm-appr-seg__btn${orderOutletFilter === o.id ? ' is-active' : ''}`}
                            onClick={() => setOrderOutletFilter(o.id)}
                          >
                            {o.label}
                          </button>
                        ))}
                      </div>

                      <label className="sm-appr-search">
                        <IconSearch size={14} />
                        <input
                          type="search"
                          placeholder="Cari order, pelanggan, atau menu..."
                          value={orderQuery}
                          onChange={(e) => setOrderQuery(e.target.value)}
                        />
                      </label>
                    </div>

                    <div className="sm-ord-pills" role="group" aria-label="Filter metode dan status">
                      {[
                        { id: 'all', label: 'Semua', count: outletScopedOrders.length },
                        { id: 'active', label: 'Antrean', count: activeOrdersCount },
                        { id: 'qris', label: 'QRIS' },
                        { id: 'edc_bca', label: 'EDC BCA' },
                        { id: 'cash', label: 'Tunai' },
                        { id: 'split', label: 'Split' },
                        { id: 'staff_tab', label: 'Kasbon' },
                        { id: 'voided', label: 'Void' },
                      ].map((f) => (
                        <button
                          key={f.id}
                          type="button"
                          className={`sm-ord-pill${orderFilter === f.id ? ' is-active' : ''}`}
                          onClick={() => setOrderFilter(f.id)}
                        >
                          <span>{f.label}</span>
                          {f.count !== undefined && (
                            <span className="sm-ord-pill__cnt cw-pos-tabular">{f.count}</span>
                          )}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredOrders.length === 0 ? (
                    <div className="sm-adm-empty">
                      <div className="sm-adm-empty__icon">
                        <IconReceipt size={20} />
                      </div>
                      <p>Tidak ada transaksi pada filter ini.</p>
                      <span>Transaksi dari Kasir POS dan QR Meja otomatis muncul di sini.</span>
                    </div>
                  ) : (
                    <div className="sm-ord-table-card">
                      <table className="sm-ord-table">
                        <thead>
                          <tr>
                            <th scope="col">Order</th>
                            <th scope="col">Pelanggan &amp; Item</th>
                            <th scope="col">Pembayaran</th>
                            <th scope="col" className="is-right">Total</th>
                            <th scope="col" className="is-right">Status &amp; Aksi</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredOrders.map((order) => {
                            const isPaid = order.payment?.paid !== false;
                            const isVoided = order.status === 'voided' || order.status === 'refunded';
                            const effectiveStatus =
                              order.status === 'new' && isPaid && !isVoided ? 'preparing' : order.status;
                            const statusMeta =
                              effectiveStatus === 'new' && !isPaid
                                ? { label: 'Menunggu Bayar' }
                                : ORDER_STATUS_META[effectiveStatus] || { label: effectiveStatus };
                            const isStaffTab = order.payment?.method === 'staff_tab';
                            const payTone = isVoided
                              ? 'void'
                              : isStaffTab
                                ? isPaid
                                  ? 'paid'
                                  : 'staff'
                                : isPaid
                                  ? 'paid'
                                  : 'unpaid';
                            const payLabel = isVoided
                              ? statusMeta.label
                              : isStaffTab
                                ? isPaid
                                  ? order.payment?.label || 'Kasbon · Lunas'
                                  : 'Kasbon Karyawan'
                                : order.payment?.label || order.payment?.method || 'Tunai';
                            const paySub = isVoided
                              ? ''
                              : order.payment?.approvalCode || order.payment?.refId
                                ? `Ref ${order.payment.approvalCode || order.payment.refId}`
                                : isPaid
                                  ? 'Lunas'
                                  : 'Belum lunas';
                            const modeTag = order.tableNumber
                              ? `Meja ${order.tableNumber}`
                              : order.orderType === 'takeaway'
                                ? 'Takeaway'
                                : 'Kasir';
                            const shortTime = formatDateTime(order.createdAt).replace(/\s*20\d{2},?\s*/, ', ');

                            return (
                              <tr key={order.id} className={isVoided ? 'is-void' : undefined}>
                                <td className="sm-ord-col-id">
                                  <strong className="cw-pos-tabular">{order.orderNumber}</strong>
                                  <span className="cw-pos-tabular">
                                    {shortTime} · {OUTLET_LABELS[order.outletSlug] || 'Blok M'}
                                  </span>
                                </td>
                                <td className="sm-ord-col-items">
                                  <div className="sm-ord-cust-row">
                                    <strong>{order.customerName || 'Pelanggan'}</strong>
                                    <span className="sm-ord-mode-tag">{modeTag}</span>
                                  </div>
                                  <p className="sm-ord-items-text">
                                    {order.items
                                      .map((it) => `${it.qty}× ${it.name}${it.note ? ` (${it.note})` : ''}`)
                                      .join(', ')}
                                  </p>
                                  {order.voidReason && (
                                    <p className="sm-ord-void-note">Alasan: {order.voidReason}</p>
                                  )}
                                </td>
                                <td className="sm-ord-col-pay">
                                  <div className="sm-ord-pay-main">
                                    <span className={`sm-ord-dot sm-ord-dot--${payTone}`} aria-hidden="true" />
                                    <span>{payLabel}</span>
                                  </div>
                                  {paySub && <small className="cw-pos-tabular">{paySub}</small>}
                                </td>
                                <td className="sm-ord-col-total is-right cw-pos-tabular">
                                  <strong>{formatIDR(order.total)}</strong>
                                </td>
                                <td className="sm-ord-col-actions is-right">
                                  <div className="sm-ord-actions">
                                    <span
                                      className={`sm-ord-status sm-ord-status--${
                                        isVoided
                                          ? 'void'
                                          : order.status === 'completed'
                                            ? 'done'
                                            : 'active'
                                      }`}
                                    >
                                      {statusMeta.label}
                                    </span>

                                    {!isPaid && !isVoided && isStaffTab && (
                                      <button
                                        type="button"
                                        className="sm-ord-btn"
                                        onClick={() => setActiveTab('staffTabs')}
                                      >
                                        Kasbon
                                      </button>
                                    )}
                                    {!isPaid && !isVoided && !isStaffTab && (
                                      <button
                                        type="button"
                                        className="sm-ord-btn sm-ord-btn--primary"
                                        onClick={() => handleMarkPaid(order)}
                                      >
                                        {order.payment?.method === 'qris' ? 'Konfirmasi QRIS' : 'Tandai Lunas'}
                                      </button>
                                    )}
                                    {effectiveStatus === 'preparing' && (
                                      <button
                                        type="button"
                                        className="sm-ord-btn"
                                        onClick={() => handleOrderStatus(order, 'ready')}
                                      >
                                        Siap
                                      </button>
                                    )}
                                    {effectiveStatus === 'ready' && (
                                      <button
                                        type="button"
                                        className="sm-ord-btn sm-ord-btn--primary"
                                        onClick={() => handleOrderStatus(order, 'completed')}
                                      >
                                        Selesai
                                      </button>
                                    )}
                                    {!isVoided &&
                                      (pendingVoidOrderIds.includes(order.id) ? (
                                        <span className="sm-ord-wait-pill">Menunggu Void</span>
                                      ) : (
                                        <button
                                          type="button"
                                          className="sm-ord-btn sm-ord-btn--danger"
                                          onClick={() => setVoidTargetOrder(order)}
                                        >
                                          Void
                                        </button>
                                      ))}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              )}

              {/* TAB POS 0: ANTREAN PERSETUJUAN OWNER */}
              {activeTab === 'approvals' && (
                <PosApprovalsView
                  isOwner={isOwner}
                  onResolved={() => {
                    loadAdminData();
                    refreshCms();
                  }}
                />
              )}

              {/* TAB POS 1B: SHIFT KASIR & CASH DRAWER */}
              {activeTab === 'shifts' && (
                <PosShiftView embedded onShiftChanged={loadAdminData} />
              )}

              {/* TAB POS 1C: KASBON KARYAWAN / STAFF TAB */}
              {activeTab === 'staffTabs' && (
                <PosStaffTabsView isOwner={isOwner} onChanged={loadAdminData} />
              )}

              {/* TAB POS 2: LABA KOTOR, LABA BERSIH & BIAYA OPERASIONAL (OWNER) */}
              {activeTab === 'profit' && isOwner && <PosProfitView embedded />}

              {/* TAB POS 3: STOK BAHAN BAKU, PORSI MENU & PENGELUARAN */}
              {activeTab === 'inventory' && (
                <PosInventoryView
                  embedded
                  products={inventoryProducts}
                  onCatalogUpdated={loadAdminData}
                  canDeleteExpense={isOwner}
                />
              )}

              {/* TAB POS 4: KELOLA QR MEJA */}
              {activeTab === 'tables' && (
                <section className="sm-adm-section">
                  <header className="sm-adm-head">
                    <div>
                      <p className="sm-adm-eyebrow">Self-Order &amp; QRIS Meja</p>
                      <h1>Kelola QR Pemesanan per Meja</h1>
                      <p className="sm-adm-head__desc">
                        Tambah atau hapus nomor meja, lalu unduh QR SVG untuk dicetak di meja Blok M &amp; Wisma Subud.
                      </p>
                    </div>
                    <div className="sm-adm-head__actions">
                      <Link to="/order" target="_blank" rel="noopener noreferrer" className="sm-adm-btn-ghost">
                        <IconExternalLink size={14} /> Preview Halaman Order
                      </Link>
                    </div>
                  </header>

                  <div className="sm-adm-card">
                    <div className="sm-adm-grid-2">
                      <label className="sm-adm-field">
                        <span>Domain / IP Server untuk Link QR</span>
                        <input
                          type="url"
                          value={qrBaseOrigin}
                          onChange={(e) => setQrBaseOrigin(e.target.value)}
                        />
                      </label>

                      <form onSubmit={handleAddTable} className="sm-adm-table-add-form">
                        <label className="sm-adm-field">
                          <span>Nomor Meja Baru</span>
                          <input
                            type="text"
                            maxLength={8}
                            placeholder={String(tables.length + 1).padStart(2, '0')}
                            value={newTableNo}
                            onChange={(e) => setNewTableNo(e.target.value)}
                          />
                        </label>
                        <label className="sm-adm-field">
                          <span>Area</span>
                          <select
                            value={newTableArea}
                            onChange={(e) => setNewTableArea(e.target.value)}
                          >
                            <option value="Blok M Slow Bar">Blok M Slow Bar</option>
                            <option value="Blok M Outdoor">Blok M Outdoor</option>
                            <option value="Subud Courtyard">Subud Courtyard</option>
                            <option value="Subud Indoor">Subud Indoor</option>
                            <option value="Subud Outdoor">Subud Outdoor</option>
                          </select>
                        </label>
                        <button type="submit" className="sm-adm-btn-primary sm-adm-table-add-btn">
                          <IconPlus size={15} /> Tambah
                        </button>
                      </form>
                    </div>
                  </div>

                  <ul className="cw-pos-qr-grid" role="list">
                    {[...tables]
                      .sort((a, b) =>
                        String(a.number).localeCompare(String(b.number), 'id', {
                          numeric: true,
                          sensitivity: 'base',
                        })
                      )
                      .map((t) => {
                      const tableUrl = buildTableOrderUrl(t.number, qrBaseOrigin);
                      return (
                        <li key={t.number} className="cw-pos-qr-card">
                          <div className="cw-pos-qr-card__brand">
                            <img src={siteConfig.logoWide} alt={siteConfig.shortName} height="22" />
                          </div>
                          <div className="cw-pos-qr-card__badge">
                            <strong>MEJA {t.number}</strong>
                            <span>{t.area}</span>
                          </div>
                          <div className="cw-pos-qr-card__code">
                            <QrCodeSvg value={tableUrl} size={164} darkColor="#111114" label={`QR Meja ${t.number}`} />
                          </div>
                          <p className="cw-pos-qr-card__cta">Scan untuk pesan &amp; bayar QRIS dari meja</p>
                          <p className="cw-pos-qr-card__url" title={tableUrl}>
                            /order?meja={t.number}
                          </p>
                          <div className="cw-pos-qr-card__actions">
                            <a
                              href={`/order?meja=${encodeURIComponent(t.number)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="cw-pos-table-btn"
                            >
                              <IconExternalLink size={13} />
                              <span>Buka</span>
                            </a>
                            <button
                              type="button"
                              className="cw-pos-table-btn"
                              onClick={() => handleDownloadTableQr(t.number)}
                            >
                              <IconDownload size={13} />
                              <span>SVG</span>
                            </button>
                            <button
                              type="button"
                              className="cw-pos-icon-del"
                              aria-label={`Hapus Meja ${t.number}`}
                              onClick={() => handleRemoveTable(t.number)}
                            >
                              <IconTrash size={14} />
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              {/* TAB POS 4B: PEMBAYARAN & PAYMENT GATEWAY (KHUSUS OWNER · EXECUTIVE STRIPE/APPLE STUDIO) */}
              {activeTab === 'payments' && isOwner && (() => {
                const activeProv = paymentGateways?.activeProvider || 'auto';
                const originUrl =
                  typeof window !== 'undefined' ? window.location.origin : 'https://semampire.vercel.app';
                const resolvedHeadline =
                  activeProv === 'midtrans'
                    ? midtransStatus.enabled
                      ? `Midtrans QRIS · ${midtransStatus.mode === 'production' ? 'Production Live' : 'Sandbox'}`
                      : 'Midtrans QRIS · Menunggu Server Key'
                    : activeProv === 'bca_snap'
                      ? bcaSnapStatus.enabled
                        ? `BCA SNAP BI · ${bcaSnapStatus.mode === 'production' ? 'Production Live' : 'Sandbox'}`
                        : 'BCA SNAP BI · Belum Lengkap'
                      : activeProv === 'static_qris'
                        ? savedQrisInfo?.valid
                          ? `Stiker QRIS BCA · ${savedQrisInfo.merchantName}`
                          : 'Stiker QRIS BCA · Belum Diisi'
                        : midtransStatus.enabled
                          ? `Otomatis → Midtrans (${midtransStatus.mode === 'production' ? 'Live' : 'Sandbox'})`
                          : bcaSnapStatus.enabled
                            ? `Otomatis → BCA SNAP (${bcaSnapStatus.mode === 'production' ? 'Live' : 'Sandbox'})`
                            : savedQrisInfo?.valid
                              ? `Otomatis → Stiker QRIS (${savedQrisInfo.merchantName})`
                              : 'Otomatis · Belum Ada Gateway Aktif';

                const isPipelineLive =
                  (activeProv === 'midtrans' && midtransStatus.enabled) ||
                  (activeProv === 'bca_snap' && bcaSnapStatus.enabled) ||
                  (activeProv === 'static_qris' && Boolean(savedQrisInfo?.valid)) ||
                  (activeProv === 'auto' &&
                    (midtransStatus.enabled || bcaSnapStatus.enabled || Boolean(savedQrisInfo?.valid)));

                const activeWebhookPath =
                  gwTab === 'midtrans'
                    ? '/api/payments/midtrans/notify'
                    : gwTab === 'bca_snap'
                      ? '/api/v1.0/qr/qr-mpm-notify'
                      : '';

                return (
                  <section className="sm-adm-section sm-pay-studio">
                    <header className="sm-adm-head">
                      <div>
                        <p className="sm-adm-eyebrow">Otorisasi Owner · Payment Infrastructure</p>
                        <h1>Pembayaran &amp; QRIS Gateway</h1>
                        <p className="sm-adm-head__desc">
                          Kelola kredensial Midtrans, BCA Open API SNAP BI, dan stiker QRIS merchant secara mandiri
                          dengan enkripsi brankas AES-256-GCM.
                        </p>
                      </div>
                    </header>

                    {/* 1. Executive Obsidian Active Pipeline Banner */}
                    <div className="sm-pay-hero">
                      <div className="sm-pay-hero__left">
                        <div className="sm-pay-hero__badges">
                          <span className={`sm-pay-hero__live${isPipelineLive ? ' is-on' : ''}`}>
                            <i aria-hidden="true" />
                            <span>{isPipelineLive ? 'Jalur Aktif' : 'Perlu Konfigurasi'}</span>
                          </span>
                          <span className="sm-pay-hero__vault">AES-256-GCM Vault</span>
                        </div>
                        <h2>{resolvedHeadline}</h2>
                        <p>
                          Menentukan jalur pembayaran QRIS yang langsung digunakan pada halaman pelanggan{' '}
                          <code>/order</code> dan mesin kasir <code>/kasir</code>.
                        </p>
                      </div>

                      <div className="sm-pay-hero__right">
                        <span className="sm-pay-hero__label">Jalur Pembayaran Aktif</span>
                        <div className="sm-pay-route-seg" role="group" aria-label="Pilih jalur QRIS aktif">
                          {[
                            { id: 'auto', label: 'Otomatis' },
                            { id: 'midtrans', label: 'Midtrans' },
                            { id: 'bca_snap', label: 'BCA SNAP' },
                            { id: 'static_qris', label: 'Stiker BCA' },
                          ].map((opt) => {
                            const isSelected = activeProv === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                disabled={savingGateway === 'provider'}
                                className={`sm-pay-route-seg__btn${isSelected ? ' is-active' : ''}`}
                                aria-pressed={isSelected}
                                onClick={() => handleSelectActiveGateway(opt.id)}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>

                    {/* 2. Clean Provider Switcher Bar with Live Readiness Dots */}
                    <div className="sm-pay-tabs" role="tablist" aria-label="Penyedia pembayaran">
                      {[
                        {
                          id: 'midtrans',
                          label: 'Midtrans QRIS',
                          sub: midtransStatus.enabled
                            ? midtransStatus.mode === 'production'
                              ? 'Live'
                              : 'Sandbox'
                            : 'Rekomendasi',
                          ready: midtransStatus.enabled,
                        },
                        {
                          id: 'bca_snap',
                          label: 'BCA SNAP BI',
                          sub: bcaSnapStatus.enabled
                            ? bcaSnapStatus.mode === 'production'
                              ? 'Live'
                              : 'Sandbox'
                            : 'Direct Bank',
                          ready: bcaSnapStatus.enabled,
                        },
                        {
                          id: 'static_qris',
                          label: 'Stiker QRIS BCA',
                          sub: savedQrisInfo?.valid ? savedQrisInfo.merchantName : 'Cadangan',
                          ready: Boolean(savedQrisInfo?.valid),
                        },
                      ].map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          role="tab"
                          aria-selected={gwTab === t.id}
                          className={`sm-pay-tab${gwTab === t.id ? ' is-active' : ''}`}
                          onClick={() => {
                            setGwTab(t.id);
                            setGatewayTestResult(null);
                          }}
                        >
                          <span className="sm-pay-tab__top">
                            <i className={t.ready ? 'is-ready' : undefined} aria-hidden="true" />
                            <strong>{t.label}</strong>
                          </span>
                          <small>{t.sub}</small>
                        </button>
                      ))}
                    </div>

                    {/* 3. Executive 2-Column Workspace (Form Left + Live Diagnostics & Webhook Right) */}
                    <div className="sm-pay-workspace">
                      <div className="sm-pay-main">
                        {/* TAB A: MIDTRANS QRIS */}
                        {gwTab === 'midtrans' && (
                          <form className="sm-pay-panel" onSubmit={handleSaveMidtrans}>
                            <div className="sm-pay-panel__head">
                              <div>
                                <h2>Midtrans Core API · QRIS Auto-LUNAS</h2>
                                <p>
                                  Verifikasi pembayaran otomatis 1–2 detik untuk seluruh bank &amp; e-wallet Indonesia.
                                </p>
                              </div>
                              <div className="sm-pay-env-pill" role="group" aria-label="Lingkungan Midtrans">
                                {[
                                  { id: 'sandbox', label: 'Sandbox' },
                                  { id: 'production', label: 'Production' },
                                ].map((m) => (
                                  <button
                                    key={m.id}
                                    type="button"
                                    className={mtForm.mode === m.id ? 'is-active' : undefined}
                                    onClick={() => setMtForm((p) => ({ ...p, mode: m.id }))}
                                  >
                                    {m.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="sm-pay-panel__body">
                              <div className="sm-pay-group">
                                <div className="sm-pay-group__head">
                                  <span>01 · Kredensial Akses Midtrans</span>
                                </div>
                                <div className="sm-pay-fields">
                                  <div className="sm-pay-field sm-pay-field--full">
                                    <div className="sm-pay-field__top">
                                      <label htmlFor="mt-server-key">
                                        Server Key <em>Wajib</em>
                                      </label>
                                      {paymentGateways?.midtrans?.hasServerKey && (
                                        <span className="sm-pay-inline-badge">
                                          <span>✓ {paymentGateways.midtrans.serverKeyMask}</span>
                                          {paymentGateways.midtrans.source === 'owner_db' && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleClearGatewaySecret(
                                                  'midtrans',
                                                  'clearServerKey',
                                                  'Server Key Midtrans'
                                                )
                                              }
                                            >
                                              Hapus
                                            </button>
                                          )}
                                        </span>
                                      )}
                                    </div>
                                    <input
                                      id="mt-server-key"
                                      type="password"
                                      autoComplete="off"
                                      className="sm-pay-input sm-pay-input--mono"
                                      placeholder={
                                        paymentGateways?.midtrans?.hasServerKey
                                          ? 'Biarkan kosong jika tidak mengganti key'
                                          : mtForm.mode === 'production'
                                            ? 'Mid-server-xxxxxxxxxxxxxxxxxxxx'
                                            : 'SB-Mid-server-xxxxxxxxxxxxxxxxxxxx'
                                      }
                                      value={mtForm.serverKey}
                                      onChange={(e) => setMtForm((p) => ({ ...p, serverKey: e.target.value }))}
                                    />
                                  </div>

                                  <div className="sm-pay-field">
                                    <div className="sm-pay-field__top">
                                      <label htmlFor="mt-client-key">
                                        Client Key <em>Opsional</em>
                                      </label>
                                    </div>
                                    <input
                                      id="mt-client-key"
                                      type="text"
                                      autoComplete="off"
                                      className="sm-pay-input sm-pay-input--mono"
                                      placeholder={
                                        mtForm.mode === 'production'
                                          ? 'Mid-client-xxxxxxxx'
                                          : 'SB-Mid-client-xxxxxxxx'
                                      }
                                      value={mtForm.clientKey}
                                      onChange={(e) => setMtForm((p) => ({ ...p, clientKey: e.target.value }))}
                                    />
                                  </div>

                                  <div className="sm-pay-field">
                                    <div className="sm-pay-field__top">
                                      <label htmlFor="mt-acquirer">Acquirer QRIS</label>
                                    </div>
                                    <select
                                      id="mt-acquirer"
                                      className="sm-pay-input"
                                      value={mtForm.acquirer}
                                      onChange={(e) => setMtForm((p) => ({ ...p, acquirer: e.target.value }))}
                                    >
                                      <option value="gopay">GoPay · Semua Bank &amp; e-Wallet (Rekomendasi)</option>
                                      <option value="airpay shopee">ShopeePay / Airpay</option>
                                    </select>
                                  </div>
                                </div>
                              </div>
                            </div>

                            <div className="sm-pay-panel__foot">
                              <span className="sm-pay-foot-note">
                                Key disimpan terenkripsi AES-256-GCM dan bersifat write-only.
                              </span>
                              <button
                                type="submit"
                                className="sm-pay-submit-btn"
                                disabled={savingGateway === 'midtrans'}
                              >
                                <IconCheck size={15} />
                                <span>{savingGateway === 'midtrans' ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                              </button>
                            </div>
                          </form>
                        )}

                        {/* TAB B: BCA OPEN API SNAP BI */}
                        {gwTab === 'bca_snap' && (
                          <form className="sm-pay-panel" onSubmit={handleSaveBcaSnap}>
                            <div className="sm-pay-panel__head">
                              <div>
                                <h2>BCA Open API SNAP BI · QRIS MPM</h2>
                                <p>Integrasi langsung ke Bank BCA menggunakan standar SNAP BI (OAuth + RSA).</p>
                              </div>
                              <div className="sm-pay-env-pill" role="group" aria-label="Lingkungan BCA SNAP">
                                {[
                                  { id: 'sandbox', label: 'Sandbox', url: 'https://sandbox.bca.co.id' },
                                  { id: 'production', label: 'Production', url: 'https://api.klikbca.com' },
                                ].map((m) => (
                                  <button
                                    key={m.id}
                                    type="button"
                                    className={bcaForm.mode === m.id ? 'is-active' : undefined}
                                    onClick={() => setBcaForm((p) => ({ ...p, mode: m.id, baseUrl: m.url }))}
                                  >
                                    {m.label}
                                  </button>
                                ))}
                              </div>
                            </div>

                            <div className="sm-pay-panel__body">
                              {/* Group 1: Endpoint & OAuth */}
                              <div className="sm-pay-group">
                                <div className="sm-pay-group__head">
                                  <span>01 · Endpoint &amp; OAuth Credentials</span>
                                </div>
                                <div className="sm-pay-fields">
                                  <div className="sm-pay-field sm-pay-field--full">
                                    <div className="sm-pay-field__top">
                                      <label htmlFor="bca-base-url">Base URL API BCA</label>
                                    </div>
                                    <input
                                      id="bca-base-url"
                                      type="url"
                                      className="sm-pay-input sm-pay-input--mono"
                                      placeholder="https://api.klikbca.com"
                                      value={bcaForm.baseUrl}
                                      onChange={(e) => setBcaForm((p) => ({ ...p, baseUrl: e.target.value }))}
                                    />
                                  </div>

                                  <div className="sm-pay-field">
                                    <div className="sm-pay-field__top">
                                      <label htmlFor="bca-client-id">Client ID</label>
                                    </div>
                                    <input
                                      id="bca-client-id"
                                      type="text"
                                      autoComplete="off"
                                      className="sm-pay-input sm-pay-input--mono"
                                      placeholder="UUID Client ID dari portal BCA"
                                      value={bcaForm.clientId}
                                      onChange={(e) => setBcaForm((p) => ({ ...p, clientId: e.target.value }))}
                                    />
                                  </div>

                                  <div className="sm-pay-field">
                                    <div className="sm-pay-field__top">
                                      <label htmlFor="bca-client-secret">
                                        Client Secret <em>Rahasia</em>
                                      </label>
                                      {paymentGateways?.bcaSnap?.hasClientSecret && (
                                        <span className="sm-pay-inline-badge">
                                          <span>✓ {paymentGateways.bcaSnap.clientSecretMask}</span>
                                          {paymentGateways.bcaSnap.source === 'owner_db' && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleClearGatewaySecret(
                                                  'bca_snap',
                                                  'clearClientSecret',
                                                  'Client Secret BCA'
                                                )
                                              }
                                            >
                                              Hapus
                                            </button>
                                          )}
                                        </span>
                                      )}
                                    </div>
                                    <input
                                      id="bca-client-secret"
                                      type="password"
                                      autoComplete="off"
                                      className="sm-pay-input sm-pay-input--mono"
                                      placeholder={
                                        paymentGateways?.bcaSnap?.hasClientSecret
                                          ? 'Biarkan kosong jika tidak mengganti'
                                          : 'Client Secret dari portal BCA'
                                      }
                                      value={bcaForm.clientSecret}
                                      onChange={(e) => setBcaForm((p) => ({ ...p, clientSecret: e.target.value }))}
                                    />
                                  </div>
                                </div>
                              </div>

                              {/* Group 2: Merchant & Terminal Identity */}
                              <div className="sm-pay-group">
                                <div className="sm-pay-group__head">
                                  <span>02 · Identitas Merchant &amp; Terminal</span>
                                </div>
                                <div className="sm-pay-fields">
                                  <div className="sm-pay-field">
                                    <div className="sm-pay-field__top">
                                      <label htmlFor="bca-merchant-id">Merchant ID</label>
                                    </div>
                                    <input
                                      id="bca-merchant-id"
                                      type="text"
                                      className="sm-pay-input sm-pay-input--mono"
                                      placeholder="00007100010926"
                                      value={bcaForm.merchantId}
                                      onChange={(e) => setBcaForm((p) => ({ ...p, merchantId: e.target.value }))}
                                    />
                                  </div>

                                  <div className="sm-pay-field">
                                    <div className="sm-pay-field__top">
                                      <label htmlFor="bca-partner-id">
                                        X-PARTNER-ID <em>Opsional</em>
                                      </label>
                                    </div>
                                    <input
                                      id="bca-partner-id"
                                      type="text"
                                      className="sm-pay-input sm-pay-input--mono"
                                      placeholder="Default sama dengan Merchant ID"
                                      value={bcaForm.partnerId}
                                      onChange={(e) => setBcaForm((p) => ({ ...p, partnerId: e.target.value }))}
                                    />
                                  </div>

                                  <div className="sm-pay-field">
                                    <div className="sm-pay-field__top">
                                      <label htmlFor="bca-channel-id">Channel ID</label>
                                    </div>
                                    <input
                                      id="bca-channel-id"
                                      type="text"
                                      className="sm-pay-input sm-pay-input--mono"
                                      placeholder="95251"
                                      value={bcaForm.channelId}
                                      onChange={(e) => setBcaForm((p) => ({ ...p, channelId: e.target.value }))}
                                    />
                                  </div>

                                  <div className="sm-pay-field">
                                    <div className="sm-pay-field__top">
                                      <label htmlFor="bca-terminal-id">Terminal ID</label>
                                    </div>
                                    <input
                                      id="bca-terminal-id"
                                      type="text"
                                      className="sm-pay-input sm-pay-input--mono"
                                      placeholder="A1234567"
                                      value={bcaForm.terminalId}
                                      onChange={(e) => setBcaForm((p) => ({ ...p, terminalId: e.target.value }))}
                                    />
                                  </div>
                                </div>
                              </div>

                              {/* Group 3: Cryptographic RSA Keys */}
                              <div className="sm-pay-group">
                                <div className="sm-pay-group__head">
                                  <span>03 · Kunci Kriptografi RSA (PEM)</span>
                                </div>
                                <div className="sm-pay-fields">
                                  <div className="sm-pay-field sm-pay-field--full">
                                    <div className="sm-pay-field__top">
                                      <label htmlFor="bca-private-key">
                                        RSA Private Key <em>Wajib · Rahasia</em>
                                      </label>
                                      {paymentGateways?.bcaSnap?.hasPrivateKey && (
                                        <span className="sm-pay-inline-badge">
                                          <span>✓ {paymentGateways.bcaSnap.privateKeyMask}</span>
                                          {paymentGateways.bcaSnap.source === 'owner_db' && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleClearGatewaySecret(
                                                  'bca_snap',
                                                  'clearPrivateKey',
                                                  'RSA Private Key BCA'
                                                )
                                              }
                                            >
                                              Hapus
                                            </button>
                                          )}
                                        </span>
                                      )}
                                    </div>
                                    <textarea
                                      id="bca-private-key"
                                      rows={3}
                                      className="sm-pay-textarea"
                                      placeholder={
                                        paymentGateways?.bcaSnap?.hasPrivateKey
                                          ? 'Biarkan kosong jika tidak mengganti Private Key'
                                          : '-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----'
                                      }
                                      value={bcaForm.privateKey}
                                      onChange={(e) => setBcaForm((p) => ({ ...p, privateKey: e.target.value }))}
                                    />
                                  </div>

                                  <div className="sm-pay-field sm-pay-field--full">
                                    <div className="sm-pay-field__top">
                                      <label htmlFor="bca-pub-key">
                                        Webhook Public Key BCA <em>Opsional</em>
                                      </label>
                                      {paymentGateways?.bcaSnap?.hasWebhookPublicKey && (
                                        <span className="sm-pay-inline-badge">
                                          <span>✓ {paymentGateways.bcaSnap.webhookPublicKeyMask}</span>
                                          {paymentGateways.bcaSnap.source === 'owner_db' && (
                                            <button
                                              type="button"
                                              onClick={() =>
                                                handleClearGatewaySecret(
                                                  'bca_snap',
                                                  'clearWebhookPublicKey',
                                                  'Webhook Public Key BCA'
                                                )
                                              }
                                            >
                                              Hapus
                                            </button>
                                          )}
                                        </span>
                                      )}
                                    </div>
                                    <textarea
                                      id="bca-pub-key"
                                      rows={2}
                                      className="sm-pay-textarea"
                                      placeholder="-----BEGIN PUBLIC KEY----- (diberikan tim API BCA saat go-live)"
                                      value={bcaForm.webhookPublicKey}
                                      onChange={(e) =>
                                        setBcaForm((p) => ({ ...p, webhookPublicKey: e.target.value }))
                                      }
                                    />
                                  </div>
                                </div>
                              </div>
                            </div>

                            <div className="sm-pay-panel__foot">
                              <span className="sm-pay-foot-note">
                                Private Key &amp; Client Secret dienkripsi AES-256-GCM sebelum disimpan.
                              </span>
                              <button
                                type="submit"
                                className="sm-pay-submit-btn"
                                disabled={savingGateway === 'bca_snap'}
                              >
                                <IconCheck size={15} />
                                <span>{savingGateway === 'bca_snap' ? 'Menyimpan...' : 'Simpan Perubahan'}</span>
                              </button>
                            </div>
                          </form>
                        )}

                        {/* TAB C: STIKER QRIS BCA (EMVCo Dinamis / Cadangan) */}
                        {gwTab === 'static_qris' && (
                          <form className="sm-pay-panel" onSubmit={handleSaveQrisSettings}>
                            <div className="sm-pay-panel__head">
                              <div>
                                <h2>Stiker QRIS BCA · EMVCo Nominal Terkunci</h2>
                                <p>
                                  Pindai foto stiker QRIS merchant Anda untuk mengunci nominal tagihan otomatis per
                                  transaksi.
                                </p>
                              </div>
                              <span className={`sm-inb-dot-pill${savedQrisInfo?.valid ? ' is-on' : ''}`}>
                                <i aria-hidden="true" />
                                {savedQrisInfo?.valid ? `Aktif · ${savedQrisInfo.acquirer}` : 'Belum Diisi'}
                              </span>
                            </div>

                            <div className="sm-pay-panel__body">
                              <div className="sm-adm-qris-slot">
                                <div className="sm-adm-qris-slot__head">
                                  <div>
                                    <strong>QRIS Utama · Cabang Blok M</strong>
                                    <small>Dipakai untuk Blok M (dan Wisma Subud jika QRIS Subud dikosongkan)</small>
                                  </div>
                                  <label className="sm-adm-upload-btn sm-adm-upload-btn--apple">
                                    <IconUpload size={13} />
                                    <span>
                                      {decodingQrSlot === 'blok-m' ? 'Membaca QR...' : 'Scan Foto Stiker QRIS'}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      hidden
                                      onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        e.target.value = '';
                                        handleDecodeQrisPhoto(f, 'blok-m');
                                      }}
                                    />
                                  </label>
                                </div>
                                <textarea
                                  rows={3}
                                  className="sm-pay-textarea"
                                  placeholder="Tempel string QRIS BCA (diawali 000201...) atau unggah foto stiker QRIS"
                                  value={qrisDraftBlokM}
                                  onChange={(e) => setQrisDraftBlokM(e.target.value)}
                                />
                                {qrisBlokMParsed && (
                                  <div className={`sm-adm-qris-valid${qrisBlokMParsed.valid ? ' is-ok' : ' is-err'}`}>
                                    {qrisBlokMParsed.valid ? (
                                      <>
                                        <div className="sm-adm-qris-valid__meta">
                                          <strong>
                                            ✓ QRIS {qrisBlokMParsed.acquirer} Valid · {qrisBlokMParsed.merchantName}
                                          </strong>
                                          <span>
                                            {[
                                              qrisBlokMParsed.merchantCity,
                                              qrisBlokMParsed.nmid ? `NMID ${qrisBlokMParsed.nmid}` : '',
                                            ]
                                              .filter(Boolean)
                                              .join(' · ')}{' '}
                                            · Nominal terkunci otomatis
                                          </span>
                                        </div>
                                        {qrisTestPreview && (
                                          <div className="sm-adm-qris-preview">
                                            <QrCodeSvg
                                              value={qrisTestPreview.payload}
                                              size={80}
                                              darkColor="#111114"
                                              label="Uji scan QRIS Rp 25.000"
                                            />
                                            <span>Uji Rp 25.000</span>
                                          </div>
                                        )}
                                      </>
                                    ) : (
                                      <span>⚠ {qrisBlokMParsed.error}</span>
                                    )}
                                  </div>
                                )}
                              </div>

                              <div className="sm-adm-qris-slot">
                                <div className="sm-adm-qris-slot__head">
                                  <div>
                                    <strong>QRIS Khusus Cabang Wisma Subud (Opsional)</strong>
                                    <small>Kosongkan jika kedua cabang memakai rekening BCA yang sama</small>
                                  </div>
                                  <label className="sm-adm-upload-btn sm-adm-upload-btn--apple">
                                    <IconUpload size={13} />
                                    <span>
                                      {decodingQrSlot === 'subud' ? 'Membaca QR...' : 'Scan Foto QRIS Subud'}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      hidden
                                      onChange={(e) => {
                                        const f = e.target.files?.[0];
                                        e.target.value = '';
                                        handleDecodeQrisPhoto(f, 'subud');
                                      }}
                                    />
                                  </label>
                                </div>
                                <textarea
                                  rows={2}
                                  className="sm-pay-textarea"
                                  placeholder="Opsional — tempel string QRIS BCA Wisma Subud jika berbeda rekening"
                                  value={qrisDraftSubud}
                                  onChange={(e) => setQrisDraftSubud(e.target.value)}
                                />
                                {qrisSubudParsed && (
                                  <div className={`sm-adm-qris-valid${qrisSubudParsed.valid ? ' is-ok' : ' is-err'}`}>
                                    {qrisSubudParsed.valid ? (
                                      <div className="sm-adm-qris-valid__meta">
                                        <strong>
                                          ✓ QRIS {qrisSubudParsed.acquirer} Valid · {qrisSubudParsed.merchantName}
                                        </strong>
                                        <span>Khusus transaksi cabang Wisma Subud</span>
                                      </div>
                                    ) : (
                                      <span>⚠ {qrisSubudParsed.error}</span>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>

                            <div className="sm-pay-panel__foot">
                              {savedQrisInfo?.valid ? (
                                <button
                                  type="button"
                                  className="sm-adm-btn-ghost"
                                  disabled={savingQris}
                                  onClick={handleResetQrisSettings}
                                >
                                  Reset Stiker
                                </button>
                              ) : (
                                <span className="sm-pay-foot-note">
                                  Dana masuk langsung ke rekening BCA tanpa biaya tambahan.
                                </span>
                              )}
                              <button
                                type="submit"
                                className="sm-pay-submit-btn"
                                disabled={
                                  savingQris ||
                                  (Boolean(qrisDraftBlokM.trim()) && !qrisBlokMParsed?.valid) ||
                                  (Boolean(qrisDraftSubud.trim()) && !qrisSubudParsed?.valid)
                                }
                              >
                                <IconCheck size={15} />
                                <span>{savingQris ? 'Menyimpan...' : 'Simpan Stiker QRIS'}</span>
                              </button>
                            </div>
                          </form>
                        )}
                      </div>

                      {/* RIGHT INSPECTOR SIDEBAR (Stripe / Vercel Developer Panel) */}
                      <aside className="sm-pay-aside" aria-label="Status koneksi dan webhook">
                        {gwTab !== 'static_qris' ? (
                          <>
                            {/* Diagnostics Card */}
                            <div className="sm-pay-side-card">
                              <div className="sm-pay-side-card__head">
                                <h3>Status &amp; Diagnostik</h3>
                                <span
                                  className={`sm-inb-dot-pill${
                                    (gwTab === 'midtrans' ? midtransStatus.enabled : bcaSnapStatus.enabled)
                                      ? ' is-on'
                                      : ''
                                  }`}
                                >
                                  <i aria-hidden="true" />
                                  {gwTab === 'midtrans'
                                    ? midtransStatus.enabled
                                      ? 'Terhubung'
                                      : 'Belum Siap'
                                    : bcaSnapStatus.enabled
                                      ? 'Terhubung'
                                      : 'Belum Lengkap'}
                                </span>
                              </div>

                              <dl className="sm-pay-meta-list">
                                <div>
                                  <dt>Lingkungan</dt>
                                  <dd>
                                    {gwTab === 'midtrans'
                                      ? midtransStatus.mode === 'production'
                                        ? 'Production (Live)'
                                        : 'Sandbox'
                                      : bcaSnapStatus.mode === 'production'
                                        ? 'Production (Live)'
                                        : 'Sandbox'}
                                  </dd>
                                </div>
                                <div>
                                  <dt>Sumber Key</dt>
                                  <dd>
                                    {(() => {
                                      const src =
                                        gwTab === 'midtrans'
                                          ? paymentGateways?.midtrans?.source
                                          : paymentGateways?.bcaSnap?.source;
                                      return src === 'owner_db'
                                        ? 'Brankas Owner'
                                        : src === 'env'
                                          ? 'Environment Server'
                                          : 'Belum Diisi';
                                    })()}
                                  </dd>
                                </div>
                                <div>
                                  <dt>Keamanan</dt>
                                  <dd>AES-256-GCM</dd>
                                </div>
                              </dl>

                              <button
                                type="button"
                                className="sm-pay-test-btn"
                                disabled={
                                  testingGateway === gwTab ||
                                  !(gwTab === 'midtrans' ? midtransStatus.enabled : bcaSnapStatus.enabled)
                                }
                                onClick={() => handleTestGateway(gwTab)}
                              >
                                <IconRefresh size={14} />
                                <span>
                                  {testingGateway === gwTab
                                    ? 'Menguji Koneksi...'
                                    : gwTab === 'midtrans'
                                      ? 'Tes Koneksi Midtrans'
                                      : 'Tes Koneksi BCA SNAP'}
                                </span>
                              </button>

                              {gatewayTestResult && gatewayTestResult.provider === gwTab && (
                                <div className={`sm-pay-test-banner${gatewayTestResult.ok ? ' is-ok' : ' is-err'}`}>
                                  <strong>{gatewayTestResult.ok ? '✓ Koneksi Valid' : '⚠ Koneksi Gagal'}</strong>
                                  <span>{gatewayTestResult.message}</span>
                                </div>
                              )}
                            </div>

                            {/* Webhook Endpoint Card */}
                            <div className="sm-pay-side-card">
                              <div className="sm-pay-side-card__head">
                                <h3>Webhook Callback URL</h3>
                              </div>
                              <p className="sm-pay-side-desc">
                                {gwTab === 'midtrans'
                                  ? 'Tempel URL berikut pada Midtrans Dashboard → Settings → Payment Notification URL.'
                                  : 'Daftarkan URL callback ini ke tim API BCA agar status lunas tercatat otomatis.'}
                              </p>
                              <div className="sm-pay-code-block">
                                <code>{`${originUrl}${activeWebhookPath}`}</code>
                              </div>
                              <button
                                type="button"
                                className="sm-pay-copy-btn"
                                onClick={() => handleCopyWebhookUrl(activeWebhookPath)}
                              >
                                Salin Webhook URL
                              </button>
                            </div>

                            {/* Concise 3-Step Guide */}
                            <div className="sm-pay-side-card">
                              <div className="sm-pay-side-card__head">
                                <h3>Langkah Aktivasi</h3>
                              </div>
                              {gwTab === 'midtrans' ? (
                                <ol className="sm-pay-steps">
                                  <li>
                                    Buka <strong>dashboard.midtrans.com</strong> → <strong>Settings → Access Keys</strong>{' '}
                                    → salin <strong>Server Key</strong>.
                                  </li>
                                  <li>
                                    Tempel pada kolom di samping, klik <strong>Simpan Perubahan</strong>, lalu{' '}
                                    <strong>Tes Koneksi</strong>.
                                  </li>
                                  <li>
                                    Pasang <strong>Webhook Callback URL</strong> di atas pada pengaturan notifikasi
                                    Midtrans.
                                  </li>
                                </ol>
                              ) : (
                                <ol className="sm-pay-steps">
                                  <li>
                                    Aktifkan layanan <strong>SNAP BI · QRIS MPM</strong> pada akun bisnis BCA Anda.
                                  </li>
                                  <li>
                                    Masukkan <strong>Client ID</strong>, <strong>Secret</strong>,{' '}
                                    <strong>Merchant ID</strong>, dan <strong>RSA Private Key</strong>.
                                  </li>
                                  <li>
                                    Klik <strong>Simpan Perubahan</strong> lalu verifikasi token melalui{' '}
                                    <strong>Tes Koneksi BCA SNAP</strong>.
                                  </li>
                                </ol>
                              )}
                            </div>
                          </>
                        ) : (
                          <div className="sm-pay-side-card">
                            <div className="sm-pay-side-card__head">
                              <h3>Cara Kerja Stiker QRIS</h3>
                            </div>
                            <ol className="sm-pay-steps">
                              <li>
                                Unggah foto stiker QRIS merchant BCA — sistem membaca data EMVCo secara otomatis.
                              </li>
                              <li>
                                Setiap transaksi di <code>/kasir</code> &amp; <code>/order</code> otomatis mengunci
                                nominal tagihan persis sesuai struk.
                              </li>
                              <li>
                                Dana langsung masuk rekening BCA merchant; kasir cukup konfirmasi 1 klik saat
                                notifikasi uang masuk berbunyi.
                              </li>
                            </ol>
                          </div>
                        )}
                      </aside>
                    </div>
                  </section>
                );
              })()}

              {/* TAB POS 5: KELOLA AKUN STAF & KASIR (OWNER) */}
              {activeTab === 'staff' && isOwner && (
                <PosUsersView embedded currentUserId={currentUser.id} />
              )}

              {/* TAB 2: EDIT KONTEN LANDING PAGE */}
              {activeTab === 'landing' && landingDraft && (
                <form className="sm-adm-section" onSubmit={handleSaveLanding}>
                  <header className="sm-adm-head">
                    <div>
                      <p className="sm-adm-eyebrow">Live CMS Editor</p>
                      <h1>Konten Landing Page</h1>
                      <p className="sm-adm-head__desc">
                        Atur teks utama, gambar hero, pita berjalan, dan banner promosi di halaman depan.
                      </p>
                    </div>
                    <div className="sm-adm-head__actions">
                      <button type="submit" className="sm-adm-btn-primary" disabled={saving}>
                        <IconCheck size={15} />
                        <span>{saving ? 'Menyimpan...' : 'Simpan & Publikasikan'}</span>
                      </button>
                    </div>
                  </header>

                  <div className="sm-adm-card">
                    <div className="sm-adm-card__header">
                      <div className="sm-adm-card__title-wrap">
                        <span className="sm-adm-card__num">01</span>
                        <div>
                          <h2>Bagian Hero Utama</h2>
                          <p className="sm-adm-card__sub">Visual pertama, headline utama, tombol CTA, dan 3 statistik sorotan.</p>
                        </div>
                      </div>
                    </div>

                    <div className="sm-adm-photo-row">
                      <img
                        src={landingDraft.hero.image || '/images/semampire-trailer-cutout.png'}
                        alt={landingDraft.hero.imageAlt || 'Hero Visual Semampire'}
                        className="sm-adm-photo-preview sm-adm-photo-preview--contain"
                      />
                      <div className="sm-adm-photo-controls">
                        <label className="sm-adm-upload-btn">
                          <IconUpload size={14} />
                          <span>
                            {uploadingKey === 'landing-hero' ? 'Mengupload...' : 'Ganti Visual Hero'}
                          </span>
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp"
                            hidden
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              handleUploadFile(file, 'landing-hero', (url) =>
                                setLandingDraft((d) => ({
                                  ...d,
                                  hero: { ...d.hero, image: url },
                                }))
                              );
                            }}
                          />
                        </label>
                        <small>PNG transparan / WebP / JPG maks 5 MB (tampil di panggung 3D Hero)</small>
                      </div>
                    </div>

                    <div className="sm-adm-grid-2">
                      <label className="sm-adm-field">
                        <span>Eyebrow Badge</span>
                        <input
                          type="text"
                          value={landingDraft.hero.eyebrow || ''}
                          onChange={(e) =>
                            setLandingDraft((d) => ({
                              ...d,
                              hero: { ...d.hero, eyebrow: e.target.value },
                            }))
                          }
                        />
                      </label>
                      <label className="sm-adm-field">
                        <span>Judul Hero</span>
                        <input
                          type="text"
                          value={landingDraft.hero.title || ''}
                          onChange={(e) =>
                            setLandingDraft((d) => ({
                              ...d,
                              hero: { ...d.hero, title: e.target.value },
                            }))
                          }
                        />
                      </label>
                    </div>

                    <label className="sm-adm-field">
                      <span>Subjudul / Deskripsi Hero</span>
                      <textarea
                        rows={3}
                        value={landingDraft.hero.subtitle || ''}
                        onChange={(e) =>
                          setLandingDraft((d) => ({
                            ...d,
                            hero: { ...d.hero, subtitle: e.target.value },
                          }))
                        }
                      />
                    </label>

                    <div className="sm-adm-grid-2">
                      <label className="sm-adm-field">
                        <span>Label Tombol Utama</span>
                        <input
                          type="text"
                          value={landingDraft.hero.primaryCtaLabel || ''}
                          onChange={(e) =>
                            setLandingDraft((d) => ({
                              ...d,
                              hero: { ...d.hero, primaryCtaLabel: e.target.value },
                            }))
                          }
                        />
                      </label>
                      <label className="sm-adm-field">
                        <span>Label Tombol Kedua</span>
                        <input
                          type="text"
                          value={landingDraft.hero.secondaryCtaLabel || ''}
                          onChange={(e) =>
                            setLandingDraft((d) => ({
                              ...d,
                              hero: { ...d.hero, secondaryCtaLabel: e.target.value },
                            }))
                          }
                        />
                      </label>
                    </div>

                    <div className="sm-adm-subhead">Statistik Hero (3 Kolom)</div>
                    <div className="sm-adm-grid-3">
                      {(landingDraft.hero.stats || []).map((st, idx) => (
                        <div key={idx} className="sm-adm-mini-box">
                          <label className="sm-adm-field">
                            <span>Angka / Nilai #{idx + 1}</span>
                            <input
                              type="text"
                              value={st.value || ''}
                              onChange={(e) => {
                                const next = [...landingDraft.hero.stats];
                                next[idx] = { ...next[idx], value: e.target.value };
                                setLandingDraft((d) => ({ ...d, hero: { ...d.hero, stats: next } }));
                              }}
                            />
                          </label>
                          <label className="sm-adm-field">
                            <span>Keterangan</span>
                            <input
                              type="text"
                              value={st.label || ''}
                              onChange={(e) => {
                                const next = [...landingDraft.hero.stats];
                                next[idx] = { ...next[idx], label: e.target.value };
                                setLandingDraft((d) => ({ ...d, hero: { ...d.hero, stats: next } }));
                              }}
                            />
                          </label>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="sm-adm-card">
                    <div className="sm-adm-card__header">
                      <div className="sm-adm-card__title-wrap">
                        <span className="sm-adm-card__num">02</span>
                        <div>
                          <h2>Pita Ticker Berjalan</h2>
                          <p className="sm-adm-card__sub">Teks sorotan bergulir otomatis di pita oranye bawah Hero.</p>
                        </div>
                      </div>
                    </div>
                    <label className="sm-adm-field">
                      <span>1 baris = 1 item sorotan</span>
                      <textarea
                        rows={5}
                        value={(landingDraft.tickerItems || []).join('\n')}
                        onChange={(e) =>
                          setLandingDraft((d) => ({
                            ...d,
                            tickerItems: e.target.value
                              .split('\n')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          }))
                        }
                      />
                    </label>
                  </div>

                  <div className="sm-adm-card">
                    <div className="sm-adm-card__header">
                      <div className="sm-adm-card__title-wrap">
                        <span className="sm-adm-card__num">03</span>
                        <div>
                          <h2>Banner Semampire Experience &amp; Event</h2>
                          <p className="sm-adm-card__sub">Blok ajakan booking pop-up trailer dan gathering di bagian bawah beranda.</p>
                        </div>
                      </div>
                    </div>
                    <div className="sm-adm-grid-2">
                      <label className="sm-adm-field">
                        <span>Eyebrow</span>
                        <input
                          type="text"
                          value={landingDraft.experience?.eyebrow || ''}
                          onChange={(e) =>
                            setLandingDraft((d) => ({
                              ...d,
                              experience: { ...d.experience, eyebrow: e.target.value },
                            }))
                          }
                        />
                      </label>
                      <label className="sm-adm-field">
                        <span>Label Tombol Booking</span>
                        <input
                          type="text"
                          value={landingDraft.experience?.ctaLabel || ''}
                          onChange={(e) =>
                            setLandingDraft((d) => ({
                              ...d,
                              experience: { ...d.experience, ctaLabel: e.target.value },
                            }))
                          }
                        />
                      </label>
                    </div>
                    <label className="sm-adm-field">
                      <span>Judul Banner</span>
                      <input
                        type="text"
                        value={landingDraft.experience?.title || ''}
                        onChange={(e) =>
                          setLandingDraft((d) => ({
                            ...d,
                            experience: { ...d.experience, title: e.target.value },
                          }))
                        }
                      />
                    </label>
                    <label className="sm-adm-field">
                      <span>Deskripsi Banner</span>
                      <textarea
                        rows={3}
                        value={landingDraft.experience?.desc || ''}
                        onChange={(e) =>
                          setLandingDraft((d) => ({
                            ...d,
                            experience: { ...d.experience, desc: e.target.value },
                          }))
                        }
                      />
                    </label>
                  </div>
                </form>
              )}

              {/* TAB 3: KELOLA MENU & UPLOAD FOTO */}
              {activeTab === 'menu' && (
                <section className="sm-adm-section">
                  <header className="sm-adm-head">
                    <div>
                      <p className="sm-adm-eyebrow">Manajemen Kasir &amp; POS · Sinkron Website &amp; QR Meja</p>
                      <h1>Kelola Menu, Resep &amp; Foto</h1>
                      <p className="sm-adm-head__desc">
                        Tambah menu baru, atur harga jual &amp; stok, atau ganti foto produk langsung dari satu tempat.
                      </p>
                    </div>
                    <div className="sm-adm-head__actions">
                      <button type="button" className="sm-adm-btn-primary" onClick={openCreateProduct}>
                        <IconPlus size={16} /> Tambah Menu Baru
                      </button>
                    </div>
                  </header>

                  <div className="sm-adm-toolbar">
                    <div className="sm-adm-search">
                      <IconSearch size={16} />
                      <input
                        type="search"
                        placeholder="Cari nama menu..."
                        aria-label="Cari nama menu"
                        value={menuQuery}
                        onChange={(e) => setMenuQuery(e.target.value)}
                      />
                    </div>
                    <div className="sm-adm-filter-bar">
                      {['all', 'coffee', 'non-coffee', 'pastry'].map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={`sm-adm-chip${menuCat === c ? ' sm-adm-chip--active' : ''}`}
                          onClick={() => setMenuCat(c)}
                        >
                          {CATEGORY_LABELS[c]}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="sm-adm-menu-grid">
                    {filteredProducts.map((p) => (
                      <article
                        key={p.product_id}
                        className={`sm-adm-menu-card${!p.is_available ? ' sm-adm-menu-card--off' : ''}`}
                      >
                        <div className="sm-adm-menu-card__media">
                          <ProductThumb
                            src={p.image_url || '/images/menu-kopi-susu.jpg'}
                            alt={p.name}
                            className="sm-adm-menu-card__img"
                          />
                          <span className={`sm-adm-avail${p.is_available ? '' : ' sm-adm-avail--off'}`}>
                            {p.is_available ? 'Aktif' : 'Nonaktif'}
                          </span>
                        </div>
                        <div className="sm-adm-menu-card__body">
                          <span className="sm-adm-menu-card__cat">
                            {CATEGORY_LABELS[p.category_slug] || p.category_slug}
                          </span>
                          <h3>{p.name}</h3>
                          <p className="sm-adm-menu-card__price">
                            <strong>{formatIDR(p.price)}</strong>
                            {isOwner && p.hpp !== undefined && (
                              <small>
                                HPP {formatIDR(p.hpp)}
                                {p.hpp_mode === 'recipe' && p.recipe_count > 0 ? ' · Resep' : ''}
                              </small>
                            )}
                            {!isOwner && p.recipe_count > 0 && (
                              <small>{p.recipe_count} bahan resep</small>
                            )}
                          </p>
                          {p.description && <p className="sm-adm-menu-card__desc">{p.description}</p>}
                          <div className="sm-adm-menu-card__actions">
                            <button
                              type="button"
                              className="sm-adm-btn-ghost"
                              onClick={() => openEditProduct(p)}
                            >
                              <IconEdit size={14} /> Edit &amp; Foto
                            </button>
                            <button
                              type="button"
                              className="sm-adm-icon-del"
                              aria-label={`Hapus ${p.name}`}
                              onClick={() => handleDeleteProduct(p)}
                            >
                              <IconTrash size={15} />
                            </button>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                </section>
              )}

              {/* TAB 4: KELOLA LOKASI & JAM BUKA */}
              {activeTab === 'outlets' && (
                <form className="sm-adm-section" onSubmit={handleSaveOutlets}>
                  <header className="sm-adm-head">
                    <div>
                      <p className="sm-adm-eyebrow">Blok M, Wisma Subud &amp; Cabang Baru</p>
                      <h1>Kelola Lokasi &amp; Jam Buka</h1>
                      <p className="sm-adm-head__desc">
                        Perbarui jam operasional, foto tempat, alamat, dan tautan Google Maps setiap spot Semampire.
                      </p>
                    </div>
                    <div className="sm-adm-head__actions">
                      <button
                        type="button"
                        className="sm-adm-btn-ghost"
                        onClick={() =>
                          setOutletsDraft((prev) => [
                            ...prev,
                            {
                              id: `cabang-${Date.now().toString(36)}`,
                              slug: `semampire-cabang-${prev.length + 1}`,
                              name: `Semampire Cabang ${prev.length + 1}`,
                              badge: 'Coffee Space',
                              handle: '@semampire',
                              instagram: 'https://www.instagram.com/semampire/',
                              address: 'Jakarta Selatan',
                              hours: 'Setiap hari · 08.00 – 22.00 WIB',
                              vibe: 'Ruang ngopi santai Semampire.',
                              image: '/images/outlet-subud.jpg',
                              mapQuery: 'https://www.google.com/maps/search/?api=1&query=Semampire+Jakarta+Selatan',
                              mapEmbedUrl: 'https://www.google.com/maps?q=Jakarta+Selatan&hl=id&z=15&output=embed',
                              highlights: ['Kopi segar diracik langsung'],
                            },
                          ])
                        }
                      >
                        <IconPlus size={15} /> Tambah Cabang
                      </button>
                      <button type="submit" className="sm-adm-btn-primary" disabled={saving}>
                        <IconCheck size={15} /> {saving ? 'Menyimpan...' : 'Simpan Lokasi'}
                      </button>
                    </div>
                  </header>

                  {outletsDraft.map((outlet, idx) => (
                    <div key={outlet.id || idx} className="sm-adm-card">
                      <div className="sm-adm-card__header">
                        <div className="sm-adm-card__title-wrap">
                          <span className="sm-adm-card__num">0{idx + 1}</span>
                          <div>
                            <h2>{outlet.name || 'Lokasi Baru'}</h2>
                            <p className="sm-adm-card__sub">{outlet.hours || 'Atur jadwal & peta lokasi'}</p>
                          </div>
                        </div>
                        {outletsDraft.length > 1 && (
                          <button
                            type="button"
                            className="sm-adm-icon-del"
                            aria-label={`Hapus lokasi ${outlet.name || idx + 1}`}
                            onClick={async () => {
                              const ok = await confirm({
                                title: `Hapus lokasi "${outlet.name || `Outlet ${idx + 1}`}"?`,
                                message: 'Lokasi akan dihapus dari daftar draft. Klik Simpan Lokasi untuk mempublikasikan.',
                                confirmLabel: 'Hapus Lokasi',
                                tone: 'danger',
                              });
                              if (!ok) return;
                              setOutletsDraft((prev) => prev.filter((_, i) => i !== idx));
                              showToast('Lokasi dihapus dari draft.', 'Klik "Simpan Lokasi" untuk menerapkan.');
                            }}
                          >
                            <IconTrash size={15} />
                          </button>
                        )}
                      </div>

                      <div className="sm-adm-photo-row">
                        <img
                          src={outlet.image || '/images/outlet-subud.jpg'}
                          alt={outlet.name}
                          className="sm-adm-photo-preview"
                        />
                        <div className="sm-adm-photo-controls">
                          <label className="sm-adm-upload-btn">
                            <IconUpload size={14} />
                            <span>
                              {uploadingKey === `outlet-${idx}` ? 'Mengupload...' : 'Upload Foto Lokasi'}
                            </span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              hidden
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                handleUploadFile(file, `outlet-${idx}`, (url) => {
                                  setOutletsDraft((prev) =>
                                    prev.map((o, i) => (i === idx ? { ...o, image: url } : o))
                                  );
                                });
                              }}
                            />
                          </label>
                          <small>JPG / PNG / WebP maks 5 MB</small>
                        </div>
                      </div>

                      <div className="sm-adm-grid-2">
                        <label className="sm-adm-field">
                          <span>Nama Spot</span>
                          <input
                            type="text"
                            value={outlet.name || ''}
                            onChange={(e) =>
                              setOutletsDraft((prev) =>
                                prev.map((o, i) => (i === idx ? { ...o, name: e.target.value } : o))
                              )
                            }
                          />
                        </label>
                        <label className="sm-adm-field">
                          <span>Badge Konsep</span>
                          <input
                            type="text"
                            value={outlet.badge || ''}
                            onChange={(e) =>
                              setOutletsDraft((prev) =>
                                prev.map((o, i) => (i === idx ? { ...o, badge: e.target.value } : o))
                              )
                            }
                          />
                        </label>
                        <label className="sm-adm-field">
                          <span>Jam Operasional</span>
                          <input
                            type="text"
                            value={outlet.hours || ''}
                            onChange={(e) =>
                              setOutletsDraft((prev) =>
                                prev.map((o, i) => (i === idx ? { ...o, hours: e.target.value } : o))
                              )
                            }
                          />
                        </label>
                        <label className="sm-adm-field">
                          <span>Handle Instagram</span>
                          <input
                            type="text"
                            value={outlet.handle || ''}
                            onChange={(e) =>
                              setOutletsDraft((prev) =>
                                prev.map((o, i) => (i === idx ? { ...o, handle: e.target.value } : o))
                              )
                            }
                          />
                        </label>
                      </div>

                      <label className="sm-adm-field">
                        <span>Alamat Lengkap</span>
                        <input
                          type="text"
                          value={outlet.address || ''}
                          onChange={(e) =>
                            setOutletsDraft((prev) =>
                              prev.map((o, i) => (i === idx ? { ...o, address: e.target.value } : o))
                            )
                          }
                        />
                      </label>

                      <label className="sm-adm-field">
                        <span>Deskripsi Suasana (Vibe)</span>
                        <textarea
                          rows={2}
                          value={outlet.vibe || ''}
                          onChange={(e) =>
                            setOutletsDraft((prev) =>
                              prev.map((o, i) => (i === idx ? { ...o, vibe: e.target.value } : o))
                            )
                          }
                        />
                      </label>

                      <div className="sm-adm-grid-2">
                        <label className="sm-adm-field">
                          <span>Link Google Maps (Rute)</span>
                          <input
                            type="url"
                            value={outlet.mapQuery || ''}
                            onChange={(e) =>
                              setOutletsDraft((prev) =>
                                prev.map((o, i) => (i === idx ? { ...o, mapQuery: e.target.value } : o))
                              )
                            }
                          />
                        </label>
                        <label className="sm-adm-field">
                          <span>URL Embed Google Maps</span>
                          <input
                            type="url"
                            value={outlet.mapEmbedUrl || ''}
                            onChange={(e) =>
                              setOutletsDraft((prev) =>
                                prev.map((o, i) => (i === idx ? { ...o, mapEmbedUrl: e.target.value } : o))
                              )
                            }
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </form>
              )}

              {/* TAB 5: KELOLA JOURNAL / CERITA */}
              {activeTab === 'journal' && (
                <form className="sm-adm-section" onSubmit={handleSaveJournal}>
                  <header className="sm-adm-head">
                    <div>
                      <p className="sm-adm-eyebrow">Editorial &amp; Cerita di Balik Gelas</p>
                      <h1>Kelola Journal &amp; Artikel</h1>
                      <p className="sm-adm-head__desc">
                        Publikasikan cerita racikan, kolaborasi pop-up, dan berita terbaru Semampire.
                      </p>
                    </div>
                    <div className="sm-adm-head__actions">
                      <button
                        type="button"
                        className="sm-adm-btn-ghost"
                        onClick={() =>
                          setJournalDraft((prev) => [
                            {
                              id: Date.now(),
                              slug: `cerita-${Date.now().toString(36)}`,
                              title: 'Cerita Baru Semampire',
                              date: new Date().toISOString().slice(0, 10),
                              dateFormatted: new Intl.DateTimeFormat('id-ID', {
                                day: '2-digit',
                                month: 'short',
                                year: 'numeric',
                              }).format(new Date()),
                              excerpt: 'Ringkasan cerita terbaru dari slow bar Semampire.',
                              featuredImage: '/images/menu-kopi-susu.jpg',
                              paragraphs: ['Tulis isi cerita lengkap di sini...'],
                            },
                            ...prev,
                          ])
                        }
                      >
                        <IconPlus size={15} /> Tambah Cerita
                      </button>
                      <button type="submit" className="sm-adm-btn-primary" disabled={saving}>
                        <IconCheck size={15} /> {saving ? 'Menyimpan...' : 'Simpan Journal'}
                      </button>
                    </div>
                  </header>

                  {journalDraft.map((art, idx) => (
                    <div key={art.id || idx} className="sm-adm-card">
                      <div className="sm-adm-card__header">
                        <div className="sm-adm-card__title-wrap">
                          <span className="sm-adm-card__num">0{idx + 1}</span>
                          <div>
                            <h2>{art.title || 'Cerita Tanpa Judul'}</h2>
                            <p className="sm-adm-card__sub">{art.dateFormatted || 'Draft artikel'}</p>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="sm-adm-icon-del"
                          aria-label={`Hapus cerita ${art.title || idx + 1}`}
                          onClick={async () => {
                            const ok = await confirm({
                              title: `Hapus cerita "${art.title || 'Tanpa Judul'}"?`,
                              message: 'Artikel akan dihapus dari daftar draft. Klik Simpan Journal untuk mempublikasikan.',
                              confirmLabel: 'Hapus Cerita',
                              tone: 'danger',
                            });
                            if (!ok) return;
                            setJournalDraft((prev) => prev.filter((_, i) => i !== idx));
                            showToast('Cerita dihapus dari draft.', 'Klik "Simpan Journal" untuk menerapkan.');
                          }}
                        >
                          <IconTrash size={15} />
                        </button>
                      </div>

                      <div className="sm-adm-photo-row">
                        <img
                          src={art.featuredImage || '/images/menu-mont-blanc.jpg'}
                          alt={art.title}
                          className="sm-adm-photo-preview"
                        />
                        <div className="sm-adm-photo-controls">
                          <label className="sm-adm-upload-btn">
                            <IconUpload size={14} />
                            <span>
                              {uploadingKey === `journal-${idx}` ? 'Mengupload...' : 'Upload Foto Cover'}
                            </span>
                            <input
                              type="file"
                              accept="image/jpeg,image/png,image/webp"
                              hidden
                              onChange={(e) => {
                                const file = e.target.files?.[0];
                                handleUploadFile(file, `journal-${idx}`, (url) => {
                                  setJournalDraft((prev) =>
                                    prev.map((a, i) => (i === idx ? { ...a, featuredImage: url } : a))
                                  );
                                });
                              }}
                            />
                          </label>
                          <small>Tampil di Landing Page &amp; halaman Cerita</small>
                        </div>
                      </div>

                      <div className="sm-adm-grid-2">
                        <label className="sm-adm-field">
                          <span>Judul Cerita</span>
                          <input
                            type="text"
                            value={art.title || ''}
                            onChange={(e) =>
                              setJournalDraft((prev) =>
                                prev.map((a, i) => (i === idx ? { ...a, title: e.target.value } : a))
                              )
                            }
                          />
                        </label>
                        <label className="sm-adm-field">
                          <span>Tanggal Tampil</span>
                          <input
                            type="text"
                            value={art.dateFormatted || ''}
                            onChange={(e) =>
                              setJournalDraft((prev) =>
                                prev.map((a, i) => (i === idx ? { ...a, dateFormatted: e.target.value } : a))
                              )
                            }
                          />
                        </label>
                      </div>

                      <label className="sm-adm-field">
                        <span>Ringkasan Singkat (Excerpt)</span>
                        <input
                          type="text"
                          value={art.excerpt || ''}
                          onChange={(e) =>
                            setJournalDraft((prev) =>
                              prev.map((a, i) => (i === idx ? { ...a, excerpt: e.target.value } : a))
                            )
                          }
                        />
                      </label>

                      <label className="sm-adm-field">
                        <span>Isi Artikel (pisahkan paragraf dengan baris kosong)</span>
                        <textarea
                          rows={4}
                          value={(art.paragraphs || []).join('\n\n')}
                          onChange={(e) =>
                            setJournalDraft((prev) =>
                              prev.map((a, i) =>
                                i === idx
                                  ? {
                                      ...a,
                                      paragraphs: e.target.value
                                        .split(/\n{2,}/)
                                        .map((s) => s.trim())
                                        .filter(Boolean),
                                    }
                                  : a
                              )
                            )
                          }
                        />
                      </label>
                    </div>
                  ))}
                </form>
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Modal Void / Refund Transaksi */}
      <PosVoidDialog
        order={voidTargetOrder}
        userRole={currentUser.role}
        onClose={() => setVoidTargetOrder(null)}
        onSuccess={(order, type, res) => {
          if (res?.pendingApproval) {
            uiToast.info(
              'Menunggu Persetujuan Owner',
              res.message || `Permintaan ${type === 'refunded' ? 'Refund' : 'Void'} ${order.orderNumber} dikirim ke Owner.`
            );
          } else {
            showToast(
              `${order.orderNumber} berhasil di-${type === 'refunded' ? 'refund' : 'void'}.`
            );
          }
          loadAdminData();
        }}
      />

      {/* Modal Tambah / Edit Menu, Foto & Resep Bahan Baku */}
      <dialog
        ref={productDialogRef}
        className="sm-adm-dialog sm-adm-dialog--menu"
        aria-labelledby="adm-prod-title"
        {...{ closedby: 'any' }}
        onClose={() => setProductModalOpen(false)}
      >
        <form className="sm-adm-dialog__box sm-adm-menu-sheet" onSubmit={handleSaveProduct}>
          <div className="sm-adm-dialog__head sm-adm-menu-sheet__head">
            <div>
              <h1 id="adm-prod-title">
                {productForm.productId ? 'Edit Menu & Resep' : 'Tambah Menu Baru'}
              </h1>
              <p className="sm-adm-menu-sheet__sub">
                Atur katalog, harga jual, dan komposisi bahan baku per porsi.
              </p>
            </div>
            <button
              type="button"
              className="sm-adm-dialog__close"
              aria-label="Tutup modal"
              onClick={() => setProductModalOpen(false)}
            >
              <IconClose size={16} />
            </button>
          </div>

          <div className="sm-adm-menu-sheet__body">
            <div className="sm-adm-photo-card">
              <img
                src={productForm.imageUrl || '/images/menu-kopi-susu.jpg'}
                alt={productForm.name || 'Preview'}
                className="sm-adm-photo-preview"
              />
              <div className="sm-adm-photo-controls">
                <label className="sm-adm-upload-btn sm-adm-upload-btn--apple">
                  <IconUpload size={14} />
                  <span>
                    {uploadingKey === 'product-modal' ? 'Mengupload...' : 'Ganti Foto Produk'}
                  </span>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    hidden
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      handleUploadFile(file, 'product-modal', (url) =>
                        setProductForm((f) => ({ ...f, imageUrl: url }))
                      );
                    }}
                  />
                </label>
                <small>JPG, PNG, atau WebP · Maks. 5 MB</small>
              </div>
            </div>

            <div className="sm-adm-grid-2">
              <label className="sm-adm-field">
                <span>Nama Menu *</span>
                <input
                  type="text"
                  required
                  autoFocus
                  value={productForm.name}
                  onChange={(e) => setProductForm((f) => ({ ...f, name: e.target.value }))}
                />
              </label>
              <label className="sm-adm-field">
                <span>Kategori</span>
                <select
                  className="sm-adm-select-apple"
                  value={productForm.categorySlug}
                  onChange={(e) => setProductForm((f) => ({ ...f, categorySlug: e.target.value }))}
                >
                  <option value="coffee">Coffee</option>
                  <option value="non-coffee">Non Coffee</option>
                  <option value="pastry">Pastry &amp; Paket</option>
                </select>
              </label>
              <label className="sm-adm-field">
                <span>Harga Jual (Rp) *</span>
                <input
                  type="number"
                  min="1000"
                  step="500"
                  required
                  value={productForm.price}
                  onChange={(e) => setProductForm((f) => ({ ...f, price: e.target.value }))}
                />
              </label>
              {isOwner && (
                <div className="sm-adm-field">
                  <div className="sm-adm-hpp-head">
                    <span>HPP / Modal (Rp)</span>
                    <div className="sm-adm-hpp-mode" role="group" aria-label="Mode hitung HPP">
                      <button
                        type="button"
                        className={productForm.hppMode === 'recipe' ? 'is-active' : ''}
                        disabled={(productForm.recipe || []).length === 0}
                        title={
                          (productForm.recipe || []).length === 0
                            ? 'Tambahkan bahan baku di resep terlebih dahulu'
                            : 'Hitung HPP otomatis dari komposisi bahan baku'
                        }
                        onClick={() => setProductForm((f) => ({ ...f, hppMode: 'recipe' }))}
                      >
                        Auto Resep
                      </button>
                      <button
                        type="button"
                        className={productForm.hppMode !== 'recipe' ? 'is-active' : ''}
                        onClick={() =>
                          setProductForm((f) => ({
                            ...f,
                            hppMode: 'manual',
                            hpp: f.hppMode === 'recipe' ? liveRecipeHpp : f.hpp,
                          }))
                        }
                      >
                        Manual
                      </button>
                    </div>
                  </div>
                  <input
                    type="number"
                    min="0"
                    step="100"
                    readOnly={productForm.hppMode === 'recipe' && (productForm.recipe || []).length > 0}
                    value={
                      productForm.hppMode === 'recipe' && (productForm.recipe || []).length > 0
                        ? liveRecipeHpp
                        : productForm.hpp
                    }
                    onChange={(e) =>
                      setProductForm((f) => ({ ...f, hppMode: 'manual', hpp: e.target.value }))
                    }
                  />
                </div>
              )}
            </div>

            {/* Resep / Komposisi Bahan Baku (BOM) — Apple Inset Grouped Card */}
            <fieldset className="sm-adm-recipe-box">
              <div className="sm-adm-recipe-head">
                <div className="sm-adm-recipe-head__text">
                  <legend className="sm-adm-recipe-title">Resep &amp; Bahan Baku</legend>
                  <p className="sm-adm-recipe-sub">
                    Otomatis potong stok tiap porsi terjual
                    {isOwner ? ' · HPP tersinkron otomatis' : ''}
                  </p>
                </div>
                <button
                  type="button"
                  className="sm-adm-recipe-add"
                  disabled={ingredientsList.length === 0}
                  onClick={handleAddRecipeRow}
                >
                  <IconPlus size={13} /> Tambah Bahan
                </button>
              </div>

              {recipeLoading ? (
                <div className="sm-adm-recipe-card">
                  <p className="sm-adm-recipe-empty">Memuat resep bahan baku...</p>
                </div>
              ) : (productForm.recipe || []).length === 0 ? (
                <div className="sm-adm-recipe-card">
                  <p className="sm-adm-recipe-empty">
                    {ingredientsList.length === 0
                      ? 'Belum ada daftar bahan baku. Tambahkan bahan di menu Stok Bahan & Porsi terlebih dahulu.'
                      : 'Belum ada komposisi bahan baku. Klik "+ Tambah Bahan" untuk mengatur takaran per porsi.'}
                  </p>
                </div>
              ) : (
                <div className="sm-adm-recipe-card">
                  <div
                    className={`sm-adm-recipe-cols${isOwner ? ' sm-adm-recipe-cols--owner' : ''}`}
                    aria-hidden="true"
                  >
                    <span>Bahan Baku</span>
                    <span>Takaran</span>
                    {isOwner && <span className="is-right">Modal</span>}
                    <span />
                  </div>

                  <div className="sm-adm-recipe-list">
                    {(productForm.recipe || []).map((row, idx) => {
                      const ing = ingredientById.get(Number(row.ingredientId));
                      const qtyNum = Number(row.qty) || 0;
                      const lineCost = isOwner && ing ? Math.round(qtyNum * Number(ing.unit_cost || 0)) : 0;
                      return (
                        <div
                          key={`${row.ingredientId}-${idx}`}
                          className={`sm-adm-recipe-row${isOwner ? ' sm-adm-recipe-row--owner' : ''}`}
                        >
                          <select
                            className="sm-adm-select-apple sm-adm-recipe-select"
                            aria-label={`Pilih bahan baku baris ${idx + 1}`}
                            value={row.ingredientId}
                            onChange={(e) =>
                              handleUpdateRecipeRow(idx, { ingredientId: Number(e.target.value) })
                            }
                          >
                            {ingredientsList.map((opt) => (
                              <option key={opt.id} value={opt.id}>
                                {opt.name}
                                {isOwner ? ` · ${formatIDR(opt.unit_cost || 0)}/${opt.unit}` : ` (${opt.unit})`}
                              </option>
                            ))}
                          </select>

                          <div className="sm-adm-recipe-qty">
                            <input
                              type="number"
                              inputMode="decimal"
                              min="0.1"
                              step="any"
                              required
                              aria-label={`Takaran ${ing?.name || 'bahan'}`}
                              value={row.qty}
                              onChange={(e) => handleUpdateRecipeRow(idx, { qty: e.target.value })}
                            />
                            <span>{ing?.unit || 'unit'}</span>
                          </div>

                          {isOwner && (
                            <span className="sm-adm-recipe-cost cw-pos-tabular">
                              {formatIDR(lineCost)}
                            </span>
                          )}

                          <button
                            type="button"
                            className="sm-adm-recipe-del"
                            aria-label={`Hapus bahan ${ing?.name || idx + 1}`}
                            onClick={() => handleRemoveRecipeRow(idx)}
                          >
                            <IconTrash size={14} />
                          </button>
                        </div>
                      );
                    })}
                  </div>

                  <div className="sm-adm-recipe-foot">
                    <span className="sm-adm-recipe-count">
                      {(productForm.recipe || []).length} bahan terhubung
                    </span>
                    {isOwner && (() => {
                      const sellPrice = Number(productForm.price) || 0;
                      const grossProfit = sellPrice - effectiveModalHpp;
                      const marginPct = sellPrice > 0 ? Math.round((grossProfit / sellPrice) * 100) : 0;
                      return (
                        <div className="sm-adm-recipe-foot__sum">
                          <span className="sm-adm-recipe-metric">
                            <span>HPP Resep</span>
                            <strong className="cw-pos-tabular">{formatIDR(liveRecipeHpp)}</strong>
                          </span>
                          {sellPrice > 0 && (
                            <>
                              <span className="sm-adm-recipe-sep" aria-hidden="true" />
                              <span className="sm-adm-recipe-metric">
                                <span>Laba</span>
                                <strong className="cw-pos-tabular">{formatIDR(grossProfit)}</strong>
                              </span>
                              <span
                                className={`sm-adm-margin-pill${grossProfit < 0 ? ' is-neg' : ''}`}
                              >
                                {marginPct}%
                              </span>
                            </>
                          )}
                          {productForm.hppMode !== 'recipe' && (
                            <button
                              type="button"
                              className="sm-adm-recipe-apply"
                              onClick={() =>
                                setProductForm((f) => ({
                                  ...f,
                                  hppMode: 'recipe',
                                  hpp: liveRecipeHpp,
                                }))
                              }
                            >
                              Pakai Resep
                            </button>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              )}

              {isOwner && (productForm.recipe || []).length === 0 && Number(productForm.price) > 0 && (
                <div className="sm-adm-manual-margin">
                  <span>Estimasi laba kotor (HPP manual)</span>
                  <div className="sm-adm-recipe-foot__sum">
                    <strong className="cw-pos-tabular">
                      {formatIDR(Number(productForm.price) - effectiveModalHpp)}
                    </strong>
                    <span
                      className={`sm-adm-margin-pill${Number(productForm.price) - effectiveModalHpp < 0 ? ' is-neg' : ''}`}
                    >
                      {Math.round(((Number(productForm.price) - effectiveModalHpp) / Number(productForm.price)) * 100)}%
                    </span>
                  </div>
                </div>
              )}
            </fieldset>

            <div className="sm-adm-grid-2 sm-adm-stock-row">
              <label className="sm-adm-field">
                <span>Stok Porsi (kosong = tak terbatas)</span>
                <input
                  type="number"
                  min="0"
                  placeholder="Tak terbatas"
                  value={productForm.stockQty}
                  onChange={(e) => setProductForm((f) => ({ ...f, stockQty: e.target.value }))}
                />
              </label>
              <label className="sm-adm-switch-card">
                <div className="sm-adm-switch-card__copy">
                  <strong>Tampilkan di Katalog</strong>
                  <small>Aktif di Website &amp; Mesin Kasir</small>
                </div>
                <input
                  type="checkbox"
                  role="switch"
                  className="sm-ios-switch"
                  checked={productForm.isAvailable}
                  onChange={(e) => setProductForm((f) => ({ ...f, isAvailable: e.target.checked }))}
                />
              </label>
            </div>

            <label className="sm-adm-field">
              <span>Deskripsi Singkat Menu</span>
              <textarea
                rows={3}
                value={productForm.description}
                onChange={(e) => setProductForm((f) => ({ ...f, description: e.target.value }))}
                placeholder="cth. Espresso house-blend dengan susu creamy dan gula aren..."
              />
            </label>
          </div>

          <div className="sm-adm-dialog__foot sm-adm-menu-sheet__foot">
            <button
              type="button"
              className="sm-adm-btn-ghost"
              onClick={() => setProductModalOpen(false)}
            >
              Batal
            </button>
            <button type="submit" className="sm-adm-btn-primary" disabled={saving}>
              <IconCheck size={15} />{' '}
              {saving
                ? 'Menyimpan...'
                : productForm.productId && !isOwner
                  ? 'Ajukan Edit ke Owner'
                  : 'Simpan Menu'}
            </button>
          </div>
        </form>
      </dialog>

      {/* Modal Balas Email Inbox CRM */}
      <dialog
        ref={replyDialogRef}
        className="sm-adm-dialog sm-adm-reply-dialog"
        aria-labelledby="adm-reply-title"
        {...{ closedby: 'any' }}
        onClose={() => {
          setReplyModal(null);
          setReplyError('');
        }}
      >
        {replyModal && (() => {
          const templates = buildEmailTemplates(replyModal.inquiry);
          const links = buildEmailLinks(replyModal.to, replyModal.subject, replyModal.body);
          return (
            <form className="sm-adm-dialog__box" onSubmit={handleSendDirectEmail}>
              <div className="sm-adm-dialog__head">
                <div>
                  <h1 id="adm-reply-title">Balas Email Pelanggan</h1>
                  <p className="sm-adm-reply-sub">
                    {replyModal.inquiry.name} · <strong>{replyModal.to}</strong>
                  </p>
                </div>
                <button
                  type="button"
                  className="sm-adm-dialog__close"
                  aria-label="Tutup modal balasan"
                  onClick={() => setReplyModal(null)}
                >
                  <IconClose size={18} />
                </button>
              </div>

              {emailDelivery.configured ? (
                <div className="sm-adm-reply-banner sm-adm-reply-banner--ready">
                  <IconCheck size={14} />
                  <span>
                    Kirim langsung aktif dari <strong>{emailDelivery.sender}</strong> — tanpa buka tab Gmail.
                  </span>
                </div>
              ) : (
                <div className="sm-adm-reply-banner sm-adm-reply-banner--setup">
                  <div>
                    <strong>Aktifkan Kirim Langsung (Tanpa Buka Gmail):</strong> Tambahkan{' '}
                    <code>SMTP_USER</code> (alamat Gmail) &amp; <code>SMTP_PASS</code> (16-digit Gmail App Password) di Vercel Environment Variables lalu Redeploy.
                  </div>
                </div>
              )}

              {replyError && (
                <div className="sm-adm-alert sm-adm-alert--error" role="alert">
                  {replyError}
                </div>
              )}

              <div className="sm-adm-reply-templates">
                <span className="sm-adm-reply-templates__label">Template cepat:</span>
                <div className="sm-adm-reply-templates__pills">
                  {templates.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      className={`sm-adm-chip${replyModal.templateId === tpl.id ? ' sm-adm-chip--active' : ''}`}
                      onClick={() =>
                        setReplyModal((prev) =>
                          prev ? { ...prev, templateId: tpl.id, body: tpl.body } : prev
                        )
                      }
                    >
                      {tpl.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="sm-adm-field">
                <span>Subjek Email</span>
                <input
                  type="text"
                  required
                  value={replyModal.subject}
                  onChange={(e) =>
                    setReplyModal((prev) => (prev ? { ...prev, subject: e.target.value } : prev))
                  }
                />
              </label>

              <label className="sm-adm-field">
                <span>Isi Pesan Balasan</span>
                <textarea
                  rows={7}
                  required
                  value={replyModal.body}
                  onChange={(e) =>
                    setReplyModal((prev) =>
                      prev ? { ...prev, templateId: 'custom', body: e.target.value } : prev
                    )
                  }
                />
              </label>

              {replyModal.inquiry.status === 'new' && (
                <label className="sm-adm-check-field">
                  <input
                    type="checkbox"
                    checked={replyModal.autoMarkInProgress}
                    onChange={(e) =>
                      setReplyModal((prev) =>
                        prev ? { ...prev, autoMarkInProgress: e.target.checked } : prev
                      )
                    }
                  />
                  <span>Otomatis ubah status tiket ke &ldquo;Diproses&rdquo; &amp; catat waktu kirim</span>
                </label>
              )}

              <div className="sm-adm-dialog__foot sm-adm-reply-foot">
                <div className="sm-adm-reply-foot__left">
                  <button
                    type="button"
                    className="sm-adm-btn-ghost"
                    onClick={handleCopyEmailReply}
                  >
                    Salin
                  </button>
                  <a
                    href={links.gmailHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="sm-adm-btn-ghost"
                    onClick={() => handleLaunchEmailReply('Gmail')}
                  >
                    <IconExternalLink size={13} /> Gmail
                  </a>
                  <a
                    href={links.mailtoHref}
                    className="sm-adm-btn-ghost"
                    onClick={() => handleLaunchEmailReply('Aplikasi Mail')}
                  >
                    Mail App
                  </a>
                </div>
                <button
                  type="submit"
                  className="sm-adm-btn-primary"
                  disabled={sendingEmail || !emailDelivery.configured}
                  title={
                    emailDelivery.configured
                      ? 'Kirim email langsung dari server Semampire'
                      : 'Tambahkan SMTP_USER & SMTP_PASS di Vercel untuk mengaktifkan'
                  }
                >
                  <IconEnvelope size={14} />{' '}
                  {sendingEmail
                    ? 'Mengirim...'
                    : emailDelivery.configured
                      ? 'Kirim Email Langsung'
                      : 'Kirim Langsung (Perlu SMTP)'}
                </button>
              </div>
            </form>
          );
        })()}
      </dialog>

      {/* Mobile Native iOS Bottom Tab Bar (visible <= 960px for Owner on phone) */}
      <nav className="sm-adm-tabbar" aria-label="Navigasi cepat mobile">
        <button
          type="button"
          className={`sm-adm-tabbar__btn${activeTab === 'inbox' ? ' is-active' : ''}`}
          onClick={() => selectTab('inbox')}
        >
          <span className="sm-adm-tabbar__icon">
            <IconInbox size={20} />
            {newInqCount > 0 && <em className="sm-adm-tabbar__badge">{newInqCount}</em>}
          </span>
          <span>Ringkasan</span>
        </button>

        <button
          type="button"
          className={`sm-adm-tabbar__btn${activeTab === 'approvals' ? ' is-active' : ''}`}
          onClick={() => selectTab('approvals')}
        >
          <span className="sm-adm-tabbar__icon">
            <IconClock size={20} />
            {pendingApprovalsCount > 0 && (
              <em className="sm-adm-tabbar__badge">{pendingApprovalsCount}</em>
            )}
          </span>
          <span>Setujui</span>
        </button>

        <button
          type="button"
          className={`sm-adm-tabbar__btn${activeTab === 'orders' ? ' is-active' : ''}`}
          onClick={() => selectTab('orders')}
        >
          <span className="sm-adm-tabbar__icon">
            <IconReceipt size={20} />
            {activeOrdersCount > 0 && <em className="sm-adm-tabbar__badge">{activeOrdersCount}</em>}
          </span>
          <span>Transaksi</span>
        </button>

        {isOwner ? (
          <button
            type="button"
            className={`sm-adm-tabbar__btn${activeTab === 'profit' ? ' is-active' : ''}`}
            onClick={() => selectTab('profit')}
          >
            <span className="sm-adm-tabbar__icon">
              <IconTrendingUp size={20} />
            </span>
            <span>Laba BI</span>
          </button>
        ) : (
          <button
            type="button"
            className={`sm-adm-tabbar__btn${activeTab === 'staffTabs' ? ' is-active' : ''}`}
            onClick={() => selectTab('staffTabs')}
          >
            <span className="sm-adm-tabbar__icon">
              <IconUsersOutline size={20} />
              {unpaidStaffTabCount > 0 && (
                <em className="sm-adm-tabbar__badge">{unpaidStaffTabCount}</em>
              )}
            </span>
            <span>Kasbon</span>
          </button>
        )}

        <button
          type="button"
          className={`sm-adm-tabbar__btn${mobileNavOpen ? ' is-active' : ''}`}
          onClick={() => setMobileNavOpen((v) => !v)}
        >
          <span className="sm-adm-tabbar__icon">
            <IconMenu size={20} />
            {(unpaidStaffTabCount > 0 || openShiftsCount > 0) && (
              <em className="sm-adm-tabbar__dot" aria-hidden="true" />
            )}
          </span>
          <span>Menu</span>
        </button>
      </nav>
    </div>
  );
}
