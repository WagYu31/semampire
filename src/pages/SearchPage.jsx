import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { IconChevronRight, IconClose, IconSearch } from '../components/Icons';
import { usePageTitle } from '../components/Layout';
import { useCms } from '../context/CmsContext';
import { categories } from '../data/taxonomies';

const OUTLET_PARENT_ID = categories.find((c) => c.slug === 'outlet')?.id ?? 2;
const SUGGESTED_QUERIES = ['Kopi Susu', 'Mont Blanc', 'Matcha', 'Banana Cake', 'Blok M', 'Subud'];

function HighlightMatch({ text, query }) {
  const trimmed = query.trim();
  if (!trimmed || !text) return text || null;
  const escaped = trimmed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'gi'));
  const lower = trimmed.toLowerCase();
  return parts.map((part, idx) =>
    part.toLowerCase() === lower ? (
      <mark key={idx} className="cw-search-mark">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

export function SearchPage({ initialQuery }) {
  const { products, posts } = useCms();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const qParam = initialQuery ?? searchParams.get('s') ?? '';
  const [input, setInput] = useState(qParam);
  const [activeFilter, setActiveFilter] = useState('all');

  useEffect(() => {
    setInput(qParam);
    setActiveFilter('all');
  }, [qParam]);

  usePageTitle(qParam ? `Search Results for "${qParam}"` : 'Search');

  const outletCatIds = useMemo(
    () =>
      new Set([
        OUTLET_PARENT_ID,
        ...categories.filter((c) => c.parent === OUTLET_PARENT_ID).map((c) => c.id),
      ]),
    []
  );

  const { matchedProducts, matchedArticles, matchedOutlets } = useMemo(() => {
    const q = qParam.trim().toLowerCase();
    if (!q) return { matchedProducts: [], matchedArticles: [], matchedOutlets: [] };

    const prods = products.filter((p) => p.name.toLowerCase().includes(q));
    const matchedPosts = posts.filter(
      (p) => p.title.toLowerCase().includes(q) || p.excerpt.toLowerCase().includes(q)
    );

    const articles = [];
    const outlets = [];
    for (const post of matchedPosts) {
      if (post.categoryIds.some((id) => outletCatIds.has(id))) {
        outlets.push(post);
      } else {
        articles.push(post);
      }
    }

    return { matchedProducts: prods, matchedArticles: articles, matchedOutlets: outlets };
  }, [qParam, outletCatIds, products, posts]);

  const trimmedQuery = qParam.trim();
  const total = matchedProducts.length + matchedArticles.length + matchedOutlets.length;

  const filterTabs = useMemo(() => {
    const tabs = [{ id: 'all', label: 'All Results', count: total }];
    if (matchedProducts.length > 0) tabs.push({ id: 'menu', label: 'Menu', count: matchedProducts.length });
    if (matchedArticles.length > 0) tabs.push({ id: 'articles', label: 'Articles', count: matchedArticles.length });
    if (matchedOutlets.length > 0) tabs.push({ id: 'outlets', label: 'Outlets', count: matchedOutlets.length });
    return tabs;
  }, [total, matchedProducts.length, matchedArticles.length, matchedOutlets.length]);

  const showMenu = matchedProducts.length > 0 && (activeFilter === 'all' || activeFilter === 'menu');
  const showArticles = matchedArticles.length > 0 && (activeFilter === 'all' || activeFilter === 'articles');
  const showOutlets = matchedOutlets.length > 0 && (activeFilter === 'all' || activeFilter === 'outlets');

  const runSearch = (term) => {
    const next = term.trim();
    navigate(next ? `/search?s=${encodeURIComponent(next)}` : '/search');
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    runSearch(input);
  };

  const handleClear = () => {
    setInput('');
    inputRef.current?.focus();
  };

  return (
    <div className="cw-search-page">
      <header className="cw-search-hero">
        <div className="cw-container">
          <nav aria-label="Breadcrumb" className="cw-breadcrumbs">
            <Link to="/">Home</Link>
            <span className="cw-breadcrumbs__sep" aria-hidden="true">›</span>
            <span aria-current="page">Search</span>
          </nav>

          <p className="cw-search-hero__eyebrow">Cari di Semampire</p>
          <h1 className="cw-search-hero__title">
            {trimmedQuery ? (
              <>
                Results for <span className="cw-search-hero__query">&ldquo;{trimmedQuery}&rdquo;</span>
              </>
            ) : (
              'Explore Menu, Stories & Outlets'
            )}
          </h1>

          <search className="cw-search-bar-wrap">
            <form action="/search" method="GET" className="cw-search-bar" onSubmit={handleSubmit}>
              <label htmlFor="page-search-input" className="visually-hidden">
                Cari menu, lokasi, dan cerita Semampire
              </label>
              <span className="cw-search-bar__icon" aria-hidden="true">
                <IconSearch size={19} />
              </span>
              <input
                ref={inputRef}
                id="page-search-input"
                type="search"
                name="s"
                className="cw-search-bar__input"
                placeholder="Search coffee, menu, outlets, or stories..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="search"
              />
              {input && (
                <button
                  type="button"
                  className="cw-search-bar__clear"
                  aria-label="Clear search query"
                  onClick={handleClear}
                >
                  <IconClose size={16} />
                </button>
              )}
              <button type="submit" className="cw-search-bar__submit">
                Search
              </button>
            </form>
          </search>
        </div>
      </header>

      <div className="cw-container">
        {!trimmedQuery && (
          <div className="cw-search-state">
            <p className="cw-search-state__title">Mulai jelajahi Semampire</p>
            <p className="cw-search-state__desc">
              Find drinks from our menu, latest community news, or an outlet near you.
            </p>
            <div className="cw-search-suggestions" aria-label="Popular searches">
              {SUGGESTED_QUERIES.map((term) => (
                <button
                  key={term}
                  type="button"
                  className="cw-search-chip"
                  onClick={() => runSearch(term)}
                >
                  {term}
                </button>
              ))}
            </div>
          </div>
        )}

        {trimmedQuery && total === 0 && (
          <div className="cw-search-state" role="status" aria-live="polite">
            <p className="cw-search-state__title">No matches for &ldquo;{trimmedQuery}&rdquo;</p>
            <p className="cw-search-state__desc">
              Try a shorter keyword or browse one of our popular topics below.
            </p>
            <div className="cw-search-suggestions">
              {SUGGESTED_QUERIES.map((term) => (
                <button
                  key={term}
                  type="button"
                  className="cw-search-chip"
                  onClick={() => runSearch(term)}
                >
                  {term}
                </button>
              ))}
            </div>
            <button type="button" className="cw-btn cw-search-state__reset" onClick={() => runSearch('')}>
              Clear Search
            </button>
          </div>
        )}

        {trimmedQuery && total > 0 && (
          <>
            <div className="cw-search-toolbar">
              <p className="cw-search-summary" role="status" aria-live="polite">
                Showing <strong>{total}</strong> {total === 1 ? 'result' : 'results'} for{' '}
                <strong>&ldquo;{trimmedQuery}&rdquo;</strong>
              </p>

              {filterTabs.length > 2 && (
                <div className="cw-search-filters" role="group" aria-label="Filter search results">
                  {filterTabs.map((tab) => {
                    const isActive = activeFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        className="cw-search-filter"
                        aria-pressed={isActive}
                        onClick={() => setActiveFilter(tab.id)}
                      >
                        <span>{tab.label}</span>
                        <span className="cw-search-filter__count">{tab.count}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {showMenu && (
              <section className="cw-search-section" aria-labelledby="search-menu-heading">
                <div className="cw-search-section__head">
                  <div className="cw-search-section__title-group">
                    <h2 id="search-menu-heading" className="cw-search-section__title">
                      Our Menu
                    </h2>
                    <span className="cw-search-section__badge">{matchedProducts.length}</span>
                  </div>
                  <Link to="/our-menu" className="cw-search-section__more">
                    Explore Full Menu <IconChevronRight size={15} />
                  </Link>
                </div>

                <ul className="cw-search-menu-grid" role="list">
                  {matchedProducts.map((product) => (
                    <li key={product.id} className="cw-search-list-item">
                      <article className="cw-search-card cw-search-product">
                        <div className="cw-search-product__media">
                          <img
                            src={product.thumbnail}
                            alt={product.name}
                            loading="lazy"
                            decoding="async"
                            className="cw-search-card__img"
                          />
                        </div>
                        <div className="cw-search-product__body">
                          {product.categories?.length > 0 && (
                            <span className="cw-search-product__cat">
                              {product.categories.map((c) => c.name).join(' · ')}
                            </span>
                          )}
                          <h3 className="cw-search-card__title">
                            <Link to={`/shop/${product.slug}`} className="cw-search-card__link">
                              <span className="cw-search-card__title-text">
                                <HighlightMatch text={product.name} query={trimmedQuery} />
                              </span>
                            </Link>
                          </h3>
                          <span className="cw-search-card__cta" aria-hidden="true">
                            View Menu <IconChevronRight size={14} />
                          </span>
                        </div>
                      </article>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {showArticles && (
              <section className="cw-search-section" aria-labelledby="search-articles-heading">
                <div className="cw-search-section__head">
                  <div className="cw-search-section__title-group">
                    <h2 id="search-articles-heading" className="cw-search-section__title">
                      Articles
                    </h2>
                    <span className="cw-search-section__badge">{matchedArticles.length}</span>
                  </div>
                  <Link to="/category/article" className="cw-search-section__more">
                    All Articles <IconChevronRight size={15} />
                  </Link>
                </div>

                <ul className="cw-search-article-grid" role="list">
                  {matchedArticles.map((post) => (
                    <li key={post.id} className="cw-search-article-item">
                      <article className="cw-search-card cw-search-article">
                        {post.featuredImage && (
                          <div className="cw-search-article__media">
                            <img
                              src={post.featuredImage}
                              alt={post.title}
                              loading="lazy"
                              decoding="async"
                              className="cw-search-card__img"
                            />
                          </div>
                        )}
                        <div className="cw-search-article__body">
                          <div className="cw-search-article__meta">
                            {post.dateFormatted && (
                              <time dateTime={post.date} className="cw-search-post__date">
                                {post.dateFormatted}
                              </time>
                            )}
                            <span className="cw-search-article__arrow" aria-hidden="true">
                              <IconChevronRight size={14} />
                            </span>
                          </div>
                          <h3 className="cw-search-card__title">
                            <Link to={`/${post.slug}`} className="cw-search-card__link">
                              <span className="cw-search-card__title-text">
                                <HighlightMatch text={post.title} query={trimmedQuery} />
                              </span>
                            </Link>
                          </h3>
                          {post.excerpt && (
                            <p className="cw-search-post__excerpt">
                              <HighlightMatch text={post.excerpt} query={trimmedQuery} />
                            </p>
                          )}
                        </div>
                      </article>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {showOutlets && (
              <section className="cw-search-section" aria-labelledby="search-outlets-heading">
                <div className="cw-search-section__head">
                  <div className="cw-search-section__title-group">
                    <h2 id="search-outlets-heading" className="cw-search-section__title">
                      Outlets
                    </h2>
                    <span className="cw-search-section__badge">{matchedOutlets.length}</span>
                  </div>
                  <Link to="/category/outlet" className="cw-search-section__more">
                    All Outlets <IconChevronRight size={15} />
                  </Link>
                </div>

                <ul className="cw-search-post-grid" role="list">
                  {matchedOutlets.map((outlet) => (
                    <li key={outlet.id} className="cw-search-list-item">
                      <article className="cw-search-card cw-search-post cw-search-outlet">
                        {outlet.featuredImage && (
                          <div className="cw-search-post__media">
                            <img
                              src={outlet.featuredImage}
                              alt={outlet.title}
                              loading="lazy"
                              decoding="async"
                              className="cw-search-card__img"
                            />
                            <span className="cw-search-outlet__tag">Outlet</span>
                          </div>
                        )}
                        <div className="cw-search-post__body">
                          <h3 className="cw-search-card__title">
                            <Link to={`/${outlet.slug}`} className="cw-search-card__link">
                              <span className="cw-search-card__title-text">
                                <HighlightMatch text={outlet.title} query={trimmedQuery} />
                              </span>
                            </Link>
                          </h3>
                          {outlet.excerpt && (
                            <p className="cw-search-post__excerpt">
                              <HighlightMatch text={outlet.excerpt} query={trimmedQuery} />
                            </p>
                          )}
                          <span className="cw-search-card__cta cw-search-post__cta" aria-hidden="true">
                            View Outlet <IconChevronRight size={15} />
                          </span>
                        </div>
                      </article>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
}
