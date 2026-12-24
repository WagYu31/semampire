import { IconChevronLeft, IconChevronRight } from './Icons';

export function Pagination({ currentPage, totalPages, onPageChange }) {
  if (totalPages <= 1) return null;

  const pages = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === 1 || p === totalPages || Math.abs(p - currentPage) <= 1) {
      pages.push(p);
    } else if (pages[pages.length - 1] !== '...') {
      pages.push('...');
    }
  }

  return (
    <nav className="cw-pagination" aria-label="Pagination">
      <ul className="cw-pagination__list">
        {currentPage > 1 && (
          <li>
            <button
              type="button"
              className="cw-pagination__btn"
              aria-label="Previous page"
              onClick={() => onPageChange(currentPage - 1)}
            >
              <IconChevronLeft size={16} />
            </button>
          </li>
        )}
        {pages.map((p, idx) =>
          p === '...' ? (
            <li key={`dots-${idx}`} style={{ padding: '0 6px', fontWeight: 700 }}>
              …
            </li>
          ) : (
            <li key={p}>
              <button
                type="button"
                className={`cw-pagination__btn${p === currentPage ? ' cw-pagination__btn--current' : ''}`}
                aria-current={p === currentPage ? 'page' : undefined}
                onClick={() => onPageChange(p)}
              >
                {p}
              </button>
            </li>
          )
        )}
        {currentPage < totalPages && (
          <li>
            <button
              type="button"
              className="cw-pagination__btn"
              aria-label="Next page"
              onClick={() => onPageChange(currentPage + 1)}
            >
              <IconChevronRight size={16} />
            </button>
          </li>
        )}
      </ul>
    </nav>
  );
}
