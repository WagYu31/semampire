import { lazy, Suspense } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { Route, Routes, useLocation } from 'react-router-dom';
import { Layout } from './components/Layout';
import { PageTransition } from './components/MotionPrimitives';
import { CmsProvider } from './context/CmsContext';

const HomePage = lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })));
const AboutPage = lazy(() => import('./pages/AboutPage').then((m) => ({ default: m.AboutPage })));
const ContactPage = lazy(() => import('./pages/ContactPage').then((m) => ({ default: m.ContactPage })));
const PrivacyPage = lazy(() => import('./pages/PrivacyPage').then((m) => ({ default: m.PrivacyPage })));
const FaqPage = lazy(() => import('./pages/FaqPage').then((m) => ({ default: m.FaqPage })));
const SearchPage = lazy(() => import('./pages/SearchPage').then((m) => ({ default: m.SearchPage })));
const MenuPage = lazy(() => import('./pages/MenuPage').then((m) => ({ default: m.MenuPage })));
const ProductDetailPage = lazy(() =>
  import('./pages/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage }))
);
const ArchivePage = lazy(() => import('./pages/ArchivePage').then((m) => ({ default: m.ArchivePage })));
const PostDetailPage = lazy(() =>
  import('./pages/PostDetailPage').then((m) => ({ default: m.PostDetailPage }))
);
const PromotionListPage = lazy(() =>
  import('./pages/PromotionPage').then((m) => ({ default: m.PromotionListPage }))
);
const PromotionDetailPage = lazy(() =>
  import('./pages/PromotionPage').then((m) => ({ default: m.PromotionDetailPage }))
);
const BrandsPage = lazy(() => import('./pages/UtilityPages').then((m) => ({ default: m.BrandsPage })));
const CartPage = lazy(() => import('./pages/UtilityPages').then((m) => ({ default: m.CartPage })));
const CheckoutPage = lazy(() => import('./pages/UtilityPages').then((m) => ({ default: m.CheckoutPage })));
const MaintenancePage = lazy(() =>
  import('./pages/UtilityPages').then((m) => ({ default: m.MaintenancePage }))
);
const MyAccountPage = lazy(() =>
  import('./pages/UtilityPages').then((m) => ({ default: m.MyAccountPage }))
);
const OrderTrackingPage = lazy(() =>
  import('./pages/UtilityPages').then((m) => ({ default: m.OrderTrackingPage }))
);
const WishlistPage = lazy(() => import('./pages/UtilityPages').then((m) => ({ default: m.WishlistPage })));

function AnimatedWebsiteRoutes() {
  const location = useLocation();
  const transitionKey =
    location.pathname.startsWith('/our-menu') || location.pathname.startsWith('/product-category/')
      ? 'menu-catalog'
      : location.pathname;

  return (
    <AnimatePresence mode="wait">
      <PageTransition key={transitionKey} routeKey={transitionKey}>
        <Suspense fallback={<div style={{ minBlockSize: '60vh' }} aria-busy="true" />}>
          <Routes location={location}>
            <Route path="/" element={<HomePage />} />
            <Route path="/home-1" element={<HomePage />} />
            <Route path="/home-2" element={<HomePage />} />
            <Route path="/home-3" element={<HomePage />} />
            <Route path="/home-4" element={<HomePage />} />
            <Route path="/about-us" element={<AboutPage />} />
            <Route path="/kontak" element={<ContactPage />} />
            <Route path="/privacy" element={<PrivacyPage />} />
            <Route path="/faq" element={<FaqPage />} />
            <Route path="/search" element={<SearchPage />} />

            <Route path="/our-menu" element={<MenuPage />} />
            <Route path="/our-menu/page/:page" element={<MenuPage />} />
            <Route path="/product-category/:catSlug" element={<MenuPage />} />
            <Route path="/product-category/:catSlug/page/:page" element={<MenuPage />} />
            <Route path="/shop/:slug" element={<ProductDetailPage />} />

            <Route path="/article" element={<ArchivePage mode="all-posts" />} />
            <Route path="/article/page/:page" element={<ArchivePage mode="all-posts" />} />
            <Route path="/category/:slug" element={<ArchivePage mode="category" />} />
            <Route path="/category/:slug/page/:page" element={<ArchivePage mode="category" />} />
            <Route path="/category/:slug/:childSlug" element={<ArchivePage mode="category" />} />
            <Route path="/category/:slug/:childSlug/page/:page" element={<ArchivePage mode="category" />} />
            <Route path="/tag/:slug" element={<ArchivePage mode="tag" />} />
            <Route path="/tag/:slug/page/:page" element={<ArchivePage mode="tag" />} />
            <Route path="/author/:slug" element={<ArchivePage mode="author" />} />
            <Route path="/author/:slug/page/:page" element={<ArchivePage mode="author" />} />

            <Route path="/promotion" element={<PromotionListPage />} />
            <Route path="/promotions/:catSlug" element={<PromotionListPage />} />
            <Route path="/promotion/:slug" element={<PromotionDetailPage />} />

            <Route path="/order-tracking" element={<OrderTrackingPage />} />
            <Route path="/cart" element={<CartPage />} />
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/wishlist" element={<WishlistPage />} />
            <Route path="/my-account" element={<MyAccountPage />} />
            <Route path="/brands-1" element={<BrandsPage />} />
            <Route path="/brands-2" element={<BrandsPage />} />
            <Route path="/maintenance-mode" element={<MaintenancePage />} />

            <Route path="/:slug" element={<PostDetailPage />} />
          </Routes>
        </Suspense>
      </PageTransition>
    </AnimatePresence>
  );
}

export default function WebsiteShell() {
  return (
    <MotionConfig reducedMotion="user">
      <CmsProvider>
        <Layout>
          <AnimatedWebsiteRoutes />
        </Layout>
      </CmsProvider>
    </MotionConfig>
  );
}
