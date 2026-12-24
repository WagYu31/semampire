import { useMemo } from 'react';
import { Link, useParams } from 'react-router-dom';
import { IconChevronRight } from '../components/Icons';
import { usePageTitle } from '../components/Layout';
import { PageHeader } from '../components/PageHeader';
import { RichContent } from '../components/RichContent';
import { ShareButtons } from '../components/ShareButtons';
import { promotions } from '../data/promotions';
import { promotionCategories } from '../data/taxonomies';

export function PromotionListPage() {
  const { catSlug } = useParams();
  const activeCat = promotionCategories.find((c) => c.slug === catSlug);
  const title = activeCat ? activeCat.name : 'Promotions';
  usePageTitle(title);

  const list = useMemo(() => {
    if (!activeCat) return promotions;
    return promotions.filter((p) => p.categories.includes(activeCat.slug));
  }, [activeCat]);

  const breadcrumbs = activeCat
    ? [
        { label: 'Home', to: '/' },
        { label: 'Promotions', to: '/promotion' },
        { label: activeCat.name },
      ]
    : [{ label: 'Home', to: '/' }, { label: 'Promotions' }];

  return (
    <>
      <PageHeader title={title} breadcrumbs={breadcrumbs} />
      <div className="cw-container">
        <div className="cw-filter-pills" aria-label="Promotion categories">
          <Link to="/promotion" className={`cw-pill${!activeCat ? ' cw-pill--active' : ''}`}>
            All Promotions
          </Link>
          {promotionCategories.map((cat) => (
            <Link
              key={cat.slug}
              to={`/promotions/${cat.slug}`}
              className={`cw-pill${activeCat?.slug === cat.slug ? ' cw-pill--active' : ''}`}
            >
              {cat.name}
            </Link>
          ))}
        </div>

        <div className="cw-post-grid">
          {list.map((promo) => (
            <article key={promo.id} className="cw-post-card">
              {promo.image && (
                <Link to={`/promotion/${promo.slug}`} className="cw-post-card__thumb">
                  <img
                    src={promo.image}
                    alt={promo.title}
                    loading="lazy"
                    decoding="async"
                    className="cw-post-card__img"
                  />
                  <span className="cw-post-card__badge">{promo.badge}</span>
                </Link>
              )}
              <div className="cw-post-card__body">
                <h2 className="cw-post-card__title">
                  <Link to={`/promotion/${promo.slug}`}>{promo.title}</Link>
                </h2>
                <p style={{ margin: 0, fontSize: '0.84rem', fontWeight: 700, color: 'var(--cw-text-muted)' }}>
                  {promo.dateLabel}
                </p>
                <p className="cw-post-card__excerpt">{promo.excerpt}</p>
                <Link to={`/promotion/${promo.slug}`} className="cw-post-card__more">
                  Read More <IconChevronRight size={15} />
                </Link>
              </div>
            </article>
          ))}
        </div>
      </div>
    </>
  );
}

export function PromotionDetailPage() {
  const { slug } = useParams();
  const promo = promotions.find((p) => p.slug === slug);
  usePageTitle(promo ? promo.title : 'Promotion Not Found');

  if (!promo) {
    return (
      <>
        <PageHeader
          title="Promotion Not Found"
          breadcrumbs={[
            { label: 'Home', to: '/' },
            { label: 'Promotions', to: '/promotion' },
            { label: 'Not Found' },
          ]}
        />
        <div className="cw-container">
          <div className="cw-empty">
            <p className="cw-empty__text">Promosi tidak ditemukan.</p>
            <Link to="/promotion" className="cw-btn">
              Back to Promotions
            </Link>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={promo.title}
        breadcrumbs={[
          { label: 'Home', to: '/' },
          { label: 'Promotions', to: '/promotion' },
          { label: promo.title },
        ]}
      />
      <div className="cw-container cw-container--narrow">
        <article className="cw-article-card">
          <ul className="cw-article-meta">
            <li>{promo.badge}</li>
            <li>{promo.dateLabel}</li>
          </ul>
          {promo.image && (
            <div className="cw-article-hero">
              <img src={promo.image} alt={promo.title} fetchPriority="high" />
            </div>
          )}
          <RichContent blocks={promo.blocks} />
          <div className="cw-article-bottom">
            <div className="cw-tags">
              {promotionCategories.map((cat) => (
                <Link key={cat.slug} to={`/promotions/${cat.slug}`} className="cw-tag">
                  {cat.name}
                </Link>
              ))}
            </div>
            <ShareButtons title={promo.title} media={promo.image} />
          </div>
        </article>
      </div>
    </>
  );
}
