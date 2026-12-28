import { Component, lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { UiFeedbackProvider } from './components/UiFeedback';

const CHUNK_RELOAD_KEY = 'sm_chunk_reload_at';

function triggerFreshReload() {
  if (typeof window === 'undefined') return false;
  try {
    const last = Number(sessionStorage.getItem(CHUNK_RELOAD_KEY) || 0);
    if (Date.now() - last < 15000) return false;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    // ignore storage errors
  }
  const doReload = () => window.location.reload();
  if ('caches' in window) {
    caches
      .keys()
      .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
      .finally(doReload);
  } else {
    doReload();
  }
  return true;
}

function lazyWithRetry(importer) {
  return lazy(() =>
    importer().catch((err) => {
      if (triggerFreshReload()) {
        return new Promise(() => {});
      }
      throw err;
    })
  );
}

class AppErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  handleHardReload = () => {
    try {
      sessionStorage.removeItem(CHUNK_RELOAD_KEY);
    } catch {
      // ignore
    }
    const doReload = () => window.location.reload();
    if (typeof window !== 'undefined' && 'caches' in window) {
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((k) => caches.delete(k))))
        .finally(doReload);
    } else {
      doReload();
    }
  };

  render() {
    if (!this.state.error) return this.props.children;
    const isChunkErr = /dynamically imported module|chunk|preload|loading css/i.test(
      String(this.state.error?.message || '')
    );
    return (
      <div
        style={{
          minBlockSize: '100dvh',
          display: 'grid',
          placeItems: 'center',
          padding: '24px',
          background: '#f5f5f7',
          color: '#111114',
          fontFamily: 'system-ui, -apple-system, sans-serif',
        }}
        role="alert"
      >
        <div
          style={{
            maxInlineSize: '400px',
            width: '100%',
            background: '#ffffff',
            borderRadius: '20px',
            padding: '28px 24px',
            border: '1px solid rgba(17,17,20,0.08)',
            boxShadow: '0 20px 50px -15px rgba(17,17,20,0.14)',
            textAlign: 'center',
          }}
        >
          <h1 style={{ margin: '0 0 8px', fontSize: '1.15rem', fontWeight: 700 }}>
            {isChunkErr ? 'Versi Baru Tersedia' : 'Gagal Memuat Halaman'}
          </h1>
          <p style={{ margin: '0 0 20px', fontSize: '0.88rem', color: '#6e6e73', lineHeight: 1.5 }}>
            {isChunkErr
              ? 'Aplikasi baru saja diperbarui. Muat ulang untuk membuka versi terbaru Semampire POS.'
              : 'Terjadi gangguan sementara saat memuat tampilan. Klik tombol di bawah untuk memuat ulang.'}
          </p>
          <button
            type="button"
            onClick={this.handleHardReload}
            style={{
              width: '100%',
              minBlockSize: '46px',
              borderRadius: '12px',
              border: 0,
              background: '#111114',
              color: '#ffffff',
              fontSize: '0.92rem',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Muat Ulang Sekarang
          </button>
        </div>
      </div>
    );
  }
}

// Route-level code splitting: /order loads ONLY the lightweight customer ordering app
// (zero Three.js, zero Framer Motion, zero Admin Studio, zero Kasir Power BI charts)
const TableOrderPage = lazyWithRetry(() =>
  import('./pages/TableOrderPage').then((m) => ({ default: m.TableOrderPage }))
);
const KasirPage = lazyWithRetry(() =>
  import('./pages/KasirPage').then((m) => ({ default: m.KasirPage }))
);
const AdminApp = lazyWithRetry(async () => {
  const [{ AdminPage }, { CmsProvider }, { MotionConfig }] = await Promise.all([
    import('./pages/AdminPage'),
    import('./context/CmsContext'),
    import('framer-motion'),
  ]);
  return {
    default: function AdminShell() {
      return (
        <MotionConfig reducedMotion="user">
          <CmsProvider>
            <AdminPage />
          </CmsProvider>
        </MotionConfig>
      );
    },
  };
});
const WebsiteShell = lazyWithRetry(() => import('./WebsiteShell'));

function RouteLoader({ label = 'Memuat Semampire...' }) {
  return (
    <div
      style={{
        minBlockSize: '100dvh',
        display: 'grid',
        placeItems: 'center',
        background: '#09090b',
        color: '#f5f3ef',
        fontFamily: 'system-ui, sans-serif',
        fontSize: '0.9rem',
        fontWeight: 600,
        letterSpacing: '0.02em',
      }}
      role="status"
      aria-live="polite"
    >
      {label}
    </div>
  );
}

function RootRouter() {
  const location = useLocation();
  const path = location.pathname;

  if (path.startsWith('/order')) {
    return (
      <Suspense fallback={<RouteLoader label="Membuka menu Semampire..." />}>
        <Routes>
          <Route path="/order" element={<TableOrderPage />} />
          <Route path="/order/*" element={<TableOrderPage />} />
        </Routes>
      </Suspense>
    );
  }

  if (path.startsWith('/kasir')) {
    return (
      <Suspense fallback={<RouteLoader label="Membuka Semampire POS..." />}>
        <Routes>
          <Route path="/kasir" element={<KasirPage />} />
          <Route path="/kasir/*" element={<KasirPage />} />
        </Routes>
      </Suspense>
    );
  }

  if (path.startsWith('/admin')) {
    return (
      <Suspense fallback={<RouteLoader label="Membuka Admin Studio..." />}>
        <Routes>
          <Route path="/admin" element={<AdminApp />} />
          <Route path="/admin/*" element={<AdminApp />} />
        </Routes>
      </Suspense>
    );
  }

  return (
    <Suspense fallback={<RouteLoader />}>
      <WebsiteShell />
    </Suspense>
  );
}

export default function App() {
  return (
    <AppErrorBoundary>
      <BrowserRouter>
        <UiFeedbackProvider>
          <RootRouter />
        </UiFeedbackProvider>
      </BrowserRouter>
    </AppErrorBoundary>
  );
}
