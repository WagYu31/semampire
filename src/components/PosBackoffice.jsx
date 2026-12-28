import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IconCash,
  IconCheck,
  IconChevronLeft,
  IconClock,
  IconClose,
  IconDownload,
  IconEdit,
  IconPlus,
  IconReceipt,
  IconSearch,
  IconTrash,
} from './Icons';
import { PwaInstallButton } from './PwaInstallButton';
import { buildDemoBiReport, PowerBiDashboardSection } from './PosAnalyticsCharts';
import { useUiFeedback } from './UiFeedback';
import { siteConfig } from '../data/site';
import { downloadCsv, OUTLET_LABELS, OUTLETS } from '../utils/modifiers';
import { CATEGORY_LABELS, formatIDR } from '../utils/pos';
import { posApi } from '../utils/posApi';

export const ROLE_LABELS = {
  kasir: 'Kasir',
  manager: 'Kepala Cafe (PIC)',
  owner: 'Owner',
};

const DEMO_ACCOUNTS = [
  { username: 'kasir_blokm', pin: '111111', role: 'kasir', label: 'Kasir Blok M', desc: 'Khusus mesin kasir cabang Blok M' },
  { username: 'kasir_subud', pin: '112233', role: 'kasir', label: 'Kasir Subud', desc: 'Khusus mesin kasir Wisma Subud' },
  { username: 'kepala', pin: '222222', role: 'manager', label: 'Kepala Cafe', desc: '+ Stok Bahan/Menu, QR Meja, Biaya' },
  { username: 'owner', pin: '123456', role: 'owner', label: 'Owner', desc: 'Akses Penuh + Grafik BI, HPP, Staf' },
];

export function PosLoginGate({ dbError, onRetryHealth, onLoginSuccess, mode = 'pos' }) {
  const isAdminMode = mode === 'admin';
  const [username, setUsername] = useState(isAdminMode ? 'owner' : 'kasir_blokm');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Auto-recheck backend connectivity while offline banner is displayed
  useEffect(() => {
    if (!dbError) return undefined;
    const id = setInterval(() => onRetryHealth(), 3000);
    return () => clearInterval(id);
  }, [dbError, onRetryHealth]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { user } = await posApi.login(username, pin);
      onLoginSuccess(user);
    } catch (err) {
      setError(err.message || 'Gagal login. Pastikan docker compose up -d & npm run server berjalan.');
      onRetryHealth();
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="cw-pos-login">
      <div className="cw-pos-login__card">
        <div className="cw-pos-login__head">
          <img src={siteConfig.logoWide} alt={siteConfig.shortName} width="176" height="45" className="cw-pos-login__logo" />
          <h1>{isAdminMode ? 'Semampire Admin Studio' : 'Semampire POS'}</h1>
          <p>Blok M (@semampire) · Wisma Subud (@semampiresubud)</p>
        </div>

        {dbError && (
          <div className="cw-pos-db-alert" role="alert">
            <strong>Database PostgreSQL Docker belum terhubung</strong>
            <p>Jalankan 2 perintah berikut di terminal project lalu klik Coba Lagi:</p>
            <code>docker compose up -d</code>
            <code>npm run server</code>
            <button type="button" className="cw-pos-table-btn" onClick={onRetryHealth}>
              Coba Lagi
            </button>
          </div>
        )}

        <form className="cw-form" onSubmit={handleSubmit}>
          <div className="cw-field">
            <label htmlFor="pos-login-user" className="cw-field__label">
              Username
            </label>
            <input
              id="pos-login-user"
              type="text"
              className="cw-input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              required
            />
          </div>

          <div className="cw-field">
            <label htmlFor="pos-login-pin" className="cw-field__label">
              PIN (4–6 digit)
            </label>
            <input
              id="pos-login-pin"
              type="password"
              inputMode="numeric"
              className="cw-input cw-pos-tabular"
              placeholder="Masukkan PIN..."
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
              maxLength={6}
              autoComplete="current-password"
              required
            />
          </div>

          {error && (
            <p className="cw-pos-error" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="cw-pos-btn-primary" disabled={loading}>
            {loading
              ? 'Memeriksa...'
              : username.startsWith('kasir')
                ? 'Masuk ke Mesin Kasir'
                : isAdminMode
                  ? 'Masuk ke Admin CMS'
                  : 'Masuk ke Kasir'}
          </button>
        </form>

        <div className="cw-pos-demo-roles">
          <p className="cw-pos-demo-roles__title">Akun default sementara (klik untuk isi cepat):</p>
          <div className="cw-pos-demo-roles__grid">
            {DEMO_ACCOUNTS.map((acc) => (
              <button
                key={acc.username}
                type="button"
                className="cw-pos-demo-role"
                onClick={() => {
                  setUsername(acc.username);
                  setPin(acc.pin);
                  setError('');
                }}
              >
                <strong>{acc.label}</strong>
                <span>
                  {acc.username} / {acc.pin}
                </span>
                <small>{acc.desc}</small>
              </button>
            ))}
          </div>
        </div>

        <div className="cw-pos-login__footer">
          {!isAdminMode && (
            <PwaInstallButton
              className="cw-pos-pwa-login-btn"
              label="Install Aplikasi Kasir (PWA)"
              installedLabel="Berjalan sebagai Aplikasi POS"
            />
          )}
          {isAdminMode && (
            <Link to="/" className="cw-pos-login__back">
              <IconChevronLeft size={15} /> Kembali ke Website
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}

const INGREDIENT_CATEGORIES = [
  'Kopi',
  'Dairy',
  'Pemanis',
  'Powder',
  'Sirup',
  'Topping',
  'Kemasan',
  'Bahan Baku',
  'Makanan',
];

const EMPTY_ING_FORM = {
  id: null,
  name: '',
  category: 'Bahan Baku',
  unit: 'gram',
  stockQty: '',
  minStock: '',
  unitCost: '',
};

function getQuickStockPresets(unit) {
  const u = String(unit || '').toLowerCase();
  if (u === 'pcs' || u === 'buah' || u === 'pack') return [10, 50, 100, 200];
  if (u === 'ml') return [500, 1000, 2000, 5000];
  return [250, 500, 1000, 2000];
}

export function PosInventoryView({ products, onCatalogUpdated, canDeleteExpense, embedded = false }) {
  const { confirm, toast } = useUiFeedback();
  const isOwner = Boolean(canDeleteExpense);

  const [tab, setTab] = useState('ingredients'); // 'ingredients' | 'menu-stock' | 'expenses'
  const [ingredients, setIngredients] = useState([]);
  const [movements, setMovements] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  // Filters
  const [ingQuery, setIngQuery] = useState('');
  const [ingCat, setIngCat] = useState('all');
  const [menuQuery, setMenuQuery] = useState('');

  // Apple Sheet 1: Add / Edit Ingredient modal
  const [ingModalOpen, setIngModalOpen] = useState(false);
  const [ingForm, setIngForm] = useState(EMPTY_ING_FORM);
  const ingDialogRef = useRef(null);

  // Apple Sheet 2: Adjust Stock (+/- / Waste) modal
  const [adjustTarget, setAdjustTarget] = useState(null);
  const [adjustType, setAdjustType] = useState('in');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const adjustDialogRef = useRef(null);

  // Operational expense quick form (accessible to Kepala Cafe / PIC)
  const [expForm, setExpForm] = useState({
    category: 'Bahan & Kemasan',
    description: '',
    amount: '',
    expenseDate: new Date().toISOString().slice(0, 10),
  });

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [ingRes, expRes] = await Promise.all([posApi.getIngredients(), posApi.getExpenses()]);
      setIngredients(ingRes.ingredients || []);
      setMovements(ingRes.movements || []);
      setExpenses(expRes.expenses || []);
    } catch (err) {
      toast.error('Gagal memuat stok', err.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const dlg = ingDialogRef.current;
    if (!dlg) return;
    if (ingModalOpen && !dlg.open) dlg.showModal();
    else if (!ingModalOpen && dlg.open) dlg.close();
  }, [ingModalOpen]);

  useEffect(() => {
    const dlg = adjustDialogRef.current;
    if (!dlg) return;
    if (adjustTarget && !dlg.open) dlg.showModal();
    else if (!adjustTarget && dlg.open) dlg.close();
  }, [adjustTarget]);

  // Light-dismiss backdrop fallback for Safari
  useEffect(() => {
    if ('closedBy' in HTMLDialogElement.prototype) return undefined;
    const dialogs = [ingDialogRef.current, adjustDialogRef.current].filter(Boolean);
    const cleanups = dialogs.map((dlg) => {
      let downOutside = false;
      const isOutside = (e) => {
        const r = dlg.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      const onDown = (e) => { downOutside = isOutside(e); };
      const onUp = (e) => { if (downOutside && isOutside(e)) dlg.close(); };
      dlg.addEventListener('pointerdown', onDown);
      dlg.addEventListener('pointerup', onUp);
      return () => {
        dlg.removeEventListener('pointerdown', onDown);
        dlg.removeEventListener('pointerup', onUp);
      };
    });
    return () => cleanups.forEach((fn) => fn());
  }, []);

  const lowStockList = useMemo(
    () => ingredients.filter((i) => Number(i.stock_qty) <= Number(i.min_stock)),
    [ingredients]
  );

  const inventoryValue = useMemo(() => {
    if (!isOwner) return 0;
    return Math.round(
      ingredients.reduce((acc, i) => acc + Number(i.stock_qty || 0) * Number(i.unit_cost || 0), 0)
    );
  }, [ingredients, isOwner]);

  const availableMenuCount = useMemo(
    () => products.filter((p) => p.isAvailable).length,
    [products]
  );

  const availableCategories = useMemo(() => {
    const set = new Set(ingredients.map((i) => i.category).filter(Boolean));
    return ['all', ...Array.from(set).sort()];
  }, [ingredients]);

  const filteredIngredients = useMemo(() => {
    const q = ingQuery.trim().toLowerCase();
    return ingredients.filter((i) => {
      if (ingCat !== 'all' && i.category !== ingCat) return false;
      if (!q) return true;
      return (
        String(i.name || '').toLowerCase().includes(q) ||
        String(i.sku || '').toLowerCase().includes(q) ||
        String(i.category || '').toLowerCase().includes(q)
      );
    });
  }, [ingredients, ingQuery, ingCat]);

  const filteredMenu = useMemo(() => {
    const q = menuQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) => p.name.toLowerCase().includes(q) || p.catLabel.toLowerCase().includes(q)
    );
  }, [products, menuQuery]);

  const openCreateIngredient = () => {
    setIngForm(EMPTY_ING_FORM);
    setIngModalOpen(true);
  };

  const openEditIngredient = (ing) => {
    setIngForm({
      id: ing.id,
      name: ing.name || '',
      category: ing.category || 'Bahan Baku',
      unit: ing.unit || 'gram',
      stockQty: String(ing.stock_qty ?? 0),
      minStock: String(ing.min_stock ?? 0),
      unitCost: String(ing.unit_cost ?? 0),
    });
    setIngModalOpen(true);
  };

  const openAdjustModal = (ing) => {
    setAdjustTarget(ing);
    setAdjustType('in');
    setAdjustQty('');
    setAdjustNote('');
  };

  const handleSaveIngredient = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      const cleanName = ingForm.name.trim();
      if (ingForm.id) {
        const res = await posApi.updateIngredient(ingForm.id, {
          name: cleanName,
          category: ingForm.category,
          unit: ingForm.unit.trim(),
          minStock: Number(ingForm.minStock) || 0,
          ...(isOwner ? { unitCost: Number(String(ingForm.unitCost).replace(/\D/g, '')) || 0 } : {}),
        });
        if (res?.pendingApproval) {
          toast.info('Menunggu Persetujuan Owner', res.message || `Edit bahan "${cleanName}" diajukan ke Owner.`);
        } else {
          toast.success(
            `Bahan "${cleanName}" diperbarui`,
            res.updatedProductsCount > 0
              ? `HPP ${res.updatedProductsCount} menu resep otomatis disesuaikan.`
              : 'Perubahan tersimpan ke database.'
          );
        }
        onCatalogUpdated?.();
      } else {
        await posApi.createIngredient({
          name: cleanName,
          category: ingForm.category,
          unit: ingForm.unit.trim(),
          stockQty: Number(ingForm.stockQty) || 0,
          minStock: Number(ingForm.minStock) || 0,
          ...(isOwner ? { unitCost: Number(String(ingForm.unitCost).replace(/\D/g, '')) || 0 } : {}),
        });
        toast.success(`Bahan "${cleanName}" ditambahkan`, 'Siap dipakai di resep menu.');
        onCatalogUpdated?.();
      }
      setIngModalOpen(false);
      await loadAll();
    } catch (err) {
      toast.error('Gagal menyimpan bahan baku', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteIngredient = async (ing) => {
    const used = Number(ing.recipe_usage_count || 0);
    const ok = await confirm({
      title: isOwner ? `Hapus "${ing.name}"?` : `Ajukan Hapus "${ing.name}" ke Owner?`,
      message: isOwner
        ? 'Bahan baku beserta riwayat mutasi stoknya akan dihapus permanen dari inventori.'
        : 'Penghapusan bahan baku memerlukan persetujuan Owner. Permintaan akan masuk ke antrean Persetujuan Owner.',
      detail:
        used > 0
          ? `Perhatian: Bahan ini sedang terhubung di ${used} resep menu. HPP menu terkait akan disesuaikan otomatis.`
          : `SKU ${ing.sku} · Stok tersisa ${Number(ing.stock_qty).toLocaleString('id-ID')} ${ing.unit}`,
      confirmLabel: isOwner ? 'Hapus Bahan' : 'Ajukan ke Owner',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      const res = await posApi.deleteIngredient(ing.id);
      if (res?.pendingApproval) {
        toast.info('Pengajuan Hapus Dikirim', res.message || `Menunggu persetujuan Owner untuk menghapus "${ing.name}".`);
      } else {
        toast.success(
          `Bahan "${ing.name}" dihapus`,
          res.affectedRecipesCount > 0
            ? `${res.affectedRecipesCount} resep menu terkait telah disesuaikan.`
            : 'Inventori diperbarui.'
        );
      }
      await loadAll();
      onCatalogUpdated?.();
    } catch (err) {
      toast.error('Gagal menghapus bahan baku', err.message);
    }
  };

  const handleAdjustSubmit = async (e) => {
    e.preventDefault();
    if (!adjustTarget || busy) return;
    const qtyNum = Number(adjustQty);
    if (!Number.isFinite(qtyNum) || qtyNum <= 0) return;
    setBusy(true);
    try {
      await posApi.adjustIngredient(adjustTarget.id, {
        type: adjustType,
        qty: qtyNum,
        note: adjustNote.trim(),
      });
      const label = adjustType === 'in' ? '+' : '-';
      toast.success(
        `Stok "${adjustTarget.name}" diperbarui`,
        `${label}${qtyNum.toLocaleString('id-ID')} ${adjustTarget.unit} (${adjustType === 'in' ? 'Stok Masuk' : adjustType === 'waste' ? 'Waste / Rusak' : 'Pemakaian'})`
      );
      setAdjustTarget(null);
      await loadAll();
    } catch (err) {
      toast.error('Gagal memperbarui stok', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateIngredientCost = async (ing, nextCostRaw) => {
    const nextCost = Math.max(0, Math.round(Number(String(nextCostRaw || '').replace(/\D/g, '')) || 0));
    if (nextCost === Number(ing.unit_cost || 0)) return;
    try {
      const res = await posApi.updateIngredient(ing.id, { unitCost: nextCost });
      toast.success(
        `Harga modal "${ing.name}" → ${formatIDR(nextCost)}/${ing.unit}`,
        res.updatedProductsCount > 0
          ? `HPP ${res.updatedProductsCount} menu resep otomatis disesuaikan.`
          : 'Tersimpan untuk perhitungan HPP resep.'
      );
      await loadAll();
      onCatalogUpdated?.();
    } catch (err) {
      toast.error('Gagal memperbarui harga modal', err.message);
    }
  };

  const handleUpdateMenuStock = async (prod, nextStock, nextAvailable) => {
    try {
      await posApi.updateProductStock(prod.id, {
        stockQty: nextStock,
        isAvailable: nextAvailable,
      });
      toast.success(
        `Status "${prod.name}" diperbarui`,
        `${nextAvailable ? 'Tersedia di katalog' : 'Ditandai Habis (Sold Out)'} · Stok: ${nextStock === null ? 'Tak terbatas' : `${nextStock} porsi`}`
      );
      onCatalogUpdated?.();
    } catch (err) {
      toast.error('Gagal memperbarui stok menu', err.message);
    }
  };

  const handleCreateExpense = async (e) => {
    e.preventDefault();
    if (busy) return;
    const amt = Number(String(expForm.amount).replace(/\D/g, ''));
    if (!amt || amt <= 0) return;
    setBusy(true);
    try {
      await posApi.createExpense({
        ...expForm,
        amount: amt,
      });
      toast.success('Biaya operasional dicatat', `${expForm.category} · ${formatIDR(amt)}`);
      setExpForm((prev) => ({ ...prev, description: '', amount: '' }));
      await loadAll();
    } catch (err) {
      toast.error('Gagal mencatat biaya', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteExpense = async (ex) => {
    const ok = await confirm({
      title: 'Hapus Biaya Operasional?',
      message: 'Catatan biaya ini akan dihapus dari laporan Laba & Rugi.',
      detail: `${ex.category} · ${ex.description} (${formatIDR(ex.amount)})`,
      confirmLabel: 'Hapus Biaya',
      tone: 'danger',
    });
    if (!ok) return;
    try {
      await posApi.deleteExpense(ex.id);
      toast.success('Biaya operasional dihapus', `${ex.description} (${formatIDR(ex.amount)})`);
      await loadAll();
    } catch (err) {
      toast.error('Gagal menghapus biaya', err.message);
    }
  };

  const Wrapper = embedded ? 'section' : 'main';

  const adjustPreviewQty = useMemo(() => {
    if (!adjustTarget) return 0;
    const cur = Number(adjustTarget.stock_qty || 0);
    const q = Math.abs(Number(adjustQty) || 0);
    return adjustType === 'in' ? cur + q : Math.max(0, cur - q);
  }, [adjustTarget, adjustType, adjustQty]);

  return (
    <Wrapper className={`cw-pos-subpage${embedded ? ' cw-pos-subpage--embedded' : ''}`}>
      <div className="cw-pos-subpage__inner sm-inv">
        {/* Apple Header */}
        <header className="sm-inv-head">
          <div>
            {embedded && <p className="sm-adm-eyebrow">Manajemen Kasir &amp; POS</p>}
            <h1>Stok Bahan Baku &amp; Menu</h1>
            <p className="sm-inv-head__sub">
              Pantau bahan baku yang terpotong otomatis dari resep, stok porsi harian, dan biaya operasional.
            </p>
          </div>
          <div className="sm-inv-head__actions">
            {lowStockList.length > 0 && (
              <span className="sm-inv-alert-pill">
                <i aria-hidden="true" />
                {lowStockList.length} bahan menipis
              </span>
            )}
            <button type="button" className="sm-inv-primary-btn" onClick={openCreateIngredient}>
              <IconPlus size={15} /> Tambah Bahan
            </button>
          </div>
        </header>

        {/* Apple Bento KPI Summary Strip */}
        <div className={`sm-inv-kpis${isOwner ? '' : ' sm-inv-kpis--3'}`}>
          <div className="sm-inv-kpi">
            <span>Total Bahan Baku</span>
            <strong className="cw-pos-tabular">{ingredients.length}</strong>
            <small>{Math.max(0, availableCategories.length - 1)} kategori aktif</small>
          </div>
          <div className="sm-inv-kpi">
            <span>Kesehatan Stok</span>
            <strong className={lowStockList.length > 0 ? 'is-warn' : 'is-ok'}>
              {lowStockList.length > 0 ? `${lowStockList.length} Menipis` : 'Semua Aman'}
            </strong>
            <small>
              {lowStockList.length > 0 ? 'Segera lakukan restok' : 'Di atas batas minimum'}
            </small>
          </div>
          {isOwner && (
            <div className="sm-inv-kpi">
              <span>Estimasi Nilai Inventori</span>
              <strong className="cw-pos-tabular">{formatIDR(inventoryValue)}</strong>
              <small>Total stok × harga modal</small>
            </div>
          )}
          <div className="sm-inv-kpi">
            <span>Katalog Menu</span>
            <strong className="cw-pos-tabular">
              {availableMenuCount}
              <em>/{products.length}</em>
            </strong>
            <small>
              {products.length - availableMenuCount > 0
                ? `${products.length - availableMenuCount} menu ditandai habis`
                : 'Semua menu tersedia'}
            </small>
          </div>
        </div>

        {/* Apple Segmented Tab Bar */}
        <div className="sm-inv-seg-bar" role="tablist" aria-label="Kategori manajemen stok">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'ingredients'}
            className={tab === 'ingredients' ? 'is-active' : ''}
            onClick={() => setTab('ingredients')}
          >
            Bahan Baku <span>{ingredients.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'menu-stock'}
            className={tab === 'menu-stock' ? 'is-active' : ''}
            onClick={() => setTab('menu-stock')}
          >
            Stok Menu &amp; Habis <span>{products.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'expenses'}
            className={tab === 'expenses' ? 'is-active' : ''}
            onClick={() => setTab('expenses')}
          >
            Biaya Operasional <span>{expenses.length}</span>
          </button>
        </div>

        {loading ? (
          <div className="sm-inv-card sm-inv-loading">Memuat data inventori dari PostgreSQL...</div>
        ) : tab === 'ingredients' ? (
          <div className="sm-inv-stack">
            {/* Search & Category Chips Toolbar */}
            <div className="sm-inv-toolbar">
              <label className="sm-inv-search">
                <IconSearch size={15} />
                <input
                  type="search"
                  placeholder="Cari nama bahan, SKU, atau kategori..."
                  value={ingQuery}
                  onChange={(e) => setIngQuery(e.target.value)}
                />
              </label>
              <div className="sm-inv-chips" role="group" aria-label="Filter kategori bahan">
                {availableCategories.map((c) => (
                  <button
                    key={c}
                    type="button"
                    className={`sm-inv-chip${ingCat === c ? ' is-active' : ''}`}
                    onClick={() => setIngCat(c)}
                  >
                    {c === 'all' ? 'Semua' : c}
                  </button>
                ))}
              </div>
            </div>

            {/* Apple Inset Grouped Table Card */}
            <div className="sm-inv-card">
              <div className="sm-inv-table-scroll">
                <table className="sm-inv-table">
                  <thead>
                    <tr>
                      <th scope="col">Bahan Baku</th>
                      <th scope="col">Kategori</th>
                      <th scope="col">Stok &amp; Batas Min.</th>
                      {isOwner && <th scope="col">Modal / Satuan</th>}
                      <th scope="col">Status</th>
                      <th scope="col" className="is-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredIngredients.length === 0 ? (
                      <tr>
                        <td colSpan={isOwner ? 6 : 5} className="sm-inv-empty-cell">
                          Tidak ada bahan baku yang cocok dengan pencarian Anda.
                        </td>
                      </tr>
                    ) : (
                      filteredIngredients.map((ing) => {
                        const qty = Number(ing.stock_qty || 0);
                        const min = Number(ing.min_stock || 0);
                        const isLow = qty <= min;
                        const ratio = min > 0 ? Math.min(100, Math.round((qty / (min * 3)) * 100)) : 100;
                        const barTone = isLow ? 'is-low' : qty <= min * 1.6 ? 'is-mid' : 'is-ok';
                        const usedCount = Number(ing.recipe_usage_count || 0);

                        return (
                          <tr key={ing.id}>
                            <td>
                              <div className="sm-inv-item-cell">
                                <strong>{ing.name}</strong>
                                <div className="sm-inv-item-meta">
                                  <code>{ing.sku}</code>
                                  {usedCount > 0 && <span>· {usedCount} resep</span>}
                                </div>
                              </div>
                            </td>
                            <td>
                              <span className="sm-inv-cat-pill">{ing.category}</span>
                            </td>
                            <td>
                              <div className="sm-inv-stock-cell">
                                <div className="sm-inv-stock-top cw-pos-tabular">
                                  <strong>
                                    {qty.toLocaleString('id-ID')} {ing.unit}
                                  </strong>
                                  <span>Min. {min.toLocaleString('id-ID')}</span>
                                </div>
                                <div className="sm-inv-meter" aria-hidden="true">
                                  <i className={barTone} style={{ width: `${Math.max(8, ratio)}%` }} />
                                </div>
                              </div>
                            </td>
                            {isOwner && (
                              <td>
                                <div className="sm-inv-cost-pill">
                                  <span className="sm-inv-cost-pill__prefix">Rp</span>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    aria-label={`Harga modal ${ing.name} per ${ing.unit}`}
                                    className="cw-pos-tabular"
                                    defaultValue={String(ing.unit_cost ?? 0)}
                                    key={`cost-${ing.id}-${ing.unit_cost}`}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') e.currentTarget.blur();
                                    }}
                                    onBlur={(e) => handleUpdateIngredientCost(ing, e.target.value)}
                                  />
                                  <span className="sm-inv-cost-pill__unit">/{ing.unit}</span>
                                </div>
                              </td>
                            )}
                            <td>
                              <span className={`sm-inv-status${isLow ? ' is-low' : ' is-ok'}`}>
                                <i aria-hidden="true" />
                                {isLow ? 'Menipis' : 'Aman'}
                              </span>
                            </td>
                            <td className="is-right">
                              <div className="sm-inv-actions">
                                <button
                                  type="button"
                                  className="sm-inv-act-btn"
                                  onClick={() => openAdjustModal(ing)}
                                >
                                  + / - Stok
                                </button>
                                <button
                                  type="button"
                                  className="sm-inv-icon-btn"
                                  title={`Edit ${ing.name}`}
                                  aria-label={`Edit bahan ${ing.name}`}
                                  onClick={() => openEditIngredient(ing)}
                                >
                                  <IconEdit size={14} />
                                </button>
                                <button
                                  type="button"
                                  className="sm-inv-icon-btn is-danger"
                                  title={`Hapus ${ing.name}`}
                                  aria-label={`Hapus bahan ${ing.name}`}
                                  onClick={() => handleDeleteIngredient(ing)}
                                >
                                  <IconTrash size={14} />
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {movements.length > 0 && (
              <div className="sm-inv-card">
                <div className="sm-inv-card__head">
                  <div>
                    <h2>Riwayat Pergerakan Stok</h2>
                    <p>15 mutasi terakhir dari penjualan otomatis, restok, dan waste.</p>
                  </div>
                </div>
                <div className="sm-inv-table-scroll">
                  <table className="sm-inv-table sm-inv-table--compact">
                    <thead>
                      <tr>
                        <th scope="col">Bahan</th>
                        <th scope="col">Tipe</th>
                        <th scope="col">Perubahan</th>
                        <th scope="col">Catatan</th>
                        <th scope="col">Oleh</th>
                      </tr>
                    </thead>
                    <tbody>
                      {movements.slice(0, 15).map((m) => {
                        const delta = Number(m.qty_delta);
                        const typeLabel =
                          m.type === 'in'
                            ? 'Masuk'
                            : m.type === 'sale'
                              ? 'Terjual'
                              : m.type === 'waste'
                                ? 'Waste'
                                : 'Keluar';
                        return (
                          <tr key={m.id}>
                            <td>
                              <strong>{m.ingredient_name}</strong>
                            </td>
                            <td>
                              <span className={`sm-inv-move-pill sm-inv-move-pill--${m.type}`}>
                                {typeLabel}
                              </span>
                            </td>
                            <td className="cw-pos-tabular">
                              <strong className={delta >= 0 ? 'sm-inv-delta-in' : 'sm-inv-delta-out'}>
                                {delta > 0 ? '+' : ''}
                                {delta.toLocaleString('id-ID')} {m.unit}
                              </strong>
                            </td>
                            <td className="sm-inv-muted">{m.note}</td>
                            <td className="sm-inv-muted">{m.actor_name || 'Sistem POS'}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : tab === 'menu-stock' ? (
          <div className="sm-inv-stack">
            <div className="sm-inv-toolbar">
              <label className="sm-inv-search">
                <IconSearch size={15} />
                <input
                  id="pos-stock-menu-search"
                  type="search"
                  placeholder="Cari menu minuman atau pastry..."
                  value={menuQuery}
                  onChange={(e) => setMenuQuery(e.target.value)}
                />
              </label>
            </div>

            <div className="sm-inv-card">
              <div className="sm-inv-table-scroll">
                <table className="sm-inv-table">
                  <thead>
                    <tr>
                      <th scope="col">Menu</th>
                      <th scope="col">Kategori</th>
                      <th scope="col">Stok Porsi Harian</th>
                      <th scope="col" className="is-right">Tersedia di Katalog</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredMenu.map((p) => (
                      <tr key={p.id}>
                        <td>
                          <div className="sm-inv-menu-cell">
                            <img src={p.thumbnail} alt="" width="40" height="40" loading="lazy" />
                            <div>
                              <strong>{p.name}</strong>
                              <span>{formatIDR(p.price)}</span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <span className="sm-inv-cat-pill">{p.catLabel}</span>
                        </td>
                        <td>
                          <div className="sm-inv-cost-pill sm-inv-cost-pill--qty">
                            <input
                              type="number"
                              min="0"
                              aria-label={`Stok porsi ${p.name}`}
                              placeholder="Tak terbatas"
                              defaultValue={p.stockQty ?? ''}
                              key={`${p.id}-${p.stockQty}`}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') e.currentTarget.blur();
                              }}
                              onBlur={(e) => {
                                const val = e.target.value.trim();
                                const parsed = val === '' ? null : Math.max(0, Math.floor(Number(val)));
                                if (parsed !== p.stockQty) {
                                  handleUpdateMenuStock(p, parsed, parsed === 0 ? false : p.isAvailable);
                                }
                              }}
                            />
                            <span className="sm-inv-cost-pill__unit">porsi</span>
                          </div>
                        </td>
                        <td className="is-right">
                          <label className="sm-inv-toggle-wrap">
                            <span className={p.isAvailable ? 'is-ok' : 'is-low'}>
                              {p.isAvailable ? 'Tersedia' : 'Habis'}
                            </span>
                            <input
                              type="checkbox"
                              role="switch"
                              className="sm-ios-switch"
                              aria-label={`Ketersediaan ${p.name}`}
                              checked={p.isAvailable}
                              onChange={() =>
                                handleUpdateMenuStock(
                                  p,
                                  !p.isAvailable && p.stockQty === 0 ? 10 : p.stockQty,
                                  !p.isAvailable
                                )
                              }
                            />
                          </label>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="sm-inv-stack">
            <form className="sm-inv-card sm-inv-exp-form" onSubmit={handleCreateExpense}>
              <div className="sm-inv-card__head sm-inv-card__head--plain">
                <div>
                  <h2>Catat Biaya Operasional</h2>
                  <p>Pengeluaran harian otomatis masuk ke perhitungan Laba Bersih Owner.</p>
                </div>
              </div>
              <div className="sm-inv-exp-grid">
                <label className="sm-inv-field">
                  <span>Tanggal</span>
                  <input
                    type="date"
                    value={expForm.expenseDate}
                    onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })}
                    required
                  />
                </label>
                <label className="sm-inv-field">
                  <span>Kategori</span>
                  <select
                    value={expForm.category}
                    onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                  >
                    <option value="Bahan & Kemasan">Bahan &amp; Kemasan</option>
                    <option value="Listrik & Air">Listrik &amp; Air</option>
                    <option value="Gaji">Gaji Staf</option>
                    <option value="Sewa">Sewa Tempat</option>
                    <option value="Marketing">Marketing</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </label>
                <label className="sm-inv-field sm-inv-field--wide">
                  <span>Keterangan</span>
                  <input
                    type="text"
                    placeholder="mis. Beli es batu kristal 20 bag"
                    value={expForm.description}
                    onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                    required
                  />
                </label>
                <label className="sm-inv-field">
                  <span>Nominal (Rp)</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="cw-pos-tabular"
                    placeholder="50000"
                    value={expForm.amount}
                    onChange={(e) => setExpForm({ ...expForm, amount: e.target.value.replace(/\D/g, '') })}
                    required
                  />
                </label>
                <button type="submit" className="sm-inv-primary-btn" disabled={busy}>
                  <IconPlus size={15} /> {busy ? 'Menyimpan...' : 'Catat Biaya'}
                </button>
              </div>
            </form>

            <div className="sm-inv-card">
              <div className="sm-inv-table-scroll">
                <table className="sm-inv-table">
                  <thead>
                    <tr>
                      <th scope="col">Tanggal</th>
                      <th scope="col">Kategori</th>
                      <th scope="col">Keterangan</th>
                      <th scope="col">Dicatat Oleh</th>
                      <th scope="col" className="is-right">Nominal</th>
                      {isOwner && <th scope="col" className="is-right">Hapus</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.length === 0 ? (
                      <tr>
                        <td colSpan={isOwner ? 6 : 5} className="sm-inv-empty-cell">
                          Belum ada catatan biaya operasional.
                        </td>
                      </tr>
                    ) : (
                      expenses.map((ex) => (
                        <tr key={ex.id}>
                          <td className="cw-pos-tabular sm-inv-muted">{String(ex.expense_date).slice(0, 10)}</td>
                          <td>
                            <span className="sm-inv-cat-pill">{ex.category}</span>
                          </td>
                          <td><strong>{ex.description}</strong></td>
                          <td className="sm-inv-muted">{ex.actor_name || '-'}</td>
                          <td className="cw-pos-tabular is-right">
                            <strong>{formatIDR(ex.amount)}</strong>
                          </td>
                          {isOwner && (
                            <td className="is-right">
                              <button
                                type="button"
                                className="sm-inv-icon-btn is-danger"
                                aria-label={`Hapus biaya ${ex.description}`}
                                onClick={() => handleDeleteExpense(ex)}
                              >
                                <IconTrash size={14} />
                              </button>
                            </td>
                          )}
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Apple Sheet Modal 1: Tambah / Edit Bahan Baku */}
      <dialog
        ref={ingDialogRef}
        className="sm-inv-sheet"
        aria-labelledby="sm-ing-sheet-title"
        {...{ closedby: 'any' }}
        onClose={() => setIngModalOpen(false)}
      >
        <form className="sm-inv-sheet__box" onSubmit={handleSaveIngredient}>
          <div className="sm-inv-sheet__head">
            <div>
              <h2 id="sm-ing-sheet-title">
                {ingForm.id ? 'Edit Bahan Baku' : 'Tambah Bahan Baku Baru'}
              </h2>
              <p>
                {ingForm.id
                  ? 'Ubah nama, kategori, batas minimum, atau harga modal bahan.'
                  : 'Bahan baru langsung tersedia untuk dipilih di Resep Menu (BOM).'}
              </p>
            </div>
            <button
              type="button"
              className="sm-inv-sheet__close"
              aria-label="Tutup modal bahan"
              onClick={() => setIngModalOpen(false)}
            >
              <IconClose size={15} />
            </button>
          </div>

          <div className="sm-inv-sheet__body">
            <label className="sm-inv-field">
              <span>Nama Bahan Baku *</span>
              <input
                type="text"
                required
                autoFocus
                placeholder="mis. Oat Milk Barista"
                value={ingForm.name}
                onChange={(e) => setIngForm({ ...ingForm, name: e.target.value })}
              />
            </label>

            <div className="sm-inv-sheet__grid">
              <label className="sm-inv-field">
                <span>Kategori</span>
                <select
                  value={ingForm.category}
                  onChange={(e) => setIngForm({ ...ingForm, category: e.target.value })}
                >
                  {INGREDIENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </label>
              <label className="sm-inv-field">
                <span>Satuan *</span>
                <input
                  type="text"
                  required
                  placeholder="gram / ml / pcs"
                  value={ingForm.unit}
                  onChange={(e) => setIngForm({ ...ingForm, unit: e.target.value })}
                />
              </label>
            </div>

            <div className="sm-inv-sheet__grid">
              {!ingForm.id && (
                <label className="sm-inv-field">
                  <span>Stok Awal *</span>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    required
                    placeholder="0"
                    value={ingForm.stockQty}
                    onChange={(e) => setIngForm({ ...ingForm, stockQty: e.target.value })}
                  />
                </label>
              )}
              <label className="sm-inv-field">
                <span>Batas Stok Minimum *</span>
                <input
                  type="number"
                  min="0"
                  step="any"
                  required
                  placeholder="500"
                  value={ingForm.minStock}
                  onChange={(e) => setIngForm({ ...ingForm, minStock: e.target.value })}
                />
              </label>
              {isOwner && (
                <label className="sm-inv-field">
                  <span>Harga Modal / {ingForm.unit || 'satuan'} (Rp)</span>
                  <input
                    type="number"
                    min="0"
                    placeholder="0"
                    value={ingForm.unitCost}
                    onChange={(e) => setIngForm({ ...ingForm, unitCost: e.target.value })}
                  />
                </label>
              )}
            </div>
          </div>

          <div className="sm-inv-sheet__foot">
            <button
              type="button"
              className="sm-inv-ghost-btn"
              onClick={() => setIngModalOpen(false)}
            >
              Batal
            </button>
            <button type="submit" className="sm-inv-primary-btn" disabled={busy}>
              <IconCheck size={14} />{' '}
              {busy
                ? 'Menyimpan...'
                : ingForm.id
                  ? isOwner
                    ? 'Simpan Perubahan'
                    : 'Ajukan Edit ke Owner'
                  : 'Tambah Bahan'}
            </button>
          </div>
        </form>
      </dialog>

      {/* Apple Sheet Modal 2: Sesuaikan Stok (+/- / Waste) */}
      <dialog
        ref={adjustDialogRef}
        className="sm-inv-sheet"
        aria-labelledby="sm-adj-sheet-title"
        {...{ closedby: 'any' }}
        onClose={() => setAdjustTarget(null)}
      >
        {adjustTarget && (
          <form className="sm-inv-sheet__box" onSubmit={handleAdjustSubmit}>
            <div className="sm-inv-sheet__head">
              <div>
                <h2 id="sm-adj-sheet-title">Sesuaikan Stok</h2>
                <p>
                  {adjustTarget.name} · <code>{adjustTarget.sku}</code>
                </p>
              </div>
              <button
                type="button"
                className="sm-inv-sheet__close"
                aria-label="Tutup penyesuaian stok"
                onClick={() => setAdjustTarget(null)}
              >
                <IconClose size={15} />
              </button>
            </div>

            <div className="sm-inv-sheet__body">
              <div className="sm-inv-adj-seg" role="group" aria-label="Jenis penyesuaian stok">
                {[
                  { id: 'in', label: '+ Stok Masuk' },
                  { id: 'out', label: '− Pemakaian' },
                  { id: 'waste', label: '− Waste / Rusak' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className={adjustType === opt.id ? 'is-active' : ''}
                    onClick={() => setAdjustType(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="sm-inv-adj-preview cw-pos-tabular">
                <div>
                  <span>Stok Saat Ini</span>
                  <strong>
                    {Number(adjustTarget.stock_qty).toLocaleString('id-ID')} {adjustTarget.unit}
                  </strong>
                </div>
                <i aria-hidden="true">→</i>
                <div>
                  <span>Estimasi Setelah Simpan</span>
                  <strong className={adjustType === 'in' ? 'sm-inv-delta-in' : 'sm-inv-delta-out'}>
                    {adjustPreviewQty.toLocaleString('id-ID')} {adjustTarget.unit}
                  </strong>
                </div>
              </div>

              <label className="sm-inv-field">
                <span>Jumlah ({adjustTarget.unit}) *</span>
                <input
                  type="number"
                  min="0.1"
                  step="any"
                  required
                  autoFocus
                  placeholder={`Masukkan jumlah ${adjustTarget.unit}`}
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                />
              </label>

              <div className="sm-inv-presets">
                {getQuickStockPresets(adjustTarget.unit).map((val) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setAdjustQty(String(val))}
                  >
                    {adjustType === 'in' ? '+' : '−'}
                    {val.toLocaleString('id-ID')} {adjustTarget.unit}
                  </button>
                ))}
              </div>

              <label className="sm-inv-field">
                <span>Catatan Mutasi (opsional)</span>
                <input
                  type="text"
                  placeholder={
                    adjustType === 'in'
                      ? 'mis. Restok supplier pagi'
                      : adjustType === 'waste'
                        ? 'mis. Tumpah / kadaluwarsa'
                        : 'mis. Pemakaian tester barista'
                  }
                  value={adjustNote}
                  onChange={(e) => setAdjustNote(e.target.value)}
                />
              </label>
            </div>

            <div className="sm-inv-sheet__foot">
              <button
                type="button"
                className="sm-inv-ghost-btn"
                onClick={() => setAdjustTarget(null)}
              >
                Batal
              </button>
              <button type="submit" className="sm-inv-primary-btn" disabled={busy}>
                <IconCheck size={14} /> {busy ? 'Menyimpan...' : 'Simpan Mutasi'}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </Wrapper>
  );
}

export function PosProfitView({ embedded = false }) {
  const { confirm, toast } = useUiFeedback();
  const todayIso = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const weekAgoIso = useMemo(
    () => new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10),
    []
  );

  const [range, setRange] = useState('7d');
  const [startDate, setStartDate] = useState(weekAgoIso);
  const [endDate, setEndDate] = useState(todayIso);
  const [outlet, setOutlet] = useState('all');
  const [paymentFilter, setPaymentFilter] = useState('all');
  const [sourceFilter, setSourceFilter] = useState('all');
  const [orderTypeFilter, setOrderTypeFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [menuSort, setMenuSort] = useState('profit'); // 'profit' | 'revenue' | 'qty'
  const [menuSearch, setMenuSearch] = useState('');
  const [demoMode, setDemoMode] = useState(false);
  const [report, setReport] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [expForm, setExpForm] = useState({
    outletSlug: 'blok-m',
    category: 'Listrik & Air',
    description: '',
    amount: '',
    expenseDate: todayIso,
  });
  const [loading, setLoading] = useState(true);
  const expenseFormRef = useRef(null);

  const extraFilters = useMemo(
    () => ({
      startDate: range === 'custom' ? startDate : '',
      endDate: range === 'custom' ? endDate : '',
      payment: paymentFilter,
      source: sourceFilter,
      orderType: orderTypeFilter,
      category: categoryFilter,
    }),
    [range, startDate, endDate, paymentFilter, sourceFilter, orderTypeFilter, categoryFilter]
  );

  const activeFilterCount = useMemo(() => {
    let n = 0;
    if (outlet !== 'all') n += 1;
    if (range === 'custom') n += 1;
    if (paymentFilter !== 'all') n += 1;
    if (sourceFilter !== 'all') n += 1;
    if (orderTypeFilter !== 'all') n += 1;
    if (categoryFilter !== 'all') n += 1;
    return n;
  }, [outlet, range, paymentFilter, sourceFilter, orderTypeFilter, categoryFilter]);

  const handleResetFilters = () => {
    setOutlet('all');
    setRange('7d');
    setPaymentFilter('all');
    setSourceFilter('all');
    setOrderTypeFilter('all');
    setCategoryFilter('all');
    setMenuSearch('');
  };

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const [rep, exp] = await Promise.all([
        posApi.getProfitReport(range, outlet, extraFilters),
        posApi.getExpenses(outlet),
      ]);
      setReport(rep);
      setExpenses(exp.expenses || []);
    } finally {
      setLoading(false);
    }
  }, [range, outlet, extraFilters]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const activeReport = useMemo(
    () => (demoMode ? buildDemoBiReport(range, outlet, extraFilters) : report),
    [demoMode, range, outlet, extraFilters, report]
  );

  const sortedTopMenus = useMemo(() => {
    const list = [...(activeReport?.topMenus || [])];
    const q = menuSearch.trim().toLowerCase();
    const filtered = q ? list.filter((m) => String(m.name || '').toLowerCase().includes(q)) : list;
    filtered.sort((a, b) => {
      if (menuSort === 'revenue') return (b.revenue || 0) - (a.revenue || 0);
      if (menuSort === 'qty') return (b.qtySold || 0) - (a.qtySold || 0);
      return (b.grossProfit || 0) - (a.grossProfit || 0);
    });
    return filtered;
  }, [activeReport, menuSearch, menuSort]);

  const maxTopMenuMetric = useMemo(
    () =>
      Math.max(
        1,
        ...sortedTopMenus.map((m) =>
          menuSort === 'revenue' ? m.revenue : menuSort === 'qty' ? m.qtySold : m.grossProfit
        )
      ),
    [sortedTopMenus, menuSort]
  );

  const handleJumpAddExpense = () => {
    expenseFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  const handleAddExpense = async (e) => {
    e.preventDefault();
    const amt = Number(String(expForm.amount).replace(/\D/g, ''));
    try {
      await posApi.createExpense({
        ...expForm,
        outletSlug: outlet === 'all' ? expForm.outletSlug : outlet,
        amount: amt,
      });
      toast.success('Biaya operasional dicatat', `${expForm.category} · ${formatIDR(amt)}`);
      setExpForm((prev) => ({ ...prev, description: '', amount: '' }));
      setDemoMode(false);
      loadReport();
    } catch (err) {
      toast.error('Gagal mencatat biaya', err.message);
    }
  };

  const handleExportProfitCsv = () => {
    if (!activeReport) return;
    const rows = [
      ['Periode', range === 'custom' ? `${startDate} s/d ${endDate}` : range],
      ['Sumber Data', demoMode ? 'Preview Simulasi BI' : 'Database Live PostgreSQL'],
      ['Outlet', outlet === 'all' ? 'Semua Cabang' : OUTLET_LABELS[outlet] || outlet],
      ['Filter Pembayaran', paymentFilter],
      ['Filter Channel', sourceFilter],
      ['Filter Layanan', orderTypeFilter],
      ['Filter Kategori', categoryFilter],
      ['Transaksi Lunas', activeReport.paidOrders],
      ['Void / Refund', `${activeReport.voidCount} (${activeReport.voidAmount})`],
      ['Omzet Kotor (Rp)', activeReport.grossSales],
      ['Diskon (Rp)', activeReport.totalDiscount],
      ['Penjualan Bersih (Rp)', activeReport.netSales],
      ['Total HPP (Rp)', activeReport.totalHpp],
      ['Laba Kotor (Rp)', activeReport.grossProfit],
      ['Margin Kotor (%)', activeReport.grossMarginPct],
      ['Biaya Operasional (Rp)', activeReport.totalExpenses],
      ['Laba/Rugi Bersih (Rp)', activeReport.netProfit],
      ['Margin Bersih (%)', activeReport.netMarginPct],
      ['Rata-rata Struk (Rp)', activeReport.avgOrderValue || 0],
      ['Pajak PB1 (Rp)', activeReport.totalTax],
      ['QRIS (Rp)', activeReport.paymentBreakdown?.qris || 0],
      ['EDC BCA (Rp)', activeReport.paymentBreakdown?.edc_bca || 0],
      ['Tunai (Rp)', activeReport.paymentBreakdown?.cash || 0],
    ];
    downloadCsv(`semampire-bi-laba-rugi-${outlet}-${range}.csv`, ['Komponen', 'Nilai'], rows);
  };

  const Wrapper = embedded ? 'section' : 'main';

  return (
    <Wrapper className={`cw-pos-subpage${embedded ? ' cw-pos-subpage--embedded' : ''}`}>
      <div className="cw-pos-subpage__inner">
        <div className="sm-bi-header">
          <div>
            {embedded && <p className="sm-adm-eyebrow">Semampire Executive BI · Analytics Bento</p>}
            <h1>Dashboard Penjualan, Laba &amp; Rugi</h1>
            <p>
              Analitik interaktif omzet, laba/rugi bersih, waterfall P&amp;L, jam ramai, serta performa Blok M &amp; Wisma Subud.
            </p>
          </div>

          <div className="sm-bi-header__actions">
            <button
              type="button"
              className={`cw-pos-table-btn${demoMode ? ' sm-bi-demo-active' : ''}`}
              aria-pressed={demoMode}
              onClick={() => setDemoMode((v) => !v)}
            >
              {demoMode ? 'Simulasi Aktif · Kembali Live' : 'Preview Simulasi BI'}
            </button>

            <button
              type="button"
              className="sm-bi-export-btn"
              disabled={!activeReport}
              onClick={handleExportProfitCsv}
            >
              <IconDownload size={14} /> Export CSV
            </button>
          </div>
        </div>

        {/* 21st.dev 2-Tier Executive Filter Dock */}
        <section className="sm-bi-filter-dock" aria-label="Filter Analitik Bisnis">
          <div className="sm-bi-filter-row">
            <div className="sm-bi-filter-group">
              <span className="sm-bi-filter-label">Cabang</span>
              <div className="sm-bi-seg" role="group" aria-label="Filter cabang">
                {[
                  { id: 'all', label: 'Semua' },
                  ...OUTLETS.map((o) => ({ id: o.slug, label: o.short })),
                ].map((o) => (
                  <button
                    key={o.id}
                    type="button"
                    aria-pressed={outlet === o.id}
                    onClick={() => setOutlet(o.id)}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="sm-bi-filter-group">
              <span className="sm-bi-filter-label">Periode</span>
              <div className="sm-bi-seg" role="group" aria-label="Rentang waktu laporan">
                {[
                  { id: 'today', label: 'Hari Ini' },
                  { id: '7d', label: '7 Hari' },
                  { id: '30d', label: '30 Hari' },
                  { id: '90d', label: '90 Hari' },
                  { id: 'all', label: 'Semua' },
                  { id: 'custom', label: 'Custom' },
                ].map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    aria-pressed={range === r.id}
                    onClick={() => setRange(r.id)}
                  >
                    {r.label}
                  </button>
                ))}
              </div>
            </div>

            {range === 'custom' && (
              <div className="sm-bi-date-range">
                <label className="sm-bi-date-field">
                  <span>Dari</span>
                  <input
                    type="date"
                    aria-label="Tanggal mulai"
                    value={startDate}
                    onClick={(e) => {
                      try {
                        e.currentTarget.showPicker?.();
                      } catch {
                        // ignore on browsers without showPicker
                      }
                    }}
                    onChange={(e) => setStartDate(e.target.value)}
                  />
                </label>
                <span className="sm-bi-date-sep">→</span>
                <label className="sm-bi-date-field">
                  <span>Sampai</span>
                  <input
                    type="date"
                    aria-label="Tanggal akhir"
                    value={endDate}
                    min={startDate || undefined}
                    onClick={(e) => {
                      try {
                        e.currentTarget.showPicker?.();
                      } catch {
                        // ignore on browsers without showPicker
                      }
                    }}
                    onChange={(e) => setEndDate(e.target.value)}
                  />
                </label>
              </div>
            )}
          </div>

          <div className="sm-bi-filter-row sm-bi-filter-row--facets">
            <label className="sm-bi-select-pill">
              <span>Pembayaran</span>
              <select value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value)}>
                <option value="all">Semua Metode</option>
                <option value="qris">QRIS Dinamis</option>
                <option value="edc_bca">EDC BCA</option>
                <option value="cash">Tunai</option>
                <option value="split">Split Bill</option>
              </select>
            </label>

            <label className="sm-bi-select-pill">
              <span>Channel</span>
              <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value)}>
                <option value="all">Semua Channel</option>
                <option value="kasir">Kasir POS</option>
                <option value="table">QR Meja / Order App</option>
              </select>
            </label>

            <label className="sm-bi-select-pill">
              <span>Layanan</span>
              <select value={orderTypeFilter} onChange={(e) => setOrderTypeFilter(e.target.value)}>
                <option value="all">Dine In &amp; Takeaway</option>
                <option value="dine-in">Dine In</option>
                <option value="takeaway">Takeaway / Pick-Up</option>
              </select>
            </label>

            <label className="sm-bi-select-pill">
              <span>Kategori</span>
              <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
                <option value="all">Semua Menu</option>
                <option value="coffee">Coffee</option>
                <option value="non-coffee">Non Coffee</option>
                <option value="pastry">Pastry &amp; Paket</option>
              </select>
            </label>

            {activeFilterCount > 0 && (
              <button
                type="button"
                className="sm-bi-reset-btn"
                onClick={handleResetFilters}
              >
                <IconClose size={12} /> Reset ({activeFilterCount})
              </button>
            )}
          </div>
        </section>

        {demoMode ? (
          <div className="sm-bi-banner sm-bi-banner--demo" role="status">
            <span>
              <strong>Mode Preview Simulasi BI</strong> — Menampilkan data simulasi interaktif sesuai seluruh filter aktif. Database live Anda tetap 100% bersih.
            </span>
            <button type="button" className="cw-pos-table-btn" onClick={() => setDemoMode(false)}>
              Tampilkan Data Live
            </button>
          </div>
        ) : (
          !loading &&
          report &&
          report.paidOrders === 0 && (
            <div className="sm-bi-banner" role="status">
              <span>
                Belum ada transaksi lunas pada kombinasi filter ini. Ubah filter, buat transaksi di <strong>/kasir</strong>, atau aktifkan simulasi untuk eksplorasi penuh.
              </span>
              <button type="button" className="sm-adm-pill-btn sm-adm-pill-btn--accent" onClick={() => setDemoMode(true)}>
                Lihat Contoh Grafik BI
              </button>
            </div>
          )
        )}

        {loading && !activeReport ? (
          <p className="cw-pos-muted">Menghitung analitik &amp; laporan laba...</p>
        ) : activeReport ? (
          <div className="cw-pos-stack-lg">
            <PowerBiDashboardSection
              report={activeReport}
              onJumpAddExpense={handleJumpAddExpense}
            />

            <div className="sm-bi-bento-5-7">
              <div className="sm-bi-card">
                <div className="sm-bi-card__head">
                  <div>
                    <span className="sm-bi-eyebrow">Laporan Keuangan</span>
                    <h2>Rincian Laba Rugi (P&amp;L)</h2>
                  </div>
                </div>
                <dl className="cw-pos-pl-list">
                  <div>
                    <dt>Omzet Penjualan Kotor</dt>
                    <dd>{formatIDR(activeReport.grossSales)}</dd>
                  </div>
                  <div>
                    <dt>Potongan / Diskon</dt>
                    <dd>-{formatIDR(activeReport.totalDiscount)}</dd>
                  </div>
                  <div className="cw-pos-pl-list__sub">
                    <dt>Penjualan Bersih</dt>
                    <dd>{formatIDR(activeReport.netSales)}</dd>
                  </div>
                  <div>
                    <dt>Harga Pokok Penjualan (HPP)</dt>
                    <dd>-{formatIDR(activeReport.totalHpp)}</dd>
                  </div>
                  <div className="cw-pos-pl-list__sub">
                    <dt>Laba Kotor ({activeReport.grossMarginPct}%)</dt>
                    <dd>{formatIDR(activeReport.grossProfit)}</dd>
                  </div>
                  <div>
                    <dt>Biaya Operasional</dt>
                    <dd>-{formatIDR(activeReport.totalExpenses)}</dd>
                  </div>
                  <div className="cw-pos-pl-list__grand">
                    <dt>
                      {activeReport.netProfit >= 0 ? 'Laba Bersih' : 'Rugi Bersih'} ({activeReport.netMarginPct}%)
                    </dt>
                    <dd>{formatIDR(activeReport.netProfit)}</dd>
                  </div>
                  <div className="cw-pos-pl-list__note">
                    <dt>Pajak PB1 Terkumpul (Titipan)</dt>
                    <dd>{formatIDR(activeReport.totalTax)}</dd>
                  </div>
                  {activeReport.voidCount > 0 && (
                    <div className="cw-pos-pl-list__note">
                      <dt>Transaksi Void / Refund ({activeReport.voidCount}×)</dt>
                      <dd>{formatIDR(activeReport.voidAmount)}</dd>
                    </div>
                  )}
                </dl>
              </div>

              <div className="sm-bi-card">
                <div className="sm-bi-card__head">
                  <div>
                    <span className="sm-bi-eyebrow">Performa Produk</span>
                    <h2>Top Menu Penyumbang Laba</h2>
                  </div>
                  <div className="sm-bi-menu-controls">
                    <label className="sm-bi-mini-search">
                      <IconSearch size={13} />
                      <input
                        type="search"
                        placeholder="Cari menu..."
                        value={menuSearch}
                        onChange={(e) => setMenuSearch(e.target.value)}
                      />
                    </label>
                    <div className="sm-bi-tabs" role="group" aria-label="Urutkan top menu">
                      {[
                        { id: 'profit', label: 'Laba' },
                        { id: 'revenue', label: 'Omzet' },
                        { id: 'qty', label: 'Qty' },
                      ].map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          className="sm-bi-tab"
                          aria-pressed={menuSort === s.id}
                          onClick={() => setMenuSort(s.id)}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {sortedTopMenus.length === 0 ? (
                  <p className="sm-bi-empty">Belum ada penjualan menu yang cocok dengan filter ini.</p>
                ) : (
                  <div className="sm-bi-top-table-wrap">
                    <table className="sm-bi-top-table">
                      <thead>
                        <tr>
                          <th scope="col">#</th>
                          <th scope="col">Menu</th>
                          <th scope="col" className="is-num">Qty</th>
                          <th scope="col" className="is-num">Omzet</th>
                          <th scope="col" className="is-num">Laba Kotor</th>
                          <th scope="col" className="is-num">Margin</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sortedTopMenus.map((m, idx) => {
                          const margin = m.revenue > 0 ? Math.round((m.grossProfit / m.revenue) * 100) : 0;
                          const metricVal =
                            menuSort === 'revenue' ? m.revenue : menuSort === 'qty' ? m.qtySold : m.grossProfit;
                          const barPct = Math.max(6, Math.round((metricVal / maxTopMenuMetric) * 100));
                          return (
                            <tr key={m.name}>
                              <td className="sm-bi-rank-cell">
                                <span className={`sm-bi-rank${idx < 3 ? ' sm-bi-rank--top' : ''}`}>
                                  {String(idx + 1).padStart(2, '0')}
                                </span>
                              </td>
                              <td>
                                <div className="sm-bi-menu-cell">
                                  <strong>{m.name}</strong>
                                  <div className="sm-bi-menu-cell__sub">
                                    <span>{CATEGORY_LABELS[m.categorySlug] || 'Menu'}</span>
                                    <div className="sm-bi-mini-bar" aria-hidden="true">
                                      <i style={{ width: `${barPct}%` }} />
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="is-num cw-pos-tabular">{m.qtySold}</td>
                              <td className="is-num cw-pos-tabular">{formatIDR(m.revenue)}</td>
                              <td className="is-num cw-pos-tabular">
                                <strong>{formatIDR(m.grossProfit)}</strong>
                              </td>
                              <td className="is-num">
                                <span className="sm-bi-margin-pill">{margin}%</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <form ref={expenseFormRef} className="sm-bi-card" onSubmit={handleAddExpense}>
              <div className="sm-bi-card__head">
                <div>
                  <span className="sm-bi-eyebrow">Pencatatan Pengeluaran</span>
                  <h2>Tambah Biaya Operasional (Pengurang Laba Bersih)</h2>
                </div>
              </div>
              <div className="sm-bi-expense-grid">
                <label className="sm-bi-field">
                  <span>Cabang</span>
                  <select
                    className="cw-select"
                    value={outlet === 'all' ? expForm.outletSlug : outlet}
                    disabled={outlet !== 'all'}
                    onChange={(e) => setExpForm({ ...expForm, outletSlug: e.target.value })}
                  >
                    {OUTLETS.map((o) => (
                      <option key={o.slug} value={o.slug}>
                        {o.short}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="sm-bi-field">
                  <span>Tanggal</span>
                  <input
                    type="date"
                    className="cw-input"
                    value={expForm.expenseDate}
                    onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })}
                    required
                  />
                </label>

                <label className="sm-bi-field">
                  <span>Kategori</span>
                  <select
                    className="cw-select"
                    value={expForm.category}
                    onChange={(e) => setExpForm({ ...expForm, category: e.target.value })}
                  >
                    <option value="Listrik & Air">Listrik &amp; Air</option>
                    <option value="Gaji">Gaji Staf</option>
                    <option value="Sewa">Sewa Tempat</option>
                    <option value="Bahan & Kemasan">Bahan &amp; Kemasan</option>
                    <option value="Marketing">Marketing</option>
                    <option value="Lainnya">Lainnya</option>
                  </select>
                </label>

                <label className="sm-bi-field sm-bi-field--desc">
                  <span>Keterangan Biaya</span>
                  <input
                    type="text"
                    className="cw-input"
                    placeholder="cth. Token listrik Blok M / es batu..."
                    value={expForm.description}
                    onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                    required
                  />
                </label>

                <label className="sm-bi-field">
                  <span>Nominal (Rp)</span>
                  <input
                    type="text"
                    inputMode="numeric"
                    className="cw-input cw-pos-tabular"
                    placeholder="250000"
                    value={expForm.amount}
                    onChange={(e) => setExpForm({ ...expForm, amount: e.target.value.replace(/\D/g, '') })}
                    required
                  />
                </label>

                <button type="submit" className="cw-btn sm-bi-expense-submit">
                  <IconPlus size={15} /> Simpan
                </button>
              </div>
            </form>

            {expenses.length > 0 && (
              <div className="cw-pos-table-wrap">
                <table className="cw-pos-table">
                  <thead>
                    <tr>
                      <th scope="col">Tanggal</th>
                      <th scope="col">Cabang</th>
                      <th scope="col">Kategori</th>
                      <th scope="col">Keterangan</th>
                      <th scope="col">Nominal</th>
                      <th scope="col">Hapus</th>
                    </tr>
                  </thead>
                  <tbody>
                    {expenses.slice(0, 20).map((ex) => (
                      <tr key={ex.id}>
                        <td className="cw-pos-tabular">{String(ex.expense_date).slice(0, 10)}</td>
                        <td>{OUTLET_LABELS[ex.outlet_slug] || ex.outlet_slug || 'Blok M'}</td>
                        <td>{ex.category}</td>
                        <td>{ex.description}</td>
                        <td className="cw-pos-tabular">
                          <strong>{formatIDR(ex.amount)}</strong>
                        </td>
                        <td>
                          <button
                            type="button"
                            className="cw-pos-icon-del"
                            aria-label="Hapus biaya"
                            onClick={async () => {
                              const ok = await confirm({
                                title: 'Hapus Biaya Operasional?',
                                message: 'Biaya ini akan dihapus dan Laba Bersih akan dihitung ulang.',
                                detail: `${ex.category} · ${ex.description} (${formatIDR(ex.amount)})`,
                                confirmLabel: 'Hapus Biaya',
                                tone: 'danger',
                              });
                              if (!ok) return;
                              try {
                                await posApi.deleteExpense(ex.id);
                                toast.success('Biaya operasional dihapus', `${ex.description} (${formatIDR(ex.amount)})`);
                                loadReport();
                              } catch (err) {
                                toast.error('Gagal menghapus biaya', err.message);
                              }
                            }}
                          >
                            <IconTrash size={14} />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </Wrapper>
  );
}

export function PosUsersView({ currentUserId, embedded = false }) {
  const { confirm, toast } = useUiFeedback();
  const [users, setUsers] = useState([]);
  const [form, setForm] = useState({
    username: '',
    displayName: '',
    role: 'kasir',
    outletSlug: 'blok-m',
    pin: '',
  });
  const [msg, setMsg] = useState('');

  const loadUsers = useCallback(async () => {
    const res = await posApi.getUsers();
    setUsers(res.users || []);
  }, []);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleCreate = async (e) => {
    e.preventDefault();
    setMsg('');
    try {
      await posApi.createUser(form);
      toast.success(`Akun "${form.displayName}" dibuat`, `${ROLE_LABELS[form.role] || form.role} · @${form.username}`);
      setForm({ username: '', displayName: '', role: 'kasir', outletSlug: 'blok-m', pin: '' });
      loadUsers();
    } catch (err) {
      setMsg(err.message);
      toast.error('Gagal membuat akun staf', err.message);
    }
  };

  const Wrapper = embedded ? 'section' : 'main';

  return (
    <Wrapper className={`cw-pos-subpage${embedded ? ' cw-pos-subpage--embedded' : ''}`}>
      <div className="cw-pos-subpage__inner">
        <div className="cw-pos-subpage__head">
          <div>
            {embedded && <p className="sm-adm-eyebrow">Hak Akses &amp; Tim Operasional</p>}
            <h1>Kelola Akun &amp; Hak Akses Staf (Owner)</h1>
            <p>Pisahkan login, PIN, dan penempatan cabang untuk Kasir Blok M, Kasir Wisma Subud, Kepala Cafe, dan Owner.</p>
          </div>
        </div>

        {msg && (
          <div className="cw-pos-inline-notice" role="status">
            <span>{msg}</span>
            <button type="button" onClick={() => setMsg('')}>
              Tutup
            </button>
          </div>
        )}

        <div className="cw-pos-stack-lg">
          <form className="cw-pos-panel-card" onSubmit={handleCreate}>
            <h2 className="cw-pos-panel-card__title">Tambah Akun Staf</h2>
            <div className="cw-pos-form-row">
              <input
                type="text"
                className="cw-input"
                placeholder="Username (mis. kasir_blokm2)"
                value={form.username}
                onChange={(e) => setForm({ ...form, username: e.target.value })}
                required
              />
              <input
                type="text"
                className="cw-input"
                placeholder="Nama tampilan"
                value={form.displayName}
                onChange={(e) => setForm({ ...form, displayName: e.target.value })}
                required
              />
              <select
                className="cw-select"
                value={form.role}
                onChange={(e) => {
                  const nextRole = e.target.value;
                  setForm({
                    ...form,
                    role: nextRole,
                    outletSlug:
                      nextRole === 'kasir'
                        ? form.outletSlug === 'subud'
                          ? 'subud'
                          : 'blok-m'
                        : 'all',
                  });
                }}
              >
                <option value="kasir">Kasir (Khusus POS)</option>
                <option value="manager">Kepala Cafe (PIC)</option>
                <option value="owner">Owner</option>
              </select>
              <select
                className="cw-select"
                aria-label="Penempatan cabang"
                value={form.outletSlug}
                onChange={(e) => setForm({ ...form, outletSlug: e.target.value })}
              >
                {form.role !== 'kasir' && <option value="all">Semua Cabang</option>}
                {OUTLETS.map((o) => (
                  <option key={o.slug} value={o.slug}>
                    Cabang {o.short}
                  </option>
                ))}
              </select>
              <input
                type="password"
                inputMode="numeric"
                className="cw-input"
                placeholder="PIN 4–6 digit"
                value={form.pin}
                onChange={(e) => setForm({ ...form, pin: e.target.value.replace(/\D/g, '') })}
                maxLength={6}
                required
              />
              <button type="submit" className="cw-btn">
                <IconCheck size={16} /> Buat Akun
              </button>
            </div>
          </form>

          <div className="cw-pos-table-wrap cw-pos-users-table-wrap">
            <table className="cw-pos-table cw-pos-users-table">
              <thead>
                <tr>
                  <th scope="col">Nama</th>
                  <th scope="col">Username</th>
                  <th scope="col">Jabatan</th>
                  <th scope="col">Cabang</th>
                  <th scope="col">Status</th>
                  <th scope="col">Aksi</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.display_name}</strong>
                    </td>
                    <td>{u.username}</td>
                    <td>
                      <span className="cw-pos-badge cw-pos-badge--edc">
                        {ROLE_LABELS[u.role] || u.role}
                      </span>
                    </td>
                    <td>
                      {u.id === currentUserId ? (
                        <span className="cw-pos-badge cw-pos-badge--qris">
                          {u.outlet_slug === 'all' ? 'Semua Cabang' : OUTLET_LABELS[u.outlet_slug] || u.outlet_slug}
                        </span>
                      ) : (
                        <select
                          className="cw-select"
                          aria-label={`Cabang untuk ${u.display_name}`}
                          value={u.outlet_slug || 'all'}
                          style={{ padding: '4px 8px', fontSize: '0.8rem' }}
                          onChange={async (e) => {
                            const nextOutlet = e.target.value;
                            try {
                              await posApi.updateUser(u.id, { outletSlug: nextOutlet });
                              toast.success(
                                `Cabang "${u.display_name}" diperbarui`,
                                nextOutlet === 'all' ? 'Semua Cabang' : OUTLET_LABELS[nextOutlet] || nextOutlet
                              );
                              loadUsers();
                            } catch (err) {
                              toast.error('Gagal mengubah cabang', err.message);
                            }
                          }}
                        >
                          {u.role !== 'kasir' && <option value="all">Semua Cabang</option>}
                          {OUTLETS.map((o) => (
                            <option key={o.slug} value={o.slug}>
                              {o.short}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td>
                      <span
                        className={`cw-pos-status-pill ${u.active ? 'cw-pos-status-pill--completed' : 'cw-pos-status-pill--new'}`}
                      >
                        {u.active ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td>
                      {u.id === currentUserId ? (
                        <span className="cw-pos-muted">Akun aktif Anda</span>
                      ) : (
                        <button
                          type="button"
                          className="cw-pos-table-btn"
                          onClick={async () => {
                            const nextActive = !u.active;
                            const ok = await confirm({
                              title: nextActive ? `Aktifkan "${u.display_name}"?` : `Nonaktifkan "${u.display_name}"?`,
                              message: nextActive
                                ? 'Akun staf ini akan bisa login kembali ke sistem POS.'
                                : 'Akun staf ini tidak dapat login ke kasir / admin hingga diaktifkan kembali.',
                              detail: `@${u.username} · ${ROLE_LABELS[u.role] || u.role}`,
                              confirmLabel: nextActive ? 'Aktifkan Akun' : 'Nonaktifkan',
                              tone: nextActive ? 'primary' : 'danger',
                            });
                            if (!ok) return;
                            try {
                              await posApi.updateUser(u.id, { active: nextActive });
                              toast.success(
                                nextActive ? `Akun "${u.display_name}" diaktifkan` : `Akun "${u.display_name}" dinonaktifkan`
                              );
                              loadUsers();
                            } catch (err) {
                              toast.error('Gagal mengubah status akun', err.message);
                            }
                          }}
                        >
                          {u.active ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </Wrapper>
  );
}

function formatShiftTime(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function formatThousandInput(digits) {
  const clean = String(digits || '').replace(/\D/g, '');
  if (!clean) return '';
  return clean.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

const OPENING_PRESETS = [200000, 300000, 500000, 1000000, 1500000];
const SHIFT_LABEL_PRESETS = ['Shift Pagi', 'Shift Sore', 'Shift Full Day'];
const CASH_EVENT_PRESETS = [25000, 50000, 100000, 200000];

export function PosShiftView({ outletSlug = 'blok-m', lockedOutlet = false, embedded = false, onShiftChanged }) {
  const { confirm, toast } = useUiFeedback();
  const [selectedOutlet, setSelectedOutlet] = useState(outletSlug);
  const [currentShift, setCurrentShift] = useState(null);
  const [history, setHistory] = useState([]);
  const [historyStatusFilter, setHistoryStatusFilter] = useState('all'); // 'all' | 'open' | 'closed'
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');

  const [openingCash, setOpeningCash] = useState('300000');
  const [openNotes, setOpenNotes] = useState('');

  const [cashType, setCashType] = useState('out');
  const [cashAmount, setCashAmount] = useState('');
  const [cashNote, setCashNote] = useState('');

  const [closingCash, setClosingCash] = useState('');
  const [closeNotes, setCloseNotes] = useState('');

  useEffect(() => {
    setSelectedOutlet(outletSlug);
  }, [outletSlug]);

  const loadShifts = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [curRes, histRes] = await Promise.all([
        posApi.getCurrentShift(selectedOutlet),
        posApi.getShifts(embedded ? 'all' : selectedOutlet),
      ]);
      setCurrentShift(curRes.shift || null);
      setHistory(histRes.shifts || []);
      if (curRes.shift) {
        setClosingCash((prev) => prev || String(curRes.shift.expectedCash || 0));
      } else {
        setClosingCash('');
      }
    } catch (err) {
      setError(err.message || 'Gagal memuat data shift.');
    } finally {
      setLoading(false);
    }
  }, [selectedOutlet, embedded]);

  useEffect(() => {
    loadShifts();
  }, [loadShifts]);

  // Auto-refresh cash drawer numbers live when transactions settle or shift updates across tabs
  useEffect(() => {
    const onFocus = () => loadShifts();
    window.addEventListener('focus', onFocus);
    const closeStream = posApi.openEventStream?.((evt) => {
      if (['orders-updated', 'order-status-updated', 'shift-updated'].includes(evt?.type)) {
        loadShifts();
      }
    });
    return () => {
      window.removeEventListener('focus', onFocus);
      closeStream?.();
    };
  }, [loadShifts]);

  const handleOpenShift = async (e) => {
    e.preventDefault();
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await posApi.openShift({
        outletSlug: selectedOutlet,
        openingCash: Number(openingCash.replace(/\D/g, '')) || 0,
        notes: openNotes.trim(),
      });
      setOpenNotes('');
      const msg = `Shift ${OUTLET_LABELS[selectedOutlet]} berhasil dibuka.`;
      setFeedback(msg);
      toast.success(msg, `Modal awal ${formatIDR(Number(openingCash.replace(/\D/g, '')) || 0)}`);
      await loadShifts();
      onShiftChanged?.();
    } catch (err) {
      setError(err.message || 'Gagal membuka shift.');
      toast.error('Gagal membuka shift', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleRecordCash = async (e) => {
    e.preventDefault();
    if (!currentShift || busy) return;
    const amt = Number(cashAmount.replace(/\D/g, '')) || 0;
    if (amt <= 0) return;
    setError('');
    setBusy(true);
    try {
      await posApi.recordShiftCash(currentShift.id, {
        type: cashType,
        amount: amt,
        note: cashNote.trim(),
      });
      setCashAmount('');
      setCashNote('');
      const msg = cashType === 'in' ? `Kas masuk ${formatIDR(amt)} dicatat.` : `Kas keluar ${formatIDR(amt)} dicatat.`;
      setFeedback(msg);
      toast.success(msg, cashNote.trim() || OUTLET_LABELS[selectedOutlet]);
      await loadShifts();
      onShiftChanged?.();
    } catch (err) {
      setError(err.message || 'Gagal mencatat mutasi kas.');
      toast.error('Gagal mencatat mutasi kas', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleCloseShift = async (e) => {
    e.preventDefault();
    if (!currentShift || busy) return;
    const actual = Number(closingCash.replace(/\D/g, '')) || 0;
    const diff = actual - Number(currentShift.expectedCash || 0);
    const ok = await confirm({
      title: 'Tutup Shift & Simpan Rekap?',
      message: 'Pastikan uang fisik di laci kasir sudah dihitung dengan benar sebelum menutup shift.',
      detail: `Uang fisik: ${formatIDR(actual)} · Estimasi laci: ${formatIDR(currentShift.expectedCash || 0)} · Selisih: ${diff === 0 ? 'Pas (Rp 0)' : formatIDR(diff)}`,
      confirmLabel: 'Tutup Shift',
      tone: diff === 0 ? 'primary' : 'warning',
    });
    if (!ok) return;
    setError('');
    setBusy(true);
    try {
      const { shift } = await posApi.closeShift(currentShift.id, {
        closingCash: actual,
        notes: closeNotes.trim(),
      });
      setCloseNotes('');
      setClosingCash('');
      const diffTxt = shift.cashDiff === 0 ? 'Pas (Rp 0)' : formatIDR(shift.cashDiff);
      setFeedback(`Shift #${shift.id} ditutup. Selisih kas: ${diffTxt}`);
      toast.success(`Shift #${shift.id} berhasil ditutup`, `Selisih kas: ${diffTxt}`);
      await loadShifts();
      onShiftChanged?.();
    } catch (err) {
      setError(err.message || 'Gagal menutup shift.');
      toast.error('Gagal menutup shift', err.message);
    } finally {
      setBusy(false);
    }
  };

  const handleExportShiftCsv = () => {
    downloadCsv(
      `semampire-shift-${selectedOutlet}.csv`,
      ['ID', 'Cabang', 'Kasir', 'Status', 'Buka', 'Tutup', 'Modal Awal', 'Jual Tunai', 'Kas Masuk', 'Kas Keluar', 'Estimasi Laci', 'Uang Fisik', 'Selisih', 'Total Omzet'],
      history.map((s) => [
        s.id,
        OUTLET_LABELS[s.outletSlug] || s.outletSlug,
        s.cashierName,
        s.status,
        s.openedAt,
        s.closedAt || '',
        s.openingCash,
        s.cashSales,
        s.cashIn,
        s.cashOut,
        s.expectedCash,
        s.closingCash ?? '',
        s.cashDiff ?? '',
        s.totalSales,
      ])
    );
  };

  const openingNum = Number(openingCash.replace(/\D/g, '')) || 0;
  const closingNum = Number(closingCash.replace(/\D/g, '')) || 0;
  const previewDiff = currentShift ? closingNum - currentShift.expectedCash : 0;

  const branchHistory = useMemo(
    () => history.filter((s) => (s.outletSlug || 'blok-m') === selectedOutlet),
    [history, selectedOutlet]
  );
  const openOutletSet = useMemo(
    () => new Set(history.filter((s) => s.status === 'open').map((s) => s.outletSlug || 'blok-m')),
    [history]
  );
  const filteredHistory = useMemo(
    () =>
      historyStatusFilter === 'all'
        ? history
        : history.filter((s) => s.status === historyStatusFilter),
    [history, historyStatusFilter]
  );
  const closedBranchShifts = useMemo(
    () => branchHistory.filter((s) => s.status === 'closed'),
    [branchHistory]
  );
  const totalBranchVariance = useMemo(
    () => closedBranchShifts.reduce((acc, s) => acc + Number(s.cashDiff || 0), 0),
    [closedBranchShifts]
  );
  const lastClosedShift = closedBranchShifts[0] || null;
  const Wrapper = embedded ? 'section' : 'main';

  return (
    <Wrapper className={`cw-pos-subpage${embedded ? ' cw-pos-subpage--embedded' : ''}`}>
      <div className="cw-pos-subpage__inner">
        <div className="sm-bi-header">
          <div>
            {embedded && <p className="sm-adm-eyebrow">Kontrol Laci &amp; Serah Terima Kasir</p>}
            <h1>Shift Kasir &amp; Cash Drawer</h1>
            <p>
              Kelola modal awal laci, mutasi kas masuk/keluar, dan rekonsiliasi selisih uang tunai otomatis per cabang.
            </p>
          </div>
          <div className="sm-bi-header__actions">
            {lockedOutlet ? (
              <span className="sm-sh-branch-pill">
                <i className={`sm-sh-dot${currentShift ? ' sm-sh-dot--live' : ''}`} />
                Cabang {OUTLET_LABELS[selectedOutlet] || selectedOutlet}
              </span>
            ) : (
              <div className="sm-bi-seg" role="group" aria-label="Pilih cabang shift">
                {OUTLETS.map((o) => {
                  const hasOpen = openOutletSet.has(o.slug);
                  return (
                    <button
                      key={o.slug}
                      type="button"
                      aria-pressed={selectedOutlet === o.slug}
                      onClick={() => setSelectedOutlet(o.slug)}
                    >
                      <span className="sm-sh-seg-label">
                        {hasOpen && <i className="sm-sh-dot sm-sh-dot--live" aria-hidden="true" />}
                        {o.short}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {history.length > 0 && (
              <button type="button" className="sm-bi-export-btn" onClick={handleExportShiftCsv}>
                <IconDownload size={14} /> Export CSV
              </button>
            )}
          </div>
        </div>

        {feedback && (
          <div className="cw-pos-inline-notice" role="status">
            <span>{feedback}</span>
            <button type="button" onClick={() => setFeedback('')}>
              Tutup
            </button>
          </div>
        )}
        {error && (
          <p className="cw-pos-error" role="alert">
            {error}
          </p>
        )}

        {loading ? (
          <p className="cw-pos-muted">Memuat data shift...</p>
        ) : (
          <div className="cw-pos-stack-lg">
            {!currentShift ? (
              <div className="sm-bi-bento-7-5">
                <form className="sm-bi-card sm-sh-open-card" onSubmit={handleOpenShift}>
                  <div className="sm-bi-card__head">
                    <div>
                      <span className="sm-bi-eyebrow">Pembukaan Laci Kasir</span>
                      <h2>Buka Shift Baru · {OUTLET_LABELS[selectedOutlet]}</h2>
                    </div>
                    <span className="sm-sh-status-tag sm-sh-status-tag--idle">
                      <i className="sm-sh-dot" /> Belum Dibuka
                    </span>
                  </div>

                  <p className="sm-sh-desc">
                    Hitung uang modal kembalian fisik di dalam laci kasir lalu masukkan nominalnya untuk memulai pencatatan transaksi tunai shift ini.
                  </p>

                  <div className="sm-sh-form-stack">
                    <div className="sm-sh-field">
                      <label htmlFor="sh-opening-cash">Modal Awal Laci Kasir</label>
                      <div className="sm-sh-money-input">
                        <span className="sm-sh-money-input__prefix">Rp</span>
                        <input
                          id="sh-opening-cash"
                          type="text"
                          inputMode="numeric"
                          className="cw-pos-tabular"
                          placeholder="300.000"
                          value={formatThousandInput(openingCash)}
                          onChange={(e) => setOpeningCash(e.target.value.replace(/\D/g, '').slice(0, 9))}
                          required
                        />
                      </div>
                      <div className="sm-sh-presets" role="group" aria-label="Nominal cepat modal awal">
                        {OPENING_PRESETS.map((amt) => (
                          <button
                            key={amt}
                            type="button"
                            className={`sm-sh-preset${openingNum === amt ? ' sm-sh-preset--active' : ''}`}
                            onClick={() => setOpeningCash(String(amt))}
                          >
                            {amt >= 1000000
                              ? `Rp ${(amt / 1000000).toFixed(amt % 1000000 === 0 ? 0 : 1).replace('.', ',')}jt`
                              : `Rp ${amt / 1000}rb`}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="sm-sh-field">
                      <label htmlFor="sh-open-notes">Nama / Catatan Shift</label>
                      <input
                        id="sh-open-notes"
                        type="text"
                        className="sm-sh-text-input"
                        placeholder="mis. Shift Pagi · Kasir Raka"
                        value={openNotes}
                        onChange={(e) => setOpenNotes(e.target.value)}
                        maxLength={80}
                      />
                      <div className="sm-sh-presets" role="group" aria-label="Label cepat shift">
                        {SHIFT_LABEL_PRESETS.map((lbl) => (
                          <button
                            key={lbl}
                            type="button"
                            className={`sm-sh-preset${openNotes === lbl ? ' sm-sh-preset--active' : ''}`}
                            onClick={() => setOpenNotes(lbl)}
                          >
                            {lbl}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="sm-sh-open-foot">
                      <div className="sm-sh-open-summary">
                        <span>Modal tercatat</span>
                        <strong className="cw-pos-tabular">{formatIDR(openingNum)}</strong>
                      </div>
                      <button type="submit" className="sm-sh-primary-btn" disabled={busy}>
                        <IconCheck size={16} />
                        <span>{busy ? 'Membuka Shift...' : `Buka Shift ${OUTLET_LABELS[selectedOutlet]}`}</span>
                      </button>
                    </div>
                  </div>
                </form>

                <aside className="sm-bi-card sm-sh-guide-card">
                  <div className="sm-bi-card__head">
                    <div>
                      <span className="sm-bi-eyebrow">Ringkasan Cabang</span>
                      <h2>Status Laci {OUTLET_LABELS[selectedOutlet]}</h2>
                    </div>
                  </div>

                  <div className="sm-sh-mini-stats">
                    <div>
                      <span>Shift Selesai</span>
                      <strong className="cw-pos-tabular">{closedBranchShifts.length}</strong>
                    </div>
                    <div>
                      <span>Akumulasi Selisih</span>
                      <strong className={`cw-pos-tabular ${totalBranchVariance < 0 ? 'sm-bi-neg' : 'sm-bi-pos'}`}>
                        {totalBranchVariance === 0 ? 'Rp 0 (Pas)' : formatIDR(totalBranchVariance)}
                      </strong>
                    </div>
                  </div>

                  {lastClosedShift && (
                    <div className="sm-sh-last-box">
                      <span>Shift Terakhir Ditutup</span>
                      <strong>
                        #{lastClosedShift.id} · {lastClosedShift.cashierName}
                      </strong>
                      <small>
                        {formatShiftTime(lastClosedShift.closedAt)} · Fisik {formatIDR(lastClosedShift.closingCash)}
                      </small>
                    </div>
                  )}

                  <ol className="sm-sh-sop">
                    <li>
                      <b>1</b>
                      <span>Hitung uang pecahan kembalian fisik sebelum klik <strong>Buka Shift</strong>.</span>
                    </li>
                    <li>
                      <b>2</b>
                      <span>Catat semua pengambilan uang laci (beli es, susu, setor) di menu <strong>Mutasi Kas</strong>.</span>
                    </li>
                    <li>
                      <b>3</b>
                      <span>Saat tutup shift, hitung uang fisik laci untuk rekonsiliasi selisih otomatis.</span>
                    </li>
                  </ol>
                </aside>
              </div>
            ) : (
              <>
                <div className="sm-sh-live-bar">
                  <div className="sm-sh-live-bar__left">
                    <span className="sm-sh-status-tag sm-sh-status-tag--live">
                      <i className="sm-sh-dot sm-sh-dot--live" /> Shift Aktif #{currentShift.id}
                    </span>
                    <strong>{OUTLET_LABELS[selectedOutlet]}</strong>
                    <span className="sm-sh-live-bar__meta">
                      <IconClock size={13} /> Dibuka {formatShiftTime(currentShift.openedAt)} · {currentShift.cashierName}
                    </span>
                  </div>
                  {currentShift.notes && (
                    <span className="sm-sh-live-bar__note">{currentShift.notes}</span>
                  )}
                </div>

                <div className="sm-sh-kpi-grid">
                  <article className="sm-bi-kpi">
                    <div className="sm-bi-kpi__head">
                      <span className="sm-bi-kpi__title">
                        <span className="sm-bi-kpi__icon"><IconCash size={14} /></span>
                        Modal Awal Laci
                      </span>
                    </div>
                    <strong className="cw-pos-tabular">{formatIDR(currentShift.openingCash)}</strong>
                    <small>Uang kembalian saat buka shift</small>
                  </article>

                  <article className="sm-bi-kpi">
                    <div className="sm-bi-kpi__head">
                      <span className="sm-bi-kpi__title">
                        <span className="sm-bi-kpi__icon"><IconReceipt size={14} /></span>
                        Penjualan Tunai
                      </span>
                    </div>
                    <strong className="cw-pos-tabular">{formatIDR(currentShift.cashSales)}</strong>
                    <small>
                      QRIS {formatIDR(currentShift.qrisSales)} · EDC {formatIDR(currentShift.edcSales)}
                    </small>
                  </article>

                  <article className="sm-bi-kpi">
                    <div className="sm-bi-kpi__head">
                      <span className="sm-bi-kpi__title">Mutasi Kas Laci</span>
                      <span className="sm-bi-pill-muted">{currentShift.events?.length || 0} catatan</span>
                    </div>
                    <strong className="cw-pos-tabular">{formatIDR(currentShift.cashIn - currentShift.cashOut)}</strong>
                    <small>
                      Masuk {formatIDR(currentShift.cashIn)} · Keluar {formatIDR(currentShift.cashOut)}
                    </small>
                  </article>

                  <article className="sm-bi-kpi sm-bi-kpi--profit">
                    <div className="sm-bi-kpi__head">
                      <span className="sm-bi-kpi__title">
                        <span className="sm-bi-kpi__icon"><IconCash size={14} /></span>
                        Estimasi Uang di Laci
                      </span>
                    </div>
                    <strong className="cw-pos-tabular">{formatIDR(currentShift.expectedCash)}</strong>
                    <small>
                      {currentShift.totalOrders} transaksi
                      {currentShift.voidCount > 0 ? ` · ${currentShift.voidCount} void` : ''}
                    </small>
                  </article>
                </div>

                <div className="sm-bi-grid-2">
                  <form className="sm-bi-card" onSubmit={handleRecordCash}>
                    <div className="sm-bi-card__head">
                      <div>
                        <span className="sm-bi-eyebrow">Mutasi Laci</span>
                        <h2>Catat Kas Masuk / Kas Keluar</h2>
                      </div>
                      <div className="sm-bi-tabs" role="group" aria-label="Jenis mutasi kas">
                        <button
                          type="button"
                          className="sm-bi-tab"
                          aria-pressed={cashType === 'out'}
                          onClick={() => setCashType('out')}
                        >
                          Kas Keluar
                        </button>
                        <button
                          type="button"
                          className="sm-bi-tab"
                          aria-pressed={cashType === 'in'}
                          onClick={() => setCashType('in')}
                        >
                          Kas Masuk
                        </button>
                      </div>
                    </div>

                    <div className="sm-sh-form-stack">
                      <div className="sm-sh-field">
                        <label htmlFor="sh-cash-amount">Nominal {cashType === 'in' ? 'Kas Masuk' : 'Kas Keluar'}</label>
                        <div className="sm-sh-money-input">
                          <span className="sm-sh-money-input__prefix">Rp</span>
                          <input
                            id="sh-cash-amount"
                            type="text"
                            inputMode="numeric"
                            className="cw-pos-tabular"
                            placeholder="50.000"
                            value={formatThousandInput(cashAmount)}
                            onChange={(e) => setCashAmount(e.target.value.replace(/\D/g, '').slice(0, 9))}
                            required
                          />
                        </div>
                        <div className="sm-sh-presets">
                          {CASH_EVENT_PRESETS.map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              className={`sm-sh-preset${Number(cashAmount) === amt ? ' sm-sh-preset--active' : ''}`}
                              onClick={() => setCashAmount(String(amt))}
                            >
                              Rp {amt / 1000}rb
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="sm-sh-field">
                        <label htmlFor="sh-cash-note">Keterangan</label>
                        <input
                          id="sh-cash-note"
                          type="text"
                          className="sm-sh-text-input"
                          placeholder={
                            cashType === 'out'
                              ? 'mis. Beli es batu 2 bag / setor tunai'
                              : 'mis. Tambah uang pecahan kembalian'
                          }
                          value={cashNote}
                          onChange={(e) => setCashNote(e.target.value)}
                          required
                        />
                      </div>

                      <button type="submit" className="sm-sh-secondary-btn" disabled={busy}>
                        <IconPlus size={15} />
                        <span>{cashType === 'in' ? 'Simpan Kas Masuk' : 'Simpan Kas Keluar'}</span>
                      </button>
                    </div>

                    {currentShift.events?.length > 0 && (
                      <ul className="cw-pos-shift-events" role="list">
                        {currentShift.events.map((ev) => (
                          <li key={ev.id}>
                            <span className={`cw-pos-status-pill ${ev.type === 'in' ? 'cw-pos-status-pill--completed' : 'cw-pos-status-pill--new'}`}>
                              {ev.type === 'in' ? 'Masuk' : 'Keluar'}
                            </span>
                            <strong className="cw-pos-tabular">{formatIDR(ev.amount)}</strong>
                            <span className="sm-sh-ev-note">{ev.note}</span>
                            <small className="cw-pos-muted">{formatShiftTime(ev.created_at)}</small>
                          </li>
                        ))}
                      </ul>
                    )}
                  </form>

                  <form className="sm-bi-card" onSubmit={handleCloseShift}>
                    <div className="sm-bi-card__head">
                      <div>
                        <span className="sm-bi-eyebrow">Serah Terima &amp; Rekonsiliasi</span>
                        <h2>Tutup Shift &amp; Hitung Uang Fisik</h2>
                      </div>
                      <button
                        type="button"
                        className="cw-pos-text-btn"
                        onClick={() => setClosingCash(String(currentShift.expectedCash || 0))}
                      >
                        Sesuai Estimasi
                      </button>
                    </div>

                    <div className="sm-sh-form-stack">
                      <div className="sm-sh-field">
                        <label htmlFor="sh-closing-cash">Uang Tunai Fisik di Laci</label>
                        <div className="sm-sh-money-input">
                          <span className="sm-sh-money-input__prefix">Rp</span>
                          <input
                            id="sh-closing-cash"
                            type="text"
                            inputMode="numeric"
                            className="cw-pos-tabular"
                            placeholder={formatThousandInput(currentShift.expectedCash)}
                            value={formatThousandInput(closingCash)}
                            onChange={(e) => setClosingCash(e.target.value.replace(/\D/g, '').slice(0, 9))}
                            required
                          />
                        </div>
                      </div>

                      <div
                        className={`sm-sh-reconcile ${
                          previewDiff === 0
                            ? 'sm-sh-reconcile--ok'
                            : previewDiff > 0
                              ? 'sm-sh-reconcile--over'
                              : 'sm-sh-reconcile--short'
                        }`}
                      >
                        <div>
                          <span>
                            {previewDiff === 0
                              ? 'Selisih Kas: PAS (Sesuai Sistem)'
                              : previewDiff > 0
                                ? 'Selisih Kas: LEBIH'
                                : 'Selisih Kas: KURANG'}
                          </span>
                          <small>
                            Estimasi {formatIDR(currentShift.expectedCash)} vs Fisik {formatIDR(closingNum)}
                          </small>
                        </div>
                        <strong className="cw-pos-tabular">
                          {previewDiff > 0 ? `+${formatIDR(previewDiff)}` : formatIDR(previewDiff)}
                        </strong>
                      </div>

                      <div className="sm-sh-field">
                        <label htmlFor="sh-close-notes">Catatan Tutup Shift (opsional)</label>
                        <input
                          id="sh-close-notes"
                          type="text"
                          className="sm-sh-text-input"
                          placeholder="mis. Serah terima lancar, uang setor dititip PIC"
                          value={closeNotes}
                          onChange={(e) => setCloseNotes(e.target.value)}
                        />
                      </div>

                      <button type="submit" className="sm-sh-primary-btn" disabled={busy}>
                        <IconCheck size={16} />
                        <span>{busy ? 'Menyimpan Rekap...' : 'Tutup Shift & Simpan Rekap'}</span>
                      </button>
                    </div>
                  </form>
                </div>
              </>
            )}

            <div className="sm-bi-card">
              <div className="sm-bi-card__head">
                <div>
                  <span className="sm-bi-eyebrow">Audit &amp; Rekapitulasi</span>
                  <h2>Riwayat Shift Kasir ({filteredHistory.length})</h2>
                </div>
                {history.length > 0 && (
                  <div className="sm-bi-tabs" role="group" aria-label="Filter status riwayat shift">
                    {[
                      { id: 'all', label: 'Semua' },
                      { id: 'open', label: 'Aktif' },
                      { id: 'closed', label: 'Selesai' },
                    ].map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        className="sm-bi-tab"
                        aria-pressed={historyStatusFilter === st.id}
                        onClick={() => setHistoryStatusFilter(st.id)}
                      >
                        {st.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {filteredHistory.length === 0 ? (
                <div className="sm-sh-empty">
                  <div className="sm-sh-empty__icon" aria-hidden="true">
                    <IconClock size={20} />
                  </div>
                  <strong>Belum ada riwayat shift tercatat</strong>
                  <p>
                    Setiap shift yang dibuka dan ditutup akan otomatis tersimpan di sini lengkap dengan total omzet, estimasi laci, dan laporan selisih kas.
                  </p>
                </div>
              ) : (
                <div className="sm-bi-top-table-wrap">
                  <table className="sm-bi-top-table">
                    <thead>
                      <tr>
                        <th scope="col">Shift / Cabang</th>
                        <th scope="col">Kasir</th>
                        <th scope="col">Waktu</th>
                        <th scope="col" className="is-num">Total Omzet</th>
                        <th scope="col" className="is-num">Estimasi Kas</th>
                        <th scope="col" className="is-num">Fisik / Selisih</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredHistory.map((s) => (
                        <tr key={s.id}>
                          <td>
                            <strong>#{s.id}</strong> · {OUTLET_LABELS[s.outletSlug] || s.outletSlug}
                          </td>
                          <td>{s.cashierName}</td>
                          <td className="cw-pos-tabular">
                            {formatShiftTime(s.openedAt)}
                            {s.closedAt ? ` – ${formatShiftTime(s.closedAt)}` : ''}
                          </td>
                          <td className="is-num cw-pos-tabular">
                            <strong>{formatIDR(s.totalSales)}</strong>
                          </td>
                          <td className="is-num cw-pos-tabular">{formatIDR(s.expectedCash)}</td>
                          <td className="is-num cw-pos-tabular">
                            {s.status === 'closed' ? (
                              <>
                                {formatIDR(s.closingCash)}{' '}
                                <span className={s.cashDiff < 0 ? 'cw-pos-diff-neg' : 'cw-pos-diff-ok'}>
                                  ({s.cashDiff === 0 ? 'Pas' : s.cashDiff > 0 ? `+${formatIDR(s.cashDiff)}` : formatIDR(s.cashDiff)})
                                </span>
                              </>
                            ) : (
                              <span className="cw-pos-muted">Berjalan</span>
                            )}
                          </td>
                          <td>
                            <span
                              className={`cw-pos-status-pill ${s.status === 'open' ? 'cw-pos-status-pill--preparing' : 'cw-pos-status-pill--completed'}`}
                            >
                              {s.status === 'open' ? 'Aktif' : 'Selesai'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </Wrapper>
  );
}

const VOID_REASONS = ['Salah Input Menu', 'Pelanggan Batal', 'Ganti Metode Bayar', 'Kendala Kualitas'];

export function PosVoidDialog({ order, userRole, onClose, onSuccess }) {
  const dialogRef = useRef(null);
  const isOwner = userRole === 'owner';
  const [type, setType] = useState('voided');
  const [reason, setReason] = useState('Salah Input Menu');
  const [authMode, setAuthMode] = useState('request'); // 'request' | 'pin'
  const [ownerPin, setOwnerPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (order && !dlg.open) {
      setType('voided');
      setReason('Salah Input Menu');
      setAuthMode('request');
      setOwnerPin('');
      setError('');
      dlg.showModal();
    } else if (!order && dlg.open) {
      dlg.close();
    }
  }, [order]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!order) return;
    setBusy(true);
    setError('');
    try {
      const res = await posApi.voidOrder(order.id, {
        type,
        reason: reason.trim(),
        ownerPin: !isOwner && authMode === 'pin' ? ownerPin.trim() : undefined,
      });
      onSuccess?.(order, type, res);
      onClose?.();
    } catch (err) {
      setError(err.message || 'Gagal memproses void/refund.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="cw-pos-dialog"
      aria-labelledby="pos-void-title"
      {...{ closedby: 'any' }}
      onClose={() => onClose?.()}
    >
      {order && (
        <form className="cw-pos-dialog__box" onSubmit={handleSubmit}>
          <div className="cw-pos-dialog__head">
            <div>
              <p className="cw-pos-dialog__eyebrow">
                {order.orderNumber} · {formatIDR(order.total)}
              </p>
              <h1 id="pos-void-title" className="cw-pos-dialog__title">
                Void / Refund Transaksi
              </h1>
            </div>
            <button
              type="button"
              className="cw-pos-dialog__close"
              aria-label="Tutup dialog void"
              onClick={() => onClose?.()}
            >
              <IconClose size={18} />
            </button>
          </div>

          <div className="cw-pos-segment cw-pos-segment--full" role="group" aria-label="Jenis pembatalan">
            <button type="button" aria-pressed={type === 'voided'} onClick={() => setType('voided')}>
              Void (Batalkan Transaksi)
            </button>
            <button type="button" aria-pressed={type === 'refunded'} onClick={() => setType('refunded')}>
              Refund (Kembalikan Dana)
            </button>
          </div>

          <div className="cw-pos-note-chips">
            {VOID_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                className="cw-pos-note-chip"
                onClick={() => setReason(r)}
              >
                {r}
              </button>
            ))}
          </div>

          <label className="cw-field">
            <span className="cw-field__label">Alasan Pembatalan *</span>
            <input
              type="text"
              className="cw-input"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              maxLength={140}
              required
            />
          </label>

          {!isOwner ? (
            <div style={{ display: 'grid', gap: 10 }}>
              <div className="cw-pos-segment cw-pos-segment--full" role="group" aria-label="Metode otorisasi Owner">
                <button
                  type="button"
                  aria-pressed={authMode === 'request'}
                  onClick={() => {
                    setAuthMode('request');
                    setError('');
                  }}
                >
                  Ajukan ke Owner
                </button>
                <button
                  type="button"
                  aria-pressed={authMode === 'pin'}
                  onClick={() => {
                    setAuthMode('pin');
                    setError('');
                  }}
                >
                  PIN Owner Langsung
                </button>
              </div>
              {authMode === 'pin' ? (
                <label className="cw-field">
                  <span className="cw-field__label">PIN Otorisasi Khusus Owner *</span>
                  <input
                    type="password"
                    inputMode="numeric"
                    className="cw-input cw-pos-tabular"
                    placeholder="Masukkan PIN Owner (hanya Owner)..."
                    value={ownerPin}
                    onChange={(e) => setOwnerPin(e.target.value.replace(/\D/g, ''))}
                    maxLength={6}
                    required
                  />
                </label>
              ) : (
                <p className="cw-pos-muted" style={{ margin: 0, lineHeight: 1.45 }}>
                  Permintaan <strong>{type === 'refunded' ? 'Refund' : 'Void'}</strong> akan dikirim ke halaman{' '}
                  <strong>Persetujuan Owner</strong>. Transaksi otomatis dibatalkan &amp; stok dikembalikan setelah Owner menyetujui.
                </p>
              )}
            </div>
          ) : (
            <p className="cw-pos-muted" style={{ margin: 0 }}>
              Otorisasi langsung sebagai <strong>Owner</strong>. Stok porsi akan dikembalikan otomatis.
            </p>
          )}

          {error && (
            <p className="cw-pos-error" role="alert">
              {error}
            </p>
          )}

          <div className="cw-pos-receipt-actions">
            <button type="button" className="cw-btn cw-btn--subtle" onClick={() => onClose?.()}>
              Batal
            </button>
            <button type="submit" className="cw-pos-btn-danger" disabled={busy}>
              {busy
                ? 'Memproses...'
                : !isOwner && authMode === 'request'
                  ? type === 'refunded'
                    ? 'Ajukan Refund ke Owner'
                    : 'Ajukan Void ke Owner'
                  : type === 'refunded'
                    ? 'Konfirmasi Refund'
                    : 'Konfirmasi Void'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}

const APPROVAL_TYPE_META = {
  product_edit: { label: 'Edit Menu', tone: 'edit' },
  product_delete: { label: 'Hapus Menu', tone: 'danger' },
  ingredient_edit: { label: 'Edit Bahan Baku', tone: 'edit' },
  ingredient_delete: { label: 'Hapus Bahan Baku', tone: 'danger' },
  order_void: { label: 'Void / Refund', tone: 'danger' },
};

function formatApprDate(iso) {
  if (!iso) return '-';
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

function buildApprovalDiffRows(item) {
  const before = item.beforeSnapshot || {};
  const after = item.payload || {};
  const rows = [];
  if (item.actionType === 'product_edit') {
    if (after.name !== undefined && after.name !== before.name) {
      rows.push({ field: 'Nama Menu', before: before.name || '-', after: after.name });
    }
    if (after.price !== undefined && Number(after.price) !== Number(before.price)) {
      rows.push({ field: 'Harga Jual', before: formatIDR(before.price || 0), after: formatIDR(after.price) });
    }
    if (after.categorySlug && after.categorySlug !== before.categorySlug) {
      rows.push({
        field: 'Kategori',
        before: CATEGORY_LABELS[before.categorySlug] || before.categorySlug || '-',
        after: CATEGORY_LABELS[after.categorySlug] || after.categorySlug,
      });
    }
    if (after.stockQty !== undefined && after.stockQty !== before.stockQty) {
      rows.push({
        field: 'Stok Porsi',
        before: before.stockQty === null || before.stockQty === undefined ? 'Unlimited' : String(before.stockQty),
        after: after.stockQty === null ? 'Unlimited' : String(after.stockQty),
      });
    }
    if (typeof after.isAvailable === 'boolean' && after.isAvailable !== before.isAvailable) {
      rows.push({
        field: 'Ketersediaan',
        before: before.isAvailable ? 'Tersedia' : 'Habis',
        after: after.isAvailable ? 'Tersedia' : 'Habis',
      });
    }
    if (Array.isArray(after.recipe)) {
      rows.push({
        field: 'Resep Bahan',
        before: `${before.recipeCount ?? 0} bahan`,
        after: `${after.recipe.length} bahan`,
      });
    }
    if (after.description !== undefined && after.description !== before.description) {
      rows.push({ field: 'Deskripsi', before: before.description || '(kosong)', after: after.description || '(kosong)' });
    }
  } else if (item.actionType === 'ingredient_edit') {
    if (after.name !== undefined && after.name !== before.name) {
      rows.push({ field: 'Nama Bahan', before: before.name || '-', after: after.name });
    }
    if (after.category !== undefined && after.category !== before.category) {
      rows.push({ field: 'Kategori', before: before.category || '-', after: after.category });
    }
    if (after.unit !== undefined && after.unit !== before.unit) {
      rows.push({ field: 'Satuan', before: before.unit || '-', after: after.unit });
    }
    if (after.minStock !== undefined && Number(after.minStock) !== Number(before.minStock)) {
      rows.push({ field: 'Stok Minimum', before: String(before.minStock ?? 0), after: String(after.minStock) });
    }
  }
  return rows;
}

export function PosApprovalsView({ isOwner = false, onResolved }) {
  const { confirm, toast } = useUiFeedback();
  const [items, setItems] = useState([]);
  const [statusFilter, setStatusFilter] = useState('pending');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [rejectDrafts, setRejectDrafts] = useState({});
  const [rejectOpenId, setRejectOpenId] = useState(null);

  const loadApprovals = useCallback(async () => {
    try {
      const res = await posApi.getApprovals('all');
      setItems(Array.isArray(res.approvals) ? res.approvals : []);
    } catch (err) {
      toast.error('Gagal memuat daftar persetujuan', err.message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadApprovals();
  }, [loadApprovals]);

  useEffect(() => {
    return posApi.subscribeEvents(() => {
      loadApprovals();
    });
  }, [loadApprovals]);

  const counts = useMemo(
    () => ({
      pending: items.filter((i) => i.status === 'pending').length,
      approved: items.filter((i) => i.status === 'approved').length,
      rejected: items.filter((i) => i.status === 'rejected').length,
      all: items.length,
    }),
    [items]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return items.filter((i) => {
      if (statusFilter !== 'all' && i.status !== statusFilter) return false;
      if (!q) return true;
      const hay = `${i.targetLabel || ''} ${i.requestedByName || ''} ${i.reason || ''} ${i.outletSlug || ''}`.toLowerCase();
      return hay.includes(q);
    });
  }, [items, statusFilter, query]);

  const handleApprove = async (reqItem) => {
    const typeLabel =
      reqItem.actionType === 'order_void'
        ? reqItem.payload?.type === 'refunded'
          ? 'Refund Transaksi'
          : 'Void Transaksi'
        : APPROVAL_TYPE_META[reqItem.actionType]?.label || reqItem.actionType;
    const ok = await confirm({
      title: `Setujui ${typeLabel}?`,
      message: `Perubahan untuk "${reqItem.targetLabel}" akan langsung diterapkan ke database.`,
      detail: `Diajukan oleh ${reqItem.requestedByName} (${ROLE_LABELS[reqItem.requestedByRole] || reqItem.requestedByRole})`,
      confirmLabel: 'Setujui',
      tone: reqItem.actionType.includes('delete') || reqItem.actionType === 'order_void' ? 'danger' : 'primary',
    });
    if (!ok) return;
    setBusyId(reqItem.id);
    try {
      await posApi.approveRequest(reqItem.id);
      toast.success('Permintaan Disetujui', `${typeLabel} "${reqItem.targetLabel}" berhasil diterapkan.`);
      await loadApprovals();
      onResolved?.();
    } catch (err) {
      toast.error('Gagal menyetujui permintaan', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const handleReject = async (reqItem) => {
    const note = String(rejectDrafts[reqItem.id] || '').trim() || 'Ditolak oleh Owner';
    setBusyId(reqItem.id);
    try {
      await posApi.rejectRequest(reqItem.id, note);
      toast.info('Permintaan Ditolak', `"${reqItem.targetLabel}" tidak diubah.`);
      setRejectOpenId(null);
      await loadApprovals();
      onResolved?.();
    } catch (err) {
      toast.error('Gagal menolak permintaan', err.message);
    } finally {
      setBusyId(null);
    }
  };

  const renderActionIcon = (actionType) => {
    if (actionType === 'order_void') return <IconReceipt size={18} />;
    if (actionType === 'product_delete' || actionType === 'ingredient_delete') return <IconTrash size={17} />;
    return <IconEdit size={17} />;
  };

  return (
    <section className="sm-adm-section sm-appr-page">
      <header className="sm-adm-head">
        <div>
          <p className="sm-adm-eyebrow">Otorisasi Owner</p>
          <h1>{isOwner ? 'Persetujuan Owner' : 'Pengajuan ke Owner'}</h1>
          <p className="sm-adm-head__desc">
            {isOwner
              ? 'Tinjau perubahan menu, bahan baku, dan pembatalan transaksi.'
              : 'Pantau status pengajuan perubahan yang dikirim ke Owner.'}
          </p>
        </div>
      </header>

      <div className="sm-appr-kpis">
        <div className={`sm-appr-kpi${counts.pending > 0 ? ' is-attention' : ''}`}>
          <div className="sm-appr-kpi__label">
            <span className="sm-appr-dot sm-appr-dot--pending" aria-hidden="true" />
            <span>Menunggu</span>
          </div>
          <strong className="cw-pos-tabular">{counts.pending}</strong>
          <small>{counts.pending > 0 ? 'Perlu tindakan Owner' : 'Semua tertangani'}</small>
        </div>
        <div className="sm-appr-kpi">
          <div className="sm-appr-kpi__label">
            <span className="sm-appr-dot sm-appr-dot--approved" aria-hidden="true" />
            <span>Disetujui</span>
          </div>
          <strong className="cw-pos-tabular">{counts.approved}</strong>
          <small>Diterapkan ke sistem</small>
        </div>
        <div className="sm-appr-kpi">
          <div className="sm-appr-kpi__label">
            <span className="sm-appr-dot sm-appr-dot--rejected" aria-hidden="true" />
            <span>Ditolak</span>
          </div>
          <strong className="cw-pos-tabular">{counts.rejected}</strong>
          <small>Tidak diterapkan</small>
        </div>
      </div>

      <div className="sm-appr-toolbar">
        <div className="sm-appr-seg" role="group" aria-label="Filter status persetujuan">
          {[
            { id: 'pending', label: 'Menunggu', count: counts.pending },
            { id: 'approved', label: 'Disetujui', count: counts.approved },
            { id: 'rejected', label: 'Ditolak', count: counts.rejected },
            { id: 'all', label: 'Semua', count: counts.all },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              className={`sm-appr-seg__btn${statusFilter === t.id ? ' is-active' : ''}`}
              onClick={() => setStatusFilter(t.id)}
            >
              <span>{t.label}</span>
              <span className="sm-appr-seg__cnt cw-pos-tabular">{t.count}</span>
            </button>
          ))}
        </div>

        <label className="sm-appr-search">
          <IconSearch size={14} />
          <input
            type="search"
            placeholder="Cari order, menu, atau staf..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>

      {loading ? (
        <div className="sm-adm-empty">Memuat daftar persetujuan...</div>
      ) : filtered.length === 0 ? (
        <div className="sm-adm-empty sm-appr-empty">
          <div className="sm-adm-empty__icon">
            <IconCheck size={20} />
          </div>
          <p>
            {statusFilter === 'pending'
              ? 'Tidak ada permintaan menunggu.'
              : 'Tidak ada data yang cocok dengan filter.'}
          </p>
          <span>
            {statusFilter === 'pending'
              ? 'Semua perubahan menu, bahan baku, dan transaksi sudah tertangani.'
              : 'Coba ubah tab status atau kata kunci pencarian.'}
          </span>
        </div>
      ) : (
        <div className="sm-appr-list">
          {filtered.map((item) => {
            const meta = APPROVAL_TYPE_META[item.actionType] || { label: item.actionType, tone: 'edit' };
            const isRefund = item.actionType === 'order_void' && item.payload?.type === 'refunded';
            const badgeLabel =
              item.actionType === 'order_void'
                ? isRefund
                  ? 'Refund Transaksi'
                  : 'Void Transaksi'
                : meta.label;
            const diffs = buildApprovalDiffRows(item);
            const snap = item.beforeSnapshot || {};
            const isPending = item.status === 'pending';
            const outletLabel =
              item.outletSlug && item.outletSlug !== 'all'
                ? OUTLET_LABELS[item.outletSlug] || item.outletSlug
                : '';

            return (
              <article key={item.id} className={`sm-appr-card sm-appr-card--${item.status}`}>
                <div className="sm-appr-card__body">
                  <div className="sm-appr-card__top">
                    <div className="sm-appr-card__lead">
                      <span className={`sm-appr-icon sm-appr-icon--${meta.tone}`} aria-hidden="true">
                        {renderActionIcon(item.actionType)}
                      </span>
                      <div className="sm-appr-card__titles">
                        <div className="sm-appr-meta-line">
                          <span className={`sm-appr-kind sm-appr-kind--${meta.tone}`}>{badgeLabel}</span>
                          {outletLabel && (
                            <>
                              <span className="sm-appr-sep" aria-hidden="true">·</span>
                              <span>{outletLabel}</span>
                            </>
                          )}
                          <span className="sm-appr-sep" aria-hidden="true">·</span>
                          <time className="sm-appr-time">{formatApprDate(item.createdAt)}</time>
                        </div>
                        <h2>{item.targetLabel}</h2>
                        <p className="sm-appr-actor">
                          {item.requestedByName || 'Staf'}
                          <span> · {ROLE_LABELS[item.requestedByRole] || item.requestedByRole}</span>
                        </p>
                      </div>
                    </div>

                    {item.actionType === 'order_void' ? (
                      <div className="sm-appr-amount">
                        <strong className="cw-pos-tabular">{formatIDR(snap.total || 0)}</strong>
                        <span>
                          {snap.tableNumber ? `Meja ${snap.tableNumber}` : snap.customerName || 'Kasir'}
                          {snap.paymentLabel ? ` · ${snap.paymentLabel}` : ''}
                        </span>
                      </div>
                    ) : (
                      !isPending && (
                        <span className={`sm-appr-pill sm-appr-pill--${item.status}`}>
                          {item.status === 'approved' ? 'Disetujui' : 'Ditolak'}
                        </span>
                      )
                    )}
                  </div>

                  {item.reason && (
                    <div className="sm-appr-reason-row">
                      <span>Alasan</span>
                      <p>{item.reason}</p>
                    </div>
                  )}

                  {diffs.length > 0 && (
                    <div className="sm-appr-inset">
                      <div className="sm-appr-diff">
                        {diffs.map((d) => (
                          <div key={d.field} className="sm-appr-diff__row">
                            <span className="sm-appr-diff__field">{d.field}</span>
                            <div className="sm-appr-diff__vals">
                              <span className="sm-appr-diff__before">{d.before}</span>
                              <span className="sm-appr-diff__arrow" aria-hidden="true">→</span>
                              <strong className="sm-appr-diff__after">{d.after}</strong>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {item.actionType === 'order_void' && Array.isArray(snap.items) && snap.items.length > 0 && (
                    <div className="sm-appr-inset">
                      <ul className="sm-appr-order-items" role="list">
                        {snap.items.map((it, idx) => (
                          <li key={idx}>
                            <span>
                              <b className="cw-pos-tabular">{it.qty}×</b> {it.name}
                            </span>
                            <span className="cw-pos-tabular">{formatIDR((it.price || 0) * (it.qty || 1))}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {(item.actionType === 'product_delete' || item.actionType === 'ingredient_delete') && (
                    <div className="sm-appr-inset sm-appr-delete-meta">
                      {item.actionType === 'product_delete' ? (
                        <>
                          <div>
                            <span>Kategori</span>
                            <strong>{CATEGORY_LABELS[snap.categorySlug] || snap.categorySlug || '-'}</strong>
                          </div>
                          <div>
                            <span>Harga Jual</span>
                            <strong className="cw-pos-tabular">{formatIDR(snap.price || 0)}</strong>
                          </div>
                        </>
                      ) : (
                        <>
                          <div>
                            <span>Kategori</span>
                            <strong>{snap.category || '-'}</strong>
                          </div>
                          <div>
                            <span>Stok Tersisa</span>
                            <strong className="cw-pos-tabular">
                              {Number(snap.stockQty || 0).toLocaleString('id-ID')} {snap.unit || ''}
                            </strong>
                          </div>
                          {snap.recipeUsageCount > 0 && (
                            <div>
                              <span>Terkait Resep</span>
                              <strong className="cw-pos-tabular">{snap.recipeUsageCount} menu</strong>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  )}
                </div>

                <footer className="sm-appr-card__foot">
                  <div className="sm-appr-foot-status">
                    <span className={`sm-appr-dot sm-appr-dot--${item.status}`} aria-hidden="true" />
                    {isPending ? (
                      <span>Menunggu otorisasi Owner</span>
                    ) : (
                      <span>
                        {item.status === 'approved' ? 'Disetujui' : 'Ditolak'} oleh{' '}
                        <strong>{item.reviewedByName || 'Owner'}</strong> · {formatApprDate(item.reviewedAt)}
                        {item.reviewNote ? ` — ${item.reviewNote}` : ''}
                      </span>
                    )}
                  </div>

                  {isOwner && isPending && (
                    <div className="sm-appr-actions">
                      {rejectOpenId === item.id ? (
                        <div className="sm-appr-reject-inline">
                          <input
                            type="text"
                            placeholder="Alasan penolakan (opsional)"
                            value={rejectDrafts[item.id] || ''}
                            onChange={(e) =>
                              setRejectDrafts((prev) => ({ ...prev, [item.id]: e.target.value }))
                            }
                            maxLength={160}
                          />
                          <button
                            type="button"
                            className="sm-appr-btn sm-appr-btn--ghost"
                            onClick={() => setRejectOpenId(null)}
                            disabled={busyId === item.id}
                          >
                            Batal
                          </button>
                          <button
                            type="button"
                            className="sm-appr-btn sm-appr-btn--danger-solid"
                            onClick={() => handleReject(item)}
                            disabled={busyId === item.id}
                          >
                            {busyId === item.id ? 'Memproses...' : 'Tolak'}
                          </button>
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            className="sm-appr-btn sm-appr-btn--reject"
                            onClick={() => setRejectOpenId(item.id)}
                            disabled={busyId === item.id}
                          >
                            Tolak
                          </button>
                          <button
                            type="button"
                            className="sm-appr-btn sm-appr-btn--approve"
                            onClick={() => handleApprove(item)}
                            disabled={busyId === item.id}
                          >
                            <IconCheck size={14} /> {busyId === item.id ? 'Menerapkan...' : 'Setujui'}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </footer>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}

/* ============================================================================
   KASBON KARYAWAN / STAFF TAB (Rekap Piutang Barista & Pelunasan Potong Gaji)
   ============================================================================ */

const SETTLEMENT_METHODS = [
  { id: 'payroll_deduction', label: 'Potong Gaji', desc: 'Dipotong dari slip gaji bulanan' },
  { id: 'cash', label: 'Bayar Tunai', desc: 'Karyawan melunasi tunai ke Owner' },
  { id: 'transfer', label: 'Transfer Bank', desc: 'Transfer langsung ke rekening usaha' },
];

export function PosStaffTabsView({ isOwner = false, onChanged }) {
  const { toast } = useUiFeedback();
  const [outletFilter, setOutletFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('unpaid');
  const [data, setData] = useState({
    summary: { unpaidTotal: 0, unpaidCount: 0, paidTotal: 0, paidCount: 0, employeeCount: 0 },
    employees: [],
    orders: [],
  });
  const [loading, setLoading] = useState(true);
  const [expandedKey, setExpandedKey] = useState('');
  const [settleTarget, setSettleTarget] = useState(null); // { title, subtitle, amount, orderIds?, employeeName?, outletSlug? }
  const [settleMethod, setSettleMethod] = useState('payroll_deduction');
  const [settleNote, setSettleNote] = useState('');
  const [settling, setSettling] = useState(false);
  const settleDialogRef = useRef(null);

  const loadTabs = useCallback(async () => {
    try {
      const res = await posApi.getStaffTabs(outletFilter, statusFilter);
      setData({
        summary: res.summary || { unpaidTotal: 0, unpaidCount: 0, paidTotal: 0, paidCount: 0, employeeCount: 0 },
        employees: Array.isArray(res.employees) ? res.employees : [],
        orders: Array.isArray(res.orders) ? res.orders : [],
      });
    } catch (err) {
      toast.error('Gagal memuat Kasbon Karyawan', err.message);
    } finally {
      setLoading(false);
    }
  }, [outletFilter, statusFilter, toast]);

  useEffect(() => {
    setLoading(true);
    loadTabs();
  }, [loadTabs]);

  useEffect(() => posApi.subscribeEvents(() => loadTabs()), [loadTabs]);

  useEffect(() => {
    const dlg = settleDialogRef.current;
    if (!dlg) return;
    if (settleTarget && !dlg.open) dlg.showModal();
    else if (!settleTarget && dlg.open) dlg.close();
  }, [settleTarget]);

  const openSettleModal = (target) => {
    setSettleTarget(target);
    setSettleMethod('payroll_deduction');
    const monthLabel = new Intl.DateTimeFormat('id-ID', { month: 'short', year: 'numeric' }).format(new Date());
    setSettleNote(`Potong gaji ${monthLabel}`);
  };

  const handleConfirmSettle = async (e) => {
    e.preventDefault();
    if (!settleTarget || settling) return;
    setSettling(true);
    try {
      const res = await posApi.settleStaffTabs({
        orderIds: settleTarget.orderIds,
        employeeName: settleTarget.employeeName,
        outletSlug: settleTarget.outletSlug,
        settlementMethod: settleMethod,
        note: settleNote.trim(),
      });
      toast.success(
        `Kasbon ${settleTarget.title} Dilunasi`,
        `${res.settledCount} transaksi · ${formatIDR(res.settledTotal)} (${SETTLEMENT_METHODS.find((m) => m.id === settleMethod)?.label || 'Lunas'})`
      );
      setSettleTarget(null);
      await loadTabs();
      onChanged?.();
    } catch (err) {
      toast.error('Gagal melunasi kasbon', err.message);
    } finally {
      setSettling(false);
    }
  };

  const handleExportPayrollCsv = () => {
    const rows = data.employees;
    if (rows.length === 0) return;
    downloadCsv(
      `semampire-kasbon-karyawan-${outletFilter}-${statusFilter}.csv`,
      [
        'Nama Karyawan',
        'Cabang',
        'Transaksi Belum Lunas',
        'Total Potong Gaji (Rp)',
        'Transaksi Lunas',
        'Total Sudah Lunas (Rp)',
        'Transaksi Terakhir',
      ],
      rows.map((emp) => [
        emp.employeeName,
        (emp.outlets || []).map((s) => OUTLET_LABELS[s] || s).join(' / '),
        emp.unpaidCount,
        emp.unpaidTotal,
        emp.paidCount,
        emp.paidTotal,
        formatApprDate(emp.lastOrderAt),
      ])
    );
    toast.success('CSV Slip Gaji diunduh', `${rows.length} karyawan direkap untuk potongan gaji.`);
  };

  const { summary, employees } = data;

  return (
    <section className="sm-adm-section sm-stab-wrap">
      <header className="sm-adm-head">
        <div>
          <p className="sm-adm-eyebrow">Piutang Karyawan</p>
          <h1>Kasbon Karyawan</h1>
          <p className="sm-adm-head__desc">
            {isOwner
              ? 'Rekap piutang karyawan dan pelunasan potong gaji.'
              : 'Rekap piutang karyawan. Pelunasan hanya dapat diproses oleh Owner.'}
          </p>
        </div>
        <div className="sm-adm-head__actions">
          <button
            type="button"
            className="sm-adm-btn-ghost"
            disabled={employees.length === 0}
            onClick={handleExportPayrollCsv}
          >
            <IconDownload size={14} /> Export CSV
          </button>
        </div>
      </header>

      <div className="sm-stab-kpis">
        <div className="sm-stab-kpi sm-stab-kpi--unpaid">
          <span>Piutang Aktif</span>
          <strong className="cw-pos-tabular">{formatIDR(summary.unpaidTotal)}</strong>
          <small>{summary.unpaidCount} transaksi belum lunas</small>
        </div>
        <div className="sm-stab-kpi">
          <span>Karyawan</span>
          <strong className="cw-pos-tabular">{summary.employeeCount} Orang</strong>
          <small>Memiliki kasbon aktif</small>
        </div>
        <div className="sm-stab-kpi sm-stab-kpi--paid">
          <span>Telah Dilunasi</span>
          <strong className="cw-pos-tabular">{formatIDR(summary.paidTotal)}</strong>
          <small>{summary.paidCount} transaksi selesai</small>
        </div>
      </div>

      <div className="sm-adm-toolbar">
        <div className="sm-adm-filter-bar" role="group" aria-label="Filter cabang kasbon">
          {[
            { id: 'all', label: 'Semua Cabang' },
            ...OUTLETS.map((o) => ({ id: o.slug, label: o.short })),
          ].map((o) => (
            <button
              key={o.id}
              type="button"
              className={`sm-adm-chip${outletFilter === o.id ? ' sm-adm-chip--active' : ''}`}
              onClick={() => setOutletFilter(o.id)}
            >
              {o.label}
            </button>
          ))}
        </div>

        <div className="sm-adm-filter-bar" role="group" aria-label="Filter status kasbon">
          {[
            { id: 'unpaid', label: 'Belum Lunas' },
            { id: 'paid', label: 'Sudah Lunas' },
            { id: 'all', label: 'Semua' },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              className={`sm-adm-chip${statusFilter === s.id ? ' sm-adm-chip--active' : ''}`}
              onClick={() => setStatusFilter(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="sm-adm-empty">Memuat rekap kasbon karyawan...</div>
      ) : employees.length === 0 ? (
        <div className="sm-adm-empty">
          <div className="sm-adm-empty__icon">
            <IconReceipt size={20} />
          </div>
          <p>
            {statusFilter === 'unpaid'
              ? 'Belum ada piutang karyawan aktif.'
              : 'Belum ada data kasbon pada filter ini.'}
          </p>
          <span>Catat transaksi melalui menu Kasir → Pembayaran → Kasbon.</span>
        </div>
      ) : (
        <div className="sm-stab-list">
          {employees.map((emp) => {
            const isOpen = expandedKey === emp.key;
            const initial = (emp.employeeName || 'S').slice(0, 1).toUpperCase();
            return (
              <article key={emp.key} className={`sm-stab-card${emp.unpaidCount > 0 ? ' is-unpaid' : ''}`}>
                <div className="sm-stab-card__top">
                  <div className="sm-stab-card__id">
                    <span className="sm-stab-avatar" aria-hidden="true">
                      {initial}
                    </span>
                    <div>
                      <div className="sm-stab-card__name-row">
                        <h2>{emp.employeeName}</h2>
                        {(emp.outlets || []).map((slug) => (
                          <span key={slug} className="sm-appr-outlet">
                            {OUTLET_LABELS[slug] || slug}
                          </span>
                        ))}
                      </div>
                      <p className="sm-stab-card__meta">
                        {emp.unpaidCount > 0
                          ? `${emp.unpaidCount} transaksi belum lunas`
                          : 'Semua kasbon sudah lunas'}
                        {emp.paidCount > 0 ? ` · ${emp.paidCount} lunas (${formatIDR(emp.paidTotal)})` : ''}
                        {' · Terakhir '}
                        {formatApprDate(emp.lastOrderAt)}
                      </p>
                    </div>
                  </div>

                  <div className="sm-stab-card__right">
                    <div className="sm-stab-card__amount">
                      <span>{emp.unpaidCount > 0 ? 'Potong Gaji' : 'Total Lunas'}</span>
                      <strong className="cw-pos-tabular">
                        {formatIDR(emp.unpaidCount > 0 ? emp.unpaidTotal : emp.paidTotal)}
                      </strong>
                    </div>

                    <div className="sm-stab-card__btns">
                      <button
                        type="button"
                        className="sm-inv-ghost-btn"
                        aria-expanded={isOpen}
                        onClick={() => setExpandedKey(isOpen ? '' : emp.key)}
                      >
                        {isOpen ? 'Tutup Rincian' : `Rincian (${emp.orders.length})`}
                      </button>

                      {isOwner && emp.unpaidCount > 0 && (
                        <button
                          type="button"
                          className="sm-stab-settle-btn"
                          onClick={() =>
                            openSettleModal({
                              title: emp.employeeName,
                              subtitle: `Melunasi ${emp.unpaidCount} transaksi kasbon belum lunas`,
                              amount: emp.unpaidTotal,
                              orderIds: emp.unpaidOrderIds,
                            })
                          }
                        >
                          <IconCheck size={14} /> Lunasi / Potong Gaji
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {isOpen && (
                  <div className="sm-stab-orders">
                    <table className="cw-pos-table">
                      <thead>
                        <tr>
                          <th scope="col">Order &amp; Waktu</th>
                          <th scope="col">Menu &amp; Catatan</th>
                          <th scope="col">Status</th>
                          <th scope="col">Total</th>
                          {isOwner && <th scope="col">Aksi</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {emp.orders.map((ord) => {
                          const isPaid = ord.payment?.paid === true;
                          return (
                            <tr key={ord.id}>
                              <td>
                                <strong>{ord.orderNumber}</strong>
                                <div className="cw-pos-muted">
                                  {OUTLET_LABELS[ord.outletSlug] || ord.outletSlug} · {formatApprDate(ord.createdAt)}
                                </div>
                              </td>
                              <td>
                                <div>
                                  {(ord.items || []).map((it) => `${it.qty}× ${it.name}`).join(', ')}
                                </div>
                                {(ord.payment?.staffDiscountPct > 0 || ord.payment?.tabNote) && (
                                  <small className="cw-pos-muted">
                                    {ord.payment?.staffDiscountPct > 0
                                      ? `Diskon staf ${ord.payment.staffDiscountPct}%`
                                      : ''}
                                    {ord.payment?.staffDiscountPct > 0 && ord.payment?.tabNote ? ' · ' : ''}
                                    {ord.payment?.tabNote || ''}
                                  </small>
                                )}
                                {isPaid && ord.payment?.settlementNote && (
                                  <small className="cw-pos-muted" style={{ display: 'block' }}>
                                    Pelunasan: {ord.payment.settlementNote}
                                    {ord.payment.settledByName ? ` (${ord.payment.settledByName})` : ''}
                                  </small>
                                )}
                              </td>
                              <td>
                                <span
                                  className={`cw-pos-badge ${
                                    isPaid ? 'cw-pos-badge--staff-paid' : 'cw-pos-badge--staff'
                                  }`}
                                >
                                  {isPaid ? ord.payment?.label || 'Lunas' : 'Belum Lunas'}
                                </span>
                              </td>
                              <td className="cw-pos-tabular">
                                <strong>{formatIDR(ord.total)}</strong>
                              </td>
                              {isOwner && (
                                <td>
                                  {!isPaid ? (
                                    <button
                                      type="button"
                                      className="sm-adm-pill-btn sm-adm-pill-btn--accent"
                                      onClick={() =>
                                        openSettleModal({
                                          title: `${emp.employeeName} · ${ord.orderNumber}`,
                                          subtitle: (ord.items || []).map((it) => `${it.qty}× ${it.name}`).join(', '),
                                          amount: ord.total,
                                          orderIds: [ord.id],
                                        })
                                      }
                                    >
                                      Lunasi
                                    </button>
                                  ) : (
                                    <span className="cw-pos-muted">Selesai</span>
                                  )}
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Owner Settlement Sheet */}
      <dialog
        ref={settleDialogRef}
        className="sm-inv-sheet"
        aria-labelledby="sm-stab-settle-title"
        {...{ closedby: 'any' }}
        onClose={() => !settling && setSettleTarget(null)}
      >
        {settleTarget && (
          <form className="sm-inv-sheet__box" onSubmit={handleConfirmSettle}>
            <div className="sm-inv-sheet__head">
              <div>
                <h2 id="sm-stab-settle-title">Pelunasan Kasbon · {settleTarget.title}</h2>
                <p>{settleTarget.subtitle}</p>
              </div>
              <button
                type="button"
                className="sm-inv-sheet__close"
                aria-label="Tutup dialog pelunasan"
                disabled={settling}
                onClick={() => setSettleTarget(null)}
              >
                <IconClose size={16} />
              </button>
            </div>

            <div className="sm-inv-sheet__body">
              <div className="sm-inv-adj-preview">
                <div>
                  <span>Total Pelunasan</span>
                  <strong className="cw-pos-tabular" style={{ fontSize: '1.25rem' }}>
                    {formatIDR(settleTarget.amount)}
                  </strong>
                </div>
                <span className="cw-pos-badge cw-pos-badge--staff">
                  {settleTarget.orderIds?.length || 1} transaksi
                </span>
              </div>

              <div className="sm-inv-field">
                <span>Metode Pelunasan</span>
                <div className="sm-inv-adj-seg" role="group" aria-label="Pilih metode pelunasan kasbon">
                  {SETTLEMENT_METHODS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      className={settleMethod === m.id ? 'is-active' : undefined}
                      onClick={() => setSettleMethod(m.id)}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <small className="sm-inv-muted">
                  {SETTLEMENT_METHODS.find((m) => m.id === settleMethod)?.desc}
                </small>
              </div>

              <label className="sm-inv-field">
                <span>Catatan Slip Gaji / Pelunasan</span>
                <input
                  type="text"
                  value={settleNote}
                  onChange={(e) => setSettleNote(e.target.value)}
                  placeholder="mis. Potong gaji Des 2026"
                  maxLength={140}
                />
              </label>
            </div>

            <div className="sm-inv-sheet__foot">
              <button
                type="button"
                className="sm-inv-ghost-btn"
                disabled={settling}
                onClick={() => setSettleTarget(null)}
              >
                Batal
              </button>
              <button type="submit" className="sm-stab-settle-btn" disabled={settling}>
                <IconCheck size={14} />{' '}
                {settling ? 'Menyimpan...' : `Konfirmasi Lunas · ${formatIDR(settleTarget.amount)}`}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </section>
  );
}
