import { Link } from 'react-router-dom';
import { useLightbox } from './Layout';

function InlineRuns({ runs }) {
  return runs.map((run, idx) => {
    if (run.br) return <br key={idx} />;
    let node = run.text;
    if (run.italic) node = <em>{node}</em>;
    if (run.bold) node = <strong>{node}</strong>;
    if (run.href) {
      const isInternal = run.href.startsWith('/');
      return isInternal ? (
        <Link key={idx} to={run.href}>
          {node}
        </Link>
      ) : (
        <a key={idx} href={run.href} target="_blank" rel="noopener noreferrer">
          {node}
        </a>
      );
    }
    return <span key={idx}>{node}</span>;
  });
}

export function RichContent({ blocks = [] }) {
  const { openLightbox } = useLightbox();

  return (
    <div className="cw-rich">
      {blocks.map((block, idx) => {
        switch (block.type) {
          case 'heading': {
            const Tag = `h${block.level || 2}`;
            return (
              <Tag key={idx}>
                <InlineRuns runs={block.runs} />
              </Tag>
            );
          }
          case 'p':
            return (
              <p key={idx}>
                <InlineRuns runs={block.runs} />
              </p>
            );
          case 'blockquote':
            return (
              <blockquote key={idx}>
                {block.paragraphs.map((runs, pi) => (
                  <p key={pi}>
                    <InlineRuns runs={runs} />
                  </p>
                ))}
              </blockquote>
            );
          case 'ul':
            return (
              <ul key={idx}>
                {block.items.map((runs, li) => (
                  <li key={li}>
                    <InlineRuns runs={runs} />
                  </li>
                ))}
              </ul>
            );
          case 'ol':
            return (
              <ol key={idx}>
                {block.items.map((runs, li) => (
                  <li key={li}>
                    <InlineRuns runs={runs} />
                  </li>
                ))}
              </ol>
            );
          case 'image':
            return (
              <figure key={idx} className="cw-rich__figure">
                <img
                  src={block.src}
                  alt={block.alt || ''}
                  loading="lazy"
                  decoding="async"
                  onClick={() => openLightbox([{ src: block.src, alt: block.alt, caption: block.caption }], 0)}
                />
                {block.caption && <figcaption>{block.caption}</figcaption>}
              </figure>
            );
          case 'gallery': {
            const galleryItems = block.items.map((item) => ({
              src: item.full || item.thumb,
              alt: item.alt || item.title || '',
              caption: item.title || '',
            }));
            return (
              <div
                key={idx}
                className="cw-rich__gallery"
                style={{ '--gal-cols': Math.min(Math.max(block.columns || 3, 2), 4) }}
              >
                {block.items.map((item, gi) => (
                  <button
                    key={gi}
                    type="button"
                    className="cw-rich__gallery-btn"
                    aria-label={`View photo ${gi + 1}${item.title ? `: ${item.title}` : ''}`}
                    onClick={() => openLightbox(galleryItems, gi)}
                  >
                    <img src={item.thumb} alt={item.alt || item.title || ''} loading="lazy" decoding="async" />
                  </button>
                ))}
              </div>
            );
          }
          case 'table':
            return (
              <div key={idx} className="cw-rich__table-wrap">
                <table className="cw-rich__table">
                  {block.head?.length > 0 && (
                    <thead>
                      {block.head.map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => (
                            <th key={ci} scope="col">
                              <InlineRuns runs={cell} />
                            </th>
                          ))}
                        </tr>
                      ))}
                    </thead>
                  )}
                  <tbody>
                    {block.rows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci}>
                            <InlineRuns runs={cell} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          default:
            return null;
        }
      })}
    </div>
  );
}
