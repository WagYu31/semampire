import { AnimatePresence, motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { lazy, Suspense, useId, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { CustomerPwaModal } from '../components/CustomerPwaModal';
import {
  IconChevronRight,
  IconClock,
  IconInstagram,
  IconMapPin,
  IconQrCode,
} from '../components/Icons';
import { usePageTitle } from '../components/Layout';
import {
  DepthCard,
  MaskedText,
  ParallaxImage,
  ScrollDepthReveal,
  ScrollTicker,
} from '../components/MotionPrimitives';
import { useCms } from '../context/CmsContext';
import { homeData, siteConfig } from '../data/site';
import { formatIDR } from '../utils/pos';
import { usePwaInstall } from '../utils/pwa';
import { SearchPage } from './SearchPage';

const SemampireThreeStage = lazy(() =>
  import('../components/SemampireThreeStage').then((m) => ({ default: m.SemampireThreeStage }))
);

const EASE = [0.22, 1, 0.36, 1];

export function HomePage() {
  const [searchParams] = useSearchParams();
  const { isInstalled } = usePwaInstall();
  const searchQuery = searchParams.get('s');
  const { landing, outlets, journalPosts, products } = useCms();

  usePageTitle(searchQuery ? `Cari: ${searchQuery}` : 'Street Slow Bar & Coffee Space');

  const [activeTab, setActiveTab] = useState(0);
  const [pwaModalOpen, setPwaModalOpen] = useState(false);
  const [pwaTargetPath, setPwaTargetPath] = useState('/order');

  const handleOrderCta = (e, target = '/order') => {
    if (isInstalled) return;
    e.preventDefault();
    setPwaTargetPath(target);
    setPwaModalOpen(true);
  };
  const tabBaseId = useId();
  const heroStageRef = useRef(null);
  const prefersReduced = useReducedMotion();
  const { scrollYProgress: heroScroll } = useScroll({
    target: heroStageRef,
    offset: ['start start', 'end start'],
  });
  const trailerY = useTransform(heroScroll, [0, 1], ['0%', '14%']);
  const trailerScale = useTransform(heroScroll, [0, 1], [1, 1.07]);

  const productBySlug = useMemo(() => Object.fromEntries(products.map((p) => [p.slug, p])), [products]);

  if (searchQuery !== null) {
    return <SearchPage initialQuery={searchQuery} />;
  }

  const hero = landing.hero;
  const experience = landing.experience;
  const activeTabConfig = homeData.productTabs[activeTab] || homeData.productTabs[0];
  const activeTabProducts = useMemo(() => {
    const bySlug = activeTabConfig.slugs.map((s) => productBySlug[s]).filter(Boolean);
    if (activeTabConfig.id === 'signature') {
      const extraCoffee = products.filter(
        (p) => p.categories[0]?.slug === 'coffee' && !activeTabConfig.slugs.includes(p.slug)
      );
      return [...bySlug, ...extraCoffee].slice(0, 6);
    }
    if (activeTabConfig.id === 'non-coffee') {
      return products.filter((p) => p.categories[0]?.slug === 'non-coffee').slice(0, 6);
    }
    return products.filter((p) => p.categories[0]?.slug === 'pastry').slice(0, 6);
  }, [activeTabConfig, productBySlug, products]);

  const handleTabKeyDown = (e, idx) => {
    const total = homeData.productTabs.length;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = (idx + 1) % total;
      setActiveTab(next);
      document.getElementById(`${tabBaseId}-tab-${next}`)?.focus();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const prev = (idx - 1 + total) % total;
      setActiveTab(prev);
      document.getElementById(`${tabBaseId}-tab-${prev}`)?.focus();
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActiveTab(0);
      document.getElementById(`${tabBaseId}-tab-0`)?.focus();
    } else if (e.key === 'End') {
      e.preventDefault();
      setActiveTab(total - 1);
      document.getElementById(`${tabBaseId}-tab-${total - 1}`)?.focus();
    }
  };

  return (
    <div className="sm-landing sm-landing--obsidian">
      {/* 1. Three.js Interactive 3D Depth + Masked Text + Floating Semampire Trailer Hero */}
      <section ref={heroStageRef} className="sm-hero" aria-labelledby="sm-hero-title">
        <Suspense fallback={null}>
          <SemampireThreeStage />
        </Suspense>
        <div className="sm-hero__vignette" aria-hidden="true" />

        <div className="cw-container sm-hero__content">
          <div className="sm-hero__grid">
            <div className="sm-hero__copy">
              <motion.div
                className="sm-hero__pill"
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, ease: EASE }}
              >
                <span className="sm-hero__pill-dot" aria-hidden="true" />
                <span>{hero.eyebrow}</span>
              </motion.div>

              <MaskedText
                id="sm-hero-title"
                as="h1"
                text={hero.title}
                className="sm-hero__title"
                delay={0.08}
                stagger={0.055}
                highlightWords={['Sebentar', 'Tanpa', 'Sekat']}
              />

              <motion.p
                className="sm-hero__sub"
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.34, ease: EASE }}
              >
                {hero.subtitle}
              </motion.p>

              <motion.div
                className="sm-hero__actions"
                initial={{ opacity: 0, y: 18 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.44, ease: EASE }}
              >
                <Link to="/our-menu" className="sm-btn-flame">
                  <span>{hero.primaryCtaLabel || 'Lihat Menu'}</span>
                  <IconChevronRight size={16} />
                </Link>
                <Link
                  to="/order"
                  className="sm-btn-glass"
                  onClick={(e) => handleOrderCta(e, '/order')}
                >
                  <IconQrCode size={16} />
                  <span>{hero.secondaryCtaLabel || 'Pesan di Meja'}</span>
                </Link>
              </motion.div>

              <motion.dl
                className="sm-hero__stats"
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.6, delay: 0.54, ease: EASE }}
              >
                {hero.stats.map((s) => (
                  <div key={s.label} className="sm-hero__stat">
                    <dt>{s.label}</dt>
                    <dd>{s.value}</dd>
                  </div>
                ))}
              </motion.dl>
            </div>

            <motion.div
              className="sm-hero__media"
              initial={{ opacity: 0, scale: 0.94, y: 26 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              transition={{ duration: 0.8, delay: 0.18, ease: EASE }}
            >
              <DepthCard as="div" className="sm-hero__trailer-stage" tilt={6}>
                <div className="sm-hero__trailer-aura" aria-hidden="true" />
                <div className="sm-hero__trailer-badge-row">
                  <span className="sm-hero__live-pill">
                    <span className="sm-hero__float-dot" aria-hidden="true" />
                    <span>Semampire Coffee Trailer</span>
                  </span>
                </div>

                <div className="sm-hero__trailer-visual">
                  <motion.img
                    src={hero.image}
                    alt={hero.imageAlt}
                    width="891"
                    height="578"
                    fetchPriority="high"
                    loading="eager"
                    decoding="async"
                    className="sm-hero__trailer-img"
                    style={prefersReduced ? undefined : { y: trailerY, scale: trailerScale }}
                  />
                  <div className="sm-hero__trailer-shadow" aria-hidden="true" />
                </div>

                <div className="sm-hero__hud sm-hero__hud--docked">
                  <div className="sm-hero__hud-spots">
                    <div className="sm-hero__hud-spot">
                      <span className="sm-hero__hud-label">Blok M</span>
                      <strong>Jl. Palatehan II · 16–23 WIB</strong>
                    </div>
                    <span className="sm-hero__hud-divider" aria-hidden="true" />
                    <div className="sm-hero__hud-spot">
                      <span className="sm-hero__hud-label">Wisma Subud</span>
                      <strong>Cilandak · 07–21 WIB</strong>
                    </div>
                  </div>
                  <Link
                    to="/order"
                    className="sm-hero__hud-cta"
                    onClick={(e) => handleOrderCta(e, '/order')}
                  >
                    <IconQrCode size={14} />
                    <span>Order</span>
                  </Link>
                </div>
              </DepthCard>
            </motion.div>
          </div>
        </div>
      </section>

      {/* 2. Scroll-Reactive Kinetic Ticker */}
      <ScrollTicker items={landing.tickerItems} />

      {/* 3. Two Locations: @semampire & @semampiresubud (Parallax + 3D Depth Cards) */}
      <section className="sm-section" aria-labelledby="sm-locations-title">
        <div className="cw-container">
          <div className="sm-section-head">
            <div>
              <p className="sm-eyebrow">Dua Suasana, Satu Rasa</p>
              <MaskedText
                id="sm-locations-title"
                as="h2"
                text="Mampir ke Spot Semampire"
                className="sm-section-title"
                inView
                highlightWords={['Semampire']}
              />
            </div>
            <Link to="/about-us" className="sm-ghost-link">
              <span>Cerita Kami</span>
              <IconChevronRight size={16} />
            </Link>
          </div>

          <div className="sm-outlets-grid">
            {outlets.map((outlet) => (
              <DepthCard key={outlet.id} className="sm-outlet-card" tilt={5}>
                <ParallaxImage
                  src={outlet.image}
                  alt={outlet.name}
                  width="1280"
                  height="800"
                  intensity={6}
                  className="sm-outlet-card__media"
                >
                  <span className="sm-outlet-card__badge">{outlet.badge}</span>
                </ParallaxImage>
                <div className="sm-outlet-card__body">
                  <div className="sm-outlet-card__top">
                    <h3 className="sm-outlet-card__name">{outlet.name}</h3>
                    <a
                      href={outlet.instagram}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sm-ig-pill"
                    >
                      <IconInstagram size={14} />
                      <span>{outlet.handle}</span>
                    </a>
                  </div>
                  <p className="sm-outlet-card__vibe">{outlet.vibe}</p>
                  <ul className="sm-outlet-card__meta" role="list">
                    <li>
                      <IconMapPin size={15} />
                      <span>{outlet.address}</span>
                    </li>
                    <li>
                      <IconClock size={15} />
                      <span>{outlet.hours}</span>
                    </li>
                  </ul>
                  <div className="sm-outlet-card__actions">
                    <a
                      href={outlet.mapQuery}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sm-link-btn"
                    >
                      Buka Maps
                    </a>
                    <Link
                      to={/subud/i.test(outlet.slug || outlet.name) ? '/order?cabang=subud' : '/order?cabang=blok-m'}
                      className="sm-link-btn sm-link-btn--primary"
                      onClick={(e) =>
                        handleOrderCta(
                          e,
                          /subud/i.test(outlet.slug || outlet.name)
                            ? '/order?cabang=subud'
                            : '/order?cabang=blok-m'
                        )
                      }
                    >
                      <IconQrCode size={15} />
                      <span>Pesan di Meja</span>
                    </Link>
                  </div>
                </div>
              </DepthCard>
            ))}
          </div>
        </div>
      </section>

      {/* 4. Interactive Menu Showcase with Framer Motion layoutId Tabs + Depth Cards */}
      <section className="sm-section sm-section--tinted" aria-labelledby="sm-menu-title">
        <div className="cw-container">
          <div className="sm-section-head">
            <div>
              <p className="sm-eyebrow">Diracik Segar Per Gelas</p>
              <MaskedText
                id="sm-menu-title"
                as="h2"
                text="Menu Andalan Semampire"
                className="sm-section-title"
                inView
                highlightWords={['Andalan']}
              />
            </div>
            <Link to="/our-menu" className="sm-ghost-link">
              <span>Semua {products.length} Menu</span>
              <IconChevronRight size={16} />
            </Link>
          </div>

          <div className="sm-menu-tabs" role="tablist" aria-label="Kategori menu Semampire">
            {homeData.productTabs.map((tab, idx) => {
              const selected = activeTab === idx;
              return (
                <button
                  key={tab.id}
                  id={`${tabBaseId}-tab-${idx}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  tabIndex={selected ? 0 : -1}
                  className="sm-menu-tab"
                  onClick={() => setActiveTab(idx)}
                  onKeyDown={(e) => handleTabKeyDown(e, idx)}
                >
                  {selected && (
                    <motion.span
                      layoutId="smActiveMenuTab"
                      className="sm-menu-tab__pill"
                      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
                    />
                  )}
                  <span className="sm-menu-tab__label">{tab.label}</span>
                </button>
              );
            })}
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={activeTabConfig.id}
              role="tabpanel"
              aria-labelledby={`${tabBaseId}-tab-${activeTab}`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.28, ease: EASE }}
            >
              <ul className="sm-menu-showcase" role="list">
                {activeTabProducts.map((product) => (
                  <li key={product.id} className="sm-menu-item">
                    <DepthCard className="sm-menu-card" tilt={6}>
                      <ParallaxImage
                        src={product.thumbnail}
                        alt={product.name}
                        width="720"
                        height="720"
                        intensity={8}
                        className="sm-menu-card__media"
                      >
                        <span className="sm-menu-card__price">{formatIDR(product.price)}</span>
                      </ParallaxImage>
                      <div className="sm-menu-card__body">
                        <span className="sm-menu-card__cat">
                          {product.categories[0]?.name}
                        </span>
                        <h3 className="sm-menu-card__title">
                          <Link to={`/shop/${product.slug}`} className="sm-menu-card__link">
                            <span className="sm-menu-card__title-text">{product.name}</span>
                          </Link>
                        </h3>
                        <p className="sm-menu-card__desc">{product.description}</p>
                      </div>
                    </DepthCard>
                  </li>
                ))}
              </ul>
            </motion.div>
          </AnimatePresence>
        </div>
      </section>

      {/* 5. Scroll-Driven Depth Stage: Semampire Slow Bar & Event Experience */}
      <section className="sm-section" aria-labelledby="sm-experience-title">
        <div className="cw-container">
          <ScrollDepthReveal>
            <div className="sm-pos-banner">
              <div className="sm-pos-banner__copy">
                <p className="sm-pos-banner__eyebrow">{experience.eyebrow}</p>
                <MaskedText
                  id="sm-experience-title"
                  as="h2"
                  text={experience.title}
                  className="sm-pos-banner__title"
                  inView
                  highlightWords={['Semampire', 'Acaramu']}
                />
                <p className="sm-pos-banner__desc">{experience.desc}</p>
                <div className="sm-pos-banner__actions">
                  <Link to="/kontak" className="sm-pos-banner__install">
                    <span>{experience.ctaLabel || 'Booking Event & Pop-Up'}</span>
                    <IconChevronRight size={16} />
                  </Link>
                  <div className="sm-pos-banner__socials" aria-label="Instagram Semampire">
                    <a
                      href="https://www.instagram.com/semampire/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sm-pos-banner__ghost"
                    >
                      <IconInstagram size={15} />
                      <span>@semampire</span>
                    </a>
                    <a
                      href="https://www.instagram.com/semampiresubud/"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="sm-pos-banner__ghost"
                    >
                      <IconInstagram size={15} />
                      <span>@semampiresubud</span>
                    </a>
                  </div>
                </div>
              </div>

              <div className="sm-pos-banner__cards">
                {(experience.highlights || homeData.brandHighlights).map((item, i) => (
                  <DepthCard key={item.title} as="div" className="sm-pos-feature" tilt={5}>
                    <span className="sm-pos-feature__num">0{i + 1}</span>
                    <h3>{item.title}</h3>
                    <p>{item.desc}</p>
                  </DepthCard>
                ))}
              </div>
            </div>
          </ScrollDepthReveal>
        </div>
      </section>

      {/* 6. Journal / Cerita Semampire (Parallax + Depth) */}
      {journalPosts.length > 0 && (
        <section className="sm-section sm-section--compact" aria-labelledby="sm-journal-title">
          <div className="cw-container">
            <div className="sm-section-head">
              <div>
                <p className="sm-eyebrow">Journal Slow Bar</p>
                <MaskedText
                  id="sm-journal-title"
                  as="h2"
                  text="Cerita di Balik Gelas"
                  className="sm-section-title"
                  inView
                  highlightWords={['Gelas']}
                />
              </div>
              <Link to="/category/article" className="sm-ghost-link">
                <span>Semua Cerita</span>
                <IconChevronRight size={16} />
              </Link>
            </div>

            <div className="sm-journal-grid">
              {journalPosts.map((post) => (
                <DepthCard key={post.id} className="sm-journal-card" tilt={5}>
                  <ParallaxImage
                    src={post.featuredImage}
                    alt={post.title}
                    width="720"
                    height="540"
                    intensity={8}
                    className="sm-journal-card__media"
                  />
                  <div className="sm-journal-card__body">
                    <time dateTime={post.date} className="sm-journal-card__date">
                      {post.dateFormatted}
                    </time>
                    <h3 className="sm-journal-card__title">
                      <Link to={`/${post.slug}`} className="sm-journal-card__link">
                        <span className="sm-journal-card__title-text">{post.title}</span>
                      </Link>
                    </h3>
                    <p className="sm-journal-card__excerpt">{post.excerpt}</p>
                  </div>
                </DepthCard>
              ))}
            </div>
          </div>
        </section>
      )}
      <CustomerPwaModal
        open={pwaModalOpen}
        onClose={() => setPwaModalOpen(false)}
        targetPath={pwaTargetPath}
      />
    </div>
  );
}
