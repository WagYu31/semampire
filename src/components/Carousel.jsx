import { useCallback, useEffect, useRef, useState } from 'react';
import { IconChevronLeft, IconChevronRight } from './Icons';

export function Carousel({ ariaLabel, children, itemCount, slideClass = 'cw-carousel__slide' }) {
  const trackRef = useRef(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const [statusText, setStatusText] = useState('');
  const settledTimer = useRef(null);

  const getSlides = () => Array.from(trackRef.current?.children || []);

  const findNearestIndex = useCallback(() => {
    const track = trackRef.current;
    if (!track) return 0;
    const slides = getSlides();
    if (!slides.length) return 0;
    const left = track.scrollLeft;
    let best = 0;
    let minDiff = Infinity;
    slides.forEach((el, idx) => {
      const diff = Math.abs(el.offsetLeft - left);
      if (diff < minDiff) {
        minDiff = diff;
        best = idx;
      }
    });
    return best;
  }, []);

  const scrollToSlide = useCallback((targetIdx) => {
    const track = trackRef.current;
    const slides = getSlides();
    if (!track || !slides.length) return;
    const clamped = ((targetIdx % slides.length) + slides.length) % slides.length;
    const el = slides[clamped];
    if (!el) return;
    setActiveIndex(clamped);
    track.scrollTo({ left: el.offsetLeft });
    setStatusText(`Slide ${clamped + 1} of ${slides.length}`);
  }, []);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    let raf = 0;

    const handleSettled = () => {
      const idx = findNearestIndex();
      setActiveIndex(idx);
    };

    const onScroll = () => {
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          setActiveIndex(findNearestIndex());
        });
      }
      if (!('onscrollend' in window)) {
        clearTimeout(settledTimer.current);
        settledTimer.current = setTimeout(handleSettled, 150);
      }
    };

    track.addEventListener('scroll', onScroll, { passive: true });
    if ('onscrollend' in window) {
      track.addEventListener('scrollend', handleSettled);
    }
    return () => {
      track.removeEventListener('scroll', onScroll);
      if ('onscrollend' in window) {
        track.removeEventListener('scrollend', handleSettled);
      }
      if (raf) cancelAnimationFrame(raf);
      clearTimeout(settledTimer.current);
    };
  }, [findNearestIndex]);

  const items = Array.isArray(children) ? children : [children];
  const count = itemCount || items.length;

  return (
    <section className="cw-carousel" aria-roledescription="carousel" aria-label={ariaLabel}>
      {count > 1 && (
        <div className="cw-carousel__controls">
          <button
            type="button"
            className="cw-carousel__arrow"
            aria-label="Previous slide"
            onClick={() => scrollToSlide(activeIndex - 1)}
          >
            <IconChevronLeft />
          </button>
          <button
            type="button"
            className="cw-carousel__arrow"
            aria-label="Next slide"
            onClick={() => scrollToSlide(activeIndex + 1)}
          >
            <IconChevronRight />
          </button>
        </div>
      )}

      <div ref={trackRef} className="cw-carousel__track" tabIndex={0} role="group" aria-label={`${ariaLabel} slides`}>
        {items.map((child, idx) => (
          <div
            key={idx}
            className={slideClass}
            role="group"
            aria-roledescription="slide"
            aria-label={`${idx + 1} of ${count}`}
          >
            {child}
          </div>
        ))}
      </div>

      <p className="visually-hidden" role="status" aria-live="polite">
        {statusText}
      </p>

      {count > 1 && (
        <nav className="cw-carousel__dots" aria-label={`Choose ${ariaLabel} slide`}>
          {Array.from({ length: count }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              className="cw-carousel__dot"
              aria-label={`Go to slide ${idx + 1}`}
              aria-current={activeIndex === idx ? 'true' : undefined}
              onClick={() => scrollToSlide(idx)}
            />
          ))}
        </nav>
      )}
    </section>
  );
}
