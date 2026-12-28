import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import '../styles/pos.css';
import {
  IconCash,
  IconCheck,
  IconChevronLeft,
  IconClose,
  IconCreditCard,
  IconDownload,
  IconExternalLink,
  IconMinus,
  IconPlus,
  IconPrinter,
  IconQrCode,
  IconReceipt,
  IconSearch,
  IconTag,
  IconTrash,
  IconUsersOutline,
} from '../components/Icons';
import { usePageTitle } from '../components/Layout';
import {
  PosInventoryView,
  PosLoginGate,
  PosProfitView,
  PosShiftView,
  PosUsersView,
  PosVoidDialog,
  ROLE_LABELS,
} from '../components/PosBackoffice';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { ProductThumb } from '../components/ProductThumb';
import { PwaInstallButton } from '../components/PwaInstallButton';
import { useUiFeedback } from '../components/UiFeedback';
import { products } from '../data/products';
import { siteConfig } from '../data/site';
import {
  downloadCsv,
  MODIFIER_GROUPS,
  OUTLET_LABELS,
  OUTLETS,
  resolveModifiers,
} from '../utils/modifiers';
import { usePwaInstall } from '../utils/pwa';
import {
  buildQrisPayload,
  buildTableOrderUrl,
  CATEGORY_LABELS,
  computeTotals,
  DEFAULT_TABLES,
  formatIDR,
  generateEdcApproval,
  generateOrderNumber,
  getDefaultPrice,
  getQuickCashOptions,
  ORDER_STATUS_META,
  playOrderChime,
  resolveBranchQrisStatic,
} from '../utils/pos';
import {
  clearOfflineUserSnapshot,
  createOfflineQueueEntry,
  enqueueOfflineOrder,
  isNetworkError,
  loadOfflineQueue,
  loadOfflineSnapshot,
  makeIdempotencyKey,
  removeOfflineOrder,
  saveOfflineSnapshot,
  updateOfflineOrderError,
} from '../utils/offlinePos';
import { posApi } from '../utils/posApi';
import { buildQrSvgString } from '../utils/qr';

const QUICK_NOTES = ['Less Ice', 'Less Sugar', 'Normal Ice', 'No Sugar', 'Hot'];
const CAT_ORDER = ['all', 'coffee', 'non-coffee', 'pastry'];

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
    return iso;
  }
}

function formatCountdown(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function PaymentBadge({ payment, status }) {
  if (status === 'voided' || status === 'refunded') {
    return (
      <span className="cw-pos-badge cw-pos-badge--void">
        {status === 'refunded' ? 'Refund' : 'Void'}
      </span>
    );
  }
  if (status === 'open_bill') {
    return <span className="cw-pos-badge cw-pos-badge--unpaid">Open Bill</span>;
  }
  const method = payment?.method;
  if (method === 'staff_tab') {
    if (payment?.paid === false) {
      return <span className="cw-pos-badge cw-pos-badge--staff">Kasbon Staf</span>;
    }
    return (
      <span className="cw-pos-badge cw-pos-badge--staff-paid">
        {payment?.label || 'Kasbon · Lunas'}
      </span>
    );
  }
  if (payment?.paid === false) {
    return (
      <span className="cw-pos-badge cw-pos-badge--unpaid">
        {method === 'qris' ? 'Menunggu QRIS' : 'Bayar di Kasir'}
      </span>
    );
  }
  if (method === 'split') {
    return <span className="cw-pos-badge cw-pos-badge--edc">{payment.label || 'Split Bill'}</span>;
  }
  if (method === 'qris') {
    return <span className="cw-pos-badge cw-pos-badge--qris">{payment.label || 'QRIS Dinamis'}</span>;
  }
  if (method === 'edc_bca') {
    return (
      <span className="cw-pos-badge cw-pos-badge--edc">
        EDC BCA · {payment.channelLabel || 'Debit'}
      </span>
    );
  }
  return <span className="cw-pos-badge cw-pos-badge--cash">Tunai</span>;
}

const RECEIPT_BRANCH_INFO = {
  'blok-m': {
    name: 'SEMAMPIRE BLOK M',
    address: 'Jl. Palatehan II, Melawai · Jakarta Selatan',
    instagram: '@semampire',
  },
  subud: {
    name: 'SEMAMPIRE WISMA SUBUD',
    address: 'Wisma Subud, Cilandak · Jakarta Selatan',
    instagram: '@semampiresubud',
  },
};

function ReceiptView({ order, cashierName = '' }) {
  if (!order) return null;
  const branch = RECEIPT_BRANCH_INFO[order.outletSlug] || RECEIPT_BRANCH_INFO['blok-m'];
  const queueNo = String(order.orderNumber || '').split('-').pop() || '001';
  const totalQty = (order.items || []).reduce((acc, it) => acc + (Number(it.qty) || 1), 0);
  const isVoid = order.status === 'voided' || order.status === 'refunded';
  const isStaffTab = order.payment?.method === 'staff_tab';
  const isPaid = order.payment?.paid !== false && !isVoid;
  const modeBadge = order.tableNumber
    ? `MEJA ${order.tableNumber}`
    : order.source === 'table' || order.orderType === 'takeaway'
      ? 'AMBIL DI BAR'
      : 'DINE IN';
  const payMethodLabel =
    order.payment?.label === 'QRIS Meja' && !order.tableNumber
      ? 'QRIS Pick-Up'
      : order.payment?.label || 'Tunai';
  const receiptQrValue = `SEMAMPIRE|${order.orderNumber}|${order.outletSlug || 'blok-m'}|${order.total}`;

  return (
    <div className="cw-pos-receipt" id="cw-pos-printable-receipt">
      <div className="cw-pos-receipt__head">
        <img
          src={siteConfig.logoWide}
          alt="Semampire Coffee"
          height="28"
          className="cw-pos-receipt__wordmark"
        />
        <p className="cw-pos-receipt__brand">{branch.name}</p>
        <p className="cw-pos-receipt__addr">{branch.address}</p>
      </div>

      <div className="cw-pos-receipt__ticket-bar">
        <div>
          <span className="cw-pos-receipt__ticket-mode">{modeBadge}</span>
          <strong className="cw-pos-receipt__ticket-no">Antrean #{queueNo}</strong>
        </div>
        <span
          className={`cw-pos-receipt__stamp${
            isVoid
              ? ' cw-pos-receipt__stamp--void'
              : isPaid
                ? ' cw-pos-receipt__stamp--paid'
                : isStaffTab
                  ? ' cw-pos-receipt__stamp--staff'
                  : ' cw-pos-receipt__stamp--unpaid'
          }`}
        >
          {isVoid ? 'DIBATALKAN' : isPaid ? 'LUNAS' : isStaffTab ? 'KASBON STAF' : 'BELUM LUNAS'}
        </span>
      </div>

      <dl className="cw-pos-receipt__meta">
        <div>
          <dt>No. Transaksi</dt>
          <dd>{order.orderNumber}</dd>
        </div>
        <div>
          <dt>Waktu</dt>
          <dd>{formatDateTime(order.createdAt)} WIB</dd>
        </div>
        <div>
          <dt>Layanan</dt>
          <dd>
            {order.tableNumber
              ? `Meja ${order.tableNumber}${order.source === 'table' ? ' · Self-Order' : order.orderType === 'takeaway' ? ' · Takeaway' : ' · Dine In'}`
              : order.source === 'table'
                ? 'Pick-Up · Ambil di Bar'
                : order.orderType === 'takeaway'
                  ? 'Takeaway'
                  : 'Dine In'}
          </dd>
        </div>
        <div>
          <dt>Kasir</dt>
          <dd>{order.source === 'table' ? 'Semampire Order App' : cashierName || 'Kasir POS'}</dd>
        </div>
        {order.customerName && (
          <div>
            <dt>Atas Nama</dt>
            <dd>{order.customerName}</dd>
          </div>
        )}
      </dl>

      <div className="cw-pos-receipt__section">
        <div className="cw-pos-receipt__cols" aria-hidden="true">
          <span>ITEM ({totalQty})</span>
          <span>JUMLAH</span>
        </div>
        <ul className="cw-pos-receipt__items" role="list">
          {order.items.map((item, idx) => (
            <li key={`${item.id}-${idx}`} className="cw-pos-receipt__item">
              <div className="cw-pos-receipt__item-info">
                <span className="cw-pos-receipt__item-name">{item.name}</span>
                <span className="cw-pos-receipt__item-sub">
                  {item.qty} × {formatIDR(item.price)}
                </span>
                {item.note && <span className="cw-pos-receipt__item-note">↳ {item.note}</span>}
              </div>
              <strong className="cw-pos-receipt__item-total">
                {formatIDR(item.price * item.qty)}
              </strong>
            </li>
          ))}
        </ul>
      </div>

      <dl className="cw-pos-receipt__totals">
        <div>
          <dt>Subtotal ({totalQty} item)</dt>
          <dd>{formatIDR(order.subtotal)}</dd>
        </div>
        {order.discount > 0 && (
          <div className="cw-pos-receipt__discount">
            <dt>Diskon</dt>
            <dd>-{formatIDR(order.discount)}</dd>
          </div>
        )}
        {order.tax > 0 && (
          <div>
            <dt>PB1 (10%)</dt>
            <dd>{formatIDR(order.tax)}</dd>
          </div>
        )}
        <div className="cw-pos-receipt__grand">
          <dt>TOTAL BAYAR</dt>
          <dd>{formatIDR(order.total)}</dd>
        </div>
      </dl>

      <dl className="cw-pos-receipt__pay">
        <div>
          <dt>Metode Pembayaran</dt>
          <dd>{payMethodLabel}</dd>
        </div>
        {order.payment?.method === 'split' &&
          Array.isArray(order.payment?.splits) &&
          order.payment.splits.map((s, idx) => (
            <div key={`${s.method}-${idx}`} className="cw-pos-receipt__split-leg">
              <dt>
                • {s.label ? `${s.label} (` : ''}
                {s.method === 'cash'
                  ? 'Tunai'
                  : s.method === 'qris'
                    ? 'QRIS'
                    : s.method === 'edc_bca'
                      ? 'EDC BCA'
                      : s.method}
                {s.label ? ')' : ''}
              </dt>
              <dd>{formatIDR(s.amount)}</dd>
            </div>
          ))}
        {order.payment?.method === 'cash' && order.payment.cashReceived !== undefined && (
          <>
            <div>
              <dt>Uang Diterima</dt>
              <dd>{formatIDR(order.payment.cashReceived)}</dd>
            </div>
            <div>
              <dt>Kembalian</dt>
              <dd>{formatIDR(order.payment.change)}</dd>
            </div>
          </>
        )}
        {order.payment?.approvalCode && (
          <div>
            <dt>Approval / Trace</dt>
            <dd>
              {order.payment.approvalCode}
              {order.payment.traceNo ? ` / ${order.payment.traceNo}` : ''}
            </dd>
          </div>
        )}
        {isStaffTab && (
          <>
            {order.payment?.employeeName && (
              <div>
                <dt>Karyawan</dt>
                <dd>{order.payment.employeeName}</dd>
              </div>
            )}
            {Number(order.payment?.staffDiscountPct) > 0 && (
              <div>
                <dt>Diskon Staf</dt>
                <dd>{order.payment.staffDiscountPct}%</dd>
              </div>
            )}
            {order.payment?.tabNote && (
              <div>
                <dt>Catatan Kasbon</dt>
                <dd>{order.payment.tabNote}</dd>
              </div>
            )}
            {order.payment?.settledAt && (
              <div>
                <dt>Pelunasan</dt>
                <dd>{order.payment.settlementNote || 'Potong Gaji'}</dd>
              </div>
            )}
          </>
        )}
        {order.payment?.refId && (
          <div>
            <dt>No. Referensi</dt>
            <dd>{order.payment.refId}</dd>
          </div>
        )}
      </dl>

      <div className="cw-pos-receipt__footer">
        <div className="cw-pos-receipt__qr">
          <QrCodeSvg value={receiptQrValue} size={58} darkColor="#111114" label="QR Verifikasi Struk" />
        </div>
        <div className="cw-pos-receipt__foot-copy">
          <strong>Terima kasih sudah mampir!</strong>
          <span>Follow {branch.instagram} · Semampire Coffee</span>
          <small>Simpan struk ini sebagai bukti transaksi resmi.</small>
        </div>
      </div>
    </div>
  );
}

export function KasirPage() {
  usePageTitle('Mesin Kasir POS');
  const { isOnline } = usePwaInstall();
  const { confirm, toast } = useUiFeedback();

  // Auth & PostgreSQL backend session state
  const [authChecked, setAuthChecked] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [dbError, setDbError] = useState('');

  const [activeView, setActiveView] = useState('pos');
  const [activeOutlet, setActiveOutlet] = useState(() => {
    try {
      return localStorage.getItem('sm_pos_outlet') === 'subud' ? 'subud' : 'blok-m';
    } catch {
      return 'blok-m';
    }
  });
  const [currentShift, setCurrentShift] = useState(null);
  const [catalogById, setCatalogById] = useState({});
  const [orders, setOrders] = useState([]);
  const [tables, setTables] = useState(DEFAULT_TABLES);
  const [siteFeatures, setSiteFeatures] = useState(() => loadOfflineSnapshot()?.features || {});
  const [midtrans, setMidtrans] = useState({ enabled: false, mode: 'sandbox' });
  const [bcaSnap, setBcaSnap] = useState({ enabled: false, mode: 'sandbox' });
  const [bcaQrisSession, setBcaQrisSession] = useState(null);
  const [bcaQrisLoading, setBcaQrisLoading] = useState(false);
  const [bcaQrisError, setBcaQrisError] = useState('');
  const bcaAutoPaidRef = useRef('');

  // Offline-First Ring 1 Resilience & Closing Sync Queue state
  const [offlineMode, setOfflineMode] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState(() => loadOfflineQueue());
  const [syncingQueue, setSyncingQueue] = useState(false);
  const [offlineDrawerOpen, setOfflineDrawerOpen] = useState(false);
  const offlineDialogRef = useRef(null);
  const syncingRef = useRef(false);

  // Modifier modal, Open Bill settlement, Split Bill & Void modal state
  const modifierDialogRef = useRef(null);
  const [modifierProduct, setModifierProduct] = useState(null);
  const [modTemp, setModTemp] = useState('iced');
  const [modIce, setModIce] = useState('ice-normal');
  const [modSugar, setModSugar] = useState('sugar-normal');
  const [modAddons, setModAddons] = useState([]);
  const [modNote, setModNote] = useState('');
  const [settlingOrder, setSettlingOrder] = useState(null);
  const [voidTargetOrder, setVoidTargetOrder] = useState(null);
  const [pendingVoidOrderIds, setPendingVoidOrderIds] = useState([]);
  const [splitMode, setSplitMode] = useState('items'); // 'items' | 'equal' | 'amount'
  const [splitItemQty, setSplitItemQty] = useState({});
  const [splitItemMethod, setSplitItemMethod] = useState('qris');
  const [splitItemCash, setSplitItemCash] = useState('');
  const [splitItemName, setSplitItemName] = useState('');
  const [splitEqualCount, setSplitEqualCount] = useState(2);
  const [splitEqualMethods, setSplitEqualMethods] = useState(['cash', 'qris', 'qris', 'qris', 'qris', 'qris']);
  const [splitMethod1, setSplitMethod1] = useState('cash');
  const [splitMethod2, setSplitMethod2] = useState('qris');
  const [splitAmount1, setSplitAmount1] = useState('');
  const [staffNames, setStaffNames] = useState([]);
  const [staffTabName, setStaffTabName] = useState('');
  const [staffTabDiscountPct, setStaffTabDiscountPct] = useState(0);
  const [staffTabNote, setStaffTabNote] = useState('');
  const [savingOpenBill, setSavingOpenBill] = useState(false);

  // Table QR & incoming queue state
  const [qrBaseOrigin, setQrBaseOrigin] = useState(() =>
    typeof window !== 'undefined' ? window.location.origin : 'https://semampire.coffee'
  );
  const [newTableNo, setNewTableNo] = useState('');
  const [newTableArea, setNewTableArea] = useState('Subud Courtyard');
  const [tableQueueFilter, setTableQueueFilter] = useState('active');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [incomingBanner, setIncomingBanner] = useState('');
  const [printTarget, setPrintTarget] = useState('receipt');

  // Menu browser state
  const [menuQuery, setMenuQuery] = useState('');
  const [menuCat, setMenuCat] = useState('all');
  const [mobileCartOpen, setMobileCartOpen] = useState(false);

  // Active cart state
  const [cart, setCart] = useState([]);
  const [orderType, setOrderType] = useState('dine-in');
  const [orderIdMode, setOrderIdMode] = useState('name'); // 'name' | 'table'
  const [customerName, setCustomerName] = useState('');
  const [selectedTable, setSelectedTable] = useState('');
  const [identityError, setIdentityError] = useState('');
  const [taxEnabled, setTaxEnabled] = useState(true);
  const [discountInput, setDiscountInput] = useState('');
  const [showDiscount, setShowDiscount] = useState(false);
  const [editingNoteId, setEditingNoteId] = useState(null);

  // Pricing & History filters
  const [priceQuery, setPriceQuery] = useState('');
  const [historyFilter, setHistoryFilter] = useState('all');

  // Checkout dialog state
  const checkoutDialogRef = useRef(null);
  const receiptDialogRef = useRef(null);
  const searchInputRef = useRef(null);
  const customerInputRef = useRef(null);
  const edcTimersRef = useRef([]);

  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [pendingOrderNumber, setPendingOrderNumber] = useState('');
  const [payTab, setPayTab] = useState('qris');
  const [qrisCountdown, setQrisCountdown] = useState(300);

  // EDC BCA state
  const [edcMode, setEdcMode] = useState('ecr');
  const [edcChannel, setEdcChannel] = useState('QRIS EDC');
  const [edcStep, setEdcStep] = useState('idle');
  const [manualApproval, setManualApproval] = useState('');
  const [manualTrace, setManualTrace] = useState('');
  const [manualError, setManualError] = useState('');

  // Cash state
  const [cashInput, setCashInput] = useState('');
  const [receiptOrder, setReceiptOrder] = useState(null);

  // Live clock
  const [clockText, setClockText] = useState(() =>
    new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(new Date())
  );

  useEffect(() => {
    const id = setInterval(() => {
      setClockText(
        new Intl.DateTimeFormat('id-ID', { hour: '2-digit', minute: '2-digit' }).format(new Date())
      );
    }, 30000);
    return () => clearInterval(id);
  }, []);

  const checkSession = useCallback(async () => {
    setDbError('');
    try {
      await posApi.health();
      const { user } = await posApi.me();
      setCurrentUser(user || null);
      setOfflineMode(false);
      if (user) saveOfflineSnapshot({ user });
    } catch (err) {
      // Ring 1 Offline Fallback: automatically hydrate last logged-in cashier & catalog when signal is down
      const snap = loadOfflineSnapshot();
      if (isNetworkError(err) && snap?.user) {
        setCurrentUser(snap.user);
        if (snap.catalogById) setCatalogById(snap.catalogById);
        if (Array.isArray(snap.tables) && snap.tables.length > 0) setTables(snap.tables);
        if (snap.shift) setCurrentShift(snap.shift);
        if (snap.features) setSiteFeatures(snap.features);
        setOfflineMode(true);
        setDbError('');
      } else {
        setDbError(err.message || 'Server API / PostgreSQL tidak dapat dihubungi.');
      }
    } finally {
      setAuthChecked(true);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const lockedOutlet =
    currentUser?.outletSlug && currentUser.outletSlug !== 'all' ? currentUser.outletSlug : null;
  const effectiveOutlet = lockedOutlet || activeOutlet;

  useEffect(() => {
    if (lockedOutlet) setActiveOutlet(lockedOutlet);
  }, [lockedOutlet]);

  const loadWorkspaceData = useCallback(async () => {
    if (!currentUser) return;
    try {
      const [prodRes, ordersRes, tablesRes, shiftRes, publicCatRes, staffTabsRes] = await Promise.all([
        posApi.getProducts(),
        posApi.getOrders(effectiveOutlet),
        posApi.publicTables(),
        posApi.getCurrentShift(effectiveOutlet),
        posApi.publicOrderCatalog().catch(() => null),
        posApi.getStaffTabs(effectiveOutlet, 'all').catch(() => null),
      ]);
      const nextCatalog = Object.fromEntries(prodRes.products.map((p) => [p.product_id, p]));
      const nextTables = Array.isArray(tablesRes.tables) ? tablesRes.tables : tables;
      const nextFeatures =
        publicCatRes?.features && typeof publicCatRes.features === 'object'
          ? publicCatRes.features
          : siteFeatures;
      setCatalogById(nextCatalog);
      setOrders(ordersRes.orders || []);
      setPendingVoidOrderIds(
        Array.isArray(ordersRes.pendingVoidOrderIds) ? ordersRes.pendingVoidOrderIds : []
      );
      if (Array.isArray(staffTabsRes?.staffNames)) {
        setStaffNames(staffTabsRes.staffNames);
      }
      setCurrentShift(shiftRes.shift || null);
      if (Array.isArray(tablesRes.tables)) {
        setTables(tablesRes.tables);
      }
      if (publicCatRes?.features) {
        setSiteFeatures(publicCatRes.features);
      }
      if (publicCatRes?.midtrans) {
        setMidtrans(publicCatRes.midtrans);
      }
      if (publicCatRes?.bcaSnap) {
        setBcaSnap(publicCatRes.bcaSnap);
      }
      setOfflineMode(false);
      saveOfflineSnapshot({
        user: currentUser,
        outletSlug: effectiveOutlet,
        catalogById: nextCatalog,
        tables: nextTables,
        shift: shiftRes.shift || null,
        features: nextFeatures,
      });
    } catch (err) {
      if (err.status === 401) {
        setCurrentUser(null);
      } else if (isNetworkError(err)) {
        setOfflineMode(true);
      }
    }
  }, [currentUser, effectiveOutlet]);

  const syncOfflineQueue = useCallback(
    async ({ silent = false } = {}) => {
      if (syncingRef.current) return;
      const pending = loadOfflineQueue();
      if (pending.length === 0) {
        if (!silent) toast.info('Semua transaksi sudah tersinkron.');
        return;
      }
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        if (!silent) {
          toast.error('Masih Offline', 'Nyalakan internet / hotspot terlebih dahulu untuk menyinkronkan antrean.');
        }
        return;
      }
      syncingRef.current = true;
      setSyncingQueue(true);
      let syncedCount = 0;
      let failedCount = 0;
      let authExpired = false;
      let networkDropped = false;

      try {
        // Sync oldest transactions first to preserve chronological sequence & shift accounting
        const chronological = [...pending].reverse();
        for (const entry of chronological) {
          try {
            await posApi.createOrder(entry.payload);
            const next = removeOfflineOrder(entry.idempotencyKey);
            setOfflineQueue(next);
            syncedCount += 1;
          } catch (err) {
            if (err.status === 401) {
              authExpired = true;
              break;
            }
            if (isNetworkError(err)) {
              networkDropped = true;
              setOfflineMode(true);
              break;
            }
            failedCount += 1;
            const next = updateOfflineOrderError(entry.idempotencyKey, err.message || 'Gagal sinkron');
            setOfflineQueue(next);
          }
        }

        if (syncedCount > 0) {
          setOfflineMode(false);
          await loadWorkspaceData();
          toast.success(
            `${syncedCount} transaksi offline tersinkron ke web!`,
            failedCount > 0
              ? `${failedCount} transaksi perlu dicek di Antrean Offline.`
              : 'Stok bahan baku & kas laci shift otomatis terupdate.'
          );
        } else if (authExpired) {
          toast.error(
            'Sesi kasir habis — login ulang untuk sinkron',
            `${loadOfflineQueue().length} transaksi offline tetap tersimpan aman di perangkat.`
          );
          setCurrentUser(null);
        } else if (networkDropped && !silent) {
          toast.error('Koneksi terputus saat sinkronisasi', 'Transaksi aman di antrean, coba lagi saat sinyal stabil.');
        } else if (failedCount > 0 && !silent) {
          toast.error(`${failedCount} transaksi gagal sinkron`, 'Buka Antrean Offline untuk melihat detailnya.');
        }
      } finally {
        syncingRef.current = false;
        setSyncingQueue(false);
      }
    },
    [loadWorkspaceData, toast]
  );

  // Auto-sync offline queue the moment internet reconnects
  useEffect(() => {
    if (!currentUser || !isOnline) return;
    if (loadOfflineQueue().length > 0) {
      syncOfflineQueue({ silent: true });
    } else if (offlineMode) {
      loadWorkspaceData();
    }
  }, [isOnline, currentUser, offlineMode, syncOfflineQueue, loadWorkspaceData]);

  useEffect(() => {
    const dlg = offlineDialogRef.current;
    if (!dlg) return;
    if (offlineDrawerOpen && !dlg.open) dlg.showModal();
    else if (!offlineDrawerOpen && dlg.open) dlg.close();
  }, [offlineDrawerOpen]);

  const handleChangeOutlet = (slug) => {
    if (lockedOutlet) return;
    setActiveOutlet(slug);
    setSelectedTable('');
    setIdentityError('');
    try {
      localStorage.setItem('sm_pos_outlet', slug);
    } catch {
      // ignore storage errors
    }
  };

  const resolvedCustomerName = orderIdMode === 'name' ? customerName.trim() : '';
  const resolvedTableNumber = orderIdMode === 'table' ? selectedTable.trim() : '';
  const hasOrderIdentity = Boolean(resolvedCustomerName || resolvedTableNumber);

  useEffect(() => {
    loadWorkspaceData();
  }, [loadWorkspaceData]);

  // Real-time SSE push from PostgreSQL backend (cross-device live updates!)
  useEffect(() => {
    if (!currentUser) return undefined;
    let bannerTimer = null;
    const unsubscribe = posApi.subscribeEvents((evt) => {
      loadWorkspaceData();
      if (evt?.type === 'new-table-order') {
        if (evt.payload?.outletSlug && evt.payload.outletSlug !== effectiveOutlet) return;
        if (soundEnabled) playOrderChime();
        const meja = evt.payload?.tableNumber || '';
        const orderNo = evt.payload?.orderNumber || '';
        setIncomingBanner(
          meja
            ? `Pesanan baru masuk dari Meja ${meja} (${orderNo})`
            : `Pesanan Ambil di Bar baru masuk (${orderNo})`
        );
        clearTimeout(bannerTimer);
        bannerTimer = setTimeout(() => setIncomingBanner(''), 8000);
      }
    });
    return () => {
      clearTimeout(bannerTimer);
      unsubscribe();
    };
  }, [currentUser, effectiveOutlet, soundEnabled, loadWorkspaceData]);

  // Role permissions
  const role = currentUser?.role || 'kasir';
  const canManageOps = role === 'manager' || role === 'owner';
  const isOwner = role === 'owner';

  // Ensure activeView is allowed if user switches accounts
  useEffect(() => {
    if (!currentUser) return;
    const allowed = new Set(['pos', 'tables', 'shift', 'history']);
    if (canManageOps) {
      allowed.add('table-qr');
      allowed.add('inventory');
    }
    if (isOwner) {
      allowed.add('profit');
      allowed.add('prices');
      allowed.add('users');
    }
    if (!allowed.has(activeView)) setActiveView('pos');
  }, [currentUser, canManageOps, isOwner, activeView]);

  // Keyboard shortcut "/" to focus menu search
  useEffect(() => {
    const onKeyDown = (e) => {
      if (
        currentUser &&
        activeView === 'pos' &&
        e.key === '/' &&
        !checkoutOpen &&
        !receiptOrder &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [currentUser, activeView, checkoutOpen, receiptOrder]);

  const clearEdcTimers = useCallback(() => {
    for (const t of edcTimersRef.current) clearTimeout(t);
    edcTimersRef.current = [];
  }, []);

  useEffect(() => () => clearEdcTimers(), [clearEdcTimers]);

  // Merge live PostgreSQL catalog (including newly added Admin CMS items & uploaded photos) with static baseline
  const pricedProducts = useMemo(() => {
    const staticById = Object.fromEntries(products.map((p) => [p.id, p]));
    const dbRows = Object.values(catalogById);
    const list =
      dbRows.length > 0
        ? dbRows.map((db) => {
            const base = staticById[db.product_id];
            const catSlug = db.category_slug || base?.categories?.[0]?.slug || 'coffee';
            const img = db.image_url || base?.thumbnail || '/images/menu-kopi-susu.jpg';
            const stockQty = db.stock_qty;
            return {
              id: db.product_id,
              slug: db.slug || base?.slug || `menu-${db.product_id}`,
              name: db.name,
              thumbnail: img,
              image: img,
              categories: [{ slug: catSlug, name: CATEGORY_LABELS[catSlug] || 'Menu' }],
              catSlug,
              catLabel: CATEGORY_LABELS[catSlug] || 'Menu',
              defaultPrice: base ? getDefaultPrice(base) : db.price,
              price: db.price,
              hpp: db.hpp ?? 0,
              hppMode: db.hpp_mode || 'manual',
              recipeCount: db.recipe_count || 0,
              stockQty,
              isAvailable: db.is_available && (stockQty === null || stockQty > 0),
            };
          })
        : products.map((p) => {
            const defaultPrice = getDefaultPrice(p);
            const catSlug = p.categories[0]?.slug || 'coffee';
            return {
              ...p,
              catSlug,
              catLabel: CATEGORY_LABELS[catSlug] || p.categories[0]?.name || 'Menu',
              defaultPrice,
              price: defaultPrice,
              hpp: 0,
              stockQty: null,
              isAvailable: true,
            };
          });
    return list.sort((a, b) => a.name.localeCompare(b.name));
  }, [catalogById]);

  const productById = useMemo(
    () => Object.fromEntries(pricedProducts.map((p) => [p.id, p])),
    [pricedProducts]
  );

  const catCounts = useMemo(() => {
    const counts = { all: pricedProducts.length };
    for (const p of pricedProducts) counts[p.catSlug] = (counts[p.catSlug] || 0) + 1;
    return counts;
  }, [pricedProducts]);

  const filteredMenu = useMemo(() => {
    const q = menuQuery.trim().toLowerCase();
    return pricedProducts.filter((p) => {
      if (menuCat !== 'all' && p.catSlug !== menuCat) return false;
      if (q && !p.name.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [pricedProducts, menuCat, menuQuery]);

  const liveCart = useMemo(
    () =>
      cart.map((item) => {
        const basePrice = productById[item.id]?.price ?? item.basePrice ?? item.price;
        const mod = resolveModifiers(item.modifiers);
        return {
          ...item,
          basePrice,
          price: basePrice + mod.priceDelta,
          modifierLabel: mod.summary,
        };
      }),
    [cart, productById]
  );

  const cartQtyById = useMemo(() => {
    const map = {};
    for (const i of liveCart) map[i.id] = (map[i.id] || 0) + i.qty;
    return map;
  }, [liveCart]);

  const totalItems = useMemo(() => liveCart.reduce((s, i) => s + i.qty, 0), [liveCart]);

  const totals = useMemo(
    () =>
      computeTotals(liveCart, {
        discountAmount: showDiscount ? Number(discountInput.replace(/\D/g, '')) || 0 : 0,
        taxEnabled,
      }),
    [liveCart, showDiscount, discountInput, taxEnabled]
  );

  const checkoutTotal = settlingOrder ? settlingOrder.total : totals.total;

  const staffTabPreview = useMemo(() => {
    if (settlingOrder) {
      return {
        discount: Number(settlingOrder.discount) || 0,
        tax: Number(settlingOrder.tax) || 0,
        total: checkoutTotal,
        discountOverride: undefined,
        totalsObj: null,
      };
    }
    const pct = Math.min(100, Math.max(0, Number(staffTabDiscountPct) || 0));
    if (pct <= 0) {
      return {
        discount: totals.discount,
        tax: totals.tax,
        total: totals.total,
        discountOverride: undefined,
        totalsObj: null,
      };
    }
    const pctDiscount = Math.round((totals.subtotal * pct) / 100);
    const nextTotals = computeTotals(liveCart, { discountAmount: pctDiscount, taxEnabled });
    return {
      discount: nextTotals.discount,
      tax: nextTotals.tax,
      total: nextTotals.total,
      discountOverride: nextTotals.discount,
      totalsObj: nextTotals,
    };
  }, [settlingOrder, checkoutTotal, staffTabDiscountPct, totals, liveCart, taxEnabled]);

  useEffect(() => {
    const dlg = modifierDialogRef.current;
    if (!dlg) return;
    if (modifierProduct && !dlg.open) dlg.showModal();
    else if (!modifierProduct && dlg.open) dlg.close();
  }, [modifierProduct]);

  useEffect(() => {
    const dlg = checkoutDialogRef.current;
    if (!dlg) return;
    if (checkoutOpen && !dlg.open) dlg.showModal();
    else if (!checkoutOpen && dlg.open) dlg.close();
  }, [checkoutOpen]);

  useEffect(() => {
    const dlg = receiptDialogRef.current;
    if (!dlg) return;
    if (receiptOrder && !dlg.open) dlg.showModal();
    else if (!receiptOrder && dlg.open) dlg.close();
  }, [receiptOrder]);

  useEffect(() => {
    if (!checkoutOpen || payTab !== 'qris') return undefined;
    const id = setInterval(() => setQrisCountdown((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [checkoutOpen, payTab]);

  // Auto-generate official dynamic QRIS (Midtrans first, then BCA SNAP) when configured & online
  useEffect(() => {
    if (!checkoutOpen || payTab !== 'qris' || checkoutTotal <= 0) {
      setBcaQrisSession(null);
      setBcaQrisLoading(false);
      setBcaQrisError('');
      bcaAutoPaidRef.current = '';
      return undefined;
    }
    if ((!midtrans.enabled && !bcaSnap.enabled) || !isOnline || offlineMode) return undefined;
    let cancelled = false;
    setBcaQrisLoading(true);
    setBcaQrisError('');
    setBcaQrisSession(null);

    const run = async () => {
      if (midtrans.enabled) {
        try {
          const mtRes = await posApi.createMidtransQris({
            amount: checkoutTotal,
            outletSlug: effectiveOutlet,
            customerName: resolvedCustomerName || 'Tamu Kasir',
          });
          if (!cancelled) setBcaQrisSession({ ...mtRes, provider: 'midtrans' });
          return;
        } catch (err) {
          if (!bcaSnap.enabled) {
            if (!cancelled) {
              setBcaQrisError(err.message || 'Midtrans sementara tidak merespons, beralih ke QRIS statis.');
            }
            return;
          }
        }
      }
      if (bcaSnap.enabled) {
        try {
          const bcaRes = await posApi.createBcaQris({ amount: checkoutTotal, outletSlug: effectiveOutlet });
          if (!cancelled) setBcaQrisSession({ ...bcaRes, provider: 'bca_snap' });
        } catch (err) {
          if (!cancelled) {
            setBcaQrisError(err.message || 'BCA SNAP sementara tidak merespons, beralih ke QRIS statis.');
          }
        }
      }
    };

    run().finally(() => {
      if (!cancelled) setBcaQrisLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [checkoutOpen, payTab, checkoutTotal, midtrans.enabled, bcaSnap.enabled, isOnline, offlineMode, effectiveOutlet, resolvedCustomerName]);

  const qrisInfo = useMemo(() => {
    if (bcaQrisSession?.qrContent || bcaQrisSession?.qrCodeUrl) {
      const isMidtrans = bcaQrisSession.provider === 'midtrans';
      return {
        payload: bcaQrisSession.qrContent || '',
        qrCodeUrl: bcaQrisSession.qrCodeUrl || '',
        isLive: true,
        isAutoSnap: true,
        provider: isMidtrans ? 'midtrans' : 'bca_snap',
        snapMode: bcaQrisSession.mode || (isMidtrans ? midtrans.mode : bcaSnap.mode),
        merchantName: 'SEMAMPIRE COFFEE',
        acquirer: isMidtrans ? 'Midtrans' : 'BCA SNAP',
      };
    }
    if (!pendingOrderNumber || checkoutTotal <= 0) {
      return { payload: '', qrCodeUrl: '', isLive: false, isAutoSnap: false, provider: 'static', merchantName: 'SEMAMPIRE COFFEE', acquirer: 'Simulasi' };
    }
    return {
      ...buildQrisPayload({
        staticQris: resolveBranchQrisStatic(siteFeatures, effectiveOutlet),
        orderNumber: pendingOrderNumber,
        amount: checkoutTotal,
      }),
      qrCodeUrl: '',
      isAutoSnap: false,
      provider: 'static',
    };
  }, [bcaQrisSession, midtrans.mode, bcaSnap.mode, siteFeatures, effectiveOutlet, pendingOrderNumber, checkoutTotal]);
  const qrisPayload = qrisInfo.payload;

  const addToCart = (product, modifierIds = [], customNote = '') => {
    if (!product.isAvailable) return;
    const sortedMods = [...modifierIds].sort();
    const mod = resolveModifiers(sortedMods);
    const cleanNote = String(customNote || '').trim();
    const lineKey = `${product.id}|${sortedMods.join(',')}|${cleanNote}`;
    setCart((prev) => {
      const currentProductQty = prev
        .filter((i) => i.id === product.id)
        .reduce((acc, i) => acc + i.qty, 0);
      if (product.stockQty !== null && currentProductQty >= product.stockQty) return prev;
      const existing = prev.find((i) => i.lineKey === lineKey);
      if (existing) {
        return prev.map((i) => (i.lineKey === lineKey ? { ...i, qty: i.qty + 1 } : i));
      }
      return [
        ...prev,
        {
          lineKey,
          id: product.id,
          name: product.name,
          thumbnail: product.thumbnail,
          basePrice: product.price,
          price: product.price + mod.priceDelta,
          qty: 1,
          modifiers: sortedMods,
          modifierLabel: mod.summary,
          note: cleanNote,
        },
      ];
    });
  };

  const openModifierModal = (product) => {
    if (!product.isAvailable) return;
    setModifierProduct(product);
    setModTemp('iced');
    setModIce('ice-normal');
    setModSugar('sugar-normal');
    setModAddons([]);
    setModNote('');
  };

  const handleConfirmModifier = (e) => {
    e.preventDefault();
    if (!modifierProduct) return;
    const isPastry = modifierProduct.catSlug === 'pastry';
    const picked = isPastry
      ? [...modAddons]
      : [
          modTemp,
          ...(modTemp === 'iced' ? [modIce] : []),
          modSugar,
          ...modAddons,
        ];
    addToCart(modifierProduct, picked, modNote);
    setModifierProduct(null);
  };

  const updateQty = (lineKey, delta) => {
    setCart((prev) => {
      const target = prev.find((i) => i.lineKey === lineKey);
      if (!target) return prev;
      const prod = productById[target.id];
      const totalForProd = prev
        .filter((i) => i.id === target.id)
        .reduce((acc, i) => acc + i.qty, 0);
      if (delta > 0 && prod?.stockQty !== null && totalForProd >= prod.stockQty) return prev;
      return prev
        .map((i) => (i.lineKey === lineKey ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0);
    });
  };

  const updateNote = (lineKey, note) => {
    setCart((prev) => prev.map((i) => (i.lineKey === lineKey ? { ...i, note } : i)));
  };

  const resetCart = () => {
    setCart([]);
    setCustomerName('');
    setSelectedTable('');
    setIdentityError('');
    setDiscountInput('');
    setShowDiscount(false);
    setEditingNoteId(null);
    setMobileCartOpen(false);
  };

  const ensureOrderIdentity = () => {
    if (hasOrderIdentity) {
      setIdentityError('');
      return true;
    }
    setIdentityError(
      orderIdMode === 'table'
        ? 'Pilih salah satu nomor meja terlebih dahulu (wajib).'
        : 'Masukkan nama pelanggan terlebih dahulu (wajib).'
    );
    if (orderIdMode === 'name') {
      customerInputRef.current?.focus();
    }
    return false;
  };

  const openCheckout = (openBillOrder = null, initialTab = 'qris') => {
    const targetOrder = openBillOrder && openBillOrder.id ? openBillOrder : null;
    if (!targetOrder && liveCart.length === 0) return;
    if (!targetOrder && !ensureOrderIdentity()) return;
    const amountToPay = targetOrder ? targetOrder.total : totals.total;
    const sourceItems = targetOrder ? targetOrder.items || [] : liveCart;
    const totalQtyCount = sourceItems.reduce((acc, it) => acc + (Number(it.qty) || 0), 0);
    clearEdcTimers();
    setSettlingOrder(targetOrder);
    setCheckoutError('');
    setPendingOrderNumber(targetOrder ? targetOrder.orderNumber : generateOrderNumber(orders));
    setPayTab(initialTab);
    setQrisCountdown(300);
    setEdcStep('idle');
    setManualApproval('');
    setManualTrace('');
    setManualError('');
    setCashInput(String(amountToPay));
    setSplitMode(totalQtyCount > 1 ? 'items' : 'equal');
    setSplitItemQty({});
    setSplitItemMethod('qris');
    setSplitItemCash('');
    setSplitItemName('');
    setSplitEqualCount(2);
    setSplitEqualMethods(['cash', 'qris', 'qris', 'qris', 'qris', 'qris']);
    setSplitMethod1('cash');
    setSplitMethod2('qris');
    setSplitAmount1(String(Math.floor(amountToPay / 2 / 1000) * 1000 || Math.floor(amountToPay / 2)));
    setStaffTabName(targetOrder?.customerName || customerName.trim() || '');
    setStaffTabDiscountPct(0);
    setStaffTabNote('');
    setCheckoutOpen(true);
  };

  const closeCheckout = () => {
    if (edcStep === 'connecting' || edcStep === 'waiting' || submittingOrder) return;
    clearEdcTimers();
    setSettlingOrder(null);
    setCheckoutOpen(false);
  };

  const handleSaveOpenBill = async () => {
    if (liveCart.length === 0 || savingOpenBill) return;
    if (!ensureOrderIdentity()) return;
    setSavingOpenBill(true);
    try {
      const { order } = await posApi.createOrder({
        outletSlug: effectiveOutlet,
        openBill: true,
        tableNumber: resolvedTableNumber,
        orderType,
        customerName: resolvedCustomerName,
        items: liveCart.map(({ id, qty, note, modifiers }) => ({ id, qty, note, modifiers })),
        discount: totals.discount,
        taxEnabled,
      });
      resetCart();
      setIncomingBanner(`Open Bill ${order.orderNumber} tersimpan (${formatIDR(order.total)}).`);
      setTimeout(() => setIncomingBanner(''), 5000);
      loadWorkspaceData();
    } catch (err) {
      setIncomingBanner(err.message || 'Gagal menyimpan Open Bill.');
    } finally {
      setSavingOpenBill(false);
    }
  };

  const finalizeOrder = useCallback(
    async (paymentInfo, options = {}) => {
      setSubmittingOrder(true);
      setCheckoutError('');
      const idempotencyKey = makeIdempotencyKey('pos');
      const isStaffTab = paymentInfo?.method === 'staff_tab';
      const effectiveTotals = options.totalsOverride || totals;
      const effectiveDiscount =
        options.discountOverride !== undefined ? options.discountOverride : effectiveTotals.discount;
      const effectiveCustomer = isStaffTab
        ? paymentInfo.employeeName || resolvedCustomerName
        : resolvedCustomerName;
      const normalizedPayment = { ...paymentInfo, paid: !isStaffTab };

      const saveOfflineFallback = () => {
        const entry = createOfflineQueueEntry({
          idempotencyKey,
          outletSlug: effectiveOutlet,
          orderType,
          tableNumber: resolvedTableNumber,
          customerName: effectiveCustomer,
          liveCart,
          totals: effectiveTotals,
          taxEnabled,
          paymentInfo: normalizedPayment,
        });
        const nextQueue = enqueueOfflineOrder(entry);
        setOfflineQueue(nextQueue);
        setOfflineMode(true);
        clearEdcTimers();
        setCheckoutOpen(false);
        resetCart();
        setReceiptOrder(entry.localOrder);
        toast.info(
          `Disimpan Offline (${entry.offlineOrderNumber})`,
          'Struk siap dicetak. Transaksi akan tersinkron otomatis saat internet menyala / closing.'
        );
      };

      try {
        if (!settlingOrder && typeof navigator !== 'undefined' && !navigator.onLine) {
          saveOfflineFallback();
          return;
        }
        const res = settlingOrder
          ? await posApi.settleOrder(settlingOrder.id, normalizedPayment)
          : await posApi.createOrder({
              idempotencyKey,
              outletSlug: effectiveOutlet,
              orderType,
              tableNumber: resolvedTableNumber,
              customerName: effectiveCustomer,
              items: liveCart.map(({ id, qty, note, modifiers }) => ({
                id,
                qty,
                note,
                modifiers,
              })),
              discount: effectiveDiscount,
              taxEnabled,
              payment: normalizedPayment,
            });
        clearEdcTimers();
        setCheckoutOpen(false);
        setSettlingOrder(null);
        if (!settlingOrder) resetCart();
        setReceiptOrder(res.order);
        setOfflineMode(false);
        if (isStaffTab) {
          toast.success(
            'Kasbon Staf Tercatat',
            `${paymentInfo.employeeName} · ${formatIDR(res.order.total)} (Potong Gaji)`
          );
        }
        loadWorkspaceData();
      } catch (err) {
        if (!settlingOrder && isNetworkError(err)) {
          saveOfflineFallback();
          return;
        }
        setCheckoutError(
          settlingOrder && isNetworkError(err)
            ? 'Pelunasan Open Bill server memerlukan koneksi internet.'
            : err.message || 'Gagal menyimpan transaksi.'
        );
        setEdcStep('idle');
      } finally {
        setSubmittingOrder(false);
      }
    },
    [
      settlingOrder,
      effectiveOutlet,
      orderType,
      resolvedTableNumber,
      resolvedCustomerName,
      liveCart,
      totals,
      taxEnabled,
      clearEdcTimers,
      loadWorkspaceData,
      toast,
    ]
  );

  // Auto-poll Midtrans or BCA SNAP payment status every 2s -> auto-finalize order the instant PAID
  useEffect(() => {
    const partnerRef = bcaQrisSession?.partnerRef;
    const provider = bcaQrisSession?.provider || 'bca_snap';
    if (!checkoutOpen || payTab !== 'qris' || !partnerRef || submittingOrder) return undefined;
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
          toast.success(
            provider === 'midtrans' ? 'Pembayaran QRIS Midtrans Diterima!' : 'Pembayaran QRIS BCA Diterima!',
            `Otomatis LUNAS · Ref ${res.bcaRef || partnerRef}`
          );
          finalizeOrder({
            method: 'qris',
            label: provider === 'midtrans' ? 'QRIS Midtrans' : 'QRIS BCA Auto',
            refId: res.bcaRef || partnerRef,
            partnerRef,
            simulated: false,
          });
        }
      } catch {
        // Retry on next interval
      }
    };
    const timer = setInterval(poll, 2000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [checkoutOpen, payTab, bcaQrisSession, submittingOrder, finalizeOrder, toast]);

  const handleSimulateQrisPaid = () => {
    finalizeOrder({
      method: 'qris',
      label: qrisInfo.isLive ? `QRIS ${qrisInfo.acquirer}` : 'QRIS Dinamis',
      refId: `QR${Date.now().toString().slice(-8)}`,
      simulated: !qrisInfo.isLive,
    });
  };

  const handleStartEdcEcr = () => {
    if (edcStep !== 'idle') return;
    clearEdcTimers();
    setEdcStep('connecting');
    const t1 = setTimeout(() => setEdcStep('waiting'), 850);
    const t2 = setTimeout(() => {
      const edc = generateEdcApproval();
      setEdcStep('approved');
      const t3 = setTimeout(() => {
        finalizeOrder({
          method: 'edc_bca',
          mode: 'ecr',
          channelLabel: edcChannel,
          label: `EDC BCA (${edcChannel})`,
          approvalCode: edc.approvalCode,
          traceNo: edc.traceNo,
          rrn: edc.rrn,
          simulated: true,
        });
      }, 600);
      edcTimersRef.current.push(t3);
    }, 2200);
    edcTimersRef.current = [t1, t2];
  };

  const handleConfirmEdcManual = (e) => {
    e.preventDefault();
    const code = manualApproval.trim().toUpperCase();
    if (code.length < 4) {
      setManualError('Masukkan kode approval (minimal 4 karakter) dari struk EDC BCA.');
      return;
    }
    setManualError('');
    finalizeOrder({
      method: 'edc_bca',
      mode: 'manual',
      channelLabel: edcChannel,
      label: `EDC BCA Manual (${edcChannel})`,
      approvalCode: code,
      traceNo: manualTrace.trim() || undefined,
      simulated: false,
    });
  };

  const cashReceivedNum = Number(cashInput.replace(/\D/g, '')) || 0;
  const cashChange = cashReceivedNum - checkoutTotal;
  const quickCashBills = useMemo(() => getQuickCashOptions(checkoutTotal), [checkoutTotal]);

  const handleConfirmCash = (e) => {
    e.preventDefault();
    if (cashReceivedNum < checkoutTotal) return;
    finalizeOrder({
      method: 'cash',
      label: 'Tunai',
      cashReceived: cashReceivedNum,
      change: cashChange,
      simulated: false,
    });
  };

  const splitVal1 = Number(splitAmount1.replace(/\D/g, '')) || 0;
  const splitVal2 = Math.max(0, checkoutTotal - splitVal1);

  const splitSourceItems = useMemo(() => {
    if (settlingOrder) {
      return (settlingOrder.items || []).map((it, idx) => ({
        key: String(it.itemId || `${it.id}-${idx}`),
        itemId: it.itemId || null,
        id: it.id,
        name: it.name,
        price: Number(it.price) || 0,
        qty: Number(it.qty) || 0,
        note: it.note || '',
        modifiers: Array.isArray(it.modifiers) ? it.modifiers : [],
      }));
    }
    return liveCart.map((it) => ({
      key: it.lineKey,
      lineKey: it.lineKey,
      itemId: null,
      id: it.id,
      name: it.name,
      price: Number(it.price) || 0,
      qty: Number(it.qty) || 0,
      note: it.note || '',
      modifiers: Array.isArray(it.modifiers) ? it.modifiers : [],
    }));
  }, [settlingOrder, liveCart]);

  const splitItemsCalc = useMemo(() => {
    const baseSubtotal = settlingOrder ? Number(settlingOrder.subtotal) || 0 : totals.subtotal;
    const baseDiscount = settlingOrder ? Number(settlingOrder.discount) || 0 : totals.discount;
    const baseTax = settlingOrder ? Number(settlingOrder.tax) || 0 : totals.tax;
    const hasTax = settlingOrder ? baseTax > 0 : taxEnabled;

    let selectedSubtotal = 0;
    let selectedQtyCount = 0;
    let totalQtyCount = 0;
    const selectedLines = [];
    for (const it of splitSourceItems) {
      totalQtyCount += it.qty;
      const take = Math.min(it.qty, Math.max(0, Number(splitItemQty[it.key]) || 0));
      if (take > 0) {
        selectedQtyCount += take;
        selectedSubtotal += it.price * take;
        selectedLines.push({ ...it, splitQty: take });
      }
    }
    const isAllSelected = totalQtyCount > 0 && selectedQtyCount === totalQtyCount;
    const splitDiscount = isAllSelected
      ? baseDiscount
      : baseDiscount > 0 && baseSubtotal > 0
        ? Math.min(baseDiscount, Math.round((baseDiscount * selectedSubtotal) / baseSubtotal))
        : 0;
    const splitTax = isAllSelected
      ? baseTax
      : hasTax
        ? Math.round(Math.max(0, selectedSubtotal - splitDiscount) * 0.1)
        : 0;
    const splitTotal = isAllSelected
      ? checkoutTotal
      : Math.max(0, selectedSubtotal - splitDiscount) + splitTax;
    const remainingTotal = Math.max(0, checkoutTotal - splitTotal);

    return {
      selectedLines,
      selectedQtyCount,
      totalQtyCount,
      isAllSelected,
      subtotal: selectedSubtotal,
      discount: splitDiscount,
      tax: splitTax,
      total: splitTotal,
      remainingTotal,
    };
  }, [settlingOrder, totals, taxEnabled, splitSourceItems, splitItemQty, checkoutTotal]);

  const splitItemQrisInfo = useMemo(() => {
    if (splitItemsCalc.total <= 0) {
      return { payload: '', isLive: false, merchantName: 'SEMAMPIRE COFFEE', acquirer: 'Simulasi' };
    }
    return buildQrisPayload({
      staticQris: resolveBranchQrisStatic(siteFeatures, effectiveOutlet),
      orderNumber: `${pendingOrderNumber || 'SPLIT'}-S`,
      amount: splitItemsCalc.total,
    });
  }, [splitItemsCalc.total, siteFeatures, effectiveOutlet, pendingOrderNumber]);

  const splitEqualLegs = useMemo(() => {
    const n = Math.min(6, Math.max(2, Number(splitEqualCount) || 2));
    const base = Math.floor(checkoutTotal / n);
    const legs = [];
    for (let i = 0; i < n; i += 1) {
      const amount = i === n - 1 ? Math.max(0, checkoutTotal - base * (n - 1)) : base;
      legs.push({
        index: i,
        label: `Orang #${i + 1}`,
        amount,
        method: splitEqualMethods[i] || (i === 0 ? 'cash' : 'qris'),
      });
    }
    return legs;
  }, [splitEqualCount, checkoutTotal, splitEqualMethods]);

  const adjustSplitItemQty = (key, maxQty, delta) => {
    setSplitItemQty((prev) => {
      const cur = Number(prev[key]) || 0;
      const next = Math.min(maxQty, Math.max(0, cur + delta));
      return { ...prev, [key]: next };
    });
  };

  const handleConfirmStaffTab = (e) => {
    e.preventDefault();
    const cleanName = staffTabName.trim();
    if (cleanName.length < 2) {
      setCheckoutError('Masukkan atau pilih nama karyawan / barista (min. 2 huruf).');
      return;
    }
    finalizeOrder(
      {
        method: 'staff_tab',
        employeeName: cleanName,
        staffDiscountPct: settlingOrder ? 0 : staffTabDiscountPct,
        tabNote: staffTabNote.trim(),
        paid: false,
      },
      {
        discountOverride: staffTabPreview.discountOverride,
        totalsOverride: staffTabPreview.totalsObj,
      }
    );
  };

  const handleConfirmSplit = (e) => {
    e.preventDefault();
    if (splitVal1 <= 0 || splitVal2 <= 0) return;
    finalizeOrder({
      method: 'split',
      splits: [
        { method: splitMethod1, amount: splitVal1 },
        { method: splitMethod2, amount: splitVal2 },
      ],
      simulated: false,
    });
  };

  const handleConfirmSplitEqual = (e) => {
    e.preventDefault();
    if (checkoutTotal <= 0 || splitEqualLegs.length < 2) return;
    const validLegs = splitEqualLegs.filter((l) => l.amount > 0);
    if (validLegs.length < 2) return;
    finalizeOrder({
      method: 'split',
      label: `Split ${validLegs.length} Orang`,
      splits: validLegs.map(({ method, amount, label }) => ({ method, amount, label })),
      simulated: false,
    });
  };

  const handleConfirmSplitItems = async (e) => {
    e.preventDefault();
    if (submittingOrder || splitItemsCalc.selectedLines.length === 0 || splitItemsCalc.total <= 0) return;
    const cashVal = Number(splitItemCash.replace(/\D/g, '')) || splitItemsCalc.total;
    if (splitItemMethod === 'cash' && cashVal < splitItemsCalc.total) {
      setCheckoutError('Uang tunai diterima kurang dari total nota split ini.');
      return;
    }

    const paymentObj =
      splitItemMethod === 'cash'
        ? {
            method: 'cash',
            label: 'Tunai (Split Item)',
            cashReceived: cashVal,
            change: cashVal - splitItemsCalc.total,
          }
        : splitItemMethod === 'edc_bca'
          ? {
              method: 'edc_bca',
              label: 'EDC BCA (Split Item)',
              channelLabel: 'EDC BCA',
            }
          : {
              method: 'qris',
              label: splitItemQrisInfo.isLive ? `QRIS ${splitItemQrisInfo.acquirer} (Split)` : 'QRIS Dinamis (Split)',
              refId: `QRS${Date.now().toString().slice(-7)}`,
              simulated: !splitItemQrisInfo.isLive,
            };

    setSubmittingOrder(true);
    setCheckoutError('');
    try {
      if (settlingOrder) {
        const res = await posApi.splitOpenBillItems(settlingOrder.id, {
          items: splitItemsCalc.selectedLines.map((l) => ({
            itemId: l.itemId,
            productId: l.id,
            qty: l.splitQty,
          })),
          customerName: splitItemName.trim(),
          payment: paymentObj,
        });
        setCheckoutOpen(false);
        setSettlingOrder(null);
        setReceiptOrder(res.paidOrder);
        toast.success(
          res.settledFull ? 'Open Bill Lunas Seluruhnya' : `Split Bill ${res.paidOrder.orderNumber} Lunas`,
          res.remainingOrder
            ? `Sisa tagihan Open Bill: ${formatIDR(res.remainingOrder.total)}`
            : 'Seluruh item Open Bill telah dibayar.'
        );
        await loadWorkspaceData();
      } else if (splitItemsCalc.isAllSelected) {
        setSubmittingOrder(false);
        await finalizeOrder(paymentObj);
        return;
      } else {
        const splitCust =
          splitItemName.trim() ||
          (resolvedCustomerName ? `${resolvedCustomerName} (Split)` : `Meja ${resolvedTableNumber} (Split)`);
        const { order } = await posApi.createOrder({
          outletSlug: effectiveOutlet,
          tableNumber: resolvedTableNumber,
          orderType,
          customerName: splitCust,
          items: splitItemsCalc.selectedLines.map(({ id, splitQty, note, modifiers }) => ({
            id,
            qty: splitQty,
            note,
            modifiers,
          })),
          discount: splitItemsCalc.discount,
          taxEnabled,
          payment: paymentObj,
        });

        setCart((prev) =>
          prev
            .map((ci) => {
              const taken = Math.max(0, Number(splitItemQty[ci.lineKey]) || 0);
              return taken > 0 ? { ...ci, qty: ci.qty - taken } : ci;
            })
            .filter((ci) => ci.qty > 0)
        );
        if (splitItemsCalc.discount > 0 && totals.discount > 0) {
          const nextDisc = Math.max(0, totals.discount - splitItemsCalc.discount);
          setDiscountInput(nextDisc > 0 ? String(nextDisc) : '');
        }
        setCheckoutOpen(false);
        setReceiptOrder(order);
        toast.success(
          `Split Bill ${order.orderNumber} Lunas`,
          `Sisa ${formatIDR(splitItemsCalc.remainingTotal)} tetap di keranjang untuk pembayaran berikutnya.`
        );
        await loadWorkspaceData();
      }
    } catch (err) {
      setCheckoutError(err.message || 'Gagal memproses Split Bill.');
    } finally {
      setSubmittingOrder(false);
    }
  };

  const handleUpdatePricing = async (prod, nextPrice, nextHpp) => {
    if (!Number.isFinite(nextPrice) || !Number.isFinite(nextHpp)) return;
    if (nextPrice === prod.price && nextHpp === prod.hpp) return;
    try {
      await posApi.updateProductPricing(prod.id, { price: nextPrice, hpp: nextHpp });
      toast.success(
        `Harga "${prod.name}" diperbarui`,
        `Jual ${formatIDR(nextPrice)} · HPP ${formatIDR(nextHpp)}`
      );
      loadWorkspaceData();
    } catch (err) {
      toast.error('Gagal memperbarui harga', err.message);
    }
  };

  const branchOfflineOrders = useMemo(
    () =>
      offlineQueue
        .filter((q) => q.outletSlug === effectiveOutlet)
        .map((q) => q.localOrder),
    [offlineQueue, effectiveOutlet]
  );

  const mergedOrders = useMemo(
    () => [...branchOfflineOrders, ...orders],
    [branchOfflineOrders, orders]
  );

  // Shift KPI stats (paid, non-voided orders including offline pending so closing cash stays accurate!)
  const shiftStats = useMemo(() => {
    let revenue = 0;
    let paidCount = 0;
    let qrisTotal = 0;
    let edcTotal = 0;
    let cashTotal = 0;
    for (const o of mergedOrders) {
      if (o.payment?.paid === false || ['voided', 'refunded', 'open_bill'].includes(o.status)) {
        continue;
      }
      paidCount += 1;
      revenue += o.total;
      if (o.payment?.method === 'split' && Array.isArray(o.payment?.splits)) {
        let rem = o.total;
        for (const s of o.payment.splits) {
          const slice = Math.min(rem, Number(s.amount) || 0);
          if (s.method === 'qris') qrisTotal += slice;
          else if (s.method === 'edc_bca') edcTotal += slice;
          else if (s.method === 'cash') cashTotal += slice;
          rem = Math.max(0, rem - slice);
        }
      } else if (o.payment?.method === 'qris') qrisTotal += o.total;
      else if (o.payment?.method === 'edc_bca') edcTotal += o.total;
      else if (o.payment?.method === 'cash') cashTotal += o.total;
    }
    return { revenue, count: paidCount, qrisTotal, edcTotal, cashTotal };
  }, [mergedOrders]);

  const filteredOrders = useMemo(() => {
    if (historyFilter === 'all') return mergedOrders;
    if (historyFilter === 'voided') {
      return mergedOrders.filter((o) => o.status === 'voided' || o.status === 'refunded');
    }
    return mergedOrders.filter((o) => o.payment?.method === historyFilter);
  }, [mergedOrders, historyFilter]);

  const filteredPrices = useMemo(() => {
    const q = priceQuery.trim().toLowerCase();
    if (!q) return pricedProducts;
    return pricedProducts.filter(
      (p) => p.name.toLowerCase().includes(q) || p.catLabel.toLowerCase().includes(q)
    );
  }, [pricedProducts, priceQuery]);

  const openBills = useMemo(() => orders.filter((o) => o.status === 'open_bill'), [orders]);
  const branchTables = useMemo(() => {
    return tables
      .filter((t) =>
        effectiveOutlet === 'subud' ? /subud/i.test(t.area || '') : !/subud/i.test(t.area || '')
      )
      .sort((a, b) =>
        String(a.number).localeCompare(String(b.number), 'id', { numeric: true, sensitivity: 'base' })
      );
  }, [tables, effectiveOutlet]);

  // Keep new table default area aligned with active branch & clear selection if QR table was removed
  useEffect(() => {
    setNewTableArea(effectiveOutlet === 'subud' ? 'Subud Courtyard' : 'Blok M Slow Bar');
  }, [effectiveOutlet]);

  useEffect(() => {
    if (selectedTable && !branchTables.some((t) => String(t.number) === selectedTable)) {
      setSelectedTable('');
    }
  }, [branchTables, selectedTable]);
  const testTableNumber = branchTables[0]?.number || (effectiveOutlet === 'subud' ? '13' : '01');
  const testTableHref = `/order?meja=${encodeURIComponent(testTableNumber)}&cabang=${encodeURIComponent(effectiveOutlet)}`;
  const tableOrders = useMemo(
    () => orders.filter((o) => o.source === 'table' && !['voided', 'refunded'].includes(o.status)),
    [orders]
  );
  const activeTableOrdersCount = useMemo(
    () => tableOrders.filter((o) => o.status !== 'completed').length + openBills.length,
    [tableOrders, openBills]
  );

  const handleExportHistoryCsv = () => {
    downloadCsv(
      `semampire-transaksi-${effectiveOutlet}.csv`,
      ['No Order', 'Cabang', 'Waktu', 'Pelanggan', 'Tipe', 'Status', 'Metode Bayar', 'Subtotal', 'Diskon', 'PB1', 'Total', 'Catatan Void'],
      filteredOrders.map((o) => [
        o.orderNumber,
        OUTLET_LABELS[o.outletSlug] || o.outletSlug || 'Blok M',
        o.createdAt,
        o.customerName || (o.tableNumber ? `Meja ${o.tableNumber}` : 'Kasir'),
        o.orderType,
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

  const getEffectiveTableStatus = (order) => {
    const raw = order.status || 'new';
    return raw === 'new' && order.payment?.paid !== false ? 'preparing' : raw;
  };

  const filteredTableOrders = useMemo(() => {
    if (tableQueueFilter === 'active') return tableOrders.filter((o) => o.status !== 'completed');
    return tableOrders.filter((o) => getEffectiveTableStatus(o) === tableQueueFilter);
  }, [tableOrders, tableQueueFilter]);

  const handleAdvanceTableOrder = async (orderId, nextStatus) => {
    try {
      await posApi.updateOrderStatus(orderId, nextStatus);
      toast.success(`Status pesanan diperbarui`, ORDER_STATUS_META[nextStatus]?.label || nextStatus);
      loadWorkspaceData();
    } catch (err) {
      toast.error('Gagal memperbarui status', err.message);
    }
  };

  const handleMarkTableOrderPaid = async (orderId, isQris = false) => {
    try {
      await posApi.markOrderPaid(orderId);
      toast.success(
        isQris ? 'QRIS LUNAS · Langsung Diracik' : 'Pembayaran LUNAS · Langsung Diracik',
        isQris
          ? 'Layar pelanggan otomatis masuk status Sedang Diracik.'
          : 'Kas laci shift terupdate & pesanan langsung masuk proses racik.'
      );
      loadWorkspaceData();
    } catch (err) {
      toast.error('Gagal menandai lunas', err.message);
    }
  };

  const handleAddTable = async (e) => {
    e.preventDefault();
    const maxNo = tables.reduce(
      (m, t) => Math.max(m, Number(String(t.number).replace(/\D/g, '')) || 0),
      0
    );
    const num = newTableNo.trim() || String(maxNo + 1).padStart(2, '0');
    try {
      await posApi.addTable({ number: num, area: newTableArea });
      setNewTableNo('');
      toast.success(`Meja ${num} ditambahkan`, newTableArea);
      loadWorkspaceData();
    } catch (err) {
      toast.error('Gagal menambahkan meja', err.message);
    }
  };

  const handleRemoveTable = async (num) => {
    const ok = await confirm({
      title: `Hapus Meja ${num}?`,
      message: 'QR pemesanan meja ini akan dihapus dari daftar aktif cabang.',
      detail: `Meja ${num}`,
      confirmLabel: 'Hapus Meja',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await posApi.deleteTable(num);
      toast.success(`Meja ${num} dihapus`, 'Daftar meja diperbarui.');
      loadWorkspaceData();
    } catch (err) {
      toast.error('Gagal menghapus meja', err.message);
    }
  };

  const handleDownloadTableQr = (tableNumber) => {
    const url = buildTableOrderUrl(tableNumber, qrBaseOrigin);
    const svgStr = buildQrSvgString(url, { darkColor: '#111114' });
    const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
    const dlUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = dlUrl;
    a.download = `semampire-meja-${tableNumber}.svg`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(dlUrl), 1000);
  };

  const triggerPrint = (target) => {
    setPrintTarget(target);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => window.print());
    });
  };

  const handleLogout = async () => {
    if (offlineQueue.length > 0) {
      const ok = await confirm({
        title: `Masih ada ${offlineQueue.length} order belum tersinkron!`,
        message: 'Antrean offline tetap tersimpan di perangkat ini, namun sebaiknya sinkronkan dulu saat internet menyala sebelum keluar.',
        confirmLabel: 'Tetap Keluar',
        tone: 'warning',
      });
      if (!ok) return;
    }
    await posApi.logout().catch(() => {});
    clearOfflineUserSnapshot();
    setCurrentUser(null);
    setOfflineMode(false);
    setCart([]);
    setActiveView('pos');
  };

  if (!authChecked) {
    return (
      <div className="cw-pos-login">
        <p className="cw-pos-muted">Menghubungkan ke database POS...</p>
      </div>
    );
  }

  if (!currentUser) {
    return (
      <PosLoginGate
        dbError={dbError}
        onRetryHealth={checkSession}
        onLoginSuccess={(u) => {
          setDbError('');
          setCurrentUser(u);
          setActiveView('pos');
        }}
      />
    );
  }

  const edcBusy = edcStep === 'connecting' || edcStep === 'waiting' || submittingOrder;

  return (
    <div className="cw-pos" data-print-target={printTarget}>
      {/* Top POS App Bar */}
      <header className="cw-pos-topbar">
        <div className="cw-pos-topbar__brand">
          <img src={siteConfig.logoWide} alt={siteConfig.shortName} width="116" height="30" />
          <div>
            <span className="cw-pos-topbar__title">POS</span>
            <span className="cw-pos-topbar__sub">
              {ROLE_LABELS[role]} · {clockText}
            </span>
          </div>
          {lockedOutlet ? (
            <span className="cw-pos-outlet-locked" title="Akun khusus cabang ini">
              Cabang {OUTLET_LABELS[lockedOutlet]}
            </span>
          ) : (
            <select
              className="cw-pos-outlet-select"
              aria-label="Pilih cabang Semampire"
              value={effectiveOutlet}
              onChange={(e) => handleChangeOutlet(e.target.value)}
            >
              {OUTLETS.map((o) => (
                <option key={o.slug} value={o.slug}>
                  {o.short}
                </option>
              ))}
            </select>
          )}
        </div>

        <nav className="cw-pos-topbar__nav" aria-label="Menu Kasir">
          <button
            type="button"
            className="cw-pos-nav-btn"
            aria-pressed={activeView === 'pos'}
            onClick={() => setActiveView('pos')}
          >
            Kasir
          </button>

          <button
            type="button"
            className="cw-pos-nav-btn"
            aria-pressed={activeView === 'tables'}
            onClick={() => {
              setActiveView('tables');
              setIncomingBanner('');
            }}
          >
            <span>Open Bill &amp; Meja</span>
            {activeTableOrdersCount > 0 && (
              <span className="cw-pos-nav-btn__count cw-pos-nav-btn__count--alert">
                {activeTableOrdersCount}
              </span>
            )}
          </button>

          <button
            type="button"
            className="cw-pos-nav-btn"
            aria-pressed={activeView === 'shift'}
            onClick={() => setActiveView('shift')}
          >
            <span className={`cw-pos-shift-dot${currentShift ? ' cw-pos-shift-dot--open' : ''}`} />
            <span>{currentShift ? `Shift #${currentShift.id}` : 'Buka Shift'}</span>
          </button>

          {canManageOps && (
            <>
              <button
                type="button"
                className="cw-pos-nav-btn"
                aria-pressed={activeView === 'table-qr'}
                onClick={() => setActiveView('table-qr')}
              >
                <IconQrCode size={15} />
                <span>QR Meja</span>
              </button>

              <button
                type="button"
                className="cw-pos-nav-btn"
                aria-pressed={activeView === 'inventory'}
                onClick={() => setActiveView('inventory')}
              >
                <span>Stok &amp; Bahan</span>
              </button>
            </>
          )}

          {isOwner && (
            <>
              <button
                type="button"
                className="cw-pos-nav-btn"
                aria-pressed={activeView === 'profit'}
                onClick={() => setActiveView('profit')}
              >
                <span>Laba &amp; Rugi</span>
              </button>

              <button
                type="button"
                className="cw-pos-nav-btn"
                aria-pressed={activeView === 'prices'}
                onClick={() => setActiveView('prices')}
              >
                <IconTag size={15} />
                <span>Harga &amp; HPP</span>
              </button>
            </>
          )}

          <button
            type="button"
            className="cw-pos-nav-btn"
            aria-pressed={activeView === 'history'}
            onClick={() => setActiveView('history')}
          >
            <IconReceipt size={15} />
            <span>Riwayat</span>
            {orders.length > 0 && <span className="cw-pos-nav-btn__count">{orders.length}</span>}
          </button>

          {isOwner && (
            <button
              type="button"
              className="cw-pos-nav-btn"
              aria-pressed={activeView === 'users'}
              onClick={() => setActiveView('users')}
            >
              <span>Staf</span>
            </button>
          )}
        </nav>

        <div className="cw-pos-topbar__right">
          <PwaInstallButton
            className="cw-pos-install-btn"
            label="Install App"
            installedLabel="App"
          />
          <span className="cw-pos-user-pill">
            <strong>{currentUser.displayName}</strong>
            <span>{ROLE_LABELS[role]}</span>
          </span>
          <button type="button" className="cw-pos-back-link" onClick={handleLogout}>
            Keluar
          </button>
          {canManageOps && (
            <>
              <Link to="/admin" className="cw-pos-back-link">
                <span>Admin CMS</span>
              </Link>
              <Link to="/" className="cw-pos-back-link">
                <IconChevronLeft size={15} />
                <span>Web</span>
              </Link>
            </>
          )}
        </div>
      </header>

      {(!isOnline || offlineMode || offlineQueue.length > 0) && (
        <div
          className={`sm-pos-sync-bar${!isOnline || offlineMode ? ' sm-pos-sync-bar--offline' : ' sm-pos-sync-bar--ready'}`}
          role="status"
          aria-live="polite"
        >
          <div className="sm-pos-sync-bar__copy">
            <span className="sm-pos-sync-dot" aria-hidden="true" />
            {!isOnline || offlineMode ? (
              <span>
                <strong>Mode Kasir Offline (Ring 1 Ready)</strong> · Transaksi Tunai, EDC &amp; QRIS BCA tetap berjalan dan disimpan aman di perangkat
                {offlineQueue.length > 0 ? ` (${offlineQueue.length} order menunggu sinkron saat closing)` : ''}.
              </span>
            ) : (
              <span>
                <strong>Internet Tersambung · {offlineQueue.length} transaksi offline siap disimpan ke server</strong>
              </span>
            )}
          </div>
          <div className="sm-pos-sync-bar__actions">
            {offlineQueue.length > 0 && (
              <button
                type="button"
                className="sm-pos-sync-btn sm-pos-sync-btn--ghost"
                onClick={() => setOfflineDrawerOpen(true)}
              >
                Antrean ({offlineQueue.length})
              </button>
            )}
            {offlineQueue.length > 0 && isOnline && (
              <button
                type="button"
                className="sm-pos-sync-btn sm-pos-sync-btn--primary"
                disabled={syncingQueue}
                onClick={() => syncOfflineQueue({ silent: false })}
              >
                {syncingQueue ? 'Menyinkronkan...' : `Sinkronkan Sekarang (${offlineQueue.length})`}
              </button>
            )}
          </div>
        </div>
      )}

      {incomingBanner && (
        <div className="cw-pos-alert-bar" role="status" aria-live="polite">
          <span>{incomingBanner}</span>
          <button
            type="button"
            onClick={() => {
              setActiveView('tables');
              setIncomingBanner('');
            }}
          >
            Lihat Antrean
          </button>
        </div>
      )}

      {/* VIEW 1: POS CASHIER WORKSPACE */}
      {activeView === 'pos' && (
        <main className="cw-pos-workspace">
          <section className="cw-pos-catalog" aria-label="Daftar Menu Kasir">
            <div className="cw-pos-catalog__bar">
              <search className="cw-pos-search">
                <label htmlFor="pos-menu-search" className="visually-hidden">
                  Cari menu minuman
                </label>
                <span className="cw-pos-search__icon" aria-hidden="true">
                  <IconSearch size={17} />
                </span>
                <input
                  ref={searchInputRef}
                  id="pos-menu-search"
                  type="search"
                  className="cw-pos-search__input"
                  placeholder="Cari menu... (tekan /)"
                  value={menuQuery}
                  onChange={(e) => setMenuQuery(e.target.value)}
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                />
                {menuQuery && (
                  <button
                    type="button"
                    className="cw-pos-search__clear"
                    aria-label="Hapus pencarian"
                    onClick={() => {
                      setMenuQuery('');
                      searchInputRef.current?.focus();
                    }}
                  >
                    <IconClose size={15} />
                  </button>
                )}
              </search>

              <div className="cw-pos-cats" role="group" aria-label="Filter kategori menu">
                {CAT_ORDER.map((slug) => (
                  <button
                    key={slug}
                    type="button"
                    className="cw-pos-cat-btn"
                    aria-pressed={menuCat === slug}
                    onClick={() => setMenuCat(slug)}
                  >
                    <span>{CATEGORY_LABELS[slug]}</span>
                    <span className="cw-pos-cat-btn__count">{catCounts[slug] || 0}</span>
                  </button>
                ))}
              </div>
            </div>

            {filteredMenu.length === 0 ? (
              <div className="cw-pos-empty-menu">
                <p>Menu &ldquo;{menuQuery}&rdquo; tidak ditemukan.</p>
                <button type="button" className="cw-btn" onClick={() => setMenuQuery('')}>
                  Tampilkan Semua
                </button>
              </div>
            ) : (
              <ul className="cw-pos-grid" role="list">
                {filteredMenu.map((product) => {
                  const qty = cartQtyById[product.id] || 0;
                  return (
                    <li key={product.id} className="cw-pos-grid__item">
                      <div
                        className={`cw-pos-product-wrap${qty > 0 ? ' cw-pos-product--in-cart' : ''}${!product.isAvailable ? ' cw-pos-product--soldout' : ''}`}
                      >
                        <button
                          type="button"
                          disabled={!product.isAvailable}
                          className="cw-pos-product"
                          onClick={() => openModifierModal(product)}
                        >
                          <span className="cw-pos-product__media">
                            <ProductThumb
                              src={product.thumbnail}
                              label={product.catLabel}
                              className="cw-pos-product__img"
                            />
                            {!product.isAvailable && (
                              <span className="cw-pos-product__soldout-tag">Habis</span>
                            )}
                            {product.isAvailable && product.stockQty !== null && (
                              <span className="cw-pos-product__stock-tag">Stok {product.stockQty}</span>
                            )}
                            {qty > 0 && (
                              <span className="cw-pos-product__qty" aria-label={`${qty} di keranjang`}>
                                {qty}
                              </span>
                            )}
                          </span>
                          <span className="cw-pos-product__body">
                            <span className="cw-pos-product__cat">{product.catLabel}</span>
                            <span className="cw-pos-product__name">{product.name}</span>
                            <span className="cw-pos-product__price">{formatIDR(product.price)}</span>
                          </span>
                        </button>
                        {product.isAvailable && (
                          <button
                            type="button"
                            className="cw-pos-quick-add"
                            aria-label={`Tambah cepat ${product.name}`}
                            onClick={() => addToCart(product)}
                          >
                            <IconPlus size={14} />
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <aside
            className={`cw-pos-cart${mobileCartOpen ? ' cw-pos-cart--open' : ''}`}
            aria-label="Pesanan Aktif"
          >
            <div className="cw-pos-cart__head">
              <div className="cw-pos-cart__title-row">
                <h1 className="cw-pos-cart__title">
                  Pesanan {totalItems > 0 && <span>({totalItems})</span>}
                </h1>
                <div className="cw-pos-cart__head-actions">
                  {liveCart.length > 0 && (
                    <button type="button" className="cw-pos-text-btn cw-pos-text-btn--clear" onClick={resetCart}>
                      Kosongkan
                    </button>
                  )}
                  <button
                    type="button"
                    className="cw-pos-cart__close-mobile"
                    aria-label="Tutup keranjang"
                    onClick={() => setMobileCartOpen(false)}
                  >
                    <IconClose size={18} />
                  </button>
                </div>
              </div>

              <div className="cw-pos-order-controls">
                <div className="cw-pos-segment" role="group" aria-label="Tipe pesanan">
                  <button
                    type="button"
                    aria-pressed={orderType === 'dine-in'}
                    onClick={() => setOrderType('dine-in')}
                  >
                    Dine In
                  </button>
                  <button
                    type="button"
                    aria-pressed={orderType === 'takeaway'}
                    onClick={() => {
                      setOrderType('takeaway');
                      setOrderIdMode('name');
                      setIdentityError('');
                    }}
                  >
                    Takeaway
                  </button>
                </div>

                <div className={`cw-pos-id-box${identityError ? ' cw-pos-id-box--error' : ''}`}>
                  <div className="cw-pos-id-box__head">
                    <span className="cw-pos-id-box__label">
                      {orderIdMode === 'table' ? 'Nomor Meja' : 'Pelanggan'}{' '}
                      <span className="cw-pos-req" aria-hidden="true">*</span>
                    </span>
                    <div className="cw-pos-id-switch" role="group" aria-label="Pilih jenis identitas pesanan">
                      <button
                        type="button"
                        aria-pressed={orderIdMode === 'name'}
                        onClick={() => {
                          setOrderIdMode('name');
                          setIdentityError('');
                        }}
                      >
                        Nama
                      </button>
                      <button
                        type="button"
                        aria-pressed={orderIdMode === 'table'}
                        onClick={() => {
                          setOrderIdMode('table');
                          setIdentityError('');
                        }}
                      >
                        Meja
                      </button>
                    </div>
                  </div>

                  {orderIdMode === 'name' ? (
                    <>
                      <label htmlFor="pos-customer-name" className="visually-hidden">
                        Nama pelanggan (wajib)
                      </label>
                      <input
                        ref={customerInputRef}
                        id="pos-customer-name"
                        type="text"
                        required
                        className="cw-pos-customer-input"
                        placeholder="Nama pelanggan"
                        value={customerName}
                        onChange={(e) => {
                          setCustomerName(e.target.value);
                          if (identityError && e.target.value.trim()) setIdentityError('');
                        }}
                        maxLength={40}
                      />
                    </>
                  ) : (
                    <>
                      <div className="cw-pos-table-meta">
                        <span>
                          Stok QR {OUTLET_LABELS[effectiveOutlet] || 'Blok M'} ({branchTables.length} meja)
                        </span>
                        {canManageOps && (
                          <button
                            type="button"
                            className="cw-pos-text-btn"
                            onClick={() => setActiveView('table-qr')}
                          >
                            Atur QR
                          </button>
                        )}
                      </div>
                      {branchTables.length === 0 ? (
                        <p className="cw-pos-table-empty">
                          Belum ada stok QR Meja untuk {OUTLET_LABELS[effectiveOutlet] || 'cabang ini'}.
                          {canManageOps ? ' Tambahkan di tab QR Meja.' : ' Gunakan mode Nama.'}
                        </p>
                      ) : (
                        <div className="cw-pos-table-picker" role="group" aria-label="Pilih nomor meja">
                          {branchTables.map((t) => {
                            const active = selectedTable === String(t.number);
                            return (
                              <button
                                key={t.number}
                                type="button"
                                aria-pressed={active}
                                className={`cw-pos-table-chip${active ? ' cw-pos-table-chip--active' : ''}`}
                                onClick={() => {
                                  setSelectedTable(active ? '' : String(t.number));
                                  if (!active) setIdentityError('');
                                }}
                              >
                                Meja {t.number}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}

                  {identityError && (
                    <p className="cw-pos-id-error" role="alert">
                      {identityError}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <div className="cw-pos-cart__list">
              {liveCart.length === 0 ? (
                <div className="cw-pos-cart__empty">
                  <p className="cw-pos-cart__empty-title">Belum ada pesanan</p>
                  <p className="cw-pos-cart__empty-sub">
                    Klik menu di sebelah kiri untuk menambahkan ke transaksi.
                  </p>
                </div>
              ) : (
                <ul className="cw-pos-items" role="list">
                  {liveCart.map((item) => {
                    const isEditingNote = editingNoteId === item.lineKey;
                    const noteLine = [item.modifierLabel, item.note].filter(Boolean).join(' · ');
                    return (
                      <li key={item.lineKey} className="cw-pos-item">
                        <div className="cw-pos-item__top">
                          <span className="cw-pos-item__thumb-wrap">
                            <ProductThumb src={item.thumbnail} className="cw-pos-item__thumb" />
                          </span>
                          <div className="cw-pos-item__info">
                            <p className="cw-pos-item__name">{item.name}</p>
                            <p className="cw-pos-item__unit">{formatIDR(item.price)}</p>
                            {noteLine && !isEditingNote && (
                              <p className="cw-pos-item__note-preview">{noteLine}</p>
                            )}
                          </div>
                          <strong className="cw-pos-item__subtotal">
                            {formatIDR(item.price * item.qty)}
                          </strong>
                        </div>

                        <div className="cw-pos-item__actions">
                          <button
                            type="button"
                            className="cw-pos-note-toggle"
                            onClick={() => setEditingNoteId(isEditingNote ? null : item.lineKey)}
                          >
                            {item.note ? 'Ubah catatan' : '+ Catatan'}
                          </button>

                          <div className="cw-pos-stepper">
                            <button
                              type="button"
                              aria-label={`Kurangi ${item.name}`}
                              onClick={() => updateQty(item.lineKey, -1)}
                            >
                              {item.qty === 1 ? <IconTrash size={14} /> : <IconMinus size={14} />}
                            </button>
                            <span className="cw-pos-stepper__val">{item.qty}</span>
                            <button
                              type="button"
                              aria-label={`Tambah ${item.name}`}
                              onClick={() => updateQty(item.lineKey, 1)}
                            >
                              <IconPlus size={14} />
                            </button>
                          </div>
                        </div>

                        {isEditingNote && (
                          <div className="cw-pos-note-box">
                            <div className="cw-pos-note-chips">
                              {QUICK_NOTES.map((preset) => (
                                <button
                                  key={preset}
                                  type="button"
                                  className="cw-pos-note-chip"
                                  onClick={() =>
                                    updateNote(
                                      item.lineKey,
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
                              className="cw-pos-note-input"
                              placeholder="Catatan khusus (mis. pisah es)"
                              value={item.note}
                              onChange={(e) => updateNote(item.lineKey, e.target.value)}
                              maxLength={60}
                            />
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="cw-pos-cart__foot">
              <div className="cw-pos-adjustments">
                <label className="cw-pos-toggle-row">
                  <input
                    type="checkbox"
                    checked={taxEnabled}
                    onChange={(e) => setTaxEnabled(e.target.checked)}
                  />
                  <span>PB1 10%</span>
                </label>

                <button
                  type="button"
                  className="cw-pos-text-btn"
                  onClick={() => {
                    setShowDiscount((v) => !v);
                    if (showDiscount) setDiscountInput('');
                  }}
                >
                  {showDiscount ? 'Hapus Diskon' : '+ Diskon'}
                </button>
              </div>

              {showDiscount && (
                <div className="cw-pos-discount-row">
                  <label htmlFor="pos-discount-input">Diskon (Rp)</label>
                  <input
                    id="pos-discount-input"
                    type="text"
                    inputMode="numeric"
                    className="cw-pos-discount-input"
                    placeholder="0"
                    value={discountInput}
                    onChange={(e) => setDiscountInput(e.target.value.replace(/\D/g, ''))}
                  />
                </div>
              )}

              <dl className="cw-pos-summary">
                <div>
                  <dt>Subtotal</dt>
                  <dd>{formatIDR(totals.subtotal)}</dd>
                </div>
                {totals.discount > 0 && (
                  <div className="cw-pos-summary__discount">
                    <dt>Diskon</dt>
                    <dd>-{formatIDR(totals.discount)}</dd>
                  </div>
                )}
                {taxEnabled && (
                  <div>
                    <dt>PB1 (10%)</dt>
                    <dd>{formatIDR(totals.tax)}</dd>
                  </div>
                )}
                <div className="cw-pos-summary__total">
                  <dt>Total</dt>
                  <dd>{formatIDR(totals.total)}</dd>
                </div>
              </dl>

              <div className="cw-pos-cart-cta-stack">
                <div className="cw-pos-cart-cta-secondary">
                  <button
                    type="button"
                    className="cw-pos-hold-btn"
                    disabled={liveCart.length === 0 || savingOpenBill}
                    onClick={handleSaveOpenBill}
                  >
                    {savingOpenBill ? 'Menyimpan...' : 'Open Bill'}
                  </button>
                  <button
                    type="button"
                    className="cw-pos-hold-btn"
                    disabled={liveCart.length === 0}
                    onClick={() => openCheckout(null, 'split')}
                  >
                    Split Bill
                  </button>
                </div>
                <button
                  type="button"
                  className="cw-pos-pay-btn"
                  disabled={liveCart.length === 0}
                  onClick={() => openCheckout(null, 'qris')}
                >
                  <span>Bayar</span>
                  <strong>{formatIDR(totals.total)}</strong>
                </button>
              </div>
            </div>
          </aside>

          {liveCart.length > 0 && !mobileCartOpen && (
            <button
              type="button"
              className="cw-pos-mobile-bar"
              onClick={() => setMobileCartOpen(true)}
            >
              <span>
                <strong>{totalItems} item</strong> · Lihat Pesanan
              </span>
              <strong>{formatIDR(totals.total)}</strong>
            </button>
          )}
        </main>
      )}

      {/* VIEW 2: OPEN BILLS & LIVE INCOMING TABLE ORDERS QUEUE */}
      {activeView === 'tables' && (
        <main className="cw-pos-subpage">
          <div className="cw-pos-subpage__inner">
            {openBills.length > 0 && (
              <section className="cw-pos-openbills-block">
                <div className="cw-pos-subpage__head" style={{ marginBottom: 14 }}>
                  <div>
                    <h2>Open Bill Aktif ({openBills.length})</h2>
                    <p>Tagihan meja / pelanggan yang disimpan sementara untuk dibayar belakangan (termasuk Split Bill).</p>
                  </div>
                </div>
                <ul className="cw-pos-queue-grid" role="list">
                  {openBills.map((bill) => (
                    <li key={bill.id} className="cw-pos-queue-card">
                      <div className="cw-pos-queue-card__head">
                        <div className="cw-pos-queue-card__table">
                          <span className="cw-pos-table-tag">
                            {bill.tableNumber ? `Meja ${bill.tableNumber}` : bill.customerName || 'Open Bill'}
                          </span>
                          <div>
                            <strong>{bill.orderNumber}</strong>
                            <small className="cw-pos-muted">{formatDateTime(bill.createdAt)}</small>
                          </div>
                        </div>
                        <span className="cw-pos-status-pill cw-pos-status-pill--preparing">Open Bill</span>
                      </div>
                      <ul className="cw-pos-queue-items" role="list">
                        {bill.items.map((item, idx) => (
                          <li key={`${item.id}-${idx}`}>
                            <span className="cw-pos-queue-items__qty">{item.qty}×</span>
                            <div>
                              <strong>{item.name}</strong>
                              {item.note && <small>{item.note}</small>}
                            </div>
                          </li>
                        ))}
                      </ul>
                      <div className="cw-pos-queue-card__foot">
                        <div className="cw-pos-queue-card__total">
                          <span>Total Tagihan</span>
                          <strong>{formatIDR(bill.total)}</strong>
                        </div>
                        <div className="cw-pos-queue-card__actions">
                          <button
                            type="button"
                            className="cw-pos-queue-btn cw-pos-queue-btn--pay"
                            onClick={() => openCheckout(bill, 'qris')}
                          >
                            Bayar
                          </button>
                          <button
                            type="button"
                            className="cw-pos-queue-btn"
                            onClick={() => openCheckout(bill, 'split')}
                          >
                            Split Bill
                          </button>
                          {pendingVoidOrderIds.includes(bill.id) ? (
                            <span className="sm-appr-pill sm-appr-pill--pending">Menunggu Void</span>
                          ) : (
                            <button
                              type="button"
                              className="cw-pos-queue-btn"
                              onClick={() => setVoidTargetOrder(bill)}
                            >
                              Void
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <div className="cw-pos-subpage__head">
              <div>
                <h1>Antrean Pesanan · {OUTLET_LABELS[effectiveOutlet]}</h1>
                <p>Pesanan dari QR Meja dan Ambil di Bar masuk otomatis secara real-time.</p>
              </div>
              <div className="cw-pos-head-actions">
                <label className="cw-pos-toggle-row">
                  <input
                    type="checkbox"
                    checked={soundEnabled}
                    onChange={(e) => setSoundEnabled(e.target.checked)}
                  />
                  <span>Bunyi notifikasi</span>
                </label>
                <a
                  href={testTableHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cw-btn"
                >
                  Uji Pesan Meja {testTableNumber} ({OUTLET_LABELS[effectiveOutlet]})
                </a>
              </div>
            </div>

            <div className="cw-pos-history-filters" role="group" aria-label="Filter status pesanan meja">
              {[
                { id: 'active', label: `Aktif (${activeTableOrdersCount})` },
                { id: 'new', label: 'Belum Lunas' },
                { id: 'preparing', label: 'Diracik' },
                { id: 'ready', label: 'Siap' },
                { id: 'completed', label: 'Selesai' },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  className="cw-pos-cat-btn"
                  aria-pressed={tableQueueFilter === tab.id}
                  onClick={() => setTableQueueFilter(tab.id)}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {filteredTableOrders.length === 0 ? (
              <div className="cw-pos-empty-box">
                <p>Belum ada pesanan meja pada status ini.</p>
                <a
                  href={testTableHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="cw-btn"
                >
                  Buka Halaman Pelanggan (Meja {testTableNumber} · {OUTLET_LABELS[effectiveOutlet]})
                </a>
              </div>
            ) : (
              <ul className="cw-pos-queue-grid" role="list">
                {filteredTableOrders.map((order) => {
                  const isUnpaid = order.payment?.paid === false;
                  const status = getEffectiveTableStatus(order);
                  const shortCreatedAt = formatDateTime(order.createdAt).replace(/\s*20\d{2},?\s*/, ', ');
                  const displayCustomer =
                    order.customerName ||
                    (order.tableNumber ? `Meja ${order.tableNumber}` : 'Tamu Bar');
                  return (
                    <li key={order.id} className="cw-pos-queue-card">
                      <div className="cw-pos-queue-card__head">
                        <span className="cw-pos-table-tag">
                          {order.tableNumber ? `Meja ${order.tableNumber}` : 'Ambil di Bar'}
                        </span>
                        <span className={`cw-pos-status-pill cw-pos-status-pill--${status}`}>
                          {status === 'new' && isUnpaid
                            ? 'Menunggu Bayar'
                            : ORDER_STATUS_META[status]?.label || status}
                        </span>
                      </div>

                      <div className="cw-pos-queue-card__identity">
                        <div className="cw-pos-queue-card__customer-row">
                          <strong className="cw-pos-queue-card__customer">{displayCustomer}</strong>
                          <span
                            className={`cw-pos-badge ${isUnpaid ? 'cw-pos-badge--unpaid' : 'cw-pos-badge--qris'}`}
                          >
                            {isUnpaid
                              ? order.payment?.method === 'qris'
                                ? 'Menunggu QRIS'
                                : 'Bayar di Kasir'
                              : order.tableNumber
                                ? 'LUNAS · QRIS Meja'
                                : 'LUNAS · QRIS'}
                          </span>
                        </div>
                        <p className="cw-pos-queue-card__ref cw-pos-tabular">
                          <span>{order.orderNumber}</span>
                          <span aria-hidden="true">·</span>
                          <span>{shortCreatedAt}</span>
                        </p>
                      </div>

                      <ul className="cw-pos-queue-items" role="list">
                        {order.items.map((item) => (
                          <li key={item.id}>
                            <span className="cw-pos-queue-items__qty">{item.qty}×</span>
                            <div>
                              <strong>{item.name}</strong>
                              {item.note && <small>{item.note}</small>}
                            </div>
                          </li>
                        ))}
                      </ul>

                      <div className="cw-pos-queue-card__foot">
                        <div className="cw-pos-queue-card__total">
                          <span>Total</span>
                          <strong>{formatIDR(order.total)}</strong>
                        </div>

                        <div className="cw-pos-queue-card__actions">
                          {isUnpaid && (
                            <button
                              type="button"
                              className="cw-pos-queue-btn cw-pos-queue-btn--pay"
                              onClick={() =>
                                handleMarkTableOrderPaid(order.id, order.payment?.method === 'qris')
                              }
                            >
                              {order.payment?.method === 'qris' ? 'Konfirmasi QRIS' : 'Tandai Lunas'}
                            </button>
                          )}
                          {status === 'preparing' && (
                            <button
                              type="button"
                              className="cw-pos-queue-btn cw-pos-queue-btn--primary"
                              onClick={() => handleAdvanceTableOrder(order.id, 'ready')}
                            >
                              {order.tableNumber ? 'Siap Diantar' : 'Siap Diambil'}
                            </button>
                          )}
                          {status === 'ready' && (
                            <button
                              type="button"
                              className="cw-pos-queue-btn cw-pos-queue-btn--done"
                              onClick={() => handleAdvanceTableOrder(order.id, 'completed')}
                            >
                              {order.tableNumber ? 'Selesai Diantar' : 'Selesai Diambil'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="cw-pos-table-btn"
                            onClick={() => setReceiptOrder(order)}
                          >
                            <IconPrinter size={15} />
                            <span>Struk</span>
                          </button>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </main>
      )}

      {/* VIEW 3: TABLE QR STUDIO (Manager + Owner) */}
      {activeView === 'table-qr' && canManageOps && (
        <main className="cw-pos-subpage">
          <div className="cw-pos-subpage__inner">
            <div className="cw-pos-subpage__head">
              <div>
                <h1>
                  QR Meja · {OUTLET_LABELS[effectiveOutlet] || 'Blok M'} ({branchTables.length})
                </h1>
                <p>
                  Daftar nomor meja di Kasir otomatis mengikuti stok QR Meja aktif di cabang ini.
                </p>
              </div>
              <button
                type="button"
                className="cw-btn"
                disabled={branchTables.length === 0}
                onClick={() => triggerPrint('table-qr')}
              >
                <IconPrinter size={16} />
                <span>Cetak Semua QR Meja</span>
              </button>
            </div>

            <div className="cw-pos-qr-controls">
              <div className="cw-field cw-pos-qr-origin">
                <label htmlFor="pos-qr-origin" className="cw-field__label">
                  Alamat Website / Domain QR
                </label>
                <input
                  id="pos-qr-origin"
                  type="url"
                  className="cw-input"
                  value={qrBaseOrigin}
                  onChange={(e) => setQrBaseOrigin(e.target.value)}
                />
              </div>

              <form className="cw-pos-add-table" onSubmit={handleAddTable}>
                <div className="cw-field">
                  <label htmlFor="pos-new-table-no" className="cw-field__label">
                    No. Meja
                  </label>
                  <input
                    id="pos-new-table-no"
                    type="text"
                    className="cw-input"
                    placeholder={String(
                      tables.reduce(
                        (m, t) => Math.max(m, Number(String(t.number).replace(/\D/g, '')) || 0),
                        0
                      ) + 1
                    ).padStart(2, '0')}
                    value={newTableNo}
                    onChange={(e) => setNewTableNo(e.target.value)}
                    maxLength={8}
                  />
                </div>
                <div className="cw-field">
                  <label htmlFor="pos-new-table-area" className="cw-field__label">
                    Area ({OUTLET_LABELS[effectiveOutlet] || 'Blok M'})
                  </label>
                  <select
                    id="pos-new-table-area"
                    className="cw-select"
                    value={newTableArea}
                    onChange={(e) => setNewTableArea(e.target.value)}
                  >
                    {effectiveOutlet === 'subud' ? (
                      <>
                        <option value="Subud Courtyard">Subud Courtyard</option>
                        <option value="Subud Indoor">Subud Indoor</option>
                        <option value="Subud Outdoor">Subud Outdoor</option>
                      </>
                    ) : (
                      <>
                        <option value="Blok M Slow Bar">Blok M Slow Bar</option>
                        <option value="Blok M Outdoor">Blok M Outdoor</option>
                        <option value="Blok M VIP">Blok M VIP</option>
                      </>
                    )}
                  </select>
                </div>
                <button type="submit" className="cw-btn">
                  <IconPlus size={16} />
                  <span>Tambah Meja</span>
                </button>
              </form>
            </div>

            {branchTables.length === 0 ? (
              <div className="cw-pos-empty-state">
                <p>Belum ada stok QR Meja di {OUTLET_LABELS[effectiveOutlet] || 'cabang ini'}.</p>
                <span>Tambahkan nomor meja di atas agar muncul di pilihan No. Meja kasir.</span>
              </div>
            ) : (
              <ul className="cw-pos-qr-grid" id="cw-pos-printable-table-qr" role="list">
                {branchTables.map((t) => {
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
                        <QrCodeSvg
                          value={tableUrl}
                          size={164}
                          darkColor="#111114"
                          label={`QR Meja ${t.number}`}
                        />
                      </div>

                      <p className="cw-pos-qr-card__cta">Scan untuk pesan &amp; bayar QRIS dari meja</p>
                      <p className="cw-pos-qr-card__url" title={tableUrl}>
                        /order?meja={t.number}
                      </p>

                      <div className="cw-pos-qr-card__actions">
                        <a
                          href={`/order?meja=${encodeURIComponent(t.number)}&cabang=${encodeURIComponent(effectiveOutlet)}`}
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
            )}
          </div>
        </main>
      )}

      {/* VIEW 3B: SHIFT KASIR & CASH DRAWER */}
      {activeView === 'shift' && (
        <PosShiftView
          outletSlug={effectiveOutlet}
          lockedOutlet={Boolean(lockedOutlet)}
          onShiftChanged={loadWorkspaceData}
        />
      )}

      {/* VIEW 4: INVENTORY & RAW MATERIALS (Manager + Owner) */}
      {activeView === 'inventory' && canManageOps && (
        <PosInventoryView
          products={pricedProducts}
          onCatalogUpdated={loadWorkspaceData}
          canDeleteExpense={isOwner}
        />
      )}

      {/* VIEW 5: PROFIT & LOSS REPORT (Owner ONLY) */}
      {activeView === 'profit' && isOwner && <PosProfitView />}

      {/* VIEW 6: PRICING & HPP MANAGER (Owner ONLY) */}
      {activeView === 'prices' && isOwner && (
        <main className="cw-pos-subpage">
          <div className="cw-pos-subpage__inner">
            <div className="cw-pos-subpage__head">
              <div>
                <h1>Kelola Harga Jual &amp; HPP Modal (Owner)</h1>
                <p>
                  Atur harga jual dan HPP bahan baku per menu. Margin kotor otomatis dihitung untuk laporan Laba &amp; Rugi.
                </p>
              </div>
            </div>

            <search className="cw-pos-search cw-pos-search--wide">
              <label htmlFor="pos-price-search" className="visually-hidden">
                Cari menu untuk ubah harga dan HPP
              </label>
              <span className="cw-pos-search__icon" aria-hidden="true">
                <IconSearch size={17} />
              </span>
              <input
                id="pos-price-search"
                type="search"
                className="cw-pos-search__input"
                placeholder="Cari nama menu atau kategori..."
                value={priceQuery}
                onChange={(e) => setPriceQuery(e.target.value)}
                autoComplete="off"
              />
            </search>

            <div className="cw-pos-table-wrap">
              <table className="cw-pos-table">
                <thead>
                  <tr>
                    <th scope="col">Menu</th>
                    <th scope="col">Kategori</th>
                    <th scope="col">Harga Jual (Rp)</th>
                    <th scope="col">Modal / HPP (Rp)</th>
                    <th scope="col">Laba Kotor / Cup</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredPrices.map((p) => {
                    const margin = p.price - p.hpp;
                    const pct = p.price > 0 ? Math.round((margin / p.price) * 100) : 0;
                    return (
                      <tr key={p.id}>
                        <td>
                          <div className="cw-pos-price-product">
                            <img src={p.thumbnail} alt="" width="40" height="40" loading="lazy" />
                            <span>{p.name}</span>
                          </div>
                        </td>
                        <td>{p.catLabel}</td>
                        <td>
                          <input
                            type="text"
                            inputMode="numeric"
                            aria-label={`Harga jual ${p.name}`}
                            className="cw-pos-price-input"
                            defaultValue={String(p.price)}
                            key={`p-${p.id}-${p.price}`}
                            onBlur={(e) => {
                              const nextPrice = Number(e.target.value.replace(/\D/g, ''));
                              if (Number.isFinite(nextPrice)) {
                                handleUpdatePricing(p, nextPrice, p.hpp);
                              }
                            }}
                          />
                        </td>
                        <td>
                          <input
                            type="text"
                            inputMode="numeric"
                            aria-label={`HPP ${p.name}`}
                            className="cw-pos-price-input"
                            defaultValue={String(p.hpp)}
                            key={`h-${p.id}-${p.hpp}`}
                            onBlur={(e) => {
                              const nextHpp = Number(e.target.value.replace(/\D/g, ''));
                              if (Number.isFinite(nextHpp)) {
                                handleUpdatePricing(p, p.price, nextHpp);
                              }
                            }}
                          />
                          {p.recipeCount > 0 && (
                            <div className="cw-pos-muted" style={{ fontSize: '0.72rem', marginTop: 3 }}>
                              {p.hppMode === 'recipe'
                                ? `Auto Resep (${p.recipeCount} bahan)`
                                : `Manual (${p.recipeCount} bahan)`}
                            </div>
                          )}
                        </td>
                        <td className="cw-pos-tabular">
                          <strong>{formatIDR(margin)}</strong>{' '}
                          <span className="cw-pos-muted">({pct}%)</span>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </main>
      )}

      {/* VIEW 7: TRANSACTION HISTORY */}
      {activeView === 'history' && (
        <main className="cw-pos-subpage">
          <div className="cw-pos-subpage__inner">
            <div className="cw-pos-subpage__head">
              <div>
                <h1>Riwayat Transaksi · {OUTLET_LABELS[effectiveOutlet]}</h1>
                <p>Data transaksi tersimpan permanen di PostgreSQL. Void / Refund memerlukan otorisasi Owner / Kepala Cafe.</p>
              </div>
              <button
                type="button"
                className="cw-pos-table-btn"
                disabled={filteredOrders.length === 0}
                onClick={handleExportHistoryCsv}
              >
                <IconDownload size={14} />
                <span>Export CSV (Excel)</span>
              </button>
            </div>

            <div className="cw-pos-kpis">
              <div className="cw-pos-kpi cw-pos-kpi--navy">
                <span>Total Omzet</span>
                <strong>{formatIDR(shiftStats.revenue)}</strong>
                <small>{shiftStats.count} transaksi lunas</small>
              </div>
              <div className="cw-pos-kpi">
                <span>QRIS Dinamis</span>
                <strong>{formatIDR(shiftStats.qrisTotal)}</strong>
              </div>
              <div className="cw-pos-kpi">
                <span>EDC BCA</span>
                <strong>{formatIDR(shiftStats.edcTotal)}</strong>
              </div>
              <div className="cw-pos-kpi">
                <span>Tunai</span>
                <strong>{formatIDR(shiftStats.cashTotal)}</strong>
              </div>
            </div>

            <div className="cw-pos-history-filters" role="group" aria-label="Filter metode bayar">
              {[
                { id: 'all', label: 'Semua' },
                { id: 'qris', label: 'QRIS Dinamis' },
                { id: 'edc_bca', label: 'EDC BCA' },
                { id: 'cash', label: 'Tunai' },
                { id: 'split', label: 'Split Bill' },
                { id: 'staff_tab', label: 'Kasbon Staf' },
                { id: 'voided', label: 'Void / Refund' },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  className="cw-pos-cat-btn"
                  aria-pressed={historyFilter === f.id}
                  onClick={() => setHistoryFilter(f.id)}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {filteredOrders.length === 0 ? (
              <div className="cw-pos-empty-box">
                <p>Belum ada transaksi untuk filter ini.</p>
                <button type="button" className="cw-btn" onClick={() => setActiveView('pos')}>
                  Buat Transaksi Baru
                </button>
              </div>
            ) : (
              <div className="cw-pos-table-wrap">
                <table className="cw-pos-table">
                  <thead>
                    <tr>
                      <th scope="col">Order</th>
                      <th scope="col">Waktu</th>
                      <th scope="col">Pelanggan / Item</th>
                      <th scope="col">Pembayaran</th>
                      <th scope="col">Total</th>
                      <th scope="col">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredOrders.map((order) => {
                      const isVoided = order.status === 'voided' || order.status === 'refunded';
                      return (
                        <tr key={order.id} className={isVoided ? 'cw-pos-row-void' : undefined}>
                          <td>
                            <strong>{order.orderNumber}</strong>
                            {order.offlinePending && (
                              <div>
                                <span className="sm-pos-offline-badge">Belum Sinkron</span>
                              </div>
                            )}
                            {order.tableNumber && (
                              <div className="cw-pos-muted">Meja {order.tableNumber}</div>
                            )}
                          </td>
                          <td>{formatDateTime(order.createdAt)}</td>
                          <td>
                            <div>{order.customerName || (order.orderType === 'dine-in' ? 'Dine In' : 'Takeaway')}</div>
                            <small className="cw-pos-muted">
                              {order.items.reduce((s, i) => s + i.qty, 0)} item ·{' '}
                              {order.items.map((i) => i.name).slice(0, 2).join(', ')}
                              {order.items.length > 2 ? ` +${order.items.length - 2}` : ''}
                            </small>
                            {order.voidReason && (
                              <div className="cw-pos-diff-neg">Alasan: {order.voidReason}</div>
                            )}
                          </td>
                          <td>
                            <PaymentBadge payment={order.payment} status={order.status} />
                            {(order.payment.approvalCode || order.payment.refId) && (
                              <div className="cw-pos-muted">
                                Ref: {order.payment.approvalCode || order.payment.refId}
                              </div>
                            )}
                          </td>
                          <td>
                            <strong className="cw-pos-tabular">{formatIDR(order.total)}</strong>
                          </td>
                          <td>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                className="cw-pos-table-btn"
                                onClick={() => setReceiptOrder(order)}
                              >
                                <IconPrinter size={15} />
                                <span>Struk</span>
                              </button>
                              {!isVoided && !order.offlinePending && (
                                pendingVoidOrderIds.includes(order.id) ? (
                                  <span className="sm-appr-pill sm-appr-pill--pending">
                                    Menunggu Void Owner
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    className="cw-pos-table-btn cw-pos-table-btn--danger"
                                    onClick={() => setVoidTargetOrder(order)}
                                  >
                                    Void
                                  </button>
                                )
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </main>
      )}

      {/* VIEW 8: STAFF & RBAC MANAGEMENT (Owner ONLY) */}
      {activeView === 'users' && isOwner && <PosUsersView currentUserId={currentUser.id} />}

      {/* NATIVE <dialog>: CHECKOUT & PAYMENT */}
      <dialog
        ref={checkoutDialogRef}
        className="cw-pos-dialog"
        aria-labelledby="pos-checkout-title"
        onCancel={(e) => {
          if (edcBusy) e.preventDefault();
          else closeCheckout();
        }}
        onClose={() => {
          if (checkoutOpen && !edcBusy) setCheckoutOpen(false);
        }}
      >
        <div className="cw-pos-dialog__box">
          <div className="cw-pos-dialog__head">
            <div>
              <p className="cw-pos-dialog__eyebrow">
                {settlingOrder ? `Lunasi Open Bill ${pendingOrderNumber}` : `Order ${pendingOrderNumber}`}
              </p>
              <h1 id="pos-checkout-title" className="cw-pos-dialog__title">
                Pembayaran · {formatIDR(payTab === 'staff_tab' ? staffTabPreview.total : checkoutTotal)}
              </h1>
            </div>
            <button
              type="button"
              className="cw-pos-dialog__close"
              aria-label="Tutup pembayaran"
              disabled={edcBusy}
              onClick={closeCheckout}
            >
              <IconClose size={18} />
            </button>
          </div>

          {checkoutError && (
            <p className="cw-pos-error" role="alert">
              {checkoutError}
            </p>
          )}

          <div className="cw-pos-pay-tabs cw-pos-pay-tabs--5" role="group" aria-label="Pilih metode pembayaran">
            <button
              type="button"
              className="cw-pos-pay-tab"
              aria-pressed={payTab === 'qris'}
              disabled={edcBusy}
              onClick={() => setPayTab('qris')}
            >
              <IconQrCode size={18} />
              <span>QRIS</span>
            </button>
            <button
              type="button"
              className="cw-pos-pay-tab"
              aria-pressed={payTab === 'edc_bca'}
              disabled={edcBusy}
              onClick={() => setPayTab('edc_bca')}
            >
              <IconCreditCard size={18} />
              <span>EDC BCA</span>
            </button>
            <button
              type="button"
              className="cw-pos-pay-tab"
              aria-pressed={payTab === 'cash'}
              disabled={edcBusy}
              onClick={() => setPayTab('cash')}
            >
              <IconCash size={18} />
              <span>Tunai</span>
            </button>
            <button
              type="button"
              className="cw-pos-pay-tab"
              aria-pressed={payTab === 'split'}
              disabled={edcBusy}
              onClick={() => setPayTab('split')}
            >
              <IconReceipt size={18} />
              <span>Split Bill</span>
            </button>
            <button
              type="button"
              className="cw-pos-pay-tab"
              aria-pressed={payTab === 'staff_tab'}
              disabled={edcBusy}
              onClick={() => setPayTab('staff_tab')}
            >
              <IconUsersOutline size={18} />
              <span>Kasbon</span>
            </button>
          </div>

          {payTab === 'qris' && (
            <div className="cw-pos-pay-panel">
              <div className="cw-pos-qris-card">
                <div className="cw-pos-qris-card__top">
                  <span className="cw-pos-qris-logo">QRIS</span>
                  <span
                    className={`cw-pos-qris-sim-tag${qrisInfo.isLive ? ' cw-pos-qris-sim-tag--live' : ''}`}
                  >
                    {qrisInfo.isAutoSnap
                      ? `${qrisInfo.provider === 'midtrans' ? 'Midtrans' : 'BCA SNAP'} Auto-LUNAS (${qrisInfo.snapMode === 'production' ? 'Live' : 'Sandbox'})`
                      : qrisInfo.isLive
                        ? `QRIS ${qrisInfo.acquirer} · Nominal Terkunci`
                        : 'Simulasi · Atur QRIS di Admin Studio'}
                  </span>
                </div>

                <p className="cw-pos-qris-merchant">{qrisInfo.merchantName}</p>
                <p className="cw-pos-qris-amount">{formatIDR(checkoutTotal)}</p>

                <div className="cw-pos-qris-matrix">
                  {bcaQrisLoading ? (
                    <p className="cw-pos-muted" style={{ padding: '72px 12px', textAlign: 'center' }}>
                      Membuat QRIS Dinamis {midtrans.enabled ? 'Midtrans' : 'BCA SNAP'}...
                    </p>
                  ) : qrisPayload ? (
                    <QrCodeSvg
                      value={qrisPayload}
                      size={196}
                      darkColor="#09090b"
                      label={`Kode QRIS ${qrisInfo.acquirer} sebesar ${formatIDR(checkoutTotal)}`}
                    />
                  ) : qrisInfo.qrCodeUrl ? (
                    <img
                      src={qrisInfo.qrCodeUrl}
                      alt={`Kode QRIS ${qrisInfo.acquirer} sebesar ${formatIDR(checkoutTotal)}`}
                      width={196}
                      height={196}
                      style={{ display: 'block', borderRadius: 8 }}
                    />
                  ) : null}
                </div>

                <p className="cw-pos-qris-status" role="status" aria-live="polite">
                  {qrisInfo.isAutoSnap
                    ? `Menunggu pembayaran otomatis ${qrisInfo.acquirer} · Cek tiap 2 dtk · ${formatCountdown(qrisCountdown)}`
                    : qrisInfo.isLive
                      ? `Scan dengan mobile banking / e-wallet · Cek notif Merchant ${qrisInfo.acquirer} · ${formatCountdown(qrisCountdown)}`
                      : `Menunggu pembayaran pelanggan · Berlaku ${formatCountdown(qrisCountdown)}`}
                </p>
                {bcaQrisError && (
                  <p className="cw-pos-muted" style={{ fontSize: '0.74rem', marginTop: 4 }}>
                    {bcaQrisError}
                  </p>
                )}

                <details className="cw-pos-qris-payload">
                  <summary>Lihat Payload EMVCo Dinamis (Tag 54 terkunci)</summary>
                  <code>{qrisPayload}</code>
                </details>
              </div>

              <div className="cw-pos-pay-actions">
                <button
                  type="button"
                  className="cw-pos-btn-primary"
                  disabled={submittingOrder}
                  onClick={handleSimulateQrisPaid}
                >
                  <IconCheck size={17} />
                  <span>
                    {submittingOrder
                      ? 'Menyimpan...'
                      : qrisInfo.isLive
                        ? `Konfirmasi Lunas (${qrisInfo.acquirer})`
                        : 'Simulasi Webhook LUNAS'}
                  </span>
                </button>
              </div>
            </div>
          )}

          {payTab === 'edc_bca' && (
            <div className="cw-pos-pay-panel">
              <div className="cw-pos-segment cw-pos-segment--full" role="group" aria-label="Mode mesin EDC BCA">
                <button
                  type="button"
                  aria-pressed={edcMode === 'ecr'}
                  disabled={edcBusy}
                  onClick={() => setEdcMode('ecr')}
                >
                  ECR Terhubung (Simulasi)
                </button>
                <button
                  type="button"
                  aria-pressed={edcMode === 'manual'}
                  disabled={edcBusy}
                  onClick={() => setEdcMode('manual')}
                >
                  EDC Standalone (Manual)
                </button>
              </div>

              <div className="cw-pos-edc-channels" role="group" aria-label="Jenis transaksi EDC BCA">
                {['QRIS EDC', 'Debit BCA', 'Kartu Kredit'].map((ch) => (
                  <button
                    key={ch}
                    type="button"
                    className="cw-pos-cat-btn"
                    aria-pressed={edcChannel === ch}
                    disabled={edcBusy}
                    onClick={() => setEdcChannel(ch)}
                  >
                    {ch}
                  </button>
                ))}
              </div>

              {edcMode === 'ecr' ? (
                <div className="cw-pos-edc-terminal">
                  <div className="cw-pos-edc-screen" role="status" aria-live="polite">
                    <span className="cw-pos-edc-screen__brand">BCA EDC · ECR BRIDGE (SIMULASI)</span>
                    {edcStep === 'idle' && (
                      <>
                        <strong>SIAP KIRIM NOMINAL</strong>
                        <p>Nominal {formatIDR(checkoutTotal)} akan dikirim otomatis ke terminal EDC BCA ({edcChannel}).</p>
                      </>
                    )}
                    {edcStep === 'connecting' && (
                      <>
                        <strong>MENGHUBUNGI TERMINAL EDC...</strong>
                        <p>Handshake port USB/LAN ECR · TID A8201944</p>
                      </>
                    )}
                    {edcStep === 'waiting' && (
                      <>
                        <strong>NOMINAL TERKIRIM: {formatIDR(checkoutTotal)}</strong>
                        <p>Minta pelanggan tap kartu / scan QRIS di mesin EDC BCA...</p>
                      </>
                    )}
                    {edcStep === 'approved' && (
                      <>
                        <strong>TRANSAKSI APPROVED ✓</strong>
                        <p>Menyimpan ke PostgreSQL dan menyiapkan struk...</p>
                      </>
                    )}
                  </div>

                  <button
                    type="button"
                    className="cw-pos-btn-primary"
                    disabled={edcBusy || edcStep === 'approved'}
                    onClick={handleStartEdcEcr}
                  >
                    {edcBusy
                      ? 'Menunggu Respon EDC BCA...'
                      : `Kirim ${formatIDR(checkoutTotal)} ke EDC BCA`}
                  </button>
                </div>
              ) : (
                <form className="cw-pos-edc-manual" onSubmit={handleConfirmEdcManual}>
                  <p className="cw-pos-hint cw-pos-hint--left">
                    Input nominal <strong>{formatIDR(checkoutTotal)}</strong> di mesin EDC BCA kasir, lalu catat kode dari struk EDC:
                  </p>

                  <div className="cw-pos-field-grid">
                    <div className="cw-field">
                      <label htmlFor="pos-edc-approval" className="cw-field__label">
                        Approval Code <span className="cw-field__req">*</span>
                      </label>
                      <input
                        id="pos-edc-approval"
                        type="text"
                        className="cw-input"
                        placeholder="Mis. 482910"
                        value={manualApproval}
                        onChange={(e) => {
                          setManualApproval(e.target.value);
                          setManualError('');
                        }}
                        maxLength={12}
                        autoComplete="off"
                      />
                    </div>
                    <div className="cw-field">
                      <label htmlFor="pos-edc-trace" className="cw-field__label">
                        Trace No (opsional)
                      </label>
                      <input
                        id="pos-edc-trace"
                        type="text"
                        className="cw-input"
                        placeholder="Mis. 000142"
                        value={manualTrace}
                        onChange={(e) => setManualTrace(e.target.value)}
                        maxLength={12}
                        autoComplete="off"
                      />
                    </div>
                  </div>

                  {manualError && (
                    <p className="cw-pos-error" role="alert">
                      {manualError}
                    </p>
                  )}

                  <button type="submit" className="cw-pos-btn-primary" disabled={submittingOrder}>
                    <IconCheck size={17} />
                    <span>{submittingOrder ? 'Menyimpan...' : 'Konfirmasi Lunas EDC BCA'}</span>
                  </button>
                </form>
              )}
            </div>
          )}

          {payTab === 'cash' && (
            <form className="cw-pos-pay-panel" onSubmit={handleConfirmCash}>
              <div className="cw-field">
                <label htmlFor="pos-cash-received" className="cw-field__label">
                  Uang Diterima (Rp)
                </label>
                <input
                  id="pos-cash-received"
                  type="text"
                  inputMode="numeric"
                  className="cw-input cw-pos-cash-input"
                  value={cashInput}
                  onChange={(e) => setCashInput(e.target.value.replace(/\D/g, ''))}
                  autoFocus
                />
              </div>

              <div className="cw-pos-quick-bills">
                {quickCashBills.map((bill, i) => (
                  <button
                    key={bill}
                    type="button"
                    className="cw-pos-cat-btn"
                    aria-pressed={cashReceivedNum === bill}
                    onClick={() => setCashInput(String(bill))}
                  >
                    {i === 0 ? `Uang Pas (${formatIDR(bill)})` : formatIDR(bill)}
                  </button>
                ))}
              </div>

              <div
                className={`cw-pos-change-box${cashChange < 0 ? ' cw-pos-change-box--short' : ''}`}
                role="status"
                aria-live="polite"
              >
                <span>{cashChange < 0 ? 'Kurang Bayar' : 'Kembalian'}</span>
                <strong>{formatIDR(Math.abs(cashChange))}</strong>
              </div>

              <button
                type="submit"
                className="cw-pos-btn-primary"
                disabled={cashReceivedNum < checkoutTotal || submittingOrder}
              >
                <IconCheck size={17} />
                <span>{submittingOrder ? 'Menyimpan...' : 'Selesaikan Pembayaran Tunai'}</span>
              </button>
            </form>
          )}

          {payTab === 'split' && (
            <div className="cw-pos-pay-panel">
              <div className="cw-pos-segment cw-pos-segment--full" role="group" aria-label="Mode Split Bill">
                <button
                  type="button"
                  aria-pressed={splitMode === 'items'}
                  onClick={() => {
                    setSplitMode('items');
                    setCheckoutError('');
                  }}
                >
                  Pisah per Item
                </button>
                <button
                  type="button"
                  aria-pressed={splitMode === 'equal'}
                  onClick={() => {
                    setSplitMode('equal');
                    setCheckoutError('');
                  }}
                >
                  Patungan (Bagi Rata)
                </button>
                <button
                  type="button"
                  aria-pressed={splitMode === 'amount'}
                  onClick={() => {
                    setSplitMode('amount');
                    setCheckoutError('');
                  }}
                >
                  Multi Metode
                </button>
              </div>

              {splitMode === 'items' && (
                <form className="cw-pos-split-stack" onSubmit={handleConfirmSplitItems}>
                  <p className="cw-pos-hint cw-pos-hint--left">
                    Pilih item yang mau dibayar pada nota ini. Item yang belum dipilih otomatis tetap tersimpan untuk pembayaran berikutnya.
                  </p>

                  <ul className="cw-pos-split-items" role="list">
                    {splitSourceItems.map((it) => {
                      const picked = Math.min(it.qty, Math.max(0, Number(splitItemQty[it.key]) || 0));
                      return (
                        <li
                          key={it.key}
                          className={`cw-pos-split-item${picked > 0 ? ' is-picked' : ''}`}
                        >
                          <div className="cw-pos-split-item__info">
                            <strong>{it.name}</strong>
                            <small className="cw-pos-tabular">
                              {formatIDR(it.price)} · Sisa {it.qty - picked} dari {it.qty}
                            </small>
                          </div>
                          <div className="cw-pos-split-stepper">
                            <button
                              type="button"
                              aria-label={`Kurangi ${it.name}`}
                              disabled={picked <= 0}
                              onClick={() => adjustSplitItemQty(it.key, it.qty, -1)}
                            >
                              −
                            </button>
                            <span className="cw-pos-tabular">{picked}</span>
                            <button
                              type="button"
                              aria-label={`Tambah ${it.name}`}
                              disabled={picked >= it.qty}
                              onClick={() => adjustSplitItemQty(it.key, it.qty, 1)}
                            >
                              +
                            </button>
                          </div>
                        </li>
                      );
                    })}
                  </ul>

                  <div className="cw-pos-split-summary cw-pos-tabular">
                    <div>
                      <span>Nota Split Ini ({splitItemsCalc.selectedQtyCount} item)</span>
                      <strong>{formatIDR(splitItemsCalc.total)}</strong>
                    </div>
                    <div>
                      <span>Sisa Belum Dibayar</span>
                      <span>{formatIDR(splitItemsCalc.remainingTotal)}</span>
                    </div>
                  </div>

                  <div className="cw-pos-field-grid">
                    <label className="cw-field">
                      <span className="cw-field__label">Metode Nota Ini</span>
                      <select
                        className="cw-select"
                        value={splitItemMethod}
                        onChange={(e) => {
                          setSplitItemMethod(e.target.value);
                          if (e.target.value === 'cash' && splitItemsCalc.total > 0) {
                            setSplitItemCash(String(splitItemsCalc.total));
                          }
                        }}
                      >
                        <option value="qris">QRIS</option>
                        <option value="edc_bca">EDC BCA</option>
                        <option value="cash">Tunai</option>
                      </select>
                    </label>
                    <label className="cw-field">
                      <span className="cw-field__label">Nama / Label Nota (Opsional)</span>
                      <input
                        type="text"
                        className="cw-input"
                        placeholder="mis. Orang #1 / Budi"
                        value={splitItemName}
                        onChange={(e) => setSplitItemName(e.target.value)}
                        maxLength={40}
                      />
                    </label>
                  </div>

                  {splitItemMethod === 'cash' && splitItemsCalc.total > 0 && (
                    <label className="cw-field">
                      <span className="cw-field__label">Uang Tunai Diterima (Rp)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="cw-input cw-pos-tabular"
                        value={splitItemCash}
                        placeholder={String(splitItemsCalc.total)}
                        onChange={(e) => setSplitItemCash(e.target.value.replace(/\D/g, ''))}
                      />
                    </label>
                  )}

                  {splitItemMethod === 'qris' && splitItemsCalc.total > 0 && splitItemQrisInfo.payload && (
                    <div className="cw-pos-split-qr-box">
                      <QrCodeSvg
                        value={splitItemQrisInfo.payload}
                        size={148}
                        darkColor="#09090b"
                        label={`QRIS Split Bill sebesar ${formatIDR(splitItemsCalc.total)}`}
                      />
                      <div>
                        <strong>{splitItemQrisInfo.merchantName}</strong>
                        <p className="cw-pos-tabular">{formatIDR(splitItemsCalc.total)}</p>
                        <small>
                          {splitItemQrisInfo.isLive
                            ? 'QRIS BCA · Nominal otomatis terkunci'
                            : 'QRIS Dinamis · Scan lalu klik Konfirmasi'}
                        </small>
                      </div>
                    </div>
                  )}

                  <button
                    type="submit"
                    className="cw-pos-btn-primary"
                    disabled={splitItemsCalc.selectedQtyCount <= 0 || submittingOrder}
                  >
                    <IconCheck size={17} />
                    <span>
                      {submittingOrder
                        ? 'Menyimpan...'
                        : splitItemsCalc.selectedQtyCount <= 0
                          ? 'Pilih Item Terlebih Dahulu'
                          : `Bayar Nota Ini · ${formatIDR(splitItemsCalc.total)}`}
                    </span>
                  </button>
                </form>
              )}

              {splitMode === 'equal' && (
                <form className="cw-pos-split-stack" onSubmit={handleConfirmSplitEqual}>
                  <p className="cw-pos-hint cw-pos-hint--left">
                    Bagi rata <strong>{formatIDR(checkoutTotal)}</strong> untuk patungan. Tiap orang bebas pilih metode bayar berbeda.
                  </p>

                  <div className="cw-pos-split-people" role="group" aria-label="Jumlah orang patungan">
                    {[2, 3, 4, 5, 6].map((n) => (
                      <button
                        key={n}
                        type="button"
                        className={`cw-pos-split-people__btn${splitEqualCount === n ? ' is-active' : ''}`}
                        onClick={() => setSplitEqualCount(n)}
                      >
                        {n} Orang
                      </button>
                    ))}
                  </div>

                  <ul className="cw-pos-split-legs" role="list">
                    {splitEqualLegs.map((leg) => (
                      <li key={leg.index} className="cw-pos-split-leg">
                        <div>
                          <strong>{leg.label}</strong>
                          <span className="cw-pos-tabular">{formatIDR(leg.amount)}</span>
                        </div>
                        <select
                          className="cw-select"
                          value={leg.method}
                          aria-label={`Metode bayar ${leg.label}`}
                          onChange={(e) => {
                            const nextVal = e.target.value;
                            setSplitEqualMethods((prev) =>
                              prev.map((m, idx) => (idx === leg.index ? nextVal : m))
                            );
                          }}
                        >
                          <option value="qris">QRIS</option>
                          <option value="cash">Tunai</option>
                          <option value="edc_bca">EDC BCA</option>
                        </select>
                      </li>
                    ))}
                  </ul>

                  <button
                    type="submit"
                    className="cw-pos-btn-primary"
                    disabled={checkoutTotal <= 0 || submittingOrder}
                  >
                    <IconCheck size={17} />
                    <span>
                      {submittingOrder
                        ? 'Menyimpan...'
                        : `Selesaikan Patungan (${splitEqualCount} Orang)`}
                    </span>
                  </button>
                </form>
              )}

              {splitMode === 'amount' && (
                <form className="cw-pos-split-stack" onSubmit={handleConfirmSplit}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <p className="cw-pos-hint cw-pos-hint--left" style={{ margin: 0 }}>
                      Bagi tagihan <strong>{formatIDR(checkoutTotal)}</strong> ke 2 metode pembayaran.
                    </p>
                    <button
                      type="button"
                      className="cw-pos-text-btn"
                      onClick={() => setSplitAmount1(String(Math.floor(checkoutTotal / 2)))}
                    >
                      Bagi 50/50
                    </button>
                  </div>

                  <div className="cw-pos-field-grid">
                    <label className="cw-field">
                      <span className="cw-field__label">Metode #1</span>
                      <select
                        className="cw-select"
                        value={splitMethod1}
                        onChange={(e) => setSplitMethod1(e.target.value)}
                      >
                        <option value="cash">Tunai</option>
                        <option value="qris">QRIS Dinamis</option>
                        <option value="edc_bca">EDC BCA</option>
                      </select>
                    </label>
                    <label className="cw-field">
                      <span className="cw-field__label">Nominal #1 (Rp)</span>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="cw-input cw-pos-tabular"
                        value={splitAmount1}
                        onChange={(e) => setSplitAmount1(e.target.value.replace(/\D/g, ''))}
                        required
                      />
                    </label>
                  </div>

                  <div className="cw-pos-field-grid">
                    <label className="cw-field">
                      <span className="cw-field__label">Metode #2 (Sisa Otomatis)</span>
                      <select
                        className="cw-select"
                        value={splitMethod2}
                        onChange={(e) => setSplitMethod2(e.target.value)}
                      >
                        <option value="qris">QRIS Dinamis</option>
                        <option value="edc_bca">EDC BCA</option>
                        <option value="cash">Tunai</option>
                      </select>
                    </label>
                    <div className="cw-field">
                      <span className="cw-field__label">Nominal #2 (Rp)</span>
                      <div className="cw-pos-split-readonly cw-pos-tabular">
                        {formatIDR(splitVal2)}
                      </div>
                    </div>
                  </div>

                  <button
                    type="submit"
                    className="cw-pos-btn-primary"
                    disabled={splitVal1 <= 0 || splitVal2 <= 0 || submittingOrder}
                  >
                    <IconCheck size={17} />
                    <span>{submittingOrder ? 'Menyimpan...' : 'Selesaikan Split Bill'}</span>
                  </button>
                </form>
              )}
            </div>
          )}

          {payTab === 'staff_tab' && (
            <form className="cw-pos-pay-panel cw-pos-staff-panel" onSubmit={handleConfirmStaffTab}>
              <div className="cw-field">
                <label className="cw-field__label" htmlFor="pos-staff-tab-name">
                  Nama Karyawan
                </label>
                <input
                  id="pos-staff-tab-name"
                  type="text"
                  className="cw-input"
                  placeholder="Masukkan nama karyawan"
                  value={staffTabName}
                  onChange={(e) => {
                    setStaffTabName(e.target.value);
                    if (checkoutError) setCheckoutError('');
                  }}
                  maxLength={50}
                  required
                />
                {staffNames.length > 0 && (
                  <div className="cw-pos-staff-chips" role="group" aria-label="Karyawan terakhir">
                    {staffNames.map((name) => (
                      <button
                        key={name}
                        type="button"
                        className={`cw-pos-staff-chip${staffTabName.trim().toLowerCase() === name.toLowerCase() ? ' is-active' : ''}`}
                        onClick={() => {
                          setStaffTabName(name);
                          setCheckoutError('');
                        }}
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {!settlingOrder && (
                <div className="cw-field">
                  <span className="cw-field__label">Diskon Karyawan</span>
                  <div className="cw-pos-staff-disc" role="group" aria-label="Diskon karyawan">
                    {[
                      { pct: 0, label: 'Normal' },
                      { pct: 20, label: '20%' },
                      { pct: 30, label: '30%' },
                      { pct: 50, label: '50%' },
                    ].map((opt) => (
                      <button
                        key={opt.pct}
                        type="button"
                        className={`cw-pos-staff-disc__btn${staffTabDiscountPct === opt.pct ? ' is-active' : ''}`}
                        onClick={() => setStaffTabDiscountPct(opt.pct)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="cw-field">
                <span className="cw-field__label">Catatan</span>
                <input
                  type="text"
                  className="cw-input"
                  placeholder="Opsional, mis. shift sore"
                  value={staffTabNote}
                  onChange={(e) => setStaffTabNote(e.target.value)}
                  maxLength={120}
                />
              </label>

              <div className="cw-pos-staff-summary cw-pos-tabular">
                {staffTabPreview.discount > 0 && (
                  <div className="cw-pos-staff-summary__row">
                    <span>Diskon{staffTabDiscountPct > 0 ? ` Karyawan (${staffTabDiscountPct}%)` : ''}</span>
                    <span>-{formatIDR(staffTabPreview.discount)}</span>
                  </div>
                )}
                <div className="cw-pos-staff-summary__total">
                  <div>
                    <span>Total Piutang</span>
                    <small>Potong gaji · tidak masuk kas laci</small>
                  </div>
                  <strong>{formatIDR(staffTabPreview.total)}</strong>
                </div>
              </div>

              <button
                type="submit"
                className="cw-pos-btn-primary cw-pos-btn-staff"
                disabled={submittingOrder || staffTabName.trim().length < 2}
              >
                <IconCheck size={17} />
                <span>
                  {submittingOrder
                    ? 'Menyimpan...'
                    : `Simpan Kasbon · ${formatIDR(staffTabPreview.total)}`}
                </span>
              </button>
            </form>
          )}
        </div>
      </dialog>

      {/* NATIVE <dialog>: VARIAN & MODIFIER MENU */}
      <dialog
        ref={modifierDialogRef}
        className="cw-pos-dialog"
        aria-labelledby="pos-mod-title"
        {...{ closedby: 'any' }}
        onClose={() => setModifierProduct(null)}
      >
        {modifierProduct && (
          <form className="cw-pos-dialog__box" onSubmit={handleConfirmModifier}>
            <div className="cw-pos-dialog__head">
              <div>
                <p className="cw-pos-dialog__eyebrow">{modifierProduct.catLabel}</p>
                <h1 id="pos-mod-title" className="cw-pos-dialog__title">
                  {modifierProduct.name}
                </h1>
              </div>
              <button
                type="button"
                className="cw-pos-dialog__close"
                aria-label="Tutup pilihan varian"
                onClick={() => setModifierProduct(null)}
              >
                <IconClose size={18} />
              </button>
            </div>

            {modifierProduct.catSlug !== 'pastry' ? (
              <>
                <div className="cw-pos-mod-group">
                  <span className="cw-pos-mod-group__label">Suhu</span>
                  <div className="cw-pos-mod-pills">
                    {MODIFIER_GROUPS.temp.options.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="cw-pos-cat-btn"
                        aria-pressed={modTemp === opt.id}
                        onClick={() => setModTemp(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                {modTemp === 'iced' && (
                  <div className="cw-pos-mod-group">
                    <span className="cw-pos-mod-group__label">Level Es</span>
                    <div className="cw-pos-mod-pills">
                      {MODIFIER_GROUPS.ice.options.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className="cw-pos-cat-btn"
                          aria-pressed={modIce === opt.id}
                          onClick={() => setModIce(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="cw-pos-mod-group">
                  <span className="cw-pos-mod-group__label">Level Gula</span>
                  <div className="cw-pos-mod-pills">
                    {MODIFIER_GROUPS.sugar.options.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        className="cw-pos-cat-btn"
                        aria-pressed={modSugar === opt.id}
                        onClick={() => setModSugar(opt.id)}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="cw-pos-mod-group">
                  <span className="cw-pos-mod-group__label">Add-On Berbayar (Opsional)</span>
                  <div className="cw-pos-mod-pills">
                    {MODIFIER_GROUPS.addons.options.map((opt) => {
                      const active = modAddons.includes(opt.id);
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          className="cw-pos-cat-btn"
                          aria-pressed={active}
                          onClick={() =>
                            setModAddons((prev) =>
                              prev.includes(opt.id) ? prev.filter((x) => x !== opt.id) : [...prev, opt.id]
                            )
                          }
                        >
                          <span>{opt.label}</span>
                          <span className="cw-pos-cat-btn__count">+{formatIDR(opt.priceDelta)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            ) : (
              <div className="cw-pos-mod-group">
                <span className="cw-pos-mod-group__label">Penyajian Pastry</span>
                <div className="cw-pos-mod-pills">
                  {MODIFIER_GROUPS.pastryPrep.options.map((opt) => {
                    const active = modAddons.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        className="cw-pos-cat-btn"
                        aria-pressed={active}
                        onClick={() =>
                          setModAddons((prev) =>
                            prev.includes(opt.id) ? prev.filter((x) => x !== opt.id) : [...prev, opt.id]
                          )
                        }
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <label className="cw-field">
              <span className="cw-field__label">Catatan Tambahan (Opsional)</span>
              <input
                type="text"
                className="cw-input"
                placeholder="Mis. pisah es, tulis nama di gelas..."
                value={modNote}
                onChange={(e) => setModNote(e.target.value)}
                maxLength={60}
              />
            </label>

            <button type="submit" className="cw-pos-btn-primary">
              <IconPlus size={16} />
              <span>
                Tambah ke Keranjang ·{' '}
                {formatIDR(modifierProduct.price + resolveModifiers(modAddons).priceDelta)}
              </span>
            </button>
          </form>
        )}
      </dialog>

      {/* NATIVE <dialog>: VOID / REFUND BER-PERSETUJUAN OWNER */}
      <PosVoidDialog
        order={voidTargetOrder}
        userRole={role}
        onClose={() => setVoidTargetOrder(null)}
        onSuccess={(order, type, res) => {
          if (res?.pendingApproval) {
            toast.info(
              'Menunggu Persetujuan Owner',
              res.message || `Permintaan ${type === 'refunded' ? 'Refund' : 'Void'} ${order.orderNumber} dikirim ke Owner.`
            );
          } else {
            toast.success(
              `${order.orderNumber} berhasil di-${type === 'refunded' ? 'refund' : 'void'}`,
              'Stok porsi dikembalikan otomatis.'
            );
          }
          loadWorkspaceData();
        }}
      />

      {/* NATIVE <dialog>: ANTREAN OFFLINE & SYNC SAAT CLOSING */}
      <dialog
        ref={offlineDialogRef}
        className="sm-inv-sheet sm-pos-offline-sheet"
        aria-labelledby="pos-offline-title"
        {...{ closedby: 'any' }}
        onClose={() => setOfflineDrawerOpen(false)}
      >
        <div className="sm-inv-sheet__box">
          <div className="sm-inv-sheet__head">
            <div>
              <h2 id="pos-offline-title">Antrean Transaksi Offline ({offlineQueue.length})</h2>
              <p>
                Tersimpan aman di perangkat ini. Nyalakan internet saat closing untuk mengirim semua order ke database web.
              </p>
            </div>
            <button
              type="button"
              className="sm-inv-sheet__close"
              aria-label="Tutup antrean offline"
              onClick={() => setOfflineDrawerOpen(false)}
            >
              <IconClose size={15} />
            </button>
          </div>

          <div className="sm-inv-sheet__body">
            {offlineQueue.length === 0 ? (
              <p className="cw-pos-muted" style={{ textAlign: 'center', padding: '20px 0' }}>
                Semua transaksi offline sudah tersinkron ke server.
              </p>
            ) : (
              <>
                <div className="sm-pos-offline-summary cw-pos-tabular">
                  <span>Total Nilai Belum Sinkron</span>
                  <strong>
                    {formatIDR(offlineQueue.reduce((s, q) => s + (q.localOrder?.total || 0), 0))}
                  </strong>
                </div>
                <ul className="sm-pos-offline-list" role="list">
                  {offlineQueue.map((entry) => (
                    <li key={entry.idempotencyKey} className="sm-pos-offline-item">
                      <div className="sm-pos-offline-item__main">
                        <div className="sm-pos-offline-item__top">
                          <strong>{entry.offlineOrderNumber}</strong>
                          <span className="sm-pos-offline-badge">
                            {OUTLET_LABELS[entry.outletSlug] || entry.outletSlug}
                          </span>
                          <span className="cw-pos-muted">{formatDateTime(entry.createdAt)}</span>
                        </div>
                        <div className="sm-pos-offline-item__sub">
                          <span>
                            {entry.localOrder.customerName ||
                              (entry.localOrder.tableNumber ? `Meja ${entry.localOrder.tableNumber}` : 'Walk-in')}{' '}
                            · {entry.localOrder.payment?.label || 'Tunai'} ·{' '}
                            {entry.localOrder.items.reduce((s, i) => s + i.qty, 0)} item
                          </span>
                          <strong className="cw-pos-tabular">{formatIDR(entry.localOrder.total)}</strong>
                        </div>
                        {entry.lastError && (
                          <div className="cw-pos-diff-neg">Gagal terakhir: {entry.lastError}</div>
                        )}
                      </div>
                      <button
                        type="button"
                        className="sm-inv-icon-btn is-danger"
                        title="Hapus dari antrean offline"
                        aria-label={`Hapus antrean ${entry.offlineOrderNumber}`}
                        onClick={async () => {
                          const ok = await confirm({
                            title: `Hapus ${entry.offlineOrderNumber} dari antrean?`,
                            message: 'Transaksi ini belum masuk ke server. Hanya hapus jika ini transaksi uji coba atau duplikat.',
                            detail: `${formatIDR(entry.localOrder.total)} · ${entry.localOrder.payment?.label || 'Tunai'}`,
                            confirmLabel: 'Hapus Antrean',
                            tone: 'danger',
                          });
                          if (!ok) return;
                          setOfflineQueue(removeOfflineOrder(entry.idempotencyKey));
                          toast.info(`Antrean ${entry.offlineOrderNumber} dihapus.`);
                        }}
                      >
                        <IconTrash size={14} />
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>

          <div className="sm-inv-sheet__foot">
            <button
              type="button"
              className="sm-inv-ghost-btn"
              onClick={() => setOfflineDrawerOpen(false)}
            >
              Tutup
            </button>
            {offlineQueue.length > 0 && (
              <button
                type="button"
                className="sm-inv-primary-btn"
                disabled={syncingQueue || !isOnline}
                onClick={() => syncOfflineQueue({ silent: false })}
              >
                <IconCheck size={14} />
                {syncingQueue
                  ? 'Menyinkronkan...'
                  : isOnline
                    ? `Sinkronkan Semua (${offlineQueue.length})`
                    : 'Menunggu Internet...'}
              </button>
            )}
          </div>
        </div>
      </dialog>

      {/* NATIVE <dialog>: THERMAL RECEIPT */}
      <dialog
        ref={receiptDialogRef}
        className="cw-pos-dialog cw-pos-dialog--receipt"
        aria-labelledby="pos-receipt-title"
        {...{ closedby: 'any' }}
        onClose={() => setReceiptOrder(null)}
      >
        <div className="cw-pos-dialog__box">
          <div className="cw-pos-dialog__head">
            <div>
              <p className="cw-pos-dialog__eyebrow">Pembayaran Berhasil</p>
              <h1 id="pos-receipt-title" className="cw-pos-dialog__title">
                Struk Transaksi
              </h1>
            </div>
            <button
              type="button"
              className="cw-pos-dialog__close"
              aria-label="Tutup struk"
              onClick={() => setReceiptOrder(null)}
            >
              <IconClose size={18} />
            </button>
          </div>

          <ReceiptView order={receiptOrder} cashierName={currentUser?.displayName || ''} />

          <div className="cw-pos-receipt-actions">
            <button
              type="button"
              className="cw-pos-btn-primary"
              onClick={() => triggerPrint('receipt')}
            >
              <IconPrinter size={17} />
              <span>Cetak Struk</span>
            </button>
            <button
              type="button"
              className="cw-btn cw-btn--subtle"
              onClick={() => setReceiptOrder(null)}
            >
              Pesanan Baru
            </button>
          </div>
        </div>
      </dialog>
    </div>
  );
}
