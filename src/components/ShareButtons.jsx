import { IconFacebook, IconPinterest, IconTwitter, IconWhatsApp } from './Icons';

export function ShareButtons({ title, url, media }) {
  const shareUrl = url || (typeof window !== 'undefined' ? window.location.href : 'https://semampire.coffee/');
  const encUrl = encodeURIComponent(shareUrl);
  const encTitle = encodeURIComponent(title || 'Semampire Coffee');
  const encMedia = encodeURIComponent(media || '');

  return (
    <div className="cw-share" aria-label="Share">
      <span className="cw-share__label">Share</span>
      <a
        className="cw-share__link"
        href={`https://www.facebook.com/sharer.php?u=${encUrl}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Share on Facebook"
      >
        <IconFacebook size={14} />
      </a>
      <a
        className="cw-share__link"
        href={`https://twitter.com/share?url=${encUrl}&text=${encTitle}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Share on Twitter"
      >
        <IconTwitter size={14} />
      </a>
      <a
        className="cw-share__link"
        href={`https://pinterest.com/pin/create/button/?url=${encUrl}&media=${encMedia}&description=${encTitle}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Pin on Pinterest"
      >
        <IconPinterest size={14} />
      </a>
      <a
        className="cw-share__link"
        href={`https://wa.me/?text=${encTitle}%20${encUrl}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Share on WhatsApp"
      >
        <IconWhatsApp size={15} />
      </a>
    </div>
  );
}
