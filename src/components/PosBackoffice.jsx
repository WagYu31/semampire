import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  IconCheck,
  IconChevronLeft,
  IconClose,
  IconDownload,
  IconPlus,
  IconSearch,
  IconTrash,
} from './Icons';
import { PwaInstallButton } from './PwaInstallButton';
import { buildDemoBiReport, PowerBiDashboardSection } from './PosAnalyticsCharts';
import { siteConfig } from '../data/site';
import { downloadCsv, OUTLET_LABELS, OUTLETS } from '../utils/modifiers';
import { formatIDR } from '../utils/pos';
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

  const handleCreateIngredient = async (e) => {
    e.preventDefault();
    try {
      await posApi.createIngredient(newIng);
      setNewIng({ name: '', category: 'Bahan Baku', unit: 'gram', stockQty: '', minStock: '', unitCost: '' });
      setFeedback('Bahan baku baru berhasil ditambahkan.');
      loadAll();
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
  const [range, setRange] = useState('7d');
  const [outlet, setOutlet] = useState('all');
  const [demoMode, setDemoMode] = useState(false);
  const [report, setReport] = useState(null);
  const [expenses, setExpenses] = useState([]);
  const [expForm, setExpForm] = useState({
    outletSlug: 'blok-m',
    category: 'Listrik & Air',
    description: '',
    amount: '',
    expenseDate: new Date().toISOString().slice(0, 10),
  });
  const [loading, setLoading] = useState(true);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const [rep, exp] = await Promise.all([
        posApi.getProfitReport(range, outlet),
        posApi.getExpenses(outlet),
      ]);
      setReport(rep);
      setExpenses(exp.expenses || []);
    } finally {
      setLoading(false);
    }
  }, [range, outlet]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  const activeReport = useMemo(
    () => (demoMode ? buildDemoBiReport(range, outlet) : report),
    [demoMode, range, outlet, report]
  );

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
      ['Periode', range],
      ['Sumber Data', demoMode ? 'Preview Simulasi BI' : 'Database Live PostgreSQL'],
      ['Outlet', outlet === 'all' ? 'Semua Cabang' : OUTLET_LABELS[outlet] || outlet],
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
        <div className="cw-pos-subpage__head">
          <div>
            {embedded && <p className="sm-adm-eyebrow">Semampire Executive BI · Power BI Analytics</p>}
            <h1>Dashboard Penjualan, Laba &amp; Rugi (Owner)</h1>
            <p>
              Grafik interaktif omzet, keuntungan vs kerugian harian, waterfall P&amp;L, jam ramai, dan perbandingan Blok M vs Wisma Subud.
            </p>
          </div>

          <div className="cw-pos-head-actions">
            <div className="cw-pos-history-filters" role="group" aria-label="Filter outlet">
              {[
                { id: 'all', label: 'Semua Cabang' },
                ...OUTLETS.map((o) => ({ id: o.slug, label: o.short })),
              ].map((o) => (
                <button
                  key={o.id}
                  type="button"
                  className="cw-pos-cat-btn"
                  aria-pressed={outlet === o.id}
                  onClick={() => setOutlet(o.id)}
                >
                  {o.label}
                </button>
              ))}
            </div>

            <div className="cw-pos-history-filters" role="group" aria-label="Rentang waktu laporan">
              {[
                { id: 'today', label: 'Hari Ini' },
                { id: '7d', label: '7 Hari' },
                { id: '30d', label: '30 Hari' },
                { id: 'all', label: 'Semua' },
              ].map((r) => (
                <button
                  key={r.id}
                  type="button"
                  className="cw-pos-cat-btn"
                  aria-pressed={range === r.id}
                  onClick={() => setRange(r.id)}
                >
                  {r.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className={`cw-pos-table-btn${demoMode ? ' sm-bi-demo-active' : ''}`}
              aria-pressed={demoMode}
              onClick={() => setDemoMode((v) => !v)}
            >
              {demoMode ? 'Mode Simulasi Aktif · Kembali ke Data Live' : 'Preview Simulasi BI'}
            </button>

            <button
              type="button"
              className="cw-pos-table-btn"
              disabled={!activeReport}
              onClick={handleExportProfitCsv}
            >
              <IconDownload size={14} /> Export CSV
            </button>
          </div>
        </div>

        {demoMode ? (
          <div className="sm-bi-banner sm-bi-banner--demo" role="status">
            <span>
              <strong>Mode Preview Simulasi BI</strong> — Menampilkan contoh data 14 hari Blok M &amp; Wisma Subud (termasuk hari rugi/beban tinggi) untuk eksplorasi grafik. Database asli Anda tetap 100% bersih.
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
                Belum ada transaksi lunas pada periode ini di database. Buat transaksi di <strong>/kasir</strong> atau aktifkan simulasi untuk melihat tampilan penuh grafik Power BI.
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
            <PowerBiDashboardSection report={activeReport} />

            <div className="cw-pos-profit-split">
              <div className="cw-pos-panel-card">
                <h2 className="cw-pos-panel-card__title">Rincian Laporan Laba Rugi (P&amp;L)</h2>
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

              <div className="cw-pos-panel-card">
                <h2 className="cw-pos-panel-card__title">Top Menu Penyumbang Laba Tertinggi</h2>
                {activeReport.topMenus.length === 0 ? (
                  <p className="cw-pos-muted">Belum ada transaksi lunas pada periode ini.</p>
                ) : (
                  <div className="cw-pos-table-wrap">
                    <table className="cw-pos-table">
                      <thead>
                        <tr>
                          <th scope="col">Menu</th>
                          <th scope="col">Terjual</th>
                          <th scope="col">Omzet</th>
                          <th scope="col">Laba Kotor</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeReport.topMenus.map((m) => (
                          <tr key={m.name}>
                            <td>
                              <strong>{m.name}</strong>
                            </td>
                            <td className="cw-pos-tabular">{m.qtySold}</td>
                            <td className="cw-pos-tabular">{formatIDR(m.revenue)}</td>
                            <td className="cw-pos-tabular">
                              <strong>{formatIDR(m.grossProfit)}</strong>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>

            <form className="cw-pos-panel-card" onSubmit={handleAddExpense}>
              <h2 className="cw-pos-panel-card__title">Tambah Biaya Operasional (Pengurang Laba Bersih)</h2>
              <div className="cw-pos-form-row">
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
                  <option value="Listrik & Air">Listrik &amp; Air</option>
                  <option value="Gaji">Gaji Staf</option>
                  <option value="Sewa">Sewa Tempat</option>
                  <option value="Bahan & Kemasan">Bahan &amp; Kemasan</option>
                  <option value="Marketing">Marketing</option>
                  <option value="Lainnya">Lainnya</option>
                </select>
                <input
                  type="text"
                  className="cw-input"
                  placeholder="Keterangan biaya..."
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
                  <IconPlus size={16} /> Simpan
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

export function PosShiftView({ outletSlug = 'blok-m', lockedOutlet = false, embedded = false, onShiftChanged }) {
  const [selectedOutlet, setSelectedOutlet] = useState(outletSlug);
  const [currentShift, setCurrentShift] = useState(null);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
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

  const handleOpenShift = async (e) => {
    e.preventDefault();
    setError('');
    try {
      await posApi.openShift({
        outletSlug: selectedOutlet,
        openingCash: Number(openingCash.replace(/\D/g, '')) || 0,
        notes: openNotes,
      });
      setOpenNotes('');
      setFeedback(`Shift ${OUTLET_LABELS[selectedOutlet]} dibuka.`);
      await loadShifts();
      onShiftChanged?.();
    } catch (err) {
      setError(err.message || 'Gagal membuka shift.');
    }
  };

  const handleRecordCash = async (e) => {
    e.preventDefault();
    if (!currentShift) return;
    setError('');
    try {
      await posApi.recordShiftCash(currentShift.id, {
        type: cashType,
        amount: Number(cashAmount.replace(/\D/g, '')) || 0,
        note: cashNote,
      });
      setCashAmount('');
      setCashNote('');
      setFeedback(cashType === 'in' ? 'Kas masuk dicatat.' : 'Kas keluar dicatat.');
      await loadShifts();
      onShiftChanged?.();
    } catch (err) {
      setError(err.message || 'Gagal mencatat mutasi kas.');
    }
  };

  const handleCloseShift = async (e) => {
    e.preventDefault();
    if (!currentShift) return;
    const actual = Number(closingCash.replace(/\D/g, '')) || 0;
    if (!window.confirm(`Tutup shift dengan uang fisik ${formatIDR(actual)}?`)) return;
    setError('');
    try {
      const { shift } = await posApi.closeShift(currentShift.id, {
        closingCash: actual,
        notes: closeNotes,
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

  const closingNum = Number(closingCash.replace(/\D/g, '')) || 0;
  const previewDiff = currentShift ? closingNum - currentShift.expectedCash : 0;
  const Wrapper = embedded ? 'section' : 'main';

  return (
    <Wrapper className={`cw-pos-subpage${embedded ? ' cw-pos-subpage--embedded' : ''}`}>
      <div className="cw-pos-subpage__inner">
        <div className="cw-pos-subpage__head">
          <div>
            {embedded && <p className="sm-adm-eyebrow">Kontrol Laci &amp; Serah Terima Kasir</p>}
            <h1>Shift Kasir &amp; Cash Drawer</h1>
            <p>
              Catat modal awal laci, kas masuk/keluar, dan cek otomatis selisih uang tunai saat tutup shift (seperti Moka POS).
            </p>
          </div>
          <div className="cw-pos-head-actions">
            {lockedOutlet ? (
              <span className="cw-pos-badge cw-pos-badge--qris">
                Cabang {OUTLET_LABELS[selectedOutlet] || selectedOutlet}
              </span>
            ) : (
              <div className="cw-pos-history-filters" role="group" aria-label="Pilih cabang shift">
                {OUTLETS.map((o) => (
                  <button
                    key={o.slug}
                    type="button"
                    className="cw-pos-cat-btn"
                    aria-pressed={selectedOutlet === o.slug}
                    onClick={() => setSelectedOutlet(o.slug)}
                  >
                    {o.short}
                  </button>
                ))}
              </div>
            )}
            {history.length > 0 && (
              <button type="button" className="cw-pos-table-btn" onClick={handleExportShiftCsv}>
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
              <form className="cw-pos-panel-card" onSubmit={handleOpenShift}>
                <h2 className="cw-pos-panel-card__title">
                  Buka Shift Baru · {OUTLET_LABELS[selectedOutlet]}
                </h2>
                <p className="cw-pos-muted" style={{ margin: '0 0 12px' }}>
                  Belum ada shift aktif di cabang ini. Masukkan uang modal kembalian di laci kasir untuk memulai shift.
                </p>
                <div className="cw-pos-form-row">
                  <input
                    type="text"
                    inputMode="numeric"
                    className="cw-input cw-pos-tabular"
                    placeholder="Modal awal laci (Rp)"
                    value={openingCash}
                    onChange={(e) => setOpeningCash(e.target.value.replace(/\D/g, ''))}
                    required
                  />
                  <input
                    type="text"
                    className="cw-input"
                    placeholder="Catatan shift (mis. Shift Pagi)"
                    value={openNotes}
                    onChange={(e) => setOpenNotes(e.target.value)}
                  />
                  <button type="submit" className="cw-btn">
                    <IconCheck size={16} /> Buka Shift Sekarang
                  </button>
                </div>
              </form>
            ) : (
              <>
                <div className="cw-pos-kpis">
                  <div className="cw-pos-kpi">
                    <span>Modal Awal Laci</span>
                    <strong>{formatIDR(currentShift.openingCash)}</strong>
                    <small className="cw-pos-muted">
                      Dibuka {formatShiftTime(currentShift.openedAt)} · {currentShift.cashierName}
                    </small>
                  </div>
                  <div className="cw-pos-kpi">
                    <span>Penjualan Tunai</span>
                    <strong>{formatIDR(currentShift.cashSales)}</strong>
                    <small className="cw-pos-muted">
                      QRIS {formatIDR(currentShift.qrisSales)} · EDC {formatIDR(currentShift.edcSales)}
                    </small>
                  </div>
                  <div className="cw-pos-kpi">
                    <span>Mutasi Kas Laci</span>
                    <strong>{formatIDR(currentShift.cashIn - currentShift.cashOut)}</strong>
                    <small className="cw-pos-muted">
                      Masuk {formatIDR(currentShift.cashIn)} · Keluar {formatIDR(currentShift.cashOut)}
                    </small>
                  </div>
                  <div className="cw-pos-kpi cw-pos-kpi--navy">
                    <span>Estimasi Uang di Laci</span>
                    <strong>{formatIDR(currentShift.expectedCash)}</strong>
                    <small>
                      {currentShift.totalOrders} transaksi
                      {currentShift.voidCount > 0 ? ` · ${currentShift.voidCount} void` : ''}
                    </small>
                  </div>
                </div>

                <div className="cw-pos-profit-split">
                  <form className="cw-pos-panel-card" onSubmit={handleRecordCash}>
                    <h2 className="cw-pos-panel-card__title">Catat Kas Masuk / Kas Keluar</h2>
                    <div className="cw-pos-form-row">
                      <select
                        className="cw-select"
                        value={cashType}
                        onChange={(e) => setCashType(e.target.value)}
                      >
                        <option value="out">Kas Keluar (Belanja / Setor)</option>
                        <option value="in">Kas Masuk (Tambah Kembalian)</option>
                      </select>
                      <input
                        type="text"
                        inputMode="numeric"
                        className="cw-input cw-pos-tabular"
                        placeholder="Nominal (Rp)"
                        value={cashAmount}
                        onChange={(e) => setCashAmount(e.target.value.replace(/\D/g, ''))}
                        required
                      />
                      <input
                        type="text"
                        className="cw-input"
                        placeholder="Keterangan (mis. Beli es batu 2 bag)"
                        value={cashNote}
                        onChange={(e) => setCashNote(e.target.value)}
                        required
                      />
                      <button type="submit" className="cw-btn">
                        <IconPlus size={15} /> Catat
                      </button>
                    </div>

                    {currentShift.events?.length > 0 && (
                      <ul className="cw-pos-shift-events" role="list">
                        {currentShift.events.map((ev) => (
                          <li key={ev.id}>
                            <span className={`cw-pos-status-pill ${ev.type === 'in' ? 'cw-pos-status-pill--completed' : 'cw-pos-status-pill--new'}`}>
                              {ev.type === 'in' ? 'Kas Masuk' : 'Kas Keluar'}
                            </span>
                            <strong>{formatIDR(ev.amount)}</strong>
                            <span>{ev.note}</span>
                            <small className="cw-pos-muted">{formatShiftTime(ev.created_at)}</small>
                          </li>
                        ))}
                      </ul>
                    )}
                  </form>

                  <form className="cw-pos-panel-card" onSubmit={handleCloseShift}>
                    <h2 className="cw-pos-panel-card__title">Tutup Shift &amp; Hitung Uang Fisik</h2>
                    <div className="cw-pos-stack-sm">
                      <label className="cw-field">
                        <span className="cw-field__label">Uang Tunai Fisik di Laci (Rp)</span>
                        <input
                          type="text"
                          inputMode="numeric"
                          className="cw-input cw-pos-tabular"
                          placeholder={String(currentShift.expectedCash)}
                          value={closingCash}
                          onChange={(e) => setClosingCash(e.target.value.replace(/\D/g, ''))}
                          required
                        />
                      </label>
                      <div
                        className={`cw-pos-change-box${previewDiff < 0 ? ' cw-pos-change-box--short' : ''}`}
                      >
                        <span>
                          {previewDiff === 0
                            ? 'Selisih Kas: PAS'
                            : previewDiff > 0
                              ? 'Selisih Kas: LEBIH'
                              : 'Selisih Kas: KURANG'}
                        </span>
                        <strong>{formatIDR(previewDiff)}</strong>
                      </div>
                      <input
                        type="text"
                        className="cw-input"
                        placeholder="Catatan tutup shift (opsional)"
                        value={closeNotes}
                        onChange={(e) => setCloseNotes(e.target.value)}
                      />
                      <button type="submit" className="cw-pos-btn-primary">
                        <IconCheck size={16} /> Tutup Shift &amp; Simpan Rekap
                      </button>
                    </div>
                  </form>
                </div>
              </>
            )}

            <div className="cw-pos-panel-card">
              <h2 className="cw-pos-panel-card__title">Riwayat Shift Kasir</h2>
              {history.length === 0 ? (
                <p className="cw-pos-muted">Belum ada riwayat shift tercatat.</p>
              ) : (
                <div className="cw-pos-table-wrap">
                  <table className="cw-pos-table">
                    <thead>
                      <tr>
                        <th scope="col">Shift / Cabang</th>
                        <th scope="col">Kasir</th>
                        <th scope="col">Waktu</th>
                        <th scope="col">Total Omzet</th>
                        <th scope="col">Estimasi Kas</th>
                        <th scope="col">Fisik / Selisih</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {history.map((s) => (
                        <tr key={s.id}>
                          <td>
                            <strong>#{s.id}</strong> · {OUTLET_LABELS[s.outletSlug] || s.outletSlug}
                          </td>
                          <td>{s.cashierName}</td>
                          <td className="cw-pos-tabular">
                            {formatShiftTime(s.openedAt)}
                            {s.closedAt ? ` – ${formatShiftTime(s.closedAt)}` : ''}
                          </td>
                          <td className="cw-pos-tabular">
                            <strong>{formatIDR(s.totalSales)}</strong>
                          </td>
                          <td className="cw-pos-tabular">{formatIDR(s.expectedCash)}</td>
                          <td className="cw-pos-tabular">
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
