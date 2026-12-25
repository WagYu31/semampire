import { Link } from 'react-router-dom';
import { siteConfig } from '../data/site';
import { IconInstagram } from './Icons';

export function Footer() {
  const { footer } = siteConfig;
  return (
    <footer className="cw-footer sm-footer-obsidian">
      <div className="cw-footer__inner">
        <Link to="/" aria-label={siteConfig.name} className="sm-footer__brand">
          <img
            src={siteConfig.logoWide}
            alt="Semampire"
            width="210"
            height="54"
            loading="lazy"
            className="sm-footer__sticker"
          />
        </Link>

        <p className="cw-footer__address">
          {footer.addressLines.map((line, i) => (
            <span key={line}>
              {line}
              {i < footer.addressLines.length - 1 && <br />}
            </span>
          ))}
        </p>

        <div className="sm-footer__links">
          <Link to="/our-menu">Menu</Link>
          <Link to="/category/outlet">Lokasi</Link>
          <Link to="/about-us">Cerita</Link>
          <Link to="/order?install=1">Order Meja</Link>
          <Link to="/kontak">Kontak</Link>
          <Link to={footer.privacyTo}>{footer.privacyLabel}</Link>
        </div>

        <div className="cw-footer__socials">
          {footer.socials.map((soc) => (
            <a
              key={soc.name}
              href={soc.href}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={soc.name}
              className="sm-footer__ig-pill"
            >
              <IconInstagram size={16} />
              <span>{soc.handle}</span>
            </a>
          ))}
        </div>

        <p className="cw-footer__copy">
          <strong>{footer.copyright}</strong>
        </p>
      </div>
    </footer>
  );
}
