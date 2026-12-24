import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IconCheck, IconDelivery, IconZoom } from '../components/Icons';
import { useLightbox, usePageTitle } from '../components/Layout';
import { PageHeader } from '../components/PageHeader';
import { ShareButtons } from '../components/ShareButtons';
import { useCms } from '../context/CmsContext';
import { productServiceInfo } from '../data/site';
import { formatIDR } from '../utils/pos';

export function ProductDetailPage() {
  const { slug } = useParams();
  const { openLightbox } = useLightbox();
  const { products } = useCms();

  const product = useMemo(() => products.find((p) => p.slug === slug), [products, slug]);
  usePageTitle(product ? product.name : 'Product Not Found');

  const storageKey = `cw_reviews_${slug}`;
  const [reviews, setReviews] = useState([]);
  const [form, setForm] = useState({ rating: '', comment: '', author: '', email: '', save: false });
  const [status, setStatus] = useState(null);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
      setReviews(Array.isArray(saved) ? saved : []);
    } catch {
      setReviews([]);
    }
    setStatus(null);
  }, [storageKey]);

  const related = useMemo(() => {
    if (!product) return [];
    const primaryCat = product.categories[0]?.slug;
    return products
      .filter((p) => p.slug !== product.slug && (!primaryCat || p.categories.some((c) => c.slug === primaryCat)))
      .slice(0, 5);
  }, [product, products]);

  if (!product) {
    return (
      <>
        <PageHeader
          title="Menu Not Found"
          breadcrumbs={[
            { label: 'Home', to: '/' },
            { label: 'Our Menu', to: '/our-menu' },
            { label: 'Not Found' },
          ]}
        />
        <div className="cw-container">
          <div className="cw-empty">
            <p className="cw-empty__text">Produk menu tidak ditemukan.</p>
            <Link to="/our-menu" className="cw-btn">
              Back to Our Menu
            </Link>
          </div>
        </div>
      </>
    );
  }

  const handleReviewSubmit = (e) => {
    e.preventDefault();
    if (!form.rating || !form.comment.trim() || !form.author.trim() || !form.email.trim()) {
      setStatus({ type: 'error', text: 'Please fill in all required fields (*).' });
      return;
    }
    const next = [
      {
        id: Date.now(),
        rating: Number(form.rating),
        comment: form.comment.trim(),
        author: form.author.trim(),
        date: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      },
      ...reviews,
    ];
    setReviews(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
    setForm((prev) => ({
      rating: '',
      comment: '',
      author: prev.save ? prev.author : '',
      email: prev.save ? prev.email : '',
      save: prev.save,
    }));
    setStatus({ type: 'success', text: 'Thank you! Your review has been submitted.' });
  };

  const lightboxItems = product.images.length
    ? product.images.map((img) => ({ src: img.src, alt: img.alt || product.name, caption: product.name }))
    : [{ src: product.image, alt: product.name, caption: product.name }];

  return (
    <>
      <PageHeader
        breadcrumbs={[
          { label: 'Home', to: '/' },
          { label: 'Our Menu', to: '/our-menu' },
          { label: product.name },
        ]}
      />

      <div className="cw-container">
        <article className="cw-product-detail">
          <div className="cw-product-detail__top">
            {/* Left: Image Gallery + Category */}
            <div>
              <div className="cw-product-detail__gallery">
                <button
                  type="button"
                  className="cw-product-detail__zoom-btn"
                  aria-label={`Zoom image of ${product.name}`}
                  onClick={() => openLightbox(lightboxItems, 0)}
                >
                  <img
                    src={product.image}
                    alt={product.name}
                    width="501"
                    height="501"
                    fetchPriority="high"
                    className="cw-product-detail__img"
                  />
                  <span className="cw-product-detail__zoom-badge">
                    <IconZoom size={14} /> Zoom
                  </span>
                </button>
              </div>
              <div className="cw-product-detail__meta">
                Category:{' '}
                {product.categories.map((cat, idx) => (
                  <span key={cat.slug}>
                    {idx > 0 && ', '}
                    <Link to={`/product-category/${cat.slug}`}>{cat.name}</Link>
                  </span>
                ))}
              </div>
            </div>

            {/* Right: Title, Share, Service Features */}
            <div>
              <div className="cw-product-detail__head">
                <div>
                  <h1 className="cw-product-detail__title">{product.name}</h1>
                  {product.price > 0 && (
                    <p style={{ margin: '6px 0 0', fontSize: '1.25rem', fontWeight: 800, color: 'var(--cw-gold-muted)' }}>
                      {formatIDR(product.price)}
                    </p>
                  )}
                </div>
                <ShareButtons title={product.name} media={product.image} />
              </div>

              {product.description && (
                <p style={{ margin: '0 0 18px', color: 'var(--cw-text-body)', lineHeight: 1.65 }}>
                  {product.description}
                </p>
              )}

              <ul className="cw-product-features">
                <li className="cw-product-features__item">
                  <span style={{ color: 'var(--cw-navy)', display: 'inline-flex' }}>
                    <IconDelivery size={26} />
                  </span>
                  <span>{productServiceInfo.deliveryNote}</span>
                </li>
              </ul>

              <ul className="cw-product-highlights">
                {productServiceInfo.highlights.map((text) => (
                  <li key={text}>
                    <span style={{ color: 'var(--cw-navy)', display: 'inline-flex' }}>
                      <IconCheck size={16} />
                    </span>
                    <span>{text}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Reviews Section */}
          <section className="cw-product-reviews" aria-labelledby="reviews-heading">
            <h2 id="reviews-heading" style={{ marginTop: 0, color: 'var(--cw-navy)' }}>
              Reviews {reviews.length > 0 ? `(${reviews.length})` : ''}
            </h2>

            {reviews.length === 0 ? (
              <p style={{ fontWeight: 600, color: '#111827' }}>There are no reviews yet.</p>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginBottom: 24 }}>
                {reviews.map((rev) => (
                  <div
                    key={rev.id}
                    style={{
                      padding: 16,
                      borderRadius: 12,
                      background: 'var(--cw-bg)',
                      border: '1px solid var(--cw-border-subtle)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                      <strong>{rev.author}</strong>
                      <span style={{ color: 'var(--cw-gold)', fontWeight: 700 }} aria-label={`Rated ${rev.rating} out of 5`}>
                        {'★'.repeat(rev.rating)}
                        {'☆'.repeat(5 - rev.rating)}
                      </span>
                    </div>
                    <p style={{ margin: '0 0 4px', color: '#111827' }}>{rev.comment}</p>
                    <small style={{ color: 'var(--cw-text-muted)' }}>{rev.date}</small>
                  </div>
                ))}
              </div>
            )}

            <h3 style={{ margin: '22px 0 8px', color: 'var(--cw-navy)' }}>
              Be the first to review &ldquo;{product.name}&rdquo;
            </h3>
            <p style={{ fontSize: '0.88rem', fontWeight: 600, color: '#111827', marginTop: 0 }}>
              Your email address will not be published. Required fields are marked{' '}
              <span className="cw-field__req">*</span>
            </p>

            <form className="cw-form" onSubmit={handleReviewSubmit} noValidate>
              <div className="cw-field">
                <label htmlFor="review-rating" className="cw-field__label">
                  Your rating <span className="cw-field__req">*</span>
                </label>
                <select
                  id="review-rating"
                  name="rating"
                  required
                  className="cw-select"
                  value={form.rating}
                  onChange={(e) => setForm((f) => ({ ...f, rating: e.target.value }))}
                >
                  <option value="">Rate…</option>
                  <option value="5">Perfect</option>
                  <option value="4">Good</option>
                  <option value="3">Average</option>
                  <option value="2">Not that bad</option>
                  <option value="1">Very poor</option>
                </select>
              </div>

              <div className="cw-field">
                <label htmlFor="review-comment" className="cw-field__label">
                  Your review <span className="cw-field__req">*</span>
                </label>
                <textarea
                  id="review-comment"
                  name="comment"
                  required
                  rows={4}
                  className="cw-textarea"
                  value={form.comment}
                  onChange={(e) => setForm((f) => ({ ...f, comment: e.target.value }))}
                />
              </div>

              <div className="cw-field">
                <label htmlFor="review-author" className="cw-field__label">
                  Name <span className="cw-field__req">*</span>
                </label>
                <input
                  id="review-author"
                  name="author"
                  type="text"
                  autoComplete="name"
                  required
                  className="cw-input"
                  value={form.author}
                  onChange={(e) => setForm((f) => ({ ...f, author: e.target.value }))}
                />
              </div>

              <div className="cw-field">
                <label htmlFor="review-email" className="cw-field__label">
                  Email <span className="cw-field__req">*</span>
                </label>
                <input
                  id="review-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  className="cw-input"
                  value={form.email}
                  onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
                />
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 600, color: '#111827' }}>
                <input
                  type="checkbox"
                  checked={form.save}
                  onChange={(e) => setForm((f) => ({ ...f, save: e.target.checked }))}
                />
                Save my name, email, and website in this browser for the next time I comment.
              </label>

              <div>
                <button type="submit" className="cw-btn">
                  Submit
                </button>
              </div>

              <div role="status" aria-live="polite">
                {status && (
                  <p className={`cw-form__status cw-form__status--${status.type}`} style={{ margin: 0 }}>
                    {status.text}
                  </p>
                )}
              </div>
            </form>
          </section>
        </article>

        {/* Related Products */}
        {related.length > 0 && (
          <section style={{ marginBottom: 56 }} aria-labelledby="related-menu-heading">
            <h2 id="related-menu-heading" className="cw-section-heading" style={{ marginTop: 12 }}>
              Related Menu
            </h2>
            <div className="cw-product-grid">
              {related.map((item) => (
                <article key={item.id} className="cw-product-card">
                  <Link to={`/shop/${item.slug}`} className="cw-product-card__thumb">
                    <img
                      src={item.thumbnail}
                      alt={item.name}
                      loading="lazy"
                      decoding="async"
                      className="cw-product-card__img"
                    />
                  </Link>
                  <div className="cw-product-card__body">
                    <h3 className="cw-product-card__title">
                      <Link to={`/shop/${item.slug}`}>{item.name}</Link>
                    </h3>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  );
}
