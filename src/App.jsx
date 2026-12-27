import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes, useLocation } from 'react-router-dom';
import { UiFeedbackProvider } from './components/UiFeedback';

// Route-level code splitting: /order loads ONLY the lightweight customer ordering app
// (zero Three.js, zero Framer Motion, zero Admin Studio, zero Kasir Power BI charts)
const TableOrderPage = lazy(() =>
  import('./pages/TableOrderPage').then((m) => ({ default: m.TableOrderPage }))
);
const KasirPage = lazy(() => import('./pages/KasirPage').then((m) => ({ default: m.KasirPage })));
const AdminApp = lazy(async () => {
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
const WebsiteShell = lazy(() => import('./WebsiteShell'));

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
    <BrowserRouter>
      <UiFeedbackProvider>
        <RootRouter />
      </UiFeedbackProvider>
    </BrowserRouter>
  );
}
