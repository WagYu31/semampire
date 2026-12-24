import { motion, useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { siteConfig } from '../data/site';
import { IconClose, IconMenu, IconQrCode, IconSearch } from './Icons';
import { ScrollProgressBar } from './MotionPrimitives';

function MobileNavItem({ item, className, activeClass, onNavigate }) {
  if (item.external) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        className={className}
        onClick={onNavigate}
      >
        {item.label}
      </a>
    );
  }
  return (
    <NavLink
      to={item.to}
      end={item.to === '/'}
      className={({ isActive }) => `${className}${isActive ? ` ${activeClass}` : ''}`}
      onClick={onNavigate}
    >
      {item.label}
    </NavLink>
  );
}

export function Header({ onOpenSearch }) {
  const [scrolled, setScrolled] = useState(false);
  const [hoveredPath, setHoveredPath] = useState(null);
  const [drawerExpanded, setDrawerExpanded] = useState(false);
  const drawerRef = useRef(null);
  const scrollerRef = useRef(null);
  const sheetRef = useRef(null);
  const location = useLocation();
  const prefersReduced = useReducedMotion();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 28);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const closeDrawer = useCallback(() => {
    const scroller = scrollerRef.current;
    const drawer = drawerRef.current;
    if (!drawer?.open) return;
    if (scroller) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'auto' });
    } else {
      drawer.close();
      setDrawerExpanded(false);
    }
  }, []);

  const openDrawer = useCallback(async () => {
    const drawer = drawerRef.current;
    const scroller = scrollerRef.current;
    if (!drawer || !scroller) return;
    drawer.showModal();
    if (!CSS.supports('scroll-initial-target', 'nearest')) {
      scroller.scrollTo({ left: scroller.offsetWidth, behavior: 'instant' });
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    }
    scroller.scrollTo({ left: 0, behavior: 'auto' });
  }, []);

  useEffect(() => {
    const drawer = drawerRef.current;
    const sheet = sheetRef.current;
    const scroller = scrollerRef.current;
    if (!drawer || !sheet || !scroller) return;

    const visibleThreshold = Math.min(0.05, 1 / Math.max(window.innerWidth, 320));
    const observer = new IntersectionObserver(
      (entries) => {
        const entry = entries.at(-1);
        if (!entry) return;
        if (entry.intersectionRatio < visibleThreshold && drawer.open) {
          drawer.close();
          setDrawerExpanded(false);
        } else if (entry.intersectionRatio >= 0.99) {
          setDrawerExpanded(true);
        }
      },
      { root: drawer, threshold: [visibleThreshold, 1] }
    );
    observer.observe(sheet);

    let removeScroll = null;
    if (!CSS.supports('animation-timeline: scroll()')) {
      const onScroll = () => {
        const ratio = Math.max(
          0,
          Math.min(1, 1 - scroller.scrollLeft / Math.max(sheet.offsetWidth, 1))
        );
        drawer.style.setProperty('--drawer-backdrop', String(ratio));
      };
      scroller.addEventListener('scroll', onScroll, { passive: true });
      removeScroll = () => scroller.removeEventListener('scroll', onScroll);
    }

    return () => {
      observer.disconnect();
      if (removeScroll) removeScroll();
    };
  }, []);

  useEffect(() => {
    if (drawerRef.current?.open) {
      drawerRef.current.close();
      setDrawerExpanded(false);
    }
  }, [location.pathname]);

  const primaryLinks = [
    ...siteConfig.navLeft,
    ...siteConfig.navRight.filter((item) => !item.accent),
  ];
  const ctaItem = siteConfig.navRight.find((item) => item.accent);

  const isRouteActive = (to) => {
    if (to === '/') return location.pathname === '/';
    return location.pathname === to || location.pathname.startsWith(`${to}/`);
  };

  return (
    <>
      <header className={`cw-header sm-header-dark${scrolled ? ' sm-header-dark--floating' : ''}`}>
        <div className="sm-header-shell">
          {/* Mobile Bar */}
          <div className="cw-header__mobile sm-header-mobile">
            <button
              type="button"
              className="sm-icon-orb"
              aria-label="Menu"
              aria-expanded={drawerExpanded}
              aria-controls="cw-mobile-drawer"
              onClick={openDrawer}
            >
              <IconMenu />
            </button>

            <Link to="/" className="sm-brand-sticker" aria-label={siteConfig.name}>
              <img
                src={siteConfig.logoWide}
                alt="Semampire"
                width="136"
                height="35"
                className="sm-brand-sticker__img sm-brand-sticker__img--mobile"
              />
            </Link>

            <button
              type="button"
              className="sm-icon-orb"
              aria-label="Cari menu atau lokasi"
              onClick={onOpenSearch}
            >
              <IconSearch />
            </button>
          </div>

          {/* Desktop 3-Zone Floating Glass Island */}
          <div className="cw-header__desktop sm-header-desktop">
            {/* Left: Official Semampire Sticker + Subtle Jaksel Live Chip */}
            <div className="sm-nav-brand-group">
              <Link to="/" className="sm-brand-sticker" aria-label={siteConfig.name}>
                <img
                  src={siteConfig.logoWide}
                  alt="Semampire"
                  width="156"
                  height="40"
                  className="sm-brand-sticker__img"
                />
              </Link>
              <span className="sm-nav-loc-chip" aria-hidden="true">
                <span className="sm-nav-loc-chip__dot" />
                <span>Blok M · Subud</span>
              </span>
            </div>

            {/* Center: 21st.dev Glass Pill Rail with Framer Motion Spring Indicator */}
            <nav
              className="sm-nav-rail"
              aria-label="Navigasi utama"
              onMouseLeave={() => setHoveredPath(null)}
            >
              <ul className="sm-nav-rail__list">
                {primaryLinks.map((item) => {
                  const active = isRouteActive(item.to);
                  const hovered = hoveredPath === item.to;
                  return (
                    <li key={item.label} className="sm-nav-rail__item">
                      <NavLink
                        to={item.to}
                        end={item.to === '/'}
                        className={`sm-nav-rail__link${active ? ' sm-nav-rail__link--active' : ''}`}
                        onMouseEnter={() => setHoveredPath(item.to)}
                        onFocus={() => setHoveredPath(item.to)}
                        onBlur={() => setHoveredPath(null)}
                      >
                        {hovered && !active && !prefersReduced && (
                          <motion.span
                            layoutId="smNavHoverPill"
                            className="sm-nav-rail__hover-bg"
                            transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                          />
                        )}
                        {active && (
                          <motion.span
                            layoutId={prefersReduced ? undefined : 'smNavActivePill'}
                            className="sm-nav-rail__active-bg"
                            transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                          />
                        )}
                        <span className="sm-nav-rail__text">{item.label}</span>
                      </NavLink>
                    </li>
                  );
                })}
              </ul>
            </nav>

            {/* Right: Command Search Button + Flame-Orange Sheen Order CTA */}
            <div className="sm-nav-actions">
              <button
                type="button"
                className="sm-search-pill"
                aria-label="Cari di Semampire (⌘K)"
                onClick={onOpenSearch}
              >
                <IconSearch size={15} />
                <span className="sm-search-pill__label">Cari</span>
                <kbd className="sm-search-pill__kbd">⌘K</kbd>
              </button>

              {ctaItem && (
                <Link to={ctaItem.to} className="sm-order-cta">
                  <span className="sm-order-cta__sheen" aria-hidden="true" />
                  <IconQrCode size={15} />
                  <span>{ctaItem.label}</span>
                </Link>
              )}
            </div>
          </div>

          <ScrollProgressBar />
        </div>
      </header>

      {/* Native <dialog> Scroll-Snap Mobile Navigation Drawer */}
      <dialog
        ref={drawerRef}
        id="cw-mobile-drawer"
        className="cw-drawer"
        aria-label="Menu navigasi"
        onClick={(e) => {
          if (sheetRef.current && !sheetRef.current.contains(e.target)) {
            closeDrawer();
          }
        }}
        onCancel={(e) => {
          if (e.cancelable) {
            e.preventDefault();
            closeDrawer();
          }
        }}
      >
        <div ref={scrollerRef} className="cw-drawer__scroller">
          <nav ref={sheetRef} className="cw-drawer__sheet" aria-label="Navigasi mobile">
            <div className="cw-drawer__top">
              <img
                src={siteConfig.logoWide}
                alt="Semampire"
                width="148"
                height="38"
                style={{ width: 148, height: 'auto' }}
              />
              <button
                type="button"
                className="cw-drawer__close"
                aria-label="Tutup menu"
                autoFocus
                onClick={closeDrawer}
              >
                <IconClose />
              </button>
            </div>
            <ul className="cw-drawer__list">
              {siteConfig.mobileNav.map((item) => (
                <li key={item.label}>
                  <MobileNavItem
                    item={item}
                    className="cw-drawer__link"
                    activeClass="cw-drawer__link--active"
                    onNavigate={closeDrawer}
                  />
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </dialog>
    </>
  );
}
