import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { IconChevronRight, IconClose, IconSearch } from '../components/Icons';
import { usePageTitle } from '../components/Layout';
import { Pagination } from '../components/Pagination';
import { useCms } from '../context/CmsContext';
import { siteConfig } from '../data/site';
import { productCategories } from '../data/taxonomies';
import { formatIDR } from '../utils/pos';

const PER_PAGE = 12;
const VISIBLE_CAT_SLUGS = ['coffee', 'non-coffee', 'pastry'];
const TAB_ORDER = ['all', ...VISIBLE_CAT_SLUGS];
const SLICE_EASE = [0.22, 1, 0.36, 1];

const CATEGORY_META = {
  all: {
    label: 'Menu Semampire',
    subtitle:
      'Espresso slow bar, kopi susu andalan, matcha ceremonial Kyoto, dan pastry hangat di Blok M & Wisma Subud.',
  },
  coffee: {
    label: 'Coffee',
    subtitle:
      'Kopi Susu Terjangkau, Mont Blanc, espresso klasik, dan manual brew V60 diracik segar per gelas.',
  },
  'non-coffee': {
    label: 'Non Coffee',
    subtitle: 'Matcha ceremonial Kyoto, dark chocolate creamy, hingga mocktail soda menyegarkan.',
  },
  pastry: {
    label: 'Pastry & Paket',
    subtitle:
      'Banana cake rumahan, donat kampung hangat, dan paket bundling hemat untuk nongkrong bareng.',
  },
};

function getCategoryLabel(cat) {
  if (!cat) return 'Menu Semampire';
  return CATEGORY_META[cat.slug]?.label || cat.name;
}

function getCategoryThumb(cat, items) {
  const sample = items.find((p) => p.categories.some((c) => c.slug === cat.slug) && p.thumbnail);
  if (sample?.thumbnail) return sample.thumbnail;
  if (cat.image && !cat.image.includes('woocommerce-placeholder')) return cat.image;
  return siteConfig.logo;
}

const sliceGridVariants = {
  enter: (dir) => ({
    opacity: 0,
    x: dir >= 0 ? 48 : -48,
    filter: 'blur(4px)',
  }),
  center: {
    opacity: 1,
    x: 0,
    filter: 'blur(0px)',
    transition: {
      duration: 0.36,
      ease: SLICE_EASE,
      staggerChildren: 0.032,
      delayChildren: 0.02,
    },
  },
  exit: (dir) => ({
    opacity: 0,
    x: dir >= 0 ? -42 : 42,
    filter: 'blur(3px)',
    transition: {
      duration: 0.22,
      ease: SLICE_EASE,
    },
  }),
};

const sliceCardVariants = {
  enter: (dir) => ({
    opacity: 0,
    y: 16,
    x: dir >= 0 ? 18 : -18,
    scale: 0.96,
  }),
  center: {
    opacity: 1,
    y: 0,
    x: 0,
    scale: 1,
    transition: {
      duration: 0.42,
      ease: SLICE_EASE,
    },
  },
  exit: {
    opacity: 0,
    scale: 0.97,
    transition: { duration: 0.16 },
  },
};

export function MenuPage() {
  const { catSlug, page: pageParam } = useParams();
  const navigate = useNavigate();
  const searchInputRef = useRef(null);
  const prefersReduced = useReducedMotion();
  const { products } = useCms();
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState('default');
  const [showAll, setShowAll] = useState(false);

  const activeKey = catSlug && VISIBLE_CAT_SLUGS.includes(catSlug) ? catSlug : 'all';
  const activeIdx = Math.max(0, TAB_ORDER.indexOf(activeKey));

  const prevIdxRef = useRef(activeIdx);
  const [direction, setDirection] = useState(1);

  useEffect(() => {
    if (prevIdxRef.current !== activeIdx) {
      setDirection(activeIdx > prevIdxRef.current ? 1 : -1);
      prevIdxRef.current = activeIdx;
    }
    setShowAll(false);
  }, [activeIdx]);

  const activeCategory = useMemo(
    () => (catSlug ? productCategories.find((c) => c.slug === catSlug) : null),
    [catSlug]
  );

  const pageTitle = activeCategory ? getCategoryLabel(activeCategory) : 'Menu Semampire';
  const pageSubtitle = CATEGORY_META[activeKey]?.subtitle || CATEGORY_META.all.subtitle;
  usePageTitle(pageTitle);

  const displayedCats = useMemo(
    () =>
      VISIBLE_CAT_SLUGS.map((slug) => {
        const cat = productCategories.find((c) => c.slug === slug);
        if (!cat) return null;
        const count = products.filter((p) => p.categories.some((c) => c.slug === slug)).length;
        return {
          ...cat,
          count,
          displayName: getCategoryLabel(cat),
          thumb: getCategoryThumb(cat, products),
        };
      }).filter(Boolean),
    [products]
  );

  const filtered = useMemo(() => {
    let list = activeCategory
      ? products.filter((p) => p.categories.some((c) => c.slug === activeCategory.slug))
      : [...products];

    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((p) => p.name.toLowerCase().includes(q));
    }

    if (sortBy === 'alpha-desc') {
      list = [...list].sort((a, b) => b.name.localeCompare(a.name));
    } else if (sortBy === 'latest') {
      list = [...list].sort((a, b) => b.id - a.id);
    } else {
      list = [...list].sort((a, b) => a.name.localeCompare(b.name));
    }
    return list;
  }, [activeCategory, query, sortBy, products]);

  const currentPage = Math.max(1, Number(pageParam) || 1);
  const canPaginate = filtered.length > PER_PAGE;
  const totalPages = showAll || !canPaginate ? 1 : Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const startIdx = showAll || !canPaginate ? 0 : (safePage - 1) * PER_PAGE;
  const pageItems = showAll || !canPaginate ? filtered : filtered.slice(startIdx, startIdx + PER_PAGE);

  const goToPage = (p) => {
    const base = activeCategory ? `/product-category/${activeCategory.slug}` : '/our-menu';
    navigate(p <= 1 ? base : `${base}/page/${p}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSliceTabClick = (nextSlug) => {
    const nextIdx = Math.max(0, TAB_ORDER.indexOf(nextSlug));
    setDirection(nextIdx >= activeIdx ? 1 : -1);
  };

  const allCategoryTabs = [
    {
      slug: 'all',
      to: '/our-menu',
      displayName: 'All Menu',
      count: products.length,
      thumb: siteConfig.logo,
      isLogo: true,
    },
    ...displayedCats.map((cat) => ({
      slug: cat.slug,
      to: `/product-category/${cat.slug}`,
      displayName: cat.displayName,
      count: cat.count,
      thumb: cat.thumb,
      isLogo: false,
    })),
  ];

  return (
    <div className="cw-menu-page">
      <header className="cw-menu-hero">
        <div className="cw-container">
          <nav aria-label="Breadcrumb" className="cw-breadcrumbs">
            <Link to="/">Home</Link>
            <span className="cw-breadcrumbs__sep" aria-hidden="true">›</span>
            {activeCategory ? (
              <>
                <Link to="/our-menu" onClick={() => handleSliceTabClick('all')}>
                  Our Menu
                </Link>
                <span className="cw-breadcrumbs__sep" aria-hidden="true">›</span>
                <span aria-current="page">{pageTitle}</span>
              </>
            ) : (
              <span aria-current="page">Our Menu</span>
            )}
          </nav>

          <p className="cw-menu-hero__eyebrow">Semampire Slow Bar Menu</p>

          <div className="sm-menu-title-stage">
            <AnimatePresence mode="wait" initial={false} custom={direction}>
              <motion.div
                key={activeKey}
                custom={direction}
                initial={
                  prefersReduced
                    ? false
                    : { opacity: 0, y: direction >= 0 ? 18 : -18 }
                }
                animate={{ opacity: 1, y: 0 }}
                exit={
                  prefersReduced
                    ? undefined
                    : { opacity: 0, y: direction >= 0 ? -14 : 14 }
                }
                transition={{ duration: 0.28, ease: SLICE_EASE }}
              >
                <h1 className="cw-menu-hero__title">{pageTitle}</h1>
                <p className="cw-menu-hero__subtitle">{pageSubtitle}</p>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Interactive Sliding-Pill Category Switcher */}
          <nav className="sm-menu-cats-dock" aria-label="Menu categories">
            {allCategoryTabs.map((tab) => {
              const isActive = activeKey === tab.slug;
              return (
                <Link
                  key={tab.slug}
                  to={tab.to}
                  aria-current={isActive ? 'page' : undefined}
                  className={`sm-menu-cat-pill${isActive ? ' sm-menu-cat-pill--active' : ''}`}
                  onClick={() => handleSliceTabClick(tab.slug)}
                >
                  {isActive && (
                    <motion.span
                      layoutId={prefersReduced ? undefined : 'smMenuCatActiveBg'}
                      className="sm-menu-cat-pill__bg"
                      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    />
                  )}
                  <span
                    className={`sm-menu-cat-pill__thumb${tab.isLogo ? ' sm-menu-cat-pill__thumb--logo' : ''}`}
                  >
                    <img
                      src={tab.thumb}
                      alt=""
                      width="44"
                      height="44"
                      loading="lazy"
                      decoding="async"
                    />
                  </span>
                  <span className="sm-menu-cat-pill__info">
                    <span className="sm-menu-cat-pill__name">{tab.displayName}</span>
                    <span className="sm-menu-cat-pill__count">{tab.count} items</span>
                  </span>
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      <div className="cw-container">
        <div className="cw-menu-toolbar">
          <search className="cw-menu-search">
            <label htmlFor="menu-filter-input" className="visually-hidden">
              Filter menu by name
            </label>
            <span className="cw-menu-search__icon" aria-hidden="true">
              <IconSearch size={17} />
            </span>
            <input
              ref={searchInputRef}
              id="menu-filter-input"
              type="search"
              name="menu-search"
              className="cw-menu-search__input"
              placeholder="Cari kopi, matcha, banana cake..."
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                if (pageParam) goToPage(1);
              }}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              enterKeyHint="search"
            />
            {query && (
              <button
                type="button"
                className="cw-menu-search__clear"
                aria-label="Clear menu search"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
              >
                <IconClose size={15} />
              </button>
            )}
          </search>

          <div className="cw-menu-toolbar__controls">
            <p className="cw-menu-toolbar__count" role="status" aria-live="polite">
              {filtered.length === 0 ? (
                '0 items'
              ) : (
                <>
                  Showing{' '}
                  <strong>
                    {startIdx + 1}–{Math.min(startIdx + pageItems.length, filtered.length)}
                  </strong>{' '}
                  of <strong>{filtered.length}</strong>
                </>
              )}
            </p>

            <div className="cw-menu-sort-wrap">
              <label htmlFor="menu-sort-select" className="visually-hidden">
                Sort drinks
              </label>
              <select
                id="menu-sort-select"
                name="sort"
                className="cw-menu-sort"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
              >
                <option value="default">Sort: A to Z</option>
                <option value="alpha-desc">Sort: Z to A</option>
                <option value="latest">Sort: Newest</option>
              </select>
            </div>

            {canPaginate && (
              <button
                type="button"
                className="cw-menu-toggle"
                aria-pressed={showAll}
                onClick={() => setShowAll((v) => !v)}
              >
                {showAll ? `Paginate (${PER_PAGE}/page)` : `Show All (${filtered.length})`}
              </button>
            )}
          </div>
        </div>

        <div className="sm-menu-slice-stage">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            {pageItems.length === 0 ? (
              <motion.div
                key={`empty-${activeKey}`}
                className="cw-search-state"
                role="status"
                aria-live="polite"
                initial={prefersReduced ? false : { opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: -10 }}
                transition={{ duration: 0.24, ease: SLICE_EASE }}
              >
                <p className="cw-search-state__title">
                  {query.trim()
                    ? `Menu “${query.trim()}” tidak ditemukan`
                    : `Belum ada item di ${pageTitle}`}
                </p>
                <p className="cw-search-state__desc">
                  {query.trim()
                    ? `Coba kata kunci lain atau reset filter untuk melihat semua pilihan ${pageTitle.toLowerCase()}.`
                    : 'Jelajahi seluruh menu Semampire untuk melihat pilihan kopi, matcha, dan pastry.'}
                </p>
                {query.trim() ? (
                  <button
                    type="button"
                    className="cw-btn"
                    onClick={() => {
                      setQuery('');
                      searchInputRef.current?.focus();
                    }}
                  >
                    Reset Filter
                  </button>
                ) : (
                  <Link to="/our-menu" className="cw-btn">
                    Lihat Semua Menu
                  </Link>
                )}
              </motion.div>
            ) : (
              <motion.ul
                key={`grid-${activeKey}-${safePage}-${sortBy}`}
                className="cw-menu-grid"
                role="list"
                custom={direction}
                variants={prefersReduced ? undefined : sliceGridVariants}
                initial={prefersReduced ? false : 'enter'}
                animate="center"
                exit={prefersReduced ? undefined : 'exit'}
              >
                {pageItems.map((product, idx) => {
                  const primaryCat = product.categories[0];
                  return (
                    <motion.li
                      key={product.id}
                      layout={!prefersReduced}
                      custom={direction}
                      variants={prefersReduced ? undefined : sliceCardVariants}
                      className="cw-menu-grid__item"
                    >
                      <article className="cw-menu-card sm-menu-catalog-card">
                        <div className="cw-menu-card__media">
                          <img
                            src={product.thumbnail}
                            alt={product.name}
                            width="460"
                            height="460"
                            loading={idx < 4 ? 'eager' : 'lazy'}
                            decoding="async"
                            className="cw-menu-card__img"
                          />
                        </div>
                        <div className="cw-menu-card__body">
                          {primaryCat && (
                            <span className="cw-menu-card__cat">
                              {getCategoryLabel(primaryCat)}
                            </span>
                          )}
                          <h2 className="cw-menu-card__title">
                            <Link to={`/shop/${product.slug}`} className="cw-menu-card__link">
                              <span className="cw-menu-card__title-text">{product.name}</span>
                            </Link>
                          </h2>
                          <div className="cw-menu-card__footer" aria-hidden="true">
                            <span className="cw-menu-card__cta">
                              {product.price ? formatIDR(product.price) : 'Lihat Detail'}
                            </span>
                            <span className="cw-menu-card__arrow">
                              <IconChevronRight size={14} />
                            </span>
                          </div>
                        </div>
                      </article>
                    </motion.li>
                  );
                })}
              </motion.ul>
            )}
          </AnimatePresence>
        </div>

        {!showAll && canPaginate && (
          <Pagination
            currentPage={safePage}
            totalPages={totalPages}
            onPageChange={goToPage}
          />
        )}
      </div>
    </div>
  );
}
