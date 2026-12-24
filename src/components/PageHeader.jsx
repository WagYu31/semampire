import { Link } from 'react-router-dom';
import { siteConfig } from '../data/site';

export function PageHeader({ breadcrumbs = [], title, customBg = false, children }) {
  const style = customBg
    ? { backgroundImage: `url(${siteConfig.patternBg})` }
    : undefined;

  return (
    <header
      className={`cw-page-header${customBg ? ' cw-page-header--custom-bg' : ''}`}
      style={style}
    >
      <div className="cw-container">
        {breadcrumbs.length > 0 && (
          <nav aria-label="Breadcrumb" className="cw-breadcrumbs">
            {breadcrumbs.map((crumb, idx) => {
              const isLast = idx === breadcrumbs.length - 1;
              return (
                <span key={`${crumb.label}-${idx}`} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  {idx > 0 && <span className="cw-breadcrumbs__sep" aria-hidden="true">›</span>}
                  {isLast || !crumb.to ? (
                    <span aria-current={isLast ? 'page' : undefined}>{crumb.label}</span>
                  ) : (
                    <Link to={crumb.to}>{crumb.label}</Link>
                  )}
                </span>
              );
            })}
          </nav>
        )}
        {title && <h1 className="cw-page-header__title">{title}</h1>}
        {children}
      </div>
    </header>
  );
}
