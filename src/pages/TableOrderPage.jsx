import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import '../styles/table-order.css';
import { CustomerPwaModal } from '../components/CustomerPwaModal';
import {
  IconCheck,
  IconClose,
  IconCoffee,
  IconDownload,
  IconLogOut,
  IconMinus,
  IconPlus,
  IconQrCode,
  IconReceipt,
  IconSearch,
  IconTrash,
  IconUsersOutline,
} from '../components/Icons';
import { usePageTitle } from '../components/Layout';
import { ProductThumb } from '../components/ProductThumb';
import { PwaInstallButton } from '../components/PwaInstallButton';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { products } from '../data/products';
import { siteConfig } from '../data/site';
import {
  appendOrder,
  buildQrisPayload,
  CATEGORY_LABELS,
  computeTotals,
  formatIDR,
  generateOrderNumber,
  getDefaultPrice,
  loadOrders,
  loadPriceOverrides,
  loadTables,
  ORDER_STATUS_META,
  resolveBranchQrisStatic,
  subscribePosSync,
} from '../utils/pos';
import { OUTLET_LABELS } from '../utils/modifiers';
import { posApi } from '../utils/posApi';
import { usePwaInstall } from '../utils/pwa';

const CAT_ORDER = ['all', 'coffee', 'non-coffee', 'pastry'];
const MOBILE_CAT_LABELS = {
  all: 'Semua',
  coffee: 'Coffee',
  'non-coffee': 'Non Coffee',
  pastry: 'Pastry',
};
const QUICK_NOTES_DRINK = ['Less Ice', 'Less Sugar', 'Normal Ice', 'No Sugar', 'Hot'];
const QUICK_NOTES_PASTRY = ['Hangatkan', 'Potong Dua', 'Bungkus Terpisah', 'Tanpa Alat Makan'];
const STATUS_STEPS = ['new', 'preparing', 'ready', 'completed'];
const GUEST_ORDER_IDS_KEY = 'sm_guest_order_ids_v1';
const ORDER_CATALOG_CACHE_KEY = 'sm_order_catalog_cache_v1';

function readCachedCatalog() {
  try {
    const raw = localStorage.getItem(ORDER_CATALOG_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeCachedCatalog(productsArr, tablesArr, featuresObj) {
  try {
    localStorage.setItem(
      ORDER_CATALOG_CACHE_KEY,
      JSON.stringify({
        products: productsArr,
        tables: tablesArr,
        features: featuresObj || null,
        ts: Date.now(),
      })
    );
  } catch {
    // ignore storage quota errors
  }
}

function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ord-${crypto.randomUUID()}`;
  }
  return `ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function readGuestOrderIds() {
  try {
    const raw = localStorage.getItem(GUEST_ORDER_IDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string' && x).slice(0, 30) : [];
  } catch {
    return [];
  }
}

function rememberGuestOrderId(id) {
  if (!id) return;
  try {
    const next = [String(id), ...readGuestOrderIds().filter((x) => x !== String(id))].slice(0, 30);
    localStorage.setItem(GUEST_ORDER_IDS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
}

function formatOrderTime(iso) {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function formatCountdown(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/**
 * Native iOS-style swipe-down-to-dismiss gesture for bottom-sheet modals.
 * Uses Pointer Capture on the sheet grabber/header handle + velocity/distance threshold.
 */
function useSheetSwipeDismiss({ boxRef, onDismiss, disabled = false }) {
  const dragRef = useRef({
    active: false,
    pointerId: null,
    startY: 0,
    startTime: 0,
    lastDy: 0,
    moved: false,
  });

  const resetBox = useCallback(() => {
    const box = boxRef.current;
    if (!box) return;
    box.style.transition = '';
    box.style.transform = '';
    box.classList.remove('cw-to-dialog__box--dragging');
  }, [boxRef]);

  const onPointerDown = useCallback(
    (e) => {
      if (disabled) return;
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      const hitControl = e.target.closest('button:not(.cw-to-sheet-grabber-btn), input, textarea, select, a');
      if (hitControl) return;
      const box = boxRef.current;
      if (!box) return;

      dragRef.current = {
        active: true,
        pointerId: e.pointerId,
        startY: e.clientY,
        startTime: performance.now(),
        lastDy: 0,
        moved: false,
      };
      box.style.transition = 'none';
      box.classList.add('cw-to-dialog__box--dragging');
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // ignore if pointer capture is unavailable
      }
    },
    [boxRef, disabled]
  );

  const onPointerMove = useCallback(
    (e) => {
      const st = dragRef.current;
      if (!st.active || st.pointerId !== e.pointerId) return;
      const box = boxRef.current;
      if (!box) return;
      const rawDy = e.clientY - st.startY;
      if (Math.abs(rawDy) > 6) st.moved = true;
      // Rubber-band resistance if pulling up; 1:1 follow when swiping down
      const dy = rawDy < 0 ? Math.max(-22, rawDy * 0.16) : rawDy;
      st.lastDy = dy;
      box.style.transform = `translate3d(0, ${Math.round(dy)}px, 0)`;
    },
    [boxRef]
  );

  const finishDrag = useCallback(
    (e, cancelled = false) => {
      const st = dragRef.current;
      if (!st.active || (e && st.pointerId !== e.pointerId)) return;
      st.active = false;
      const box = boxRef.current;
      if (!box) return;
      box.classList.remove('cw-to-dialog__box--dragging');

      const dy = st.lastDy;
      const elapsed = Math.max(1, performance.now() - st.startTime);
      const velocity = dy / elapsed; // px per ms
      const shouldDismiss = !cancelled && (dy > 82 || (dy > 28 && velocity > 0.42));

      if (shouldDismiss) {
        box.style.transition = 'transform 0.18s cubic-bezier(0.4, 0, 1, 1)';
        box.style.transform = 'translate3d(0, 105%, 0)';
        window.setTimeout(() => {
          resetBox();
          onDismiss();
        }, 175);
      } else {
        box.style.transition = 'transform 0.24s cubic-bezier(0.22, 1, 0.36, 1)';
        box.style.transform = 'translate3d(0, 0, 0)';
        window.setTimeout(resetBox, 250);
      }
    },
    [boxRef, onDismiss, resetBox]
  );

  const onGrabberClick = useCallback(() => {
    if (disabled || dragRef.current.moved) {
      dragRef.current.moved = false;
      return;
    }
    onDismiss();
  }, [disabled, onDismiss]);

  return {
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: (e) => finishDrag(e, false),
      onPointerCancel: (e) => finishDrag(e, true),
    },
    onGrabberClick,
    resetBox,
  };
}

export function parseQrTablePayload(rawValue) {
  const text = String(rawValue || '').trim();
  if (!text) return null;
  try {
    const parsed = new URL(text);
    const meja = (parsed.searchParams.get('meja') || parsed.searchParams.get('table') || '').trim();
    const cabang = (parsed.searchParams.get('cabang') || '').trim().toLowerCase();
    if (meja) {
      return {
        meja: meja.slice(0, 10),
        cabang: cabang === 'subud' || cabang === 'blok-m' ? cabang : '',
      };
    }
  } catch {
    // not a full URL, check direct table pattern
  }
  const match = text.match(/(?:meja|table)[\s:=_-]*([a-z0-9-]{1,10})/i);
  if (match) return { meja: match[1].toUpperCase(), cabang: '' };
  if (/^[0-9]{1,3}$/.test(text)) return { meja: text.padStart(2, '0'), cabang: '' };
  return null;
}

export function parseTableFromQr(rawValue) {
  return parseQrTablePayload(rawValue)?.meja || '';
}

export function TableOrderPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const mejaParam = (searchParams.get('meja') || '').trim();
  const cabangParam = (searchParams.get('cabang') || '').trim().toLowerCase();
  const modeParam = (searchParams.get('mode') || '').trim().toLowerCase();
  const installParam = searchParams.get('install') === '1';
  const { isInstalled } = usePwaInstall();

  const [installModalOpen, setInstallModalOpen] = useState(false);
  const [installBannerDismissed, setInstallBannerDismissed] = useState(false);

  useEffect(() => {
    if (installParam && !isInstalled) {
      setInstallModalOpen(true);
    }
  }, [installParam, isInstalled]);

  const [apiOnline, setApiOnline] = useState(false);
  const [dbCatalog, setDbCatalog] = useState(() => {
    const cached = readCachedCatalog();
    return Array.isArray(cached?.products) && cached.products.length > 0
      ? Object.fromEntries(cached.products.map((p) => [p.product_id, p]))
      : null;
  });
  const [tables, setTables] = useState(() => {
    const cached = readCachedCatalog();
    return Array.isArray(cached?.tables) && cached.tables.length > 0 ? cached.tables : loadTables();
  });
  const [loyaltyPointsEnabled, setLoyaltyPointsEnabled] = useState(() => {
    const cached = readCachedCatalog();
    return cached?.features?.loyaltyPointsEnabled !== false;
  });
  const [siteFeatures, setSiteFeatures] = useState(() => {
    const cached = readCachedCatalog();
    return cached?.features && typeof cached.features === 'object' ? cached.features : {};
  });
  const [midtrans, setMidtrans] = useState({ enabled: false, mode: 'sandbox' });
  const [bcaSnap, setBcaSnap] = useState({ enabled: false, mode: 'sandbox' });
  const [bcaQrisSession, setBcaQrisSession] = useState(null);
  const [bcaQrisLoading, setBcaQrisLoading] = useState(false);
  const [pendingQrisOrder, setPendingQrisOrder] = useState(null);
  const pendingQrisOrderRef = useRef(null);
  const bcaAutoPaidRef = useRef('');
  const [priceOverrides, setPriceOverrides] = useState(() => loadPriceOverrides());

  const branchServiceModes = useMemo(() => {
    const raw = siteFeatures?.branchServiceModes;
    return {
      'blok-m': raw?.['blok-m'] || 'both',
      subud: raw?.subud || 'both',
    };
  }, [siteFeatures]);

  const activeOutletSlug = useMemo(() => {
    if (cabangParam === 'subud' || cabangParam === 'blok-m') return cabangParam;
    const matched = tables.find((t) => String(t.number) === mejaParam);
    if (matched && /subud/i.test(matched.area || '')) return 'subud';
    return 'blok-m';
  }, [cabangParam, tables, mejaParam]);

  const activeBranchMode = branchServiceModes[activeOutletSlug] || 'both';
  const tableNumber = activeBranchMode === 'pickup_only' ? '' : mejaParam;
  const isPickupMode =
    activeBranchMode === 'pickup_only'
      ? true
      : activeBranchMode === 'table_only'
        ? false
        : !tableNumber && modeParam === 'pickup';
  const hasOrderDestination = Boolean(tableNumber) || isPickupMode;
  usePageTitle(
    tableNumber ? `Pesan Meja ${tableNumber}` : isPickupMode ? 'Ambil di Bar' : 'Order Semampire'
  );

  const [query, setQuery] = useState('');
  const [activeCat, setActiveCat] = useState('all');
  const [cart, setCart] = useState([]);
  const [customerName, setCustomerName] = useState('');
  const [editingNoteId, setEditingNoteId] = useState(null);
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [sheetStep, setSheetStep] = useState('closed'); // 'closed' | 'review' | 'qris'
  const [pendingOrderNumber, setPendingOrderNumber] = useState('');
  const [qrisCountdown, setQrisCountdown] = useState(300);

  const [tableModalOpen, setTableModalOpen] = useState(false);
  const [modalBranch, setModalBranch] = useState('blok-m');
  const [pendingReviewAfterTable, setPendingReviewAfterTable] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraStatus, setCameraStatus] = useState('');

  const [trackedOrderId, setTrackedOrderId] = useState(null);
  const [trackedOrder, setTrackedOrder] = useState(null);

  const [appTab, setAppTab] = useState('menu'); // 'menu' | 'history' | 'account'
  const [customer, setCustomer] = useState(null);
  const [orderHistory, setOrderHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [authMode, setAuthMode] = useState('login'); // 'login' | 'register'
  const [authName, setAuthName] = useState('');
  const [authPhone, setAuthPhone] = useState('');
  const [authPin, setAuthPin] = useState('');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [accountNotice, setAccountNotice] = useState('');

  const checkoutDialogRef = useRef(null);
  const checkoutBoxRef = useRef(null);
  const tableDialogRef = useRef(null);
  const tableBoxRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const scanRafRef = useRef(0);
  const checkoutIdemKeyRef = useRef('');

  const loadRemoteCatalog = useCallback(async () => {
    try {
      const res = await posApi.publicOrderCatalog();
      setApiOnline(true);
      if (Array.isArray(res.products)) {
        setDbCatalog(Object.fromEntries(res.products.map((p) => [p.product_id, p])));
      }
      if (Array.isArray(res.tables) && res.tables.length > 0) {
        setTables(res.tables);
      }
      if (res.features && typeof res.features === 'object') {
        setLoyaltyPointsEnabled(res.features.loyaltyPointsEnabled !== false);
        setSiteFeatures(res.features);
      }
      if (res.midtrans) {
        setMidtrans(res.midtrans);
      }
      if (res.bcaSnap) {
        setBcaSnap(res.bcaSnap);
      }
      if (Array.isArray(res.products) && Array.isArray(res.tables)) {
        writeCachedCatalog(res.products, res.tables, res.features);
      }
    } catch {
      setApiOnline(false);
      setPriceOverrides(loadPriceOverrides());
      setTables(loadTables());
    }
  }, []);

  useEffect(() => {
    loadRemoteCatalog();
    const onFocus = () => loadRemoteCatalog();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [loadRemoteCatalog]);

  // Sync mobile status bar theme-color to Apple Light canvas while inside /order
  useEffect(() => {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) return undefined;
    const prev = meta.getAttribute('content') || '#09090B';
    meta.setAttribute('content', '#F5F5F7');
    return () => meta.setAttribute('content', prev);
  }, []);

  const loadCustomerAndHistory = useCallback(async () => {
    const guestIds = readGuestOrderIds();
    setHistoryLoading(true);
    try {
      let activeCustomer = null;
      try {
        const me = await posApi.customerMe();
        if (me?.features && typeof me.features === 'object') {
          const nextEnabled = me.features.loyaltyPointsEnabled !== false;
          setLoyaltyPointsEnabled(nextEnabled);
          const cached = readCachedCatalog();
          if (cached?.products && cached?.tables) {
            writeCachedCatalog(cached.products, cached.tables, me.features);
          }
        }
        activeCustomer = me.customer || null;
        setCustomer(activeCustomer);
        if (activeCustomer?.name) {
          setCustomerName((prev) => prev || activeCustomer.name);
        }
      } catch {
        setCustomer(null);
      }

      const byId = new Map();
      if (activeCustomer) {
        try {
          const { orders } = await posApi.customerOrders();
          for (const o of orders || []) byId.set(o.id, o);
        } catch {
          // ignore transient fetch errors
        }
      }

      const missingGuestIds = guestIds.filter((id) => !byId.has(id));
      if (missingGuestIds.length > 0) {
        try {
          const { orders } = await posApi.getPublicOrdersBatch(missingGuestIds);
          for (const o of orders || []) byId.set(o.id, o);
        } catch {
          // fallback to local orders if offline
          for (const o of loadOrders()) {
            if (missingGuestIds.includes(o.id)) byId.set(o.id, o);
          }
        }
      }

      const merged = Array.from(byId.values()).sort(
        (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
      );
      setOrderHistory(merged);
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    loadCustomerAndHistory();
  }, [loadCustomerAndHistory]);

  useEffect(() => {
    if (appTab !== 'history' && appTab !== 'account') return undefined;
    loadCustomerAndHistory();
    if (appTab !== 'history') return undefined;
    const id = setInterval(loadCustomerAndHistory, 5000);
    return () => clearInterval(id);
  }, [appTab, loadCustomerAndHistory]);

  // Poll order status live from PostgreSQL API (immediately + every 2.5s + on resume/focus)
  useEffect(() => {
    if (!trackedOrderId) return undefined;
    if (apiOnline) {
      let stopped = false;
      const poll = async () => {
        if (stopped) return;
        try {
          const { order } = await posApi.getPublicOrder(trackedOrderId);
          if (!stopped && order) setTrackedOrder(order);
        } catch {
          // ignore transient poll errors
        }
      };
      poll();
      const id = setInterval(poll, 2500);
      const onResume = () => {
        if (document.visibilityState !== 'hidden') poll();
      };
      window.addEventListener('focus', onResume);
      document.addEventListener('visibilitychange', onResume);
      return () => {
        stopped = true;
        clearInterval(id);
        window.removeEventListener('focus', onResume);
        document.removeEventListener('visibilitychange', onResume);
      };
    }
    return subscribePosSync(() => {
      const latest = loadOrders().find((o) => o.id === trackedOrderId);
      if (latest) setTrackedOrder(latest);
    });
  }, [trackedOrderId, apiOnline]);

  useEffect(() => {
    const dlg = checkoutDialogRef.current;
    if (!dlg) return;
    if (sheetStep !== 'closed' && !dlg.open) dlg.showModal();
    else if (sheetStep === 'closed' && dlg.open) dlg.close();
  }, [sheetStep]);

  // Keep Checkout bottom-sheet locked flush to iOS Safari visualViewport when virtual keyboard opens
  useEffect(() => {
    const dlg = checkoutDialogRef.current;
    if (!dlg || sheetStep === 'closed' || typeof window === 'undefined') return undefined;
    const vv = window.visualViewport;
    if (!vv) return undefined;

    const syncViewport = () => {
      const kbOpen = window.innerHeight - vv.height > 110;
      dlg.style.setProperty('--to-vv-height', `${Math.round(vv.height)}px`);
      dlg.style.setProperty('--to-vv-top', `${Math.max(0, Math.round(vv.offsetTop))}px`);
      dlg.classList.toggle('cw-to-dialog--kb', kbOpen);
    };

    syncViewport();
    vv.addEventListener('resize', syncViewport);
    vv.addEventListener('scroll', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      vv.removeEventListener('scroll', syncViewport);
      dlg.style.removeProperty('--to-vv-height');
      dlg.style.removeProperty('--to-vv-top');
      dlg.classList.remove('cw-to-dialog--kb');
    };
  }, [sheetStep]);

  const stopCamera = useCallback(() => {
    if (scanRafRef.current) {
      cancelAnimationFrame(scanRafRef.current);
      scanRafRef.current = 0;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
  }, []);

  const closeTableSheet = useCallback(() => {
    stopCamera();
    setTableModalOpen(false);
  }, [stopCamera]);

  const finalizePaidQrisOrder = useCallback(
    (order) => {
      pendingQrisOrderRef.current = null;
      setPendingQrisOrder(null);
      setBcaQrisSession(null);
      checkoutIdemKeyRef.current = '';
      rememberGuestOrderId(order.id);
      setTrackedOrderId(order.id);
      setTrackedOrder(order);
      setAppTab('menu');
      setCart([]);
      setEditingNoteId(null);
      setSheetStep('closed');
      loadRemoteCatalog();
      loadCustomerAndHistory();
    },
    [loadRemoteCatalog, loadCustomerAndHistory]
  );

  const cancelPendingQris = useCallback(
    async (nextStep = 'closed', errMsg = '') => {
      const pending = pendingQrisOrderRef.current;
      pendingQrisOrderRef.current = null;
      setPendingQrisOrder(null);
      setBcaQrisSession(null);
      checkoutIdemKeyRef.current = '';
      if (pending?.id && apiOnline) {
        try {
          const res = await posApi.cancelPendingPublicOrder(pending.id);
          if (res?.alreadyPaid && res.order) {
            finalizePaidQrisOrder(res.order);
            return;
          }
          loadRemoteCatalog();
        } catch {
          // ignore network hiccup on cancel
        }
      }
      if (errMsg) setSubmitError(errMsg);
      setSheetStep(nextStep);
    },
    [apiOnline, finalizePaidQrisOrder, loadRemoteCatalog]
  );

  const closeCheckoutSheet = useCallback(() => {
    if (submitting) return;
    if (sheetStep === 'qris' && pendingQrisOrderRef.current) {
      cancelPendingQris('closed');
      return;
    }
    setSheetStep('closed');
  }, [submitting, sheetStep, cancelPendingQris]);

  const tableSwipe = useSheetSwipeDismiss({
    boxRef: tableBoxRef,
    onDismiss: closeTableSheet,
  });

  const checkoutSwipe = useSheetSwipeDismiss({
    boxRef: checkoutBoxRef,
    onDismiss: closeCheckoutSheet,
    disabled: submitting,
  });

  useEffect(() => () => stopCamera(), [stopCamera]);

  useEffect(() => {
    const dlg = tableDialogRef.current;
    if (!dlg) return;
    if (tableModalOpen && !dlg.open) {
      setModalBranch(activeOutletSlug);
      dlg.showModal();
    } else if (!tableModalOpen && dlg.open) {
      stopCamera();
      dlg.close();
    }
  }, [tableModalOpen, stopCamera, activeOutletSlug]);

  const selectTableNumber = useCallback(
    (num, explicitBranch = '') => {
      const clean = String(num || '').trim();
      if (!clean) return;
      stopCamera();
      const matched = tables.find((t) => String(t.number) === clean);
      const branch =
        explicitBranch === 'subud' || explicitBranch === 'blok-m'
          ? explicitBranch
          : matched && /subud/i.test(matched.area || '')
            ? 'subud'
            : 'blok-m';
      if (branchServiceModes[branch] === 'pickup_only') {
        setSearchParams({ mode: 'pickup', cabang: branch });
      } else {
        setSearchParams({ cabang: branch, meja: clean });
      }
      setTableModalOpen(false);
      setCameraStatus('');
      if (pendingReviewAfterTable) {
        setPendingReviewAfterTable(false);
        setSubmitError('');
        setSheetStep('review');
      }
    },
    [branchServiceModes, pendingReviewAfterTable, setSearchParams, stopCamera, tables]
  );

  // Attach active MediaStream reliably once <video> is mounted and run live QR decoding (Android BarcodeDetector + iOS Safari jsQR fallback)
  useEffect(() => {
    if (!cameraActive || !streamRef.current) return undefined;
    let cancelled = false;
    const videoEl = videoRef.current;
    if (videoEl) {
      videoEl.srcObject = streamRef.current;
      videoEl.play().catch(() => {});
    }

    const startDecode = async () => {
      const hasNativeDetector = typeof window !== 'undefined' && 'BarcodeDetector' in window;
      let detector = null;
      let jsQR = null;
      let canvas = null;
      let ctx = null;

      if (hasNativeDetector) {
        try {
          detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        } catch {
          detector = null;
        }
      }
      if (!detector) {
        try {
          const mod = await import('jsqr');
          jsQR = mod.default;
          canvas = document.createElement('canvas');
          ctx = canvas.getContext('2d', { willReadFrequently: true });
        } catch {
          if (!cancelled) {
            setCameraStatus(
              'Gunakan aplikasi Kamera bawaan HP Anda ke stiker QR di meja untuk langsung membuka nomor meja.'
            );
          }
          return;
        }
      }

      let busy = false;
      let lastScanTs = 0;

      const scanLoop = async (ts = 0) => {
        if (cancelled || !streamRef.current || !videoRef.current) return;
        const vid = videoRef.current;
        if (!busy && vid.readyState >= 2 && ts - lastScanTs >= 120) {
          lastScanTs = ts;
          busy = true;
          try {
            let rawValue = '';
            if (detector) {
              const codes = await detector.detect(vid);
              rawValue = codes[0]?.rawValue || '';
            } else if (jsQR && canvas && ctx && vid.videoWidth > 0 && vid.videoHeight > 0) {
              const scale = Math.min(1, 560 / vid.videoWidth);
              const w = Math.max(160, Math.round(vid.videoWidth * scale));
              const h = Math.max(120, Math.round(vid.videoHeight * scale));
              if (canvas.width !== w || canvas.height !== h) {
                canvas.width = w;
                canvas.height = h;
              }
              ctx.drawImage(vid, 0, 0, w, h);
              const imgData = ctx.getImageData(0, 0, w, h);
              const decoded = jsQR(imgData.data, w, h, { inversionAttempts: 'dontInvert' });
              rawValue = decoded?.data || '';
            }
            if (rawValue) {
              const parsedQr = parseQrTablePayload(rawValue);
              if (parsedQr?.meja) {
                selectTableNumber(parsedQr.meja, parsedQr.cabang);
                return;
              }
              setCameraStatus('Kode QR tidak dikenali sebagai QR meja Semampire. Arahkan ke stiker QR meja.');
            }
          } catch {
            // ignore transient frame decode error
          } finally {
            busy = false;
          }
        }
        scanRafRef.current = requestAnimationFrame(scanLoop);
      };
      scanRafRef.current = requestAnimationFrame(scanLoop);
    };

    startDecode();
    return () => {
      cancelled = true;
      if (scanRafRef.current) {
        cancelAnimationFrame(scanRafRef.current);
        scanRafRef.current = 0;
      }
    };
  }, [cameraActive, selectTableNumber]);

  const startQrCamera = useCallback(async () => {
    setCameraStatus('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraStatus(
        'Kamera tidak dapat diakses dari browser ini. Arahkan Kamera bawaan HP Anda langsung ke stiker QR di meja.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
    } catch {
      stopCamera();
      setCameraStatus(
        'Izin kamera ditolak. Aktifkan izin kamera browser atau scan stiker QR meja lewat Kamera bawaan HP.'
      );
    }
  }, [stopCamera]);

  useEffect(() => {
    if (sheetStep !== 'qris') return undefined;
    const id = setInterval(() => setQrisCountdown((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [sheetStep]);

  useEffect(() => {
    if (sheetStep === 'qris' && qrisCountdown === 0) {
      cancelPendingQris('review', 'Kode QRIS kedaluwarsa. Tap Bayar QRIS lagi untuk membuat QR baru.');
    }
  }, [sheetStep, qrisCountdown, cancelPendingQris]);

  const pricedProducts = useMemo(() => {
    const staticById = Object.fromEntries(products.map((p) => [p.id, p]));
    const remoteRows = dbCatalog ? Object.values(dbCatalog) : [];
    const list =
      remoteRows.length > 0
        ? remoteRows.map((remote) => {
            const base = staticById[remote.product_id];
            const catSlug = remote.category_slug || base?.categories?.[0]?.slug || 'coffee';
            const img = remote.image_url || base?.thumbnail || '/images/menu-kopi-susu.jpg';
            const stockQty = remote.stock_qty;
            return {
              id: remote.product_id,
              slug: remote.slug || base?.slug || `menu-${remote.product_id}`,
              name: remote.name,
              thumbnail: img,
              image: img,
              categories: [{ slug: catSlug, name: CATEGORY_LABELS[catSlug] || 'Menu' }],
              catSlug,
              catLabel: CATEGORY_LABELS[catSlug] || 'Menu',
              price: remote.price,
              stockQty,
              isAvailable: remote.is_available && (stockQty === null || stockQty > 0),
            };
          })
        : products.map((p) => {
            const defaultPrice = getDefaultPrice(p);
            const custom = priceOverrides[p.id];
            const price = Number.isFinite(custom) && custom >= 0 ? custom : defaultPrice;
            const catSlug = p.categories[0]?.slug || 'coffee';
            return {
              ...p,
              catSlug,
              catLabel: CATEGORY_LABELS[catSlug] || p.categories[0]?.name || 'Menu',
              price,
              stockQty: null,
              isAvailable: true,
            };
          });
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [dbCatalog, priceOverrides]);

  const productById = useMemo(
    () => Object.fromEntries(pricedProducts.map((p) => [p.id, p])),
    [pricedProducts]
  );

  const filteredMenu = useMemo(() => {
    const q = query.trim().toLowerCase();
    return pricedProducts.filter((p) => {
      if (activeCat !== 'all' && p.catSlug !== activeCat) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [pricedProducts, activeCat, query]);

  const liveCart = useMemo(
    () =>
      cart.map((item) => {
        const prod = productById[item.id];
        return {
          ...item,
          price: prod?.price ?? item.price,
          thumbnail: prod?.thumbnail || prod?.image || item.thumbnail || '',
          catSlug: prod?.catSlug || item.catSlug || 'coffee',
        };
      }),
    [cart, productById]
  );

  const cartQtyById = useMemo(
    () => Object.fromEntries(liveCart.map((i) => [i.id, i.qty])),
    [liveCart]
  );

  const totalItems = useMemo(() => liveCart.reduce((s, i) => s + i.qty, 0), [liveCart]);
  const totals = useMemo(() => computeTotals(liveCart, { taxEnabled: true }), [liveCart]);

  // Reset BCA QRIS session when leaving QRIS sheet
  useEffect(() => {
    if (sheetStep !== 'qris' || totals.total <= 0) {
      setBcaQrisSession(null);
      setBcaQrisLoading(false);
      bcaAutoPaidRef.current = '';
    }
  }, [sheetStep, totals.total]);

  const qrisInfo = useMemo(() => {
    if (bcaQrisSession?.qrContent || bcaQrisSession?.qrCodeUrl) {
      const isMidtrans = bcaQrisSession.provider === 'midtrans';
      return {
        payload: bcaQrisSession.qrContent || '',
        qrCodeUrl: bcaQrisSession.qrCodeUrl || '',
        isLive: true,
        isAutoSnap: true,
        provider: isMidtrans ? 'midtrans' : 'bca_snap',
        mode: bcaQrisSession.mode || (isMidtrans ? midtrans.mode : bcaSnap.mode),
        merchantName: 'SEMAMPIRE COFFEE',
        acquirer: isMidtrans ? 'Midtrans' : 'BCA SNAP',
      };
    }
    const refOrderNumber = pendingQrisOrder?.orderNumber || pendingOrderNumber;
    if (!refOrderNumber || totals.total <= 0) {
      return { payload: '', qrCodeUrl: '', isLive: false, isAutoSnap: false, provider: 'static', merchantName: 'SEMAMPIRE COFFEE', acquirer: 'Simulasi' };
    }
    return {
      ...buildQrisPayload({
        staticQris: resolveBranchQrisStatic(siteFeatures, activeOutletSlug),
        orderNumber: refOrderNumber,
        amount: totals.total,
      }),
      qrCodeUrl: '',
      isAutoSnap: false,
      provider: 'static',
    };
  }, [bcaQrisSession, midtrans.mode, bcaSnap.mode, siteFeatures, activeOutletSlug, pendingQrisOrder, pendingOrderNumber, totals.total]);
  const qrisPayload = qrisInfo.payload;

  const addItem = (product) => {
    if (!product.isAvailable) return;
    checkoutIdemKeyRef.current = '';
    setCart((prev) => {
      const found = prev.find((i) => i.id === product.id);
      if (found) {
        if (product.stockQty !== null && found.qty >= product.stockQty) return prev;
        return prev.map((i) => (i.id === product.id ? { ...i, qty: i.qty + 1 } : i));
      }
      return [
        ...prev,
        {
          id: product.id,
          name: product.name,
          thumbnail: product.thumbnail,
          price: product.price,
          qty: 1,
          note: '',
        },
      ];
    });
  };

  const updateQty = (id, delta) => {
    checkoutIdemKeyRef.current = '';
    const prod = productById[id];
    setCart((prev) =>
      prev
        .map((i) => {
          if (i.id !== id) return i;
          const next = i.qty + delta;
          if (delta > 0 && prod?.stockQty !== null && next > prod.stockQty) return i;
          return { ...i, qty: next };
        })
        .filter((i) => i.qty > 0)
    );
  };

  const updateNote = (id, note) => {
    setCart((prev) => prev.map((i) => (i.id === id ? { ...i, note } : i)));
  };

  const selectPickupOutlet = useCallback(
    (branchSlug) => {
      const branch = branchSlug === 'subud' ? 'subud' : 'blok-m';
      stopCamera();
      setSearchParams({ mode: 'pickup', cabang: branch });
      setTableModalOpen(false);
      setCameraStatus('');
      if (pendingReviewAfterTable) {
        setPendingReviewAfterTable(false);
        setSubmitError('');
        setSheetStep('review');
      }
    },
    [pendingReviewAfterTable, setSearchParams, stopCamera]
  );

  const openReview = () => {
    if (liveCart.length === 0) return;
    if (!hasOrderDestination) {
      setPendingReviewAfterTable(true);
      setTableModalOpen(true);
      return;
    }
    setSubmitError('');
    setSheetStep('review');
  };

  const submitOrder = async (paymentInfo) => {
    if (submitting) return;
    const trimmedName = customerName.trim();
    if (isPickupMode && !trimmedName) {
      setSubmitError('Mohon masukkan nama pemesan untuk panggilan saat pesanan siap.');
      return;
    }
    setSubmitting(true);
    setSubmitError('');
    if (!checkoutIdemKeyRef.current) {
      checkoutIdemKeyRef.current = newIdempotencyKey();
    }
    const payload = {
      outletSlug: activeOutletSlug,
      orderType: isPickupMode ? 'takeaway' : 'dine-in',
      tableNumber: isPickupMode ? '' : tableNumber,
      customerName: trimmedName || (isPickupMode ? 'Ambil di Bar' : `Meja ${tableNumber}`),
      idempotencyKey: checkoutIdemKeyRef.current,
      items: liveCart.map(({ id, qty, note }) => ({ id, qty, note })),
      payment: paymentInfo,
    };

    try {
      let createdOrder = null;
      if (apiOnline) {
        const { order } = await posApi.createPublicOrder(payload);
        createdOrder = order;
        loadRemoteCatalog();
      } else {
        const existing = loadOrders();
        const orderNum = pendingOrderNumber || generateOrderNumber(existing);
        createdOrder = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          orderNumber: orderNum,
          createdAt: new Date().toISOString(),
          source: 'table',
          outletSlug: activeOutletSlug,
          tableNumber: isPickupMode ? '' : tableNumber,
          orderType: isPickupMode ? 'takeaway' : 'dine-in',
          customerName: payload.customerName,
          status: 'new',
          items: liveCart.map(({ id, name, price, qty, note }) => ({ id, name, price, qty, note })),
          ...totals,
          payment: paymentInfo,
        };
        appendOrder(createdOrder);
      }
      checkoutIdemKeyRef.current = '';
      rememberGuestOrderId(createdOrder.id);
      setTrackedOrderId(createdOrder.id);
      setTrackedOrder(createdOrder);
      setAppTab('menu');
      setCart([]);
      setEditingNoteId(null);
      setSheetStep('closed');
      loadCustomerAndHistory();
    } catch (err) {
      setSubmitError(err.message || 'Gagal mengirim pesanan. Coba lagi.');
      loadRemoteCatalog();
    } finally {
      setSubmitting(false);
    }
  };

  const handleReorder = (order) => {
    const nextCart = [];
    for (const item of order.items || []) {
      const prod = productById[item.id];
      if (!prod || !prod.isAvailable) continue;
      const qty =
        prod.stockQty !== null ? Math.min(Number(item.qty) || 1, prod.stockQty) : Number(item.qty) || 1;
      if (qty <= 0) continue;
      nextCart.push({
        id: prod.id,
        name: prod.name,
        thumbnail: prod.thumbnail,
        price: prod.price,
        qty,
        note: item.note || '',
      });
    }
    if (nextCart.length === 0) {
      setAccountNotice('Menu pada pesanan lama sedang habis. Silakan pilih menu lain.');
      setAppTab('menu');
      return;
    }
    setCart(nextCart);
    setTrackedOrder(null);
    setTrackedOrderId(null);
    setAppTab('menu');
    if (hasOrderDestination) {
      setSubmitError('');
      setSheetStep('review');
    }
  };

  const handleCustomerAuthSubmit = async (e) => {
    e.preventDefault();
    setAuthError('');
    setAccountNotice('');
    setAuthBusy(true);
    try {
      const res =
        authMode === 'register'
          ? await posApi.customerRegister({ name: authName, phone: authPhone, pin: authPin })
          : await posApi.customerLogin({ phone: authPhone, pin: authPin });
      setCustomer(res.customer);
      setCustomerName(res.customer.name);
      setAuthPin('');
      setAccountNotice(
        authMode === 'register'
          ? loyaltyPointsEnabled
            ? `Akun ${res.customer.name} aktif! Riwayat pesanan & poin Anda tersimpan otomatis.`
            : `Akun ${res.customer.name} aktif! Riwayat pesanan Anda tersimpan otomatis.`
          : `Selamat datang kembali, ${res.customer.name}!`
      );
      await loadCustomerAndHistory();
    } catch (err) {
      setAuthError(err.message || 'Gagal masuk akun member.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleCustomerLogout = async () => {
    try {
      await posApi.customerLogout();
    } catch {
      // ignore
    }
    setCustomer(null);
    setAccountNotice('Anda keluar dari akun member.');
    await loadCustomerAndHistory();
  };

  const activeOrdersCount = useMemo(
    () => orderHistory.filter((o) => ['new', 'preparing', 'ready'].includes(o.status)).length,
    [orderHistory]
  );

  const handleProceedPayment = async () => {
    if (submitting) return;
    setSubmitError('');
    const trimmedName = customerName.trim();
    if (isPickupMode && !trimmedName) {
      setSubmitError('Mohon masukkan nama pemesan untuk panggilan saat pesanan siap.');
      return;
    }
    const orderNum = generateOrderNumber(loadOrders());
    setPendingOrderNumber(orderNum);

    setSubmitting(true);
    setBcaQrisSession(null);
    pendingQrisOrderRef.current = null;
    setPendingQrisOrder(null);
    bcaAutoPaidRef.current = '';

    try {
      // 1. Try Midtrans Core API dynamic QRIS first when configured (Auto-LUNAS 1-2s)
      if (apiOnline && midtrans.enabled) {
        try {
          setBcaQrisLoading(true);
          const mtRes = await posApi.createMidtransQris({
            amount: totals.total,
            outletSlug: activeOutletSlug,
            customerName: trimmedName || (isPickupMode ? 'Ambil di Bar' : `Meja ${tableNumber}`),
          });
          if (mtRes?.qrContent || mtRes?.qrCodeUrl) {
            setBcaQrisSession({ ...mtRes, provider: 'midtrans' });
            setQrisCountdown(300);
            setSheetStep('qris');
            return;
          }
        } catch {
          // Fall through cleanly to BCA SNAP or static-to-dynamic EMVCo QRIS
        } finally {
          setBcaQrisLoading(false);
        }
      }

      // 2. Try official BCA SNAP BI dynamic QRIS when configured
      if (apiOnline && bcaSnap.enabled) {
        try {
          setBcaQrisLoading(true);
          const snapRes = await posApi.createBcaQris({
            amount: totals.total,
            outletSlug: activeOutletSlug,
          });
          if (snapRes?.qrContent) {
            setBcaQrisSession({ ...snapRes, provider: 'bca_snap' });
            setQrisCountdown(300);
            setSheetStep('qris');
            return;
          }
        } catch {
          // Seamlessly fall back to live EMVCo QRIS + automatic order status polling
        } finally {
          setBcaQrisLoading(false);
        }
      }

      // 3. Live EMVCo QRIS: create unpaid pending QRIS order immediately & auto-detect payment without manual button
      if (apiOnline) {
        if (!checkoutIdemKeyRef.current) {
          checkoutIdemKeyRef.current = newIdempotencyKey();
        }
        const staticQris = resolveBranchQrisStatic(siteFeatures, activeOutletSlug);
        const parsedPreview = buildQrisPayload({
          staticQris,
          orderNumber: orderNum,
          amount: totals.total,
        });
        const { order } = await posApi.createPublicOrder({
          outletSlug: activeOutletSlug,
          orderType: isPickupMode ? 'takeaway' : 'dine-in',
          tableNumber: isPickupMode ? '' : tableNumber,
          customerName: trimmedName || (isPickupMode ? 'Ambil di Bar' : `Meja ${tableNumber}`),
          idempotencyKey: checkoutIdemKeyRef.current,
          items: liveCart.map(({ id, qty, note }) => ({ id, qty, note })),
          payment: {
            method: 'qris',
            label: parsedPreview.isLive
              ? `QRIS ${parsedPreview.acquirer} (Menunggu Bayar)`
              : 'QRIS Meja (Menunggu Bayar)',
            paid: false,
            refId: `QRM${Date.now().toString().slice(-7)}`,
            simulated: !parsedPreview.isLive,
          },
        });
        pendingQrisOrderRef.current = order;
        setPendingQrisOrder(order);
        setPendingOrderNumber(order.orderNumber || orderNum);
        setQrisCountdown(300);
        setSheetStep('qris');
        loadRemoteCatalog();
      } else {
        setSubmitError('Koneksi sedang terputus. Silakan coba lagi sebentar atau pesan langsung di kasir.');
      }
    } catch (err) {
      setSubmitError(err.message || 'Gagal menyiapkan kode QRIS. Silakan coba lagi.');
    } finally {
      setSubmitting(false);
    }
  };

  // Auto-poll Midtrans or BCA SNAP status on customer /order QRIS sheet -> auto-complete on paid webhook
  useEffect(() => {
    const partnerRef = bcaQrisSession?.partnerRef;
    const provider = bcaQrisSession?.provider || 'bca_snap';
    if (sheetStep !== 'qris' || !partnerRef || submitting) return undefined;
    let stopped = false;
    const poll = async () => {
      if (stopped || bcaAutoPaidRef.current === partnerRef) return;
      try {
        const res =
          provider === 'midtrans'
            ? await posApi.checkMidtransQrisStatus(partnerRef)
            : await posApi.checkBcaQrisStatus(partnerRef);
        if (!stopped && res?.paid && bcaAutoPaidRef.current !== partnerRef) {
          bcaAutoPaidRef.current = partnerRef;
          submitOrder({
            method: 'qris',
            label: provider === 'midtrans' ? 'QRIS Midtrans' : 'QRIS BCA Auto',
            paid: true,
            refId: res.bcaRef || partnerRef,
            partnerRef,
            simulated: false,
          });
          return;
        }
        if (!stopped && res?.expired) {
          stopped = true;
          setBcaQrisSession(null);
          setSubmitError('Kode QRIS kedaluwarsa. Tap Bayar QRIS lagi untuk membuat QR baru.');
          setSheetStep('review');
        }
      } catch {
        // retry next tick
      }
    };
    const timer = setInterval(poll, 2000);
    const onResume = () => {
      if (document.visibilityState !== 'hidden') poll();
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [sheetStep, bcaQrisSession, submitting]);

  // Auto-poll pending QRIS order status -> automatically advances to live tracker once paid
  useEffect(() => {
    const orderId = pendingQrisOrder?.id;
    if (sheetStep !== 'qris' || !orderId) return undefined;
    let stopped = false;
    const poll = async () => {
      if (stopped) return;
      try {
        const res = await posApi.getPublicOrder(orderId);
        const latest = res?.order;
        if (!latest || stopped) return;
        if (latest.payment?.paid) {
          stopped = true;
          finalizePaidQrisOrder(latest);
          return;
        }
        if (latest.status === 'voided' || latest.status === 'refunded') {
          stopped = true;
          pendingQrisOrderRef.current = null;
          setPendingQrisOrder(null);
          checkoutIdemKeyRef.current = '';
          setSubmitError('Pembayaran QRIS dibatalkan. Silakan buat ulang pesanan jika masih ingin memesan.');
          setSheetStep('review');
        }
      } catch {
        // retry next tick
      }
    };
    const timer = setInterval(poll, 2000);
    const onResume = () => {
      if (document.visibilityState !== 'hidden') poll();
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      stopped = true;
      clearInterval(timer);
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [sheetStep, pendingQrisOrder, finalizePaidQrisOrder]);

  const trackedStatus = trackedOrder
    ? (trackedOrder.status || 'new') === 'new' && trackedOrder.payment?.paid !== false
      ? 'preparing'
      : trackedOrder.status || 'new'
    : 'new';
  const currentStepIdx = trackedOrder
    ? Math.max(0, STATUS_STEPS.indexOf(trackedStatus))
    : 0;

  return (
    <div className="cw-to">
      <div className="cw-to-shell">
        <header className="cw-to-header">
          <div className="cw-to-header__inner">
            <div className="cw-to-header__brand">
              <img
                src={siteConfig.logoWide}
                alt="Semampire Coffee"
                height="24"
                className="cw-to-header__wordmark"
              />
              <p className="cw-to-header__sub">
                <span className="cw-to-live-dot" aria-hidden="true" />
                <span>{OUTLET_LABELS[activeOutletSlug] || 'Blok M'}</span>
              </p>
            </div>

            <button
              type="button"
              className={`cw-to-table-btn${hasOrderDestination ? ' cw-to-table-btn--set' : ''}`}
              onClick={() => setTableModalOpen(true)}
            >
              {isPickupMode ? <IconCoffee size={14} /> : <IconQrCode size={14} />}
              <span>
                {tableNumber
                  ? `${OUTLET_LABELS[activeOutletSlug] || 'Blok M'} · Meja ${tableNumber}`
                  : isPickupMode
                    ? `${OUTLET_LABELS[activeOutletSlug] || 'Blok M'} · Ambil di Bar`
                    : 'Pilih Lokasi'}
              </span>
              <svg
                width="13"
                height="13"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                style={{ opacity: 0.72, flexShrink: 0 }}
              >
                <path d="m6 9 6 6 6-6" />
              </svg>
            </button>
          </div>
        </header>

        {!isInstalled && !installBannerDismissed && appTab !== 'account' && (
          <div className="cw-to-install-bar" role="region" aria-label="Download Aplikasi Semampire">
            <img src="/icons/icon-192.png" alt="" width="34" height="34" className="cw-to-install-bar__icon" />
            <div className="cw-to-install-bar__text">
              <strong>Pasang Aplikasi Semampire</strong>
              <span>Akses 1 tap dari layar utama + riwayat otomatis</span>
            </div>
            <button
              type="button"
              className="cw-to-install-bar__btn"
              onClick={() => setInstallModalOpen(true)}
            >
              <IconDownload size={14} />
              <span>Install</span>
            </button>
            <button
              type="button"
              className="cw-to-install-bar__close"
              aria-label="Tutup banner install"
              onClick={() => setInstallBannerDismissed(true)}
            >
              <IconClose size={14} />
            </button>
          </div>
        )}

        {trackedOrder ? (
          <main className="cw-to-tracker">
            <div className="cw-to-tracker-card">
              <span className="cw-to-tracker__pill">
                {trackedOrder.tableNumber
                  ? `Meja ${trackedOrder.tableNumber}`
                  : `Ambil di Bar · ${OUTLET_LABELS[trackedOrder.outletSlug] || 'Blok M'}`}{' '}
                · {trackedOrder.orderNumber}
              </span>
              <h1 className="cw-to-tracker__title">
                {trackedStatus === 'ready' && !trackedOrder.tableNumber
                  ? 'Siap Diambil di Bar'
                  : ORDER_STATUS_META[trackedStatus]?.label}
              </h1>
              <p className="cw-to-tracker__desc" role="status" aria-live="polite">
                {trackedStatus === 'ready' && !trackedOrder.tableNumber
                  ? `Pesanan atas nama ${trackedOrder.customerName || 'Anda'} sudah siap di bar Semampire.`
                  : trackedStatus === 'completed' && !trackedOrder.tableNumber
                    ? 'Pesanan telah diambil di bar. Selamat menikmati!'
                    : ORDER_STATUS_META[trackedStatus]?.customerText}
              </p>

              <ol className="cw-to-steps">
                {STATUS_STEPS.map((step, idx) => {
                  const done = idx <= currentStepIdx;
                  const active = idx === currentStepIdx;
                  const stepLabel =
                    step === 'ready' && !trackedOrder.tableNumber
                      ? 'Siap Diambil'
                      : ORDER_STATUS_META[step].label;
                  return (
                    <li
                      key={step}
                      className={`cw-to-step${done ? ' cw-to-step--done' : ''}${active ? ' cw-to-step--active' : ''}`}
                    >
                      <span className="cw-to-step__dot" aria-hidden="true">
                        {done ? <IconCheck size={13} /> : idx + 1}
                      </span>
                      <span className="cw-to-step__label">{stepLabel}</span>
                    </li>
                  );
                })}
              </ol>

              <div className="cw-to-tracker-summary">
                <div className="cw-to-tracker-summary__head">
                  <span>Rincian Pesanan</span>
                  <span
                    className={`cw-to-pay-status${trackedOrder.payment?.paid === false ? ' cw-to-pay-status--unpaid' : ''}`}
                  >
                    {trackedOrder.payment?.paid === false ? 'Menunggu Pembayaran' : 'LUNAS · QRIS'}
                  </span>
                </div>

                {trackedOrder.customerName && (
                  <div className="cw-to-tracker-customer">
                    <span>Atas Nama</span>
                    <strong>{trackedOrder.customerName}</strong>
                  </div>
                )}

                <ul className="cw-to-tracker-items" role="list">
                  {trackedOrder.items.map((item) => (
                    <li key={item.id}>
                      <div>
                        <strong>
                          {item.qty}× {item.name}
                        </strong>
                        {item.note && <small>{item.note}</small>}
                      </div>
                      <span>{formatIDR(item.price * item.qty)}</span>
                    </li>
                  ))}
                </ul>

                <div className="cw-to-tracker-total">
                  <span>Total (termasuk PB1 10%)</span>
                  <strong>{formatIDR(trackedOrder.total)}</strong>
                </div>
              </div>

              <div className="cw-to-tracker-actions">
                <button
                  type="button"
                  className="cw-to-btn-primary"
                  onClick={() => {
                    setTrackedOrder(null);
                    setTrackedOrderId(null);
                    setAppTab('menu');
                  }}
                >
                  Pesan Menu Lainnya
                </button>
                <button
                  type="button"
                  className="cw-to-outline-btn"
                  onClick={() => {
                    setTrackedOrder(null);
                    setTrackedOrderId(null);
                    setAppTab('history');
                  }}
                >
                  Lihat Semua Riwayat Pesanan
                </button>
              </div>
            </div>
          </main>
        ) : appTab === 'history' ? (
          <main className="cw-to-main">
            <div className="cw-to-panel-head">
              <div>
                <h1 className="cw-to-panel-title">Riwayat Pesanan</h1>
                <p className="cw-to-panel-sub">
                  {customer
                    ? `Tersimpan di akun ${customer.name} (${customer.phone}) · status live dari barista.`
                    : 'Pesanan dari perangkat ini tersimpan otomatis. Login Member agar riwayat ikut di semua HP.'}
                </p>
              </div>
              {!customer ? (
                <button
                  type="button"
                  className="cw-to-mini-cta"
                  onClick={() => setAppTab('account')}
                >
                  Masuk Member
                </button>
              ) : (
                <button
                  type="button"
                  className="cw-to-outline-btn"
                  onClick={loadCustomerAndHistory}
                >
                  {historyLoading ? 'Memuat...' : 'Refresh'}
                </button>
              )}
            </div>

            {orderHistory.length === 0 ? (
              <div className="cw-to-empty">
                <p>Belum ada riwayat pesanan.</p>
                <button
                  type="button"
                  className="cw-to-mini-cta"
                  onClick={() => setAppTab('menu')}
                >
                  Mulai Pesan Menu
                </button>
              </div>
            ) : (
              <ul className="cw-to-history-list" role="list">
                {orderHistory.map((ord) => {
                  const ordStatus =
                    (ord.status || 'new') === 'new' && ord.payment?.paid !== false
                      ? 'preparing'
                      : ord.status || 'new';
                  const statusMeta = ORDER_STATUS_META[ordStatus] || ORDER_STATUS_META.new;
                  const chipTone =
                    ordStatus === 'voided' || ordStatus === 'refunded'
                      ? 'void'
                      : ordStatus === 'completed'
                        ? 'done'
                        : 'live';
                  return (
                    <li key={ord.id} className="cw-to-history-card">
                      <div className="cw-to-history-card__top">
                        <div>
                          <strong>
                            {ord.orderNumber} · {ord.tableNumber ? `Meja ${ord.tableNumber}` : 'Ambil di Bar'}
                          </strong>
                          <small>
                            {ord.customerName ? `${ord.customerName} · ` : ''}
                            {OUTLET_LABELS[ord.outletSlug] || 'Blok M'} · {formatOrderTime(ord.createdAt)}
                          </small>
                        </div>
                        <span className={`cw-to-status-chip cw-to-status-chip--${chipTone}`}>
                          {ord.status === 'void' ? 'Dibatalkan' : statusMeta.label}
                        </span>
                      </div>

                      <ul className="cw-to-tracker-items" role="list">
                        {(ord.items || []).map((item, idx) => (
                          <li key={`${ord.id}-${item.id}-${idx}`}>
                            <div>
                              <strong>
                                {item.qty}× {item.name}
                              </strong>
                              {item.note && <small>{item.note}</small>}
                            </div>
                            <span>{formatIDR((item.price || 0) * (item.qty || 1))}</span>
                          </li>
                        ))}
                      </ul>

                      <div className="cw-to-history-card__foot">
                        <div>
                          <span
                            className={`cw-to-pay-status${ord.payment?.paid === false ? ' cw-to-pay-status--unpaid' : ''}`}
                          >
                            {ord.status === 'void'
                              ? 'VOID / BATAL'
                              : ord.payment?.paid === false
                                ? 'Menunggu Pembayaran'
                                : `LUNAS · ${ord.payment?.label || 'QRIS'}`}
                          </span>
                          <strong className="cw-to-history-total">{formatIDR(ord.total || 0)}</strong>
                        </div>
                        <div className="cw-to-history-card__btns">
                          {ord.status !== 'void' && (
                            <button
                              type="button"
                              className="cw-to-outline-btn"
                              onClick={() => {
                                setTrackedOrderId(ord.id);
                                setTrackedOrder(ord);
                              }}
                            >
                              Lacak
                            </button>
                          )}
                          <button
                            type="button"
                            className="cw-to-mini-cta"
                            onClick={() => handleReorder(ord)}
                          >
                            Pesan Lagi
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </main>
        ) : appTab === 'account' ? (
          <main className="cw-to-main">
            {!isInstalled && (
              <div className="cw-to-pwa-card">
                <div>
                  <strong>Install Aplikasi Semampire Order</strong>
                  <p>
                    Pasang di layar utama HP Anda — pesan kopi dari meja, pantau barista, dan cek
                    riwayat transaksi tanpa buka browser.
                  </p>
                </div>
                <PwaInstallButton
                  className="cw-to-mini-cta"
                  label="Download App"
                  installedLabel="App Terpasang"
                  appName="Semampire Order"
                  appSubtitle="Pesan kopi dari meja, lacak pesanan, dan simpan riwayat tanpa buka browser."
                  appPath="/order"
                />
              </div>
            )}

            {accountNotice && (
              <p className="cw-to-notice" role="status">
                {accountNotice}
              </p>
            )}

            {customer ? (
              <section className="cw-to-member-card" aria-label="Kartu Member Semampire Club">
                <div className="cw-to-member-card__top">
                  <span className="cw-to-member-card__badge">SEMAMPIRE CLUB</span>
                  <button
                    type="button"
                    className="cw-to-member-logout"
                    onClick={handleCustomerLogout}
                  >
                    <IconLogOut size={14} />
                    <span>Keluar</span>
                  </button>
                </div>
                <h1 className="cw-to-member-card__name">{customer.name}</h1>
                <p className="cw-to-member-card__phone">{customer.phone}</p>

                <div className="cw-to-member-stats">
                  {loyaltyPointsEnabled ? (
                    <div>
                      <span>Poin Loyalitas</span>
                      <strong>{customer.points} Poin</strong>
                      <small>1 poin tiap Rp 10.000 lunas</small>
                    </div>
                  ) : (
                    <div>
                      <span>Status Akun</span>
                      <strong>Member Aktif</strong>
                      <small>Semampire Club</small>
                    </div>
                  )}
                  <div>
                    <span>Total Pesanan</span>
                    <strong>{orderHistory.length} Transaksi</strong>
                    <small>Tersinkron lintas perangkat</small>
                  </div>
                </div>

                <div className="cw-to-tracker-actions" style={{ marginTop: 16 }}>
                  <button
                    type="button"
                    className="cw-to-mini-cta"
                    style={{ minBlockSize: 46, width: '100%', fontSize: '0.9rem' }}
                    onClick={() => setAppTab('menu')}
                  >
                    Pesan Kopi Sekarang
                  </button>
                  <button
                    type="button"
                    className="cw-to-member-sec-btn"
                    onClick={() => setAppTab('history')}
                  >
                    Lihat Riwayat Pesanan
                  </button>
                </div>
              </section>
            ) : (
              <section className="cw-to-auth-card" aria-label="Login atau Daftar Member">
                <div className="cw-to-auth-tabs" role="group" aria-label="Mode akun member">
                  <button
                    type="button"
                    aria-pressed={authMode === 'login'}
                    onClick={() => {
                      setAuthMode('login');
                      setAuthError('');
                    }}
                  >
                    Masuk Member
                  </button>
                  <button
                    type="button"
                    aria-pressed={authMode === 'register'}
                    onClick={() => {
                      setAuthMode('register');
                      setAuthError('');
                    }}
                  >
                    Daftar Baru
                  </button>
                </div>

                <form className="cw-to-auth-form" onSubmit={handleCustomerAuthSubmit}>
                  {authMode === 'register' && (
                    <div className="cw-field">
                      <label htmlFor="cust-name" className="cw-field__label">
                        Nama Lengkap
                      </label>
                      <input
                        id="cust-name"
                        type="text"
                        className="cw-input"
                        placeholder="Mis. Raka Pratama"
                        value={authName}
                        onChange={(e) => setAuthName(e.target.value)}
                        required
                        minLength={2}
                        maxLength={50}
                      />
                    </div>
                  )}

                  <div className="cw-field">
                    <label htmlFor="cust-phone" className="cw-field__label">
                      No. WhatsApp / HP
                    </label>
                    <input
                      id="cust-phone"
                      type="tel"
                      inputMode="tel"
                      className="cw-input"
                      placeholder="0812xxxxxxxx"
                      value={authPhone}
                      onChange={(e) => setAuthPhone(e.target.value)}
                      required
                      autoComplete="tel"
                    />
                  </div>

                  <div className="cw-field">
                    <label htmlFor="cust-pin" className="cw-field__label">
                      PIN Akun (4–6 angka)
                    </label>
                    <input
                      id="cust-pin"
                      type="password"
                      inputMode="numeric"
                      pattern="[0-9]{4,6}"
                      className="cw-input"
                      placeholder="Buat / masukkan 4–6 digit PIN"
                      value={authPin}
                      onChange={(e) => setAuthPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      required
                      minLength={4}
                      maxLength={6}
                    />
                  </div>

                  {authError && (
                    <p className="cw-pos-error" role="alert">
                      {authError}
                    </p>
                  )}

                  <button type="submit" className="cw-to-btn-primary" disabled={authBusy}>
                    {authBusy
                      ? 'Memproses...'
                      : authMode === 'register'
                        ? loyaltyPointsEnabled
                          ? 'Daftar Member & Kumpulkan Poin'
                          : 'Daftar Akun Member'
                        : 'Masuk ke Semampire Club'}
                  </button>
                </form>

                <p className="cw-to-auth-guest">
                  Tidak wajib daftar —{' '}
                  <button type="button" onClick={() => setAppTab('menu')}>
                    lanjut pesan sebagai tamu
                  </button>
                </p>
              </section>
            )}
          </main>
        ) : (
          <main className="cw-to-main">
            <div className="cw-to-greeting">
              <div>
                <h1 className="cw-to-greeting__title">
                  {customer ? `Halo, ${customer.name.split(' ')[0]}` : 'Mau ngopi apa?'}
                </h1>
                <p className="cw-to-greeting__sub">
                  {tableNumber
                    ? `Diantar langsung ke Meja ${tableNumber} · ${OUTLET_LABELS[activeOutletSlug] || 'Blok M'}`
                    : isPickupMode
                      ? `Ambil di Bar · ${OUTLET_LABELS[activeOutletSlug] || 'Blok M'} (tanpa meja)`
                      : `${filteredMenu.length} menu segar siap diracik barista`}
                </p>
              </div>
              {customer && loyaltyPointsEnabled && (
                <button
                  type="button"
                  className="cw-to-pts-pill"
                  onClick={() => setAppTab('account')}
                >
                  {customer.points} Poin
                </button>
              )}
            </div>

            <div className="cw-to-controls">
              <search className="cw-to-search">
                <label htmlFor="to-search-input" className="visually-hidden">
                  Cari menu Semampire
                </label>
                <span className="cw-to-search__icon" aria-hidden="true">
                  <IconSearch size={17} />
                </span>
                <input
                  id="to-search-input"
                  type="search"
                  className="cw-to-search__input"
                  placeholder="Cari kopi, matcha, latte..."
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  autoComplete="off"
                  autoCorrect="off"
                  spellCheck={false}
                />
                {query && (
                  <button
                    type="button"
                    className="cw-to-search__clear"
                    aria-label="Hapus pencarian"
                    onClick={() => setQuery('')}
                  >
                    <IconClose size={15} />
                  </button>
                )}
              </search>

              <div className="cw-to-cats" role="group" aria-label="Kategori minuman">
                {CAT_ORDER.map((slug) => (
                  <button
                    key={slug}
                    type="button"
                    className="cw-to-cat-pill"
                    aria-pressed={activeCat === slug}
                    onClick={() => setActiveCat(slug)}
                  >
                    {MOBILE_CAT_LABELS[slug] || CATEGORY_LABELS[slug]}
                  </button>
                ))}
              </div>
            </div>

            {filteredMenu.length === 0 ? (
              <div className="cw-to-empty">
                <p>Minuman &ldquo;{query}&rdquo; tidak ditemukan.</p>
                <button type="button" className="cw-btn" onClick={() => setQuery('')}>
                  Lihat Semua Menu
                </button>
              </div>
            ) : (
              <ul className="cw-to-grid" role="list">
                {filteredMenu.map((product, idx) => {
                  const qty = cartQtyById[product.id] || 0;
                  return (
                    <li key={product.id} className="cw-to-grid__item">
                      <article
                        className={`cw-to-card${qty > 0 ? ' cw-to-card--selected' : ''}${!product.isAvailable ? ' cw-to-card--soldout' : ''}`}
                      >
                        <div className="cw-to-card__media">
                          <ProductThumb
                            src={product.thumbnail}
                            alt={product.name}
                            label={product.catLabel}
                            className="cw-to-card__img"
                            eager={idx < 4}
                          />
                          {!product.isAvailable && (
                            <span className="cw-to-soldout-tag">Habis</span>
                          )}
                          {product.isAvailable && product.stockQty !== null && product.stockQty <= 5 && (
                            <span className="cw-to-lowstock-tag">Sisa {product.stockQty}</span>
                          )}
                        </div>
                        <div className="cw-to-card__body">
                          <span className="cw-to-card__cat">{product.catLabel}</span>
                          <h2 className="cw-to-card__name">{product.name}</h2>
                          <div className="cw-to-card__foot">
                            <strong className="cw-to-card__price">{formatIDR(product.price)}</strong>
                            {!product.isAvailable ? (
                              <span className="cw-to-soldout-label">Habis</span>
                            ) : qty === 0 ? (
                              <button
                                type="button"
                                className="cw-to-add-btn"
                                aria-label={`Tambah ${product.name}`}
                                onClick={() => addItem(product)}
                              >
                                <IconPlus size={16} />
                              </button>
                            ) : (
                              <div className="cw-to-stepper">
                                <button
                                  type="button"
                                  aria-label={`Kurangi ${product.name}`}
                                  onClick={() => updateQty(product.id, -1)}
                                >
                                  <IconMinus size={13} />
                                </button>
                                <span>{qty}</span>
                                <button
                                  type="button"
                                  aria-label={`Tambah ${product.name}`}
                                  onClick={() => updateQty(product.id, 1)}
                                >
                                  <IconPlus size={13} />
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </article>
                    </li>
                  );
                })}
              </ul>
            )}

            {totalItems > 0 && (
              <div className="cw-to-dock">
                <button type="button" className="cw-to-dock__btn" onClick={openReview}>
                  <span className="cw-to-dock__left">
                    <span className="cw-to-dock__count">{totalItems}</span>
                    <span>
                      <strong>Lihat Pesanan</strong>
                      <small>
                        {tableNumber
                          ? `Meja ${tableNumber}`
                          : isPickupMode
                            ? `Ambil di Bar · ${OUTLET_LABELS[activeOutletSlug] || 'Blok M'}`
                            : 'Scan QR atau Ambil di Bar'}
                      </small>
                    </span>
                  </span>
                  <strong className="cw-to-dock__price">{formatIDR(totals.total)} →</strong>
                </button>
              </div>
            )}
          </main>
        )}

        <nav className="cw-to-tabbar" aria-label="Navigasi utama Semampire">
          <div className="cw-to-tabbar__inner">
            <button
              type="button"
              className="cw-to-tabbar__item"
              aria-current={appTab === 'menu' && !trackedOrder ? 'page' : undefined}
              onClick={() => {
                setTrackedOrder(null);
                setTrackedOrderId(null);
                setAppTab('menu');
              }}
            >
              <span className="cw-to-tabbar__icon">
                <IconCoffee size={21} />
              </span>
              <span className="cw-to-tabbar__label">Menu</span>
            </button>

            <button
              type="button"
              className="cw-to-tabbar__item"
              aria-current={appTab === 'history' && !trackedOrder ? 'page' : undefined}
              onClick={() => {
                setTrackedOrder(null);
                setTrackedOrderId(null);
                setAppTab('history');
              }}
            >
              <span className="cw-to-tabbar__icon">
                <IconReceipt size={21} />
                {orderHistory.length > 0 && (
                  <span
                    className={`cw-to-tabbar__badge${activeOrdersCount > 0 ? ' cw-to-tabbar__badge--live' : ''}`}
                  >
                    {activeOrdersCount > 0 ? activeOrdersCount : orderHistory.length}
                  </span>
                )}
              </span>
              <span className="cw-to-tabbar__label">Riwayat</span>
            </button>

            <button
              type="button"
              className="cw-to-tabbar__item"
              aria-current={appTab === 'account' && !trackedOrder ? 'page' : undefined}
              onClick={() => {
                setTrackedOrder(null);
                setTrackedOrderId(null);
                setAppTab('account');
              }}
            >
              <span className="cw-to-tabbar__icon">
                <IconUsersOutline size={21} />
                {customer && <span className="cw-to-tabbar__dot" aria-hidden="true" />}
              </span>
              <span className="cw-to-tabbar__label">
                {customer ? customer.name.split(' ')[0] : 'Member'}
              </span>
            </button>
          </div>
        </nav>
      </div>

      <dialog
        ref={tableDialogRef}
        className="cw-to-dialog"
        closedby="any"
        aria-labelledby="to-scan-title"
        onClick={(e) => {
          if (e.target === tableDialogRef.current) closeTableSheet();
        }}
        onClose={closeTableSheet}
      >
        <div ref={tableBoxRef} className="cw-to-dialog__box cw-to-dialog__box--sticky">
          <div className="cw-to-dialog__sticky-top cw-to-sheet-handle" {...tableSwipe.handleProps}>
            <button
              type="button"
              className="cw-to-sheet-grabber-btn"
              aria-label="Geser ke bawah atau ketuk untuk menutup"
              onClick={tableSwipe.onGrabberClick}
            >
              <span className="cw-to-sheet-grabber" aria-hidden="true" />
            </button>
            <div className="cw-to-dialog__head">
              <div>
                <p className="cw-to-dialog__eyebrow">Lokasi &amp; Cara Pesan</p>
                <h1 id="to-scan-title" className="cw-to-dialog__title">
                  Pilih Cabang Semampire
                </h1>
              </div>
              <button
                type="button"
                className="cw-to-dialog__close"
                aria-label="Tutup pilihan cabang"
                onClick={closeTableSheet}
              >
                <IconClose size={16} />
              </button>
            </div>
          </div>

          <div className="cw-to-dialog__scroll">
            {(() => {
              const selectedMode = branchServiceModes[modalBranch] || 'both';
              const selectedName = OUTLET_LABELS[modalBranch] || 'Blok M';
              const isSeatedHere = Boolean(tableNumber) && activeOutletSlug === modalBranch && selectedMode !== 'pickup_only';
              const branchOptions = [
                { slug: 'blok-m', name: 'Blok M', mode: branchServiceModes['blok-m'] || 'both' },
                { slug: 'subud', name: 'Wisma Subud', mode: branchServiceModes.subud || 'both' },
              ];
              const modeSubtitle = (m) =>
                m === 'pickup_only'
                  ? 'Ambil sendiri di bar'
                  : m === 'table_only'
                    ? 'Diantar ke meja'
                    : 'Meja / Ambil di bar';

              return (
                <div className="cw-to-loc-flow">
                  <div className="cw-to-loc-section">
                    <span className="cw-to-loc-step">1. Cabang yang Anda kunjungi</span>
                    <div className="cw-to-pickup-branches" role="group" aria-label="Pilih cabang">
                      {branchOptions.map((b) => {
                        const isSelected = modalBranch === b.slug;
                        return (
                          <button
                            key={b.slug}
                            type="button"
                            className={`cw-to-pickup-branch${isSelected ? ' cw-to-pickup-branch--active' : ''}`}
                            aria-pressed={isSelected}
                            onClick={() => {
                              stopCamera();
                              setCameraStatus('');
                              setModalBranch(b.slug);
                            }}
                          >
                            <span className="cw-to-branch-head">
                              <strong>{b.name}</strong>
                              {isSelected && <IconCheck size={14} />}
                            </span>
                            <small>{modeSubtitle(b.mode)}</small>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="cw-to-loc-section">
                    <span className="cw-to-loc-step">2. Cara pesan di {selectedName}</span>

                    {selectedMode === 'pickup_only' ? (
                      <div className="cw-to-loc-panel">
                        <div className="cw-to-pickup-box__head">
                          <span className="cw-to-pickup-box__icon" aria-hidden="true">
                            <IconCoffee size={18} />
                          </span>
                          <div>
                            <strong>Ambil Sendiri di Bar</strong>
                            <p>
                              Pesan langsung dari HP, lalu ambil di bar saat nama Anda dipanggil barista.
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="cw-to-btn-primary"
                          onClick={() => selectPickupOutlet(modalBranch)}
                        >
                          Lanjut Pesan di {selectedName}
                        </button>
                      </div>
                    ) : (
                      <div className="cw-to-loc-actions">
                        {isSeatedHere && (
                          <div className="cw-to-verified-pill" role="status">
                            <IconCheck size={14} />
                            <span>
                              Terhubung ke <strong>Meja {tableNumber}</strong> · {selectedName}
                            </span>
                          </div>
                        )}

                        <div className="cw-to-scanner">
                          {cameraActive ? (
                            <div className="cw-to-scanner__active">
                              <div className="cw-to-scanner__frame">
                                <video ref={videoRef} playsInline muted className="cw-to-scanner__video" />
                                <span className="cw-to-scanner__reticle" aria-hidden="true">
                                  <span className="cw-to-scanner__beam" />
                                </span>
                              </div>
                              <p className="cw-to-scanner__live-hint">
                                Arahkan kamera ke stiker QR di meja Anda...
                              </p>
                              <button
                                type="button"
                                className="cw-to-scanner__stop"
                                onClick={stopCamera}
                              >
                                Tutup Kamera
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              className="cw-to-scanner__hero"
                              onClick={startQrCamera}
                            >
                              <span className="cw-to-scanner__hero-icon" aria-hidden="true">
                                <IconQrCode size={22} />
                              </span>
                              <span className="cw-to-scanner__hero-copy">
                                <strong>{isSeatedHere ? 'Ganti Meja · Scan QR' : 'Scan QR di Meja'}</strong>
                                <small>Pesanan diantar langsung ke meja Anda</small>
                              </span>
                              <span className="cw-to-scanner__hero-cta">Scan</span>
                            </button>
                          )}
                          {cameraStatus && (
                            <p className="cw-to-scanner__status" role="status">
                              {cameraStatus}
                            </p>
                          )}
                        </div>

                        {selectedMode === 'both' && (
                          <button
                            type="button"
                            className="cw-to-loc-alt-btn"
                            onClick={() => selectPickupOutlet(modalBranch)}
                          >
                            <span className="cw-to-pickup-box__icon" aria-hidden="true">
                              <IconCoffee size={17} />
                            </span>
                            <span className="cw-to-loc-alt-btn__copy">
                              <strong>Ambil Sendiri di Bar</strong>
                              <small>Tanpa scan QR — nama dipanggil saat siap</small>
                            </span>
                            <span className="cw-to-loc-alt-btn__cta">Pilih</span>
                          </button>
                        )}

                        {isSeatedHere && (
                          <button
                            type="button"
                            className="cw-btn cw-btn--subtle"
                            onClick={closeTableSheet}
                          >
                            Lanjut Pesan (Meja {tableNumber})
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}
          </div>
        </div>
      </dialog>

      <dialog
        ref={checkoutDialogRef}
        className="cw-to-dialog cw-to-dialog--checkout"
        closedby="any"
        aria-labelledby="to-dialog-title"
        onClick={(e) => {
          if (e.target === checkoutDialogRef.current) closeCheckoutSheet();
        }}
        onClose={() => setSheetStep('closed')}
      >
        <div ref={checkoutBoxRef} className="cw-to-dialog__box cw-to-dialog__box--sticky">
          <div
            className="cw-to-dialog__sticky-top cw-to-sheet-handle"
            {...checkoutSwipe.handleProps}
          >
            <button
              type="button"
              className="cw-to-sheet-grabber-btn"
              aria-label="Geser ke bawah atau ketuk untuk menutup"
              disabled={submitting}
              onClick={checkoutSwipe.onGrabberClick}
            >
              <span className="cw-to-sheet-grabber" aria-hidden="true" />
            </button>
            <div className="cw-to-dialog__head">
              <div>
                <p className="cw-to-dialog__eyebrow">
                  {isPickupMode
                    ? `Ambil di Bar · ${OUTLET_LABELS[activeOutletSlug] || 'Blok M'}`
                    : `Meja ${tableNumber} · ${OUTLET_LABELS[activeOutletSlug] || 'Blok M'}`}
                </p>
                <h1 id="to-dialog-title" className="cw-to-dialog__title">
                  {sheetStep === 'qris' ? 'Pembayaran QRIS' : 'Ringkasan Pesanan'}
                </h1>
              </div>
              <button
                type="button"
                className="cw-to-dialog__close"
                aria-label="Tutup"
                disabled={submitting}
                onClick={closeCheckoutSheet}
              >
                <IconClose size={16} />
              </button>
            </div>
          </div>

          <div className="cw-to-dialog__scroll">
            {submitError && (
              <p className="cw-pos-error" role="alert">
                {submitError}
              </p>
            )}

          {sheetStep === 'review' && (
            <div className="cw-to-review">
              <div className="cw-to-review__card">
                <ul className="cw-to-review__items" role="list">
                  {liveCart.map((item) => {
                    const isEditing = editingNoteId === item.id;
                    const isPastry = item.catSlug === 'pastry';
                    const quickNotes = isPastry ? QUICK_NOTES_PASTRY : QUICK_NOTES_DRINK;
                    return (
                      <li key={item.id} className="cw-to-review__item">
                        <div className="cw-to-review__row">
                          <div className="cw-to-review__lead">
                            {item.thumbnail && (
                              <img
                                src={item.thumbnail}
                                alt=""
                                width={48}
                                height={48}
                                className="cw-to-review__thumb"
                              />
                            )}
                            <div className="cw-to-review__meta">
                              <p className="cw-to-review__name">{item.name}</p>
                              <p className="cw-to-review__price">{formatIDR(item.price * item.qty)}</p>
                              {item.note && !isEditing && (
                                <p className="cw-to-review__note">Catatan: {item.note}</p>
                              )}
                            </div>
                          </div>
                          <div className="cw-to-stepper cw-to-stepper--subtle">
                            <button
                              type="button"
                              aria-label={`Kurangi ${item.name}`}
                              onClick={() => updateQty(item.id, -1)}
                            >
                              {item.qty === 1 ? <IconTrash size={13} /> : <IconMinus size={13} />}
                            </button>
                            <span>{item.qty}</span>
                            <button
                              type="button"
                              aria-label={`Tambah ${item.name}`}
                              onClick={() => updateQty(item.id, 1)}
                            >
                              <IconPlus size={13} />
                            </button>
                          </div>
                        </div>

                        <button
                          type="button"
                          className="cw-to-note-btn"
                          onClick={() => setEditingNoteId(isEditing ? null : item.id)}
                        >
                          {isEditing
                            ? 'Selesai'
                            : item.note
                              ? 'Ubah catatan'
                              : '+ Tambah catatan'}
                        </button>

                        {isEditing && (
                          <div className="cw-to-note-box">
                            <div className="cw-to-note-chips">
                              {quickNotes.map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  onClick={() =>
                                    updateNote(
                                      item.id,
                                      item.note ? `${item.note}, ${preset}` : preset
                                    )
                                  }
                                >
                                  {preset}
                                </button>
                              ))}
                            </div>
                            <input
                              type="text"
                              placeholder={
                                isPastry
                                  ? 'Catatan pesanan (mis. hangatkan)...'
                                  : 'Catatan untuk barista (mis. less ice)...'
                              }
                              value={item.note}
                              onChange={(e) => updateNote(item.id, e.target.value)}
                              maxLength={60}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              <div className="cw-to-field-group">
                <div className="cw-to-field-head">
                  <label htmlFor="to-customer-name" className="cw-to-field-label">
                    Nama Pemesan
                  </label>
                  <span className={isPickupMode ? 'cw-to-field-req' : 'cw-to-field-opt'}>
                    {isPickupMode ? 'Wajib diisi' : 'Opsional'}
                  </span>
                </div>
                <input
                  id="to-customer-name"
                  type="text"
                  className="cw-to-input-clean"
                  placeholder={
                    isPickupMode
                      ? 'Masukkan nama untuk panggilan pesanan'
                      : `Masukkan nama Anda (Meja ${tableNumber})`
                  }
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  required={isPickupMode}
                  maxLength={40}
                />
              </div>

              <div className="cw-to-pay-section">
                <span className="cw-to-section-caption">Metode Pembayaran</span>
                <div className="cw-to-pay-card" role="note" aria-label="Metode pembayaran QRIS">
                  <div className="cw-to-pay-card__top">
                    <span className="cw-to-pay-card__icon" aria-hidden="true">
                      <IconQrCode size={18} />
                    </span>
                    <div className="cw-to-pay-card__copy">
                      <strong>QRIS</strong>
                      <small>Semua mobile banking &amp; e-wallet</small>
                    </div>
                    <span className="cw-to-pay-card__status">
                      <IconCheck size={12} />
                      <span>Aktif</span>
                    </span>
                  </div>
                  <p className="cw-to-pay-card__foot">
                    Pembayaran tunai dan kartu tersedia langsung di kasir.
                  </p>
                </div>
              </div>

              <dl className="cw-to-totals cw-to-totals--card">
                <div>
                  <dt>Subtotal</dt>
                  <dd>{formatIDR(totals.subtotal)}</dd>
                </div>
                <div>
                  <dt>Pajak PB1 (10%)</dt>
                  <dd>{formatIDR(totals.tax)}</dd>
                </div>
                <div className="cw-to-totals__grand">
                  <dt>Total Pembayaran</dt>
                  <dd>{formatIDR(totals.total)}</dd>
                </div>
              </dl>

              <button
                type="button"
                className="cw-to-btn-primary"
                disabled={liveCart.length === 0 || submitting}
                onClick={handleProceedPayment}
              >
                {submitting
                  ? 'Menyiapkan Kode QRIS...'
                  : `Bayar via QRIS · ${formatIDR(totals.total)}`}
              </button>
            </div>
          )}

          {sheetStep === 'qris' && (
            <div className="cw-to-qris">
              <div className="cw-to-qris-card">
                <p className="cw-to-qris__merchant">
                  {qrisInfo.merchantName} ·{' '}
                  {isPickupMode
                    ? `AMBIL DI BAR (${(OUTLET_LABELS[activeOutletSlug] || 'Blok M').toUpperCase()})`
                    : `MEJA ${tableNumber}`}
                </p>
                <p className="cw-to-qris__amount">{formatIDR(totals.total)}</p>

                <div className="cw-to-qris__code">
                  {bcaQrisLoading ? (
                    <p style={{ padding: '72px 12px', fontSize: '0.84rem', color: '#6e6e73' }}>
                      Menyiapkan kode QRIS...
                    </p>
                  ) : qrisPayload ? (
                    <QrCodeSvg
                      value={qrisPayload}
                      size={210}
                      darkColor="#09090b"
                      label={`QRIS ${qrisInfo.acquirer} sebesar ${formatIDR(totals.total)}`}
                    />
                  ) : qrisInfo.qrCodeUrl ? (
                    <img
                      src={qrisInfo.qrCodeUrl}
                      alt={`QRIS ${qrisInfo.acquirer} sebesar ${formatIDR(totals.total)}`}
                      width={210}
                      height={210}
                      style={{ display: 'block', borderRadius: 8 }}
                    />
                  ) : null}
                </div>

                <div className="cw-to-qris__status-pill" role="status" aria-live="polite">
                  <span className="cw-to-qris__pulse" aria-hidden="true" />
                  <span>
                    {qrisInfo.isAutoSnap
                      ? qrisInfo.provider === 'midtrans'
                        ? `${qrisInfo.mode === 'sandbox' ? 'Sandbox · ' : ''}Menunggu pembayaran otomatis · ${formatCountdown(qrisCountdown)}`
                        : `Menunggu verifikasi otomatis BCA · ${formatCountdown(qrisCountdown)}`
                      : `Menunggu konfirmasi pembayaran · ${formatCountdown(qrisCountdown)}`}
                  </span>
                </div>

                <p className="cw-to-qris__hint">
                  Scan QR dari m-Banking atau e-Wallet. Nominal {formatIDR(totals.total)} sudah terkunci
                  dan halaman otomatis lanjut setelah pembayaran diterima.
                </p>
              </div>

              <button
                type="button"
                className="cw-btn cw-btn--subtle"
                disabled={submitting}
                onClick={() => cancelPendingQris('review')}
              >
                Batalkan &amp; Ubah Pesanan
              </button>
            </div>
          )}
          </div>
        </div>
      </dialog>
      <CustomerPwaModal
        open={installModalOpen}
        inOrderPage
        onClose={() => {
          setInstallModalOpen(false);
          if (installParam) {
            const next = new URLSearchParams(searchParams);
            next.delete('install');
            setSearchParams(next, { replace: true });
          }
        }}
      />
    </div>
  );
}
