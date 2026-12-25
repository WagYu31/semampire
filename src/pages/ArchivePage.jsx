import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  IconCheck,
  IconChevronRight,
  IconClock,
  IconInstagram,
  IconMapPin,
  IconQrCode,
  IconSearch,
} from '../components/Icons';
import { usePageTitle } from '../components/Layout';
import { PageHeader } from '../components/PageHeader';
import { Pagination } from '../components/Pagination';
import { useCms } from '../context/CmsContext';
import { siteConfig } from '../data/site';
import { authors, categories, tags } from '../data/taxonomies';

const PER_PAGE = 12;
const OUTLET_PARENT_ID = categories.find((c) => c.slug === 'outlet')?.id ?? 2;
const SLICE_EASE = [0.22, 1, 0.36, 1];

const outletSliceVariants = {
  enter: (dir) => ({
    opacity: 0,
    x: dir >= 0 ? 44 : -44,
    filter: 'blur(4px)',
  }),
  center: {
    opacity: 1,
    x: 0,
    filter: 'blur(0px)',
    transition: { duration: 0.36, ease: SLICE_EASE },
  },
  exit: (dir) => ({
    opacity: 0,
    x: dir >= 0 ? -36 : 36,
    filter: 'blur(3px)',
    transition: { duration: 0.22, ease: SLICE_EASE },
  }),
};

function OutletShowcaseView() {
  usePageTitle('Lokasi Semampire');
  const prefersReduced = useReducedMotion();
  const { outlets } = useCms();

  const tabs = useMemo(
    () => [
      { id: 'all', label: 'Semua Spot', sub: `${outlets.length} lokasi`, thumb: siteConfig.logo, isLogo: true },
      ...outlets.map((o) => ({
        id: o.id,
        label: o.name.replace('Semampire ', ''),
        sub: o.id === 'blok-m' ? '16.00 – 23.00' : '07.00 – 21.00',
        thumb: o.image,
        isLogo: false,
      })),
    ],
    [outlets]
  );

  const [activeTab, setActiveTab] = useState('all');
  const prevIdxRef = useRef(0);
  const [direction, setDirection] = useState(1);

  const selectTab = (nextId) => {
    const nextIdx = tabs.findIndex((t) => t.id === nextId);
    if (nextIdx >= 0 && nextIdx !== prevIdxRef.current) {
      setDirection(nextIdx > prevIdxRef.current ? 1 : -1);
      prevIdxRef.current = nextIdx;
    }
    setActiveTab(nextId);
  };

  const focusedOutlet = outlets.find((o) => o.id === activeTab) || null;

  return (
    <div className="cw-menu-page sm-loc-page">
      <header className="cw-menu-hero">
        <div className="cw-container">
          <nav aria-label="Breadcrumb" className="cw-breadcrumbs">
            <Link to="/">Home</Link>
            <span className="cw-breadcrumbs__sep" aria-hidden="true">›</span>
            <span aria-current="page">Lokasi</span>
          </nav>

          <p className="cw-menu-hero__eyebrow">Jakarta Selatan · @semampire &amp; @semampiresubud</p>

          <div className="sm-menu-title-stage">
            <AnimatePresence mode="wait" initial={false} custom={direction}>
              <motion.div
                key={activeTab}
                custom={direction}
                initial={prefersReduced ? false : { opacity: 0, y: direction >= 0 ? 16 : -16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={prefersReduced ? undefined : { opacity: 0, y: direction >= 0 ? -12 : 12 }}
                transition={{ duration: 0.26, ease: SLICE_EASE }}
              >
                <h1 className="cw-menu-hero__title">
                  {focusedOutlet ? focusedOutlet.name : 'Lokasi Semampire'}
                </h1>
                <p className="cw-menu-hero__subtitle">
                  {focusedOutlet
                    ? focusedOutlet.vibe
                    : 'Dua suasana ngopi santai di Jakarta Selatan — Coffee Trailer di Blok M dan ruang rindang di Wisma Subud Cilandak.'}
                </p>
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Interactive Slicing Dock */}
          <div className="sm-menu-cats-dock" role="tablist" aria-label="Pilih lokasi Semampire">
            {tabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`sm-menu-cat-pill sm-loc-tab-btn${isActive ? ' sm-menu-cat-pill--active' : ''}`}
                  onClick={() => selectTab(tab.id)}
                >
                  {isActive && (
                    <motion.span
                      layoutId={prefersReduced ? undefined : 'smOutletSlicePill'}
                      className="sm-menu-cat-pill__bg"
                      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    />
                  )}
                  <span
                    className={`sm-menu-cat-pill__thumb${tab.isLogo ? ' sm-menu-cat-pill__thumb--logo' : ''}`}
                  >
                    <img src={tab.thumb} alt="" width="44" height="44" loading="lazy" decoding="async" />
                  </span>
                  <span className="sm-menu-cat-pill__info">
                    <span className="sm-menu-cat-pill__name">{tab.label}</span>
                    <span className="sm-menu-cat-pill__count">{tab.sub}</span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <div className="cw-container">
        <div className="sm-menu-slice-stage">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            {focusedOutlet ? (
              /* Focused Single-Spot Spotlight (2-Col Wide: Left Story & Details, Right Large Map) */
              <motion.section
                key={focusedOutlet.id}
                custom={direction}
                variants={prefersReduced ? undefined : outletSliceVariants}
                initial={prefersReduced ? false : 'enter'}
                animate="center"
                exit={prefersReduced ? undefined : 'exit'}
                className="sm-loc-spotlight"
                aria-label={`Detail ${focusedOutlet.name}`}
              >
                <div className="sm-loc-spotlight__left">
                  <div className="sm-loc-spotlight__media">
                    <img
                      src={focusedOutlet.image}
                      alt={focusedOutlet.name}
                      width="1200"
                      height="750"
                      decoding="async"
                    />
                    <span className="sm-loc-card__badge">{focusedOutlet.badge}</span>
                  </div>

                  <div className="sm-loc-spotlight__body">
                    <div className="sm-loc-card__head">
                      <h2>{focusedOutlet.name}</h2>
                      <a
                        href={focusedOutlet.instagram}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="sm-loc-ig-chip"
                      >
                        <IconInstagram size={14} />
                        <span>{focusedOutlet.handle}</span>
                      </a>
                    </div>

                    <ul className="sm-map-block__meta" role="list">
                      <li>
                        <IconMapPin size={16} />
                        <span>{focusedOutlet.address}</span>
                      </li>
                      <li>
                        <IconClock size={16} />
                        <span>{focusedOutlet.hours}</span>
                      </li>
                    </ul>

                    {focusedOutlet.highlights?.length > 0 && (
                      <ul className="sm-greviews-highlights" role="list">
                        {focusedOutlet.highlights.map((h) => (
                          <li key={h}>
                            <IconCheck size={15} />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="sm-map-block__actions">
                      <Link to="/order?install=1" className="sm-map-btn sm-map-btn--primary">
                        <IconQrCode size={15} />
                        <span>Order Meja (QR)</span>
                      </Link>
                      <Link to={`/${focusedOutlet.slug}`} className="sm-map-btn">
                        <span>Ulasan &amp; Info Lengkap</span>
                        <IconChevronRight size={15} />
                      </Link>
                    </div>
                  </div>
                </div>

                <div className="sm-loc-spotlight__map">
                  <div className="sm-outlet-panel-head">
                    <div>
                      <span className="sm-greviews-badge">Google Maps</span>
                      <h3>Titik Lokasi {focusedOutlet.name}</h3>
                    </div>
                    <a
                      href={focusedOutlet.mapQuery}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sm-map-btn sm-map-btn--primary"
                    >
                      <IconMapPin size={14} />
                      <span>Buka Rute ↗</span>
                    </a>
                  </div>

                  <div className="sm-map-frame sm-map-frame--spotlight">
                    <iframe
                      title={`Peta lokasi ${focusedOutlet.name}`}
                      src={focusedOutlet.mapEmbedUrl}
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                      allowFullScreen
                    />
                  </div>
                </div>
              </motion.section>
            ) : (
              /* Balanced Full-Width 2-Column Showcase (Zero Wasted 3rd Column!) */
              <motion.div
                key="all-spots"
                custom={direction}
                variants={prefersReduced ? undefined : outletSliceVariants}
                initial={prefersReduced ? false : 'enter'}
                animate="center"
                exit={prefersReduced ? undefined : 'exit'}
                className="sm-loc-grid"
              >
                {outlets.map((outlet) => (
                  <article key={outlet.id} className="sm-loc-card">
                    <Link to={`/${outlet.slug}`} className="sm-loc-card__media">
                      <img
                        src={outlet.image}
                        alt={outlet.name}
                        width="1200"
                        height="750"
                        loading="eager"
                        decoding="async"
                      />
                      <span className="sm-loc-card__badge">{outlet.badge}</span>
                      <span className="sm-loc-card__hours">
                        <IconClock size={12} />
                        <span>{outlet.id === 'blok-m' ? '16.00 – 23.00' : '07.00 – 21.00'}</span>
                      </span>
                    </Link>

                    <div className="sm-loc-card__body">
                      <div className="sm-loc-card__head">
                        <h2>
                          <Link to={`/${outlet.slug}`}>{outlet.name}</Link>
                        </h2>
                        <a
                          href={outlet.instagram}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="sm-loc-ig-chip"
                        >
                          <IconInstagram size={14} />
                          <span>{outlet.handle}</span>
                        </a>
                      </div>

                      <p className="sm-loc-card__vibe">{outlet.vibe}</p>

                      <ul className="sm-map-block__meta" role="list">
                        <li>
                          <IconMapPin size={15} />
                          <span>{outlet.address}</span>
                        </li>
                      </ul>

                      <div className="sm-map-frame sm-map-frame--wide">
                        <iframe
                          title={`Peta lokasi ${outlet.name}`}
                          src={outlet.mapEmbedUrl}
                          loading="lazy"
                          referrerPolicy="no-referrer-when-downgrade"
                          allowFullScreen
                        />
                      </div>

                      <div className="sm-loc-card__footer">
                        <Link to={`/${outlet.slug}`} className="sm-map-btn sm-map-btn--primary">
                          <span>Detail &amp; Ulasan</span>
                          <IconChevronRight size={15} />
                        </Link>
                        <button
                          type="button"
                          className="sm-map-btn"
                          onClick={() => selectTab(outlet.id)}
                        >
                          Fokus Peta
                        </button>
                        <a
                          href={outlet.mapQuery}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="sm-map-inline-link"
                        >
                          <IconMapPin size={14} />
                          <span>Rute ↗</span>
                        </a>
                      </div>
                    </div>
                  </article>
                ))}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}

export function ArchivePage({ mode = 'category' }) {
  const { slug, childSlug, page: pageParam } = useParams();
  const navigate = useNavigate();
  const { allPosts: posts } = useCms();
  const [filterText, setFilterText] = useState('');
  const [emptySearch, setEmptySearch] = useState('');

  const effectiveSlug = childSlug || slug;

  // Dedicated wide 2-col interactive showcase for /category/outlet
  if (mode === 'category' && effectiveSlug === 'outlet') {
    return <OutletShowcaseView />;
  }

  const { title, breadcrumbs, items, basePath } = useMemo(() => {
    if (mode === 'all-posts') {
      return {
        title: 'Journal & Lokasi',
        breadcrumbs: [{ label: 'Home', to: '/' }, { label: 'Posts' }],
        items: posts,
        basePath: '/article',
      };
    }

    if (mode === 'tag') {
      const tag = tags.find((t) => t.slug === effectiveSlug);
      return {
        title: tag ? tag.name : effectiveSlug || 'Tag',
        breadcrumbs: [
          { label: 'Home', to: '/' },
          { label: 'Journal', to: '/category/article' },
          { label: tag ? tag.name : effectiveSlug || 'Tag' },
        ],
        items: tag ? posts.filter((p) => p.tagIds.includes(tag.id)) : [],
        basePath: `/tag/${effectiveSlug}`,
      };
    }

    if (mode === 'author') {
      const author = authors.find((a) => a.slug === effectiveSlug);
      return {
        title: author ? author.name : effectiveSlug || 'Author',
        breadcrumbs: [
          { label: 'Home', to: '/' },
          { label: 'Journal', to: '/category/article' },
          { label: author ? author.name : effectiveSlug || 'Author' },
        ],
        items: author ? posts.filter((p) => p.authorId === author.id) : [],
        basePath: `/author/${effectiveSlug}`,
      };
    }

    const cat = categories.find((c) => c.slug === effectiveSlug);
    if (!cat) {
      return {
        title: effectiveSlug || 'Category',
        breadcrumbs: [{ label: 'Home', to: '/' }, { label: effectiveSlug || 'Category' }],
        items: [],
        basePath: `/category/${effectiveSlug}`,
      };
    }

    const childCatIds = categories.filter((c) => c.parent === cat.id).map((c) => c.id);
    const targetIds = new Set([cat.id, ...childCatIds]);
    const matched = posts.filter((p) => p.categoryIds.some((cid) => targetIds.has(cid)));

    const crumbs =
      cat.parent === OUTLET_PARENT_ID
        ? [
            { label: 'Home', to: '/' },
            { label: 'Lokasi', to: '/category/outlet' },
            { label: cat.name },
          ]
        : [{ label: 'Home', to: '/' }, { label: cat.name }];

    const pathBase =
      cat.parent === OUTLET_PARENT_ID
        ? `/category/outlet/${cat.slug}`
        : `/category/${cat.slug}`;

    return {
      title: cat.name,
      breadcrumbs: crumbs,
      items: matched,
      basePath: pathBase,
    };
  }, [mode, effectiveSlug, posts]);

  usePageTitle(title);

  const filteredItems = useMemo(() => {
    const q = filterText.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (p) => p.title.toLowerCase().includes(q) || p.excerpt.toLowerCase().includes(q)
    );
  }, [items, filterText]);

  const currentPage = Math.max(1, Number(pageParam) || 1);
  const totalPages = Math.max(1, Math.ceil(filteredItems.length / PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const pageItems = filteredItems.slice((safePage - 1) * PER_PAGE, safePage * PER_PAGE);

  const goToPage = (p) => {
    navigate(p <= 1 ? basePath : `${basePath}/page/${p}`);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      <PageHeader title={title} breadcrumbs={breadcrumbs} />

      <div className="cw-container">
        {items.length > 6 && (
          <div className="cw-catalog-bar" style={{ marginBottom: 26 }}>
            <search className="cw-catalog-bar__search">
              <label htmlFor="archive-filter-input" className="visually-hidden">
                Filter {title}
              </label>
              <IconSearch size={18} />
              <input
                id="archive-filter-input"
                type="search"
                className="cw-input"
                style={{ minHeight: 40, padding: '8px 12px' }}
                placeholder={`Cari di ${title}...`}
                value={filterText}
                onChange={(e) => setFilterText(e.target.value)}
              />
            </search>
            <span className="cw-catalog-bar__count">
              {filteredItems.length} {title}
            </span>
          </div>
        )}

        {items.length === 0 ? (
          <div className="cw-empty">
            <p className="cw-empty__text">
              Belum ada konten di kategori ini. Coba cari menu atau lokasi Semampire lainnya.
            </p>
            <search style={{ maxWidth: 440, marginInline: 'auto' }}>
              <form
                style={{ display: 'flex', gap: 10 }}
                onSubmit={(e) => {
                  e.preventDefault();
                  navigate(
                    emptySearch.trim()
                      ? `/search?s=${encodeURIComponent(emptySearch.trim())}`
                      : '/search'
                  );
                }}
              >
                <label htmlFor="empty-archive-search" className="visually-hidden">
                  Cari di Semampire
                </label>
                <input
                  id="empty-archive-search"
                  type="search"
                  className="cw-input"
                  placeholder="Cari kopi, matcha, lokasi..."
                  value={emptySearch}
                  onChange={(e) => setEmptySearch(e.target.value)}
                />
                <button type="submit" className="cw-btn">
                  Search
                </button>
              </form>
            </search>
          </div>
        ) : pageItems.length === 0 ? (
          <div className="cw-empty">
            <p className="cw-empty__text">Tidak ada hasil untuk &ldquo;{filterText}&rdquo;.</p>
            <button type="button" className="cw-btn" onClick={() => setFilterText('')}>
              Reset Filter
            </button>
          </div>
        ) : (
          <div className="sm-loc-grid">
            {pageItems.map((post, idx) => (
              <article key={post.id} className="cw-post-card">
                {post.featuredImage && (
                  <Link to={`/${post.slug}`} className="cw-post-card__thumb">
                    <img
                      src={post.featuredImage}
                      alt={post.title}
                      loading={idx < 3 ? 'eager' : 'lazy'}
                      decoding="async"
                      className="cw-post-card__img"
                    />
                  </Link>
                )}
                <div className="cw-post-card__body">
                  <h2 className="cw-post-card__title">
                    <Link to={`/${post.slug}`}>{post.title}</Link>
                  </h2>
                  {post.excerpt && <p className="cw-post-card__excerpt">{post.excerpt}</p>}
                  <Link to={`/${post.slug}`} className="cw-post-card__more">
                    Baca Selengkapnya <IconChevronRight size={15} />
                  </Link>
                </div>
              </article>
            ))}
          </div>
        )}

        <Pagination currentPage={safePage} totalPages={totalPages} onPageChange={goToPage} />
      </div>
    </>
  );
}
