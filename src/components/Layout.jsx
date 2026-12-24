import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { siteConfig } from '../data/site';
import { Footer } from './Footer';
import { Header } from './Header';
import { LightboxDialog } from './LightboxDialog';
import { SearchModal } from './SearchModal';

const LightboxContext = createContext({
  openLightbox: () => {},
});

export function useLightbox() {
  return useContext(LightboxContext);
}

export function usePageTitle(title) {
  useEffect(() => {
    document.title = title ? `${title} - ${siteConfig.name}` : siteConfig.name;
  }, [title]);
}

export function Layout({ children }) {
  const [searchOpen, setSearchOpen] = useState(false);
  const [lightbox, setLightbox] = useState({ items: [], index: -1 });
  const location = useLocation();

  const prevPathRef = useRef(location.pathname);

  useEffect(() => {
    const isMenuRoute = (p) => p.startsWith('/our-menu') || p.startsWith('/product-category/');
    const stayedInMenu = isMenuRoute(prevPathRef.current) && isMenuRoute(location.pathname);
    prevPathRef.current = location.pathname;
    if (!stayedInMenu) {
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }, [location.pathname, location.search]);

  // Global Cmd+K / Ctrl+K shortcut for quick site search
  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((open) => !open);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const openLightbox = useCallback((items, index = 0) => {
    setLightbox({ items, index });
  }, []);

  const closeLightbox = useCallback(() => {
    setLightbox({ items: [], index: -1 });
  }, []);

  return (
    <LightboxContext.Provider value={{ openLightbox }}>
      <div className="cw-app">
        <Header onOpenSearch={() => setSearchOpen(true)} />
        <main className="cw-main">{children}</main>
        <Footer />
        <SearchModal open={searchOpen} onClose={() => setSearchOpen(false)} />
        <LightboxDialog
          items={lightbox.items}
          index={lightbox.index}
          onClose={closeLightbox}
          onNavigate={(nextIndex) => setLightbox((prev) => ({ ...prev, index: nextIndex }))}
        />
      </div>
    </LightboxContext.Provider>
  );
}
