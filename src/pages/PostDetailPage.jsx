import { useEffect, useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IconCheck, IconClock, IconInstagram, IconMapPin, IconQrCode } from '../components/Icons';
import { useLightbox, usePageTitle } from '../components/Layout';
import { PageHeader } from '../components/PageHeader';
import { RichContent } from '../components/RichContent';
import { ShareButtons } from '../components/ShareButtons';
import { useCms } from '../context/CmsContext';
import { authors, categories, tags } from '../data/taxonomies';
import { posApi } from '../utils/posApi';

export function PostDetailPage() {
  const { slug } = useParams();
  const { openLightbox } = useLightbox();
  const { allPosts: posts, outlets } = useCms();

  const post = useMemo(() => posts.find((p) => p.slug === slug), [posts, slug]);
  const outletInfo = useMemo(
    () => (post ? outlets.find((o) => o.slug === post.slug) : null),
    [post, outlets]
  );
  usePageTitle(post ? post.title : 'Page Not Found');

  const author = useMemo(
    () => (post ? authors.find((a) => a.id === post.authorId) : null),
    [post]
  );

  const postCategories = useMemo(
    () => (post ? categories.filter((c) => post.categoryIds.includes(c.id)) : []),
    [post]
  );

  const postTags = useMemo(
    () => (post ? tags.filter((t) => post.tagIds.includes(t.id)) : []),
    [post]
  );

  const { prevPost, nextPost } = useMemo(() => {
    if (!post) return { prevPost: null, nextPost: null };
    const primaryCat = post.categoryIds[0];
    const siblings = posts.filter((p) => p.categoryIds.includes(primaryCat));
    const idx = siblings.findIndex((p) => p.id === post.id);
    return {
      prevPost: idx >= 0 && idx < siblings.length - 1 ? siblings[idx + 1] : null,
      nextPost: idx > 0 ? siblings[idx - 1] : null,
    };
  }, [post, posts]);

  const storageKey = `cw_comments_${slug}`;
  const [comments, setComments] = useState([]);
  const [form, setForm] = useState({ comment: '', author: '', email: '', website: '', save: false });
  const [status, setStatus] = useState(null);
  const [googleReviews, setGoogleReviews] = useState(null);
  const [reviewsLoading, setReviewsLoading] = useState(false);

  useEffect(() => {
    if (!outletInfo) {
      setGoogleReviews(null);
      return undefined;
    }
    let cancelled = false;
    setReviewsLoading(true);
    posApi
      .getGoogleReviews(outletInfo.slug)
      .then((data) => {
        if (!cancelled) setGoogleReviews(data);
      })
      .catch(() => {
        if (!cancelled) setGoogleReviews({ connected: false, reviews: [] });
      })
      .finally(() => {
        if (!cancelled) setReviewsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [outletInfo]);

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) || '[]');
      setComments(Array.isArray(saved) ? saved : []);
    } catch {
      setComments([]);
    }
    setStatus(null);
  }, [storageKey]);

  if (!post) {
    return (
      <>
        <PageHeader
          title="Page Not Found"
          breadcrumbs={[{ label: 'Home', to: '/' }, { label: '404' }]}
        />
        <div className="cw-container">
          <div className="cw-empty">
            <p className="cw-empty__text">Halaman yang Anda cari tidak ditemukan di Semampire.</p>
            <Link to="/" className="cw-btn">
              Back to Home
            </Link>
          </div>
        </div>
      </>
    );
  }

  const firstBlockIsSameImage =
    post.blocks[0]?.type === 'image' && post.blocks[0]?.src === post.featuredImage;

  const handleCommentSubmit = (e) => {
    e.preventDefault();
    if (!form.comment.trim() || !form.author.trim() || !form.email.trim()) {
      setStatus({ type: 'error', text: 'Please fill in Comment, Name, and Email (*).' });
      return;
    }
    const next = [
      {
        id: Date.now(),
        comment: form.comment.trim(),
        author: form.author.trim(),
        website: form.website.trim(),
        date: new Date().toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }),
      },
      ...comments,
    ];
    setComments(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // ignore
    }
    setForm((prev) => ({
      comment: '',
      author: prev.save ? prev.author : '',
      email: prev.save ? prev.email : '',
      website: prev.save ? prev.website : '',
      save: prev.save,
    }));
    setStatus({ type: 'success', text: 'Your comment has been posted!' });
  };

  return (
    <>
      <PageHeader
        title={post.title}
        customBg={post.hasCustomHeaderBg}
        breadcrumbs={[
          { label: 'Home', to: '/' },
          outletInfo ? { label: 'Lokasi', to: '/category/outlet' } : { label: 'Journal', to: '/category/article' },
          { label: post.title },
        ]}
      />

      {outletInfo ? (
        <div className="cw-container sm-outlet-page">
          {/* Row 1: Side-by-side Outlet Photo + Structured Details */}
          <section className="sm-outlet-hero-split" aria-label={`Profil ${outletInfo.name}`}>
            <button
              type="button"
              className="sm-outlet-hero-split__media"
              aria-label={`Perbesar foto ${outletInfo.name}`}
              onClick={() => openLightbox([{ src: post.featuredImage, alt: post.title, caption: post.title }], 0)}
            >
              <img src={post.featuredImage} alt={post.title} fetchPriority="high" />
              <span className="sm-outlet-hero-split__badge">{outletInfo.badge}</span>
            </button>

            <div className="sm-outlet-hero-split__info">
              <div className="sm-outlet-hero-split__top">
                <span className="sm-eyebrow" style={{ marginBottom: 4 }}>Spot Semampire</span>
                <h2>{outletInfo.name}</h2>
              </div>

              <div className="sm-outlet-hero-split__copy">
                <RichContent blocks={post.blocks} />
              </div>

              <ul className="sm-map-block__meta" role="list">
                <li>
                  <IconMapPin size={16} />
                  <span>{outletInfo.address}</span>
                </li>
                <li>
                  <IconClock size={16} />
                  <span>{outletInfo.hours}</span>
                </li>
              </ul>

              <div className="sm-map-block__actions">
                <Link to="/order?install=1" className="sm-map-btn sm-map-btn--primary">
                  <IconQrCode size={15} />
                  <span>Order Meja (QR)</span>
                </Link>
                <a
                  href={googleReviews?.googleMapsUri || outletInfo.mapQuery}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sm-map-btn"
                >
                  <IconMapPin size={15} />
                  <span>Rute Google Maps</span>
                </a>
                <a
                  href={outletInfo.instagram}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sm-map-btn"
                >
                  <IconInstagram size={15} />
                  <span>{outletInfo.handle}</span>
                </a>
              </div>
            </div>
          </section>

          {/* Row 2: Side-by-side Interactive Google Map + Google Maps Reviews */}
          <section className="sm-outlet-map-split" aria-label="Peta dan Ulasan Google Maps">
            <div className="sm-outlet-map-panel">
              <div className="sm-outlet-panel-head">
                <h2>Peta Lokasi</h2>
                <a
                  href={googleReviews?.googleMapsUri || outletInfo.mapQuery}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sm-map-inline-link"
                >
                  Buka Layar Penuh ↗
                </a>
              </div>
              <div className="sm-map-frame sm-map-frame--tall">
                <iframe
                  title={`Peta lokasi ${outletInfo.name}`}
                  src={outletInfo.mapEmbedUrl}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  allowFullScreen
                />
              </div>
            </div>

            <aside className="sm-greviews-card" aria-labelledby="google-reviews-heading">
              <div className="sm-outlet-panel-head">
                <div>
                  <span className="sm-greviews-badge">Google Maps</span>
                  <h2 id="google-reviews-heading">Ulasan Pengunjung</h2>
                </div>
                {googleReviews?.connected && googleReviews.rating && (
                  <div className="sm-greviews-score">
                    <strong>★ {googleReviews.rating.toFixed(1)}</strong>
                    <span>{googleReviews.userRatingCount} ulasan</span>
                  </div>
                )}
              </div>

              {reviewsLoading ? (
                <p className="sm-greviews-muted">Memuat ulasan Google Maps...</p>
              ) : googleReviews?.connected && googleReviews.reviews?.length > 0 ? (
                <ul className="sm-greviews-list" role="list">
                  {googleReviews.reviews.map((rev, idx) => (
                    <li key={`${rev.author}-${idx}`} className="sm-greview-item">
                      <div className="sm-greview-item__head">
                        <strong>{rev.author}</strong>
                        <span className="sm-greview-stars" aria-label={`${rev.rating} dari 5 bintang`}>
                          {'★'.repeat(Math.round(rev.rating))}
                        </span>
                      </div>
                      {rev.relativeTime && <small>{rev.relativeTime}</small>}
                      {rev.text && <p>{rev.text}</p>}
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="sm-greviews-fallback">
                  <p className="sm-greviews-muted">
                    Lihat rating &amp; foto pengunjung terbaru langsung di Google Maps, atau bantu bagikan pengalaman ngopi Anda di {outletInfo.name}.
                  </p>
                  {outletInfo.highlights?.length > 0 && (
                    <ul className="sm-greviews-highlights" role="list">
                      {outletInfo.highlights.map((h) => (
                        <li key={h}>
                          <IconCheck size={15} />
                          <span>{h}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                  <p className="sm-greviews-hint">
                    Ingin ulasan Google tampil otomatis di kotak ini? Tambahkan{' '}
                    <code>GOOGLE_PLACES_API_KEY</code> di file <code>.env</code> server lalu restart backend.
                  </p>
                </div>
              )}

              <div className="sm-greviews-actions">
                <a
                  href={googleReviews?.googleMapsUri || outletInfo.mapQuery}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sm-map-btn sm-map-btn--primary"
                >
                  Lihat &amp; Tulis Review di Google Maps ↗
                </a>
              </div>
            </aside>
          </section>

          {/* Compact switcher to other Semampire spot */}
          {(prevPost || nextPost) && (
            <nav className="cw-post-nav" aria-label="Lokasi Semampire lainnya">
              {prevPost && (
                <Link to={`/${prevPost.slug}`} className="cw-post-nav__card">
                  <span className="cw-post-nav__dir">← Spot Lainnya</span>
                  <span className="cw-post-nav__title">{prevPost.title}</span>
                </Link>
              )}
              {nextPost && (
                <Link to={`/${nextPost.slug}`} className="cw-post-nav__card cw-post-nav__card--next">
                  <span className="cw-post-nav__dir">Spot Lainnya →</span>
                  <span className="cw-post-nav__title">{nextPost.title}</span>
                </Link>
              )}
            </nav>
          )}
        </div>
      ) : (
        <div className="cw-container cw-container--narrow">
          <article className="cw-article-card">
            <ul className="cw-article-meta">
              {author && (
                <li>
                  By <Link to={`/author/${author.slug}`}>{author.name}</Link>
                </li>
              )}
              <li>{post.dateFormatted}</li>
              {postCategories.length > 0 && (
                <li>
                  {postCategories.map((cat, idx) => (
                    <span key={cat.id}>
                      {idx > 0 && ', '}
                      <Link to={cat.parent === 19 ? `/category/outlet/${cat.slug}` : `/category/${cat.slug}`}>
                        {cat.name}
                      </Link>
                    </span>
                  ))}
                </li>
              )}
              {comments.length > 0 && <li>Comments: {comments.length}</li>}
            </ul>

            {post.featuredImage && !firstBlockIsSameImage && (
              <div className="cw-article-hero">
                <img
                  src={post.featuredImage}
                  alt={post.title}
                  fetchPriority="high"
                  onClick={() => openLightbox([{ src: post.featuredImage, alt: post.title, caption: post.title }], 0)}
                />
              </div>
            )}

            <RichContent blocks={post.blocks} />

            <div className="cw-article-bottom">
              <div className="cw-tags">
                {postTags.map((tag) => (
                  <Link key={tag.id} to={`/tag/${tag.slug}`} className="cw-tag">
                    #{tag.name}
                  </Link>
                ))}
              </div>
              <ShareButtons title={post.title} media={post.featuredImage} />
            </div>
          </article>

          {/* Prev / Next Navigation */}
          {(prevPost || nextPost) && (
            <nav className="cw-post-nav" aria-label="Post navigation">
              {prevPost && (
                <Link to={`/${prevPost.slug}`} className="cw-post-nav__card">
                  <span className="cw-post-nav__dir">← Previous</span>
                  <span className="cw-post-nav__title">{prevPost.title}</span>
                </Link>
              )}
              {nextPost && (
                <Link to={`/${nextPost.slug}`} className="cw-post-nav__card cw-post-nav__card--next">
                  <span className="cw-post-nav__dir">Next →</span>
                  <span className="cw-post-nav__title">{nextPost.title}</span>
                </Link>
              )}
            </nav>
          )}

          {/* Comments Section (Journal articles only) */}
          <section className="cw-card" aria-labelledby="post-comment-heading">
          {comments.length > 0 && (
            <div style={{ marginBottom: 28 }}>
              <h2 style={{ marginTop: 0, color: 'var(--cw-navy)' }}>Comments ({comments.length})</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {comments.map((c) => (
                  <div
                    key={c.id}
                    style={{
                      padding: 16,
                      borderRadius: 12,
                      background: 'var(--cw-bg)',
                      border: '1px solid var(--cw-border-subtle)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                      <strong>{c.author}</strong>
                      <small style={{ color: 'var(--cw-text-muted)' }}>{c.date}</small>
                    </div>
                    <p style={{ margin: 0, color: '#111827' }}>{c.comment}</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          <h2 id="post-comment-heading" style={{ marginTop: 0, color: 'var(--cw-navy)' }}>
            Post a Comment
          </h2>
          <p style={{ fontSize: '0.88rem', fontWeight: 600, color: '#111827', marginTop: 0 }}>
            Your email address will not be published. Required fields are marked{' '}
            <span className="cw-field__req">*</span>
          </p>

          <form className="cw-form" onSubmit={handleCommentSubmit} noValidate>
            <div className="cw-field">
              <label htmlFor="post-comment-body" className="cw-field__label">
                Comment <span className="cw-field__req">*</span>
              </label>
              <textarea
                id="post-comment-body"
                name="comment"
                required
                rows={5}
                className="cw-textarea"
                placeholder="Comment *"
                value={form.comment}
                onChange={(e) => setForm((f) => ({ ...f, comment: e.target.value }))}
              />
            </div>

            <div className="cw-field">
              <label htmlFor="post-comment-name" className="cw-field__label">
                Name <span className="cw-field__req">*</span>
              </label>
              <input
                id="post-comment-name"
                name="author"
                type="text"
                autoComplete="name"
                required
                className="cw-input"
                placeholder="Name *"
                value={form.author}
                onChange={(e) => setForm((f) => ({ ...f, author: e.target.value }))}
              />
            </div>

            <div className="cw-field">
              <label htmlFor="post-comment-email" className="cw-field__label">
                Email <span className="cw-field__req">*</span>
              </label>
              <input
                id="post-comment-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                className="cw-input"
                placeholder="Email *"
                value={form.email}
                onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
              />
            </div>

            <div className="cw-field">
              <label htmlFor="post-comment-url" className="cw-field__label">
                Website
              </label>
              <input
                id="post-comment-url"
                name="url"
                type="url"
                autoComplete="url"
                className="cw-input"
                placeholder="Website"
                value={form.website}
                onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))}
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
                Post Comment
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
        </div>
      )}
    </>
  );
}
