import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IconCash,
  IconCheck,
  IconChevronLeft,
  IconClock,
  IconClose,
  IconDownload,
  IconPlus,
  IconReceipt,
  IconSearch,
  IconTrash,
} from './Icons';
import { PwaInstallButton } from './PwaInstallButton';
import { buildDemoBiReport, PowerBiDashboardSection } from './PosAnalyticsCharts';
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

export function PosInventoryView({ products, onCatalogUpdated, canDeleteExpense, embedded = false }) {
  const [tab, setTab] = useState('ingredients'); // 'ingredients' | 'menu-stock' | 'expenses'
  const [ingredients, setIngredients] = useState([]);
  const [movements, setMovements] = useState([]);
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState('');

  // Ingredient adjustment form state
  const [adjustId, setAdjustId] = useState(null);
  const [adjustType, setAdjustType] = useState('in');
  const [adjustQty, setAdjustQty] = useState('');
  const [adjustNote, setAdjustNote] = useState('');

  // New ingredient form
  const [newIng, setNewIng] = useState({
    name: '',
    category: 'Bahan Baku',
    unit: 'gram',
    stockQty: '',
    minStock: '',
    unitCost: '',
  });

  // Menu stock filter
  const [menuQuery, setMenuQuery] = useState('');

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
      setFeedback(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const lowStockList = useMemo(
    () => ingredients.filter((i) => Number(i.stock_qty) <= Number(i.min_stock)),
    [ingredients]
  );

  const filteredMenu = useMemo(() => {
    const q = menuQuery.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) => p.name.toLowerCase().includes(q) || p.catLabel.toLowerCase().includes(q)
    );
  }, [products, menuQuery]);

  const handleAdjustSubmit = async (e) => {
    e.preventDefault();
    if (!adjustId) return;
    try {
      await posApi.adjustIngredient(adjustId, {
        type: adjustType,
        qty: Number(adjustQty),
        note: adjustNote,
      });
      setAdjustId(null);
      setAdjustQty('');
      setAdjustNote('');
      setFeedback('Stok bahan baku berhasil diperbarui.');
      loadAll();
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const isOwner = Boolean(canDeleteExpense);

  const handleUpdateIngredientCost = async (ing, nextCostRaw) => {
    const nextCost = Math.max(0, Math.round(Number(String(nextCostRaw || '').replace(/\D/g, '')) || 0));
    if (nextCost === Number(ing.unit_cost || 0)) return;
    try {
      const res = await posApi.updateIngredient(ing.id, { unitCost: nextCost });
      const syncMsg =
        res.updatedProductsCount > 0
          ? ` — HPP ${res.updatedProductsCount} menu otomatis disesuaikan.`
          : '.';
      setFeedback(`Harga modal "${ing.name}" diperbarui ke ${formatIDR(nextCost)}/${ing.unit}${syncMsg}`);
      loadAll();
      if (res.updatedProductsCount > 0) onCatalogUpdated?.();
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleCreateIngredient = async (e) => {
    e.preventDefault();
    try {
      await posApi.createIngredient({
        ...newIng,
        unitCost: isOwner ? Number(String(newIng.unitCost || '').replace(/\D/g, '')) || 0 : undefined,
      });
      setNewIng({ name: '', category: 'Bahan Baku', unit: 'gram', stockQty: '', minStock: '', unitCost: '' });
      setFeedback('Bahan baku baru berhasil ditambahkan.');
      loadAll();
      onCatalogUpdated?.();
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleUpdateMenuStock = async (prod, nextStock, nextAvailable) => {
    try {
      await posApi.updateProductStock(prod.id, {
        stockQty: nextStock,
        isAvailable: nextAvailable,
      });
      onCatalogUpdated();
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const handleCreateExpense = async (e) => {
    e.preventDefault();
    try {
      await posApi.createExpense({
        ...expForm,
        amount: Number(String(expForm.amount).replace(/\D/g, '')),
      });
      setExpForm((prev) => ({ ...prev, description: '', amount: '' }));
      setFeedback('Biaya operasional berhasil dicatat.');
      loadAll();
    } catch (err) {
      setFeedback(err.message);
    }
  };

  const Wrapper = embedded ? 'section' : 'main';

  return (
    <Wrapper className={`cw-pos-subpage${embedded ? ' cw-pos-subpage--embedded' : ''}`}>
      <div className="cw-pos-subpage__inner">
        <div className="cw-pos-subpage__head">
          <div>
            {embedded && <p className="sm-adm-eyebrow">Manajemen Kasir &amp; POS</p>}
            <h1>Stok Bahan Baku &amp; Menu</h1>
            <p>
              Kelola stok bahan baku (otomatis berkurang saat terjual), stok porsi menu, dan catatan pengeluaran harian cafe.
            </p>
          </div>
          {lowStockList.length > 0 && (
            <span className="cw-pos-status-pill cw-pos-status-pill--new">
              {lowStockList.length} bahan menipis
            </span>
          )}
        </div>

        {feedback && (
          <div className="cw-pos-inline-notice" role="status">
            <span>{feedback}</span>
            <button type="button" onClick={() => setFeedback('')}>
              Tutup
            </button>
          </div>
        )}

        <div className="cw-pos-history-filters" role="group" aria-label="Tab stok">
          <button
            type="button"
            className="cw-pos-cat-btn"
            aria-pressed={tab === 'ingredients'}
            onClick={() => setTab('ingredients')}
          >
            Bahan Baku ({ingredients.length})
          </button>
          <button
            type="button"
            className="cw-pos-cat-btn"
            aria-pressed={tab === 'menu-stock'}
            onClick={() => setTab('menu-stock')}
          >
            Stok Menu &amp; Habis ({products.length})
          </button>
          <button
            type="button"
            className="cw-pos-cat-btn"
            aria-pressed={tab === 'expenses'}
            onClick={() => setTab('expenses')}
          >
            Catat Biaya Operasional ({expenses.length})
          </button>
        </div>

        {loading ? (
          <p className="cw-pos-muted">Memuat data stok dari PostgreSQL...</p>
        ) : tab === 'ingredients' ? (
          <div className="cw-pos-stack-lg">
            <div className="cw-pos-table-wrap">
              <table className="cw-pos-table">
                <thead>
                  <tr>
                    <th scope="col">Bahan Baku</th>
                    <th scope="col">Kategori</th>
                    <th scope="col">Stok Saat Ini</th>
                    <th scope="col">Batas Min.</th>
                    {isOwner && <th scope="col">Harga Modal / Satuan</th>}
                    <th scope="col">Status</th>
                    <th scope="col">Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {ingredients.map((ing) => {
                    const isLow = Number(ing.stock_qty) <= Number(ing.min_stock);
                    const isEditing = adjustId === ing.id;
                    return (
                      <tr key={ing.id}>
                        <td>
                          <strong>{ing.name}</strong>
                          <div className="cw-pos-muted">{ing.sku}</div>
                        </td>
                        <td>{ing.category}</td>
                        <td className="cw-pos-tabular">
                          <strong>
                            {Number(ing.stock_qty).toLocaleString('id-ID')} {ing.unit}
                          </strong>
                        </td>
                        <td className="cw-pos-muted cw-pos-tabular">
                          {Number(ing.min_stock).toLocaleString('id-ID')} {ing.unit}
                        </td>
                        {isOwner && (
                          <td className="cw-pos-tabular">
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                              <span className="cw-pos-muted" style={{ fontSize: '0.78rem' }}>Rp</span>
                              <input
                                type="text"
                                inputMode="numeric"
                                aria-label={`Harga modal ${ing.name} per ${ing.unit}`}
                                className="cw-pos-price-input"
                                style={{ width: 82 }}
                                defaultValue={String(ing.unit_cost ?? 0)}
                                key={`cost-${ing.id}-${ing.unit_cost}`}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') e.currentTarget.blur();
                                }}
                                onBlur={(e) => handleUpdateIngredientCost(ing, e.target.value)}
                              />
                              <span className="cw-pos-muted" style={{ fontSize: '0.76rem' }}>
                                /{ing.unit}
                              </span>
                            </div>
                          </td>
                        )}
                        <td>
                          <span
                            className={`cw-pos-status-pill ${isLow ? 'cw-pos-status-pill--new' : 'cw-pos-status-pill--completed'}`}
                          >
                            {isLow ? 'Menipis' : 'Aman'}
                          </span>
                        </td>
                        <td>
                          {isEditing ? (
                            <form className="cw-pos-inline-form" onSubmit={handleAdjustSubmit}>
                              <select
                                value={adjustType}
                                onChange={(e) => setAdjustType(e.target.value)}
                              >
                                <option value="in">+ Masuk</option>
                                <option value="out">- Keluar</option>
                                <option value="waste">- Waste</option>
                              </select>
                              <input
                                type="number"
                                min="1"
                                step="any"
                                placeholder={`Qty (${ing.unit})`}
                                value={adjustQty}
                                onChange={(e) => setAdjustQty(e.target.value)}
                                required
                              />
                              <input
                                type="text"
                                placeholder="Catatan..."
                                value={adjustNote}
                                onChange={(e) => setAdjustNote(e.target.value)}
                              />
                              <button type="submit" className="cw-pos-table-btn">
                                Simpan
                              </button>
                              <button
                                type="button"
                                className="cw-pos-text-btn"
                                onClick={() => setAdjustId(null)}
                              >
                                Batal
                              </button>
                            </form>
                          ) : (
                            <button
                              type="button"
                              className="cw-pos-table-btn"
                              onClick={() => {
                                setAdjustId(ing.id);
                                setAdjustType('in');
                                setAdjustQty('');
                                setAdjustNote('');
                              }}
                            >
                              + / - Stok
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <form className="cw-pos-panel-card" onSubmit={handleCreateIngredient}>
              <h2 className="cw-pos-panel-card__title">Tambah Bahan Baku / Makanan Baru</h2>
              <div className="cw-pos-form-row">
                <input
                  type="text"
                  className="cw-input"
                  placeholder="Nama bahan (mis. Croissant Butter)"
                  value={newIng.name}
                  onChange={(e) => setNewIng({ ...newIng, name: e.target.value })}
                  required
                />
                <select
                  className="cw-select"
                  value={newIng.category}
                  onChange={(e) => setNewIng({ ...newIng, category: e.target.value })}
                >
                  <option value="Bahan Baku">Bahan Baku</option>
                  <option value="Kopi">Kopi</option>
                  <option value="Dairy">Dairy</option>
                  <option value="Makanan">Makanan</option>
                  <option value="Kemasan">Kemasan</option>
                </select>
                <input
                  type="text"
                  className="cw-input"
                  placeholder="Satuan (gram/ml/pcs)"
                  value={newIng.unit}
                  onChange={(e) => setNewIng({ ...newIng, unit: e.target.value })}
                  required
                />
                <input
                  type="number"
                  className="cw-input"
                  placeholder="Stok awal"
                  value={newIng.stockQty}
                  onChange={(e) => setNewIng({ ...newIng, stockQty: e.target.value })}
                  required
                />
                <input
                  type="number"
                  className="cw-input"
                  placeholder="Batas min."
                  value={newIng.minStock}
                  onChange={(e) => setNewIng({ ...newIng, minStock: e.target.value })}
                  required
                />
                {isOwner && (
                  <input
                    type="number"
                    min="0"
                    className="cw-input"
                    placeholder="Harga modal / satuan (Rp)"
                    value={newIng.unitCost}
                    onChange={(e) => setNewIng({ ...newIng, unitCost: e.target.value })}
                  />
                )}
                <button type="submit" className="cw-btn">
                  <IconPlus size={16} /> Tambah
                </button>
              </div>
            </form>

            {movements.length > 0 && (
              <div className="cw-pos-panel-card">
                <h2 className="cw-pos-panel-card__title">Riwayat Pergerakan Stok Terakhir</h2>
                <div className="cw-pos-table-wrap">
                  <table className="cw-pos-table">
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
                      {movements.slice(0, 15).map((m) => (
                        <tr key={m.id}>
                          <td>
                            <strong>{m.ingredient_name}</strong>
                          </td>
                          <td>
                            <span
                              className={`cw-pos-badge ${m.type === 'in' ? 'cw-pos-badge--cash' : m.type === 'waste' ? 'cw-pos-badge--unpaid' : 'cw-pos-badge--edc'}`}
                            >
                              {m.type.toUpperCase()}
                            </span>
                          </td>
                          <td className="cw-pos-tabular">
                            <strong>
                              {Number(m.qty_delta) > 0 ? '+' : ''}
                              {Number(m.qty_delta).toLocaleString('id-ID')} {m.unit}
                            </strong>
                          </td>
                          <td>{m.note}</td>
                          <td className="cw-pos-muted">{m.actor_name || 'Sistem POS'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        ) : tab === 'menu-stock' ? (
          <div>
            <search className="cw-pos-search cw-pos-search--wide">
              <label htmlFor="pos-stock-menu-search" className="visually-hidden">
                Cari menu untuk atur stok porsi
              </label>
              <span className="cw-pos-search__icon" aria-hidden="true">
                <IconSearch size={17} />
              </span>
              <input
                id="pos-stock-menu-search"
                type="search"
                className="cw-pos-search__input"
                placeholder="Cari menu minuman / dessert..."
                value={menuQuery}
                onChange={(e) => setMenuQuery(e.target.value)}
              />
            </search>

            <div className="cw-pos-table-wrap">
              <table className="cw-pos-table">
                <thead>
                  <tr>
                    <th scope="col">Menu</th>
                    <th scope="col">Kategori</th>
                    <th scope="col">Stok Porsi (kosong = Unlimited)</th>
                    <th scope="col">Status di Kasir &amp; QR Meja</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMenu.map((p) => (
                    <tr key={p.id}>
                      <td>
                        <div className="cw-pos-price-product">
                          <img src={p.thumbnail} alt="" width="38" height="38" loading="lazy" />
                          <span>{p.name}</span>
                        </div>
                      </td>
                      <td>{p.catLabel}</td>
                      <td>
                        <input
                          type="number"
                          min="0"
                          className="cw-pos-price-input"
                          placeholder="Unlimited"
                          defaultValue={p.stockQty ?? ''}
                          key={`${p.id}-${p.stockQty}`}
                          onBlur={(e) => {
                            const val = e.target.value.trim();
                            const parsed = val === '' ? null : Math.max(0, Math.floor(Number(val)));
                            if (parsed !== p.stockQty) {
                              handleUpdateMenuStock(p, parsed, parsed === 0 ? false : p.isAvailable);
                            }
                          }}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className={`cw-pos-cat-btn`}
                          aria-pressed={p.isAvailable}
                          onClick={() =>
                            handleUpdateMenuStock(
                              p,
                              !p.isAvailable && p.stockQty === 0 ? 10 : p.stockQty,
                              !p.isAvailable
                            )
                          }
                        >
                          {p.isAvailable ? 'Tersedia' : 'Habis (Sold Out)'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="cw-pos-stack-lg">
            <form className="cw-pos-panel-card" onSubmit={handleCreateExpense}>
              <h2 className="cw-pos-panel-card__title">Catat Biaya Operasional Cafe</h2>
              <div className="cw-pos-form-row">
                <input
                  type="date"
                  className="cw-input"
                  value={expForm.expenseDate}
                  onChange={(e) => setExpForm({ ...expForm, expenseDate: e.target.value })}
                  required
                />
                <select
                  className="cw-select"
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
                <input
                  type="text"
                  className="cw-input"
                  placeholder="Keterangan (mis. Beli es batu 20 bag)"
                  value={expForm.description}
                  onChange={(e) => setExpForm({ ...expForm, description: e.target.value })}
                  required
                />
                <input
                  type="text"
                  inputMode="numeric"
                  className="cw-input cw-pos-tabular"
                  placeholder="Nominal (Rp)"
                  value={expForm.amount}
                  onChange={(e) => setExpForm({ ...expForm, amount: e.target.value.replace(/\D/g, '') })}
                  required
                />
                <button type="submit" className="cw-btn">
                  <IconPlus size={16} /> Catat
                </button>
              </div>
            </form>

            <div className="cw-pos-table-wrap">
              <table className="cw-pos-table">
                <thead>
                  <tr>
                    <th scope="col">Tanggal</th>
                    <th scope="col">Kategori</th>
                    <th scope="col">Keterangan</th>
                    <th scope="col">Dicatat Oleh</th>
                    <th scope="col">Nominal</th>
                    {canDeleteExpense && <th scope="col">Hapus</th>}
                  </tr>
                </thead>
                <tbody>
                  {expenses.length === 0 ? (
                    <tr>
                      <td colSpan={canDeleteExpense ? 6 : 5} className="cw-pos-muted">
                        Belum ada catatan biaya operasional.
                      </td>
                    </tr>
                  ) : (
                    expenses.map((ex) => (
                      <tr key={ex.id}>
                        <td className="cw-pos-tabular">{String(ex.expense_date).slice(0, 10)}</td>
                        <td>
                          <span className="cw-pos-badge cw-pos-badge--edc">{ex.category}</span>
                        </td>
                        <td>{ex.description}</td>
                        <td className="cw-pos-muted">{ex.actor_name || '-'}</td>
                        <td className="cw-pos-tabular">
                          <strong>{formatIDR(ex.amount)}</strong>
                        </td>
                        {canDeleteExpense && (
                          <td>
                            <button
                              type="button"
                              className="cw-pos-icon-del"
                              aria-label="Hapus biaya"
                              onClick={async () => {
                                await posApi.deleteExpense(ex.id);
                                loadAll();
                              }}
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
        )}
      </div>
    </Wrapper>
  );
}

export function PosProfitView({ embedded = false }) {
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
    await posApi.createExpense({
      ...expForm,
      outletSlug: outlet === 'all' ? expForm.outletSlug : outlet,
      amount: Number(String(expForm.amount).replace(/\D/g, '')),
    });
    setExpForm((prev) => ({ ...prev, description: '', amount: '' }));
    setDemoMode(false);
    loadReport();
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
                              await posApi.deleteExpense(ex.id);
                              loadReport();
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
      setForm({ username: '', displayName: '', role: 'kasir', outletSlug: 'blok-m', pin: '' });
      setMsg('Akun staf baru berhasil ditambahkan.');
      loadUsers();
    } catch (err) {
      setMsg(err.message);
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

          <div className="cw-pos-table-wrap">
            <table className="cw-pos-table">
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
                            await posApi.updateUser(u.id, { outletSlug: e.target.value });
                            loadUsers();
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
                            await posApi.updateUser(u.id, { active: !u.active });
                            loadUsers();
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
      setFeedback(`Shift ${OUTLET_LABELS[selectedOutlet]} berhasil dibuka.`);
      await loadShifts();
      onShiftChanged?.();
    } catch (err) {
      setError(err.message || 'Gagal membuka shift.');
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
      setFeedback(cashType === 'in' ? `Kas masuk ${formatIDR(amt)} dicatat.` : `Kas keluar ${formatIDR(amt)} dicatat.`);
      await loadShifts();
      onShiftChanged?.();
    } catch (err) {
      setError(err.message || 'Gagal mencatat mutasi kas.');
    } finally {
      setBusy(false);
    }
  };

  const handleCloseShift = async (e) => {
    e.preventDefault();
    if (!currentShift || busy) return;
    const actual = Number(closingCash.replace(/\D/g, '')) || 0;
    if (!window.confirm(`Tutup shift dengan uang fisik ${formatIDR(actual)}?`)) return;
    setError('');
    setBusy(true);
    try {
      const { shift } = await posApi.closeShift(currentShift.id, {
        closingCash: actual,
        notes: closeNotes.trim(),
      });
      setCloseNotes('');
      setClosingCash('');
      setFeedback(
        `Shift #${shift.id} ditutup. Selisih kas: ${shift.cashDiff === 0 ? 'Pas (Rp 0)' : formatIDR(shift.cashDiff)}`
      );
      await loadShifts();
      onShiftChanged?.();
    } catch (err) {
      setError(err.message || 'Gagal menutup shift.');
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
  const [type, setType] = useState('voided');
  const [reason, setReason] = useState('Salah Input Menu');
  const [managerPin, setManagerPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (order && !dlg.open) {
      setType('voided');
      setReason('Salah Input Menu');
      setManagerPin('');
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
      await posApi.voidOrder(order.id, {
        type,
        reason: reason.trim(),
        managerPin: userRole === 'kasir' ? managerPin.trim() : undefined,
      });
      onSuccess?.(order, type);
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

          {userRole === 'kasir' ? (
            <label className="cw-field">
              <span className="cw-field__label">PIN Otorisasi Owner / Kepala Cafe *</span>
              <input
                type="password"
                inputMode="numeric"
                className="cw-input cw-pos-tabular"
                placeholder="Masukkan PIN Owner atau Kepala Cafe..."
                value={managerPin}
                onChange={(e) => setManagerPin(e.target.value.replace(/\D/g, ''))}
                maxLength={6}
                required
              />
            </label>
          ) : (
            <p className="cw-pos-muted" style={{ margin: 0 }}>
              Otorisasi langsung sebagai <strong>{ROLE_LABELS[userRole] || userRole}</strong>. Stok porsi akan dikembalikan otomatis.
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
              {busy ? 'Memproses...' : type === 'refunded' ? 'Konfirmasi Refund' : 'Konfirmasi Void'}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
