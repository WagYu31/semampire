import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useCms } from '../context/CmsContext';
import { categories } from '../data/taxonomies';
import { IconClose, IconSearch } from './Icons';

export function SearchModal({ open, onClose }) {
  const { products, allPosts: posts } = useCms();
  const dialogRef = useRef(null);
  const [query, setQuery] = useState('');
  const navigate = useNavigate();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  // Fallback for click-outside dismiss where closedby="any" is unsupported
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    let pressedOutside = false;
    const onDown = (e) => { pressedOutside = isOutside(e); };
    const onUp = (e) => { if (pressedOutside && isOutside(e)) dialog.close(); };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const catNameById = useMemo(
    () => Object.fromEntries(categories.map((c) => [c.id, c.name])),
    []
  );

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const matchedProducts = products
      .filter((p) => p.name.toLowerCase().includes(q))
      .slice(0, 6)
      .map((p) => ({
        key: `prod-${p.id}`,
        badge: 'Menu',
        title: p.name,
        subtitle: p.categories.map((c) => c.name).join(', '),
        image: p.thumbnail,
        to: `/shop/${p.slug}`,
      }));

    const matchedPosts = posts
      .filter(
        (p) =>
          p.title.toLowerCase().includes(q) ||
          p.excerpt.toLowerCase().includes(q)
      )
      .slice(0, 8)
      .map((p) => ({
        key: `post-${p.id}`,
        badge: catNameById[p.categoryIds[0]] || 'Post',
        title: p.title,
        subtitle: p.excerpt,
        image: p.featuredImage,
        to: `/${p.slug}`,
      }));

    return [...matchedProducts, ...matchedPosts];
  }, [query, catNameById, products, posts]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const q = query.trim();
    dialogRef.current?.close();
    navigate(q ? `/search?s=${encodeURIComponent(q)}` : '/search');
  };

  return (
    <dialog
      ref={dialogRef}
      className="cw-dialog"
      aria-labelledby="cw-search-dialog-title"
      {...{ closedby: 'any' }}
      onClose={onClose}
    >
      <div className="cw-search-dialog__box">
        <div className="cw-search-dialog__head">
          <h1 id="cw-search-dialog-title" className="cw-search-dialog__title">
            What Are You Looking For?
          </h1>
          <button
            type="button"
            className="cw-search-dialog__close"
            aria-label="Close search"
            onClick={() => dialogRef.current?.close()}
          >
            <IconClose />
          </button>
        </div>

        <search>
          <form className="cw-search-dialog__form" onSubmit={handleSubmit}>
            <label htmlFor="cw-global-search-input" className="visually-hidden">
              Cari di Semampire
            </label>
            <input
              id="cw-global-search-input"
              type="search"
              name="s"
              className="cw-search-dialog__input"
              placeholder="Start typing... (kopi, outlet, artikel)"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
            />
            {query && (
              <button
                type="button"
                className="cw-btn cw-btn--subtle"
                onClick={() => setQuery('')}
              >
                Clear
              </button>
            )}
            <button type="submit" className="cw-btn" aria-label="Search">
              <IconSearch />
            </button>
          </form>
        </search>

        <div className="cw-search-dialog__results" aria-live="polite">
          {query.trim() && results.length === 0 && (
            <p style={{ textAlign: 'center', fontWeight: 600, margin: '18px 0' }}>
              No results found for &ldquo;{query.trim()}&rdquo;.
            </p>
          )}
          {results.map((item) => (
            <Link
              key={item.key}
              to={item.to}
              className="cw-search-dialog__item"
              onClick={() => dialogRef.current?.close()}
            >
              {item.image && (
                <img
                  src={item.image}
                  alt={item.title}
                  className="cw-search-dialog__thumb"
                  loading="lazy"
                />
              )}
              <div>
                <span className="cw-search-dialog__badge">{item.badge}</span>
                <div style={{ fontWeight: 700, color: 'var(--cw-navy)' }}>{item.title}</div>
                {item.subtitle && (
                  <div style={{ fontSize: '0.84rem', color: 'var(--cw-text-muted)' }}>
                    {item.subtitle.slice(0, 110)}
                  </div>
                )}
              </div>
            </Link>
          ))}
          {query.trim() && results.length > 0 && (
            <div style={{ textAlign: 'center', paddingTop: 6 }}>
              <button type="button" className="cw-btn" onClick={handleSubmit}>
                View All Search Results
              </button>
            </div>
          )}
        </div>
      </div>
    </dialog>
  );
}
