import { useEffect, useRef } from 'react';
import { IconChevronLeft, IconChevronRight, IconClose } from './Icons';

export function LightboxDialog({ items, index, onClose, onNavigate }) {
  const dialogRef = useRef(null);
  const isOpen = items.length > 0 && index >= 0;
  const current = isOpen ? items[index] : null;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen && !dialog.open) {
      dialog.showModal();
    } else if (!isOpen && dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  // Fallback for click-outside light dismiss where closedby="any" is unsupported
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

  useEffect(() => {
    if (!isOpen || items.length < 2) return;
    const onKey = (e) => {
      if (e.key === 'ArrowLeft') onNavigate((index - 1 + items.length) % items.length);
      if (e.key === 'ArrowRight') onNavigate((index + 1) % items.length);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, index, items.length, onNavigate]);

  return (
    <dialog
      ref={dialogRef}
      className="cw-dialog cw-lightbox"
      aria-label="Image viewer"
      {...{ closedby: 'any' }}
      onClose={onClose}
    >
      {current && (
        <div className="cw-lightbox__wrap">
          <div className="cw-lightbox__bar">
            <span>
              {items.length > 1 ? `${index + 1} / ${items.length}` : ''} {current.caption || current.alt || ''}
            </span>
            <div className="cw-lightbox__nav">
              {items.length > 1 && (
                <>
                  <button
                    type="button"
                    className="cw-lightbox__btn"
                    aria-label="Previous image"
                    onClick={() => onNavigate((index - 1 + items.length) % items.length)}
                  >
                    <IconChevronLeft />
                  </button>
                  <button
                    type="button"
                    className="cw-lightbox__btn"
                    aria-label="Next image"
                    onClick={() => onNavigate((index + 1) % items.length)}
                  >
                    <IconChevronRight />
                  </button>
                </>
              )}
              <button
                type="button"
                className="cw-lightbox__btn"
                aria-label="Close image viewer"
                autoFocus
                onClick={() => dialogRef.current?.close()}
              >
                <IconClose />
              </button>
            </div>
          </div>
          <img
            src={current.src}
            alt={current.alt || ''}
            className="cw-lightbox__img"
          />
        </div>
      )}
    </dialog>
  );
}
